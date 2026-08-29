import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import billing


def test_ie1_missing_huid_is_detected_for_post_july_stock(monkeypatch):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14475", "tag_number": 14475, "item_name": "LADIES RING",
        "huids": [{"huid": "", "issue_date": "2026-08-16", "bis_july2026": True}],
    }))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))

    result = asyncio.run(billing._ie1_missing_huid_sale_details([{"barcode": "14475", "net_weight": 1.888, "metal_rate": 14310}]))

    assert result == [{"barcode": "14475", "tag_number": "14475", "description": "LADIES RING"}]


def test_ie1_missing_huid_is_not_treated_as_approval_candidate(monkeypatch):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14475", "tag_number": 14475, "item_name": "LADIES RING",
        "huids": [{"huid": "", "issue_date": "2026-08-16", "bis_july2026": True}],
    }))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))

    result = asyncio.run(billing._ie1_restricted_huid_sale_details([{"barcode": "14475", "net_weight": 1.888, "metal_rate": 14310}]))

    assert result == []
