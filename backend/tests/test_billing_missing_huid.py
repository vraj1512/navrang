import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import billing


def _stock(monkeypatch, piece):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14475", "tag_number": 14475, "item_name": "LADIES RING",
        "huids": [piece],
    }))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))


def test_ie1_item_without_huid_is_not_an_approval_candidate(monkeypatch):
    _stock(monkeypatch, {"huid": "", "issue_date": "2026-08-16", "bis_july2026": True})

    result = asyncio.run(billing._ie1_restricted_huid_sale_details([
        {"barcode": "14475", "net_weight": 1.888, "metal_rate": 14310}
    ]))

    assert result == []


def test_ie1_post_july_huid_is_an_approval_candidate(monkeypatch):
    _stock(monkeypatch, {"huid": "AB12CD", "issue_date": "2026-08-16", "bis_july2026": True})

    result = asyncio.run(billing._ie1_restricted_huid_sale_details([
        {"barcode": "14475", "net_weight": 1.888, "metal_rate": 14310}
    ]))

    assert result[0]["restricted_huids"][0]["huid"] == "AB12CD"
