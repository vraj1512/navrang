"""Address queue: who is listed, in what order, and the partial write.

A wrong queue silently tells the owner the address book is complete, and a
sloppy partial write erases a field the operator never touched. Both are pinned
here against an in-process Mongo stand-in rather than a live database.
"""

import asyncio
import json
import os
import re
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app import database
from app.routers import customer_address_queue as queue


# --------------------------------------------------------------------------
# A tiny Mongo stand-in: $and, $or, $nor, $in, $exists, $regex and equality.
# --------------------------------------------------------------------------
def _matches(doc, query):
    if not query:
        return True
    for key, condition in query.items():
        if key == "$and":
            if not all(_matches(doc, clause) for clause in condition):
                return False
        elif key == "$or":
            if not any(_matches(doc, clause) for clause in condition):
                return False
        elif key == "$nor":
            if any(_matches(doc, clause) for clause in condition):
                return False
        elif key == "$expr":
            # The queue's only expression is "no street line". Use the Python
            # twin so the stand-in and the real query agree on Dhandhusar.
            from app.services.customer_directory_filters import has_street
            if has_street(doc):
                return False
        else:
            value = doc.get(key)
            if isinstance(condition, dict):
                if "$regex" in condition:
                    flags = re.IGNORECASE if "i" in str(condition.get("$options", "")) else 0
                    if not isinstance(value, str) or not re.fullmatch(condition["$regex"], value, flags):
                        return False
                elif "$in" in condition:
                    if value not in condition["$in"]:
                        return False
                elif "$exists" in condition:
                    if condition["$exists"] != (key in doc):
                        return False
                elif "$ne" in condition:
                    if value == condition["$ne"]:
                        return False
                else:
                    return False
            elif value != condition:
                return False
    return True


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, key, direction=1):
        self._docs.sort(key=lambda doc: str(doc.get(key) or ""), reverse=direction < 0)
        return self

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for doc in self._docs:
            yield doc


class _Collection:
    def __init__(self, docs):
        self.docs = [dict(doc) for doc in docs]

    def find(self, query=None, projection=None):  # noqa: ARG002 - projection ignored
        return _Cursor([doc for doc in self.docs if _matches(doc, query or {})])

    async def find_one(self, query, projection=None):  # noqa: ARG002
        for doc in self.docs:
            if _matches(doc, query or {}):
                return dict(doc)
        return None

    async def count_documents(self, query):
        return len([doc for doc in self.docs if _matches(doc, query or {})])

    async def update_one(self, query, update):
        for doc in self.docs:
            if _matches(doc, query or {}):
                doc.update(update.get("$set", {}))
                return SimpleNamespace(modified_count=1, matched_count=1)
        return SimpleNamespace(modified_count=0, matched_count=0)

    async def insert_one(self, document, session=None):  # noqa: ARG002
        self.docs.append(dict(document))
        return SimpleNamespace(inserted_id=document.get("id"))


# --------------------------------------------------------------------------
# Fixtures
# --------------------------------------------------------------------------
CUSTOMERS = [
    {
        # Missing everything: first bucket.
        "id": "c1",
        "name": "Bhavna Shah",
        "contact": "9825011111",
        "address": "",
        "village": "",
        "city": "",
        "state": "Gujarat",
        "pincode": "",
        "family_id": "fam-1",
        "munim_user_id": None,
        "deleted_at": None,
    },
    {
        # Street address present, pincode missing: second bucket.
        "id": "c2",
        "name": "Arjun Patel",
        "contact": "9825022222",
        "address": "12 Ring Road",
        "village": "",
        "city": "Surat",
        "state": "Gujarat",
        "pincode": "",
        "family_id": None,
        "munim_user_id": None,
        "deleted_at": None,
    },
    {
        # Complete: never in the queue.
        "id": "c3",
        "name": "Chirag Desai",
        "contact": "9825033333",
        "address": "4 Station Road",
        "village": "Olpad",
        "city": "Surat",
        "state": "Gujarat",
        "pincode": "394540",
        "family_id": None,
        "munim_user_id": None,
        "deleted_at": None,
    },
    {
        # Village only: no street line, so still needs a deliverable address.
        "id": "c4",
        "name": "Deepa Mehta",
        "contact": "9825044444",
        "address": None,
        "village": "Olpad",
        "city": "",
        "state": None,
        "pincode": "394540",
        "family_id": None,
        "munim_user_id": None,
        "deleted_at": None,
    },
    {
        # No address but a pincode: first bucket, sorts first by name.
        "id": "c5",
        "name": "Anil Joshi",
        "contact": "9825055555",
        "address": None,
        "village": None,
        "city": None,
        "state": None,
        "pincode": "395001",
        "family_id": None,
        "munim_user_id": "MUN-9",
        "deleted_at": None,
    },
    {
        # Legacy "NA" junk is still a missing address.
        "id": "c6",
        "name": "Naresh Vora",
        "contact": "9825066666",
        "address": " NA ",
        "village": "n/a",
        "city": "",
        "state": "",
        "pincode": " ",
        "family_id": None,
        "munim_user_id": None,
        "deleted_at": None,
    },
    {
        # Soft-deleted: must be invisible.
        "id": "c7",
        "name": "Aakash Trivedi",
        "contact": "9825077777",
        "address": "",
        "village": "",
        "city": "",
        "pincode": "",
        "family_id": None,
        "munim_user_id": None,
        "deleted_at": "2026-01-01T00:00:00",
    },
]


def _fake_db():
    return SimpleNamespace(
        customers=_Collection(CUSTOMERS),
        audit_logs=_Collection([]),
        # Empty invoice audience: no IE1-only customers, the L4 guard is a no-op.
        invoices=SimpleNamespace(distinct=AsyncMock(return_value=[])),
    )


@pytest.fixture
def db(monkeypatch):
    fake = _fake_db()
    monkeypatch.setattr(database, "db", fake)
    return fake


def _request():
    return SimpleNamespace(client=None, headers={}, cookies={}, query_params={})


def _load(limit=300):
    return asyncio.run(queue.list_address_queue(request=_request(), limit=limit, _={"id": "u1", "username": "owner"}))


def _patch(customer_id, **fields):
    return asyncio.run(
        queue.update_customer_address(
            customer_id,
            queue.AddressUpdate(**fields),
            _request(),
            current_user={"id": "u1", "username": "owner"},
        )
    )


# --------------------------------------------------------------------------
# Queue membership and counts
# --------------------------------------------------------------------------
def test_queue_lists_only_customers_with_a_gap(db):
    ids = [item["id"] for item in _load()["items"]]
    assert "c3" not in ids  # complete
    assert "c7" not in ids  # soft deleted
    assert set(ids) == {"c1", "c2", "c4", "c5", "c6"}


def test_counts_cover_the_whole_active_base(db):
    counts = _load()["counts"]
    assert counts == {"no_address": 4, "no_pincode": 3, "total": 5}


def test_no_address_first_then_name(db):
    names = [item["name"] for item in _load()["items"]]
    # First bucket sorted by name, then the pincode-only bucket.
    assert names == ["Anil Joshi", "Bhavna Shah", "Deepa Mehta", "Naresh Vora", "Arjun Patel"]


def test_limit_truncates_without_dropping_the_counts(db):
    result = _load(limit=2)
    assert [item["id"] for item in result["items"]] == ["c5", "c1"]
    assert result["counts"]["total"] == 5


def test_item_shape_is_the_frontend_contract(db):
    item = _load()["items"][0]
    assert set(item) == set(queue.SUMMARY_FIELDS)
    assert item["munim_user_id"] == "MUN-9"


def test_blank_helpers_agree_with_the_query(db):
    assert queue._needs(CUSTOMERS[0]) == {"no_address": True, "no_pincode": True}
    assert queue._needs(CUSTOMERS[2]) == {"no_address": False, "no_pincode": False}
    assert queue._needs(CUSTOMERS[3]) == {"no_address": True, "no_pincode": False}
    assert queue._needs(CUSTOMERS[5]) == {"no_address": True, "no_pincode": True}


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------
@pytest.mark.parametrize("pincode", ["12345", "1234567", "39500a", "395-03"])
def test_pincode_must_be_exactly_six_digits(pincode):
    with pytest.raises(ValidationError):
        queue.AddressUpdate(pincode=pincode)


def test_blank_pincode_is_allowed_as_an_explicit_clear():
    assert queue.AddressUpdate(pincode="   ").pincode == ""


def test_address_length_limits():
    with pytest.raises(ValidationError):
        queue.AddressUpdate(address="x" * 501)
    with pytest.raises(ValidationError):
        queue.AddressUpdate(village="x" * 101)
    with pytest.raises(ValidationError):
        queue.AddressUpdate(city="x" * 101)
    with pytest.raises(ValidationError):
        queue.AddressUpdate(state="x" * 101)


def test_unknown_field_is_rejected():
    with pytest.raises(ValidationError):
        queue.AddressUpdate(phone="9825099999")


def test_text_is_trimmed():
    parsed = queue.AddressUpdate(address="  12 Ring Road  ", city=" Surat ")
    assert parsed.address == "12 Ring Road"
    assert parsed.city == "Surat"


# --------------------------------------------------------------------------
# Partial update
# --------------------------------------------------------------------------
def test_update_writes_supplied_fields_and_timestamp_only(db):
    before = {doc["id"]: dict(doc) for doc in db.customers.docs}

    result = _patch("c1", address="7 Ghod Dod Road")

    saved = next(doc for doc in db.customers.docs if doc["id"] == "c1")
    assert saved["address"] == "7 Ghod Dod Road"
    assert saved["village"] == before["c1"]["village"]
    assert saved["pincode"] == before["c1"]["pincode"]
    assert saved["contact"] == before["c1"]["contact"]
    assert saved["updated_at"]
    assert result["id"] == "c1"
    assert result["address"] == "7 Ghod Dod Road"


def test_update_can_clear_a_field(db):
    _patch("c2", pincode="")
    saved = next(doc for doc in db.customers.docs if doc["id"] == "c2")
    assert saved["pincode"] == ""
    assert saved["address"] == "12 Ring Road"


def test_full_address_patch(db):
    result = _patch(
        "c1",
        address="7 Ghod Dod Road",
        village="Piplod",
        city="Surat",
        state="Gujarat",
        pincode="395007",
    )
    assert result["pincode"] == "395007"
    assert result["village"] == "Piplod"
    assert queue._needs(result) == {"no_address": False, "no_pincode": False}


def test_missing_customer_is_404(db):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as raised:
        _patch("nope", address="Somewhere")
    assert raised.value.status_code == 404


def test_empty_body_is_400(db):
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as raised:
        asyncio.run(
            queue.update_customer_address(
                "c1",
                queue.AddressUpdate(),
                _request(),
                current_user={"id": "u1", "username": "owner"},
            )
        )
    assert raised.value.status_code == 400


def test_update_is_audited(db):
    _patch("c1", address="7 Ghod Dod Road")
    entries = db.audit_logs.docs
    assert len(entries) == 1
    assert entries[0]["action"] == "customer_address_update"
    assert entries[0]["resource_id"] == "c1"
    assert json.loads(json.dumps(entries[0]["details"]))["fields"] == ["address"]