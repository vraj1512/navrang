"""
Unit tests for the per-route latency metrics middleware + registry.

Raw ASGI callables are driven directly (no TestClient / BaseHTTPMiddleware),
matching the style of test_real_ip_middleware.py.
"""
import asyncio
from types import SimpleNamespace

import pytest

from app.middleware.latency_metrics import (
    LATENCY_BUCKET_EDGES_MS,
    LatencyMetricsMiddleware,
    bucket_index,
    record_request,
    reset_latency_metrics,
    snapshot_delta,
)


@pytest.fixture(autouse=True)
def _clean_registry():
    reset_latency_metrics()
    yield
    reset_latency_metrics()


# ------------------------------------------------------------ helpers

def make_scope(route=None, method="GET", path="/raw/path", scope_type="http", **extra):
    scope = {
        "type": scope_type,
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "path": path,
        "raw_path": path.encode("latin-1"),
        "query_string": b"",
        "root_path": "",
        "scheme": "http",
        "headers": [],
        "client": ("127.0.0.1", 50000),
        "server": ("127.0.0.1", 8000),
    }
    if route is not None:
        scope["route"] = route
    scope.update(extra)
    return scope


async def receive():
    return {"type": "http.request", "body": b"", "more_body": False}


def ok_app(messages=None):
    """Inner ASGI app that streams response.start + one or more body chunks."""
    sent_messages = messages if messages is not None else []

    async def inner(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok", "more_body": False})
        sent_messages.append("called")

    return inner, sent_messages


# ------------------------------------------------------- bucket_index

def test_bucket_edges_shape_and_ascending():
    assert len(LATENCY_BUCKET_EDGES_MS) == 42
    assert LATENCY_BUCKET_EDGES_MS[0] == 1
    assert LATENCY_BUCKET_EDGES_MS[-1] == 60000
    assert all(
        a < b for a, b in zip(LATENCY_BUCKET_EDGES_MS, LATENCY_BUCKET_EDGES_MS[1:])
    )


@pytest.mark.parametrize(
    "duration_ms, expected",
    [
        (-1.0, 0),
        (0.0, 0),
        (1.0, 0),
        (1.5, 1),
        (2.0, 1),
        (3.0, 2),
        (4.5, 4),
        (10.0, 7),
        (11.0, 8),
        (200.0, 20),
        (200.5, 21),
        (60000.0, 41),
        (60000.001, 42),   # overflow bucket == len(edges)
        (1e9, 42),
        (float("inf"), 42),
    ],
)
def test_bucket_index(duration_ms, expected):
    assert bucket_index(duration_ms) == expected


def test_overflow_bucket_is_len_edges():
    assert bucket_index(60000.01) == len(LATENCY_BUCKET_EDGES_MS)


# --------------------------------------------------- registry semantics

def test_snapshot_empty_when_nothing_recorded():
    assert snapshot_delta() == []


def test_record_and_snapshot_delta_accumulates_and_clears():
    record_request("GET", "/api/items/{id}", 5.0, 200)
    record_request("GET", "/api/items/{id}", 10.0, 200)
    record_request("POST", "/api/items/{id}", 60000.5, 500)
    record_request("POST", "/api/items/{id}", 2.0, 404)
    record_request("GET", "/api/secret/nope", 3.0, None)

    snap = snapshot_delta()

    # Sorted by (method, route)
    assert [(i["method"], i["route"]) for i in snap] == [
        ("GET", "/api/items/{id}"),
        ("GET", "/api/secret/nope"),
        ("POST", "/api/items/{id}"),
    ]

    get_item = snap[0]
    assert get_item["count"] == 2
    assert get_item["sum_ms"] == 15.0
    assert get_item["max_ms"] == 10.0
    assert get_item["errors"] == 0
    assert get_item["buckets"] == [
        [bucket_index(5.0), 1],
        [bucket_index(10.0), 1],
    ]

    secret = snap[1]
    assert secret["count"] == 1
    assert secret["errors"] == 0  # None status is unknown, not an error

    post_item = snap[2]
    assert post_item["count"] == 2
    assert post_item["sum_ms"] == 60002.5
    assert post_item["max_ms"] == 60000.5
    assert post_item["errors"] == 1  # only the 500, not the 404
    assert post_item["buckets"] == [
        [bucket_index(2.0), 1],
        [len(LATENCY_BUCKET_EDGES_MS), 1],
    ]

    # Delta was cleared
    assert snapshot_delta() == []


def test_snapshot_rounds_totals_to_three_decimals():
    record_request("GET", "/api/a", 1.23456)
    record_request("GET", "/api/a", 2.34567)
    snap = snapshot_delta()
    assert snap[0]["sum_ms"] == round(1.23456 + 2.34567, 3)
    assert snap[0]["max_ms"] == round(2.34567, 3)


def test_snapshot_clears_per_route_independently():
    record_request("GET", "/api/a", 1.0, 200)
    snap1 = snapshot_delta()
    assert len(snap1) == 1
    record_request("GET", "/api/b", 2.0, 200)
    snap2 = snapshot_delta()
    assert [(i["route"], i["count"]) for i in snap2] == [("/api/b", 1)]


def test_reset_clears_registry():
    record_request("GET", "/api/a", 1.0, 200)
    reset_latency_metrics()
    assert snapshot_delta() == []


def test_buckets_are_sorted_by_index():
    record_request("GET", "/api/a", 1000.0, 200)
    record_request("GET", "/api/a", 1.0, 200)
    record_request("GET", "/api/a", 50.0, 200)
    snap = snapshot_delta()
    indices = [b[0] for b in snap[0]["buckets"]]
    assert indices == sorted(indices)
    assert sum(b[1] for b in snap[0]["buckets"]) == 3


# ------------------------------------------------------ middleware ASGI


def run_middleware(scope, inner_app):
    sent = []

    async def send(message):
        sent.append(message)

    mw = LatencyMetricsMiddleware(inner_app)
    asyncio.run(mw(scope, receive, send))
    return sent


def test_middleware_records_route_template_not_raw_path():
    route = SimpleNamespace(path="/api/items/{item_id}")
    scope = make_scope(route=route, method="GET", path="/api/items/12345")
    inner, called = ok_app()

    sent = run_middleware(scope, inner)

    assert called == ["called"]
    assert sent == [
        {"type": "http.response.start", "status": 200, "headers": []},
        {"type": "http.response.body", "body": b"ok", "more_body": False},
    ]
    snap = snapshot_delta()
    assert len(snap) == 1
    assert snap[0]["method"] == "GET"
    assert snap[0]["route"] == "/api/items/{item_id}"
    assert snap[0]["count"] == 1
    assert snap[0]["errors"] == 0
    assert snap[0]["sum_ms"] >= 0.0
    assert snap[0]["max_ms"] == snap[0]["sum_ms"]
    assert snap[0]["buckets"] == [[bucket_index(snap[0]["sum_ms"]), 1]]


def test_middleware_unmatched_route_never_uses_raw_path():
    scope = make_scope(route=None, method="GET", path="/definitely/not/a/route/999")
    inner, _ = ok_app()

    run_middleware(scope, inner)

    snap = snapshot_delta()
    assert len(snap) == 1
    assert snap[0]["route"] == "unmatched"
    assert snap[0]["count"] == 1


def test_middleware_records_404_status_but_not_error():
    route = SimpleNamespace(path="/api/items/{item_id}")

    async def not_found_app(scope, receive, send):
        await send({"type": "http.response.start", "status": 404, "headers": []})
        await send({"type": "http.response.body", "body": b"", "more_body": False})

    run_middleware(make_scope(route=route), not_found_app)
    snap = snapshot_delta()
    assert snap[0]["count"] == 1
    assert snap[0]["errors"] == 0


def test_middleware_records_500_status_as_error():
    route = SimpleNamespace(path="/api/boom")

    async def server_error_app(scope, receive, send):
        await send({"type": "http.response.start", "status": 503, "headers": []})
        await send({"type": "http.response.body", "body": b"", "more_body": False})

    run_middleware(make_scope(route=route), server_error_app)
    snap = snapshot_delta()
    assert snap[0]["errors"] == 1


def test_middleware_records_500_and_reraises_on_exception():
    route = SimpleNamespace(path="/api/boom")

    async def raising_app(scope, receive, send):
        raise RuntimeError("kaboom")

    with pytest.raises(RuntimeError, match="kaboom"):
        run_middleware(make_scope(route=route, method="POST"), raising_app)

    snap = snapshot_delta()
    assert len(snap) == 1
    assert snap[0]["method"] == "POST"
    assert snap[0]["route"] == "/api/boom"
    assert snap[0]["count"] == 1
    assert snap[0]["errors"] == 1


def test_middleware_passes_non_http_scope_through_untouched():
    seen = {}

    async def inner(scope, receive, send):
        seen["scope"] = scope

    scope = make_scope(scope_type="lifespan")
    mw = LatencyMetricsMiddleware(inner)
    asyncio.run(mw(scope, receive, lambda m: asyncio.sleep(0)))

    assert seen["scope"] is scope
    assert snapshot_delta() == []


def test_middleware_missing_method_defaults_to_question_mark():
    scope = make_scope(route=SimpleNamespace(path="/api/x"))
    del scope["method"]
    inner, _ = ok_app()

    run_middleware(scope, inner)
    snap = snapshot_delta()
    assert snap[0]["method"] == "?"


def test_middleware_does_not_add_headers_or_buffer_body():
    route = SimpleNamespace(path="/api/stream")
    seen_messages = []

    async def streaming_app(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        for chunk in (b"a", b"b", b"c"):
            await send({"type": "http.response.body", "body": chunk, "more_body": True})
        await send({"type": "http.response.body", "body": b"", "more_body": False})

    sent = run_middleware(make_scope(route=route), streaming_app)

    assert sent[0] == {"type": "http.response.start", "status": 200, "headers": []}
    assert [m["body"] for m in sent[1:]] == [b"a", b"b", b"c", b""]
    assert all(set(m.keys()) == {"type", "body", "more_body"} for m in sent[1:])
    snap = snapshot_delta()
    assert snap[0]["count"] == 1
