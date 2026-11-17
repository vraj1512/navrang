import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock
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

from app.routers import ledger


def test_request():
    return Request({
        "type": "http", "http_version": "1.1", "method": "GET",
        "scheme": "http", "path": "/ledger", "raw_path": b"/ledger",
        "query_string": b"", "headers": [], "client": ("test", 1234),
        "server": ("testserver", 80),
    })


class FakeCursor:
    def __init__(self, documents=None):
        self.documents = documents or []

    def sort(self, *_args):
        return self

    async def to_list(self, length):
        return self.documents[:length]


class AggregateCollection:
    def __init__(self, documents=None):
        self.documents = documents or []
        self.pipeline = None

    def aggregate(self, pipeline):
        self.pipeline = pipeline
        return FakeCursor(self.documents)


class FindCollection:
    def __init__(self, documents=None, one=None):
        self.documents = documents or []
        self.one = one
        self.query = None

    async def find_one(self, query):
        self.query = query
        return self.one

    def find(self, query):
        self.query = query
        return FakeCursor(self.documents)


def test_global_ledger_excludes_soft_deleted_settlements(monkeypatch):
    settlements = AggregateCollection()
    monkeypatch.setattr(
        ledger.database,
        "db",
        SimpleNamespace(
            jewellery_entries=AggregateCollection(),
            settlements=settlements,
            supplier_returns=AggregateCollection(),
            suppliers=FindCollection(),
        ),
    )
    monkeypatch.setattr(ledger, "create_audit_log", AsyncMock())
    monkeypatch.setattr(ledger, "get_cached", AsyncMock(return_value=None))
    monkeypatch.setattr(ledger, "set_cached", AsyncMock())

    result = asyncio.run(
        ledger.get_ledger(
            request=Request({
                "type": "http",
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/ledger",
                "raw_path": b"/ledger",
                "query_string": b"",
                "headers": [],
                "client": ("test", 1234),
                "server": ("testserver", 80),
            }),
            current_user={"id": "admin-1"},
        )
    )

    assert result == []
    assert settlements.pipeline[0]["$match"]["$and"][1] == {"deleted_at": None}


def test_supplier_ledger_excludes_soft_deleted_settlements(monkeypatch):
    settlements = FindCollection()
    monkeypatch.setattr(
        ledger.database,
        "db",
        SimpleNamespace(
            suppliers=FindCollection(one={"id": "supplier-1", "name": "Supplier One"}),
            jewellery_entries=FindCollection(),
            settlements=settlements,
            supplier_returns=FindCollection(),
        ),
    )
    monkeypatch.setattr(ledger, "get_cached", AsyncMock(return_value=None))
    monkeypatch.setattr(ledger, "set_cached", AsyncMock())

    result = asyncio.run(
        ledger.get_supplier_ledger("supplier-1", request=test_request(), _={"id": "admin-1"})
    )

    assert result["settlements"] == []
    assert settlements.query["$and"][1] == {
        "supplier_id": "supplier-1",
        "deleted_at": None,
    }


def test_supplier_rate_cut_subtracts_fine_once(monkeypatch):
    settlements = FindCollection(documents=[{
        "id": "settlement-1",
        "supplier_id": "supplier-1",
        "settlement_type": "rate_cut",
        "settlement_date": "2026-07-22",
        "amount": 1.0,
        "rate_per_gram": 7000,
    }])
    monkeypatch.setattr(
        ledger.database,
        "db",
        SimpleNamespace(
            suppliers=FindCollection(one={"id": "supplier-1", "name": "Supplier One"}),
            jewellery_entries=FindCollection(),
            settlements=settlements,
            supplier_returns=FindCollection(),
        ),
    )
    monkeypatch.setattr(ledger, "get_cached", AsyncMock(return_value=None))
    monkeypatch.setattr(ledger, "set_cached", AsyncMock())

    result = asyncio.run(
        ledger.get_supplier_ledger("supplier-1", request=test_request(), _={"id": "admin-1"})
    )

    assert result["total_fine_pending"] == -1.0
    assert result["calculation_breakdown"]["fine_calculation"]["total_settled"] == 1.0


def test_supplier_money_to_fine_converts_cash_into_fine(monkeypatch):
    settlements = FindCollection(documents=[{
        "id": "settlement-2",
        "supplier_id": "supplier-1",
        "settlement_type": "money_to_fine",
        "settlement_date": "2026-07-22",
        "amount": 0.201,
        "cash_paid": 3019,
        "rate_per_gram": 15019.9,
    }])
    entries = FindCollection(documents=[{
        "id": "entry-1",
        "entry_date": "2026-07-01",
        "items": [{
            "supplier_id": "supplier-1",
            "fine_payable": 1.0,
            "extra_charges": 5000,
        }],
    }])
    monkeypatch.setattr(
        ledger.database,
        "db",
        SimpleNamespace(
            suppliers=FindCollection(one={"id": "supplier-1", "name": "Supplier One"}),
            jewellery_entries=entries,
            settlements=settlements,
            supplier_returns=FindCollection(),
        ),
    )
    monkeypatch.setattr(ledger, "get_cached", AsyncMock(return_value=None))
    monkeypatch.setattr(ledger, "set_cached", AsyncMock())

    result = asyncio.run(
        ledger.get_supplier_ledger("supplier-1", request=test_request(), _={"id": "admin-1"})
    )

    assert result["total_fine_pending"] == 1.201
    assert result["total_cash_pending"] == 1981.0
    assert result["settlements"][0]["type"] == "Money to Fine"
    assert "+0.201" in result["settlements"][0]["amount_display"]
    assert result["calculation_breakdown"]["fine_calculation"]["total_settled"] == 0.0
    assert (
        result["calculation_breakdown"]["fine_calculation"]["total_money_to_fine_added"]
        == 0.201
    )
    assert result["calculation_breakdown"]["cash_calculation"]["total_money_to_fine"] == 3019.0
