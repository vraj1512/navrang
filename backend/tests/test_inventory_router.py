import asyncio
import os
from types import SimpleNamespace
from unittest.mock import MagicMock

from bson import ObjectId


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


class FakeCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    async def to_list(self, _length):
        return self.documents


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
