"""Customer create must not collide on absent optional unique fields.

Regression for the live incident where every new customer was rejected with
"Customer with phone number <x> already exists" (or "... None already
exists"), although no customer had that phone. The customers collection has a
unique index on `munim_user_id`, the old-ERP id, and a sparse unique index
still indexes an explicit null. Dumping the full Customer model wrote
`munim_user_id: None` on every API-created customer, so the second one always
raised E11000 and the handler blamed the phone.
"""

import asyncio
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from pydantic import ValidationError  # noqa: E402
from pymongo.errors import DuplicateKeyError  # noqa: E402

from app.models.customer import CustomerCreate  # noqa: E402
from app.routers import customers  # noqa: E402


class FakeCustomers:
    """Minimal stand-in for the customers collection's unique indexes."""

    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.inserted = []
        self.forced_error = None

    async def find_one_and_update(self, query, update, upsert=False, return_document=False):
        for doc in self.rows:
            if all(doc.get(k) == v for k, v in query.items()):
                return doc
        if not upsert:
            return None
        doc = dict(update.get("$setOnInsert", {}))
        for key, value in query.items():
            doc.setdefault(key, value)
        self._insert(doc)
        return None

    async def insert_one(self, doc):
        self._insert(doc)
        return SimpleNamespace(inserted_id=doc.get("id"))

    def _insert(self, doc):
        if self.forced_error is not None:
            raise self.forced_error
        if "munim_user_id" in doc and any(
            "munim_user_id" in row
            and row.get("munim_user_id") == doc.get("munim_user_id")
            for row in self.rows
        ):
            raise DuplicateKeyError(
                "E11000 duplicate key error index: idx_customers_munim_user_id",
                11000,
                {"keyPattern": {"munim_user_id": 1}, "keyValue": {"munim_user_id": doc.get("munim_user_id")}},
            )
        if doc.get("contact"):
            for row in self.rows:
                if row.get("contact") == doc["contact"] and row.get("deleted_at") is None:
                    raise DuplicateKeyError(
                        "E11000 duplicate key error index: idx_customers_contact_unique",
                        11000,
                        {"keyPattern": {"contact": 1}, "keyValue": {"contact": doc["contact"]}},
                    )
        self.rows.append(doc)
        self.inserted.append(doc)


def _create(collection, **payload):
    customers.database.db = SimpleNamespace(customers=collection)
    return asyncio.run(customers.create_customer(None, CustomerCreate(**payload), None))


def test_create_with_phone_succeeds_when_only_a_null_munim_row_exists(monkeypatch):
    collection = FakeCustomers([
        {"id": "legacy", "name": "Pintubhai Sandh", "contact": "9173228055",
         "munim_user_id": None, "deleted_at": None},
    ])

    created = _create(collection, name="New Customer", contact="9409694805")

    assert created.contact == "9409694805"
    assert len(collection.rows) == 2
    assert "munim_user_id" not in collection.inserted[0]


def test_create_without_phone_succeeds_when_only_a_null_munim_row_exists():
    collection = FakeCustomers([
        {"id": "legacy", "name": "Pintubhai Sandh", "contact": "9173228055",
         "munim_user_id": None, "deleted_at": None},
    ])

    created = _create(collection, name="No Phone")

    assert created.contact is None
    assert len(collection.rows) == 2
    assert "munim_user_id" not in collection.inserted[0]


def test_real_phone_duplicate_still_reports_the_phone():
    collection = FakeCustomers([
        {"id": "c1", "name": "Existing", "contact": "9409694805", "deleted_at": None},
    ])

    with pytest.raises(HTTPException) as caught:
        _create(collection, name="Dupe", contact="9409694805")

    assert caught.value.status_code == 409
    assert caught.value.detail == "Customer with phone number 9409694805 already exists"


def test_unexpected_duplicate_key_does_not_blame_the_phone(monkeypatch):
    collection = FakeCustomers()
    collection.forced_error = DuplicateKeyError(
        "E11000 duplicate key error index: idx_customers_id",
        11000,
        {"keyPattern": {"id": 1}, "keyValue": {"id": "abc"}},
    )

    with pytest.raises(HTTPException) as caught:
        _create(collection, name="Unlucky", contact="9409694805")

    assert caught.value.status_code == 409
    assert "phone number" not in caught.value.detail.lower()


@pytest.mark.parametrize("value", ["none", "None", "null", "undefined", "   ", ""])
def test_junk_contact_strings_become_no_phone(value):
    assert CustomerCreate(name="A", contact=value).contact is None


def test_non_phone_contact_is_still_rejected():
    with pytest.raises(ValidationError):
        CustomerCreate(name="A", contact="call me")