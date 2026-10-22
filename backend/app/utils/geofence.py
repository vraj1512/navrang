"""Login geofence maths and config.

Pure helpers only — no database access, so this stays unit-testable.

Honest limitation: browser coordinates are *client-supplied*. They can be
spoofed with devtools, a GPS-spoofing app, or a direct API call. This is a
policy control that stops casual "I'll sign in from home", not a determined
attacker. Pair it with WebAuthn if a real lock is needed.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.utils.datetime_utils import get_ist_now

EARTH_RADIUS_M = 6371008.8
IST = timezone(timedelta(hours=5, minutes=30))

# Default: disabled. Turning this on must be a deliberate admin action.
DEFAULT_GEOFENCE: Dict[str, Any] = {
    "enabled": False,
    "center_lat": None,
    "center_lng": None,
    "radius_m": 250.0,
    "mode": "warn",  # warn = audit only, block = refuse the login
    "exempt_roles": ["admin"],
    "max_accuracy_m": 200.0,
}

MIN_RADIUS_M = 50.0
MAX_RADIUS_M = 5000.0
MIN_ACCURACY_M = 25.0
MAX_ACCURACY_M = 2000.0
VALID_MODES = ("warn", "block")


def _as_float(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or math.isinf(number):
        return None
    return number


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in metres between two WGS84 points."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = phi2 - phi1
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def normalize_geofence_config(raw: Optional[dict]) -> Dict[str, Any]:
    """Coerce a stored settings document into a safe, complete config."""
    config = dict(DEFAULT_GEOFENCE)
    if not isinstance(raw, dict):
        return config

    if "enabled" in raw:
        config["enabled"] = bool(raw.get("enabled"))

    lat = _as_float(raw.get("center_lat"))
    lng = _as_float(raw.get("center_lng"))
    if lat is not None and -90.0 <= lat <= 90.0:
        config["center_lat"] = lat
    if lng is not None and -180.0 <= lng <= 180.0:
        config["center_lng"] = lng

    radius = _as_float(raw.get("radius_m"))
    if radius is not None:
        config["radius_m"] = max(MIN_RADIUS_M, min(MAX_RADIUS_M, radius))

    accuracy = _as_float(raw.get("max_accuracy_m"))
    if accuracy is not None:
        config["max_accuracy_m"] = max(MIN_ACCURACY_M, min(MAX_ACCURACY_M, accuracy))

    mode = raw.get("mode")
    if isinstance(mode, str) and mode.strip().lower() in VALID_MODES:
        config["mode"] = mode.strip().lower()

    roles = raw.get("exempt_roles")
    if isinstance(roles, list):
        config["exempt_roles"] = [str(r).strip() for r in roles if str(r).strip()][:10]

    # An enabled fence with no centre would lock everyone out. Fail closed to
    # "disabled" instead, and let the admin notice the setting is incomplete.
    if config["enabled"] and (config["center_lat"] is None or config["center_lng"] is None):
        config["enabled"] = False
        config["invalid_reason"] = "missing_center"

    return config


def geofence_is_usable(config: dict) -> bool:
    return bool(config.get("enabled")) and config.get("center_lat") is not None and config.get("center_lng") is not None


def parse_ist_timestamp(value: Any) -> Optional[datetime]:
    """Parse a stored IST ISO timestamp (with or without offset)."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip().replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=IST)
    return parsed


def active_exemption_until(user: dict, now: Optional[datetime] = None) -> Optional[str]:
    """Return the exemption expiry string when it is still in the future."""
    until_raw = (user or {}).get("login_geofence_exempt_until")
    until = parse_ist_timestamp(until_raw)
    if until is None:
        return None
    moment = now or get_ist_now()
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=IST)
    if until > moment:
        return until_raw
    return None


def evaluate_geofence(
    config: dict,
    latitude: Any,
    longitude: Any,
    accuracy: Any = None,
) -> Dict[str, Any]:
    """Decide whether a claimed position is inside the fence.

    status: ok | missing | imprecise | outside
    """
    radius = float(config.get("radius_m") or DEFAULT_GEOFENCE["radius_m"])
    max_accuracy = float(config.get("max_accuracy_m") or DEFAULT_GEOFENCE["max_accuracy_m"])

    lat = _as_float(latitude)
    lng = _as_float(longitude)
    result: Dict[str, Any] = {
        "allowed": False,
        "status": "missing",
        "radius_m": radius,
        "distance_m": None,
        "accuracy_m": None,
    }

    if lat is None or lng is None or not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
        result["message"] = "Location was not provided."
        return result

    acc = _as_float(accuracy)
    result["accuracy_m"] = acc
    if acc is not None and acc > max_accuracy:
        result["status"] = "imprecise"
        result["message"] = (
            f"Location is too vague ({acc:.0f}m). Move near a window or step outside and try again."
        )
        return result

    distance = haversine_meters(
        float(config["center_lat"]),
        float(config["center_lng"]),
        lat,
        lng,
    )
    result["distance_m"] = round(distance, 1)

    # Trust the fix by its own claimed accuracy: a phone 180m away reporting
    # +/-150m should not be treated as 180m outside a 250m fence.
    slack = acc if acc is not None else 0.0
    if distance - slack > radius:
        result["status"] = "outside"
        result["message"] = (
            f"You must be at the shop to sign in (you appear {distance:.0f}m away, "
            f"allowed {radius:.0f}m). Ask the owner for a temporary pass."
        )
        return result

    result["allowed"] = True
    result["status"] = "ok"
    result["message"] = "Inside the shop area."
    return result