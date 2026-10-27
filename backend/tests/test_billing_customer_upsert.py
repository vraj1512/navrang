import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from pymongo.errors import DuplicateKeyError

from app.routers import billing


class FakeCustomers:
    def __init__(self, rows, fail_update_with=None, fail_insert_with=None):
        self.rows = {row["id"]: row for row in rows}
        self.fail_update_with = fail_update_with
        self.fail_insert_with = fail_insert_with
        self.updates = []
        self.inserts = []

    async def find_one(self, query):
        if "id" in query:
            return self.rows.get(query["id"])
        if "contact" in query:
            for row in self.rows.values():
                if row.get("contact") == query["contact"] and row.get("deleted_at") is None:
                    return row
            return None
        if "name" in query:
            for row in self.rows.values():
                if row.get("name") == query["name"] and row.get("deleted_at") is None:
                    return row
            return None
        return None

    async def update_one(self, query, update):
        self.updates.append((query, update))
        if self.fail_update_with:
            raise self.fail_update_with

    async def insert_one(self, doc):
        self.inserts.append(doc)
        if self.fail_insert_with:
            raise self.fail_insert_with
        self.rows[doc["id"]] = doc


def test_upsert_customer_skips_contact_update_for_selected_customer():
    customers = FakeCustomers([
        {"_id": "cust-1", "id": "cust-1", "name": "Vivek", "contact": "8160037427", "deleted_at": None},
    ])
    billing.database.db = SimpleNamespace(customers=customers)

    result = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "cust-1",
        "customer_name": "Vivek",
        "customer_whatsapp": "",
        "customer_phone": "8160037427",
        "customer_address": "New address",
    }))

    assert result == "cust-1"
    assert len(customers.updates) == 1
    assert customers.updates[0][1]["$set"].get("address") == "New address"
    assert "contact" not in customers.updates[0][1]["$set"]


def test_upsert_customer_does_not_abort_invoice_on_update_conflict():
    customers = FakeCustomers(
        [{"_id": "cust-1", "id": "cust-1", "name": "Vivek", "contact": "1111111111", "deleted_at": None}],
        fail_update_with=DuplicateKeyError("contact collision"),
    )
    billing.database.db = SimpleNamespace(customers=customers)

    result = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "cust-1",
        "customer_name": "Vivek",
        "customer_whatsapp": "",
        "customer_phone": "2222222222",
        "customer_address": "New address",
    }))

    assert result == "cust-1"


def test_upsert_customer_handles_race_on_insert():
    customers = FakeCustomers(
        [{"_id": "cust-2", "id": "cust-2", "name": "Vivek", "contact": "8160037427", "deleted_at": None}],
        fail_insert_with=DuplicateKeyError("contact collision"),
    )
    billing.database.db = SimpleNamespace(customers=customers)

    result = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_name": "Vivek",
        "customer_whatsapp": "",
        "customer_phone": "8160037427",
    }))

    assert result == "cust-2"


def test_create_draft_invoice_is_idempotent_by_key(monkeypatch):
    existing = {
        "_id": "draft-1",
        "id": "draft-1",
        "status": "Draft",
        "idempotency_key": "key-abc",
        "customer_name": "Vivek",
        "items": [],
        "grand_total": 0,
        "deleted_at": None,
    }
    invoices = SimpleNamespace(
        find_one=AsyncMock(return_value=existing),
        insert_one=AsyncMock(),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(
        invoices=invoices,
        customers=SimpleNamespace(find_one=AsyncMock(return_value=None), insert_one=AsyncMock(), update_one=AsyncMock()),
        locations=SimpleNamespace(update_one=AsyncMock()),
    ))
    audit = AsyncMock()
    monkeypatch.setattr(billing, "create_audit_log", audit)

    result = asyncio.run(billing.create_draft_invoice(
        billing.InvoiceCreate(customer_name="Vivek", idempotency_key="key-abc"),
        request=SimpleNamespace(headers={}, query_params={}, cookies={}),
        current_user={"id": "user-1", "username": "vivek"},
    ))

    assert result["id"] == "draft-1"
    invoices.insert_one.assert_not_awaited()
    audit.assert_not_awaited()



def test_upsert_customer_persists_occasions_for_a_new_customer():
    customers = FakeCustomers([])
    billing.database.db = SimpleNamespace(customers=customers)

    result = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_name": "New Customer",
        "customer_whatsapp": "9876543210",
        "customer_birthday": "1990-01-01",
        "customer_anniversary": "2010-01-01",
    }))

    assert result == customers.inserts[0]["id"]
    assert customers.inserts[0]["birthday"] == "1990-01-01"
    assert customers.inserts[0]["anniversary"] == "2010-01-01"


def test_upsert_customer_updates_occasions_without_touching_other_profile_fields():
    customers = FakeCustomers([
        {"_id": "cust-1", "id": "cust-1", "name": "Vivek", "contact": "8160037427",
         "birthday": "1990-01-01", "anniversary": None, "deleted_at": None},
    ])
    billing.database.db = SimpleNamespace(customers=customers)

    asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "cust-1",
        "customer_name": "Vivek",
        "customer_birthday": "1991-02-02",
        "customer_anniversary": "2012-03-04",
        "customer_address": "",
    }))

    updated = customers.updates[0][1]["$set"]
    assert updated["birthday"] == "1991-02-02"
    assert updated["anniversary"] == "2012-03-04"
    assert "address" not in updated
