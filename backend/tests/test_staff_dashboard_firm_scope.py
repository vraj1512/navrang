"""Staff dashboard endpoints must count today's work and stay inside one firm.

Three bugs the staff landing page depended on:
  * /jewellery-entries ignored start_date/end_date, so "Today Entries" showed the
    all-time total.
  * /orders only understood from_date/to_date, so "Today Orders" did the same.
  * /orders, /billing/today-stats and /api/delivery/status trusted a raw firm_id
    query param, so any logged-in user could read the other firm's books by
    asking for firm_id=IE1 without an IE1 firm token.
"""
import asyncio
import os
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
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

from app.routers import billing, delivery, jewellery, orders


def bare_request():
    """A logged-in request with no IE1 firm token."""
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b""})


class FakeCursor:
    def __init__(self, docs, sink):
        self._docs = docs
        self._sink = sink

    def sort(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    async def to_list(self, length=None):
        return list(self._docs)


class FakeCollection:
    def __init__(self, docs=None, sink=None):
        self._docs = docs or []
        self._sink = sink if sink is not None else []

    def find(self, query, projection=None):
        self._sink.append(query)
        return FakeCursor(self._docs, self._sink)


# ── Date filtering: the dashboard's "today" cards ────────────────────────────


def test_jewellery_entries_apply_start_and_end_date(monkeypatch):
    captured = {}
    queries = []

    async def fake_paginate(collection, query, page, page_size, sort_by, sort_order):
        queries.append(query)
        return {"items": [], "total": 0, "page": page, "page_size": page_size}

    monkeypatch.setattr(jewellery, "paginate_results", fake_paginate)
    monkeypatch.setattr(jewellery.database, "db", SimpleNamespace(jewellery_entries=FakeCollection()))

    asyncio.run(jewellery.get_jewellery_entries(
        page=1,
        page_size=1,
        supplier_id=None,
        start_date="2026-10-01",
        end_date="2026-10-01",
        request=bare_request(),
        firm_id="NJ",
    ))

    assert queries, "endpoint never queried the collection"
    assert queries[0]["entry_date"] == {"$gte": "2026-10-01", "$lte": "2026-10-01"}, captured


def test_jewellery_entries_without_dates_stay_unfiltered(monkeypatch):
    queries = []

    async def fake_paginate(collection, query, page, page_size, sort_by, sort_order):
        queries.append(query)
        return {"items": [], "total": 0, "page": page, "page_size": page_size}

    monkeypatch.setattr(jewellery, "paginate_results", fake_paginate)
    monkeypatch.setattr(jewellery.database, "db", SimpleNamespace(jewellery_entries=FakeCollection()))

    asyncio.run(jewellery.get_jewellery_entries(
        page=1,
        page_size=1,
        supplier_id=None,
        start_date=None,
        end_date=None,
        request=bare_request(),
        firm_id="NJ",
    ))

    assert "entry_date" not in queries[0]


def test_orders_accept_from_date_and_to_date(monkeypatch):
    queries = []

    async def fake_paginate(collection, query, page, page_size, sort_by, sort_order):
        queries.append(query)
        return {"items": [], "total": 0, "page": page, "page_size": page_size}

    monkeypatch.setattr(orders, "paginate_results", fake_paginate)
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(orders=FakeCollection()))

    asyncio.run(orders.list_orders(
        page=1,
        page_size=1,
        status=None,
        customer_phone=None,
        customer_name=None,
        from_date="2026-10-01",
        to_date="2026-10-01",
        sort_by="created_at",
        sort_order=-1,
        firm_id="NJ",
        request=bare_request(),
    ))

    assert queries[0]["order_date"] == {"$gte": "2026-10-01", "$lte": "2026-10-01"}


# ── Firm isolation: IE1 needs a real firm token ──────────────────────────────


def test_orders_reject_ie1_without_firm_token(monkeypatch):
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(orders=FakeCollection()))

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(orders.list_orders(
            page=1,
            page_size=1,
            status=None,
            customer_phone=None,
            customer_name=None,
            from_date=None,
            to_date=None,
            sort_by="created_at",
            sort_order=-1,
            firm_id="IE1",
            request=bare_request(),
        ))

    assert excinfo.value.status_code == 403


def test_billing_today_stats_rejects_ie1_without_firm_token():
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(billing.get_today_stats(request=bare_request(), firm_id="IE1", current_user={"id": "u1"}))

    assert excinfo.value.status_code == 403


def test_delivery_status_scopes_queries_to_the_verified_firm():
    captured = []
    db = SimpleNamespace(
        settlements=FakeCollection([], captured),
        supplier_returns=FakeCollection([], captured),
    )

    import app.database as database_module
    original = database_module.db
    database_module.db = db
    try:
        asyncio.run(delivery.get_delivery_status(request=bare_request(), firm_id="NJ", current_user={"id": "u1"}))
    finally:
        database_module.db = original

    assert len(captured) == 4, "expected four delivery queries"
    nj_only = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    for query in captured:
        assert "$and" in query, query
        assert nj_only in query["$and"], query
        assert "IE1" not in str(query), query


def test_delivery_status_rejects_ie1_without_firm_token():
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(delivery.get_delivery_status(request=bare_request(), firm_id="IE1", current_user={"id": "u1"}))

    assert excinfo.value.status_code == 403