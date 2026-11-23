"""
ALTCHA self-hosted proof-of-work CAPTCHA on the public customer portal.

Covers:
- altcha_service.create_challenge: signed, expiring, widget-compatible wire
  format (parameters + signature).
- altcha_service.verify_payload: valid solve, wrong solution, wrong secret,
  expiry, malformed payload, missing payload, unset secret, replay
  (single-use) via Redis SET NX and via the per-process fallback.
- /customer-portal/altcha/challenge: 404 when disabled, challenge when on,
  30/minute rate limit registered.
- /customer-portal/track: 403 when ALTCHA is configured and the payload is
  missing/invalid/replayed; unchanged behavior when unset; valid payload
  proceeds to the order lookup.
- /customer-portal/config: altcha_enabled flag, never leaks the secret.
"""
import asyncio
import base64
import json
import os
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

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

import altcha

from app.config import Config
from app.services import altcha_service, cache_service
from app.routers import customer_portal
from app.utils.rate_limiter import limiter as shared_limiter

TEST_SECRET = "test-altcha-hmac-secret"
# Small cost so the suite stays fast; production default is 50000.
TEST_COST = 200


def undecorated(function):
    return getattr(function, "__wrapped__", function)


def _request():
    return SimpleNamespace(client=SimpleNamespace(host="203.0.113.7"))


def _track_body(payload=None):
    return customer_portal.TrackOrderRequest(
        order_number="NJ-2026-0001",
        customer_phone="9876543210",
        altcha_payload=payload,
    )


def _solved_payload(secret=TEST_SECRET, cost=TEST_COST, ttl=300, counter=None):
    """Create + solve a challenge exactly like the browser widget would."""
    challenge = altcha.create_challenge(
        algorithm=altcha_service.ALGORITHM,
        cost=cost,
        expires_at=int(time.time()) + ttl,
        hmac_secret=secret,
        counter=counter,
    )
    solution = altcha.solve_challenge(challenge)
    assert solution is not None
    return altcha.Payload(challenge, solution).to_base64()


@pytest.fixture
def altcha_on(monkeypatch):
    monkeypatch.setattr(Config, "ALTCHA_HMAC_SECRET", TEST_SECRET, raising=False)
    monkeypatch.setattr(Config, "ALTCHA_COST", TEST_COST, raising=False)
    monkeypatch.setattr(Config, "ALTCHA_TTL_SECONDS", 300, raising=False)
    # No Redis in unit tests: exercise the per-process fallback store.
    monkeypatch.setattr(cache_service, "redis_client", None)
    altcha_service._memory_used.clear()
    yield
    altcha_service._memory_used.clear()


@pytest.fixture
def altcha_off(monkeypatch):
    monkeypatch.setattr(Config, "ALTCHA_HMAC_SECRET", None, raising=False)


def _fake_orders(monkeypatch, order=None):
    orders = SimpleNamespace(find_one=AsyncMock(return_value=order))
    monkeypatch.setattr(customer_portal.database, "db", SimpleNamespace(orders=orders))
    return orders


FOUND_ORDER = {
    "id": "order-1",
    "order_number": "NJ-2026-0001",
    "customer_name": "Test Customer",
    "status": "booked",
    "grand_total": 10000,
}


# ---------- create_challenge ----------

def test_create_challenge_wire_format_and_signature(altcha_on):
    wire = altcha_service.create_challenge()

    assert set(wire.keys()) == {"parameters", "signature"}
    params = wire["parameters"]
    assert params["algorithm"] == "PBKDF2/SHA-256"
    assert params["cost"] == TEST_COST
    assert params["expiresAt"] > time.time()
    assert params["expiresAt"] <= time.time() + 300
    # Signature verifies against our secret and not another one.
    parsed = altcha.Challenge.from_dict(wire)
    good = altcha.verify_solution(
        altcha.Payload(parsed, altcha.Solution(counter=0, derived_key="00")),
        TEST_SECRET,
    )
    assert good.invalid_signature is False
    bad = altcha.verify_solution(
        altcha.Payload(parsed, altcha.Solution(counter=0, derived_key="00")),
        "other-secret",
    )
    assert bad.verified is False
    assert bad.invalid_signature is True


def test_create_challenge_is_random_per_call(altcha_on):
    a = altcha_service.create_challenge()
    b = altcha_service.create_challenge()
    assert a["parameters"]["nonce"] != b["parameters"]["nonce"]
    assert a["signature"] != b["signature"]


# ---------- verify_payload ----------

def test_verify_valid_solution(altcha_on):
    assert asyncio.run(altcha_service.verify_payload(_solved_payload())) is True


def test_verify_wrong_solution_rejected(altcha_on):
    payload = altcha.Payload.from_base64(_solved_payload())
    # Corrupt the derived key while keeping the valid challenge signature.
    payload.solution.derived_key = "00" * 32
    tampered = payload.to_base64()
    assert asyncio.run(altcha_service.verify_payload(tampered)) is False


def test_verify_wrong_secret_rejected(altcha_on):
    foreign = _solved_payload(secret="attacker-secret")
    assert asyncio.run(altcha_service.verify_payload(foreign)) is False


def test_verify_expired_challenge_rejected(altcha_on):
    expired = _solved_payload(ttl=-10)
    assert asyncio.run(altcha_service.verify_payload(expired)) is False


def test_verify_replay_rejected_memory_store(altcha_on):
    payload = _solved_payload()
    assert asyncio.run(altcha_service.verify_payload(payload)) is True
    # Same solved challenge a second time: single-use, must fail.
    assert asyncio.run(altcha_service.verify_payload(payload)) is False


def test_verify_replay_rejected_redis_store(altcha_on, monkeypatch):
    calls = []

    async def fake_set(key, value, nx=False, ex=None):
        calls.append((key, nx, ex))
        # First claim wins, second loses (SET NX semantics).
        return True if len(calls) == 1 else None

    monkeypatch.setattr(
        cache_service, "redis_client", SimpleNamespace(set=fake_set)
    )
    payload = _solved_payload()
    assert asyncio.run(altcha_service.verify_payload(payload)) is True
    assert asyncio.run(altcha_service.verify_payload(payload)) is False
    assert len(calls) == 2
    key, nx, ex = calls[0]
    assert key.startswith("navrang:altcha:used:")
    assert nx is True
    assert 0 < ex <= 301


def test_verify_redis_error_falls_back_to_memory(altcha_on, monkeypatch):
    async def broken_set(*args, **kwargs):
        raise ConnectionError("redis down")

    monkeypatch.setattr(
        cache_service, "redis_client", SimpleNamespace(set=broken_set)
    )
    payload = _solved_payload()
    assert asyncio.run(altcha_service.verify_payload(payload)) is True
    assert asyncio.run(altcha_service.verify_payload(payload)) is False


def test_verify_malformed_payload_rejected(altcha_on):
    for bad in ("not-base64!!", base64.b64encode(b"{}").decode(), "e30="):
        assert asyncio.run(altcha_service.verify_payload(bad)) is False


def test_verify_missing_payload_fails_closed(altcha_on):
    assert asyncio.run(altcha_service.verify_payload(None)) is False
    assert asyncio.run(altcha_service.verify_payload("   ")) is False


def test_verify_unset_secret_fails_closed(altcha_off):
    assert altcha_service.is_enabled() is False
    assert asyncio.run(altcha_service.verify_payload(_solved_payload())) is False


def test_memory_store_full_fails_closed(altcha_on, monkeypatch):
    monkeypatch.setattr(altcha_service, "_MEMORY_MAX_ENTRIES", 1)
    altcha_service._memory_used["live-entry"] = time.time() + 999
    assert asyncio.run(altcha_service.verify_payload(_solved_payload())) is False


# ---------- /customer-portal/altcha/challenge ----------

def test_challenge_endpoint_404_when_disabled(altcha_off):
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.get_altcha_challenge)(_request()))
    assert excinfo.value.status_code == 404


def test_challenge_endpoint_returns_challenge_when_enabled(altcha_on):
    result = asyncio.run(
        undecorated(customer_portal.get_altcha_challenge)(_request())
    )
    assert "parameters" in result and "signature" in result


def test_challenge_endpoint_has_thirty_per_minute_limit():
    key = (
        f"{customer_portal.get_altcha_challenge.__module__}."
        f"{undecorated(customer_portal.get_altcha_challenge).__name__}"
    )
    limits = [str(g.limit) for g in shared_limiter._route_limits.get(key, [])]
    assert any("30 per 1 minute" in s for s in limits), limits


# ---------- /customer-portal/track gate ----------

def test_track_requires_payload_when_altcha_configured(altcha_on, monkeypatch):
    orders = _fake_orders(monkeypatch)
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.track_order)(
            request=_request(), track_request=_track_body(payload=None),
        ))
    assert excinfo.value.status_code == 403
    orders.find_one.assert_not_awaited()


def test_track_invalid_payload_rejected(altcha_on, monkeypatch):
    orders = _fake_orders(monkeypatch)
    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.track_order)(
            request=_request(), track_request=_track_body(payload="garbage"),
        ))
    assert excinfo.value.status_code == 403
    orders.find_one.assert_not_awaited()


def test_track_replayed_payload_rejected(altcha_on, monkeypatch):
    orders = _fake_orders(monkeypatch, order=FOUND_ORDER)
    payload = _solved_payload()
    first = asyncio.run(undecorated(customer_portal.track_order)(
        request=_request(), track_request=_track_body(payload=payload),
    ))
    assert first["success"] is True

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.track_order)(
            request=_request(), track_request=_track_body(payload=payload),
        ))
    assert excinfo.value.status_code == 403
    assert orders.find_one.await_count == 1


def test_track_valid_payload_proceeds(altcha_on, monkeypatch):
    _fake_orders(monkeypatch, order=FOUND_ORDER)
    result = asyncio.run(undecorated(customer_portal.track_order)(
        request=_request(), track_request=_track_body(payload=_solved_payload()),
    ))
    assert result["success"] is True
    assert result["order_summary"]["order_number"] == "NJ-2026-0001"


def test_track_unset_secret_falls_back_without_altcha(altcha_off, monkeypatch):
    """No secret configured: no payload needed, lookup runs (rate-limit only)."""
    _fake_orders(monkeypatch, order=FOUND_ORDER)
    result = asyncio.run(undecorated(customer_portal.track_order)(
        request=_request(), track_request=_track_body(payload=None),
    ))
    assert result["success"] is True


# ---------- /customer-portal/config ----------

def test_portal_config_altcha_flag(altcha_on):
    result = asyncio.run(customer_portal.get_portal_config())
    assert result["altcha_enabled"] is True
    assert TEST_SECRET not in json.dumps(result)


def test_portal_config_altcha_off(altcha_off):
    result = asyncio.run(customer_portal.get_portal_config())
    assert result["altcha_enabled"] is False
