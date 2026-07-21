import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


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

from app.routers import billing


def test_invoice_rejects_duplicate_stock_tag_before_claiming():
    with pytest.raises(billing.HTTPException) as exc_info:
        billing._invoice_stock_barcodes([
            {"barcode": "14001"},
            {"barcode": 14001},
        ])

    assert exc_info.value.status_code == 409
    assert "more than once" in exc_info.value.detail


def test_invoice_stock_claim_requires_ready_verified_tag(monkeypatch):
    stock_items = SimpleNamespace(update_one=AsyncMock(return_value=SimpleNamespace(modified_count=0)))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))
    session = object()

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing._claim_invoice_stock_items_in_session(
            "invoice-1",
            ["14001"],
            session=session,
        ))

    assert exc_info.value.status_code == 409
    query = stock_items.update_one.await_args.args[0]
    assert query["deleted_at"] is None
    assert query["status"] == "in_stock"
    assert query["invoice_id"] is None
    assert {condition.get("tag_workflow_state") for condition in query["$or"]} == {None, "attached_tallied"}
    assert stock_items.update_one.await_args.kwargs["session"] is session


def test_invoice_stock_claims_all_tags_with_invoice_identity(monkeypatch):
    stock_items = SimpleNamespace(update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))

    claimed = asyncio.run(billing._claim_invoice_stock_items_in_session(
        "invoice-1",
        ["14001", "14002"],
        session=object(),
    ))

    assert claimed == ["14001", "14002"]
    assert stock_items.update_one.await_count == 2
    for call in stock_items.update_one.await_args_list:
        assert call.args[1]["$set"]["status"] == "sold"
        assert call.args[1]["$set"]["invoice_id"] == "invoice-1"
