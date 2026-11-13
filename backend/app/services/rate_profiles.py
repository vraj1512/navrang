"""Mongo-backed rate profiles used by WACRM, the public website, and billing.

One document in the existing `settings` collection stores all three profiles.
Values are percentages of the 24K base rate, plus fixed rupee markups for the
Radhika 1k-98.2 and 1k999 silver rates. The profiles deliberately live in the
ERP so the owner has one source of truth.
"""

from copy import deepcopy
from datetime import datetime, timezone
import math
from typing import Any

from app import database

SETTINGS_KEY = "rate_profiles"
PROFILE_IDS = ("wacrm", "website", "billing")

DEFAULT_PROFILES: dict[str, dict[str, Any]] = {
    "wacrm": {
        "plan": "cash",
        "pct_22k": 90.6,
        "pct_20k": 84.6,
        "pct_18k": 78.6,
        "silver_chorsa_markup": 2000,
        "silver_999_markup": 2000,
    },
    "website": {
        "plan": "cash",
        "pct_22k": 92,
        "pct_20k": 88.5,
        "pct_18k": 75,
        "silver_chorsa_markup": 2000,
        "silver_999_markup": 2000,
    },
    "billing": {
        "plan": "cash",
        "pct_22k": 92,
        "pct_20k": 88.5,
        "pct_18k": 75,
        "silver_chorsa_markup": 2000,
        "silver_999_markup": 2000,
    },
}


def _clamp(value: Any, low: float, high: float, fallback: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return fallback
    # Audit F7: min/max with NaN returns the low bound (pct → 0 → ₹0/g gold
    # quote) and +inf clamps to the high bound (18K at full 24K price).
    # Non-finite input is invalid: fall back to the profile default.
    if not math.isfinite(number):
        return fallback
    return min(high, max(low, number))


def normalize_profile(profile_id: str, raw: Any) -> dict[str, Any]:
    """Return a complete, safe profile, preserving defaults for missing fields."""
    defaults = DEFAULT_PROFILES[profile_id]
    source = raw if isinstance(raw, dict) else {}
    plan = source.get("plan")
    if plan not in ("cash", "gst", "both"):
        plan = defaults["plan"]
    return {
        "plan": plan,
        "pct_22k": _clamp(source.get("pct_22k"), 0, 100, defaults["pct_22k"]),
        "pct_20k": _clamp(source.get("pct_20k"), 0, 100, defaults["pct_20k"]),
        "pct_18k": _clamp(source.get("pct_18k"), 0, 100, defaults["pct_18k"]),
        "silver_chorsa_markup": _clamp(
            source.get("silver_chorsa_markup"),
            0,
            100000,
            defaults["silver_chorsa_markup"],
        ),
        "silver_999_markup": _clamp(
            source.get("silver_999_markup"),
            0,
            100000,
            defaults["silver_999_markup"],
        ),
    }


def normalize_profiles(raw: Any) -> dict[str, dict[str, Any]]:
    source = raw if isinstance(raw, dict) else {}
    return {
        profile_id: normalize_profile(profile_id, source.get(profile_id))
        for profile_id in PROFILE_IDS
    }


async def get_rate_profiles() -> dict[str, Any]:
    doc = await database.db.settings.find_one({"key": SETTINGS_KEY})
    value = (doc or {}).get("value") or {}
    return {
        "profiles": normalize_profiles(value),
        "updated_at": (doc or {}).get("updated_at"),
        "updated_by": (doc or {}).get("updated_by"),
    }


async def get_rate_profile(profile_id: str) -> dict[str, Any]:
    if profile_id not in PROFILE_IDS:
        raise KeyError(profile_id)
    data = await get_rate_profiles()
    profile = deepcopy(data["profiles"][profile_id])
    profile["profile"] = profile_id
    profile["updated_at"] = data["updated_at"]
    return profile


async def save_rate_profiles(raw: Any, user: dict[str, Any]) -> dict[str, Any]:
    profiles = normalize_profiles(raw)
    now = datetime.now(timezone.utc).isoformat()
    await database.db.settings.update_one(
        {"key": SETTINGS_KEY},
        {
            "$set": {
                "key": SETTINGS_KEY,
                "value": profiles,
                "updated_at": now,
                "updated_by": user.get("username") or user.get("email") or "unknown",
            }
        },
        upsert=True,
    )
    return {"profiles": profiles, "updated_at": now, "updated_by": user.get("username") or user.get("email") or "unknown"}
