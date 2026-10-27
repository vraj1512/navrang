"""A saved directory segment can drive a campaign audience.

The important property is that membership is resolved at use time with the same
filters the ledger screen runs, and that a segment can never silently widen to
"everyone" in the firm. These tests do not send anything.
"""

import os
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers import whatsapp_campaigns as wc


class FakeCursor:
    def __init__(self, rows):
        self._rows = list(rows)

    def limit(self, maximum):
        self._rows = self._rows[:maximum]
        return self

    async def to_list(self, length=None):
        return self._rows if length is None else self._rows[:length]

    def __aiter__(self):
        self._it = iter(self._rows)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class FakeCollection:
    def __init__(self, rows=(), one=None):
        self.rows = list(rows)
        self.one = one
        self.find_queries = []

    def find(self, query, projection=None):
        self.find_queries.append(query)
        return FakeCursor(self.rows)

    async def find_one(self, query, projection=None):
        return self.one


def segment_db(monkeypatch, segment=None, members=()):
    db = SimpleNamespace(
        customer_segments=FakeCollection(one=segment),
        customers=FakeCollection(rows=members),
        invoices=FakeCollection(),
    )
    monkeypatch.setattr(wc.database, "db", db)
    return db


def test_directory_segment_resolves_current_members(monkeypatch):
    segment_db(monkeypatch,
        segment={"id": "seg-1", "name": "Jaipur families", "filters": {"city": "Jaipur", "view": "family"}},
        members=[{"id": "c1"}, {"id": "c2"}],
    )
    clause = asyncio_run(wc._directory_segment_clause("seg-1"))
    assert clause == [{"customer_id": {"$in": ["c1", "c2"]}}]


def test_unknown_directory_segment_is_an_error_not_everyone(monkeypatch):
    segment_db(monkeypatch, segment=None)
    with pytest.raises(HTTPException) as error:
        asyncio_run(wc._directory_segment_clause("missing"))
    assert error.value.status_code == 404


def test_empty_directory_segment_matches_nobody(monkeypatch):
    segment_db(monkeypatch, segment={"id": "seg-1", "filters": {"tag": "vip"}}, members=[])
    assert asyncio_run(wc._directory_segment_clause("seg-1")) == [{"customer_id": {"$in": []}}]


def test_gather_customers_restricts_invoices_to_segment_members(monkeypatch):
    db = segment_db(monkeypatch,
        segment={"id": "seg-1", "filters": {"city": "Jaipur"}},
        members=[{"id": "c1", "name": "One", "contact": "9429159819", "family_id": "fam-1"}],
    )
    db.invoices.rows = [
        {"customer_id": "c1", "customer_name": "One", "customer_whatsapp": "9429159819"},
    ]
    rows = asyncio_run(wc._gather_customers("NJ", None, 100, directory_segment_id="seg-1"))

    invoice_query = db.invoices.find_queries[0]
    assert {"customer_id": {"$in": ["c1"]}} in invoice_query["$and"]
    assert [row["contact"] for row in rows] == ["9429159819"]


def asyncio_run(coro):
    import asyncio
    return asyncio.run(coro)