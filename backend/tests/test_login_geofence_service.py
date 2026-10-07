"""Behaviour of the login-location gate: pass, exemption, warn, block.

The DB is replaced with tiny stubs so these stay fast and deterministic.
"""

from datetime import timedelta
from pathlib import Path
import sys

import pytest


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services import login_geofence_service as svc
from app.utils.datetime_utils import get_ist_now

SHOP = {
    "enabled": True,
    "center_lat": 21.5222,
    "center_lng": 70.4579,
    "radius_m": 250.0,
    "mode": "block",
    "exempt_roles": ["admin"],
    "max_accuracy_m": 200.0,
}
NEAR = (21.5223, 70.4580, 10.0)   # inside the fence
FAR = (21.5322, 70.4579, 10.0)    # ~1.1 km away


@pytest.fixture
def audit_events(monkeypatch):
    events = []

    async def fake_audit(**kwargs):
        events.append(kwargs)

    monkeypatch.setattr(svc, "create_audit_log", fake_audit)
    return events


def use_config(monkeypatch, config):
    async def fake_load():
        return config

    monkeypatch.setattr(svc, "load_geofence_config", fake_load)


@pytest.mark.asyncio
async def test_disabled_fence_never_blocks(monkeypatch, audit_events):
    use_config(monkeypatch, {**SHOP, "enabled": False})
    allowed, detail = await svc.check_login_location({"role": "staff"}, *FAR, "1.2.3.4")
    assert allowed is True
    assert detail["enforced"] is False
    assert audit_events == []


@pytest.mark.asyncio
async def test_staff_inside_the_fence_is_allowed(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    allowed, detail = await svc.check_login_location({"role": "staff"}, *NEAR, "1.2.3.4")
    assert allowed is True
    assert detail["outcome"] == "ok"
    assert audit_events == []


@pytest.mark.asyncio
async def test_staff_outside_is_blocked_in_block_mode(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    allowed, detail = await svc.check_login_location({"role": "staff"}, *FAR, "1.2.3.4")
    assert allowed is False
    assert detail["outcome"] == "outside"
    assert [e["action"] for e in audit_events] == ["login_geofence_blocked"]


@pytest.mark.asyncio
async def test_warn_mode_records_but_lets_them_in(monkeypatch, audit_events):
    use_config(monkeypatch, {**SHOP, "mode": "warn"})
    allowed, detail = await svc.check_login_location({"role": "staff"}, *FAR, "1.2.3.4")
    assert allowed is True
    assert detail["outcome"] == "outside"
    assert [e["action"] for e in audit_events] == ["login_geofence_warned"]


@pytest.mark.asyncio
async def test_admin_is_exempt_by_role(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    allowed, detail = await svc.check_login_location({"role": "admin"}, *FAR, "1.2.3.4")
    assert allowed is True
    assert detail["outcome"] == "role_exempt"
    assert audit_events == []


@pytest.mark.asyncio
async def test_active_temp_pass_allows_working_away_from_shop(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    user = {
        "role": "staff",
        "username": "ramesh",
        "login_geofence_exempt_until": (get_ist_now() + timedelta(hours=3)).isoformat(),
        "login_geofence_exempt_by": "vrajanandpara",
        "login_geofence_exempt_reason": "hallmark centre",
    }
    allowed, detail = await svc.check_login_location(user, *FAR, "1.2.3.4")
    assert allowed is True
    assert detail["outcome"] == "temp_pass"
    assert [e["action"] for e in audit_events] == ["login_geofence_temp_pass"]


@pytest.mark.asyncio
async def test_expired_temp_pass_no_longer_helps(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    user = {
        "role": "staff",
        "username": "ramesh",
        "login_geofence_exempt_until": (get_ist_now() - timedelta(minutes=5)).isoformat(),
    }
    allowed, detail = await svc.check_login_location(user, *FAR, "1.2.3.4")
    assert allowed is False
    assert detail["outcome"] == "outside"


@pytest.mark.asyncio
async def test_missing_coordinates_are_blocked_when_enforced(monkeypatch, audit_events):
    use_config(monkeypatch, SHOP)
    allowed, detail = await svc.check_login_location({"role": "staff"}, None, None, None, "1.2.3.4")
    assert allowed is False
    assert detail["outcome"] == "missing"


@pytest.mark.asyncio
async def test_config_read_failure_does_not_take_login_down(monkeypatch):
    async def boom(*_a, **_k):
        raise RuntimeError("mongo down")

    monkeypatch.setattr(svc, "load_geofence_config", boom)
    allowed, detail = await svc.check_login_location({"role": "staff"}, *FAR, "1.2.3.4")
    assert allowed is True
    assert detail["reason"] == "config_error"

def test_login_policy_route_is_public():
    """The login page must be able to read the policy before signing in."""
    from app.middleware.auth_middleware import _is_public_path

    assert _is_public_path("/api/auth/login-policy") is True


def test_geofence_settings_route_stays_private():
    """The shop centre must never be readable without auth."""
    from app.middleware.auth_middleware import _is_public_path

    assert _is_public_path("/api/settings/login-geofence") is False
