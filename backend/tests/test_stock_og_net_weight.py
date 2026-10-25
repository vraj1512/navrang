"""Tests for the OG net weight field (og_net_weight_grams).

OG weight is the true metal weight without bed/stones, recorded when a
supplier's stated net weight differs (e.g. antique purchases). It is strictly
informational: selling NW, POS, tags, and invoices never use it.

Covers:
- model normalization (zero/blank OG becomes None; omitted stays None)
- create payload keeps OG as provided without touching the selling NW
- update endpoint persists OG, allows clearing it, and blocks it for staff
  after RFID verification
- stock report threading (totals + item details)
"""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.models.stock import StockItemCreate, StockItemUpdate
from app.routers import stock as stock_router
from app.routers import stock_report as stock_report_module


# ---------------------------------------------------------------------------
# Model normalization
# ---------------------------------------------------------------------------

def _create_kwargs(**overrides):
    base = dict(
        item_name="Antique Necklace Set",
        category="Necklace Set",
        purity="22K",
        touch="916",
        gross_weight_grams=20.0,
        less_weight_grams=2.89,
    )
    base.update(overrides)
    return base


def test_create_keeps_og_weight_beside_selling_net_weight():
    item = StockItemCreate(**_create_kwargs(og_net_weight_grams=16.410))
    # Selling NW is the supplier-stated weight (17.11), unchanged.
    assert item.net_weight_grams == 17.11
    # OG weight records the true metal weight without bed.
    assert item.og_net_weight_grams == 16.41


def test_create_without_og_weight_leaves_it_none():
    item = StockItemCreate(**_create_kwargs())
    assert item.net_weight_grams == 17.11
    assert item.og_net_weight_grams is None


def test_create_zero_og_weight_becomes_not_recorded():
    item = StockItemCreate(**_create_kwargs(og_net_weight_grams=0))
    assert item.og_net_weight_grams is None


def test_create_negative_og_weight_rejected():
    import pytest
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        StockItemCreate(**_create_kwargs(og_net_weight_grams=-0.5))


def test_update_model_explicit_none_is_distinguishable_from_unset():
    cleared = StockItemUpdate(og_net_weight_grams=None).model_dump(exclude_unset=True)
    assert "og_net_weight_grams" in cleared and cleared["og_net_weight_grams"] is None
    untouched = StockItemUpdate(item_name="x").model_dump(exclude_unset=True)
    assert "og_net_weight_grams" not in untouched


# ---------------------------------------------------------------------------
# Update endpoint rules
# ---------------------------------------------------------------------------

def test_update_handler_persists_og_and_allows_clear(monkeypatch):
    """The handler's $set must carry OG through, including an explicit None clear."""
    item = {
        "id": "1001", "tag_number": 1001, "status": "in_stock", "invoice_id": None,
        "deleted_at": None, "item_name": "Ring", "category": "Ring", "purity": "22K",
        "touch": "916", "gross_weight_grams": 20.0, "net_weight_grams": 17.11,
        "entered_by": "vraj", "entry_date": "2026-01-01T00:00:00", "last_modified": "2026-01-01T00:00:00",
    }
    captured = {}

    class FakeCol:
        async def count_documents(self, *args, **kwargs):
            return 0

        async def find_one(self, flt, proj=None, **kw):
            return dict(item)

        async def update_one(self, flt, upd, **kw):
            captured["set"] = upd["$set"]
            return SimpleNamespace(modified_count=1)

    import app.routers.stock as sr
    from app import database

    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=FakeCol()))
    request = SimpleNamespace(client=None)
    admin = {"id": "u1", "username": "vraj", "role": "admin"}

    asyncio.run(sr.update_stock_item(
        1001,
        StockItemUpdate(og_net_weight_grams=16.41),
        request,
        admin,
    ))
    assert captured["set"]["og_net_weight_grams"] == 16.41

    asyncio.run(sr.update_stock_item(
        1001,
        StockItemUpdate(og_net_weight_grams=None),
        request,
        admin,
    ))
    assert "og_net_weight_grams" in captured["set"]
    assert captured["set"]["og_net_weight_grams"] is None


def test_update_handler_blocks_og_for_staff_after_verification(monkeypatch):
    item = {
        "id": "1001", "tag_number": 1001, "status": "in_stock",
        "invoice_id": None, "deleted_at": None,
        "tag_workflow_state": "attached_tallied",
    }

    class FakeCol:
        async def count_documents(self, *args, **kwargs):
            return 0

        async def find_one(self, flt, proj=None, **kw):
            return dict(item)

    import app.routers.stock as sr
    from app import database

    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=FakeCol()))
    request = SimpleNamespace(client=None)
    staff = {"id": "u2", "username": "staff", "role": "staff"}

    try:
        asyncio.run(sr.update_stock_item(
            1001,
            StockItemUpdate(og_net_weight_grams=16.41),
            request,
            staff,
        ))
    except sr.HTTPException as exc:
        assert exc.status_code == 403
        assert "RFID verification" in exc.detail
    else:
        raise AssertionError("staff OG edit after verification was not blocked")


# ---------------------------------------------------------------------------
# Stock report threading
# ---------------------------------------------------------------------------

def test_stock_report_includes_og_totals_and_details(monkeypatch):
    cursor = SimpleNamespace(to_list=AsyncMock(return_value=[{
        "_id": {"purity": "22K", "touch": "916", "status": "in_stock", "category": "Ring"},
        "item_count": 1,
        "piece_count": 1,
        "gross_weight_grams": 20.0,
        "less_weight_grams": 2.89,
        "packaging_weight_grams": 0,
        "melting_ghat_grams": 0,
        "net_weight_grams": 17.11,
        "og_net_weight_grams": 16.41,
    }]))
    item_cursor = SimpleNamespace(
        sort=lambda *_args: item_cursor,
        to_list=AsyncMock(return_value=[{
            "tag_number": 1001, "item_name": "Ring", "category": "Ring", "purity": "22K",
            "touch": "916", "status": "in_stock", "piece_count": 1,
            "gross_weight_grams": 20.0, "net_weight_grams": 17.11, "og_net_weight_grams": 16.41,
        }]),
    )
    collection = SimpleNamespace(aggregate=Mock(return_value=cursor),
                                 find=Mock(return_value=item_cursor),
                                 count_documents=AsyncMock(return_value=0))
    monkeypatch.setattr(stock_report_module.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock_report_module, "_verify_report_token", lambda *_args: None)

    response = asyncio.run(stock_report_module.get_stock_report(
        request=SimpleNamespace(),
        x_stock_report_token="token",
        current_user={"username": "admin"},
    ))

    assert response["totals"]["og_net_weight_grams"] == 16.41
    assert response["item_details"][0]["og_net_weight_grams"] == 16.41
