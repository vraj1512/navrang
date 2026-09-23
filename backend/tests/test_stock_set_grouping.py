"""Tests for stock set / combination grouping (e.g. half set + tops).

Covers:
- list query set_group_id filter
- link endpoint validation and happy path
- unlink / dissolve behavior
- set cleanup when a claimed stock tag leaves the set (billing finalize)
"""

import asyncio
from types import SimpleNamespace

import pytest

from app import database
from app.routers.billing import _claim_invoice_stock_items_in_session
from app.routers.stock import (
    HTTPException,
    StockSetLinkRequest,
    StockSetUnlinkRequest,
    _build_stock_list_query,
    link_stock_set,
    unlink_stock_set,
)


# ---------------------------------------------------------------------------
# Query builder
# ---------------------------------------------------------------------------

def test_stock_query_set_group_filter_is_applied():
    query = _build_stock_list_query(set_group_id="SET-14646-14647")
    assert query["set_group_id"] == "SET-14646-14647"
    assert query["deleted_at"] is None


def test_stock_query_set_group_filter_combines_with_other_filters():
    query = _build_stock_list_query(set_group_id="SET-1", search="tops")
    assert query["set_group_id"] == "SET-1"
    assert "$and" in query


def test_stock_query_ignores_blank_set_group():
    query = _build_stock_list_query(set_group_id="")
    assert "set_group_id" not in query


# ---------------------------------------------------------------------------
# Link endpoint
# ---------------------------------------------------------------------------

def _fake_stock_items(docs_by_tag):
    """Build a FakeCollection supporting the operations the endpoints use."""

    class FakeCollection:
        async def find_one(self, flt, projection=None, **kwargs):
            tag = flt.get("tag_number")
            doc = docs_by_tag.get(tag)
            if doc is None:
                return None
            if "deleted_at" in flt and flt["deleted_at"] != doc.get("deleted_at"):
                return None
            return dict(doc)

        async def update_one(self, flt, update, **kwargs):
            tag = flt.get("tag_number")
            doc = docs_by_tag.get(tag)
            sold_or_melted = doc and doc.get("status") in ("sold", "melted")
            if flt.get("status", {}).get("$nin") is not None and (not doc or doc.get("deleted_at") or doc.get("invoice_id") or sold_or_melted):
                return SimpleNamespace(modified_count=0)
            if not doc:
                return SimpleNamespace(modified_count=0)
            doc.update(update["$set"])
            return SimpleNamespace(modified_count=1)

        async def update_many(self, flt, update, **kwargs):
            tags = flt.get("tag_number", {}).get("$in", [])
            changed = 0
            for doc in docs_by_tag.values():
                if doc.get("tag_number") in tags and not doc.get("deleted_at"):
                    doc.update(update["$set"])
                    changed += 1
            return SimpleNamespace(modified_count=changed)

        @staticmethod
        def _cursor(items):
            class Cursor:
                def __init__(self, inner):
                    self._items = list(inner)

                def __aiter__(self):
                    return self

                async def __anext__(self):
                    if not self._items:
                        raise StopAsyncIteration
                    return self._items.pop(0)

                def to_list(self, n):
                    async def _list():
                        return list(self._items)
                    return _list()

            return Cursor(items)

        def find(self, flt, projection=None, **kwargs):
            if "set_group_id" in flt:
                wanted_group = flt.get("set_group_id")
                matches = [
                    {"tag_number": doc["tag_number"]}
                    for doc in docs_by_tag.values()
                    if doc.get("set_group_id") == wanted_group
                    and not doc.get("deleted_at")
                ]
                return FakeCollection._cursor(matches)
            tags = flt.get("tag_number", {}).get("$in", [])
            matches = [
                {"tag_number": tag}
                for tag in tags
                if tag in docs_by_tag
                and not docs_by_tag[tag].get("deleted_at")
                and not docs_by_tag[tag].get("invoice_id")
                and docs_by_tag[tag].get("status") not in ("sold", "melted")
            ]
            return FakeCollection._cursor(matches)

    return FakeCollection()


@pytest.fixture
def stock_docs():
    def _doc(tag, name, **extra):
        base = {
            "id": str(tag),
            "tag_number": tag,
            "item_name": name,
            "category": "Necklace Set",
            "purity": "22K",
            "touch": "916",
            "gross_weight_grams": 10.0,
            "net_weight_grams": 9.0,
            "status": "in_stock",
            "invoice_id": None,
            "deleted_at": None,
            "set_group_id": None,
            "set_member_tags": [],
            "set_note": None,
            "entered_by": "vraj",
            "entry_date": "2026-09-23T10:00:00",
            "last_modified": "2026-09-23T10:00:00",
        }
        base.update(extra)
        return base

    return {
        14646: _doc(14646, "Half Set"),
        14647: _doc(14647, "Tops"),
    }


@pytest.fixture
def patched_db(monkeypatch, stock_docs):
    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=_fake_stock_items(stock_docs)))
    return stock_docs


USER = {"username": "vraj", "role": "admin"}
REQUEST = SimpleNamespace(client=None)


def test_link_set_assigns_shared_group_and_member_list(patched_db):
    result = asyncio.run(link_stock_set(
        14646,
        StockSetLinkRequest(tag_numbers=[14647], note="Half set + tops"),
        REQUEST,
        USER,
    ))
    assert result.set_group_id == "SET-14646-14647"
    assert [member.tag_number for member in result.members] == [14646, 14647]
    for doc in patched_db.values():
        assert doc["set_group_id"] == "SET-14646-14647"
        assert doc["set_member_tags"] == [14646, 14647]
        assert doc["set_note"] == "Half set + tops"


def test_link_set_rejects_sold_member(patched_db, stock_docs):
    stock_docs[99999] = dict(stock_docs[14646], tag_number=99999, id="99999", status="sold", invoice_id="NJ/1")
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[99999]), REQUEST, USER))
    assert exc_info.value.status_code == 409


def test_link_set_rejects_missing_member(patched_db):
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[88888]), REQUEST, USER))
    assert exc_info.value.status_code == 404


def test_link_set_rejects_more_than_ten_members(patched_db):
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=list(range(200, 210))), REQUEST, USER))
    assert exc_info.value.status_code == 400


# ---------------------------------------------------------------------------
# Unlink endpoint
# ---------------------------------------------------------------------------

def test_unlink_two_member_set_dissolves_completely(patched_db):
    asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[14647]), REQUEST, USER))
    result = asyncio.run(unlink_stock_set(14646, StockSetUnlinkRequest(tag_number=14646), REQUEST, USER))
    assert result["remaining_tags"] == []
    for doc in patched_db.values():
        assert doc["set_group_id"] is None
        assert doc["set_member_tags"] == []


def test_unlink_one_of_three_keeps_remaining_pair(patched_db, stock_docs):
    stock_docs[123] = dict(stock_docs[14646], tag_number=123, id="123", item_name="Chain")
    asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[14647]), REQUEST, USER))
    asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[123]), REQUEST, USER))
    assert stock_docs[14646]["set_member_tags"] == [123, 14646, 14647]

    result = asyncio.run(unlink_stock_set(123, StockSetUnlinkRequest(tag_number=123), REQUEST, USER))
    assert result["remaining_tags"] == [14646, 14647]
    assert stock_docs[14646]["set_member_tags"] == [14646, 14647]
    assert stock_docs[123]["set_group_id"] is None


def test_unlink_rejects_tag_not_in_set(patched_db):
    asyncio.run(link_stock_set(14646, StockSetLinkRequest(tag_numbers=[14647]), REQUEST, USER))
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(unlink_stock_set(14646, StockSetUnlinkRequest(tag_number=777), REQUEST, USER))
    assert exc_info.value.status_code == 400


def test_unlink_rejects_tag_without_set(patched_db):
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(unlink_stock_set(14646, StockSetUnlinkRequest(), REQUEST, USER))
    assert exc_info.value.status_code == 409


# ---------------------------------------------------------------------------
# Billing claim clears set membership of sold tags
# ---------------------------------------------------------------------------

def test_claimed_sold_tag_dissolves_two_member_set(monkeypatch):
    docs = {
        "14646": {"id": "14646", "tag_number": 14646, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647]},
        "14647": {"id": "14647", "tag_number": 14647, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647]},
    }

    class FakeStock:
        async def find_one(self, flt, projection=None, **kwargs):
            doc = docs.get(flt.get("id"))
            return dict(doc) if doc else None

        async def update_one(self, flt, update, **kwargs):
            # claim write for the sold tag
            doc = docs.get(flt.get("id"))
            if doc and update["$set"].get("status") == "sold":
                doc.update(update["$set"])
                return SimpleNamespace(modified_count=1)
            return SimpleNamespace(modified_count=1)

        def find(self, flt, projection=None, **kwargs):
            tags = flt.get("tag_number", {}).get("$in", [])
            remaining = [
                {"tag_number": doc["tag_number"]}
                for doc in docs.values()
                if doc["tag_number"] in tags and doc["status"] != "sold" and doc["invoice_id"] is None
            ]
            return AsyncIter(remaining)

        async def update_many(self, flt, update, **kwargs):
            tags = flt.get("tag_number", {}).get("$in", [])
            for doc in docs.values():
                if doc["tag_number"] in tags:
                    doc.update(update["$set"])
            return SimpleNamespace(modified_count=len(tags))

    class AsyncIter:
        def __init__(self, items):
            self._items = list(items)

        def __aiter__(self):
            return self

        async def __anext__(self):
            if not self._items:
                raise StopAsyncIteration
            return self._items.pop(0)

        def to_list(self, n):
            async def _list():
                return self._items
            return _list()

    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=FakeStock()))

    claimed = asyncio.run(_claim_invoice_stock_items_in_session("inv-1", ["14646"], session=object()))
    assert claimed == ["14646"]
    # Only one unsold member would remain, so the whole set dissolves and
    # every member becomes standalone.
    for doc in docs.values():
        assert doc["set_group_id"] is None
        assert doc["set_member_tags"] == []


def test_claimed_sold_tag_with_no_remaining_members_dissolves_set(monkeypatch):
    docs = {
        "14646": {"id": "14646", "tag_number": 14646, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647]},
        "14647": {"id": "14647", "tag_number": 14647, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647], "invoice_id": "NJ/old"},
    }

    class FakeStock:
        async def find_one(self, flt, projection=None, **kwargs):
            doc = docs.get(flt.get("id"))
            return dict(doc) if doc else None

        async def update_one(self, flt, update, **kwargs):
            doc = docs.get(flt.get("id"))
            if doc and update["$set"].get("status") == "sold":
                doc.update(update["$set"])
                return SimpleNamespace(modified_count=1)
            return SimpleNamespace(modified_count=1)

        def find(self, flt, projection=None, **kwargs):
            tags = flt.get("tag_number", {}).get("$in", [])
            remaining = [
                {"tag_number": doc["tag_number"]}
                for doc in docs.values()
                if doc["tag_number"] in tags and doc["status"] != "sold" and doc["invoice_id"] is None
            ]
            return AsyncIter(remaining)

        async def update_many(self, flt, update, **kwargs):
            tags = flt.get("tag_number", {}).get("$in")
            for doc in docs.values():
                if tags is None or doc["tag_number"] in tags:
                    doc.update(update["$set"])
            return SimpleNamespace(modified_count=2)

    class AsyncIter:
        def __init__(self, items):
            self._items = list(items)

        def __aiter__(self):
            return self

        async def __anext__(self):
            if not self._items:
                raise StopAsyncIteration
            return self._items.pop(0)

        def to_list(self, n):
            async def _list():
                return self._items
            return _list()

    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=FakeStock()))

    asyncio.run(_claim_invoice_stock_items_in_session("inv-1", ["14646"], session=object()))
    # Only the invoiced tops remained, so the set dissolves entirely
    for doc in docs.values():
        assert doc["set_group_id"] is None
        assert doc["set_member_tags"] == []


def _billing_fake_stock(docs, remaining_filter_includes_sold=True):
    """Fake stock collection for billing claim tests: both members start in stock."""

    class AsyncIter:
        def __init__(self, items):
            self._items = list(items)

        def __aiter__(self):
            return self

        async def __anext__(self):
            if not self._items:
                raise StopAsyncIteration
            return self._items.pop(0)

        def to_list(self, n):
            async def _list():
                return self._items
            return _list()

    class FakeStock:
        async def find_one(self, flt, projection=None, **kwargs):
            doc = docs.get(flt.get("id"))
            return dict(doc) if doc else None

        async def update_one(self, flt, update, **kwargs):
            doc = docs.get(flt.get("id"))
            if doc and update["$set"].get("status") == "sold":
                doc.update(update["$set"])
                return SimpleNamespace(modified_count=1)
            return SimpleNamespace(modified_count=1)

        def find(self, flt, projection=None, **kwargs):
            tags = flt.get("tag_number", {}).get("$in", [])
            remaining = [
                {"tag_number": doc["tag_number"]}
                for doc in docs.values()
                if doc["tag_number"] in tags and doc["status"] != "sold" and doc["invoice_id"] is None
            ]
            return AsyncIter(remaining)

        async def update_many(self, flt, update, **kwargs):
            tags = flt.get("tag_number", {}).get("$in")
            for doc in docs.values():
                if tags is None or doc["tag_number"] in tags:
                    doc.update(update["$set"])
            return SimpleNamespace(modified_count=2)

    return FakeStock()


def test_claiming_both_members_in_one_bill_clears_set_cleanly(monkeypatch):
    """Acceptance: half set + tops sold together on one bill; set dissolves, both standalone-sold."""
    docs = {
        "14646": {"id": "14646", "tag_number": 14646, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647]},
        "14647": {"id": "14647", "tag_number": 14647, "status": "in_stock", "invoice_id": None, "deleted_at": None, "set_group_id": "SET-14646-14647", "set_member_tags": [14646, 14647]},
    }
    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=_billing_fake_stock(docs)))

    claimed = asyncio.run(_claim_invoice_stock_items_in_session("inv-1", ["14646", "14647"], session=object()))
    assert claimed == ["14646", "14647"]
    for doc in docs.values():
        assert doc["status"] == "sold"
        assert doc["invoice_id"] == "inv-1"
        # Set dissolved; no lingering group metadata on either sold piece
        assert doc["set_group_id"] is None
        assert doc["set_member_tags"] == []
        assert doc["set_note"] is None
