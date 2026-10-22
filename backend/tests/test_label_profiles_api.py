"""Integration tests for the tag/label-profile HTTP API.

These drive the real FastAPI router through a TestClient (real routing, request
models, validation, JSON serialisation and route ordering) with only the auth
dependency and the database replaced. This is the contract the settings UI and
the stock-list print button actually call.
"""
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import database as app_database
from app.routers import stock
from app.dependencies import require_admin, require_stock_print, require_stock_view


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = docs or []

    async def find_one(self, query, *args, **kwargs):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                return doc
        return None

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                doc.update(update.get("$set", {}))
                return
        if upsert:
            new_doc = dict(query)
            new_doc.update(update.get("$set", {}))
            self.docs.append(new_doc)


class _FakeDB:
    def __init__(self):
        self.settings = _FakeCollection([])


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(app_database, "db", _FakeDB())
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock(return_value=None))

    app = FastAPI()
    app.include_router(stock.router, prefix="/api")
    app.dependency_overrides[require_stock_view] = lambda: {"username": "vraj", "role": "admin"}
    app.dependency_overrides[require_admin] = lambda: {"username": "vraj", "role": "admin"}
    app.dependency_overrides[require_stock_print] = lambda: {"username": "vraj", "role": "admin"}
    with TestClient(app) as test_client:
        yield test_client


def test_list_profiles_contract(client):
    response = client.get("/api/stock/label-profiles")
    assert response.status_code == 200
    body = response.json()
    assert body["active"] == "srk_tags"
    names = {p["profile"] for p in body["profiles"]}
    assert {"srk_tags", "tagway"} <= names
    srk = next(p for p in body["profiles"] if p["profile"] == "srk_tags")
    assert srk["is_active"] is True
    assert srk["size_mm"] == [103.0, 36.0]
    # exactly the fields the UI reads
    assert {"profile", "display_name", "verified", "is_active", "custom", "size_mm"} <= set(srk)


def test_switch_active_profile_roundtrip(client):
    assert client.put("/api/stock/label-profiles/active", json={"name": "tagway"}).status_code == 200
    active = client.get("/api/stock/label-profiles/active").json()
    assert active["profile"] == "tagway"
    assert active["is_active"] is True

    # unknown tag is a clean 404
    assert client.put("/api/stock/label-profiles/active", json={"name": "nope"}).status_code == 404


def test_update_then_reset_a_profile(client):
    update = client.put(
        "/api/stock/label-profiles/tagway",
        json={"tspl": {"size_mm": [60, 30]}, "layout": {"text_x_mm": 5.0}},
    )
    assert update.status_code == 200, update.text
    assert update.json()["tspl"]["size_mm"] == [60.0, 30.0]

    fetched = client.get("/api/stock/label-profiles/tagway").json()
    assert fetched["tspl"]["size_mm"] == [60.0, 30.0]
    assert fetched["layout"]["text_x_mm"] == 5.0

    reset = client.post("/api/stock/label-profiles/tagway/reset", json={})
    assert reset.status_code == 200
    assert reset.json()["tspl"]["size_mm"] == [103.0, 36.0]

    # bad numbers are rejected with 400, not a 500
    bad = client.put("/api/stock/label-profiles/tagway", json={"tspl": {"size_mm": [1, 2]}})
    assert bad.status_code == 400


def test_create_and_delete_tag(client):
    created = client.post(
        "/api/stock/label-profiles",
        json={"name": "Tagway 68x26", "copy_from": "srk_tags"},
    )
    assert created.status_code == 200, created.text
    assert created.json()["profile"] == "tagway_68x26"
    assert created.json()["verified"] is False

    listed = client.get("/api/stock/label-profiles").json()["profiles"]
    assert next(p for p in listed if p["profile"] == "tagway_68x26")["custom"] is True

    # cannot delete a shipped tag
    assert client.delete("/api/stock/label-profiles/srk_tags").status_code == 400
    # can delete the one just made
    assert client.delete("/api/stock/label-profiles/tagway_68x26").status_code == 200
    assert client.get("/api/stock/label-profiles/tagway_68x26").status_code == 404


def test_preview_contract(client):
    response = client.post("/api/stock/label-profiles/srk_tags/preview", json={})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["profile"] == "srk_tags"
    assert body["rfid_epc"] == "4E4A00014001"
    assert "BITMAP" not in body["tspl"]
    assert body["tspl"].startswith("SIZE 103.0 mm,36.0 mm\n")
    assert 'RFID WRITE,0,H,0,12,EPC,"4E4A00014001"' in body["tspl"]

    assert client.post("/api/stock/label-profiles/nope/preview", json={}).status_code == 404


def test_get_unknown_profile_is_404(client):
    assert client.get("/api/stock/label-profiles/ghost").status_code == 404


def test_update_rejects_non_object_body(client):
    # a JSON array/string must not reach validate_profile_update
    assert client.put("/api/stock/label-profiles/tagway", json=[1, 2, 3]).status_code == 422
    assert client.put("/api/stock/label-profiles/tagway", json="nope").status_code == 422


def test_update_rejects_out_of_range_and_unknown_only(client):
    assert client.put(
        "/api/stock/label-profiles/tagway", json={"tspl": {"size_mm": [-5, 30]}}
    ).status_code == 400
    assert client.put(
        "/api/stock/label-profiles/tagway", json={"whatever": 1}
    ).status_code == 400


def test_delete_edge_cases(client):
    # shipped tags cannot be deleted
    assert client.delete("/api/stock/label-profiles/srk_tags").status_code == 400
    # a tag that does not exist
    assert client.delete("/api/stock/label-profiles/ghost").status_code == 400


def test_print_queue_accepts_profile_override(client, monkeypatch):
    """The stock list passes `profile`; the queued job must record it."""
    stored = {}

    item = {
        "id": "14001",
        "tag_number": 14001,
        "item_name": "RING",
        "purity": "22K",
        "touch": "916",
        "metal": "gold",
        "gross_weight_grams": 2.329,
        "net_weight_grams": 2.204,
        "huid": "DKDIW9",
        "size": "20",
        "addons": [],
    }

    class _Jobs:
        async def insert_one(self, doc):
            stored.update(doc)

        async def find_one(self, *args, **kwargs):
            return None

        async def find_one_and_update(self, *args, **kwargs):
            return None

    class _Settings:
        async def find_one(self, *args, **kwargs):
            return None

    class _Items:
        async def find_one(self, *args, **kwargs):
            return item

    class _DB:
        settings = _Settings()
        stock_items = _Items()
        print_jobs = _Jobs()

    monkeypatch.setattr(app_database, "db", _DB())
    monkeypatch.setattr(stock, "_stock_item_unavailable_reason", lambda it: None)
    monkeypatch.setattr(stock, "_sync_print_job_to_stock", AsyncMock(return_value=None))

    response = client.post(
        "/api/stock/print-queue",
        json={"tag_number": 14001, "profile": "tagway"},
    )
    assert response.status_code == 200, response.text
    assert stored["label_profile"] == "tagway"
    assert stored["tspl"].startswith("SIZE 103.0 mm,36.0 mm\n")
    assert stored["rfid_epc"] == "4E4A00014001"