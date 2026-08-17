import asyncio
import os

import pytest
from pymongo.errors import OperationFailure


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app import database


class FakeCollection:
    def __init__(self, name, calls, fail_index=None):
        self.name = name
        self.calls = calls
        self.fail_index = fail_index

    async def create_index(self, fields, **kwargs):
        self.calls.append((self.name, fields, kwargs))
        if kwargs.get("name") == self.fail_index:
            raise OperationFailure("index build failed", code=67)
        return kwargs.get("name")

    async def drop_index(self, name):
        self.calls.append((self.name, "drop", {"name": name}))

    async def update_many(self, query, update):
        self.calls.append((self.name, "update_many", {"query": query, "update": update}))


class FakeDatabase:
    def __init__(self, fail_index=None):
        self.calls = []
        self.fail_index = fail_index
        self.collections = {}

    def __getattr__(self, name):
        if name not in self.collections:
            self.collections[name] = FakeCollection(name, self.calls, self.fail_index)
        return self.collections[name]


def test_invoice_number_index_preserves_cancelled_history_and_guards_finalized(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = [
        (fields, kwargs) for collection, fields, kwargs in fake_db.calls
        if collection == "invoices" and kwargs.get("name") == "idx_invoices_finalized_number_v2"
    ]
    assert calls == [([("invoice_number", 1), ("status", 1)], {
        "unique": True,
        "name": "idx_invoices_finalized_number_v2",
        "partialFilterExpression": {
            "invoice_number": {"$type": "string"},
            "status": "Finalized",
        },
    })]
    create_position = next(
        index for index, call in enumerate(fake_db.calls)
        if call[0] == "invoices" and call[2].get("name") == "idx_invoices_finalized_number_v2"
    )
    drop_position = next(
        index for index, call in enumerate(fake_db.calls)
        if call == ("invoices", "drop", {"name": "idx_invoices_number"})
    )
    assert create_position < drop_position


def test_live_supplier_return_item_is_unique(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = [
        kwargs for collection, _fields, kwargs in fake_db.calls
        if collection == "supplier_returns"
        and kwargs.get("name") == "idx_supplier_returns_live_entry_item"
    ]
    assert calls == [{
        "unique": True,
        "name": "idx_supplier_returns_live_entry_item",
        "partialFilterExpression": {
            "deleted_at": None,
            "entry_id": {"$type": "string"},
            "item_index": {"$type": "number"},
        },
    }]


def test_hallmark_dispatch_and_returned_huid_indexes_are_unique(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = {
        kwargs.get("name"): (collection, fields, kwargs)
        for collection, fields, kwargs in fake_db.calls
        if kwargs.get("name", "").startswith("idx_hallmark_")
    }
    assert calls["idx_hallmark_dispatches_id"][2]["unique"] is True
    assert calls["idx_hallmark_dispatches_number"][2]["unique"] is True
    assert calls["idx_hallmark_huid_claims_huid"] == (
        "hallmark_huid_claims",
        "huid",
        {"unique": True, "name": "idx_hallmark_huid_claims_huid"},
    )


def test_order_payment_idempotency_only_indexes_string_keys(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = [
        kwargs for collection, _fields, kwargs in fake_db.calls
        if collection == "order_payments"
        and kwargs.get("name") == "idx_order_payments_idempotency"
    ]
    assert calls == [{
        "unique": True,
        "name": "idx_order_payments_idempotency",
        "partialFilterExpression": {"idempotency_key": {"$type": "string"}},
    }]


def test_debit_and_installment_payment_idempotency_only_index_string_keys(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = {
        (collection, kwargs.get("name")): kwargs
        for collection, _fields, kwargs in fake_db.calls
        if kwargs.get("name") in {
            "idx_debit_payments_idempotency",
            "idx_installment_payments_idempotency",
        }
    }
    assert calls == {
        ("customer_debit_payments", "idx_debit_payments_idempotency"): {
            "unique": True,
            "name": "idx_debit_payments_idempotency",
            "partialFilterExpression": {"idempotency_key": {"$type": "string"}},
        },
        ("installment_payments", "idx_installment_payments_idempotency"): {
            "unique": True,
            "name": "idx_installment_payments_idempotency",
            "partialFilterExpression": {"idempotency_key": {"$type": "string"}},
        },
    }


def test_cashfree_indexes_enforce_order_payment_and_active_attempt_uniqueness(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = {
        kwargs["name"]: (collection, fields, kwargs)
        for collection, fields, kwargs in fake_db.calls
        if kwargs.get("name", "").startswith("idx_cashfree_")
    }
    assert calls["idx_cashfree_requests_token"][2]["unique"] is True
    assert calls["idx_cashfree_requests_active_invoice"][2]["partialFilterExpression"] == {
        "active_invoice_slot": {"$type": "string"},
    }
    assert calls["idx_cashfree_requests_campaign_month"][1] == [
        ("firm_id", 1), ("gateway_verified_at", -1),
    ]
    assert calls["idx_cashfree_attempts_order"][2]["unique"] is True
    assert calls["idx_cashfree_attempts_active_slot"][2]["partialFilterExpression"] == {
        "active_slot": {"$type": "string"},
    }
    assert calls["idx_cashfree_attempts_cf_payment"][2]["partialFilterExpression"] == {
        "cf_payment_id": {"$type": "string", "$gt": ""},
    }


def test_enabled_cashfree_fails_startup_when_unique_index_is_missing(monkeypatch):
    fake_db = FakeDatabase(fail_index="idx_cashfree_attempts_cf_payment")
    monkeypatch.setattr(database, "db", fake_db)
    monkeypatch.setattr(database.Config, "CASHFREE_ENABLED", True)

    with pytest.raises(RuntimeError, match="idx_cashfree_attempts_cf_payment"):
        asyncio.run(database.create_database_indexes())


def test_startup_does_not_recreate_builtin_counters_id_index(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    calls = [
        (fields, kwargs)
        for collection, fields, kwargs in fake_db.calls
        if collection == "counters" and fields == "_id"
    ]
    assert calls == []


def test_stock_gallery_share_tokens_are_unique_and_expire_after_history_window(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    share_calls = [
        (fields, kwargs)
        for collection, fields, kwargs in fake_db.calls
        if collection == "stock_gallery_shares"
    ]
    assert ("token_hash", {
        "unique": True,
        "name": "idx_stock_gallery_shares_token_hash",
    }) in share_calls
    assert ("purge_at", {
        "unique": False,
        "expireAfterSeconds": 0,
        "name": "idx_stock_gallery_shares_purge_ttl",
    }) in share_calls
    assert ("expires_at", {
        "unique": False,
        "name": "idx_stock_gallery_shares_expires",
    }) in share_calls
    assert ("gallery_pricing_profiles", "id", {
        "unique": True,
        "name": "idx_gallery_pricing_profiles_id",
    }) in fake_db.calls


def test_startup_fails_when_invoice_number_uniqueness_is_missing(monkeypatch):
    fake_db = FakeDatabase(fail_index="idx_invoices_finalized_number_v2")
    monkeypatch.setattr(database, "db", fake_db)

    with pytest.raises(RuntimeError, match="idx_invoices_finalized_number_v2"):
        asyncio.run(database.create_database_indexes())

    assert ("invoices", "drop", {"name": "idx_invoices_number"}) not in fake_db.calls


def test_huid_category_catalog_uses_a_unique_normalized_key(monkeypatch):
    fake_db = FakeDatabase()
    monkeypatch.setattr(database, "db", fake_db)

    asyncio.run(database.create_database_indexes())

    catalog_indexes = {
        kwargs["name"]: (fields, kwargs)
        for collection, fields, kwargs in fake_db.calls
        if collection == "huid_categories"
    }
    assert catalog_indexes == {
        "idx_huid_categories_id": ("id", {
            "unique": True,
            "name": "idx_huid_categories_id",
        }),
        "idx_huid_categories_key": ("category_key", {
            "unique": True,
            "name": "idx_huid_categories_key",
        }),
    }
