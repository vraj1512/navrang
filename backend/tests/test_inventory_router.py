import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder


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

from app.routers import inventory
from app.models.inventory import CreateInventoryTransactionRequest, TransactionType


class FakeCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    async def to_list(self, _length):
        return self.documents


class FakeSession:
    def __init__(self):
        self.abort_transaction = AsyncMock()
        self.commit_transaction = AsyncMock()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    def start_transaction(self):
        return self


class MutatingInsertCollection:
    def __init__(self, *, existing=None, allocations=None):
        self.existing = existing
        self.allocations = allocations or []
        self.inserted = []

    async def find_one(self, *_args, **_kwargs):
        return self.existing

    def find(self, *_args, **_kwargs):
        return FakeCursor(self.allocations)

    async def insert_one(self, document, **_kwargs):
        mongo_id = ObjectId()
        document["_id"] = mongo_id
        self.inserted.append(document)
        return SimpleNamespace(inserted_id=mongo_id)

    async def insert_many(self, documents, **_kwargs):
        ids = []
        for document in documents:
            mongo_id = ObjectId()
            document["_id"] = mongo_id
            ids.append(mongo_id)
        self.inserted.extend(documents)
        return SimpleNamespace(inserted_ids=ids)


def test_inventory_reads_live_database_handle_and_serializes_mongo_ids(monkeypatch):
    mongo_id = ObjectId()
    balances = MagicMock()
    balances.find.return_value = FakeCursor([{
        "_id": mongo_id,
        "purity": "24K",
        "current_stock_grams": 10,
        "available_stock_grams": 10,
        "allocated_stock_grams": 0,
        "total_value": 100,
    }])
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_balances=balances),
    )

    result = asyncio.run(inventory.get_inventory_balance(purity=None, _={}))

    assert result["success"] is True
    assert result["balances"][0]["_id"] == str(mongo_id)
    assert result["totals"]["total_stock_grams"] == 10
    balances.find.assert_called_once_with({})


def test_inventory_transactions_use_live_database_handle(monkeypatch):
    transactions = MagicMock()
    transactions.find.return_value = FakeCursor([{
        "_id": ObjectId(),
        "transaction_type": "purchase",
        "purity": "24K",
    }])
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_transactions=transactions),
    )

    result = asyncio.run(inventory.list_transactions(limit=50, _={}))

    assert result["success"] is True
    assert isinstance(result["transactions"][0]["_id"], str)
    transactions.find.assert_called_once_with({})


def test_create_transaction_sanitizes_mutated_insert_and_balance(monkeypatch):
    transactions = MutatingInsertCollection()
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_transactions=transactions),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        SimpleNamespace(start_session=lambda: session),
    )
    monkeypatch.setattr(
        inventory,
        "update_balance",
        AsyncMock(return_value={
            "_id": ObjectId(),
            "current_stock_grams": 12,
        }),
    )
    monkeypatch.setattr(inventory, "create_audit_log", AsyncMock())
    request = CreateInventoryTransactionRequest(
        transaction_type=TransactionType.PURCHASE,
        purity="22K",
        quantity_grams=2,
        rate_per_gram=6500,
    )

    result = asyncio.run(inventory.create_transaction(
        request,
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    assert isinstance(result["transaction"]["_id"], str)
    assert isinstance(result["updated_balance"]["_id"], str)
    inventory.update_balance.assert_awaited_once_with("22K", 2.0, session=session)
    session.commit_transaction.assert_awaited_once()


def test_allocate_order_sanitizes_idempotent_mongo_document(monkeypatch):
    existing_id = ObjectId()
    transactions = MutatingInsertCollection(existing={
        "_id": existing_id,
        "transaction_type": "order_allocation",
        "order_id": "order-1",
    })
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "items": [{"purity": "22K", "estimated_weight_grams": 2}],
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(orders=orders, inventory_transactions=transactions),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        SimpleNamespace(start_session=lambda: session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={"current_rate_per_gram": 6500}),
    )

    result = asyncio.run(inventory.allocate_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    assert result["allocation"]["_id"] == str(existing_id)


def test_allocate_order_uses_real_rate_and_sanitizes_bulk_insert(monkeypatch):
    transactions = MutatingInsertCollection()
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "order_number": "ORD-1",
        "items": [{"purity": "22K", "estimated_weight_grams": 2}],
    }))
    balances = SimpleNamespace(find_one_and_update=AsyncMock(return_value={
        "current_stock_grams": 10,
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            orders=orders,
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        SimpleNamespace(start_session=lambda: session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={"current_rate_per_gram": 6500}),
    )

    result = asyncio.run(inventory.allocate_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    allocation = result["allocations"][0]
    assert allocation["rate_per_gram"] == 6500
    assert allocation["transaction_value"] == 13000
    assert isinstance(allocation["_id"], str)


def test_release_order_sanitizes_insert_and_preserves_allocation_rate(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[{
        "_id": ObjectId(),
        "transaction_type": "order_allocation",
        "order_id": "order-1",
        "order_number": "ORD-1",
        "purity": "22K",
        "quantity_grams": -2,
        "rate_per_gram": 6400,
    }])
    balances = SimpleNamespace(find_one_and_update=AsyncMock(return_value={
        "current_stock_grams": 10,
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        SimpleNamespace(start_session=lambda: session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={
            "current_stock_grams": 10,
            "current_rate_per_gram": 6500,
        }),
    )

    result = asyncio.run(inventory.release_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    release = result["releases"][0]
    assert release["rate_per_gram"] == 6400
    assert release["transaction_value"] == 12800
    assert isinstance(release["_id"], str)
    session.commit_transaction.assert_awaited_once()


def test_release_order_rejects_missing_rate_before_balance_update(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[{
        "transaction_type": "order_allocation",
        "order_id": "order-1",
        "purity": "22K",
        "quantity_grams": -2,
        "rate_per_gram": 0,
    }])
    balances = SimpleNamespace(find_one_and_update=AsyncMock())
    gold_rates = SimpleNamespace(find_one=AsyncMock(return_value=None))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
            gold_rates=gold_rates,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        SimpleNamespace(start_session=lambda: session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={
            "current_stock_grams": 10,
            "current_rate_per_gram": 0,
        }),
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(inventory.release_order(
            "order-1",
            current_user={"id": "user-1", "full_name": "Test User"},
        ))

    assert error.value.status_code == 400
    balances.find_one_and_update.assert_not_awaited()
