"""
Label / tag print profiles.

A profile is the complete description of how one physical tag type is printed:
TSPL header (size / gap / direction / density / speed), EPC encoding, on-label
geometry and logo placement.

Source of truth = JSON files in ``app/label_profiles/*.json`` (seeded, reviewed,
shipped with the code). Runtime edits made from the UI are stored as *overrides*
in the ``settings`` collection so the shipped defaults stay intact and a bad
edit can always be reverted by clearing the override.

Settings keys in the ``settings`` collection:
  * ``active_label_profile``    -> name of the profile new print jobs use
  * ``label_profile_overrides`` -> {profile_name: {partial profile}}  (edits to
                                   any profile, shipped or app-created)
  * ``label_profile_custom``    -> {profile_name: {full profile}}     (tags
                                   created from the UI, so a new tag can be
                                   added without a code change or redeploy)
"""
from __future__ import annotations

import copy
import json
import os
import re
from typing import Any, Dict, List, Optional

PROFILES_DIR = os.path.join(os.path.dirname(__file__), "label_profiles")
SETTING_KEY_ACTIVE = "active_label_profile"
SETTING_KEY_OVERRIDES = "label_profile_overrides"
SETTING_KEY_CUSTOM = "label_profile_custom"
DEFAULT_PROFILE = "srk_tags"

_file_cache: Optional[Dict[str, dict]] = None


# --------------------------------------------------------------------------- #
# File-backed profiles
# --------------------------------------------------------------------------- #
def _load_file_profiles() -> Dict[str, dict]:
    global _file_cache
    if _file_cache is not None:
        return _file_cache

    profiles: Dict[str, dict] = {}
    if os.path.isdir(PROFILES_DIR):
        for entry in sorted(os.listdir(PROFILES_DIR)):
            if not entry.endswith(".json"):
                continue
            path = os.path.join(PROFILES_DIR, entry)
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    data = json.load(handle)
            except (OSError, ValueError):
                continue
            name = data.get("profile") or os.path.splitext(entry)[0]
            profiles[name] = data
    _file_cache = profiles
    return profiles


def reload_file_profiles() -> Dict[str, dict]:
    """Drop the cache (used by tests / after editing files on disk)."""
    global _file_cache
    _file_cache = None
    return _load_file_profiles()


# Last-resort geometry if no profile files are present. Mirrors the values that
# were confirmed on the shop TH340 so printing never silently changes.
FALLBACK_PROFILE: dict = {
    "profile": DEFAULT_PROFILE,
    "display_name": "Fallback (built-in defaults)",
    "verified": True,
    "printer": {"name": "TSC_TH340R", "queue": "TSC_TH340_Series", "dpi": 300},
    "tspl": {
        "size_mm": [103.0, 36.0],
        "gap_inch": [0.18, 0.0],
        "gap_mm_paper_mode": [0.0, 0.0],
        "direction": 1,
        "reference_mm": [0.0, 0.0],
        "density": 12,
        "speed": 3,
        "clear_buffer": True,
        "print_sets": [1, 1],
    },
    "epc_encoding": {
        "prefix_hex": "4E4A",
        "new_stock_tag_number_start": 14000,
        "max_tag_number": 99_999_999,
        "length_hex_chars": 12,
    },
    "layout": {
        "text_x_mm": 3.9,
        "front": {"start_y_mm": 3.0, "line_step_mm": 3.1, "font": "3"},
        "back": {
            "huid": {"x_mm": 3.9, "y_mm": 17.0, "font": "3"},
            "barcode": {"x_mm": 3.9, "y_mm": 20.0, "type": "128", "height": 34, "narrow": 2, "wide": 2},
            "size_text": {"x_mm": 20.0, "y_mm": 20.0, "font": "3"},
            "charges": {"col1_x_mm": 3.9, "col2_x_mm": 18.0, "row1_y_mm": 24.0, "row2_y_mm": 27.0, "font": "2", "max_items": 4},
        },
    },
    "logo": {"width_mm": 7.0, "x_mm": 19.5, "y_mm": 5.0, "max_height_mm": 14.0, "threshold": 180, "crop_px": 2},
}


def get_file_profile_sync(name: str = DEFAULT_PROFILE) -> dict:
    """Synchronous profile lookup (file defaults only, no DB override).

    Used by the TSPL builder as a safe default so the pure-function path still
    works in tests and background code without a database round-trip.
    """
    files = _load_file_profiles()
    if name in files:
        return copy.deepcopy(files[name])
    if files:
        return copy.deepcopy(next(iter(files.values())))
    return copy.deepcopy(FALLBACK_PROFILE)


def _deep_merge(base: dict, override: dict) -> dict:
    result = copy.deepcopy(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _deep_merge(result[key], value)
        else:
            result[key] = copy.deepcopy(value)
    return result


def normalise_profile_name(name: object) -> str:
    """Turn user text into a safe profile id: lowercase a-z0-9 underscore dash."""
    value = re.sub(r"\s+", "_", str(name or "").strip().lower())
    value = re.sub(r"[^a-z0-9_-]", "", value)
    if not value:
        raise ValueError("Tag name is required")
    if len(value) > 40:
        raise ValueError("Tag name is too long (max 40 characters)")
    return value


# --------------------------------------------------------------------------- #
# DB-backed state
# --------------------------------------------------------------------------- #
async def _settings_db():
    from app import database

    return database.db


async def _get_setting_value(key: str, default: Any = None) -> Any:
    db = await _settings_db()
    if db is None:
        return default
    doc = await db.settings.find_one({"key": key})
    if not doc:
        return default
    return doc.get("value", default)


async def _get_custom_profiles() -> Dict[str, dict]:
    value = await _get_setting_value(SETTING_KEY_CUSTOM, {})
    return value if isinstance(value, dict) else {}


async def _save_custom_profiles(mapping: Dict[str, dict]) -> None:
    db = await _settings_db()
    if db is None:
        raise RuntimeError("Database not available")
    await db.settings.update_one(
        {"key": SETTING_KEY_CUSTOM},
        {"$set": {"key": SETTING_KEY_CUSTOM, "value": mapping}},
        upsert=True,
    )


async def _profile_exists(name: str) -> bool:
    if name in _load_file_profiles():
        return True
    return name in await _get_custom_profiles()


async def _profile_base(name: str) -> dict:
    """Unmerged profile source: app-created first, then shipped file, then fallback."""
    custom = await _get_custom_profiles()
    if name in custom:
        return copy.deepcopy(custom[name])
    files = _load_file_profiles()
    if name in files:
        return copy.deepcopy(files[name])
    if files:
        return copy.deepcopy(next(iter(files.values())))
    return copy.deepcopy(FALLBACK_PROFILE)


async def get_active_profile_name() -> str:
    name = await _get_setting_value(SETTING_KEY_ACTIVE)
    if name and await _profile_exists(name):
        return name
    return DEFAULT_PROFILE


async def set_active_profile_name(name: str) -> str:
    db = await _settings_db()
    if db is None:
        raise RuntimeError("Database not available")
    await db.settings.update_one(
        {"key": SETTING_KEY_ACTIVE},
        {"$set": {"key": SETTING_KEY_ACTIVE, "value": name}},
        upsert=True,
    )
    return name


async def _get_overrides() -> Dict[str, dict]:
    value = await _get_setting_value(SETTING_KEY_OVERRIDES, {})
    return value if isinstance(value, dict) else {}


async def get_profile(name: Optional[str] = None) -> dict:
    """Full profile (defaults + DB override). ``name`` -> active if None."""
    resolved = name or await get_active_profile_name()
    if not await _profile_exists(resolved):
        if name is not None:
            raise KeyError(f"Unknown label profile: {resolved}")
        resolved = DEFAULT_PROFILE
        if not await _profile_exists(resolved):
            resolved = next(iter(_load_file_profiles()), DEFAULT_PROFILE)
    base = await _profile_base(resolved)
    overrides = (await _get_overrides()).get(resolved) or {}
    merged = _deep_merge(base, overrides)
    merged["profile"] = resolved
    merged["is_active"] = resolved == await get_active_profile_name()
    return merged


async def list_profiles() -> List[dict]:
    """Lightweight summaries for the settings UI (shipped + app-created)."""
    files = _load_file_profiles()
    custom = await _get_custom_profiles()
    overrides = await _get_overrides()
    active = await get_active_profile_name()
    names = list(files.keys()) + [n for n in custom.keys() if n not in files]
    out = []
    for name in names:
        base = custom[name] if name in custom else files[name]
        merged = _deep_merge(base, overrides.get(name) or {})
        out.append(
            {
                "profile": name,
                "display_name": merged.get("display_name", name),
                "verified": bool(merged.get("verified", False)),
                "is_active": name == active,
                "custom": name in custom,
                "vendor": (merged.get("vendor") or {}).get("name"),
                "chip": (merged.get("tag") or {}).get("chip"),
                "protocol": (merged.get("tag") or {}).get("protocol"),
                "epc_memory_bits": (merged.get("tag") or {}).get("epc_memory_bits"),
                "size_mm": (merged.get("tspl") or {}).get("size_mm"),
                "direction": (merged.get("tspl") or {}).get("direction"),
                "density": (merged.get("tspl") or {}).get("density"),
                "speed": (merged.get("tspl") or {}).get("speed"),
                "epc_prefix_hex": (merged.get("epc_encoding") or {}).get("prefix_hex"),
                "has_override": name in overrides,
                "todo_tune": merged.get("TODO_TUNE") or [],
            }
        )
    return out


async def create_profile(
    name: str,
    *,
    copy_from: Optional[str] = None,
    display_name: Optional[str] = None,
) -> dict:
    """Create a new tag by copying an existing profile. Stored in the DB."""
    clean_name = normalise_profile_name(name)
    if await _profile_exists(clean_name):
        raise ValueError(f"A tag called '{clean_name}' already exists")

    source = copy_from or await get_active_profile_name()
    if not await _profile_exists(source):
        raise KeyError(f"Unknown label profile to copy: {source}")

    profile = await _profile_base(source)
    profile["profile"] = clean_name
    profile["display_name"] = (str(display_name or name).strip() or clean_name)[:120]
    profile["verified"] = False
    profile["notes"] = f"Created in the app from '{source}'. Test on the printer before real use."
    profile["TODO_TUNE"] = [
        "Confirm the tag size (width and height).",
        "Confirm the gap between stickers on the roll.",
        "Confirm the feed direction (0 or 1).",
        "Move the X/Y positions until it lines up.",
        "Print 5 tags, scan each one back, then tick 'tested'.",
    ]
    # A copied tag is a different physical product, so drop the source's vendor.
    profile.pop("vendor", None)
    profile["tag"] = {**(profile.get("tag") or {}), "chip": (profile.get("tag") or {}).get("chip", "UNCONFIRMED")}

    custom = await _get_custom_profiles()
    custom[clean_name] = profile
    await _save_custom_profiles(custom)
    return await get_profile(clean_name)


async def delete_profile(name: str) -> None:
    """Delete an app-created tag. Shipped tags cannot be deleted."""
    custom = await _get_custom_profiles()
    if name not in custom:
        raise ValueError("Only tags created in the app can be deleted")
    if await get_active_profile_name() == name:
        raise ValueError("This tag is printing now. Switch to another tag before deleting it.")
    custom.pop(name, None)
    await _save_custom_profiles(custom)

    overrides = await _get_overrides()
    if name in overrides:
        overrides.pop(name, None)
        db = await _settings_db()
        if db is not None:
            await db.settings.update_one(
                {"key": SETTING_KEY_OVERRIDES},
                {"$set": {"key": SETTING_KEY_OVERRIDES, "value": overrides}},
                upsert=True,
            )


def _coerce_mm(value: Any, field: str, *, minimum: float = 0.0) -> float:
    """Millimetre value on the label. Rejects non-numbers and absurd values."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{field} must be a number")
    if not (minimum <= number <= 300):
        raise ValueError(f"{field} must be between {minimum} and 300 mm")
    return round(number, 3)


_TSPL_FONTS = {"1", "2", "3", "4", "5"}


def _clean_font(value: Any, field: str) -> str:
    font = str(value).strip()
    if font not in _TSPL_FONTS:
        raise ValueError(f"{field} must be a TSPL font 1-5")
    return font


def validate_profile_update(partial: dict) -> dict:
    """Validate + normalise a partial profile update coming from the UI.

    Only the print-affecting keys are accepted. Anything else is ignored so a
    malformed payload can never corrupt a profile. Raises ValueError on a bad
    numeric/etype.
    """
    if not isinstance(partial, dict):
        raise ValueError("Profile update must be a JSON object")

    clean: Dict[str, Any] = {}

    tspl_in = partial.get("tspl")
    if isinstance(tspl_in, dict):
        tspl: Dict[str, Any] = {}
        size = tspl_in.get("size_mm")
        if size is not None:
            if not isinstance(size, (list, tuple)) or len(size) != 2:
                raise ValueError("tspl.size_mm must be [width_mm, height_mm]")
            w, h = float(size[0]), float(size[1])
            if not (5 <= w <= 300 and 5 <= h <= 300):
                raise ValueError("tspl.size_mm out of range (5-300 mm)")
            tspl["size_mm"] = [w, h]

        gap = tspl_in.get("gap_inch")
        if gap is not None:
            if not isinstance(gap, (list, tuple)) or len(gap) != 2:
                raise ValueError("tspl.gap_inch must be [gap_inch, offset_inch]")
            gw, go = float(gap[0]), float(gap[1])
            if not (0 <= gw <= 1 and 0 <= go <= 1):
                raise ValueError("tspl.gap_inch out of range (0-1 inch)")
            tspl["gap_inch"] = [gw, go]

        if tspl_in.get("direction") is not None:
            direction = int(tspl_in["direction"])
            if direction not in (0, 1):
                raise ValueError("tspl.direction must be 0 or 1")
            tspl["direction"] = direction

        if tspl_in.get("density") is not None:
            density = int(tspl_in["density"])
            if not (1 <= density <= 15):
                raise ValueError("tspl.density must be between 1 and 15")
            tspl["density"] = density

        if tspl_in.get("speed") is not None:
            speed = int(tspl_in["speed"])
            if not (1 <= speed <= 12):
                raise ValueError("tspl.speed must be between 1 and 12")
            tspl["speed"] = speed

        ref = tspl_in.get("reference_mm")
        if ref is not None:
            if not isinstance(ref, (list, tuple)) or len(ref) != 2:
                raise ValueError("tspl.reference_mm must be [x_mm, y_mm]")
            tspl["reference_mm"] = [
                _coerce_mm(ref[0], "tspl.reference_mm.x"),
                _coerce_mm(ref[1], "tspl.reference_mm.y"),
            ]

        if tspl_in.get("clear_buffer") is not None:
            tspl["clear_buffer"] = bool(tspl_in["clear_buffer"])

        sets = tspl_in.get("print_sets")
        if sets is not None:
            if not isinstance(sets, (list, tuple)) or len(sets) != 2:
                raise ValueError("tspl.print_sets must be [copies, sets]")
            a, b = int(sets[0]), int(sets[1])
            if not (1 <= a <= 99 and 1 <= b <= 99):
                raise ValueError("tspl.print_sets values must be 1-99")
            tspl["print_sets"] = [a, b]

        if tspl:
            clean["tspl"] = tspl

    epc_in = partial.get("epc_encoding")
    if isinstance(epc_in, dict):
        epc: Dict[str, Any] = {}
        prefix = epc_in.get("prefix_hex")
        if prefix is not None:
            value = str(prefix).strip().upper()
            if not value or any(c not in "0123456789ABCDEF" for c in value):
                raise ValueError("epc_encoding.prefix_hex must be hexadecimal")
            if len(value) % 2 != 0:
                raise ValueError("epc_encoding.prefix_hex must have an even number of hex chars")
            epc["prefix_hex"] = value
        if epc_in.get("length_hex_chars") is not None:
            length = int(epc_in["length_hex_chars"])
            if not (2 <= length <= 62) or length % 2 != 0:
                raise ValueError("epc_encoding.length_hex_chars must be an even number (2-62)")
            epc["length_hex_chars"] = length
        if epc_in.get("new_stock_tag_number_start") is not None:
            start = int(epc_in["new_stock_tag_number_start"])
            if not (0 <= start <= 99_999_999):
                raise ValueError("epc_encoding.new_stock_tag_number_start out of range")
            epc["new_stock_tag_number_start"] = start
        if epc:
            clean["epc_encoding"] = epc

    layout_in = partial.get("layout")
    if isinstance(layout_in, dict):
        layout: Dict[str, Any] = {}
        if layout_in.get("text_x_mm") is not None:
            layout["text_x_mm"] = _coerce_mm(layout_in["text_x_mm"], "layout.text_x_mm")

        front_in = layout_in.get("front")
        if isinstance(front_in, dict):
            front: Dict[str, Any] = {}
            if front_in.get("start_y_mm") is not None:
                front["start_y_mm"] = _coerce_mm(front_in["start_y_mm"], "layout.front.start_y_mm")
            if front_in.get("line_step_mm") is not None:
                front["line_step_mm"] = _coerce_mm(front_in["line_step_mm"], "layout.front.line_step_mm", minimum=0.1)
            if front_in.get("font") is not None:
                front["font"] = _clean_font(front_in["font"], "layout.front.font")
            if front:
                layout["front"] = front

        back_in = layout_in.get("back")
        if isinstance(back_in, dict):
            back: Dict[str, Any] = {}
            for element in ("huid", "barcode", "size_text"):
                sub = back_in.get(element)
                if not isinstance(sub, dict):
                    continue
                clean_sub: Dict[str, Any] = {}
                for axis in ("x_mm", "y_mm"):
                    if sub.get(axis) is not None:
                        clean_sub[axis] = _coerce_mm(sub[axis], f"layout.back.{element}.{axis}")
                if sub.get("font") is not None:
                    clean_sub["font"] = _clean_font(sub["font"], f"layout.back.{element}.font")
                if element == "barcode":
                    for key, low, high in (("height", 10, 200), ("narrow", 1, 4), ("wide", 1, 4)):
                        if sub.get(key) is not None:
                            value = int(sub[key])
                            if not (low <= value <= high):
                                raise ValueError(f"layout.back.barcode.{key} must be {low}-{high}")
                            clean_sub[key] = value
                if clean_sub:
                    back[element] = clean_sub
            charges_in = back_in.get("charges")
            if isinstance(charges_in, dict):
                charges: Dict[str, Any] = {}
                for key in ("col1_x_mm", "col2_x_mm", "row1_y_mm", "row2_y_mm"):
                    if charges_in.get(key) is not None:
                        charges[key] = _coerce_mm(charges_in[key], f"layout.back.charges.{key}")
                if charges_in.get("font") is not None:
                    charges["font"] = _clean_font(charges_in["font"], "layout.back.charges.font")
                if charges_in.get("max_items") is not None:
                    max_items = int(charges_in["max_items"])
                    if not (0 <= max_items <= 8):
                        raise ValueError("layout.back.charges.max_items must be 0-8")
                    charges["max_items"] = max_items
                if charges:
                    back["charges"] = charges
            if back:
                layout["back"] = back

        logo_in = layout_in.get("logo")
        if isinstance(logo_in, dict):
            logo: Dict[str, Any] = {}
            for key in ("x_mm", "y_mm", "width_mm"):
                if logo_in.get(key) is not None:
                    logo[key] = _coerce_mm(logo_in[key], f"layout.logo.{key}", minimum=0.1)
            if logo_in.get("max_height_mm") is not None:
                logo["max_height_mm"] = _coerce_mm(logo_in["max_height_mm"], "layout.logo.max_height_mm", minimum=0.5)
            if logo_in.get("threshold") is not None:
                threshold = int(logo_in["threshold"])
                if not (0 <= threshold <= 255):
                    raise ValueError("layout.logo.threshold must be 0-255")
                logo["threshold"] = threshold
            if logo:
                layout["logo"] = logo

        if layout:
            clean["layout"] = layout

    tag_in = partial.get("tag")
    if isinstance(tag_in, dict):
        tag: Dict[str, Any] = {}
        if tag_in.get("chip") is not None:
            tag["chip"] = str(tag_in["chip"]).strip()[:80] or "UNCONFIRMED"
        if tag_in.get("protocol") is not None:
            tag["protocol"] = str(tag_in["protocol"]).strip()[:120]
        if tag_in.get("frequency_mhz") is not None:
            tag["frequency_mhz"] = str(tag_in["frequency_mhz"]).strip()[:40]
        for key in ("epc_memory_bits", "tid_bits", "user_bits"):
            if tag_in.get(key) is not None:
                bits = int(tag_in[key])
                if not (0 <= bits <= 4096):
                    raise ValueError(f"tag.{key} must be between 0 and 4096")
                tag[key] = bits
        if tag:
            clean["tag"] = tag

    if partial.get("notes") is not None:
        clean["notes"] = str(partial["notes"])[:500]

    if partial.get("verified") is not None:
        clean["verified"] = bool(partial["verified"])
    if partial.get("display_name") is not None:
        clean["display_name"] = str(partial["display_name"])[:120]

    if not clean:
        raise ValueError("No editable fields were provided")
    return clean


async def save_profile_override(name: str, partial: dict) -> dict:
    if not await _profile_exists(name):
        raise KeyError(f"Unknown label profile: {name}")

    clean = validate_profile_update(partial)
    db = await _settings_db()
    if db is None:
        raise RuntimeError("Database not available")

    overrides = await _get_overrides()
    current = overrides.get(name) or {}
    overrides[name] = _deep_merge(current, clean)
    await db.settings.update_one(
        {"key": SETTING_KEY_OVERRIDES},
        {"$set": {"key": SETTING_KEY_OVERRIDES, "value": overrides}},
        upsert=True,
    )
    return await get_profile(name)


async def clear_profile_override(name: str) -> dict:
    db = await _settings_db()
    if db is None:
        raise RuntimeError("Database not available")
    overrides = await _get_overrides()
    overrides.pop(name, None)
    await db.settings.update_one(
        {"key": SETTING_KEY_OVERRIDES},
        {"$set": {"key": SETTING_KEY_OVERRIDES, "value": overrides}},
        upsert=True,
    )
    return await get_profile(name)


# --------------------------------------------------------------------------- #
# EPC encoding (profile-driven)
# --------------------------------------------------------------------------- #
def tag_number_to_epc(tag_number: int, profile: dict) -> str:
    """Deterministic EPC for a tag number, using the profile's scheme."""
    epc_cfg = profile.get("epc_encoding") or {}
    prefix = str(epc_cfg.get("prefix_hex", "4E4A")).upper()
    start = int(epc_cfg.get("new_stock_tag_number_start", 14000))
    max_tag = int(epc_cfg.get("max_tag_number", 99_999_999))
    tag_number = int(tag_number)
    if tag_number < 0 or tag_number > max_tag:
        raise ValueError(f"Tag number must be between 0 and {max_tag:,} for RFID")
    if tag_number >= start:
        return f"{prefix}{tag_number:08d}"
    return format(tag_number, "012X")
