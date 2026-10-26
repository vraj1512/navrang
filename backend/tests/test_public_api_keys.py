"""Public API keys: the one string that guards the customer list.

A key test is really an answer to three questions: is the secret stored in a
form that cannot leak (hash plus prefix, never the key), does a revoked key
stop working at once, and can an outsider read anything without a key. Each is
pinned below.

Nothing here touches Mongo. A small in-process stand-in covers the handful of
Motor calls the service and the public router make, so the tests exercise the
real functions and the real routes rather than a mock that agrees with itself.
"""

import os
import uuid

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.dependencies import require_admin, require_billing_view
from app.services import api_keys_service
from app.utils.security import hash_string


# ── an in-process Mongo stand-in ────────────────────────────────────────────

def _matches(doc, query):
    """Equality, plus the $or / $in the public messages query uses."""
    for key, condition in (query or {}).items():
        if key == "$or":
            if not any(_matches(doc, branch) for branch in condition):
                return False
            continue
        if isinstance(condition, dict) and "$in" in condition:
            if doc.get(key) not in condition["$in"]:
                return False
            continue
        if doc.get(key) != condition:
            return False
    return True


class _Cursor:
    def __init__(self, docs):
        self._docs = [dict(d) for d in docs]

    def sort(self, key, direction=1):
        self._docs.sort(key=lambda d: d.get(key) or "", reverse=direction == -1)
        return self

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for doc in self._docs:
            yield doc


class Result:
    def __init__(self, matched=0, modified=0, deleted=0):
        self.matched_count = matched
        self.modified_count = modified
        self.deleted_count = deleted


class FakeCollection:
    """Behaves like the couple of Motor calls this feature actually makes."""

    def __init__(self, docs=None):
        self.docs = [dict(d) for d in (docs or [])]

    def find(self, query=None, projection=None):  # noqa: ARG002 - projection ignored
        return _Cursor([d for d in self.docs if _matches(d, query or {})])

    async def find_one(self, query=None, projection=None):  # noqa: ARG002
        for d in self.docs:
            if _matches(d, query or {}):
                return dict(d)
        return None

    async def insert_one(self, doc):
        self.docs.append(dict(doc))
        return Result(matched=1)

    async def update_one(self, query, update, **kwargs):  # noqa: ARG002
        for d in self.docs:
            if _matches(d, query or {}):
                for key, value in (update.get("$set") or {}).items():
                    d[key] = value
                return Result(matched=1, modified=1)
        return Result()


@pytest.fixture
def store(monkeypatch):
    """A fake database wired into both the service and the public router."""
    from app.routers import public_api

    keys = FakeCollection()
    events = FakeCollection()
    messages = FakeCollection()
    fake_db = SimpleNamespace(
        db=SimpleNamespace(
            api_keys=keys, whatsapp_events=events, whatsapp_messages=messages
        )
    )
    monkeypatch.setattr(api_keys_service, "database", fake_db)
    monkeypatch.setattr(public_api, "database", fake_db)
    return SimpleNamespace(keys=keys, events=events, messages=messages)


@pytest.fixture
def client(store):
    """The real routers on a throwaway app, without the full server lifespan."""
    from app.routers import public_api

    app = FastAPI()
    app.include_router(public_api.public_router)
    app.include_router(public_api.router)
    # Admin routes normally need a session; the keys they manage are the
    # subject here, not the wall in front of them.
    app.dependency_overrides[require_admin] = lambda: {"username": "admin"}
    app.dependency_overrides[require_billing_view] = lambda: {"username": "admin"}
    with TestClient(app) as test_client:
        yield test_client


# ── key creation and storage ────────────────────────────────────────────────

def test_create_returns_full_key_but_stores_only_prefix_and_hash(store):
    result = run(api_keys_service.create_key("Dealer dashboard", {"username": "admin"}))

    full = result["key"]
    assert full.startswith("njw_live_")
    # "njw_live_" is 9 chars; token_urlsafe(24) adds 32.
    assert len(full) == len("njw_live_") + 32
    assert result["prefix"] == full[:10]
    assert result["scopes"] == ["read"]

    stored = store.keys.docs[0]
    assert set(stored).isdisjoint({"key"}), "the full key must never be stored"
    assert stored["key_hash"] == hash_string(full)
    assert stored["prefix"] == full[:10]
    assert stored["revoked"] is False
    assert stored["created_by"] == "admin"


def test_create_rejects_a_blank_name(store):
    with pytest.raises(ValueError):
        run(api_keys_service.create_key("   ", {"username": "admin"}))
    assert store.keys.docs == []


# ── authentication ──────────────────────────────────────────────────────────

def test_authenticate_accepts_a_valid_key(store):
    result = run(api_keys_service.create_key("Tool", {"username": "admin"}))
    record = run(api_keys_service.authenticate(result["key"]))
    assert record is not None
    assert record["id"] == result["id"]


def test_authenticate_rejects_unknown_and_malformed(store):
    run(api_keys_service.create_key("Tool", {"username": "admin"}))
    assert run(api_keys_service.authenticate("njw_live_" + "x" * 32)) is None
    assert run(api_keys_service.authenticate("not-a-key")) is None
    assert run(api_keys_service.authenticate("")) is None
    assert run(api_keys_service.authenticate(None)) is None


def test_authenticate_records_last_used_at(store):
    result = run(api_keys_service.create_key("Tool", {"username": "admin"}))
    assert store.keys.docs[0]["last_used_at"] is None

    run(api_keys_service.authenticate(result["key"]))
    assert store.keys.docs[0]["last_used_at"]


# ── revocation ──────────────────────────────────────────────────────────────

def test_revoke_sets_flags_and_stops_the_key(store):
    result = run(api_keys_service.create_key("Tool", {"username": "admin"}))
    revoked = run(api_keys_service.revoke_key(result["id"]))

    assert revoked is not None
    assert revoked["revoked"] is True
    assert store.keys.docs[0]["revoked"] is True
    assert store.keys.docs[0]["revoked_at"]
    assert run(api_keys_service.authenticate(result["key"])) is None


def test_revoke_unknown_id_returns_none(store):
    assert run(api_keys_service.revoke_key(str(uuid.uuid4()))) is None


# ── masked listing ──────────────────────────────────────────────────────────

def test_masked_list_never_leaks_key_or_hash(store):
    result = run(api_keys_service.create_key("Tool", {"username": "admin"}))
    rows = run(api_keys_service.list_keys())

    assert len(rows) == 1
    row = rows[0]
    assert row["name"] == "Tool"
    assert row["prefix"] == result["prefix"]
    assert "key" not in row
    assert "key_hash" not in row
    assert result["key"] not in str(row)


def test_list_is_empty_on_an_empty_database(store):
    assert run(api_keys_service.list_keys()) == []


# ── public endpoints ────────────────────────────────────────────────────────

def test_ping_requires_a_key(client):
    assert client.get("/api/v1/ping").status_code == 401
    assert client.get("/api/v1/ping", headers={"X-API-Key": "nope"}).status_code == 401

    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    ok = client.get("/api/v1/ping", headers={"X-API-Key": created["key"]})
    assert ok.status_code == 200
    assert ok.json() == {"ok": True, "scope": "read"}


def test_conversations_are_grouped_newest_first(client, store):
    store.events.docs = [
        {"kind": "inbound", "phone_key": "9876543210", "profile_name": "Anita",
         "text": "hello", "received_at": "2026-01-01T10:00:00+05:30"},
        {"kind": "inbound", "phone_key": "9876543210", "profile_name": "Anita",
         "text": "and again", "received_at": "2026-01-02T10:00:00+05:30"},
        {"kind": "inbound", "phone_key": "9123456789", "profile_name": "Bharat",
         "text": "hi", "received_at": "2026-01-03T10:00:00+05:30"},
    ]
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    body = client.get("/api/v1/conversations", headers={"X-API-Key": created["key"]}).json()

    assert [row["phone"] for row in body] == ["9123456789", "9876543210"]
    assert body[1]["last_text"] == "and again"
    assert body[1]["name"] == "Anita"


def test_conversations_are_empty_on_an_empty_database(client):
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    body = client.get("/api/v1/conversations", headers={"X-API-Key": created["key"]}).json()
    assert body == []


def test_messages_merge_both_sides_newest_first(client, store):
    store.events.docs = [
        {"kind": "inbound", "phone_key": "9876543210", "text": "hello",
         "received_at": "2026-01-01T10:00:00+05:30"},
        {"kind": "status", "phone_key": "9876543210", "text": "ignored",
         "received_at": "2026-01-04T10:00:00+05:30"},
    ]
    store.messages.docs = [
        {"phone_key": "9876543210", "direction": "out", "text": "welcome",
         "sent_at": "2026-01-02T10:00:00+05:30", "status": "delivered"},
    ]
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    body = client.get(
        "/api/v1/messages", params={"phone": "9876543210"},
        headers={"X-API-Key": created["key"]},
    ).json()

    assert [row["text"] for row in body] == ["welcome", "hello"]
    assert body[0]["direction"] == "out"
    assert body[0]["status"] == "delivered"
    assert body[1]["direction"] == "in"


def test_messages_are_empty_on_an_empty_database(client):
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    body = client.get(
        "/api/v1/messages", params={"phone": "9876543210"},
        headers={"X-API-Key": created["key"]},
    ).json()
    assert body == []


def test_revoked_key_is_refused_by_the_public_api(client, store):
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    client.delete(f"/whatsapp/api-keys/{created['id']}")
    refused = client.get("/api/v1/ping", headers={"X-API-Key": created["key"]})
    assert refused.status_code == 401
    assert refused.json()["detail"] == "Invalid API key."


def test_admin_list_is_masked(client):
    created = client.post("/whatsapp/api-keys", json={"name": "Tool"}).json()
    body = client.get("/whatsapp/api-keys").json()
    assert body["total"] == 1
    assert "key" not in body["keys"][0]
    assert body["keys"][0]["prefix"] == created["prefix"]


# ── runner ──────────────────────────────────────────────────────────────────

def run(coro):
    """Drive one service coroutine to completion in its own loop."""
    import asyncio

    return asyncio.new_event_loop().run_until_complete(coro)
