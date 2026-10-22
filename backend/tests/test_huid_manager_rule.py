"""Owner rule: a HUID lives in exactly one place.

Selling on an IE1 bill moves the piece's HUIDs into the HUID Manager so another
product can use them, and takes them off the piece. Cancelling that bill with
the stock restored brings them back - but only the ones still sitting in the
Manager. A code another product already took is left alone, so the same HUID
never ends up on two pieces.
"""
import asyncio
import os

os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import pytest  # noqa: E402

from app.routers import billing  # noqa: E402


class _Result:
    def __init__(self, modified=1, deleted=1):
        self.matched_count = modified
        self.modified_count = modified
        self.deleted_count = deleted


class FakeStockItems:
    def __init__(self, docs=None):
        self.docs = {doc["id"]: dict(doc) for doc in (docs or [])}

    async def find_one(self, query, projection=None, session=None):
        doc = self.docs.get(query.get("id"))
        return dict(doc) if doc else None

    async def update_one(self, query, update, session=None):
        doc = self.docs.get(query.get("id"))
        if not doc:
            return _Result(0, 0)
        for key, value in (update.get("$set") or {}).items():
            doc[key] = value
        for key in (update.get("$unset") or {}):
            doc.pop(key, None)
        return _Result(1, 1)


class FakeHuidEntries:
    def __init__(self, docs=None):
        self.docs = [dict(doc) for doc in (docs or [])]

    async def find_one(self, query, projection=None, session=None):
        for doc in self.docs:
            if doc.get("huid") == query.get("huid") and doc.get("deleted_at") is None:
                if projection:
                    return {k: doc.get(k) for k in projection if k != "_id"}
                return dict(doc)
        return None

    async def delete_one(self, query, session=None):
        before = len(self.docs)
        self.docs = [d for d in self.docs if d.get("id") != query.get("id")]
        return _Result(1, before - len(self.docs))

    def codes(self):
        return sorted(d["huid"] for d in self.docs)


def _stock(tag=14820, codes=("LYI3NH", "YQ2TEY", "T15K59")):
    return {
        "id": str(tag),
        "tag_number": tag,
        "status": "sold",
        "huid": ", ".join(codes),
        "huids": [
            {"huid": code, "weight_grams": round(1.0 + i, 3), "issue_date": None,
             "centre": "VAB", "category": "Pendant Earring", "bis_july2026": False}
            for i, code in enumerate(codes)
        ],
    }


@pytest.fixture
def db(monkeypatch):
    stock_items = FakeStockItems([_stock()])
    huid_entries = FakeHuidEntries([
        {"id": "m1", "huid": "LYI3NH", "purity": "916", "deleted_at": None},
    ])
    monkeypatch.setattr(billing.database, "db", type("Db", (), {
        "stock_items": stock_items,
        "huid_entries": huid_entries,
    })())
    return stock_items, huid_entries


def test_releasing_huids_takes_them_off_the_piece(db):
    stock_items, _ = db
    stock = asyncio.run(stock_items.find_one({"id": "14820"}))

    removed = asyncio.run(billing._clear_huid_codes_from_stock(stock, {"YQ2TEY", "T15K59"}))

    assert sorted(removed) == ["T15K59", "YQ2TEY"]
    doc = stock_items.docs["14820"]
    # They left the piece...
    assert doc["huid"] == "LYI3NH"
    assert [p["huid"] for p in doc["huids"]] == ["LYI3NH", "", ""]
    # ...and are remembered so a cancelled sale can pull them back.
    assert sorted(doc["released_huids"]) == ["T15K59", "YQ2TEY"]


def test_cancelled_sale_pulls_the_huid_back_from_the_manager(db):
    stock_items, huid_entries = db
    stock = asyncio.run(stock_items.find_one({"id": "14820"}))
    asyncio.run(billing._clear_huid_codes_from_stock(stock, {"LYI3NH"}))
    assert huid_entries.codes() == ["LYI3NH"]

    stock_now = asyncio.run(stock_items.find_one({"id": "14820"}))
    restored = asyncio.run(billing._pull_released_huids_back(stock_now))

    assert restored == ["LYI3NH"]
    assert huid_entries.codes() == []                       # left the Manager
    # ...and is back on the piece it came from (the other two were never released).
    assert [p["huid"] for p in stock_items.docs["14820"]["huids"]] == ["LYI3NH", "YQ2TEY", "T15K59"]
    assert stock_items.docs["14820"]["huid"] == "LYI3NH,YQ2TEY,T15K59"
    assert "released_huids" not in stock_items.docs["14820"]


def test_a_huid_another_product_used_is_never_duplicated(db):
    stock_items, huid_entries = db
    stock = asyncio.run(stock_items.find_one({"id": "14820"}))
    asyncio.run(billing._clear_huid_codes_from_stock(stock, {"YQ2TEY", "T15K59"}))
    # Another product already imported both codes, so the Manager no longer has them.
    huid_entries.docs = []

    stock_now = asyncio.run(stock_items.find_one({"id": "14820"}))
    restored = asyncio.run(billing._pull_released_huids_back(stock_now))

    assert restored == []                                   # nothing came back
    assert stock_items.docs["14820"]["huid"] == "LYI3NH"     # unchanged, no duplicate
    assert "released_huids" not in stock_items.docs["14820"]