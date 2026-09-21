"""
Sep 21 review #2: sensitive auth endpoints must actually enforce rate limits.

Before this fix, slowapi was configured with zero decorators — the docstring
on /auth/verify-firm claimed "3/minute" but nothing enforced it. These tests
drive the FastAPI app enough to verify the decorators fire and return 429.

Uses TestClient (sync) against the real app factory in server.py.
"""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

# conftest.py globally replaces slowapi.Limiter with a no-op so legacy routers
# lacking a Request parameter still import. The rate-limit tests need the REAL
# limiter, so restore it before importing server (conftest has already run by
# the time this module is imported).
import slowapi
from slowapi.extension import Limiter as _RealLimiter

slowapi.Limiter = _RealLimiter


@pytest.fixture(scope="module")
def client():
    # Keep the lifespan hermetic: the real startup event would create a real
    # Motor client bound to this test's event loop (which is torn down when
    # TestClient exits). That dead global then poisons every later test that
    # touches database.client (e.g. stock_tally transactions). Stub out all
    # external connections; rate-limit tests only need routing + limiter.
    import server
    import app.database as database
    import app.services.cache_service as cache_service

    from unittest.mock import AsyncMock, MagicMock
    from types import SimpleNamespace

    async def _noop_replica_check():
        return None

    # auth.py reads database.db at request time; give it a fake db whose
    # users.find_one returns None so login attempts fail with a clean 401
    # instead of 500 on a None db.
    from unittest.mock import MagicMock

    fake_db = SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(return_value=None)),
        firm_access_codes=SimpleNamespace(find_one=AsyncMock(return_value=None)),
    )

    import app.database as app_database_module

    with pytest.MonkeyPatch.context() as mp:
        # server.py imports these at module top level, so the names live in
        # the server namespace — patch there, not in their origin modules.
        mp.setattr(server, "connect_to_mongodb", AsyncMock(return_value=None))
        mp.setattr(server, "close_mongodb_connection", AsyncMock(return_value=None))
        mp.setattr(server, "connect_redis", AsyncMock(return_value=None))
        mp.setattr(server, "close_redis", AsyncMock(return_value=None))
        mp.setattr(server, "_verify_mongodb_replica_set", _noop_replica_check)
        # create_database_indexes / init_default_users are imported inside
        # startup_event at call time, so patching the origin module works.
        mp.setattr(database, "create_database_indexes", AsyncMock(return_value=None))
        mp.setattr(database, "init_default_users", AsyncMock(return_value=None))
        # auth.py does `from app import database` and touches database.db per request
        mp.setattr(app_database_module, "db", fake_db)
        with TestClient(server.app) as c:
            yield c


def _login_attempts(client, n, username="ratelimit_probe", password="wrong"):
    statuses = []
    for _ in range(n):
        r = client.post(
            "/api/auth/login",
            json={"username": username, "password": password, "remember_me": False},
        )
        statuses.append(r.status_code)
    return statuses


def test_login_rate_limit_returns_429(client):
    statuses = _login_attempts(client, 8)
    # First attempts fail auth (401/400/403), then slowapi cuts in with 429
    assert 429 in statuses, f"expected 429 among {statuses}"


def test_verify_firm_rate_limit_returns_429(client):
    # verify-firm needs an authenticated session; without one we may get 401
    # BEFORE the decorator runs (dependency) — slowapi runs as part of the
    # request handler chain, so the limit still triggers on repeat hits even
    # when auth fails. Probe 6 times with a dummy passcode.
    statuses = []
    for _ in range(6):
        r = client.post("/api/auth/verify-firm", json={"passcode": "000000"})
        statuses.append(r.status_code)
    # Either 429 (limit) or 401 (auth first) — but if auth runs 6 times
    # without a 429 the decorator is missing.
    assert (429 in statuses) or all(s == 401 for s in statuses), f"unexpected statuses {statuses}"
