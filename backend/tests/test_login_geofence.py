"""Unit coverage for login geofence maths, config, and time-boxed passes."""

from datetime import timedelta
from pathlib import Path
import sys


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.utils.datetime_utils import get_ist_now
from app.utils.geofence import (
    DEFAULT_GEOFENCE,
    active_exemption_until,
    evaluate_geofence,
    haversine_meters,
    normalize_geofence_config,
)

SHOP = {"center_lat": 21.5222, "center_lng": 70.4579, "radius_m": 250.0, "enabled": True}


def test_haversine_zero_for_same_point():
    assert haversine_meters(21.5222, 70.4579, 21.5222, 70.4579) < 0.001


def test_haversine_matches_known_short_distance():
    # ~0.001 degrees of latitude is about 111 m.
    distance = haversine_meters(21.5222, 70.4579, 21.5232, 70.4579)
    assert 105 < distance < 118


def test_inside_radius_is_allowed():
    result = evaluate_geofence(SHOP, 21.5223, 70.4580, 15)
    assert result["allowed"] is True
    assert result["status"] == "ok"


def test_outside_radius_is_rejected():
    # ~1.1 km away.
    result = evaluate_geofence(SHOP, 21.5322, 70.4579, 10)
    assert result["allowed"] is False
    assert result["status"] == "outside"
    assert result["distance_m"] > 250


def test_missing_coordinates_are_rejected():
    result = evaluate_geofence(SHOP, None, None, None)
    assert result["allowed"] is False
    assert result["status"] == "missing"


def test_vague_fix_is_rejected_before_distance_check():
    result = evaluate_geofence(SHOP, 21.5223, 70.4580, 900)
    assert result["allowed"] is False
    assert result["status"] == "imprecise"


def test_accuracy_slack_keeps_a_borderline_fix_inside():
    # ~300m away but the fix claims +/-120m, so it is not confidently outside.
    edge = {"center_lat": 21.5222, "center_lng": 70.4579, "radius_m": 250.0}
    result = evaluate_geofence(edge, 21.5249, 70.4579, 120)
    assert result["allowed"] is True


def test_accuracy_slack_does_not_rescue_a_far_fix():
    edge = {"center_lat": 21.5222, "center_lng": 70.4579, "radius_m": 250.0}
    result = evaluate_geofence(edge, 21.5322, 70.4579, 120)
    assert result["allowed"] is False
    assert result["status"] == "outside"


def test_config_defaults_when_nothing_stored():
    config = normalize_geofence_config(None)
    assert config["enabled"] is False
    assert config["mode"] == "warn"
    assert config["exempt_roles"] == ["admin"]


def test_config_clamps_radius_and_rejects_bad_mode():
    config = normalize_geofence_config({
        "enabled": True,
        "center_lat": 21.5,
        "center_lng": 70.4,
        "radius_m": 999999,
        "mode": "explode",
        "max_accuracy_m": 1,
    })
    assert config["radius_m"] == 5000.0
    assert config["max_accuracy_m"] == 25.0
    assert config["mode"] == "warn"


def test_enabled_without_center_falls_back_to_disabled():
    config = normalize_geofence_config({"enabled": True, "radius_m": 300})
    assert config["enabled"] is False
    assert config.get("invalid_reason") == "missing_center"


def test_exemption_is_active_while_in_future():
    future = (get_ist_now() + timedelta(hours=2)).isoformat()
    user = {"login_geofence_exempt_until": future}
    assert active_exemption_until(user) == future


def test_exemption_expires_in_the_past():
    past = (get_ist_now() - timedelta(minutes=1)).isoformat()
    user = {"login_geofence_exempt_until": past}
    assert active_exemption_until(user) is None


def test_exemption_absent_or_garbage_is_ignored():
    assert active_exemption_until({}) is None
    assert active_exemption_until({"login_geofence_exempt_until": "not-a-date"}) is None


def test_default_config_is_off_so_existing_logins_are_unchanged():
    assert DEFAULT_GEOFENCE["enabled"] is False