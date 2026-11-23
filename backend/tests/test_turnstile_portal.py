"""
Audit #3: config-gated Cloudflare Turnstile on the public customer portal,
plus strict per-IP limits on portal tracking and delivery confirmation.

Covers:
- turnstile_service.verify_turnstile: success, rejection, fail-closed on
  missing token / unset secret / network errors (mocked siteverify).
- /customer-portal/track: 403 when Turnstile is configured and the token is
  missing or invalid; unchanged behavior (rate-limit fallback) when unset.
- /customer-portal/config: exposes the site key only when fully configured,
  never any secret.
- Rate-limit decorator presence: track and delivery confirm carry a strict
  10/minute limit on the shared app limiter.
"""
import asyncio
import os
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

import httpx

from app.config import Config
from app.services import turnstile_service
from app.routers import customer_portal
from app.utils.rate_limiter import limiter as shared_limiter


def undecorated(function):
    return getattr(function, "__wrapped__", function)


def _request():
    return SimpleNamespace(client=SimpleNamespace(host="203.0.113.7"))


def _track_body(token=None):
    return customer_portal.TrackOrderRequest(
        order_number="NJ-2026-0001",
        customer_phone="9876543210",
        turnstile_token=token,
    )


def _fake_siteverify(monkeypatch, *, json_body=None, status_code=200, exc=None):
    """Patch httpx.AsyncClient so siteverify never touches the network.

    Returns the mock client so tests can assert the posted payload.
    """
    response = SimpleNamespace(
        status_code=status_code,
        json=lambda: json_body or {},
        raise_for_status=lambda: None,
    )
    client = SimpleNamespace(post=AsyncMock(return_value=response))
    if exc is not None:
        client.post = AsyncMock(side_effect=exc)

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            self.init_kwargs = kwargs

        async def __aenter__(self):
            return client

        async def __aexit__(self, *args):
            return False

    monkeypatch.setattr(turnstile_service.httpx, "AsyncClient", _FakeAsyncClient)
    return client


@pytest.fixture
def turnstile_on(monkeypatch):
    monkeypatch.setattr(Config, "TURNSTILE_SECRET_KEY", "test-secret", raising=False)
    monkeypatch.setattr(Config, "TURNSTILE_SITE_KEY", "test-site-key", raising=False)
    # Isolate from ALTCHA: this suite tests the Turnstile gate alone.
    monkeypatch.setattr(Config, "ALTCHA_HMAC_SECRET", None, raising=False)


@pytest.fixture
def turnstile_off(monkeypatch):
    monkeypatch.setattr(Config, "TURNSTILE_SECRET_KEY", None, raising=False)
    monkeypatch.setattr(Config, "TURNSTILE_SITE_KEY", None, raising=False)


# ---------- turnstile_service ----------

def test_verify_turnstile_success_posts_secret_token_and_ip(monkeypatch, turnstile_on):
    client = _fake_siteverify(monkeypatch, json_body={"success": True})

    ok = asyncio.run(turnstile_service.verify_turnstile("widget-token", "203.0.113.7"))

    assert ok is True
    client.post.assert_awaited_once()
    url = client.post.await_args.args[0]
    payload = client.post.await_args.kwargs["data"]
    assert url == "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    assert payload == {
        "secret": "test-secret",
        "response": "widget-token",
        "remoteip": "203.0.113.7",
    }


def test_verify_turnstile_rejection_returns_false(monkeypatch, turnstile_on):
    _fake_siteverify(
        monkeypatch,
        json_body={"success": False, "error-codes": ["invalid-input-response"]},
    )
    assert asyncio.run(turnstile_service.verify_turnstile("bad-token")) is False


def test_verify_turnstile_missing_token_fails_closed_without_network(monkeypatch, turnstile_on):
    client = _fake_siteverify(monkeypatch, json_body={"success": True})
    assert asyncio.run(turnstile_service.verify_turnstile(None)) is False
    assert asyncio.run(turnstile_service.verify_turnstile("   ")) is False
    client.post.assert_not_awaited()


def test_verify_turnstile_unset_secret_returns_false_without_network(monkeypatch, turnstile_off):
    client = _fake_siteverify(monkeypatch, json_body={"success": True})
    assert asyncio.run(turnstile_service.verify_turnstile("widget-token")) is False
    assert turnstile_service.is_enabled() is False
    client.post.assert_not_awaited()


def test_verify_turnstile_network_error_fails_closed(monkeypatch, turnstile_on):
    _fake_siteverify(monkeypatch, exc=httpx.ConnectTimeout("boom"))
    assert asyncio.run(turnstile_service.verify_turnstile("widget-token")) is False


# ---------- /customer-portal/track gate ----------

def test_track_requires_token_when_turnstile_configured(monkeypatch, turnstile_on):
    orders = SimpleNamespace(find_one=AsyncMock())
    monkeypatch.setattr(customer_portal.database, "db", SimpleNamespace(orders=orders))

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.track_order)(
            request=_request(), track_request=_track_body(token=None),
        ))

    assert excinfo.value.status_code == 403
    orders.find_one.assert_not_awaited()


def test_track_invalid_token_rejected_when_turnstile_configured(monkeypatch, turnstile_on):
    _fake_siteverify(monkeypatch, json_body={"success": False})
    orders = SimpleNamespace(find_one=AsyncMock())
    monkeypatch.setattr(customer_portal.database, "db", SimpleNamespace(orders=orders))

    with pytest.raises(HTTPException) as excinfo:
        asyncio.run(undecorated(customer_portal.track_order)(
            request=_request(), track_request=_track_body(token="bad-token"),
        ))

    assert excinfo.value.status_code == 403
    orders.find_one.assert_not_awaited()


def test_track_valid_token_proceeds_when_turnstile_configured(monkeypatch, turnstile_on):
    _fake_siteverify(monkeypatch, json_body={"success": True})
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "order_number": "NJ-2026-0001",
        "customer_name": "Test Customer",
        "status": "booked",
        "grand_total": 10000,
    }))
    monkeypatch.setattr(customer_portal.database, "db", SimpleNamespace(orders=orders))

    result = asyncio.run(undecorated(customer_portal.track_order)(
        request=_request(), track_request=_track_body(token="widget-token"),
    ))

    assert result["success"] is True
    assert result["order_summary"]["order_number"] == "NJ-2026-0001"


def test_track_unset_secret_falls_back_without_turnstile(monkeypatch, turnstile_off):
    """No secret configured: no token needed, no siteverify call, lookup runs."""
    client = _fake_siteverify(monkeypatch, json_body={"success": True})
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "order_number": "NJ-2026-0001",
        "customer_name": "Test Customer",
        "status": "booked",
        "grand_total": 10000,
    }))
    monkeypatch.setattr(customer_portal.database, "db", SimpleNamespace(orders=orders))

    result = asyncio.run(undecorated(customer_portal.track_order)(
        request=_request(), track_request=_track_body(token=None),
    ))

    assert result["success"] is True
    client.post.assert_not_awaited()


# ---------- /customer-portal/config ----------

def test_portal_config_exposes_site_key_when_fully_configured(turnstile_on):
    result = asyncio.run(customer_portal.get_portal_config())
    assert result["turnstile_site_key"] == "test-site-key"
    assert result["altcha_enabled"] is False


def test_portal_config_null_when_unset(turnstile_off):
    result = asyncio.run(customer_portal.get_portal_config())
    assert result == {"turnstile_site_key": None, "altcha_enabled": False}


def test_portal_config_null_site_key_when_secret_missing(monkeypatch):
    # Site key alone must not enable the widget: the backend could not verify.
    monkeypatch.setattr(Config, "TURNSTILE_SECRET_KEY", None, raising=False)
    monkeypatch.setattr(Config, "TURNSTILE_SITE_KEY", "orphan-site-key", raising=False)
    result = asyncio.run(customer_portal.get_portal_config())
    assert result["turnstile_site_key"] is None


def test_portal_config_never_leaks_secret(turnstile_on):
    result = asyncio.run(customer_portal.get_portal_config())
    assert "test-secret" not in str(result)
    assert set(result.keys()) == {"turnstile_site_key", "altcha_enabled"}


# ---------- rate-limit decorator presence ----------

def _registered_limit_strings(function):
    key = f"{function.__module__}.{function.__name__}"
    groups = shared_limiter._route_limits.get(key, [])
    return [str(group.limit) for group in groups]


def test_track_endpoint_has_strict_ten_per_minute_limit():
    limits = _registered_limit_strings(undecorated(customer_portal.track_order))
    assert any("10 per 1 minute" in s for s in limits), limits


def test_delivery_confirm_endpoint_has_strict_ten_per_minute_limit():
    from app.routers import delivery

    limits = _registered_limit_strings(undecorated(delivery.confirm_delivery))
    assert any("10 per 1 minute" in s for s in limits), limits


def test_delivery_confirm_has_no_turnstile_gate():
    """Printed QR flows must keep working: confirm stays token-gated only."""
    import inspect
    from app.routers import delivery

    source = inspect.getsource(undecorated(delivery.confirm_delivery))
    assert "turnstile" not in source.lower()