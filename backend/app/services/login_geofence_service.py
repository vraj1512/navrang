"""Login geofence: config storage + the login-time decision.

Kept out of the auth router so the login endpoint stays readable and so the
settings router can reuse the same config reader/writer.

This is a policy control, not a security boundary — the coordinates arrive
from the client and can be spoofed. It is deliberately default-OFF.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional, Tuple

from app import database
from app.utils.audit import create_audit_log
from app.utils.geofence import (
    active_exemption_until,
    evaluate_geofence,
    geofence_is_usable,
    normalize_geofence_config,
)

logger = logging.getLogger(__name__)

GEOFENCE_SETTING_KEY = "login_geofence"

# Fields the settings router is allowed to write.
WRITABLE_FIELDS = (
    "enabled",
    "center_lat",
    "center_lng",
    "radius_m",
    "mode",
    "exempt_roles",
    "max_accuracy_m",
)


async def load_geofence_config() -> Dict[str, Any]:
    """Read the stored geofence config, normalised and safe to use."""
    try:
        doc = await database.db.settings.find_one({"key": GEOFENCE_SETTING_KEY})
    except Exception as exc:  # noqa: BLE001 - a settings read must never break login
        logger.warning("Could not read login geofence settings: %s", exc)
        return normalize_geofence_config(None)
    return normalize_geofence_config(doc)


async def save_geofence_config(payload: dict, current_user: dict) -> Dict[str, Any]:
    """Merge the provided keys over the stored config and persist."""
    existing = await database.db.settings.find_one({"key": GEOFENCE_SETTING_KEY}) or {}
    merged = {k: existing.get(k) for k in WRITABLE_FIELDS}
    for key in WRITABLE_FIELDS:
        if key in payload:
            merged[key] = payload[key]
    config = normalize_geofence_config(merged)

    stored = {k: config.get(k) for k in WRITABLE_FIELDS}
    stored["key"] = GEOFENCE_SETTING_KEY
    stored["updated_at"] = None  # replaced below
    from app.utils.datetime_utils import get_ist_now_isoformat

    now = get_ist_now_isoformat()
    stored["updated_at"] = now
    stored["updated_by"] = current_user.get("username")

    await database.db.settings.update_one(
        {"key": GEOFENCE_SETTING_KEY},
        {"$set": stored},
        upsert=True,
    )
    return config


def _role_exempt(role: str, exempt_roles: list) -> bool:
    wanted = {str(r).strip().lower() for r in (exempt_roles or [])}
    return str(role or "").strip().lower() in wanted


async def check_login_location(
    user: dict,
    latitude: Optional[float],
    longitude: Optional[float],
    accuracy: Optional[float],
    client_ip: str,
) -> Tuple[bool, Dict[str, Any]]:
    """Decide whether this login may proceed from the claimed location.

    Returns (allowed, detail). Never raises — a geofence bug must not take
    login down for everyone.
    """
    try:
        config = await load_geofence_config()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Login geofence skipped (config error): %s", exc)
        return True, {"enforced": False, "reason": "config_error"}

    if not geofence_is_usable(config):
        return True, {"enforced": False}

    detail: Dict[str, Any] = {"enforced": True, "mode": config.get("mode")}

    # 1. Time-boxed pass granted by an admin (customer's house, hallmark centre).
    exempt_until = active_exemption_until(user)
    if exempt_until:
        detail["outcome"] = "temp_pass"
        detail["exempt_until"] = exempt_until
        try:
            await create_audit_log(
                action="login_geofence_temp_pass",
                resource_type="authentication",
                user=user,
                details={
                    "username": user.get("username"),
                    "exempt_until": exempt_until,
                    "granted_by": user.get("login_geofence_exempt_by"),
                    "reason": user.get("login_geofence_exempt_reason"),
                },
                ip_address=client_ip,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("temp-pass audit failed: %s", exc)
        return True, detail

    # 2. Permanently exempt roles (owner/admin by default).
    if _role_exempt(user.get("role"), config.get("exempt_roles")):
        detail["outcome"] = "role_exempt"
        return True, detail

    # 3. Distance check.
    result = evaluate_geofence(config, latitude, longitude, accuracy)
    detail.update({
        "outcome": result.get("status"),
        "distance_m": result.get("distance_m"),
        "accuracy_m": result.get("accuracy_m"),
        "radius_m": result.get("radius_m"),
        "message": result.get("message"),
    })

    if result.get("allowed"):
        return True, detail

    blocked = config.get("mode") == "block"
    detail["blocked"] = blocked

    try:
        await create_audit_log(
            action="login_geofence_blocked" if blocked else "login_geofence_warned",
            resource_type="authentication",
            user=user,
            details={
                "username": user.get("username"),
                "status": result.get("status"),
                "latitude": latitude,
                "longitude": longitude,
                "accuracy_m": result.get("accuracy_m"),
                "distance_m": result.get("distance_m"),
                "radius_m": result.get("radius_m"),
                "mode": config.get("mode"),
                "message": result.get("message"),
            },
            ip_address=client_ip,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("geofence audit failed: %s", exc)

    return (not blocked), detail


async def is_location_required() -> bool:
    """Public, unauthenticated flag telling the login page to ask for GPS."""
    config = await load_geofence_config()
    return geofence_is_usable(config)