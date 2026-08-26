import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pymongo.errors import DuplicateKeyError
from starlette.requests import Request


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

from app.models.supplier_return import SupplierReturnCreate
from app.routers import supplier_returns


class FakeCursor:
    def __init__(self, documents):
        self.documents = documents
        self.skip_value = None
        self.limit_value = None

    def sort(self, *_args):
        return self

    def skip(self, value):
        self.skip_value = value
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    async def to_list(self, length):
        return self.documents[:length]


class ListCollection:
    def __init__(self):
        self.cursor = FakeCursor([{"id": "return-1"}])
        self.find_args = None

    def find(self, query, projection):
        self.find_args = (query, projection)
        return self.cursor

    async def count_documents(self, _query):
        return 1


def test_supplier_return_list_uses_real_collection_cursor(monkeypatch):
    collection = ListCollection()
    monkeypatch.setattr(
        supplier_returns.database,
        "db",
        SimpleNamespace(supplier_returns=collection),
    )

    result = asyncio.run(supplier_returns.get_supplier_returns(
        supplier_id=None,
        status=None,
        return_reason=None,
        skip=20,
        limit=10,
        current_user={"id": "admin-1"},
    ))

    assert result["returns"] == [{"id": "return-1"}]
    assert collection.find_args == ({"$and": [{"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}, {"deleted_at": None}]}, {"_id": 0})
    assert collection.cursor.skip_value == 20
    assert collection.cursor.limit_value == 10


def test_concurrent_duplicate_supplier_return_is_rejected(monkeypatch):
    supplier = {"id": "supplier-1", "name": "Supplier One", "deleted_at": None}
    entry = {
        "id": "entry-1",
        "items": [{"supplier_id": "supplier-1"}],
    }
    returns = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(side_effect=DuplicateKeyError("duplicate")),
    )
    monkeypatch.setattr(
        supplier_returns.database,
        "db",
        SimpleNamespace(
            suppliers=SimpleNamespace(find_one=AsyncMock(return_value=supplier)),
            jewellery_entries=SimpleNamespace(find_one=AsyncMock(return_value=entry)),
            supplier_returns=returns,
        ),
    )

    body = SupplierReturnCreate(
        supplier_id="supplier-1",
        supplier_name="Supplier One",
        entry_id="entry-1",
        entry_date="2026-07-22",
        item_index=0,
        item_description="Ring",
        purity=91.6,
        gross_weight=5,
        net_weight=5,
        fine_metal_returned=4.58,
        return_reason="faulty",
        insurance_value=10000,
        courier="Hand delivery",
    )

    with pytest.raises(supplier_returns.HTTPException) as exc_info:
        asyncio.run(supplier_returns.create_supplier_return(
            request=Request({
                "type": "http",
                "method": "POST",
                "path": "/supplier-returns",
                "headers": [],
                "client": ("127.0.0.1", 12345),
            }),
            supplier_return=body,
            current_user={
                "id": "admin-1",
                "role": "admin",
                "username": "vrja",
                "full_name": "VRJA",
                "requires_approval": False,
            },
        ))

    assert exc_info.value.status_code == 409
    assert "already been returned" in exc_info.value.detail


def test_soft_delete_lost_race_returns_conflict_without_cache_or_audit(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "return-1",
            "supplier_id": "supplier-1",
            "deleted_at": None,
        }),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=0)),
    )
    invalidate = AsyncMock()
    monkeypatch.setattr(
        supplier_returns.database,
        "db",
        SimpleNamespace(supplier_returns=collection),
    )
    monkeypatch.setattr(supplier_returns, "invalidate_cache", invalidate)

    with pytest.raises(supplier_returns.HTTPException) as exc_info:
        asyncio.run(supplier_returns.delete_supplier_return(
            "return-1",
            current_user={"id": "admin-1", "username": "vrja", "role": "admin"},
        ))

    assert exc_info.value.status_code == 409
    assert collection.update_one.await_args.args[0] == {
        "id": "return-1",
        "deleted_at": None,
    }
    invalidate.assert_not_awaited()


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("purity", -1),
        ("gross_weight", 0),
        ("net_weight", float("nan")),
        ("fine_metal_returned", float("inf")),
        ("fine_metal_returned", -0.001),
    ],
)
def test_supplier_return_rejects_invalid_gold_numbers(field, value):
    payload = {
        "supplier_id": "supplier-1",
        "supplier_name": "Supplier One",
        "entry_id": "entry-1",
        "entry_date": "2026-07-22",
        "item_index": 0,
        "item_description": "Ring",
        "purity": 91.6,
        "gross_weight": 5,
        "net_weight": 5,
        "fine_metal_returned": 4.58,
        "return_reason": "faulty",
        "insurance_value": 10000,
        "courier": "Hand delivery",
    }
    payload[field] = value

    with pytest.raises(ValueError):
        SupplierReturnCreate(**payload)
