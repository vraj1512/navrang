"""Tests for latency rollup persistence, aggregation, and admin endpoint."""

import asyncio
import sys
import types
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.models.user import UserRole
from app.services import latency_rollups
from app.services.latency_rollups import (
    ROLLUP_COLLECTION,
    ROLLUP_TTL_SECONDS,
    ROLLUP_WINDOW_SECONDS,
    aggregate_latency,
    flush_latency_rollups,
    latency_percentiles,
)

TEST_EDGES = (10.0, 50.0, 100.0)


@pytest.fixture(autouse=True)
def fake_latency_metrics(monkeypatch):
    """Install a stub middleware module so tests never need the real one."""
    module = types.ModuleType("app.middleware.latency_metrics")
    module.LATENCY_BUCKET_EDGES_MS = TEST_EDGES
    module.snapshot_delta = lambda: []
    monkeypatch.setitem(sys.modules, "app.middleware.latency_metrics", module)
    monkeypatch.setattr(latency_rollups, "_ttl_index_ensured", False)
    return module


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = docs or []
        self.queries = []
        self.create_index = AsyncMock(return_value="ts_1")
        self.insert_one = AsyncMock()

    def find(self, query):
        self.queries.append(query)
        collection = self

        class Cursor:
            async def to_list(self, length=None):
                return collection.docs

        return Cursor()


class FakeDb:
    def __init__(self, collection):
        self.collection = collection

    def __getitem__(self, name):
        assert name == ROLLUP_COLLECTION
        return self.collection


# --- pure percentile math -------------------------------------------------


def test_percentiles_exact_nearest_rank():
    # count=100, edges (10, 50, 100), overflow index 3
    buckets = {0: 50, 1: 40, 2: 5, 3: 5}
    result = latency_percentiles(buckets, count=100, max_ms=500.0)
    # rank 50 -> bucket 0 (10), rank 95 -> bucket 2 (100), rank 99 -> overflow (max_ms)
    assert result == {"p50_ms": 10.0, "p95_ms": 100.0, "p99_ms": 500.0}


def test_percentiles_accepts_list_of_pairs_and_min_rank_one():
    buckets = [[0, 5], [1, 4], [2, 1]]
    result = latency_percentiles(buckets, count=10, max_ms=999.0)
    # p50 rank 5 -> bucket0, p95 rank 10 -> bucket2, p99 rank 10 -> bucket2
    assert result == {"p50_ms": 10.0, "p95_ms": 100.0, "p99_ms": 100.0}

    single = latency_percentiles([[1, 1]], count=1, max_ms=999.0)
    assert single == {"p50_ms": 50.0, "p95_ms": 50.0, "p99_ms": 50.0}


def test_percentiles_overflow_uses_max_ms():
    result = latency_percentiles({1: 10, 3: 10}, count=20, max_ms=777.5)
    # p50 rank 10 -> bucket1 (50); p95 rank 19 -> overflow; p99 rank 20 -> overflow
    assert result == {"p50_ms": 50.0, "p95_ms": 777.5, "p99_ms": 777.5}


def test_percentiles_empty_buckets():
    assert latency_percentiles({}, count=0, max_ms=100.0) == {
        "p50_ms": 0.0,
        "p95_ms": 0.0,
        "p99_ms": 0.0,
    }
    assert latency_percentiles([], count=10, max_ms=100.0) == {
        "p50_ms": 0.0,
        "p95_ms": 0.0,
        "p99_ms": 0.0,
    }
    assert latency_percentiles({0: 0}, count=10, max_ms=100.0) == {
        "p50_ms": 0.0,
        "p95_ms": 0.0,
        "p99_ms": 0.0,
    }


# --- flush_latency_rollups ------------------------------------------------


def test_flush_inserts_one_rollup_doc(fake_latency_metrics):
    snapshot = [
        {
            "method": "GET",
            "route": "/api/health",
            "count": 3,
            "sum_ms": 15.0,
            "max_ms": 8.0,
            "errors": 0,
            "buckets": [[0, 2], [1, 1]],
        }
    ]
    fake_latency_metrics.snapshot_delta = lambda: snapshot
    collection = FakeCollection()
    db = FakeDb(collection)

    before = datetime.now(timezone.utc)
    result = asyncio.run(flush_latency_rollups(db))
    after = datetime.now(timezone.utc)

    assert result == 1
    collection.create_index.assert_awaited_once_with(
        "ts", expireAfterSeconds=ROLLUP_TTL_SECONDS, background=True
    )
    collection.insert_one.assert_awaited_once()
    doc = collection.insert_one.await_args.args[0]
    assert set(doc.keys()) == {"ts", "window_seconds", "routes"}
    assert doc["window_seconds"] == ROLLUP_WINDOW_SECONDS
    assert doc["routes"] == snapshot
    assert doc["ts"].tzinfo is not None
    assert before <= doc["ts"] <= after


def test_flush_empty_snapshot_does_not_insert(fake_latency_metrics):
    collection = FakeCollection()
    db = FakeDb(collection)

    assert asyncio.run(flush_latency_rollups(db)) == 0
    collection.create_index.assert_not_awaited()
    collection.insert_one.assert_not_awaited()


def test_flush_db_error_returns_zero(fake_latency_metrics):
    fake_latency_metrics.snapshot_delta = lambda: [{"method": "GET", "route": "/x", "count": 1}]
    collection = FakeCollection()
    collection.insert_one = AsyncMock(side_effect=RuntimeError("mongo down"))
    db = FakeDb(collection)

    assert asyncio.run(flush_latency_rollups(db)) == 0


# --- aggregate_latency ----------------------------------------------------


def _route(method, route, count, sum_ms, max_ms, errors, buckets):
    return {
        "method": method,
        "route": route,
        "count": count,
        "sum_ms": sum_ms,
        "max_ms": max_ms,
        "errors": errors,
        "buckets": buckets,
    }


def test_aggregate_merges_filters_and_sorts():
    docs = [
        {
            "ts": datetime.now(timezone.utc),
            "routes": [
                _route("GET", "/a", 10, 100.0, 200.0, 1, [[0, 5], [2, 5]]),
                _route("POST", "/b", 2, 80.0, 90.0, 0, [[1, 2]]),
                _route("GET", "/slow", 10, 900.0, 800.0, 3, [[3, 10]]),
            ],
        },
        {
            "ts": datetime.now(timezone.utc),
            "routes": [
                _route("GET", "/a", 10, 300.0, 400.0, 0, [[0, 5], [1, 5]]),
                _route("POST", "/b", 1, 20.0, 30.0, 1, [[0, 1]]),
                _route("GET", "/slow", 10, 900.0, 800.0, 0, [[3, 10]]),
            ],
        },
    ]
    collection = FakeCollection(docs=docs)
    db = FakeDb(collection)

    before = datetime.now(timezone.utc)
    rows = asyncio.run(aggregate_latency(db, hours=24, min_count=5))
    after = datetime.now(timezone.utc)

    # single find query with the right cutoff window
    assert len(collection.queries) == 1
    cutoff = collection.queries[0]["ts"]["$gte"]
    assert before - timedelta(hours=24) <= cutoff <= after - timedelta(hours=24)

    # POST /b (count 3) filtered out by min_count=5
    assert [r["route"] for r in rows] == ["/slow", "/a"]

    slow, a = rows
    # merged buckets overflow -> max_ms; highest p95 first
    assert slow["p95_ms"] == 800.0
    assert slow["p99_ms"] == 800.0
    assert slow["count"] == 20
    assert slow["avg_ms"] == 90.0
    assert slow["errors"] == 3

    # /a merged: 20 samples, sum 400, max 400, errors 1
    # buckets merged -> {0:10, 1:5, 2:5}; p50 rank 10 -> 10, p95 rank 19 -> 100
    assert a["count"] == 20
    assert a["avg_ms"] == 20.0
    assert a["max_ms"] == 400.0
    assert a["p50_ms"] == 10.0
    assert a["p95_ms"] == 100.0
    assert a["p99_ms"] == 100.0
    assert a["errors"] == 1


def test_aggregate_ties_sorted_by_route_asc():
    docs = [
        {
            "ts": datetime.now(timezone.utc),
            "routes": [
                _route("GET", "/zeta", 10, 10.0, 10.0, 0, [[0, 10]]),
                _route("GET", "/alpha", 10, 10.0, 10.0, 0, [[0, 10]]),
            ],
        }
    ]
    rows = asyncio.run(aggregate_latency(FakeDb(FakeCollection(docs)), hours=1, min_count=1))
    assert [r["route"] for r in rows] == ["/alpha", "/zeta"]


# --- router ---------------------------------------------------------------


def test_router_exposes_admin_only_latency_endpoint():
    from app.routers import perf_latency

    assert perf_latency.router.tags == ["System Ops"]
    routes = [
        r for r in perf_latency.router.routes
        if getattr(r, "path", None) == "/perf/latency" and "GET" in getattr(r, "methods", set())
    ]
    assert len(routes) == 1
    dependant = routes[0].dependant

    admin_dep_found = False
    for dep in dependant.dependencies:
        closure_vals = []
        if dep.call and getattr(dep.call, "__closure__", None):
            for cell in dep.call.__closure__:
                try:
                    closure_vals.append(cell.cell_contents)
                except ValueError:
                    pass
        for val in closure_vals:
            if isinstance(val, (list, tuple, set)) and UserRole.ADMIN in val:
                admin_dep_found = True
    assert admin_dep_found, "GET /perf/latency must require admin role"


def test_router_returns_503_on_db_failure(monkeypatch):
    from app.routers import perf_latency

    async def boom(*args, **kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(perf_latency, "aggregate_latency", boom)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(perf_latency.get_route_latency(hours=24, min_count=1, _={}))
    assert exc_info.value.status_code == 503


def test_router_returns_window_and_rows(monkeypatch):
    from app.routers import perf_latency

    captured = {}

    async def fake_aggregate(db, hours=24, min_count=1):
        captured.update(hours=hours, min_count=min_count, db=db)
        return [{"route": "/x"}]

    monkeypatch.setattr(perf_latency, "aggregate_latency", fake_aggregate)
    monkeypatch.setattr(perf_latency.database, "db", "SENTINEL_DB")

    result = asyncio.run(perf_latency.get_route_latency(hours=6, min_count=2, _={}))
    assert result == {"window_hours": 6, "routes": [{"route": "/x"}]}
    assert captured == {"hours": 6, "min_count": 2, "db": "SENTINEL_DB"}
