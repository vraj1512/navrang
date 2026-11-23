"""Needs-tag-work queue must not show sold pieces.

A sold item already left the shop; its tag work is moot. Before this fix the
pending filter only excluded melted items, so every untagged SOLD piece kept
appearing in "Needs tag work" and inflated the dashboard count.
"""
from app.models.stock import StockStatus
from app.routers.stock import _build_stock_list_query


def test_pending_tag_filter_excludes_sold_and_melted():
    query = _build_stock_list_query(tag_workflow="pending")

    assert query["tag_workflow_required"] is True
    assert query["tag_workflow_state"] == {"$nin": ["attached_tallied", "allow_no_tag_sale"]}
    assert query["status"] == {"$nin": [StockStatus.MELTED.value, StockStatus.SOLD.value]}


def test_pending_tag_filter_respects_explicit_status():
    # If the admin explicitly asks for sold items, honour that choice.
    query = _build_stock_list_query(tag_workflow="pending", status=StockStatus.SOLD)

    assert query["status"] == StockStatus.SOLD.value


def test_pending_tag_filter_keeps_in_stock_pieces():
    query = _build_stock_list_query(tag_workflow="pending", status=StockStatus.IN_STOCK)

    assert query["status"] == StockStatus.IN_STOCK.value
    assert query["tag_workflow_required"] is True


def test_default_listing_still_shows_sold():
    # No tag filter: sold items remain visible in the normal list.
    query = _build_stock_list_query()

    assert query["status"] == {"$ne": StockStatus.MELTED.value}


def test_complete_tag_filter_untouched():
    query = _build_stock_list_query(tag_workflow="complete")

    assert "tag_workflow_required" not in query
    assert query["status"] == {"$ne": StockStatus.MELTED.value}