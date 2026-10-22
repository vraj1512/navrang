"""HTTP contract tests for saving a batch of captured business cards.

This is the point where a pile of photographed cards actually becomes supplier
records, and it is where two of the worst bugs of this feature lived:

  - the whole batch was lost to a single bad card. Cards were validated as a
    typed list, which pydantic checks all-or-nothing, so one stray character in
    one card returned 422 and threw away every card just photographed.
  - the exhibition details never saved. Supplier — the model actually written to
    Mongo — did not declare booth, specialities, making charge, wastage, notes
    or card images, and it is configured to ignore unknown fields, so all of it
    was silently discarded on the way to the database.

Both are pinned below. The route is driven through a TestClient with the auth
dependency and the collection replaced, so this covers real routing, request
parsing, per-card validation and the fields that reach the database.
"""
import re
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import database as app_database
from app.dependencies import require_supplier_access
from app.routers import suppliers as suppliers_module


def _query_matches(document, query):
    """Minimal MongoDB query matching: equality, plus the name $regex lookup."""
    for key, expected in query.items():
        actual = document.get(key)
        if isinstance(expected, dict) and "$regex" in expected:
            flags = re.IGNORECASE if expected.get("$options") == "i" else 0
            if not re.search(expected["$regex"], actual or "", flags):
                return False
        elif actual != expected:
            return False
    return True


class _FakeSuppliers:
    def __init__(self, documents=None):
        self.documents = list(documents or [])
        self.inserted = []

    async def find_one(self, query, *args, **kwargs):
        for document in self.documents:
            if _query_matches(document, query):
                return document
        return None

    async def insert_one(self, document):
        self.documents.append(document)
        self.inserted.append(document)
        return type("Result", (), {"inserted_id": document.get("id")})()


class _FakeDB:
    def __init__(self, documents=None):
        self.suppliers = _FakeSuppliers(documents)


@pytest.fixture()
def saved():
    """A fake collection the test can inspect after the request."""
    return _FakeSuppliers()


@pytest.fixture()
def client(monkeypatch, saved):
    monkeypatch.setattr(app_database, "db", _FakeDB())
    # Route writes to the collection the test can read back.
    monkeypatch.setattr(app_database.db, "suppliers", saved)
    monkeypatch.setattr(suppliers_module, "create_audit_log", AsyncMock(return_value=None))

    app = FastAPI()
    app.include_router(suppliers_module.router, prefix="/api")
    app.dependency_overrides[require_supplier_access] = lambda: {
        "username": "tester", "role": "admin",
    }
    with TestClient(app) as test_client:
        yield test_client


def _post(client, cards):
    return client.post("/api/suppliers/card-capture/bulk", json={"cards": cards})


def _good_card(**overrides):
    card = {
        "name": "Satvam Gold",
        "contact": "9819827731",
        "gst_number": "24AAKFN2459A1ZK",
        "address": "Shop No. 4, Mirza Street",
        "city": "Mumbai",
        "state": "Maharashtra",
        "pin_code": "400003",
        "specialities": ["RING", "CHAIN"],
        "booth": "A-27",
        "event": "GGJS 2026",
        "making_charge": 850,
        "wastage_percent": 8,
        "notes": "antique jadau",
        "card_images": ["https://cdn.example/card-front.jpg"],
        "card_raw_text": "Satvam Gold\nSubhash Mehta",
    }
    card.update(overrides)
    return card


def test_a_captured_card_is_saved_with_all_its_exhibition_details(client, saved):
    """The details that were silently dropped must reach the database."""
    response = _post(client, [_good_card()])
    assert response.status_code == 200

    body = response.json()
    assert len(body["saved"]) == 1
    assert body["skipped"] == []

    stored = saved.inserted[0]
    assert stored["name"] == "Satvam Gold"
    assert stored["specialities"] == ["RING", "CHAIN"]
    assert stored["booth"] == "A-27"
    assert stored["event"] == "GGJS 2026"
    assert stored["making_charge"] == 850
    assert stored["wastage_percent"] == 8
    assert stored["notes"] == "antique jadau"
    assert stored["card_images"] == ["https://cdn.example/card-front.jpg"]
    assert stored["card_raw_text"] == "Satvam Gold\nSubhash Mehta"


def test_one_bad_card_does_not_lose_the_whole_batch(client, saved):
    """The all-or-nothing failure: a single bad card must not 422 the batch.

    Each card carries a DIFFERENT unusable value, so this proves that every
    kind of bad field is survivable rather than just one. GSTINs are left
    distinct/none here on purpose — reusing one would make the later cards
    legitimate duplicates and hide what is being tested.
    """
    response = _post(client, [
        _good_card(name="Satvam Gold"),
        _good_card(name="Bombay Jewellers", contact="12345", gst_number=None),
        _good_card(name="Kalyan Gems", pin_code="11", gst_number=None),
        _good_card(name="Surat Diamonds", gst_number="NOTAGSTIN"),
    ])
    assert response.status_code == 200

    body = response.json()
    # Every card still becomes a supplier; none are refused outright.
    assert len(body["saved"]) == 4
    assert {entry["name"] for entry in body["saved"]} == {
        "Satvam Gold", "Bombay Jewellers", "Kalyan Gems", "Surat Diamonds",
    }
    assert len(saved.inserted) == 4


def test_two_cards_for_the_same_gstin_do_not_both_save(client, saved):
    """Two cards from the same firm must not create two supplier records."""
    response = _post(client, [
        _good_card(name="Satvam Gold"),
        _good_card(name="Satvam Gold (Booth 2)"),
    ])
    assert response.status_code == 200

    body = response.json()
    assert len(body["saved"]) == 1
    assert body["skipped"][0]["reason"] == "already exists"
    assert len(saved.inserted) == 1


def test_an_unusable_phone_is_parked_in_notes_not_rejected(client, saved):
    """A landline is a real number, just not a 10-digit mobile."""
    response = _post(client, [_good_card(contact="02892-266145")])
    assert response.status_code == 200
    assert len(response.json()["saved"]) == 1

    stored = saved.inserted[0]
    assert stored["contact"] is None
    assert "02892-266145" in stored["notes"]


def test_an_unusable_pin_is_parked_in_notes_not_rejected(client, saved):
    response = _post(client, [_good_card(pin_code="11001")])
    assert response.status_code == 200

    stored = saved.inserted[0]
    assert stored["pin_code"] is None
    assert "11001" in stored["notes"]


def test_a_malformed_gstin_is_parked_in_notes_not_rejected(client, saved):
    """A wrong tax id must never be saved as if it were valid."""
    response = _post(client, [_good_card(gst_number="NOTAGSTIN")])
    assert response.status_code == 200

    stored = saved.inserted[0]
    assert stored["gst_number"] is None
    assert "NOTAGSTIN" in stored["notes"]


def test_blank_fields_are_stored_as_null_not_empty_strings(client, saved):
    response = _post(client, [_good_card(address="", city="", booth="", notes="")])
    assert response.status_code == 200

    stored = saved.inserted[0]
    assert stored["address"] is None
    assert stored["city"] is None
    assert stored["booth"] is None
    assert stored["notes"] is None


def test_a_card_with_no_name_is_skipped_with_a_reason(client, saved):
    response = _post(client, [_good_card(), _good_card(name="   ")])
    assert response.status_code == 200

    body = response.json()
    assert len(body["saved"]) == 1
    assert len(body["skipped"]) == 1
    assert body["skipped"][0]["reason"] == "missing name"
    assert len(saved.inserted) == 1


def test_a_supplier_that_already_exists_is_skipped_by_name(client, saved):
    saved.documents.append({
        "id": "existing", "name": "Satvam Gold",
        "gst_number": None, "deleted_at": None,
    })
    response = _post(client, [_good_card(gst_number=None)])
    assert response.status_code == 200

    body = response.json()
    assert body["saved"] == []
    assert body["skipped"][0]["reason"] == "already exists"
    assert saved.inserted == []


def test_a_supplier_that_already_exists_is_skipped_by_gstin(client, saved):
    """Matching on the tax id catches the same firm under a different name."""
    saved.documents.append({
        "id": "existing", "name": "Some Other Name",
        "gst_number": "24AAKFN2459A1ZK", "deleted_at": None,
    })
    response = _post(client, [_good_card(name="Satvam Gold Trading")])
    assert response.status_code == 200

    body = response.json()
    assert body["saved"] == []
    assert body["skipped"][0]["reason"] == "already exists"


def test_a_soft_deleted_supplier_does_not_block_a_new_one(client, saved):
    saved.documents.append({
        "id": "deleted", "name": "Satvam Gold",
        "gst_number": None, "deleted_at": "2026-01-01T00:00:00+05:30",
    })
    response = _post(client, [_good_card(gst_number=None)])
    assert response.status_code == 200
    assert len(response.json()["saved"]) == 1


def test_the_summary_counts_match_what_happened(client):
    response = _post(client, [
        _good_card(name="Satvam Gold"),
        _good_card(name="   "),
    ])
    body = response.json()
    assert body["message"] == "Saved 1 supplier(s), skipped 1"


def test_a_card_missing_entirely_is_rejected(client):
    response = _post(client, [])
    assert response.status_code in (400, 422)
