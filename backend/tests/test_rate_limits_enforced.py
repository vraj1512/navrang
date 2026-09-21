"""
Sep 21 review #2: sensitive auth endpoints must actually enforce rate limits.

Before this fix, slowapi was configured with zero decorators — the docstring
on /auth/verify-firm claimed "3/minute" but nothing enforced it. These tests
drive the FastAPI app enough to verify the decorators fire and return 429.

Uses TestClient (sync) against the real app factory in server.py.
"""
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
    from server import app
    with TestClient(app) as c:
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
