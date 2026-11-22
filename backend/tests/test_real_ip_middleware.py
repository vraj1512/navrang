"""
Audit #1 regression tests: real client IP + rate-limit key eviction.

- RealIPMiddleware must honor X-Real-IP ONLY from loopback/private peers
  (host nginx on the docker bridge) and never from public peers.
- SimpleRateLimitMiddleware must evict stale IP keys so its _hits dict does
  not grow forever.
- Integration: on the real server app, the outermost RealIPMiddleware feeds
  the rewritten client IP to SimpleRateLimitMiddleware and request.client
  (which is what slowapi get_remote_address reads), with zero router edits.

The unit tests drive the middleware as raw ASGI so the peer address can be
any IP (httpx/TestClient always presents 'testclient' as the peer). The
integration test reuses the hermetic lifespan pattern from
test_rate_limits_enforced.py.
"""
import asyncio
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from starlette.responses import JSONResponse

from app.middleware.real_ip import RealIPMiddleware
from server import SimpleRateLimitMiddleware


# ---------------------------------------------------------------- helpers

def run_asgi(app, peer, headers=None, scope_type="http"):
    """Call an ASGI app with a chosen peer address; return the mutated scope."""
    scope = {
        "type": scope_type,
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "path": "/",
        "raw_path": b"/",
        "query_string": b"",
        "root_path": "",
        "scheme": "http",
        "app": app,
        "headers": [
            (k.lower().encode("latin-1"), v.encode("latin-1"))
            for k, v in (headers or {}).items()
        ],
        "client": peer,
        "server": ("127.0.0.1", 8000),
    }

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    sent = []

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return scope, sent


def echo_app():
    """Minimal ASGI app that reports the client tuple it received."""
    seen = {}

    async def inner(scope, receive, send):
        seen["client"] = scope.get("client")
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    return RealIPMiddleware(inner), seen


async def ok_call_next(request):
    return JSONResponse({"ip": request.client.host if request.client else None})


def dispatch(mw, ip, now):
    request = SimpleNamespace(client=SimpleNamespace(host=ip) if ip else None)
    return asyncio.run(mw.dispatch(request, ok_call_next))


# ------------------------------------------------- RealIPMiddleware unit

@pytest.mark.parametrize(
    "peer",
    [("172.18.0.1", 51234), ("127.0.0.1", 51234), ("10.0.0.5", 51234), ("::1", 51234)],
)
def test_header_trusted_from_private_peer(peer):
    app, seen = echo_app()
    scope, _ = run_asgi(app, peer, {"X-Real-IP": "8.8.8.8"})
    assert scope["client"] == ("8.8.8.8", 51234)
    assert seen["client"] == ("8.8.8.8", 51234)


def test_header_trusted_ipv6_value_from_private_peer():
    app, seen = echo_app()
    scope, _ = run_asgi(app, ("172.18.0.1", 40000), {"X-Real-IP": "2606:4700::1111"})
    assert scope["client"] == ("2606:4700::1111", 40000)


# NOTE: 198.51.100.x / 203.0.113.x (TEST-NET) count as is_private=True on
# Python 3.12.3+, so genuinely public IPs are used for the untrusted cases.
@pytest.mark.parametrize("peer", [("9.9.9.9", 51234), ("8.8.8.8", 51234)])
def test_header_ignored_from_public_peer(peer):
    app, seen = echo_app()
    scope, _ = run_asgi(app, peer, {"X-Real-IP": "127.0.0.1"})
    assert scope["client"] == peer
    assert seen["client"] == peer


@pytest.mark.parametrize(
    "bad", ["not-an-ip", "1.2.3.4, 5.6.7.8", "example.com", "", "999.1.1.1"]
)
def test_invalid_header_ignored(bad):
    app, seen = echo_app()
    scope, _ = run_asgi(app, ("172.18.0.1", 51234), {"X-Real-IP": bad})
    assert scope["client"] == ("172.18.0.1", 51234)
    assert seen["client"] == ("172.18.0.1", 51234)


def test_no_header_keeps_peer():
    app, seen = echo_app()
    scope, _ = run_asgi(app, ("172.18.0.1", 51234))
    assert scope["client"] == ("172.18.0.1", 51234)


def test_unparseable_peer_never_trusts_header():
    app, seen = echo_app()
    scope, _ = run_asgi(app, ("unix-socket", None), {"X-Real-IP": "8.8.8.8"})
    assert scope["client"] == ("unix-socket", None)


def test_missing_client_is_tolerated():
    app, seen = echo_app()
    scope, _ = run_asgi(app, None, {"X-Real-IP": "8.8.8.8"})
    assert scope["client"] is None


def test_non_http_scope_passes_through_untouched():
    app, seen = echo_app()
    scope, _ = run_asgi(
        app, ("172.18.0.1", 1), {"X-Real-IP": "8.8.8.8"}, scope_type="websocket"
    )
    assert scope["client"] == ("172.18.0.1", 1)


# ------------------------------------- SimpleRateLimitMiddleware eviction

def test_stale_ip_keys_are_evicted(monkeypatch):
    mw = SimpleRateLimitMiddleware(None, limit=5, window_seconds=60)
    fake_now = [1000.0]
    monkeypatch.setattr(time, "time", lambda: fake_now[0])

    for i in range(50):
        assert dispatch(mw, f"8.8.8.{i}", fake_now[0]).status_code == 200
    assert len(mw._hits) == 50

    # Advance past the window: the next dispatch sweeps every stale key.
    fake_now[0] += 61
    assert dispatch(mw, "9.9.9.9", fake_now[0]).status_code == 200
    assert set(mw._hits) == {"9.9.9.9"}


def test_empty_hit_lists_are_evicted(monkeypatch):
    mw = SimpleRateLimitMiddleware(None, limit=5, window_seconds=60)
    fake_now = [1000.0]
    monkeypatch.setattr(time, "time", lambda: fake_now[0])

    dispatch(mw, "8.8.8.8", fake_now[0])
    mw._hits["8.8.4.4"] = []  # empty bucket, e.g. all hits pruned earlier

    fake_now[0] += 61
    dispatch(mw, "9.9.9.9", fake_now[0])
    assert "8.8.4.4" not in mw._hits
    assert "8.8.8.8" not in mw._hits


def test_active_keys_survive_sweep_and_limits_still_enforced(monkeypatch):
    mw = SimpleRateLimitMiddleware(None, limit=3, window_seconds=60)
    fake_now = [1000.0]
    monkeypatch.setattr(time, "time", lambda: fake_now[0])

    for _ in range(3):
        assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 200
    assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 429

    # At +61 the first IP's hits are stale too, so the sweep evicts them and
    # the IP gets a fresh budget; other active keys are untouched.
    fake_now[0] += 61
    assert dispatch(mw, "9.9.9.9", fake_now[0]).status_code == 200
    assert "8.8.8.8" not in mw._hits
    assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 200

    # Within the same window the limit is still enforced after sweeps.
    fake_now[0] += 1
    assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 200
    assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 200
    assert dispatch(mw, "8.8.8.8", fake_now[0]).status_code == 429
    assert "9.9.9.9" in mw._hits  # active key survived the mid-window request


# ------------------------------------------------------ integration (app)

@pytest.fixture(scope="module")
def real_app_client():
    """Hermetic TestClient on the real server app (no Mongo/Redis), same
    pattern as test_rate_limits_enforced.py."""
    import server
    import app.database as database

    async def _noop():
        return None

    # MagicMock auto-creates any collection background tasks touch
    # (e.g. rag_service.run_initial_index -> db.rag_embeddings).
    fake_db = MagicMock()
    fake_db.users.find_one = AsyncMock(return_value=None)
    fake_db.firm_access_codes.find_one = AsyncMock(return_value=None)

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(server, "connect_to_mongodb", AsyncMock(return_value=None))
        mp.setattr(server, "close_mongodb_connection", AsyncMock(return_value=None))
        mp.setattr(server, "connect_redis", AsyncMock(return_value=None))
        mp.setattr(server, "close_redis", AsyncMock(return_value=None))
        mp.setattr(server, "_verify_mongodb_replica_set", _noop)
        # Imported inside startup_event at call time: patch the origin module.
        mp.setattr(database, "create_database_indexes", AsyncMock(return_value=None))
        mp.setattr(database, "init_default_users", AsyncMock(return_value=None))
        mp.setattr(database, "db", fake_db)
        with TestClient(server.app) as client:
            yield server.app, client


def test_real_ip_middleware_is_outermost(real_app_client):
    app, _ = real_app_client
    assert app.user_middleware[0].cls is RealIPMiddleware


def test_private_peer_rewrite_reaches_routes_and_simple_limiter(real_app_client):
    app, client = real_app_client

    @app.get("/api/customer-portal/__realip_probe__")
    async def probe(request: Request):
        return {"ip": request.client.host if request.client else None}

    # Find the live SimpleRateLimitMiddleware instance in the built stack.
    node = app.middleware_stack
    simple = None
    while node is not None:
        if isinstance(node, SimpleRateLimitMiddleware):
            simple = node
            break
        node = getattr(node, "app", None)
    assert simple is not None, "SimpleRateLimitMiddleware missing from stack"

    try:
        # Drive the REAL built stack through TestClient's portal (its event
        # loop; asyncio.run would clash with the running portal loop) with the
        # nginx docker-bridge peer injected into scope['client']. The outermost
        # RealIPMiddleware must rewrite it before SimpleRateLimitMiddleware and
        # the route observe it. The 'testclient' peer itself is unparseable and
        # therefore untrusted, which the unit tests above cover; TestClient
        # cannot present a real IP peer.

        async def call_stack():
            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            body = bytearray()
            status = {}

            async def send(message):
                if message["type"] == "http.response.start":
                    status["code"] = message["status"]
                elif message["type"] == "http.response.body":
                    body.extend(message.get("body", b""))

            scope = {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "path": "/api/customer-portal/__realip_probe__",
                "raw_path": b"/api/customer-portal/__realip_probe__",
                "query_string": b"",
                "root_path": "",
                "scheme": "http",
                "app": app,
                "headers": [(b"x-real-ip", b"8.8.8.8"), (b"host", b"testserver")],
                "client": ("172.18.0.1", 5555),
                "server": ("testserver", 80),
            }
            await app.middleware_stack(scope, receive, send)
            return status.get("code"), bytes(body)

        status_code, body = client.portal.call(call_stack)
        assert status_code == 200
        assert b'"ip":"8.8.8.8"' in body
        # The rate limiter bucketed the REAL visitor, not the proxy peer.
        assert "8.8.8.8" in simple._hits
        assert "172.18.0.1" not in simple._hits
    finally:
        app.router.routes[:] = [
            r for r in app.router.routes if getattr(r, "path", None) != "/api/customer-portal/__realip_probe__"
        ]
        simple._hits.pop("8.8.8.8", None)
        simple._hits.pop("testclient", None)
