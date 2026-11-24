"""
Stock Router - KARAT ERP
Stock management API with barcode generation and label printing.
Routes under /api/stock/ prefix.
"""

from fastapi import APIRouter, HTTPException, Query, Depends, Request
from typing import Dict, Literal, Optional, List
import logging
import os
import re
import secrets
import uuid
import hashlib
import json
import math
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, Field

from app import database
from app import label_profiles
from app.utils.security import sanitize_mongodb_input
# Re-exported for stock_import.py and scripts/reprice_hallmark_75.py, which
# import HALLMARK_RATE_PER_PIECE from this module. The value itself lives in
# exactly one place: app/utils/gold_rates.py.
from app.utils.gold_rates import HALLMARK_RATE_PER_PIECE  # noqa: F401
from app.models.stock import (
    StockItem,
    StockItemCreate,
    StockItemUpdate,
    normalize_stock_image_rotations,
    StockItemSummary,
    StockListResponse,
    StockBatchUpdate,
    TagNumberGenerateResponse,
    StockStatus,
    StockLocation,
    RfidScanRequest,
    RfidScanResponse,
    RfidVerifyRequest,
    PrintQueueRequest,
    BulkPrintQueueRequest,
    BulkRfidVerifyRequest,
    BulkLocationAssignRequest,
    PrintJobStatusUpdate,
    normalize_stock_huids,
    derive_huid_string,
)
from app.dependencies import (
    require_admin,
    require_stock_create,
    require_stock_delete,
    require_stock_edit,
    require_stock_print,
    require_stock_rfid,
    require_stock_status,
    require_stock_view,
    verify_firm_access,
    firm_scope_filter,
    session_firm,
    request_firm,
)
from app.permissions import user_has_permission
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.huid_categories import register_huid_categories, stock_huid_categories
from app.utils.stock_purity import canonical_pos_stock_purity, huid_touch_for_stock, pos_stock_purity_values_agree
# Melting reuses the IE1 sale's HUID pull-back so a HUID never sits in two places.
from app.routers.billing import _pull_released_huids_back



try:
    from PIL import Image
except ImportError:
    Image = None

router = APIRouter(prefix="/stock", tags=["Stock"])
MAX_MONGO_TAG_NUMBER = 2**63 - 1
NEW_STOCK_TAG_NUMBER_START = 14000
MAX_RFID_TAG_NUMBER = 99_999_999
RFID_EPC_PREFIX = "4E4A"  # ASCII hex for "NJ"
RFID_EPC_LENGTH = 12
LEGACY_EPC_LENGTHS = (12, 24)

# Tag number ranges (fixed — see CONTEXT.md):
#   1001–13999 : Online Munim import stock (preserved from physical tags) AND silver stock (11001+)
#   14000+     : all new gold stock going forward
# Counter key is global (not year-scoped) since tag numbers are globally unique.
TAG_NUMBER_COUNTER_KEY = "tag_number_seq"
SILVER_TAG_NUMBER_START = 11001
SILVER_TAG_NUMBER_END = 13999
SILVER_TAG_NUMBER_COUNTER_KEY = "silver_tag_number_seq"
_PRINT_QUEUE_META: ContextVar[Optional[dict]] = ContextVar("stock_print_queue_meta", default=None)

STAFF_SUPPLIER_PURITY_RULES = {
    92.0: ("22K", "916"),
    87.5: ("21K", "875"),
    84.0: ("20K", "833"),
    75.0: ("18K", "750"),
    58.5: ("14K", "585"),
}
TAG_PRINT_RULE_VERSION = "gross-under-2-or-huid-v1"
DEFAULT_TAG_PRINT_THRESHOLD_GRAMS = 2.0

# Silver tag encoding system
SILVER_MELTING_TO_LETTER = {
    60: "A", 65: "B", 70: "C", 75: "D", 80: "E",
    85: "F", 90: "G", 95: "H", 100: "I"
}
SILVER_LETTER_TO_MELTING = {v: k for k, v in SILVER_MELTING_TO_LETTER.items()}


def encode_silver_code(melting: float, touch: float) -> str:
    """Encode melting and touch into alpha-numeric code for silver tags.
    
    Examples:
        melting=60, touch=70 → "A70"
        melting=65, touch=71 → "B71"
        melting=80, touch=82 → "E82"
    """
    melting_int = int(melting)
    touch_int = int(touch)
    
    letter = SILVER_MELTING_TO_LETTER.get(melting_int)
    if not letter:
        # Fallback for unmapped values
        letter = f"X{melting_int}"
    
    return f"{letter}{touch_int}"


def decode_silver_code(code: str) -> tuple[float, float]:
    """Decode alpha-numeric code back to melting and touch.
    
    Examples:
        "A70" → (60.0, 70.0)
        "B71" → (65.0, 71.0)
        "E82" → (80.0, 82.0)
    """
    if not code or len(code) < 2:
        return (0.0, 0.0)
    
    # Extract letter(s) and number
    letter_part = ""
    number_part = ""
    
    for char in code:
        if char.isalpha():
            letter_part += char
        elif char.isdigit():
            number_part += char
    
    melting = SILVER_LETTER_TO_MELTING.get(letter_part, 0)
    touch = int(number_part) if number_part else 0
    
    return (float(melting), float(touch))


def _canonicalize_stock_addons(addons: list[dict], piece_count: int) -> list[dict]:
    """Enforce one statutory Hallmark row at INR 75 per physical piece."""
    quantity = max(1, int(piece_count or 1))
    normalized = []
    hallmark_added = False
    for raw_addon in addons or []:
        addon = dict(raw_addon)
        if _clean_required_text(addon.get("addon_type")) != "Hallmark":
            normalized.append(addon)
            continue
        if hallmark_added:
            continue
        normalized.append({
            **addon,
            "addon_type": "Hallmark",
            "label": _clean_required_text(addon.get("label")) or "Hallmark",
            "quantity": quantity,
            "weight": 0.0,
            "rate": HALLMARK_RATE_PER_PIECE,
            "amount": quantity * HALLMARK_RATE_PER_PIECE,
        })
        hallmark_added = True
    return normalized


def _copper_core_weight(addons: list[dict]) -> float:
    return sum(float(addon.get("weight") or 0) for addon in addons or []
               if str(addon.get("addon_type") or "").strip().lower() in {"copper core", "copper core pipe"})


def _rollup_stock_addons(addons: list[dict]) -> dict:
    """Keep legacy charge totals in sync with the detailed POS addon rows.

    ``addons`` is the authoritative jewellery charge breakdown. The older
    aggregate fields remain for existing reports and integrations. Their
    description is a generated summary of the charges that do not have a
    dedicated legacy amount column.
    """
    diamond = 0.0
    rhodium = 0.0
    hallmark = 0.0
    other = 0.0
    other_parts = []

    for raw_addon in addons or []:
        addon_type = _clean_required_text(raw_addon.get("addon_type")) or "Other"
        label = _clean_required_text(raw_addon.get("label")) or addon_type
        amount = float(raw_addon.get("amount") or 0)
        if amount <= 0:
            continue
        if addon_type == "Diamond":
            diamond += amount
        elif addon_type == "Rhodium":
            rhodium += amount
        elif addon_type == "Hallmark":
            hallmark += amount
        else:
            other += amount
            other_parts.append(f"{label}:{amount:g}")

    return {
        "diamond_charges": round(diamond, 2),
        "rhodium_charges": round(rhodium, 2),
        "hallmark_charges": round(hallmark, 2),
        "other_charges": round(other, 2),
        "other_charges_desc": ", ".join(other_parts) or None,
    }


async def get_next_tag_number_from_counter(metal: str = "Gold") -> int:
    """Get the next tag number for new stock using an atomic MongoDB counter.

    Gold starts at 14000; silver has its own series starting at 11001.
    Uses MongoDB atomic $inc so concurrent requests never get the same number.
    """
    metal_clean = str(metal or "").strip() or "Gold"
    if metal_clean == "Silver":
        counter_key = SILVER_TAG_NUMBER_COUNTER_KEY
        start = SILVER_TAG_NUMBER_START
        end = SILVER_TAG_NUMBER_END
        offset = start - 1  # sequence 1 → 11001
        counter = await database.db.counters.find_one_and_update(
            {"_id": counter_key},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
        )
        raw = counter["sequence_value"]
        assigned = raw + offset
        if assigned > end:
            raise HTTPException(status_code=409, detail=f"Silver tag series exhausted (max {end})")
        return assigned

    counter = await database.db.counters.find_one_and_update(
        {"_id": TAG_NUMBER_COUNTER_KEY},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    # On first ever call, sequence_value == 1. Offset to 14000.
    raw = counter["sequence_value"]
    return raw + 13999  # 1 → 14000, 2 → 14001, etc.


async def peek_next_tag_number_from_counter(metal: str = "Gold") -> int:
    """Read the likely next tag without consuming the global counter."""
    metal_clean = str(metal or "").strip() or "Gold"
    if metal_clean == "Silver":
        counter = await database.db.counters.find_one({"_id": SILVER_TAG_NUMBER_COUNTER_KEY})
        return int((counter or {}).get("sequence_value", 0)) + SILVER_TAG_NUMBER_START
    counter = await database.db.counters.find_one({"_id": TAG_NUMBER_COUNTER_KEY})
    return int((counter or {}).get("sequence_value", 0)) + 14000


async def generate_next_batch_id() -> str:
    """Allocate a short, human-friendly batch id: NJ-YYMMDD-NN.

    Uses a per-day atomic MongoDB counter so two concurrent batch screens never
    receive the same id. An abandoned batch simply skips a sequence number, the
    same harmless gap behaviour as draft invoice numbers.
    """
    day = get_ist_now().strftime("%y%m%d")
    counter = await database.db.counters.find_one_and_update(
        {"_id": f"batch_NJ_{day}"},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    sequence = int(counter["sequence_value"])
    return f"NJ-{day}-{sequence:02d}"


def generate_tag_data(tag_number: int) -> dict:
    """Return identity fields for a stock item.

    id = str(tag_number) — tag number IS the record ID.
    Pricing (gold_value, total_amount, gst_amount, customer_price) is NOT stored —
    always calculated fresh at POS using today's gold rate.
    """
    return {
        "id": str(tag_number),
        "tag_number": tag_number,
    }


def _category_default_key(metal: str, category: str) -> str:
    """Stable lookup key for a stock category default (metal + category)."""
    return f"{str(metal or '').strip()}|{str(category or '').strip().lower()}"


async def _upsert_stock_category_default(item_data: dict, current_user: dict) -> None:
    """Remember the melting / wastage / purity values used for a category.

    Silver and gold share category names, so the key includes the metal. Every
    successful new-stock create refreshes the default that auto-fills the next
    item of the same category. A later item can still be changed individually.
    """
    metal = str(item_data.get("metal") or "").strip()
    category = str(item_data.get("category") or "").strip()
    if not metal or not category:
        return
    doc = {
        "metal": metal,
        "category": category,
        "melting_ghat_grams": float(item_data.get("melting_ghat_grams") or 0),
        "wastage_percent": float(item_data.get("wastage_percent") or 0),
        "purity": item_data.get("purity"),
        "touch": item_data.get("touch"),
        "supplier_purity": item_data.get("supplier_purity"),
        "updated_at": get_ist_now_isoformat(),
        "updated_by": current_user.get("username"),
        "deleted_at": None,
    }
    await database.db.stock_category_defaults.replace_one(
        {"_id": _category_default_key(metal, category)},
        doc,
        upsert=True,
    )


def tag_number_to_epc(tag_number: int) -> str:
    """Encode a tag number to the canonical 12-character ERP EPC."""
    if tag_number < 0 or tag_number > MAX_RFID_TAG_NUMBER:
        raise ValueError("Tag number must be between 0 and 99,999,999 for RFID")
    if tag_number >= NEW_STOCK_TAG_NUMBER_START:
        return f"{RFID_EPC_PREFIX}{tag_number:08d}"
    return format(tag_number, "012X")


def normalize_epc(epc: str) -> str:
    """Normalize a new 12-character NJ EPC or a legacy 12/24-character EPC."""
    normalized = re.sub(r"\s+", "", str(epc)).upper()
    if len(normalized) not in LEGACY_EPC_LENGTHS or not re.fullmatch(r"[0-9A-F]+", normalized):
        raise ValueError("EPC must contain 12 or 24 hexadecimal characters")
    if len(normalized) == 24:
        # Readers can return a 12-character EPC right- or left-padded to 24 characters.
        if normalized[12:] == "0" * 12 and normalized[:4] == RFID_EPC_PREFIX:
            normalized = normalized[:12]
        elif normalized[:12] == "0" * 12 and normalized[12:16] == RFID_EPC_PREFIX:
            normalized = normalized[12:]
    if normalized.startswith(RFID_EPC_PREFIX) and (
        len(normalized) != RFID_EPC_LENGTH or not normalized[4:].isdigit()
    ):
        raise ValueError("NJ EPC must contain an eight-digit decimal tag number")
    return normalized


def normalize_tid(tid: object, *, required: bool = False) -> Optional[str]:
    normalized = re.sub(r"\s+", "", str(tid or "")).upper()
    if not normalized:
        if required:
            raise ValueError("RFID TID is required")
        return None
    if len(normalized) > 256:
        raise ValueError("RFID TID is too long")
    if len(normalized) % 2 or not re.fullmatch(r"[0-9A-F]+", normalized):
        raise ValueError("RFID TID must contain complete hexadecimal bytes")
    if set(normalized) == {"0"}:
        raise ValueError("RFID TID cannot be all zeroes")
    return normalized


def epc_to_tag_number(epc: str) -> int:
    """Decode a validated new or legacy EPC into its stock tag number."""
    normalized = normalize_epc(epc)
    if normalized.startswith(RFID_EPC_PREFIX):
        return int(normalized[4:])
    return int(normalized, 16)


def sanitize_tspl_text(value: object, max_len: int) -> str:
    """Make database text safe for insertion inside a quoted TSPL field."""
    text = str(value or "").replace("\r", " ").replace("\n", " ")
    return text.replace('"', "'")[:max_len]


RFID_PRINTER_NAME = "TSC_TH340R"
RFID_PRINTER_ALIASES = frozenset({RFID_PRINTER_NAME, "TSC_TH240R"})

RFID_LOGO_PATH = os.path.join(
    os.path.dirname(__file__), "..", "templates", "invoices", "assets", "nj-logo-small.png"
)
RFID_LOGO_W_MM = 7.0
RFID_LOGO_X_MM = 19.5
RFID_LOGO_Y_MM = 5.0
RFID_LOGO_MAX_H_MM = 14.0
RFID_LOGO_THRESHOLD = 180
_rfid_logo_bitmap_cache: Optional[tuple] = None


def _png_to_tspl_bitmap(path, target_w_mm, target_h_max_mm=RFID_LOGO_MAX_H_MM, threshold=RFID_LOGO_THRESHOLD, dpi=None, crop_px=2):
    """PNG logo -> TSPL BITMAP. ``dpi`` defaults to the module 300 for compatibility."""
    def _d(mm: float) -> int:
        return round(mm * ((dpi or RFID_DPI) / 25.4))

    img = Image.open(path).convert("RGBA")

    img = img.crop((crop_px, crop_px, img.width - crop_px, img.height - crop_px))

    background = Image.new("RGBA", img.size, (255, 255, 255, 255))
    flattened = Image.alpha_composite(background, img).convert("L")

    target_w_px = _d(target_w_mm)
    scale = target_w_px / flattened.width
    target_h_px = max(1, round(flattened.height * scale))

    max_h_px = _d(target_h_max_mm)
    if target_h_px > max_h_px:
        target_h_px = max_h_px
        target_w_px = max(1, round(flattened.width * (max_h_px / flattened.height)))

    resample_filter = getattr(Image, 'Resampling', Image).LANCZOS
    resized = flattened.resize((target_w_px, target_h_px), resample_filter)

    width_bytes = (resized.width + 7) // 8
    packed = bytearray(width_bytes * resized.height)
    pixels = resized.load()

    for y in range(resized.height):
        row_offset = y * width_bytes

        for x in range(resized.width):
            if pixels[x, y] > threshold:
                packed[row_offset + (x // 8)] |= 0x80 >> (x % 8)

        for x in range(resized.width, width_bytes * 8):
            packed[row_offset + (x // 8)] |= 0x80 >> (x % 8)

    header = f"BITMAP {{x}},{{y}},{width_bytes},{resized.height},0,"
    return header, bytes(packed), resized.width, resized.height


def _get_rfid_logo_bitmap(profile: dict | None = None):
    """Build the NJ logo bitmap. Cached for the default geometry."""
    global _rfid_logo_bitmap_cache
    if profile is None:
        if _rfid_logo_bitmap_cache is None:
            _rfid_logo_bitmap_cache = _png_to_tspl_bitmap(RFID_LOGO_PATH, RFID_LOGO_W_MM)
        return _rfid_logo_bitmap_cache
    logo = profile.get("logo") or {}
    dpi = int((profile.get("printer") or {}).get("dpi", RFID_DPI))
    return _png_to_tspl_bitmap(
        RFID_LOGO_PATH,
        float(logo.get("width_mm", RFID_LOGO_W_MM)),
        float(logo.get("max_height_mm", RFID_LOGO_MAX_H_MM)),
        int(logo.get("threshold", RFID_LOGO_THRESHOLD)),
        dpi=dpi,
        crop_px=int(logo.get("crop_px", 2)),
    )


# ---- TH340 label geometry (300 dpi) — mm-based, matches print_bridge/test_label.py ----
# Confirmed on the shop TH340: 103x36mm liner, 26mm square RFID pad on the LEFT,
# tail runs right and stays blank. Both flaps print UPRIGHT (the fold is NOT flipped).
#   TOP flap    = item name, GW, NW, "{purity}{touch} {tag}", plus the NJ logo bitmap
#   BOTTOM flap = HUID, barcode, "S:{size}", then up to four addon amounts
RFID_DPI = 300
RFID_MM = RFID_DPI / 25.4          # ~11.81 dots per millimetre
RFID_LABEL_W_MM = 103.0            # backing paper across the print head
RFID_LABEL_H_MM = 36.0             # backing paper in the feed direction
RFID_DIRECTION = 1                 # feed orientation confirmed on the shop TH340


def _rfid_d(mm: float) -> int:
    """Millimetres off the ruler → printer dots."""
    return round(mm * RFID_MM)


def _rfid_fmt_charge(value: float) -> str:
    """Rupee amount for a charge box — drop the trailing .00 on whole numbers."""
    number = float(value or 0)
    if number == int(number):
        return str(int(number))
    return f"{number:.2f}"


def _rfid_info_lines(item: dict) -> list[tuple]:
    """Top-flap detail lines (font, text) — the confirmed test_label.py set.

    Firm is always NJ (stock lives in NJ); touch comes from the item so 22K/916,
    18K/750 etc. print correctly instead of a hardcoded value.
    
    For silver items, we use encoded alpha-numeric code instead of purity+touch.
    For gold items, we keep the existing purity+touch format.
    """
    tag_number = int(item["tag_number"])
    item_name = sanitize_tspl_text(item.get("item_name"), 20)
    purity = sanitize_tspl_text(item.get("purity"), 8)
    touch = sanitize_tspl_text(item.get("touch"), 8)
    gross_weight = float(item.get("gross_weight_grams") or 0)
    net_weight = float(item.get("net_weight_grams") or 0)
    metal = (item.get("metal") or "").lower()
    
    # Check if this is a silver item
    is_silver = metal == "silver"
    
    if is_silver:
        # For silver: use encoded code
        melting = float(item.get("melting", 0))
        touch_val = float(item.get("touch", 0))
        encoded = encode_silver_code(melting, touch_val)
        line4 = f"{encoded} {tag_number}"
    else:
        # For gold: show purity+touch as before
        line4 = f"{purity}{touch} {tag_number}"
    
    return [
        ("3", item_name),
        ("3", f"GW:{gross_weight:.3f}g"),
        ("3", f"NW:{net_weight:.3f}g"),
        ("3", line4),
    ]


def build_rfid_tspl(
    item: dict,
    *,
    direction: int | None = None,
    encode_rfid: bool = True,
    profile: dict | None = None,
    include_logo: bool = True,
) -> tuple[str, str]:
    """Build the TSPL payload and deterministic EPC for one calendar-fold tag.

    Every print setting comes from ``profile`` (a label profile dict, see
    ``app/label_profiles.py``). When ``profile`` is omitted the built-in
    srk_tags file defaults are used, which reproduce the shop-confirmed layout
    byte for byte.

    Layout (default profile):
      - 103x36mm liner, 26mm square RFID pad on the LEFT (tail runs right, blank).
      - Both flaps print UPRIGHT (rotation 0); the fold is not flipped.
      - TOP flap    = item name, GW, NW, "{purity}{touch} {tag}", plus the NJ logo.
      - BOTTOM flap = HUID, barcode, "S:{size}", then up to four non-zero addon
        amounts ordered from largest to smallest.
    """
    profile = profile or label_profiles.get_file_profile_sync()
    tspl_cfg = profile.get("tspl") or {}
    layout = profile.get("layout") or {}
    front = layout.get("front") or {}
    back = layout.get("back") or {}
    charges = back.get("charges") or {}
    logo_cfg = profile.get("logo") or {}
    epc_cfg = profile.get("epc_encoding") or {}

    dpi = int((profile.get("printer") or {}).get("dpi", RFID_DPI))
    mm = dpi / 25.4

    def d(value: float) -> int:
        """Millimetres off the ruler -> printer dots at this profile's dpi."""
        return round(value * mm)

    def _num(value: object) -> str:
        """Whole numbers print without a trailing .0 (e.g. 0.0 -> '0')."""
        number = float(value)
        return str(int(number)) if number == int(number) else str(number)

    if direction is None:
        direction = int(tspl_cfg.get("direction", RFID_DIRECTION))

    tag_number = int(item["tag_number"])
    tag = str(tag_number)
    epc = label_profiles.tag_number_to_epc(tag_number, profile)

    huid = sanitize_tspl_text(item.get("huid") or "N/A", 16)
    raw_size = str(item.get("size") or "").strip()
    size = sanitize_tspl_text(raw_size, 12) if raw_size else ""

    text_x = float(layout.get("text_x_mm", 3.9))
    inx = d(text_x)

    lines: list[str] = []

    # FRONT (top half) — detail lines, upright (rotation 0)
    y = d(float(front.get("start_y_mm", 3.0)))
    line_step = d(float(front.get("line_step_mm", 3.1)))
    front_font = str(front.get("font") or "").strip()
    for font, text in _rfid_info_lines(item):
        lines.append(f'TEXT {inx},{y},"{front_font or font}",0,1,1,"{text}"')
        y += line_step

    if Image is not None and include_logo:
        # Raw bitmap bytes carried as a latin-1 string so they survive MongoDB
        # and the HTTP/JSON hop unchanged; the print bridge encodes the whole
        # TSPL job as latin-1 (1 char = 1 byte) instead of utf-8 before sending.
        header_fmt, packed, _logo_w_px, _logo_h_px = _get_rfid_logo_bitmap(profile)
        bx = d(float(logo_cfg.get("x_mm", RFID_LOGO_X_MM)))
        by = d(float(logo_cfg.get("y_mm", RFID_LOGO_Y_MM)))
        lines.append(header_fmt.format(x=bx, y=by) + packed.decode("latin-1"))

    # BACK (bottom half) — upright HUID, barcode, size, charge grid
    huid_cfg = back.get("huid") or {}
    lines.append(
        f'TEXT {d(float(huid_cfg.get("x_mm", text_x)))},{d(float(huid_cfg.get("y_mm", 17.0)))}'
        f',"{huid_cfg.get("font", "3")}",0,1,1,"{huid}"'
    )
    bar = back.get("barcode") or {}
    lines.append(
        f'BARCODE {d(float(bar.get("x_mm", text_x)))},{d(float(bar.get("y_mm", 20.0)))}'
        f',"{bar.get("type", "128")}",{int(bar.get("height", 34))},0,0'
        f',{int(bar.get("narrow", 2))},{int(bar.get("wide", 2))},"{tag}"'
    )
    size_cfg = back.get("size_text") or {}
    if size:
        lines.append(
            f'TEXT {d(float(size_cfg.get("x_mm", 20.0)))},{d(float(size_cfg.get("y_mm", 20.0)))}'
            f',"{size_cfg.get("font", "3")}",0,1,1,"S:{size}"'
        )

    cx1 = d(float(charges.get("col1_x_mm", text_x)))
    cx2 = d(float(charges.get("col2_x_mm", 18.0)))
    cy1 = d(float(charges.get("row1_y_mm", 24.0)))
    cy2 = d(float(charges.get("row2_y_mm", 27.0)))
    charge_font = charges.get("font", "2")
    max_items = int(charges.get("max_items", 4))

    addons = item.get("addons", [])
    top_charges = sorted(
        [(a.get("label", ""), a.get("amount", 0)) for a in addons if a.get("amount", 0) > 0],
        key=lambda x: x[1],
        reverse=True
    )[:max_items]

    charge_positions = [(cx1, cy1), (cx2, cy1), (cx1, cy2), (cx2, cy2)]
    for i, (_label, amount) in enumerate(top_charges):
        if i >= len(charge_positions):
            break
        cx, cy = charge_positions[i]
        lines.append(f'TEXT {cx},{cy},"{charge_font}",0,1,1,"Rs:{_rfid_fmt_charge(amount)}"')

    body = "\n".join(lines)

    size_w, size_h = (tspl_cfg.get("size_mm") or [RFID_LABEL_W_MM, RFID_LABEL_H_MM])[:2]
    gap_w, gap_o = (tspl_cfg.get("gap_inch") or [0.18, 0.0])[:2]
    ref_x, ref_y = (tspl_cfg.get("reference_mm") or [0.0, 0.0])[:2]
    density = int(tspl_cfg.get("density", 12))
    speed = int(tspl_cfg.get("speed", 3))
    clear_buffer = "CLS\n" if tspl_cfg.get("clear_buffer", True) else ""
    sets_a, sets_b = (tspl_cfg.get("print_sets") or [1, 1])[:2]

    epc_len = int(epc_cfg.get("length_hex_chars", 12))
    rfid_cmd = f'RFID WRITE,0,H,0,{epc_len},EPC,"{epc}"\n' if encode_rfid else ""

    tspl = f'''SIZE {float(size_w)} mm,{float(size_h)} mm
GAP {_num(gap_w)} inch,{_num(gap_o)} inch
DIRECTION {direction}
REFERENCE {_num(ref_x)},{_num(ref_y)}
DENSITY {density}
SPEED {speed}
{clear_buffer}{rfid_cmd}{body}
PRINT {_num(sets_a)},{_num(sets_b)}
'''
    return tspl, epc


def _stock_item_unavailable_reason(item: dict) -> Optional[str]:
    if item.get("deleted_at"):
        return "Deleted stock items cannot be RFID tagged"
    if item.get("status") == StockStatus.SOLD.value:
        return "Sold stock items cannot be RFID tagged"
    if item.get("status") == StockStatus.MELTED.value:
        return "Melted stock items cannot be RFID tagged"
    if item.get("invoice_id"):
        return "Invoiced stock items cannot be RFID tagged"
    return None


def _public_mongo_document(document: dict) -> dict:
    result = dict(document)
    result.pop("_id", None)
    return result


def _stock_create_payload_hash(item: StockItemCreate) -> str:
    canonical = json.dumps(
        item.model_dump(mode="json"),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _clean_required_text(value: object) -> str:
    return str(value or "").strip()


def _huid_claim_mismatch_reason(entry: dict, stock_huid, item: StockItemCreate) -> str:
    """Plain-language list of what differs between an imported HUID Manager
    record and the piece it is being saved on.

    The old message was "HUID changed in HUID Manager, reopen the search", which
    told a shopkeeper nothing about which value to fix.
    """
    problems: list[str] = []
    entry_purity = _clean_required_text(entry.get("purity"))
    item_purity = _clean_required_text(huid_touch_for_stock(item.touch))
    if entry_purity != item_purity:
        problems.append(
            f"purity is {entry_purity or '(blank)'} in HUID Manager but {item_purity or '(blank)'} on this item"
        )
    if round(float(entry.get("weight_grams") or 0), 3) != round(float(stock_huid.weight_grams or 0), 3):
        problems.append(
            f"weight is {entry.get('weight_grams') or 0}g in HUID Manager but {stock_huid.weight_grams or 0}g on this piece"
        )
    if _clean_required_text(entry.get("category")).casefold() != _clean_required_text(stock_huid.category).casefold():
        problems.append(
            f"category is '{entry.get('category') or ''}' in HUID Manager but '{stock_huid.category or ''}' on this piece"
        )
    if _clean_required_text(entry.get("centre")) != _clean_required_text(stock_huid.centre):
        problems.append(
            f"centre is '{entry.get('centre') or ''}' in HUID Manager but '{stock_huid.centre or ''}' on this piece"
        )
    if _clean_required_text(entry.get("issue_date")) != _clean_required_text(stock_huid.issue_date):
        problems.append(
            f"issue date is '{entry.get('issue_date') or ''}' in HUID Manager but '{stock_huid.issue_date or ''}' on this piece"
        )
    return "; ".join(problems) or "the details differ"


def _validate_huid_manager_claims(item: StockItemCreate, entries: list[dict]) -> list[str]:
    """Confirm selected Manager records exactly match the stock HUID payload."""
    stock_huids: dict[str, object] = {}
    for stock_huid in item.huids:
        code = _clean_required_text(stock_huid.huid).upper()
        if not code:
            continue
        if code in stock_huids:
            raise HTTPException(status_code=422, detail=f"HUID {code} is repeated on this stock item")
        stock_huids[code] = stock_huid

    claimed_codes: list[str] = []
    for entry in entries:
        code = _clean_required_text(entry.get("huid")).upper()
        stock_huid = stock_huids.get(code)
        if stock_huid is None:
            raise HTTPException(
                status_code=409,
                detail=f"Selected HUID {code or 'record'} no longer matches this stock item. Reopen HUID Manager search and select it again.",
            )

        matches = (
            _clean_required_text(entry.get("purity")) == huid_touch_for_stock(item.touch)
            and round(float(entry.get("weight_grams") or 0), 3) == round(float(stock_huid.weight_grams or 0), 3)
            and _clean_required_text(entry.get("category")).casefold() == _clean_required_text(stock_huid.category).casefold()
            and _clean_required_text(entry.get("centre")) == _clean_required_text(stock_huid.centre)
            and _clean_required_text(entry.get("issue_date")) == _clean_required_text(stock_huid.issue_date)
        )
        if not matches:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"HUID {code} was imported from HUID Manager, so it must be saved exactly as imported: "
                    f"{_huid_claim_mismatch_reason(entry, stock_huid, item)}. "
                    "Either match those details, or press 'Clear import' on that piece and type the HUID by hand."
                ),
            )
        claimed_codes.append(code)

    return claimed_codes


async def _insert_stock_and_consume_huid_manager_entries(
    stock_document: dict,
    item: StockItemCreate,
) -> list[str]:
    """Insert stock and hard-delete selected HUID Manager rows atomically."""
    entry_ids = item.huid_manager_entry_ids
    if not entry_ids:
        await database.db.stock_items.insert_one(stock_document)
        return []

    async def apply_claims(session):
        entries = []
        for entry_id in entry_ids:
            entry = await database.db.huid_entries.find_one(
                {"id": entry_id, "deleted_at": None},
                session=session,
            )
            if not entry:
                raise HTTPException(
                    status_code=409,
                    detail="A selected HUID is no longer available in HUID Manager. Reopen the search and choose an available entry.",
                )
            entries.append(entry)

        claimed_codes = _validate_huid_manager_claims(item, entries)
        await database.db.stock_items.insert_one(stock_document, session=session)
        deleted = await database.db.huid_entries.delete_many(
            {"id": {"$in": entry_ids}, "deleted_at": None},
            session=session,
        )
        if deleted.deleted_count != len(entry_ids):
            raise HTTPException(
                status_code=409,
                detail="A selected HUID was claimed by another stock entry. Reopen the search and try again.",
            )
        return claimed_codes

    async with await database.client.start_session() as session:
        return await session.with_transaction(apply_claims)


async def _remember_stock_huid_categories(huids: list[object], current_user: dict) -> list[str]:
    """Save per-piece categories to the shared HUID Manager category catalog."""
    categories = stock_huid_categories(huids)
    if not categories:
        return []
    return await register_huid_categories(
        database.db.huid_categories,
        categories,
        current_user,
    )


def _validate_staff_supplier_terms(item_data: dict) -> None:
    """Keep staff stock entry aligned with the supplier-accounting presets.

    Gold uses fixed karat presets; silver is percentage-based and skips preset validation.
    """
    if item_data.get("metal") != "Gold":
        return
    supplier_purity = item_data.get("supplier_purity")
    if supplier_purity is None:
        return
    try:
        normalized_purity = float(supplier_purity)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Supplier purity is invalid") from exc

    expected = STAFF_SUPPLIER_PURITY_RULES.get(normalized_purity)
    if not expected:
        raise HTTPException(
            status_code=422,
            detail="Staff must choose a supported supplier purity: 92, 87.5, 84, 75 or 58.5",
        )
    expected_purity, expected_touch = expected
    if _clean_required_text(item_data.get("purity")).upper() != expected_purity:
        raise HTTPException(
            status_code=422,
            detail=f"Supplier purity {normalized_purity:g} must use jewellery purity {expected_purity}",
        )
    if _clean_required_text(item_data.get("touch")) != expected_touch:
        raise HTTPException(
            status_code=422,
            detail=f"Supplier purity {normalized_purity:g} must use touch {expected_touch}",
        )


def _normalize_stock_making_terms(
    item_data: dict,
    *,
    is_admin: bool,
    is_munim_import: bool,
    making_type_was_supplied: bool = True,
) -> None:
    """Store new Gold stock making consistently with POS's per-gram rule.

    Staff-created Gold stock always bills making per gram. Older clients sent a
    bare ``making_charges`` value while the model defaulted to ``Fixed``; treat
    that value as a per-gram rate instead of silently undercharging in POS.
    Admins may deliberately retain Fixed or percentage making, and legacy
    imports remain untouched because their historical meaning is unknown.
    """
    if is_munim_import or item_data.get("metal") != "Gold":
        return

    making_type = item_data.get("making_charge_type") or "Fixed"
    making_rate = float(item_data.get("making_charge_rate") or 0)
    legacy_amount = float(item_data.get("making_charges") or 0)

    if not is_admin:
        if making_type == "%":
            raise HTTPException(
                status_code=422,
                detail="Only an admin can use percentage making for Gold stock",
            )
        making_type = "/g"
    elif not making_type_was_supplied:
        making_type = "/g"

    effective_rate = making_rate or legacy_amount
    item_data["making_charge_type"] = making_type
    item_data["making_charge_rate"] = effective_rate
    item_data["making_charges"] = effective_rate


def _stock_item_pos_unavailable_reason(item: dict) -> Optional[str]:
    if item.get("deleted_at"):
        return "This stock tag was deleted and cannot be added to POS"
    if item.get("invoice_id") or item.get("status") == StockStatus.SOLD.value:
        return "This stock tag is already sold or invoiced"
    if item.get("status") != StockStatus.IN_STOCK.value:
        return "This stock tag is not marked In Stock"
    # Imported/legacy stock predates the RFID workflow flag and remains POS-compatible.
    # Every newly-created stock item sets the flag and must finish attachment verification.
    if item.get("tag_workflow_required") and item.get("tag_workflow_state") not in ("attached_tallied", "allow_no_tag_sale"):
        return "Attach and verify this RFID tag before using it in POS"
    return None


def _apply_tag_print_decision(item_data: dict, requested_intent: Optional[str], actor: str) -> None:
    """Apply the receiving print rule without conflating save-only with no-tag stock."""
    has_huid = any(_clean_required_text(entry.get("huid")) for entry in (item_data.get("huids") or []))
    gross_weight = float(item_data.get("gross_weight_grams") or 0)
    is_silver = item_data.get("metal") == "Silver"
    if is_silver:
        recommended = True
        recommendation_reason = "silver"
    else:
        recommended = has_huid or gross_weight < DEFAULT_TAG_PRINT_THRESHOLD_GRAMS
        recommendation_reason = "has_huid" if has_huid else "under_2g"
    intent = requested_intent or "print_now"

    if recommended and intent == "no_tag":
        raise HTTPException(
            status_code=422,
            detail="Items under 2g or carrying HUID can be printed now or later, but cannot waive the physical tag",
        )

    if intent == "no_tag":
        reason = "not_required"
    elif recommended:
        reason = recommendation_reason
    elif intent == "print_later":
        reason = "deferred"
    elif intent == "existing_tag":
        reason = "existing_tag"
    else:
        reason = "manual"

    existing_tag = intent == "existing_tag"
    item_data.update({
        "tag_print_intent": intent,
        "tag_print_recommended": recommended,
        "tag_print_reason": reason,
        "tag_print_rule_version": TAG_PRINT_RULE_VERSION,
        "tag_print_threshold_grams": DEFAULT_TAG_PRINT_THRESHOLD_GRAMS,
        "tag_print_decided_at": get_ist_now_isoformat(),
        "tag_print_decided_by": actor,
        "tag_workflow_required": intent != "no_tag",
        "tag_workflow_state": "tag_printed" if existing_tag else ("product_added" if intent != "no_tag" else None),
    })


async def _prepare_stock_create_data(item: StockItemCreate, current_user: dict) -> dict:
    """Apply role rules and freeze the selected supplier's current name."""
    item_data = item.model_dump()
    item_data.pop("huid_manager_entry_ids", None)
    if "addons" in item.model_fields_set:
        item_data["addons"] = _canonicalize_stock_addons(
            item_data.get("addons") or [], item_data.get("piece_count") or 1
        )
        item_data.update(_rollup_stock_addons(item_data["addons"]))
    is_admin = current_user.get("role") == "admin"
    migration_source = item.migration_source or {}
    is_munim_import = migration_source.get("type") == "munim_import"
    munim_ref = _clean_required_text(migration_source.get("munim_ref"))

    if migration_source and not is_munim_import:
        raise HTTPException(status_code=422, detail="Unsupported migration source")
    if is_munim_import:
        if not munim_ref:
            raise HTTPException(status_code=422, detail="Legacy import reference is required")
        if not user_has_permission(current_user, "stock_import"):
            raise HTTPException(status_code=403, detail="Legacy import permission is required")
        staged = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
        if not staged:
            raise HTTPException(status_code=404, detail="Legacy import item was not found")
        if staged.get("import_status") != "pending":
            raise HTTPException(status_code=409, detail="Legacy import item is no longer pending")
        item_data["migration_source"] = {"type": "munim_import", "munim_ref": munim_ref}
        submitted_purity = (
            item_data.get("supplier_purity"),
            item_data.get("touch"),
            item_data.get("purity"),
        )
        preset = canonical_pos_stock_purity(*submitted_purity)
        if not preset or not pos_stock_purity_values_agree(*submitted_purity):
            raise HTTPException(
                status_code=422,
                detail="Choose a POS purity: 22K / 916, legacy 21K / 875, 20K / 833, 18K / 750 or 14K / 585",
            )
        item_data.update(preset)
    else:
        item_data["migration_source"] = None

    _normalize_stock_making_terms(
        item_data,
        is_admin=is_admin,
        is_munim_import=is_munim_import,
        making_type_was_supplied="making_charge_type" in item.model_fields_set,
    )

    if not is_admin:
        missing = []
        if not is_munim_import and not any(_clean_required_text(url) for url in item.image_urls):
            missing.append("jewellery image")
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Staff stock entry requires: {', '.join(missing)}",
            )
        if item.supplier_purity is not None:
            _validate_staff_supplier_terms(item_data)

    supplier_id = _clean_required_text(item.supplier_id)
    if supplier_id:
        supplier = await database.db.suppliers.find_one({
            "id": supplier_id,
            "deleted_at": None,
        })
        if not supplier:
            raise HTTPException(status_code=400, detail="Selected supplier was not found")
        item_data["supplier_id"] = supplier_id
        item_data["supplier_name"] = _clean_required_text(supplier.get("name")) or None
    else:
        item_data["supplier_id"] = None
        item_data["supplier_name"] = None

    item_data["batch_id"] = _clean_required_text(item.batch_id) or None
    # Named trays/boxes may only be assigned later by an exact EPC+TID scan.
    item_data["storage_location_name"] = None
    item_data["image_urls"] = [
        url for url in (_clean_required_text(value) for value in item.image_urls) if url
    ]
    item_data["image_rotations"] = normalize_stock_image_rotations(
        item_data.get("image_rotations"),
        len(item_data["image_urls"]),
    )
    item_data["supplier_tag_image_url"] = (
        _clean_required_text(item.supplier_tag_image_url) or None
    )
    extras = [
        url for url in (_clean_required_text(value) for value in (item.supplier_tag_image_urls or []))
        if url and url != item_data["supplier_tag_image_url"]
    ]
    if not item_data["supplier_tag_image_url"] and extras:
        item_data["supplier_tag_image_url"] = extras.pop(0)
    item_data["supplier_tag_image_urls"] = extras[:1]
    try:
        item_data["supplier_tag_image_rotations"] = normalize_stock_image_rotations(
            item.supplier_tag_image_rotations,
            (1 if item_data["supplier_tag_image_url"] else 0) + len(extras),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _apply_tag_print_decision(item_data, item.tag_print_intent, current_user["username"])
    if item_data.get("metal") == "Silver":
        # Silver is pre-sold by weight and never goes through the gold hallmarking trip.
        item_data["status"] = StockStatus.IN_STOCK.value
        item_data["hallmark_state"] = "not_hallmarked"
        item_data["has_bis_hallmark"] = False
    return item_data


PRINT_WORKFLOW_STATES = {
    "queued": "print_queued",
    "printing": "printing",
    "printed": "tag_printed",
    "failed": "print_failed",
    "unknown": "print_unknown",
}


async def _sync_print_job_to_stock(job: dict, actor: str) -> None:
    """Keep the stock item workflow aligned with the printer's durable job state."""
    workflow_state = PRINT_WORKFLOW_STATES.get(job.get("status"))
    if not workflow_state:
        return
    now = get_ist_now_isoformat()
    set_fields = {
        "tag_workflow_required": True,
        "tag_workflow_state": workflow_state,
        "tag_print_intent": "print_now",
        "tag_print_reason": job.get("tag_print_reason") or "manual",
        "tag_print_decided_at": now,
        "tag_print_decided_by": actor,
        "tag_print_job_id": job["id"],
        "last_modified": now,
        "modified_by": actor,
        # A tag is being printed, so any earlier admin no-tag-sale override is
        # no longer active.
        "tag_no_tag_sale_allowed_at": None,
        "tag_no_tag_sale_allowed_by": None,
    }
    unset_fields = {"tag_verified_at": ""}
    if job.get("status") == "printed":
        set_fields["tag_printed_at"] = job.get("printed_at") or now
    else:
        unset_fields["tag_printed_at"] = ""
    await database.db.stock_items.update_one(
        {"tag_number": job["tag_number"]},
        {"$set": set_fields, "$unset": unset_fields},
    )


# ============================================================================
# BARCODE ENDPOINTS
# ============================================================================
@router.get("/tag/next", response_model=TagNumberGenerateResponse)
async def get_next_tag_number(
    request: Request,
    metal: Optional[str] = Query("Gold", description="Metal family to preview tag for"),
    current_user: dict = Depends(require_stock_view)
):
    """
    Preview the next available tag number without creating an item.
    Useful for pre-checking before stock entry.
    The actual tag number is locked in atomically on POST /stock creation.
    """
    tag_num = await peek_next_tag_number_from_counter(metal)
    tag_data = generate_tag_data(tag_num)
    return TagNumberGenerateResponse(
        tag_number=tag_data["tag_number"],
        id=tag_data["id"],
        message=f"Next available tag number: {tag_data['tag_number']}"
    )
@router.get("/batch/next")
async def get_next_batch_id(
    current_user: dict = Depends(require_stock_create),
):
    """Allocate the next short batch id (NJ-YYMMDD-NN) for a new stock batch."""
    del current_user
    batch_id = await generate_next_batch_id()
    return {"batch_id": batch_id}


@router.get("/category-defaults")
async def get_stock_category_default(
    metal: str = Query(..., description="Metal family (Gold | Silver)"),
    category: str = Query(..., description="Category name"),
    current_user: dict = Depends(require_stock_view),
):
    """Return the remembered melting / wastage / purity defaults for a category."""
    metal_clean = str(metal or "").strip()
    category_clean = str(category or "").strip()
    if not metal_clean or not category_clean:
        return {"default": None}
    doc = await database.db.stock_category_defaults.find_one(
        {"_id": _category_default_key(metal_clean, category_clean), "deleted_at": None}
    )
    if not doc:
        return {"default": None}
    return {
        "default": {
            "metal": doc.get("metal"),
            "category": doc.get("category"),
            "melting_ghat_grams": doc.get("melting_ghat_grams"),
            "wastage_percent": doc.get("wastage_percent"),
            "purity": doc.get("purity"),
            "touch": doc.get("touch"),
            "supplier_purity": doc.get("supplier_purity"),
        }
    }


# ============================================================================
# SILVER CODE CALCULATOR ENDPOINTS
# ============================================================================

class SilverCodeEncodeRequest(BaseModel):
    melting: float = Field(..., ge=0, le=100)
    touch: float = Field(..., ge=0, le=100)


class SilverCodeEncodeResponse(BaseModel):
    code: str
    melting: float
    touch: float


class SilverCodeDecodeRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=10)


class SilverCodeDecodeResponse(BaseModel):
    code: str
    melting: float
    touch: float


@router.post("/silver-code/encode", response_model=SilverCodeEncodeResponse)
async def encode_silver_code_endpoint(
    request: SilverCodeEncodeRequest,
    current_user: dict = Depends(require_stock_view)
):
    """Encode melting and touch values into alpha-numeric code for silver tags."""
    code = encode_silver_code(request.melting, request.touch)
    return SilverCodeEncodeResponse(
        code=code,
        melting=request.melting,
        touch=request.touch
    )


@router.post("/silver-code/decode", response_model=SilverCodeDecodeResponse)
async def decode_silver_code_endpoint(
    request: SilverCodeDecodeRequest,
    current_user: dict = Depends(require_stock_view)
):
    """Decode alpha-numeric code back to melting and touch values."""
    melting, touch = decode_silver_code(request.code)
    return SilverCodeDecodeResponse(
        code=request.code,
        melting=melting,
        touch=touch
    )


# ============================================================================
# STOCK CRUD ENDPOINTS
# ============================================================================
@router.post("", response_model=StockItem, status_code=201)
async def create_stock_item(
    request: Request,
    item: StockItemCreate,
    current_user: dict = Depends(require_stock_create)
):
    """
    Create a new stock item with auto-generated barcode.

    The barcode is generated automatically based on the current year
    and the next available sequence number.
    """
    idempotency_key = request.headers.get("Idempotency-Key", "").strip()
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key is required")
    if not re.fullmatch(r"[A-Za-z0-9._:-]{8,120}", idempotency_key):
        raise HTTPException(status_code=400, detail="Invalid Idempotency-Key")

    creator_id = str(current_user["id"])
    payload_hash = _stock_create_payload_hash(item)
    existing = await database.db.stock_items.find_one({
        "entered_by_id": creator_id,
        "creation_idempotency_key": idempotency_key,
    })
    if existing:
        if existing.get("creation_payload_hash") != payload_hash:
            raise HTTPException(
                status_code=409,
                detail="Idempotency key was reused with different stock details",
            )
        await _remember_stock_huid_categories(existing.get("huids") or [], current_user)
        return StockItem(**existing)

    item_data = await _prepare_stock_create_data(item, current_user)

    # Assign tag number atomically — prevents duplicates under concurrent stock entry.
    # A retry can consume a counter value during a race, but the unique idempotency
    # index guarantees it cannot create a second stock record.
    tag_num = await get_next_tag_number_from_counter(item.metal)
    tag_data = generate_tag_data(tag_num)

    # Build full stock item.
    # Pricing (gold_value, total_amount, gst_amount, customer_price) is NOT stored —
    # calculated fresh at POS using today's gold rate.
    now = get_ist_now_isoformat()
    stock_item = StockItem(
        **tag_data,
        **item_data,
        entry_date=now,
        entered_by=current_user["username"],
        last_modified=now
    )

    stock_document = stock_item.model_dump()
    stock_document["entered_by_id"] = creator_id
    stock_document["creation_idempotency_key"] = idempotency_key
    stock_document["creation_payload_hash"] = payload_hash

    claimed_huid_codes: list[str] = []
    try:
        claimed_huid_codes = await _insert_stock_and_consume_huid_manager_entries(
            stock_document,
            item,
        )
    except DuplicateKeyError:
        existing = await database.db.stock_items.find_one({
            "entered_by_id": creator_id,
            "creation_idempotency_key": idempotency_key,
        })
        if existing:
            if existing.get("creation_payload_hash") != payload_hash:
                raise HTTPException(
                    status_code=409,
                    detail="Idempotency key was reused with different stock details",
                )
            await _remember_stock_huid_categories(existing.get("huids") or [], current_user)
            return StockItem(**existing)
        migration_source = item_data.get("migration_source") or {}
        if migration_source.get("type") == "munim_import":
            imported = await database.db.stock_items.find_one({
                "migration_source.type": "munim_import",
                "migration_source.munim_ref": migration_source.get("munim_ref"),
            })
            if imported:
                await _remember_stock_huid_categories(imported.get("huids") or [], current_user)
                return StockItem(**imported)
        raise

    await _remember_stock_huid_categories(stock_document.get("huids") or [], current_user)

    # Audit log
    await create_audit_log(
        action="stock_create",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": stock_item.tag_number,
            "item_name": stock_item.item_name,
            "category": stock_item.category,
            "purity": stock_item.purity,
            "net_weight_grams": stock_item.net_weight_grams,
            "huid_manager_claims": claimed_huid_codes,
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    if not item_data.get("migration_source"):
        await _upsert_stock_category_default(item_data, current_user)

    logging.info(f"Stock item created: tag {stock_item.tag_number} by {current_user['username']}")
    return stock_item
@router.get("/idempotency/{idempotency_key}", response_model=StockItem)
async def get_stock_by_idempotency_key(
    idempotency_key: str,
    current_user: dict = Depends(require_stock_create),
):
    """Recover the result of an Android stock-create request after response loss."""
    if not re.fullmatch(r"[A-Za-z0-9._:-]{8,120}", idempotency_key):
        raise HTTPException(status_code=400, detail="Invalid idempotency key")
    item = await database.db.stock_items.find_one({
        "entered_by_id": str(current_user["id"]),
        "creation_idempotency_key": idempotency_key,
    })
    if not item:
        raise HTTPException(status_code=404, detail="Stock creation operation not found")
    return StockItem(**item)


# IMPORTANT: stock_items are SHARED across all firms by owner decision.
# firm_id filtering is intentionally absent from stock ENTRY reads.
# But SOLD tags belong to the invoice firm (audit L7): NJ must not see an
# IE1-sold tag's invoice_id/sale_price/customer via the by-tag side doors,
# and IE1 bill photos must not be merged into NJ-visible items.
# See CLAUDE.md "IE1 Multi-Firm Mode" section for architecture rationale.

_SALE_LINK_FIELDS = ("invoice_id", "invoice_date", "customer_id", "sale_price")


async def _ie1_sold_refs() -> set:
    """Invoice ids AND numbers of IE1 bills (both link dialects, as in the
    stock list sold_refs logic). Empty when IE1 has no invoices."""
    refs: set = set()
    async for doc in database.db.invoices.find({"firm_id": "IE1"}, {"id": 1, "invoice_number": 1}):
        if doc.get("id"):
            refs.add(str(doc["id"]))
        if doc.get("invoice_number"):
            refs.add(str(doc["invoice_number"]))
    return refs


async def _hide_ie1_sale_in_nj(item: dict, request: Request) -> dict:
    """L7: the shared pool stays visible in NJ, but an IE1 sale's linkage
    (invoice number/uuid, date, customer, price) is IE1 data. Blank those
    fields for NJ sessions instead of 404ing the whole tag, so the owner's
    shared-inventory workflows keep working. IE1 token = owner-wide, no-op.
    """
    if request_firm(request) == "IE1":
        return item
    ref = item.get("invoice_id")
    if not ref:
        return item
    ref = str(ref)
    ie1 = ref.startswith("IE1/") or ref in await _ie1_sold_refs()
    if ie1:
        item = dict(item)
        for field in _SALE_LINK_FIELDS:
            item[field] = None
    return item


async def _attach_invoice_photos(items: list, request: Optional[Request] = None) -> list:
    """Append the photos recorded on the invoices that sold these tags.

    A stock item keeps the photo reference it had when it was created. That
    object can be replaced or purged later, leaving the tag with a dead
    reference and no picture anywhere in stock. The bill that sold the tag
    usually holds a newer photo of the same piece, so hand those to the client
    as extra candidates: the browser walks them and paints the first one that
    loads. Nothing is written; the stored stock record is left as it is.
    """
    keys: list = []
    for item in items:
        if item.tag_number is None:
            continue
        keys.append(str(item.tag_number))
        if str(item.tag_number).isdigit():
            keys.append(int(item.tag_number))
    if not keys:
        return items

    photos: dict[str, list[str]] = {}
    # L7: NJ sessions must not receive photos taken from IE1 bills. IE1 token
    # is owner-wide and keeps the unscoped merge.
    photo_query: dict = {"items.barcode": {"$in": keys}}
    if request is not None and request_firm(request) != "IE1":
        photo_query = {"$and": [photo_query, firm_scope_filter("NJ")]}
    sold_lines = database.db.invoices.find(
        photo_query,
        {"items.barcode": 1, "items.item_id": 1, "items.item_image": 1, "items.item_images": 1},
    )
    async for invoice in sold_lines:
        for line in invoice.get("items") or []:
            reference = line.get("barcode") or line.get("item_id")
            if reference is None:
                continue
            bucket = photos.setdefault(str(reference), [])
            for candidate in [line.get("item_image"), *(line.get("item_images") or [])]:
                if candidate and candidate not in bucket:
                    bucket.append(candidate)

    for item in items:
        extra = photos.get(str(item.tag_number)) or []
        if not extra:
            continue
        merged = list(item.image_urls or [])
        for candidate in extra:
            if candidate not in merged:
                merged.append(candidate)
        item.image_urls = merged
    return items


@router.get("", response_model=StockListResponse)
async def list_stock_items(
    request: Request,
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
    status: Optional[StockStatus] = Query(None, description="Filter by status"),
    product: Optional[str] = Query(None, max_length=150, description="Filter by exact product name"),
    category: Optional[str] = Query(None, description="Filter by category"),
    subcategory: Optional[str] = Query(None, max_length=100, description="Filter by subcategory"),
    size: Optional[str] = Query(None, max_length=50, description="Filter by product size"),
    purity: Optional[str] = Query(None, max_length=20, description="Filter by purity"),
    metal: Optional[str] = Query(None, max_length=20, description="Filter by metal"),
    location: Optional[StockLocation] = Query(None, description="Filter by location"),
    batch_id: Optional[str] = Query(None, max_length=80, description="Filter by stock-entry batch"),
    storage_location_name: Optional[str] = Query(None, max_length=80, description="Filter by named tray or box"),
    supplier_id: Optional[str] = Query(None, max_length=100, description="Filter by supplier"),
    tag_workflow: Optional[Literal["pending", "complete"]] = Query(
        None, description="Filter by physical tag workflow"
    ),
    has_images: Optional[bool] = Query(None, description="Filter by product photo presence"),
    has_huid: Optional[bool] = Query(None, description="Filter by HUID presence"),
    date_from: Optional[str] = Query(None, description="Entry date from (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Entry date through (YYYY-MM-DD)"),
    min_net_weight: Optional[float] = Query(None, ge=0, description="Minimum net weight in grams"),
    max_net_weight: Optional[float] = Query(None, ge=0, description="Maximum net weight in grams"),
    search: Optional[str] = Query(None, description="Search in product, category, HUID, supplier, or tag"),
    set_group_id: Optional[str] = Query(None, max_length=60, description="Filter to one set / combination group"),
    current_user: dict = Depends(require_stock_view),
    firm_id: Optional[str] = Query(None, description="Firm whose sold tags may be viewed"),
):
    """
    List stock items with pagination and filters.
    """
    query = _build_stock_list_query(
        status=status,
        product=product,
        category=category,
        subcategory=subcategory,
        size=size,
        purity=purity,
        metal=metal,
        location=location,
        batch_id=batch_id,
        storage_location_name=storage_location_name,
        supplier_id=supplier_id,
        tag_workflow=tag_workflow,
        has_images=has_images,
        has_huid=has_huid,
        date_from=date_from,
        date_to=date_to,
        min_net_weight=min_net_weight,
        max_net_weight=max_net_weight,
        search=search,
        set_group_id=set_group_id,
    )

    # Stock is shared, but sold tags belong to the invoice firm. Keep each firm's
    # sold history separate while leaving unsold inventory visible to both firms.
    if isinstance(firm_id, str) and firm_id:
        scoped_firm = verify_firm_access(firm_id.strip(), request)
        # Sold tags reference their invoice in TWO dialects: the finalize flow
        # stores the internal UUID, while the admin "link existing invoice"
        # (and IE1-clear) flows store the human-readable invoice number. Accept
        # both, otherwise sold items linked by number stay invisible in the list.
        sold_refs: list[str] = []
        # firm_scope_filter, not {"firm_id": scoped_firm}. IE1 is the owner-wide
        # view (IE1 + NJ + legacy unlabelled), so it must include NJ's invoices
        # here too. Using the raw firm_id meant IE1 could not see an NJ-sold tag
        # at all: invoice NJ/1/INV/0108 was not in sold_refs, so tag 14341 was
        # filtered out of the owner's own list. NJ is unchanged by this, since
        # firm_scope_filter("NJ") is still NJ + unlabelled.
        async for doc in database.db.invoices.find(
            firm_scope_filter(scoped_firm), {"id": 1, "invoice_number": 1}
        ):
            if doc.get("id"):
                sold_refs.append(str(doc["id"]))
            if doc.get("invoice_number"):
                sold_refs.append(str(doc["invoice_number"]))
        query = {"$and": [query, {"$or": [{"invoice_id": None}, {"invoice_id": {"$exists": False}}, {"invoice_id": {"$in": sold_refs}}]}]}

    # Get total count
    total = await database.db.stock_items.count_documents(query)

    # Calculate pagination
    skip = (page - 1) * page_size
    total_pages = (total + page_size - 1) // page_size

    # Get items
    cursor = database.db.stock_items.find(query).sort("entry_date", -1).skip(skip).limit(page_size)
    items = [StockItem(**doc) async for doc in cursor]

    # Sold tags can carry a photo reference whose object was since replaced or
    # purged; the selling bill usually still has a live one.
    items = await _attach_invoice_photos(items, request)

    return StockListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages
    )
@router.get("/filter-options")
async def get_stock_filter_options(
    current_user: dict = Depends(require_stock_view),
):
    """Return catalog values used by the Stock Items filter controls."""
    del current_user
    documents = await database.db.stock_items.find(
        {"deleted_at": None},
        {
            "item_name": 1,
            "category": 1,
            "subcategory": 1,
            "purity": 1,
            "metal": 1,
            "location": 1,
            "supplier_id": 1,
            "supplier_name": 1,
            "batch_id": 1,
            "storage_location_name": 1,
        },
    ).to_list(None)

    def values(field: str) -> list[str]:
        return sorted({
            _clean_required_text(document.get(field))
            for document in documents
            if _clean_required_text(document.get(field))
        }, key=str.casefold)

    suppliers = sorted(
        {
            (
                _clean_required_text(document.get("supplier_id")),
                _clean_required_text(document.get("supplier_name")),
            )
            for document in documents
            if _clean_required_text(document.get("supplier_id"))
        },
        key=lambda pair: (pair[1] or pair[0]).casefold(),
    )
    return {
        "products": values("item_name"),
        "categories": values("category"),
        "subcategories": values("subcategory"),
        "purities": values("purity"),
        "metals": values("metal"),
        "locations": values("location"),
        "batches": values("batch_id"),
        "storage_locations": values("storage_location_name"),
        "suppliers": [{"id": supplier_id, "name": supplier_name or supplier_id} for supplier_id, supplier_name in suppliers],
    }


def _stock_exact_filter(value: Optional[str]) -> Optional[dict]:
    cleaned = _clean_required_text(value)
    if not cleaned:
        return None
    return {"$regex": f"^{re.escape(cleaned)}$", "$options": "i"}


def _stock_date_bound(value: Optional[str], *, end_of_day: bool = False) -> Optional[str]:
    cleaned = _clean_required_text(value)
    if not cleaned:
        return None
    if "T" not in cleaned:
        return f"{cleaned}T{'23:59:59.999999' if end_of_day else '00:00:00'}"
    return cleaned


def _build_stock_list_query(
    *,
    status: Optional[StockStatus] = None,
    product: Optional[str] = None,
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    size: Optional[str] = None,
    purity: Optional[str] = None,
    metal: Optional[str] = None,
    location: Optional[StockLocation] = None,
    batch_id: Optional[str] = None,
    storage_location_name: Optional[str] = None,
    supplier_id: Optional[str] = None,
    tag_workflow: Optional[Literal["pending", "complete"]] = None,
    has_images: Optional[bool] = None,
    has_huid: Optional[bool] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    min_net_weight: Optional[float] = None,
    max_net_weight: Optional[float] = None,
    search: Optional[str] = None,
    set_group_id: Optional[str] = None,
) -> dict:
    """Build the paginated stock query in one place for API and regression tests."""
    query: dict = {"deleted_at": None}
    if set_group_id:
        query["set_group_id"] = set_group_id
    exact_fields = {
        "item_name": product,
        "category": category,
        "subcategory": subcategory,
        "size": size,
        "purity": purity,
        "metal": metal,
        "batch_id": batch_id,
        "storage_location_name": storage_location_name,
        "supplier_id": supplier_id,
    }
    if status:
        query["status"] = status.value
    else:
        # A melted piece is off the shelf (like a sold one): ask for status=melted to see it.
        query["status"] = {"$ne": StockStatus.MELTED.value}
    if location:
        query["location"] = location.value
    for field, value in exact_fields.items():
        exact = _stock_exact_filter(value)
        if exact:
            query[field] = exact

    if tag_workflow == "pending":
        query["tag_workflow_required"] = True
        query["tag_workflow_state"] = {"$nin": ["attached_tallied", "allow_no_tag_sale"]}
        # A sold piece needs no tag work — it already left the shop. Without an
        # explicit status filter, keep sold items out of the tag-work queue.
        if not status:
            query["status"] = {"$nin": [StockStatus.MELTED.value, StockStatus.SOLD.value]}
    elif tag_workflow == "complete":
        query.setdefault("$and", []).append({"$or": [
            {"tag_workflow_state": "attached_tallied"},
            {
                "tag_workflow_required": {"$ne": True},
                "rfid_epc": {"$type": "string", "$ne": ""},
                "rfid_tid": {"$type": "string", "$ne": ""},
            },
        ]})

    if has_images is True:
        query.setdefault("$and", []).append({"$or": [
            {"image_urls.0": {"$exists": True}},
            {"thumbnail_url": {"$type": "string", "$ne": ""}},
        ]})
    elif has_images is False:
        query.setdefault("$and", []).append({"$nor": [
            {"image_urls.0": {"$exists": True}},
            {"thumbnail_url": {"$type": "string", "$ne": ""}},
        ]})

    if has_huid is True:
        query.setdefault("$and", []).append({"huid": {"$nin": [None, ""]}})
    elif has_huid is False:
        query.setdefault("$and", []).append({"$or": [{"huid": None}, {"huid": ""}, {"huid": {"$exists": False}}]})

    if date_from or date_to:
        date_query = {}
        start = _stock_date_bound(date_from)
        end = _stock_date_bound(date_to, end_of_day=True)
        if start:
            date_query["$gte"] = start
        if end:
            date_query["$lte"] = end
        query["entry_date"] = date_query

    if min_net_weight is not None or max_net_weight is not None:
        weight_query = {}
        if min_net_weight is not None:
            weight_query["$gte"] = min_net_weight
        if max_net_weight is not None:
            weight_query["$lte"] = max_net_weight
        query["net_weight_grams"] = weight_query

    if search:
        sanitized_search = sanitize_mongodb_input(search)
        escaped_search = re.escape(str(sanitized_search).strip())
        search_conditions = [
            {field: {"$regex": escaped_search, "$options": "i"}}
            for field in (
                "item_name", "category", "subcategory", "size", "purity", "huid",
                "supplier_name", "batch_id", "storage_location_name",
            )
        ]
        if str(sanitized_search).strip().isdigit():
            search_conditions.append({"tag_number": int(str(sanitized_search).strip())})
        query.setdefault("$and", []).append({"$or": search_conditions})

    return query
@router.get("/summary", response_model=List[StockItemSummary])
async def get_stock_summary(
    request: Request,
    status: Optional[StockStatus] = Query(None),
    limit: int = Query(100, le=500),
    current_user: dict = Depends(require_stock_view)
):
    """Get lightweight stock summary for quick lookups"""
    query = {}
    if status:
        query["status"] = status.value

    cursor = database.db.stock_items.find(query).sort("entry_date", -1).limit(limit)
    items = [StockItemSummary(**doc) async for doc in cursor]
    return items
@router.get("/batches/recent")
async def get_recent_stock_batches(
    limit: int = Query(20, ge=1, le=100),
    current_user: dict = Depends(require_stock_view),
):
    """Return recent mixed-entry batches with useful completion counts."""
    del current_user
    pipeline = [
        {"$match": {
            "deleted_at": None,
            "batch_id": {"$type": "string", "$ne": ""},
        }},
        {"$group": {
            "_id": "$batch_id",
            "item_count": {"$sum": 1},
            "gross_weight_grams": {"$sum": "$gross_weight_grams"},
            "net_weight_grams": {"$sum": "$net_weight_grams"},
            "supplier_names": {"$addToSet": "$supplier_name"},
            "first_entry_at": {"$min": "$entry_date"},
            "last_entry_at": {"$max": "$entry_date"},
            "tag_ready_count": {"$sum": {
                "$cond": [{"$eq": ["$tag_workflow_state", "attached_tallied"]}, 1, 0]
            }},
            "print_pending_count": {"$sum": {
                "$cond": [{"$eq": ["$tag_workflow_state", "product_added"]}, 1, 0]
            }},
            "print_recommended_count": {"$sum": {
                "$cond": [{"$eq": ["$tag_print_recommended", True]}, 1, 0]
            }},
            "no_tag_count": {"$sum": {
                "$cond": [{"$eq": ["$tag_print_intent", "no_tag"]}, 1, 0]
            }},
            "missing_photo_count": {"$sum": {
                "$cond": [{"$or": [
                    {"$eq": [{"$size": {"$ifNull": ["$image_urls", []]}}, 0]},
                    {"$eq": [{"$ifNull": ["$supplier_tag_image_url", ""]}, ""]},
                ]}, 1, 0]
            }},
        }},
        {"$sort": {"last_entry_at": -1}},
        {"$limit": limit},
    ]
    rows = await database.db.stock_items.aggregate(pipeline).to_list(limit)
    return [
        {
            "batch_id": row.pop("_id"),
            **row,
            "supplier_names": [name for name in row.get("supplier_names", []) if name],
        }
        for row in rows
    ]
@router.get("/batches/{batch_id}", response_model=StockListResponse)
async def get_stock_batch(
    batch_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(require_stock_view),
):
    """Return one batch in its original tag-number order."""
    del current_user
    normalized_batch_id = _clean_required_text(batch_id)
    if not normalized_batch_id or len(normalized_batch_id) > 80:
        raise HTTPException(status_code=400, detail="Invalid batch id")
    query = {"deleted_at": None, "batch_id": normalized_batch_id}
    total = await database.db.stock_items.count_documents(query)
    if not total:
        raise HTTPException(status_code=404, detail="Stock batch not found")
    skip = (page - 1) * page_size
    cursor = (
        database.db.stock_items.find(query)
        .sort("tag_number", 1)
        .skip(skip)
        .limit(page_size)
    )
    items = [StockItem(**await _hide_ie1_sale_in_nj(doc, request)) async for doc in cursor]
    batch = await database.db.stock_batches.find_one({"batch_id": normalized_batch_id})
    return StockListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=(total + page_size - 1) // page_size,
        batch=_public_mongo_document(batch) if batch else None,
    )
@router.put("/batches/{batch_id}")
async def update_stock_batch_receiving(
    batch_id: str,
    payload: StockBatchUpdate,
    request: Request,
    current_user: dict = Depends(require_stock_create),
):
    """Persist receiving reconciliation after idempotent row creation."""
    normalized_batch_id = _clean_required_text(batch_id)
    if not normalized_batch_id or len(normalized_batch_id) > 80:
        raise HTTPException(status_code=400, detail="Invalid batch id")

    items = await (
        database.db.stock_items.find({"deleted_at": None, "batch_id": normalized_batch_id})
        .sort("tag_number", 1)
        .limit(500)
        .to_list(500)
    )
    if not items:
        raise HTTPException(status_code=404, detail="Stock batch not found")

    actual_gross = round(sum(float(item.get("gross_weight_grams") or 0) for item in items), 3)
    declared_gross = payload.declared_gross_weight_grams
    difference = round(actual_gross - declared_gross, 3) if declared_gross is not None else None
    item_count_difference = (
        len(items) - payload.expected_item_count
        if payload.expected_item_count is not None
        else None
    )
    discrepancy_reason = _clean_required_text(payload.discrepancy_reason) or None
    if (
        (difference is not None and abs(difference) >= 0.0005)
        or (item_count_difference is not None and item_count_difference != 0)
    ) and not discrepancy_reason:
        raise HTTPException(
            status_code=422,
            detail="Batch gross weight or item count differs; record a discrepancy reason",
        )

    now = get_ist_now_isoformat()
    batch_document = {
        "batch_id": normalized_batch_id,
        "supplier_id": items[0].get("supplier_id"),
        "supplier_name": items[0].get("supplier_name"),
        "supplier_batch": items[0].get("supplier_batch"),
        "po_number": items[0].get("po_number"),
        "declared_gross_weight_grams": declared_gross,
        "entered_gross_weight_grams": actual_gross,
        "gross_difference_grams": difference,
        "discrepancy_reason": discrepancy_reason,
        "expected_item_count": payload.expected_item_count,
        "saved_item_count": len(items),
        "item_count_difference": item_count_difference,
        "print_rule_version": TAG_PRINT_RULE_VERSION,
        "print_threshold_grams": DEFAULT_TAG_PRINT_THRESHOLD_GRAMS,
        "print_recommended_count": sum(bool(item.get("tag_print_recommended")) for item in items),
        "print_now_count": sum(item.get("tag_print_intent") == "print_now" for item in items),
        "print_later_count": sum(item.get("tag_print_intent") == "print_later" for item in items),
        "no_tag_count": sum(item.get("tag_print_intent") == "no_tag" for item in items),
        "updated_at": now,
        "updated_by": current_user["username"],
    }
    await database.db.stock_batches.update_one(
        {"batch_id": normalized_batch_id},
        {
            "$set": batch_document,
            "$setOnInsert": {"created_at": now, "created_by": current_user["username"]},
        },
        upsert=True,
    )
    await create_audit_log(
        action="stock_batch_reconciled",
        resource_type="stock_batch",
        resource_id=normalized_batch_id,
        user=current_user,
        details={
            "saved_item_count": len(items),
            "declared_gross_weight_grams": declared_gross,
            "entered_gross_weight_grams": actual_gross,
            "gross_difference_grams": difference,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return batch_document
@router.post("/rfid/scan", response_model=RfidScanResponse)
async def scan_rfid_tags(
    scan: RfidScanRequest,
    request: Request,
    current_user: dict = Depends(require_stock_rfid),
):
    """Classify scanned EPCs without mutating any stock item."""
    del request
    if any(tag_number < 0 or tag_number > MAX_RFID_TAG_NUMBER for tag_number in scan.expected_tag_numbers):
        raise HTTPException(status_code=400, detail="Expected tag number is outside the supported RFID range")
    invalid = []
    duplicate_epcs = []
    valid_epcs = []
    seen_epcs = set()

    normalized_tid_by_epc = {}
    for raw_epc, tid in scan.tid_by_epc.items():
        try:
            normalized_tid = normalize_tid(tid)
            if normalized_tid:
                normalized_tid_by_epc[normalize_epc(raw_epc)] = normalized_tid
        except ValueError:
            continue

    for raw_epc in scan.epcs:
        try:
            epc = normalize_epc(raw_epc)
        except ValueError as exc:
            invalid.append({"epc": str(raw_epc), "reason": str(exc)})
            continue
        if epc in seen_epcs:
            if epc not in duplicate_epcs:
                duplicate_epcs.append(epc)
            continue
        seen_epcs.add(epc)
        valid_epcs.append(epc)

    decoded_by_epc = {epc: epc_to_tag_number(epc) for epc in valid_epcs}
    decoded_tags = [
        tag_number
        for tag_number in set(decoded_by_epc.values())
        if tag_number <= MAX_MONGO_TAG_NUMBER
    ]
    cursor = database.db.stock_items.find({"tag_number": {"$in": decoded_tags}})
    items_by_tag = {doc["tag_number"]: doc async for doc in cursor}

    expected_tags = set(scan.expected_tag_numbers)
    matched_expected_tags = set()
    certified_expected_tags = set()
    present = []
    unexpected = []
    for epc in valid_epcs:
        tag_number = decoded_by_epc[epc]
        item = items_by_tag.get(tag_number)
        if not item:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": (
                    tag_number if tag_number <= MAX_MONGO_TAG_NUMBER else None
                ),
                "reason": (
                    "Decoded tag number is outside the ERP database range"
                    if tag_number > MAX_MONGO_TAG_NUMBER
                    else "No stock item matches the decoded tag number"
                ),
            })
            continue
        if expected_tags and tag_number not in expected_tags:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "Scanned EPC was not expected in this verification",
            })
            continue

        scanned_tid = normalized_tid_by_epc.get(epc)
        try:
            stored_tid = normalize_tid(item.get("rfid_tid")) or ""
        except ValueError:
            stored_tid = ""
        if stored_tid and scanned_tid and stored_tid != scanned_tid:
            reprint = await database.db.print_jobs.find_one(
                {
                    "tag_number": tag_number,
                    "status": "printed",
                    "force_reprint": True,
                    "created_at": {"$gte": item.get("rfid_encoded_at") or ""},
                },
                sort=[("created_at", -1)],
            )
            if not reprint:
                unexpected.append({
                    "epc": epc,
                    "decoded_tag_number": tag_number,
                    "reason": "Scanned TID does not match the TID stored for this item",
                })
                continue

        present.append(StockItem(**item))
        if tag_number in expected_tags:
            matched_expected_tags.add(tag_number)
            # EPC encodes the ERP tag number, so it cannot certify which physical chip was
            # scanned. Only a non-empty, validated TID may produce an attach verification proof.
            if scanned_tid:
                certified_expected_tags.add(tag_number)

    missing = [
        {"tag_number": tag_number, "expected_epc": tag_number_to_epc(tag_number)}
        for tag_number in sorted(expected_tags - matched_expected_tags)
    ]
    verification_tokens = {}
    if certified_expected_tags:
        now_utc = datetime.now(timezone.utc)
        proof_documents = []
        for tag_number in certified_expected_tags:
            epc = tag_number_to_epc(tag_number)
            token = secrets.token_urlsafe(32)
            verification_tokens[str(tag_number)] = token
            proof_documents.append({
                "id": token,
                "tag_number": tag_number,
                "rfid_epc": epc,
                "rfid_tid": normalized_tid_by_epc[epc],
                "username": current_user["username"],
                "created_at": now_utc,
                "expires_at": now_utc + timedelta(minutes=5),
            })
        await database.db.rfid_scan_proofs.insert_many(proof_documents)
    return {
        "present": present,
        "missing": missing,
        "unexpected": unexpected,
        "invalid": invalid,
        "duplicate_epcs": duplicate_epcs,
        "verification_tokens": verification_tokens,
    }
@router.patch("/rfid/bulk")
async def bulk_verify_and_save_rfid(
    payload: BulkRfidVerifyRequest,
    request: Request,
    current_user: dict = Depends(require_stock_rfid),
):
    """Verify a mixed batch item-by-item, preserving successful partial work."""
    verified = []
    failed = []
    seen_tags = set()
    for scanned_item in payload.items:
        if scanned_item.tag_number in seen_tags:
            failed.append({
                "tag_number": scanned_item.tag_number,
                "detail": "Tag number was repeated in this request",
            })
            continue
        seen_tags.add(scanned_item.tag_number)
        try:
            result = await verify_and_save_rfid(
                scanned_item.tag_number,
                RfidVerifyRequest(
                    rfid_epc=scanned_item.rfid_epc,
                    verification_token=scanned_item.verification_token,
                    rfid_tid=scanned_item.rfid_tid,
                    source=payload.source,
                ),
                request=request,
                current_user=current_user,
            )
            verified.append(result)
        except HTTPException as exc:
            failed.append({
                "tag_number": scanned_item.tag_number,
                "detail": str(exc.detail),
            })
    return {"verified": verified, "failed": failed}
@router.patch("/location/bulk")
async def assign_stock_storage_location_bulk(
    payload: BulkLocationAssignRequest,
    request: Request,
    current_user: dict = Depends(require_stock_rfid),
):
    """Name a tray/box only when each scanned EPC and TID matches stored RFID."""
    location_name = _clean_required_text(payload.location_name)
    if not location_name:
        raise HTTPException(status_code=422, detail="Tray or box name is required")

    supplied_tids: Dict[str, str] = {}
    for raw_epc, raw_tid in payload.tid_by_epc.items():
        try:
            supplied_tids[normalize_epc(raw_epc)] = normalize_tid(raw_tid, required=True)
        except ValueError:
            continue

    normalized_epcs = []
    rejected = []
    seen_epcs = set()
    for raw_epc in payload.epcs:
        try:
            epc = normalize_epc(raw_epc)
        except ValueError as exc:
            rejected.append({"epc": str(raw_epc), "tag_number": None, "detail": str(exc)})
            continue
        if epc in seen_epcs:
            rejected.append({
                "epc": epc,
                "tag_number": epc_to_tag_number(epc) if epc_to_tag_number(epc) <= MAX_MONGO_TAG_NUMBER else None,
                "detail": "RFID tag was scanned more than once",
            })
            continue
        seen_epcs.add(epc)
        normalized_epcs.append(epc)

    cursor = database.db.stock_items.find({"rfid_epc": {"$in": normalized_epcs}})
    items_by_epc = {}
    async for item in cursor:
        try:
            items_by_epc[normalize_epc(item.get("rfid_epc"))] = item
        except ValueError:
            continue

    assigned = []
    now = get_ist_now_isoformat()
    for epc in normalized_epcs:
        decoded_tag = epc_to_tag_number(epc)
        public_tag = decoded_tag if decoded_tag <= MAX_MONGO_TAG_NUMBER else None
        scanned_tid = supplied_tids.get(epc)
        if not scanned_tid:
            rejected.append({
                "epc": epc,
                "tag_number": public_tag,
                "detail": "A valid TID scan is required",
            })
            continue
        item = items_by_epc.get(epc)
        if not item:
            rejected.append({
                "epc": epc,
                "tag_number": public_tag,
                "detail": "No verified stock item has this EPC",
            })
            continue
        try:
            stored_tid = normalize_tid(item.get("rfid_tid"), required=True)
        except ValueError:
            rejected.append({
                "epc": epc,
                "tag_number": item.get("tag_number"),
                "detail": "This stock item has no valid stored TID",
            })
            continue
        if scanned_tid != stored_tid:
            rejected.append({
                "epc": epc,
                "tag_number": item.get("tag_number"),
                "detail": "Scanned TID does not match this stock item",
            })
            continue
        unavailable_reason = _stock_item_unavailable_reason(item)
        if unavailable_reason:
            rejected.append({
                "epc": epc,
                "tag_number": item.get("tag_number"),
                "detail": unavailable_reason,
            })
            continue

        old_location = _clean_required_text(item.get("storage_location_name")) or None
        if old_location == location_name:
            assigned.append(StockItem(**item))
            continue

        updated = await database.db.stock_items.find_one_and_update(
            {
                "tag_number": item["tag_number"],
                "rfid_epc": epc,
                "rfid_tid": stored_tid,
                "deleted_at": None,
                "invoice_id": None,
                "status": {"$nin": [StockStatus.SOLD.value, StockStatus.MELTED.value]},
            },
            {
                "$set": {
                    "storage_location_name": location_name,
                    "storage_location_updated_at": now,
                    "storage_location_updated_by": current_user["username"],
                    "last_modified": now,
                    "modified_by": current_user["username"],
                },
                "$push": {"storage_location_history": {
                    "from": old_location,
                    "to": location_name,
                    "changed_at": now,
                    "changed_by": current_user["username"],
                    "source": "utouch2_bulk_scan",
                }},
            },
            return_document=ReturnDocument.AFTER,
        )
        if not updated:
            rejected.append({
                "epc": epc,
                "tag_number": item.get("tag_number"),
                "detail": "Stock item changed before the location could be saved",
            })
            continue
        assigned.append(StockItem(**updated))

    if assigned:
        await create_audit_log(
            action="stock_storage_location_bulk_assign",
            resource_type="stock_item",
            user=current_user,
            details={
                "location_name": location_name,
                "tag_numbers_assigned": [item.tag_number for item in assigned],
                "tag_numbers_rejected": [r.get("tag_number") for r in rejected if r.get("tag_number")],
                "total_scanned": len(normalized_epcs),
                "rejected_count": len(rejected),
            },
            ip_address=request.client.host if request.client else "unknown",
        )
    return {
        "location_name": location_name,
        "assigned": assigned,
        "rejected": rejected,
    }
@router.post("/print-queue")
async def queue_rfid_print_job(
    payload: PrintQueueRequest,
    request: Request,
    current_user: dict = Depends(require_stock_print),
):
    """Freeze one RFID label payload into the TH340R print queue."""
    # Check if print mode is enabled
    print_setting = await database.db.settings.find_one({"key": "print_mode_enabled"})
    print_enabled = print_setting.get("value", True) if print_setting else True
    if not print_enabled:
        return {
            "skipped": True,
            "print_mode_disabled": True,
            "message": "Print mode is disabled. Tag printing skipped.",
        }

    item = await database.db.stock_items.find_one({"tag_number": payload.tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {payload.tag_number}")
    unavailable_reason = _stock_item_unavailable_reason(item)
    if unavailable_reason:
        raise HTTPException(status_code=400, detail=unavailable_reason)

    reason = str(payload.reason or "").strip()
    if payload.force_reprint and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only an admin can approve an RFID reprint")
    if item.get("rfid_epc") and (not payload.force_reprint or not reason):
        raise HTTPException(
            status_code=400,
            detail="RFID is already encoded; force_reprint and a reason are required",
        )
    stale_cutoff = (get_ist_now() - timedelta(minutes=5)).isoformat()
    stale_job = await database.db.print_jobs.find_one_and_update(
        {
            "type": "stock_rfid_tag",
            "tag_number": payload.tag_number,
            "status": "printing",
            "active": True,
            "claimed_at": {"$lt": stale_cutoff},
        },
        {"$set": {
            "status": "unknown",
            "active": False,
            "unknown_at": get_ist_now_isoformat(),
            "error": "Print bridge claim expired before a terminal status was recorded",
        }},
        return_document=ReturnDocument.AFTER,
    )
    if stale_job:
        await _sync_print_job_to_stock(stale_job, current_user["username"])
        await create_audit_log(
            action="stock_rfid_print_unknown",
            resource_type="stock_item",
            resource_id=str(payload.tag_number),
            user=current_user,
            details={"job_id": stale_job["id"], "reason": stale_job["error"]},
            ip_address=request.client.host if request.client else "unknown",
        )
    uncertain_job = await database.db.print_jobs.find_one(
        {
            "type": "stock_rfid_tag",
            "tag_number": payload.tag_number,
            "status": "unknown",
            "reconciled_at": None,
        },
        sort=[("created_at", -1)],
    )
    if uncertain_job and (not payload.force_reprint or not reason):
        raise HTTPException(
            status_code=409,
            detail="Previous printer delivery is uncertain; force_reprint and a reason are required",
        )
    printed_job = await database.db.print_jobs.find_one(
        {"type": "stock_rfid_tag", "tag_number": payload.tag_number, "status": "printed"},
        sort=[("created_at", -1)],
    )
    if printed_job and (not payload.force_reprint or not reason):
        raise HTTPException(
            status_code=409,
            detail="An RFID label was already printed; force_reprint and a reason are required",
        )

    existing = await database.db.print_jobs.find_one(
        {
            "type": "stock_rfid_tag",
            "tag_number": payload.tag_number,
            "active": True,
        },
        sort=[("created_at", 1)],
    )
    if existing:
        await _sync_print_job_to_stock(existing, current_user["username"])
        return {"job": _public_mongo_document(existing), "already_queued": True}

    profile = await label_profiles.get_profile(payload.profile)
    tspl, epc = build_rfid_tspl(item, profile=profile)
    queue_meta = _PRINT_QUEUE_META.get() or {}
    now = queue_meta.get("created_at") or get_ist_now_isoformat()
    job = {
        "id": str(uuid.uuid4()),
        "type": "stock_rfid_tag",
        "tag_number": payload.tag_number,
        "stock_item_id": str(item.get("id") or payload.tag_number),
        "printer": RFID_PRINTER_NAME,
        "command_language": "TSPL",
        "label_profile": profile["profile"],
        "tspl": tspl,
        "rfid_epc": epc,
        "tag_print_reason": (
            item.get("tag_print_reason")
            if item.get("tag_print_intent") != "no_tag"
            else "manual"
        ),
        "copies": 1,
        "status": "queued",
        "active": True,
        "attempts": 0,
        "created_at": now,
        "created_by": current_user["username"],
        "claimed_at": None,
        "claimed_by": None,
        "printed_at": None,
        "error": None,
        "force_reprint": payload.force_reprint,
        "reprint_reason": reason or None,
        "resolves_unknown_job_id": uncertain_job["id"] if uncertain_job else None,
        "queue_group_id": queue_meta.get("group_id") or f"single:{uuid.uuid4()}",
        "queue_sequence": int(queue_meta.get("sequence") or 0),
    }
    try:
        await database.db.print_jobs.insert_one(dict(job))
    except DuplicateKeyError:
        existing = await database.db.print_jobs.find_one({
            "type": "stock_rfid_tag",
            "tag_number": payload.tag_number,
            "active": True,
        })
        if existing:
            await _sync_print_job_to_stock(existing, current_user["username"])
            return {"job": _public_mongo_document(existing), "already_queued": True}
        raise HTTPException(status_code=409, detail="An RFID print job was queued concurrently")
    await _sync_print_job_to_stock(job, current_user["username"])
    await create_audit_log(
        action="stock_rfid_print_queued",
        resource_type="stock_item",
        resource_id=str(payload.tag_number),
        user=current_user,
        details={
            "tag_number": payload.tag_number,
            "job_id": job["id"],
            "rfid_epc": epc,
            "force_reprint": payload.force_reprint,
            "reason": reason or None,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"job": job, "already_queued": False}
@router.post("/print-queue/bulk")
async def queue_rfid_print_jobs_bulk(
    payload: BulkPrintQueueRequest,
    request: Request,
    current_user: dict = Depends(require_stock_print),
):
    """Queue labels in the exact order selected, without losing partial success."""
    queued = []
    failed = []
    seen_tags = set()
    group_id = f"bulk:{uuid.uuid4()}"
    group_created_at = get_ist_now_isoformat()
    for sequence, tag_number in enumerate(payload.tag_numbers, start=1):
        if tag_number in seen_tags:
            failed.append({"tag_number": tag_number, "detail": "Tag number was repeated"})
            continue
        seen_tags.add(tag_number)
        token = _PRINT_QUEUE_META.set({
            "group_id": group_id,
            "created_at": group_created_at,
            "sequence": sequence,
        })
        try:
            try:
                result = await queue_rfid_print_job(
                    PrintQueueRequest(tag_number=tag_number),
                    request=request,
                    current_user=current_user,
                )
                queued.append(result)
            except HTTPException as exc:
                failed.append({"tag_number": tag_number, "detail": str(exc.detail)})
        finally:
            _PRINT_QUEUE_META.reset(token)
    return {"queued": queued, "failed": failed}
@router.post("/print-queue/next")
async def claim_next_rfid_print_job(
    request: Request,
    printer: str = Query(RFID_PRINTER_NAME),
    bridge_id: str = Query(..., min_length=1, max_length=80),
    current_user: dict = Depends(require_stock_print),
):
    """Atomically claim the oldest queued job for one printer bridge."""
    if printer not in RFID_PRINTER_ALIASES:
        raise HTTPException(status_code=400, detail="Unsupported printer")
    normalized_bridge_id = str(bridge_id).strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", normalized_bridge_id):
        raise HTTPException(status_code=400, detail="Invalid bridge_id")

    # Pre-sweep: bulk-cancel queued jobs for deleted/unavailable stock before
    # entering the per-job retry loop.  Without this, each deleted-stock job
    # costs one full loop iteration, exhausting the 20-retry budget during
    # busy entry periods and returning HTTP 503 to the printer bridge.
    queued_jobs_preview = await database.db.print_jobs.find(
        {"status": "queued", "active": True, "type": "stock_rfid_tag"},
        {"tag_number": 1, "_id": 0},
    ).limit(100).to_list(100)
    if queued_jobs_preview:
        preview_tags = [j["tag_number"] for j in queued_jobs_preview if j.get("tag_number")]
        deleted_tags_cursor = database.db.stock_items.find(
            {"tag_number": {"$in": preview_tags}, "deleted_at": {"$ne": None}},
            {"tag_number": 1, "_id": 0},
        )
        deleted_tag_numbers = [d["tag_number"] async for d in deleted_tags_cursor]
        if deleted_tag_numbers:
            await database.db.print_jobs.update_many(
                {
                    "tag_number": {"$in": deleted_tag_numbers},
                    "status": "queued",
                    "active": True,
                },
                {
                    "$set": {
                        "status": "cancelled",
                        "active": False,
                        "error": "Stock item deleted",
                        "updated_at": get_ist_now_isoformat(),
                    }
                },
            )

    for _ in range(20):
        now = get_ist_now_isoformat()
        job = await database.db.print_jobs.find_one_and_update(
            {
                "status": "queued",
                "active": True,
                "printer": {"$in": list(RFID_PRINTER_ALIASES)},
                "type": "stock_rfid_tag",
            },
            {
                "$set": {
                    "status": "printing",
                    "claimed_at": now,
                    "claimed_by": normalized_bridge_id,
                },
                "$inc": {"attempts": 1},
            },
            sort=[("created_at", 1), ("queue_group_id", 1), ("queue_sequence", 1)],
            return_document=ReturnDocument.AFTER,
        )
        if not job:
            return {"job": None}

        item = await database.db.stock_items.find_one({"tag_number": job["tag_number"]})
        unavailable_reason = "Stock item no longer exists"
        if item:
            unavailable_reason = _stock_item_unavailable_reason(item)
        if not unavailable_reason:
            await _sync_print_job_to_stock(job, current_user["username"])
            return {"job": _public_mongo_document(job)}

        await database.db.print_jobs.update_one(
            {"id": job["id"], "status": "printing"},
            {"$set": {
                "status": "cancelled",
                "active": False,
                "error": unavailable_reason,
                "updated_at": now,
            }},
        )
        await create_audit_log(
            action="stock_rfid_print_cancelled",
            resource_type="stock_item",
            resource_id=str(job["tag_number"]),
            user=current_user,
            details={"job_id": job["id"], "reason": unavailable_reason},
            ip_address=request.client.host if request.client else "unknown",
        )

    raise HTTPException(status_code=503, detail="Too many stale RFID print jobs; retry")
@router.patch("/print-queue/{job_id}")
async def update_rfid_print_job_status(
    job_id: str,
    payload: PrintJobStatusUpdate,
    request: Request,
    current_user: dict = Depends(require_stock_print),
):
    """Finish a claimed print job and synchronize the stock tag workflow."""
    now = get_ist_now_isoformat()
    update_fields = {"status": payload.status, "active": False, "updated_at": now}
    if payload.status == "printed":
        update_fields.update({"printed_at": now, "error": None})
    else:
        error = sanitize_tspl_text(payload.error or "Unknown printer error", 300).strip()
        timestamp_field = "failed_at" if payload.status == "failed" else "unknown_at"
        update_fields.update({"error": error, timestamp_field: now})

    job = await database.db.print_jobs.find_one_and_update(
        {"id": job_id, "status": "printing"},
        {"$set": update_fields},
        return_document=ReturnDocument.AFTER,
    )
    if not job:
        existing = await database.db.print_jobs.find_one({"id": job_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Print job not found")
        if existing.get("status") == payload.status:
            await _sync_print_job_to_stock(existing, current_user["username"])
            return {"job": _public_mongo_document(existing)}
        raise HTTPException(status_code=409, detail="Print job is not in printing state")

    if payload.status == "printed" and job.get("resolves_unknown_job_id"):
        await database.db.print_jobs.update_one(
            {"id": job["resolves_unknown_job_id"], "status": "unknown", "reconciled_at": None},
            {"$set": {
                "reconciled_at": now,
                "reconciled_by_job_id": job_id,
            }},
        )

    await _sync_print_job_to_stock(job, current_user["username"])

    await create_audit_log(
        action={
            "printed": "stock_rfid_printed",
            "failed": "stock_rfid_print_failed",
            "unknown": "stock_rfid_print_unknown",
        }[payload.status],
        resource_type="stock_item",
        resource_id=str(job["tag_number"]),
        user=current_user,
        details={
            "tag_number": job["tag_number"],
            "job_id": job_id,
            "bridge_id": job.get("claimed_by"),
            "error": update_fields.get("error"),
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"job": _public_mongo_document(job)}
@router.get("/{tag_number}/tspl")
async def get_label_tspl(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_print),
):
    """Generate a TH340R label payload containing the deterministic RFID EPC."""
    del request, current_user
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    unavailable_reason = _stock_item_unavailable_reason(item)
    if unavailable_reason:
        raise HTTPException(status_code=400, detail=unavailable_reason)
    profile = await label_profiles.get_profile()
    tspl, epc = build_rfid_tspl(item, profile=profile)
    return {
        "tag_number": tag_number,
        "rfid_epc": epc,
        "tspl": tspl,
        "label_profile": profile["profile"],
        "label_size_mm": {
            "width": (profile.get("tspl", {}).get("size_mm") or [103.0, 36.0])[0],
            "height": (profile.get("tspl", {}).get("size_mm") or [103.0, 36.0])[1],
        },
        "printer": "TSC TH340R",
        "verify_required": True,
    }
@router.patch("/{tag_number}/rfid", response_model=StockItem)
async def verify_and_save_rfid(
    tag_number: int,
    payload: RfidVerifyRequest,
    request: Request,
    current_user: dict = Depends(require_stock_rfid),
):
    """Save RFID identity only after an exact scan-back verification."""
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    unavailable_reason = _stock_item_unavailable_reason(item)
    if unavailable_reason:
        raise HTTPException(status_code=400, detail=unavailable_reason)

    try:
        submitted_epc = normalize_epc(payload.rfid_epc)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    expected_epc = tag_number_to_epc(tag_number)
    if submitted_epc != expected_epc:
        raise HTTPException(
            status_code=400,
            detail=f"RFID EPC does not match expected EPC for tag {tag_number}",
        )

    try:
        tid = normalize_tid(payload.rfid_tid, required=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        stored_epc = normalize_epc(item.get("rfid_epc")) if item.get("rfid_epc") else ""
        stored_tid = normalize_tid(item.get("rfid_tid")) or ""
    except ValueError:
        raise HTTPException(
            status_code=409,
            detail="Stored RFID identity is invalid; repair the stock record before verification",
        )

    if item.get("tag_workflow_state") == "attached_tallied":
        if stored_epc == expected_epc and stored_tid == tid:
            return StockItem(**await _hide_ie1_sale_in_nj(item, request))
        raise HTTPException(
            status_code=409,
            detail="This product is already linked to a different RFID chip",
        )

    if item.get("tag_workflow_required"):
        if item.get("tag_workflow_state") not in ("tag_printed", "allow_no_tag_sale"):
            raise HTTPException(
                status_code=409,
                detail="Wait for the printer to confirm the tag, then attach it to the product before scanning",
            )
    if stored_tid and tid and stored_tid != tid:
        reprint = await database.db.print_jobs.find_one(
            {
                "tag_number": tag_number,
                "status": "printed",
                "force_reprint": True,
                "created_at": {"$gte": item.get("rfid_encoded_at") or ""},
            },
            sort=[("created_at", -1)],
        )
        if not reprint:
            raise HTTPException(
                status_code=409,
                detail="Scanned TID differs from the stored tag; a reasoned reprint is required",
            )

    proof_filter = {
        "id": payload.verification_token,
        "tag_number": tag_number,
        "rfid_epc": expected_epc,
        "rfid_tid": tid,
        "username": current_user["username"],
        "consumed_at": None,
        "expires_at": {"$gt": datetime.now(timezone.utc)},
    }
    proof_claimed_at = datetime.now(timezone.utc)
    proof = await database.db.rfid_scan_proofs.find_one_and_update(
        proof_filter,
        {"$set": {"consumed_at": proof_claimed_at}},
        return_document=ReturnDocument.AFTER,
    )
    if not proof:
        raise HTTPException(
            status_code=400,
            detail="RFID scan proof is missing, expired, already used, or does not match",
        )

    now = get_ist_now_isoformat()
    update_fields = {
        "rfid_epc": expected_epc,
        "rfid_encoded_at": now,
        "tag_workflow_state": "attached_tallied",
        "tag_verified_at": now,
        "last_modified": now,
        "modified_by": current_user["username"],
    }
    update_fields["rfid_tid"] = tid
    # A physical tag is now attached, so any earlier admin no-tag-sale override
    # is moot. Clear it so the audit trail reflects only live overrides.
    update_fields["tag_no_tag_sale_allowed_at"] = None
    update_fields["tag_no_tag_sale_allowed_by"] = None

    # Auto-advance status to in_stock when RFID is verified and the item already has
    # a BIS hallmark stamp (stamped_no_huid or huid_done). Items still pending their
    # first hallmarking trip stay at pending_hallmark — they are not yet sellable.
    # This also makes the item visible to Find Tag and whole-shop tally (both require
    # status=in_stock). Items with no hallmark_state field (legacy) stay unchanged.
    hallmark_state = item.get("hallmark_state")
    if (
        hallmark_state in ("stamped_no_huid", "huid_done")
        and item.get("status") == StockStatus.PENDING_HALLMARK.value
    ):
        update_fields["status"] = StockStatus.IN_STOCK.value

    try:
        updated_item = await database.db.stock_items.find_one_and_update(
            {
                "tag_number": tag_number,
                "deleted_at": None,
                "invoice_id": None,
                "status": {"$nin": [StockStatus.SOLD.value, StockStatus.MELTED.value]},
            },
            {"$set": update_fields},
            return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError as exc:
        await database.db.rfid_scan_proofs.update_one(
            {"id": payload.verification_token, "consumed_at": proof_claimed_at},
            {"$unset": {"consumed_at": ""}},
        )
        raise HTTPException(status_code=409, detail="RFID EPC or TID is already assigned") from exc
    except Exception:
        await database.db.rfid_scan_proofs.update_one(
            {"id": payload.verification_token, "consumed_at": proof_claimed_at},
            {"$unset": {"consumed_at": ""}},
        )
        raise
    if not updated_item:
        await database.db.rfid_scan_proofs.update_one(
            {"id": payload.verification_token, "consumed_at": proof_claimed_at},
            {"$unset": {"consumed_at": ""}},
        )
        raise HTTPException(status_code=409, detail="Stock item changed and is no longer eligible for RFID")

    try:
        await database.db.rfid_scan_proofs.delete_one({
            "id": payload.verification_token,
            "consumed_at": proof_claimed_at,
        })
    except Exception as exc:
        logging.warning("RFID proof cleanup failed after successful verification: %s", exc)

    await create_audit_log(
        action="stock_rfid_encoded",
        resource_type="stock_item",
        resource_id=str(tag_number),
        user=current_user,
        details={
            "tag_number": tag_number,
            "rfid_epc": expected_epc,
            "rfid_tid_recorded": bool(tid),
            "verification_source": payload.source,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return StockItem(**await _hide_ie1_sale_in_nj(updated_item, request))
@router.get("/pos-search", response_model=List[StockItem])
async def search_pos_ready_untagged_stock(
    q: str = Query(..., min_length=2, max_length=80),
    limit: int = Query(12, ge=1, le=30),
    current_user: dict = Depends(require_stock_view),
):
    """Search intentionally untagged, POS-ready stock by product or supplier evidence."""
    del current_user
    text = q.strip()
    escaped = re.escape(text)
    options: list[dict] = [
        {"item_name": {"$regex": escaped, "$options": "i"}},
        {"category": {"$regex": escaped, "$options": "i"}},
        {"supplier_name": {"$regex": escaped, "$options": "i"}},
        {"supplier_batch": {"$regex": escaped, "$options": "i"}},
        {"batch_id": {"$regex": escaped, "$options": "i"}},
    ]
    try:
        numeric = float(text)
        options.extend([
            {"gross_weight_grams": {"$gte": numeric - 0.001, "$lte": numeric + 0.001}},
            {"net_weight_grams": {"$gte": numeric - 0.001, "$lte": numeric + 0.001}},
        ])
        if numeric.is_integer():
            options.append({"tag_number": int(numeric)})
    except ValueError:
        pass

    query = {
        "deleted_at": None,
        "invoice_id": None,
        "status": StockStatus.IN_STOCK.value,
        "tag_workflow_required": {"$ne": True},
        "tag_print_intent": "no_tag",
        "$or": options,
    }
    cursor = database.db.stock_items.find(query).sort("entry_date", -1).limit(limit)
    return [StockItem(**item) async for item in cursor]
@router.get("/pos/{tag_number}", response_model=StockItem)
async def get_pos_ready_stock_item(
    tag_number: int,
    current_user: dict = Depends(require_stock_view),
):
    """Return a tag only when it is currently eligible to be sold in POS."""
    del current_user
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    unavailable_reason = _stock_item_pos_unavailable_reason(item)
    if unavailable_reason:
        raise HTTPException(status_code=409, detail=unavailable_reason)
    return StockItem(**item)


@router.post("/{tag_number}/no-tag-sale", response_model=StockItem)
async def allow_no_tag_sale(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    """Admin override: sell this piece in POS without attaching an RFID tag.

    Marks the item's workflow as allow_no_tag_sale so staff can bill it in NJ
    or IE1 while the physical tag is still pending. The override is
    audit-logged and cleared automatically the moment the tag is attached,
    reprinted, or queued for printing.
    """
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only an admin can allow a POS sale without the RFID tag")
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    if item.get("deleted_at"):
        raise HTTPException(status_code=409, detail="Deleted stock cannot be sold")
    if item.get("invoice_id") or item.get("status") == StockStatus.SOLD.value:
        raise HTTPException(status_code=409, detail="This stock tag is already sold or invoiced")
    if item.get("tag_workflow_state") == "attached_tallied":
        raise HTTPException(status_code=409, detail="This product already has its RFID tag attached; no override needed")
    now = get_ist_now_isoformat()
    # Atomic re-check at write time: an invoice claim or tag attachment that
    # lands between validation and this write must win over the override.
    updated = await database.db.stock_items.find_one_and_update(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": [StockStatus.SOLD.value, StockStatus.MELTED.value]},
            "tag_workflow_state": {"$ne": "attached_tallied"},
        },
        {"$set": {
            "tag_workflow_state": "allow_no_tag_sale",
            "tag_workflow_required": True,
            "tag_no_tag_sale_allowed_at": now,
            "tag_no_tag_sale_allowed_by": current_user["username"],
            "last_modified": now,
            "modified_by": current_user["username"],
        }},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(
            status_code=409,
            detail="Stock item changed while allowing the sale — refresh and retry",
        )
    await create_audit_log(
        action="stock_allow_no_tag_sale",
        resource_type="stock_item",
        resource_id=str(tag_number),
        user=current_user,
        details={
            "tag_number": tag_number,
            "item_name": item.get("item_name"),
            "previous_state": item.get("tag_workflow_state"),
            "reason": "Admin allowed POS sale while the RFID tag is still pending",
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return StockItem(**await _hide_ie1_sale_in_nj(updated, request))


# NOTE: this route must stay ABOVE GET /{tag_number}. FastAPI matches routes in
# declaration order, so a one-segment /label-profiles would otherwise be
# swallowed by the int-typed /{tag_number} route and fail with a 422.
@router.get("/label-profiles")
async def get_label_profiles(
    current_user: dict = Depends(require_stock_view),
):
    """List every label/tag print profile, with the active one flagged."""
    return {
        "active": await label_profiles.get_active_profile_name(),
        "profiles": await label_profiles.list_profiles(),
    }


@router.get("/by-invoice", response_model=List[StockItem])
async def get_stock_linked_to_invoice(
    request: Request,
    invoice_number: str = Query(..., min_length=1, max_length=80),
    firm_id: str = Query("NJ", description="Invoice firm (NJ or IE1)"),
    current_user: dict = Depends(require_stock_view),
):
    """Return stock tags linked to a finalized invoice, including manual links."""
    scoped_firm = verify_firm_access(firm_id, request)
    invoice = await database.db.invoices.find_one({
        "invoice_number": invoice_number.strip(),
        "deleted_at": None,
        **firm_scope_filter(scoped_firm),
    }, {"id": 1, "invoice_number": 1})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Finalize-time sales use the UUID; the admin link flow uses invoice_number.
    refs = [str(value) for value in (invoice.get("id"), invoice.get("invoice_number")) if value]
    cursor = database.db.stock_items.find(
        {"invoice_id": {"$in": refs}, "deleted_at": None}
    ).sort("tag_number", 1)
    return [StockItem(**item) async for item in cursor]


# Static-path routes MUST be registered before the /{tag_number} catch-all
# below, or FastAPI tries to parse their path segment as an int tag and 422s.
@router.get("/needs-hallmarking")
async def get_needs_hallmarking(
    request: Request,
    state: Optional[str] = Query(None, description="Filter by hallmark_state: not_hallmarked | stamped_no_huid | all (default: both)"),
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(require_stock_view),
):
    """
    Items that need hallmarking or HUID capture.
    Used by web filter and future scanner send-for-hallmarking workflow.

    Returns items where hallmark_state is:
      not_hallmarked  — no BIS stamp; needs to be sent to hallmarking centre.
      stamped_no_huid — hallmark exists without HUID; has_bis_hallmark says
                         whether the BIS triangle is visible.
    """
    valid_states = {"not_hallmarked", "stamped_no_huid"}
    if state and state not in valid_states:
        raise HTTPException(status_code=400, detail=f"state must be one of: {', '.join(valid_states)}")

    query: dict = {
        "deleted_at": None,
        "status": {"$nin": [StockStatus.SOLD.value, StockStatus.MELTED.value]},
        "metal": "Gold",  # hallmarking workflow is gold-specific
    }
    if state:
        query["hallmark_state"] = state
    else:
        query["hallmark_state"] = {"$in": list(valid_states)}

    total = await database.db.stock_items.count_documents(query)
    skip = (page - 1) * page_size
    items_cursor = database.db.stock_items.find(query).sort("entry_date", -1).skip(skip).limit(page_size)
    items = await items_cursor.to_list(page_size)

    return {
        "items": [sanitize_doc(item) for item in items],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, -(-total // page_size)),
        "not_hallmarked_count": await database.db.stock_items.count_documents({**query, "hallmark_state": "not_hallmarked"})
        if not state else None,
        "stamped_no_huid_count": await database.db.stock_items.count_documents({**query, "hallmark_state": "stamped_no_huid"})
        if not state else None,
    }


@router.get("/stats/by-location")
async def get_stock_by_location(
    request: Request,
    current_user: dict = Depends(require_stock_view)
):
    """Get stock breakdown by location"""
    pipeline = [
        {"$match": {
            "status": StockStatus.IN_STOCK.value,
            "deleted_at": None,
        }},
        {
            "$group": {
                "_id": "$location",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"},
            }
        }
    ]

    return await database.db.stock_items.aggregate(pipeline).to_list(100)


@router.get("/{tag_number}", response_model=StockItem)
async def get_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_view)
):
    """Get a stock item by tag number (the integer on the physical label)."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    # L7: an IE1-sold tag stays visible (shared pool) but its IE1 sale
    # linkage is hidden from NJ sessions.
    item = await _hide_ie1_sale_in_nj(item, request)
    return StockItem(**item)
@router.patch("/{tag_number}", response_model=StockItem)
async def update_stock_item(
    tag_number: int,
    update_data: StockItemUpdate,
    request: Request,
    current_user: dict = Depends(require_stock_edit)
):
    """Update a stock item's details by tag number."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    update_fields = update_data.model_dump(exclude_unset=True)
    if not update_fields:
        raise HTTPException(status_code=400, detail="No fields to update")
    workflow_fields = {"tag_print_intent", "tag_workflow_required", "tag_workflow_state"}
    if workflow_fields & update_fields.keys() and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only an admin can mark an existing RFID tag as printed")
    if "tag_no_tag_sale_allowed" in update_fields:
        allowed = update_fields.get("tag_no_tag_sale_allowed")
        if not isinstance(allowed, bool) or current_user.get("role") != "admin":
            await create_audit_log(
                action="stock_update_blocked_no_tag_sale",
                resource_type="stock_item",
                resource_id=str(tag_number),
                user=current_user,
                details={
                    "tag_number": tag_number,
                    "attempted_value": allowed,
                    "reason": "Only an admin can allow or revoke a POS sale without the RFID tag",
                },
                ip_address=request.client.host if request.client else "unknown",
            )
            raise HTTPException(
                status_code=403,
                detail="Only an admin can allow or revoke a POS sale without the RFID tag",
            )
        update_fields.pop("tag_no_tag_sale_allowed")
        if allowed:
            if item.get("tag_workflow_state") == "attached_tallied":
                raise HTTPException(status_code=409, detail="This product already has its RFID tag attached; no override needed")
            update_fields.update({
                "tag_workflow_state": "allow_no_tag_sale",
                "tag_workflow_required": True,
                "tag_no_tag_sale_allowed_at": get_ist_now_isoformat(),
                "tag_no_tag_sale_allowed_by": current_user["username"],
            })
        else:
            if item.get("tag_workflow_state") == "allow_no_tag_sale":
                update_fields.update({
                    "tag_workflow_state": "tag_printed",
                    "tag_no_tag_sale_allowed_at": None,
                    "tag_no_tag_sale_allowed_by": None,
                })
            else:
                # Nothing to revoke (already cleared by attach/print). Report the
                # live state instead of a silent success that only bumps
                # last_modified.
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"No no-tag-sale override is active on tag {tag_number} "
                        f"(current state: {item.get('tag_workflow_state')})"
                    ),
                )
    if {"rfid_epc", "rfid_tid", "rfid_encoded_at"} & update_fields.keys():
        await create_audit_log(
            action="stock_update_blocked_rfid_field",
            resource_type="stock_item",
            user=current_user,
            details={
                "tag_number": tag_number,
                "attempted_fields": list({"rfid_epc", "rfid_tid", "rfid_encoded_at"} & update_fields.keys()),
                "reason": "RFID fields can only be changed through scan verification"
            },
            ip_address=request.client.host if request.client else "unknown"
        )
        raise HTTPException(
            status_code=400,
            detail="RFID fields can only be changed through scan verification",
        )
    if "storage_location_name" in update_fields:
        await create_audit_log(
            action="stock_update_blocked_rfid_field",
            resource_type="stock_item",
            user=current_user,
            details={
                "tag_number": tag_number,
                "attempted_fields": ["storage_location_name"],
                "reason": "Tray or box location can only be changed through an exact RFID scan"
            },
            ip_address=request.client.host if request.client else "unknown"
        )
        raise HTTPException(
            status_code=400,
            detail="Tray or box location can only be changed through an exact RFID scan",
        )

    if not user_has_permission(current_user, "stock.melt") and "status" in update_fields:
        next_status = update_fields["status"]
        next_status_value = next_status.value if isinstance(next_status, StockStatus) else str(next_status)
        if item.get("status") == StockStatus.MELTED.value or next_status_value == StockStatus.MELTED.value:
            raise HTTPException(
                status_code=403,
                detail="Only an admin can mark or restore melted stock",
            )

    # Financial fields restricted to admin at ALL workflow stages
    FINANCIAL_FIELDS = {
        "making_charges", "making_charge_rate", "making_charge_type",
        "wastage_percent", "diamond_charges", "rhodium_charges",
        "hallmark_charges", "other_charges", "addons",
    }
    if current_user.get("role") != "admin" and FINANCIAL_FIELDS & update_fields.keys():
        await create_audit_log(
            action="stock_update_blocked_financial_field",
            resource_type="stock_item",
            user=current_user,
            details={
                "tag_number": tag_number,
                "attempted_fields": list(FINANCIAL_FIELDS & update_fields.keys()),
                "reason": "Only admin can edit pricing fields at any workflow stage"
            },
            ip_address=request.client.host if request.client else "unknown"
        )
        raise HTTPException(
            status_code=403,
            detail="Only admin can edit pricing fields",
        )

    # Product identity fields protected after RFID verification
    protected_after_verification = {
        "item_name", "category", "subcategory", "metal", "piece_count",
        "purity", "touch", "gross_weight_grams", "less_weight_grams",
        "packaging_weight_grams", "melting_ghat_grams", "net_weight_grams",
        "og_net_weight_grams",
        "making_code", "huid", "huids", "has_bis_hallmark", "size",
        "image_urls", "image_rotations", "thumbnail_url", "supplier_tag_image_url", "supplier_tag_image_urls", "supplier_tag_image_rotations", "supplier_id",
        "supplier_name", "supplier_purity", "supplier_batch", "po_number", "batch_id",
    }
    if (
        current_user.get("role") != "admin"
        and item.get("tag_workflow_state") == "attached_tallied"
        and protected_after_verification & update_fields.keys()
    ):
        raise HTTPException(
            status_code=403,
            detail="Only an admin can correct product details after RFID verification",
        )

    if "supplier_name" in update_fields and "supplier_id" not in update_fields:
        raise HTTPException(status_code=400, detail="Supplier name cannot be edited directly")
    if "supplier_id" in update_fields:
        supplier_id = _clean_required_text(update_fields.get("supplier_id"))
        if supplier_id:
            supplier = await database.db.suppliers.find_one({
                "id": supplier_id,
                "deleted_at": None,
            })
            if not supplier:
                raise HTTPException(status_code=400, detail="Selected supplier was not found")
            update_fields["supplier_id"] = supplier_id
            update_fields["supplier_name"] = _clean_required_text(supplier.get("name")) or None
        else:
            update_fields["supplier_id"] = None
            update_fields["supplier_name"] = None

    if "addons" in update_fields or ("piece_count" in update_fields and item.get("addons")):
        source_addons = update_fields.get("addons", item.get("addons") or [])
        update_fields["addons"] = _canonicalize_stock_addons(
            source_addons, update_fields.get("piece_count", item.get("piece_count") or 1)
        )
        update_fields.update(_rollup_stock_addons(update_fields["addons"]))
        if _copper_core_weight(update_fields["addons"]) > 0:
            update_fields["huids"] = []
            update_fields["huid"] = None
            update_fields["hallmark_state"] = "stamped_no_huid"
            update_fields["has_bis_hallmark"] = False

    required_staff_fields = {"supplier_id", "supplier_purity", "image_urls"}
    if (
        current_user.get("role") != "admin"
        and required_staff_fields & update_fields.keys()
    ):
        merged_for_validation = {**item, **update_fields}
        missing = []
        if not any(
            _clean_required_text(url)
            for url in (merged_for_validation.get("image_urls") or [])
        ):
            missing.append("jewellery image")
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Staff stock entry requires: {', '.join(missing)}",
            )

    if current_user.get("role") != "admin" and {
        "supplier_purity", "purity", "touch"
    } & update_fields.keys():
        if merged_for_validation.get("supplier_purity") is not None:
            _validate_staff_supplier_terms({**item, **update_fields})

    if "image_rotations" in update_fields or "image_urls" in update_fields:
        image_urls = update_fields.get("image_urls", item.get("image_urls") or []) or []
        try:
            update_fields["image_rotations"] = normalize_stock_image_rotations(
                update_fields.get("image_rotations", item.get("image_rotations") or []),
                len(image_urls),
            )
        except ValueError as vis:
            raise HTTPException(status_code=422, detail=str(vis)) from vis

    if any(key in update_fields for key in ("supplier_tag_image_url", "supplier_tag_image_urls", "supplier_tag_image_rotations")):
        first = _clean_required_text(update_fields.get("supplier_tag_image_url", item.get("supplier_tag_image_url"))) or None
        extras = [
            url for url in (
                _clean_required_text(value)
                for value in (update_fields.get("supplier_tag_image_urls", item.get("supplier_tag_image_urls") or []) or [])
            )
            if url and url != first
        ]
        if not first and extras:
            first = extras.pop(0)
        update_fields["supplier_tag_image_url"] = first
        update_fields["supplier_tag_image_urls"] = extras[:1]
        try:
            update_fields["supplier_tag_image_rotations"] = normalize_stock_image_rotations(
                update_fields.get("supplier_tag_image_rotations", item.get("supplier_tag_image_rotations") or []),
                (1 if first else 0) + len(extras),
            )
        except ValueError as vis:
            raise HTTPException(status_code=422, detail=str(vis)) from vis

    update_fields["last_modified"] = get_ist_now_isoformat()
    update_fields["modified_by"] = current_user["username"]

    if "huids" in update_fields:
        try:
            normalized_huids = normalize_stock_huids(update_data.huids or [])
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        update_fields["huids"] = [h.model_dump() for h in normalized_huids]
        # Once huids[] is submitted it is authoritative. Do not retain a stale
        # legacy scalar HUID after the final per-piece code is removed.
        derived = derive_huid_string(normalized_huids, None)
        if derived:
            update_fields["huid"] = derived
        else:
            update_fields["huid"] = None
        if any(h.huid for h in normalized_huids):
            update_fields["hallmark_state"] = "huid_done"

    if "hallmark_state" in update_fields and "huids" not in update_fields:
        current_huids = item.get("huids", [])
        has_any_huid = any(h.get("huid") for h in current_huids)
        if has_any_huid:
            raise HTTPException(
                status_code=403,
                detail="hallmark_state is auto-derived from huids[]. Update huids[] instead.",
            )

    hallmark_fields = {"huids", "hallmark_state", "has_bis_hallmark"}
    if hallmark_fields & update_fields.keys():
        merged_hallmark = {**item, **update_fields}
        has_any_huid = any(h.get("huid") for h in (merged_hallmark.get("huids") or []))
        if has_any_huid:
            update_fields["hallmark_state"] = "huid_done"
            update_fields["has_bis_hallmark"] = True
        elif update_fields.get("hallmark_state") == "not_hallmarked":
            update_fields["has_bis_hallmark"] = False
        elif update_fields.get("has_bis_hallmark") is True:
            update_fields["hallmark_state"] = "stamped_no_huid"
            update_fields["has_bis_hallmark"] = True
        elif merged_hallmark.get("hallmark_state") == "huid_done":
            update_fields["hallmark_state"] = "stamped_no_huid"
            update_fields["has_bis_hallmark"] = bool(merged_hallmark.get("has_bis_hallmark"))
        elif merged_hallmark.get("hallmark_state") == "not_hallmarked":
            update_fields["has_bis_hallmark"] = False

    # Net weight is always server-owned, including when a client submits a stale
    # calculated value alongside otherwise unchanged component weights.
    weight_fields = {"gross_weight_grams", "less_weight_grams", "packaging_weight_grams", "melting_ghat_grams"}
    if weight_fields & update_fields.keys() or "net_weight_grams" in update_fields:
        merged = {**item, **update_fields}
        net_weight = round(
            merged.get("gross_weight_grams", 0)
            - merged.get("less_weight_grams", 0)
            - merged.get("packaging_weight_grams", 0)
            - merged.get("melting_ghat_grams", 0)
            - _copper_core_weight(merged.get("addons") or []),
            4,
        )
        if net_weight <= 0:
            raise HTTPException(
                status_code=422,
                detail="Net weight must be greater than zero after deductions",
            )
        update_fields["net_weight_grams"] = net_weight

    result = await database.db.stock_items.update_one(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": [StockStatus.SOLD.value, "finalizing", "Finalizing"]},
        },
        {"$set": update_fields}
    )
    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail="Stock item changed during update — refresh and retry"
        )

    if "huids" in update_fields:
        await _remember_stock_huid_categories(update_fields["huids"], current_user)

    updated_item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })

    await create_audit_log(
        action="stock_update",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": tag_number,
            "fields_updated": list(update_fields.keys())
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return StockItem(**await _hide_ie1_sale_in_nj(updated_item, request))
@router.delete("/{tag_number}")
async def delete_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_delete)
):
    """
    Soft-delete a stock item by tag number.
    Only allowed for items that have not been sold (status must not be 'sold').
    """
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    if item["status"] == StockStatus.SOLD.value:
        raise HTTPException(status_code=400, detail="Cannot delete a sold stock item")

    if item.get("invoice_id"):
        raise HTTPException(status_code=400, detail="Cannot delete item that has been invoiced")

    now = get_ist_now_isoformat()
    result = await database.db.stock_items.update_one(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "status": {"$nin": [StockStatus.SOLD.value, "finalizing", "Finalizing"]},
            "invoice_id": None,
        },
        {"$set": {"deleted_at": now, "modified_by": current_user["username"]}}
    )
    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail="Stock item changed while deleting. Refresh and try again.",
        )

    # A deleted member leaves its set. Dissolve the set when fewer than two
    # live unsold members remain, mirroring the sold-tag behavior.
    deleted_set_group = item.get("set_group_id")
    deleted_member_tags = [int(t) for t in (item.get("set_member_tags") or [])]
    if deleted_set_group and deleted_member_tags:
        await database.db.stock_items.update_one(
            {"tag_number": tag_number},
            {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
        )
        live_members = await database.db.stock_items.find({
            "tag_number": {"$in": deleted_member_tags},
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": ["sold", "melted"]},
        }, {"tag_number": 1}).to_list(len(deleted_member_tags))
        live_tags = sorted(int(doc["tag_number"]) for doc in live_members)
        if len(live_tags) >= 2:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": live_tags}, "deleted_at": None},
                {"$set": {"set_member_tags": live_tags}},
            )
        else:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": deleted_member_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
            )

    await create_audit_log(
        action="stock_delete",
        resource_type="stock_item",
        user=current_user,
        details={"tag_number": tag_number, "item_name": item["item_name"]},
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Stock item {tag_number} deleted"}





class LinkInvoiceRequest(BaseModel):
    """Admin request to link a finalized invoice line item to a stock tag."""

    invoice_number: str = Field(..., min_length=1, description="Invoice number of an existing finalized invoice (NJ or IE1)")
    item_index: Optional[int] = Field(None, ge=0, description="Optional 0-based index of the invoice line item to link")
    reason: Optional[str] = Field(None, max_length=500, description="Reason for weight difference / manual link")


class LinkInvoiceResponse(BaseModel):
    """Result of linking a stock item to an invoice."""

    tag_number: int
    invoice_number: str
    status: str
    stock_gross_weight_grams: Optional[float]
    stock_net_weight_grams: Optional[float]
    billed_gross_weight_grams: Optional[float]
    billed_net_weight_grams: Optional[float]
    message: str


def _normalized_purity(value) -> str:
    """Strip non-alphanumeric chars and normalize KT → K for comparison."""
    normalized = re.sub(r"[^A-Z0-9]", "", str(value or "").upper())
    return normalized.replace("KT", "K")


def _stock_item_matches_invoice_line(stock_item: dict, line_item: dict) -> bool:
    """Heuristic match between a stock item and an invoice line item."""
    if _normalized_purity(stock_item.get("purity")) != _normalized_purity(line_item.get("purity")):
        return False
    stock_name = f"{stock_item.get('category', '')} {stock_item.get('item_name', '')}".lower()
    line_name = str(line_item.get("description") or line_item.get("item_name") or "").lower()
    if not line_name:
        return False
    stock_tokens = set(re.findall(r"[a-z0-9]+", stock_name))
    line_tokens = set(re.findall(r"[a-z0-9]+", line_name))
    shared = stock_tokens & line_tokens
    significant = {"mangalsutra", "dokiyu", "ms", "gold", "silver", "chain", "ring", "tops", "butti", "bali"}
    if shared & significant:
        return True
    if len(shared) >= 2:
        return True
    return False


_HUID_TOUCH_TO_PURITY = {"916": "916", "833": "833", "750": "750"}
_HUID_CODE_RE = re.compile(r"^[A-Z0-9]{6}$")


async def _clear_huid_codes_from_stock(stock_item: dict, codes: set) -> list[str]:
    """Mirror of billing._clear_huid_codes_from_stock for the link-sale path.

    A HUID handed to the Manager must leave the piece so the same code is never
    both offered for import and sitting on a sold tag.
    """
    if not codes or not stock_item:
        return []
    removed: list[str] = []
    new_pieces: list = []
    for piece in (stock_item.get("huids") or []):
        code = str(piece.get("huid") or "").strip().upper()
        if code and code in codes:
            removed.append(code)
            new_pieces.append({**piece, "huid": "", "issue_date": None, "centre": None,
                               "category": None, "bis_july2026": False})
        else:
            new_pieces.append(piece)
    if not removed:
        return []
    summary = ",".join(p["huid"] for p in new_pieces if p.get("huid")) or None
    released = list(dict.fromkeys([*(stock_item.get("released_huids") or []), *removed]))
    await database.db.stock_items.update_one(
        {"id": stock_item.get("id")},
        {"$set": {"huids": new_pieces, "huid": summary, "released_huids": released}},
    )
    return removed


async def _push_linked_huids_to_manager(stock_item: dict, invoice_number: str, current_user: dict, note: str | None = None) -> list[str]:
    """Add a linked sale's HUIDs to the HUID Manager library.

    Mirrors billing._push_sold_huids_to_manager rules: fully additive,
    idempotent and error-swallowed. Skips bis-July-2026 pieces (the BIS portal
    holds the image, so those need separate admin review) and HUIDs that are
    already present in the library.
    """
    pushed: list[str] = []
    try:
        now = get_ist_now_isoformat()
        touch = str(stock_item.get("touch") or "").strip()
        purity = _HUID_TOUCH_TO_PURITY.get(huid_touch_for_stock(touch))
        category = str(stock_item.get("category") or "Uncategorised").strip() or "Uncategorised"
        for piece in (stock_item.get("huids") or []):
            code = str(piece.get("huid") or "").strip().upper()
            if not code or not _HUID_CODE_RE.match(code):
                continue
            if piece.get("bis_july2026"):
                continue
            if purity is None:
                continue
            existing = await database.db.huid_entries.find_one(
                {"huid": code, "deleted_at": None}
            )
            if existing:
                continue
            weight = float(piece.get("weight_grams") or 0) or float(stock_item.get("net_weight_grams") or 0)
            piece_category = str(piece.get("category") or "").strip() or category
            doc = {
                "id": str(uuid.uuid4()),
                "huid": code,
                "weight_grams": round(weight, 3),
                "purity": purity,
                "category": piece_category[:100],
                "centre": piece.get("centre") or None,
                "issue_date": piece.get("issue_date") or now.split("T")[0],
                "notes": note or f"Auto-added from linked sale {invoice_number}",
                "created_by": current_user.get("username"),
                "created_by_name": current_user.get("full_name"),
                "created_at": now,
                "updated_at": None,
                "updated_by": None,
                "deleted_at": None,
                "deleted_by": None,
            }
            try:
                await database.db.huid_entries.insert_one(doc)
                pushed.append(code)
            except Exception:
                continue
        # The HUID now lives in the Manager, so take it off the piece.
        if pushed:
            await _clear_huid_codes_from_stock(stock_item, set(pushed))
    except Exception as push_error:
        logging.warning(
            "HUID Manager push after linking tag %s to %s failed: %s",
            stock_item.get("tag_number"), invoice_number, push_error,
        )
    return pushed


@router.post("/{tag_number}/huids/to-manager")
async def push_stock_huids_to_manager(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Admin: copy a stock item's per-piece HUIDs into the HUID Manager library.

    Sold IE1 items do this automatically at sale and link time. This lets an
    admin do it on demand - for example when a piece came back from a cancelled
    bill, or when HUIDs were typed in by hand and should be reusable on other
    stock.

    Additive and idempotent: HUIDs already in the library are left untouched,
    and pieces issued on/after 1 July 2026 are skipped (the BIS portal keeps
    their image, so they need admin review before an IE1 sale).
    """
    stock_item = await database.db.stock_items.find_one(
        {"tag_number": tag_number, "deleted_at": None}
    )
    if not stock_item:
        raise HTTPException(status_code=404, detail="Stock item not found")

    codes = [
        str(piece.get("huid") or "").strip().upper()
        for piece in (stock_item.get("huids") or [])
    ]
    codes = [code for code in codes if code]
    if not codes:
        raise HTTPException(status_code=400, detail="This stock item has no HUID code to send")

    source = stock_item.get("huid_source_invoice") or f"tag {tag_number}"
    pushed = await _push_linked_huids_to_manager(stock_item, source, current_user)

    # Explain the outcome per code, and warn when the same HUID already sits on
    # another stock item (a HUID belongs to exactly one physical piece).
    already: list[str] = []
    skipped_bis: list[str] = []
    for code in codes:
        if code in pushed:
            continue
        if await database.db.huid_entries.find_one({"huid": code, "deleted_at": None}):
            already.append(code)
        else:
            skipped_bis.append(code)

    other_holders: dict[str, list[int]] = {}
    for code in codes:
        holders: list[int] = []
        async for other in database.db.stock_items.find(
            {
                "huid": {"$regex": rf"(^|,\s*){re.escape(code)}\s*(,|$)", "$options": "i"},
                "tag_number": {"$ne": tag_number},
                "deleted_at": None,
            },
            {"tag_number": 1},
        ):
            holders.append(int(other["tag_number"]))
        if holders:
            other_holders[code] = sorted(holders)

    await create_audit_log(
        action="huid_manager_push",
        resource_type="stock_item",
        resource_id=str(tag_number),
        user=current_user,
        details={
            "tag_number": tag_number,
            "pushed": pushed,
            "already_in_manager": already,
            "skipped_bis_july2026": skipped_bis,
            "also_on_other_tags": other_holders,
        },
    )

    return {
        "tag_number": tag_number,
        "pushed": pushed,
        "already_in_manager": already,
        "skipped_bis_july2026": skipped_bis,
        "also_on_other_tags": other_holders,
    }


@router.get("/link-invoice/invoices")
async def search_linkable_invoices(
    request: Request,
    q: str = Query("", max_length=100, description="Search by invoice number or customer name; empty returns recent finalized invoices"),
    firm_id: str = Query("NJ", description="Firm scope (NJ or IE1)"),
    limit: int = Query(10, ge=1, le=25),
    current_user: dict = Depends(require_admin),
):
    """
    Admin-only: find finalized invoices that can be linked to a stock tag.

    Returns a compact summary per invoice including its line items so the
    admin can preview billed weights before linking.
    """
    verify_firm_access(firm_id, request)
    query: dict = {
        "status": "Finalized",
        "deleted_at": None,
        **firm_scope_filter(firm_id),
    }
    term = q.strip()
    if term:
        escaped = re.escape(term)
        query["$or"] = [
            {"invoice_number": {"$regex": escaped, "$options": "i"}},
            {"customer_name": {"$regex": escaped, "$options": "i"}},
        ]
    cursor = database.db.invoices.find(query).sort("created_at", -1).limit(limit)
    results = []
    async for inv in cursor:
        items = []
        for line in (inv.get("items") or inv.get("line_items") or []):
            items.append({
                "description": line.get("description") or line.get("item_name") or "",
                "qty": line.get("qty"),
                "purity": line.get("purity"),
                "gross_weight": line.get("gross_weight"),
                "net_weight": line.get("net_weight"),
                "is_unstock": bool(line.get("is_unstock", False)),
            })
        results.append({
            "invoice_number": inv.get("invoice_number"),
            "created_at": inv.get("created_at"),
            "customer_name": inv.get("customer_name"),
            "grand_total": inv.get("grand_total"),
            "firm_id": inv.get("firm_id") or "NJ",
            "item_count": len(items),
            "items": items,
        })
    return {"items": results}


@router.post("/{tag_number}/link-invoice", response_model=LinkInvoiceResponse)
async def link_stock_to_invoice(
    tag_number: int,
    payload: LinkInvoiceRequest,
    request: Request,
    firm_id: str = Query("NJ", description="Firm scope for invoice lookup (NJ or IE1)"),
    current_user: dict = Depends(require_admin),
):
    """
    Admin-only: link an in-stock item to an existing finalized invoice and mark it sold.

    Use this when a part (e.g. gold hook) was removed after the customer decided
    to buy, so the billed weight no longer matches the stock weight. The stock
    item keeps BOTH weights:
      - stock weight (gross_weight_grams / net_weight_grams) — original scale weight
      - billed weight (billed_gross_weight_grams / billed_net_weight_grams) — weight on invoice

    The invoice itself is NOT modified; only the stock record is updated so the
    physical piece is correctly shown as sold and traceable to the invoice.
    """
    verify_firm_access(firm_id, request)
    now = get_ist_now_isoformat()

    stock_item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not stock_item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    if stock_item.get("status") != StockStatus.IN_STOCK.value:
        raise HTTPException(status_code=409, detail=f"Stock item must be in_stock to link an invoice (current status: {stock_item.get('status')})")
    if stock_item.get("invoice_id"):
        raise HTTPException(status_code=409, detail=f"Stock item is already linked to invoice {stock_item.get('invoice_id')}")

    invoice_query = {
        "invoice_number": payload.invoice_number.strip(),
        "status": "Finalized",
        "deleted_at": None,
        **firm_scope_filter(firm_id),
    }
    invoice = await database.db.invoices.find_one(invoice_query)
    if not invoice:
        raise HTTPException(
            status_code=404,
            detail=f"Finalized invoice {payload.invoice_number} not found for firm {firm_id}",
        )

    line_items = invoice.get("items") or invoice.get("line_items") or []
    if not line_items:
        raise HTTPException(status_code=422, detail="Invoice has no line items")

    selected_index: Optional[int] = None
    if payload.item_index is not None:
        if payload.item_index >= len(line_items):
            raise HTTPException(status_code=422, detail=f"item_index {payload.item_index} is out of range (invoice has {len(line_items)} line items)")
        selected_index = payload.item_index
    else:
        candidates = []
        for idx, line in enumerate(line_items):
            if line.get("is_unstock") and _stock_item_matches_invoice_line(stock_item, line):
                candidates.append(idx)
        if len(candidates) == 1:
            selected_index = candidates[0]
        elif len(candidates) > 1:
            raise HTTPException(
                status_code=422,
                detail="Multiple unstock line items match this stock item. Please provide item_index.",
            )
        else:
            any_match = [idx for idx, line in enumerate(line_items) if _stock_item_matches_invoice_line(stock_item, line)]
            if len(any_match) == 1:
                selected_index = any_match[0]
            elif len(any_match) > 1:
                raise HTTPException(
                    status_code=422,
                    detail="Multiple line items match this stock item. Please provide item_index.",
                )
            else:
                raise HTTPException(
                    status_code=422,
                    detail="No invoice line item matches this stock item by category/name/purity. Provide item_index to force a link.",
                )

    line_item = line_items[selected_index]

    try:
        billed_gross = float(line_item.get("gross_weight") or 0)
        billed_net = float(line_item.get("net_weight") or 0)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(status_code=422, detail="Selected invoice line item has invalid weight data") from exc

    if billed_gross <= 0 or billed_net <= 0:
        raise HTTPException(status_code=422, detail="Selected invoice line item must have positive gross and net weight")

    update_fields = {
        "status": StockStatus.SOLD.value,
        "invoice_id": invoice["invoice_number"],
        "invoice_date": invoice.get("created_at") or invoice.get("invoice_date") or now,
        "customer_id": invoice.get("customer_id"),
        "sale_price": float(invoice.get("grand_total") or 0) or None,
        "billed_gross_weight_grams": round(billed_gross, 3),
        "billed_net_weight_grams": round(billed_net, 3),
        "weight_link_reason": payload.reason or "Admin linked stock tag to existing invoice",
        "weight_linked_by": current_user["username"],
        "weight_linked_at": now,
        "last_modified": now,
        "modified_by": current_user["username"],
        "sold_at": now,
    }

    result = await database.db.stock_items.update_one(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "status": StockStatus.IN_STOCK.value,
            "invoice_id": None,
        },
        {"$set": update_fields},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Stock item changed while linking — refresh and retry")

    # The sold tag leaves any stock set it belonged to (mirrors POS finalize).
    _set_group_id = stock_item.get("set_group_id")
    _set_member_tags = [int(t) for t in (stock_item.get("set_member_tags") or [])]
    if _set_group_id and _set_member_tags:
        _remaining_docs = await database.db.stock_items.find({
            "tag_number": {"$in": _set_member_tags},
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": ["sold", "melted"]},
        }, {"tag_number": 1}).to_list(len(_set_member_tags))
        _remaining_tags = sorted(int(doc["tag_number"]) for doc in _remaining_docs)
        _sold_out_tags = sorted(set(_set_member_tags) - set(_remaining_tags))
        if _sold_out_tags:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": _sold_out_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
            )
        if len(_remaining_tags) >= 2:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": _remaining_tags}, "deleted_at": None},
                {"$set": {"set_member_tags": _remaining_tags}},
            )
        else:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": _set_member_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
            )

    # Mirror finalize-time behaviour: on an IE1-style sale the piece's HUIDs
    # flow into the HUID Manager library so they can be reused on future stock.
    pushed_huids: list[str] = []
    if (invoice.get("firm_id") or "NJ") == "IE1":
        pushed_huids = await _push_linked_huids_to_manager(
            stock_item, invoice["invoice_number"], current_user
        )

    await create_audit_log(
        action="stock_invoice_link",
        resource_type="stock_item",
        resource_id=str(tag_number),
        user=current_user,
        firm_id=invoice.get("firm_id") or "NJ",
        details={
            "tag_number": tag_number,
            "invoice_number": invoice["invoice_number"],
            "invoice_firm": invoice.get("firm_id") or "NJ",
            "line_item_index": selected_index,
            "line_item_description": line_item.get("description") or line_item.get("item_name"),
            "stock_gross_weight_grams": stock_item.get("gross_weight_grams"),
            "stock_net_weight_grams": stock_item.get("net_weight_grams"),
            "billed_gross_weight_grams": round(billed_gross, 3),
            "billed_net_weight_grams": round(billed_net, 3),
            "reason": update_fields["weight_link_reason"],
            "huids_pushed_to_manager": pushed_huids,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return LinkInvoiceResponse(
        tag_number=tag_number,
        invoice_number=invoice["invoice_number"],
        status=StockStatus.SOLD.value,
        stock_gross_weight_grams=stock_item.get("gross_weight_grams"),
        stock_net_weight_grams=stock_item.get("net_weight_grams"),
        billed_gross_weight_grams=round(billed_gross, 3),
        billed_net_weight_grams=round(billed_net, 3),
        message=f"Tag {tag_number} linked to invoice {invoice['invoice_number']} and marked sold.",
    )

# ============================================================================
# STATUS MANAGEMENT
# ============================================================================
@router.post("/{tag_number}/status")
async def update_stock_status(
    tag_number: int,
    new_status: StockStatus,
    request: Request,
    current_user: dict = Depends(require_stock_status)
):
    """Update stock item status by tag number."""
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    old_status = item["status"]
    if (
        not user_has_permission(current_user, "stock.melt")
        and (
            old_status == StockStatus.MELTED.value
            or new_status == StockStatus.MELTED
        )
    ):
        raise HTTPException(
            status_code=403,
            detail="Only an admin can mark or restore melted stock",
        )

    result = await database.db.stock_items.update_one(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "invoice_id": None,
            "status": old_status,
        },
        {"$set": {
            "status": new_status.value,
            "last_modified": get_ist_now_isoformat(),
            "modified_by": current_user["username"]
        }}
    )
    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail="Status changed concurrently — refresh and retry"
        )

    await create_audit_log(
        action="stock_status_change",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": tag_number,
            "old_status": old_status,
            "new_status": new_status.value
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Tag {tag_number}: status {old_status} → {new_status.value}"}


MELT_NOTE_PREFIX = "Auto-added from IE1 melt"


async def _require_melt_permission(current_user: dict) -> None:
    if not user_has_permission(current_user, "stock.melt"):
        raise HTTPException(status_code=403, detail="Only the owner can melt stock")


@router.post("/{tag_number}/melt")
async def melt_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_status),
):
    """Melt a piece: it leaves sellable stock and its HUIDs go to the HUID Manager.

    Like an IE1 sale, the piece keeps its record but stops being stock. The
    piece's HUIDs are moved with a note and cleared off the piece so the same
    HUID is never in two places. Undo with POST /{tag}/unmelt.
    """
    await _require_melt_permission(current_user)
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    old_status = item.get("status")
    if old_status == StockStatus.MELTED.value:
        return {"message": f"Tag {tag_number} is already melted", "huid_moved": []}
    if item.get("invoice_id") or old_status == StockStatus.SOLD.value:
        raise HTTPException(status_code=409, detail="Sold stock cannot be melted")

    now = get_ist_now_isoformat()
    result = await database.db.stock_items.update_one(
        {
            "tag_number": tag_number,
            "deleted_at": None,
            "invoice_id": None,
            "status": old_status,
        },
        {"$set": {
            "status": StockStatus.MELTED.value,
            "melted_at": now,
            "melted_by": current_user["username"],
            "last_modified": now,
            "modified_by": current_user["username"],
        }},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Status changed concurrently — refresh and retry")

    note = f"{MELT_NOTE_PREFIX} · tag {tag_number} · {now.split('T')[0]}"
    huid_moved = await _push_linked_huids_to_manager(item, f"melt tag {tag_number}", current_user, note=note)

    await create_audit_log(
        action="stock_melted",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": tag_number,
            "old_status": old_status,
            "huid_moved": huid_moved,
            "huid_note": note,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"message": f"Tag {tag_number} melted", "huid_moved": huid_moved}


@router.post("/{tag_number}/unmelt")
async def unmelt_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_status),
):
    """Undo a melt: the piece returns to stock and its HUIDs come back from the Manager."""
    await _require_melt_permission(current_user)
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    if item.get("status") != StockStatus.MELTED.value:
        raise HTTPException(status_code=400, detail=f"Tag {tag_number} is not melted")

    now = get_ist_now_isoformat()
    result = await database.db.stock_items.update_one(
        {"tag_number": tag_number, "deleted_at": None, "status": StockStatus.MELTED.value},
        {"$set": {
            "status": StockStatus.IN_STOCK.value,
            "last_modified": now,
            "modified_by": current_user["username"],
        }, "$unset": {"melted_at": "", "melted_by": ""}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Status changed concurrently — refresh and retry")

    huid_restored = await _pull_released_huids_back(item)

    await create_audit_log(
        action="stock_melt_undone",
        resource_type="stock_item",
        user=current_user,
        details={"tag_number": tag_number, "huid_restored": huid_restored},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"message": f"Tag {tag_number} returned to stock", "huid_restored": huid_restored}


# ============================================================================
# SET / COMBINATION GROUPING (e.g. half set + tops sold together or separately)
# ============================================================================

class StockSetLinkRequest(BaseModel):
    """Link two or more stock tags into one sellable set."""

    tag_numbers: List[int] = Field(
        ...,
        min_length=1,
        max_length=10,
        description="Additional tag numbers to combine; the URL path tag is always included. At least 2 distinct tags are required overall.",
    )
    note: Optional[str] = Field(None, max_length=100, description="Optional label e.g. 'Half set + tops'")


class StockSetUnlinkRequest(BaseModel):
    """Remove the whole set link or just one member."""

    tag_number: Optional[int] = Field(
        None,
        description="Remove only this tag from the set. Omit to dissolve the whole set.",
    )


class StockSetInfo(BaseModel):
    """One set with its member items."""

    set_group_id: str
    note: Optional[str] = None
    members: List[StockItem]


def _generate_set_group_id(tag_numbers: List[int]) -> str:
    """Deterministic, readable group id from sorted member tags, e.g. 'SET-14646-14647'."""
    return "SET-" + "-".join(str(t) for t in sorted(tag_numbers))


def _stock_set_atomic_write_filter(tag_number: int) -> dict:
    return {
        "tag_number": tag_number,
        "deleted_at": None,
        "invoice_id": None,
        "status": {"$nin": [StockStatus.SOLD.value, StockStatus.MELTED.value]},
    }


@router.post("/{tag_number}/set-link", response_model=StockSetInfo)
async def link_stock_set(
    tag_number: int,
    payload: StockSetLinkRequest,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    """Combine stock tags into one set (e.g. half set + tops).

    Every member gets the same set_group_id and the full member tag list, so
    stock, POS, and reports can show the combination. Members stay sellable
    separately; the set link is informational and never blocks billing.
    """
    all_tags = list({int(t) for t in payload.tag_numbers} | {int(tag_number)})
    if len(all_tags) < 2:
        raise HTTPException(status_code=400, detail="Pick at least 2 different tags to combine")
    if len(all_tags) > 10:
        raise HTTPException(status_code=400, detail="A set can combine at most 10 tags")

    for tag in all_tags:
        item = await database.db.stock_items.find_one({
            "tag_number": tag,
            "deleted_at": None,
        })
        if not item:
            raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag}")
        if item.get("invoice_id") or item.get("status") == StockStatus.SOLD.value:
            raise HTTPException(status_code=409, detail=f"Tag {tag} is already sold and cannot join a set")

    # Reject re-linking a tag that is already in a *different* set, so staff must
    # unlink first instead of silently splitting an existing combination.
    existing_ids = {
        item.get("set_group_id")
        for tag in all_tags
        for item in [await database.db.stock_items.find_one({
            "tag_number": tag,
            "deleted_at": None,
        }, {"set_group_id": 1})]
        if item and item.get("set_group_id")
    }
    if len(existing_ids) > 1:
        raise HTTPException(
            status_code=409,
            detail="Some of these tags already belong to different sets. Unlink them first.",
        )

    set_group_id = existing_ids.pop() if existing_ids else _generate_set_group_id(all_tags)
    note = (payload.note or "").strip()[:100] or None

    # Collect every member already recorded under this group id (when extending
    # an existing set) plus the newly requested tags, so the stored member list
    # is a merge rather than a replacement.
    existing_member_tags: set[int] = set(all_tags)
    if set_group_id:
        async for doc in database.db.stock_items.find(
            {"set_group_id": set_group_id, "deleted_at": None}, {"tag_number": 1}
        ):
            try:
                existing_member_tags.add(int(doc.get("tag_number")))
            except (TypeError, ValueError):
                continue
    member_tags = sorted(existing_member_tags)
    if len(member_tags) > 10:
        raise HTTPException(status_code=400, detail="A set can combine at most 10 tags")

    now = get_ist_now_isoformat()
    updated = 0
    for tag in member_tags:
        result = await database.db.stock_items.update_one(
            _stock_set_atomic_write_filter(tag),
            {"$set": {
                "set_group_id": set_group_id,
                "set_member_tags": member_tags,
                "set_note": note,
                "last_modified": now,
                "modified_by": current_user["username"],
            }},
        )
        updated += result.modified_count
    if updated != len(member_tags):
        raise HTTPException(
            status_code=409,
            detail="A member changed state (sold/deleted) while linking. Refresh and retry.",
        )

    members = []
    for tag in member_tags:
        doc = await database.db.stock_items.find_one({"tag_number": tag, "deleted_at": None})
        if doc:
            members.append(StockItem(**doc))
    members.sort(key=lambda m: m.tag_number)

    await create_audit_log(
        action="stock_set_link",
        resource_type="stock_item",
        user=current_user,
        details={
            "set_group_id": set_group_id,
            "member_tags": member_tags,
            "note": note,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return StockSetInfo(set_group_id=set_group_id, note=note, members=members)


@router.post("/{tag_number}/set-unlink")
async def unlink_stock_set(
    tag_number: int,
    payload: StockSetUnlinkRequest,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    """Remove one tag from its set, or dissolve the whole set when no tag is given."""
    anchor = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not anchor:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    set_group_id = anchor.get("set_group_id")
    if not set_group_id:
        raise HTTPException(status_code=409, detail=f"Tag {tag_number} is not part of a set")

    member_tags = [int(t) for t in (anchor.get("set_member_tags") or [])] or [tag_number]
    if payload.tag_number is not None:
        if int(payload.tag_number) not in member_tags:
            raise HTTPException(
                status_code=400,
                detail=f"Tag {payload.tag_number} is not a member of set {set_group_id}",
            )
        remaining_tags = sorted(t for t in member_tags if t != int(payload.tag_number))
    else:
        remaining_tags = []

    now = get_ist_now_isoformat()
    # Dissolve the whole set when fewer than 2 members would remain — a one-piece
    # "set" is meaningless and would linger as noise in the stock list.
    targets_to_clear = member_tags if len(remaining_tags) < 2 else [int(payload.tag_number)]
    for tag in targets_to_clear:
        await database.db.stock_items.update_one(
            {"tag_number": tag},
            {"$set": {
                "set_group_id": None,
                "set_member_tags": [],
                "set_note": None,
                "last_modified": now,
                "modified_by": current_user["username"],
            }},
        )
    if len(remaining_tags) >= 2:
        await database.db.stock_items.update_many(
            {"tag_number": {"$in": remaining_tags}, "deleted_at": None},
            {"$set": {
                "set_member_tags": remaining_tags,
                "last_modified": now,
                "modified_by": current_user["username"],
            }},
        )

    await create_audit_log(
        action="stock_set_unlink",
        resource_type="stock_item",
        user=current_user,
        details={
            "set_group_id": set_group_id,
            "removed_tag": payload.tag_number if payload.tag_number is not None else None,
            "remaining_tags": remaining_tags,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    if len(remaining_tags) >= 2:
        return {"message": f"Tag {payload.tag_number} removed from set {set_group_id}", "remaining_tags": remaining_tags}
    return {"message": f"Set {set_group_id} dissolved", "remaining_tags": []}


@router.get("/sets/{set_group_id}", response_model=StockSetInfo)
async def get_stock_set(
    set_group_id: str,
    current_user: dict = Depends(require_stock_view),
):
    """Return every live item that carries this set group id."""
    del current_user
    docs = await database.db.stock_items.find({
        "set_group_id": set_group_id,
        "deleted_at": None,
    }).sort("tag_number", 1).to_list(50)
    if not docs:
        raise HTTPException(status_code=404, detail=f"Set not found: {set_group_id}")
    members = [StockItem(**doc) for doc in docs]
    return StockSetInfo(
        set_group_id=set_group_id,
        note=next((m.set_note for m in members if m.set_note), None),
        members=members,
    )


# ============================================================================
# STATISTICS & REPORTS
# ============================================================================
@router.get("/stats/summary")
async def get_stock_stats(
    request: Request,
    current_user: dict = Depends(require_stock_view)
):
    """Get stock statistics summary"""
    pipeline = [
        {"$match": {"deleted_at": None}},
        {
            "$group": {
                "_id": "$status",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"},
            }
        }
    ]

    status_stats = await database.db.stock_items.aggregate(pipeline).to_list(100)

    # Get category breakdown
    category_pipeline = [
        {"$match": {"deleted_at": None}},
        {
            "$group": {
                "_id": "$category",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"}
            }
        },
        {"$sort": {"count": -1}},
        {"$limit": 10}
    ]

    category_stats = await database.db.stock_items.aggregate(category_pipeline).to_list(10)

    # Total counts
    total_items = await database.db.stock_items.count_documents({
        "deleted_at": None,
        "status": StockStatus.IN_STOCK.value,
    })
    ready_items = await database.db.stock_items.count_documents({
        "deleted_at": None,
        "status": StockStatus.IN_STOCK.value,
        "$or": [
            {"tag_workflow_required": {"$ne": True}},
            {"tag_workflow_state": "attached_tallied"},
            {"tag_workflow_state": "allow_no_tag_sale"},
        ],
    })
    tag_pending_items = await database.db.stock_items.count_documents({
        "deleted_at": None,
        "status": {"$nin": [StockStatus.MELTED.value, StockStatus.SOLD.value]},
        "tag_workflow_required": True,
        "tag_workflow_state": {"$nin": ["attached_tallied", "allow_no_tag_sale"]},
    })
    total_weight = sum(s.get("total_weight", 0) for s in status_stats if s["_id"] == StockStatus.IN_STOCK.value)

    return {
        "total_items_in_stock": total_items,
        "ready_items_in_stock": ready_items,
        "tag_pending_items": tag_pending_items,
        "total_weight_grams": total_weight,
        "by_status": status_stats,
        "by_category": category_stats
    }


# ============================================================================
# LABEL/ZPL ENDPOINTS
# ============================================================================
@router.get("/{tag_number}/zpl")
async def get_label_zpl(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_stock_print)
):
    """
    Generate ZPL code for printing label on Zebra ZD220.
    Label size: 81mm x 12mm. Barcode encodes the tag number directly.
    """
    item = await database.db.stock_items.find_one({
        "tag_number": tag_number,
        "deleted_at": None,
    })
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    # ZPL template for 81mm x 12mm label
    # Left ~20mm: pre-printed BIS logo (physical label has it)
    # The barcode encodes the tag_number integer as a string — scanner returns e.g. "1058"
    zpl = f"""^XA
^FX Settings
^PW648^LL96^CI28
^FX Line 1: Product Name
^FO80,5^A0N,20,20^FD{item['item_name'][:30]}^FS
^FX Line 2: Weights
^FO80,28^A0N,18,18^FDGW:{item['gross_weight_grams']:.3f}g NW:{item['net_weight_grams']:.3f}g^FS
^FX Line 3: Making + Charges
^FO80,50^A0N,16,16^FDMC:{item['making_code']}|D:{item['diamond_charges']:.0f}|R:{item['rhodium_charges']:.0f}^FS
^FX Line 4: Size + HUID
^FO80,70^A0N,16,16^FDS:{item['size'] or '-'}^FS
^FO400,70^A0N,16,16^FDHUID:{item['huid'] or 'N/A'}^FS
^FX Barcode (right side) — encodes tag_number
^FO480,10^BY2,2,50^BCN,50,N,N,N^FD{item['tag_number']}^FS
^FO480,65^A0N,20,20^FD{item['tag_number']}^FS
^XZ"""

    return {
        "tag_number": item["tag_number"],
        "zpl": zpl,
        "label_size_mm": {"width": 81, "height": 12},
        "printer": "Zebra ZD220"
    }


# ============================================================================
# SYSTEM SETTINGS - PRINT MODE & TAG COUNTER
# ============================================================================
@router.get("/settings/print-mode")
async def get_print_mode_setting(
    current_user: dict = Depends(require_stock_view),
):
    """Get the global print mode toggle. When disabled, NO tag printing occurs
    system-wide — stock entry, import, and manual print all skip job creation.

    This allows entering items with pre-printed tags without triggering the
    printer. Default: enabled (printing allowed).
    """
    setting = await database.db.settings.find_one({"key": "print_mode_enabled"})
    enabled = setting.get("value", True) if setting else True
    return {
        "print_mode_enabled": enabled,
        "updated_by": setting.get("updated_by") if setting else None,
        "updated_at": setting.get("updated_at") if setting else None,
    }


class PrintModeUpdate(BaseModel):
    enabled: bool


class BulkPrintRequest(BaseModel):
    tag_numbers: List[int] = Field(..., min_length=1, max_length=500)
    force_reprint: bool = False
    reason: Optional[str] = None


class TagCounterResetRequest(BaseModel):
    new_value: int
@router.patch("/settings/print-mode")
async def update_print_mode_setting(
    payload: PrintModeUpdate,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Toggle print mode globally. Admin-only. Disabling print mode prevents
    all tag print jobs from being created — useful when entering stock with
    pre-printed tags or during printer maintenance.
    """
    enabled = payload.enabled
    now = get_ist_now_isoformat()
    await database.db.settings.update_one(
        {"key": "print_mode_enabled"},
        {
            "$set": {
                "value": enabled,
                "updated_by": current_user["username"],
                "updated_at": now,
            }
        },
        upsert=True,
    )

    await create_audit_log(
        action="print_mode_toggled",
        resource_type="system_setting",
        resource_id="print_mode_enabled",
        user=current_user,
        details={"enabled": enabled},
        ip_address=request.client.host if request.client else "unknown",
    )

    return {
        "print_mode_enabled": enabled,
        "updated_by": current_user["username"],
        "updated_at": now,
    }
# ============================================================================
# LABEL PROFILES - tag size + print settings per physical tag type
# ============================================================================
class LabelProfileActivateRequest(BaseModel):
    name: str = Field(..., max_length=60)


@router.get("/label-profiles/active")
async def get_active_label_profile(
    current_user: dict = Depends(require_stock_view),
):
    """Full settings of the profile that new print jobs will use."""
    return await label_profiles.get_profile()


@router.put("/label-profiles/active")
async def set_active_label_profile(
    payload: LabelProfileActivateRequest,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Choose which tag profile every new print job uses. Admin-only."""
    try:
        profile = await label_profiles.get_profile(payload.name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    await label_profiles.set_active_profile_name(profile["profile"])
    await create_audit_log(
        action="label_profile_activated",
        resource_type="system_setting",
        resource_id=profile["profile"],
        user=current_user,
        details={"profile": profile["profile"]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return await label_profiles.get_profile()


class LabelProfileCreateRequest(BaseModel):
    name: str = Field(..., max_length=60)
    display_name: Optional[str] = Field(None, max_length=120)
    copy_from: Optional[str] = Field(None, max_length=60)


@router.post("/label-profiles")
async def create_label_profile(
    payload: LabelProfileCreateRequest,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Create a new tag by copying an existing one. Admin-only."""
    try:
        created = await label_profiles.create_profile(
            payload.name,
            copy_from=payload.copy_from,
            display_name=payload.display_name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    await create_audit_log(
        action="label_profile_created",
        resource_type="system_setting",
        resource_id=created["profile"],
        user=current_user,
        details={"copy_from": payload.copy_from},
        ip_address=request.client.host if request.client else "unknown",
    )
    return created


@router.delete("/label-profiles/{name}")
async def delete_label_profile(
    name: str,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Delete a tag that was created in the app. Admin-only."""
    try:
        await label_profiles.delete_profile(name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    await create_audit_log(
        action="label_profile_deleted",
        resource_type="system_setting",
        resource_id=name,
        user=current_user,
        details={"profile": name},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"deleted": name}


@router.get("/label-profiles/{name}")
async def get_label_profile(
    name: str,
    current_user: dict = Depends(require_stock_view),
):
    """Full settings of one label profile."""
    try:
        return await label_profiles.get_profile(name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/label-profiles/{name}")
async def update_label_profile(
    name: str,
    payload: dict,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Tune a profile's size / gap / direction / density / speed / EPC. Admin-only.

    Saved as an override in settings; the shipped file defaults stay intact and
    can be restored with the reset endpoint.
    """
    try:
        updated = await label_profiles.save_profile_override(name, payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await create_audit_log(
        action="label_profile_updated",
        resource_type="system_setting",
        resource_id=name,
        user=current_user,
        details={"fields": sorted(payload.keys())},
        ip_address=request.client.host if request.client else "unknown",
    )
    return updated


@router.post("/label-profiles/{name}/reset")
async def reset_label_profile(
    name: str,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Discard UI overrides and fall back to the shipped file defaults. Admin-only."""
    try:
        restored = await label_profiles.clear_profile_override(name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    await create_audit_log(
        action="label_profile_reset",
        resource_type="system_setting",
        resource_id=name,
        user=current_user,
        details={"profile": name},
        ip_address=request.client.host if request.client else "unknown",
    )
    return restored


class LabelPreviewRequest(BaseModel):
    tag_number: int = Field(14001, ge=0, le=99_999_999)
    item_name: str = Field("RING", max_length=20)
    purity: str = Field("22K", max_length=8)
    touch: str = Field("916", max_length=8)
    metal: str = Field("gold", max_length=20)
    gross_weight_grams: float = 2.329
    net_weight_grams: float = 2.204
    huid: str = Field("DKDIW9", max_length=16)
    size: str = Field("20", max_length=12)


@router.post("/label-profiles/{name}/preview")
async def preview_label_profile(
    name: str,
    payload: Optional[LabelPreviewRequest] = None,
    current_user: dict = Depends(require_stock_view),
):
    """Render a sample label's printer data for one profile.

    Read-only: nothing is queued for printing and no stock item is touched. The
    logo bitmap is omitted so the output stays human-readable. Use it to sanity
    check a new tag's size / X-Y before printing real tags.
    """
    try:
        profile = await label_profiles.get_profile(name)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    sample = (payload or LabelPreviewRequest()).model_dump()
    tspl, epc = build_rfid_tspl(sample, profile=profile, include_logo=False)
    size = (profile.get("tspl") or {}).get("size_mm") or [103.0, 36.0]
    return {
        "profile": profile["profile"],
        "verified": bool(profile.get("verified")),
        "rfid_epc": epc,
        "size_mm": {"width": size[0], "height": size[1]},
        "tspl": tspl,
    }


@router.post("/print-jobs/bulk")
async def queue_rfid_print_jobs_bulk_from_existing(
    payload: BulkPrintRequest,
    request: Request = None,
    current_user: dict = Depends(require_stock_print),
):
    """Bulk print RFID tags for existing stock items. Queues print jobs for
    all provided tag numbers in a single group. Skips items that are already
    printed unless force_reprint=True (admin-only).

    Returns summary of queued, skipped, and failed items.
    """
    tag_numbers = payload.tag_numbers
    force_reprint = payload.force_reprint
    reason = payload.reason

    if force_reprint and current_user.get("role") != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only admin can force reprint of already-printed tags"
        )

    # Check print mode
    print_setting = await database.db.settings.find_one({"key": "print_mode_enabled"})
    print_enabled = print_setting.get("value", True) if print_setting else True
    if not print_enabled:
        return {
            "queued": 0,
            "skipped": len(tag_numbers),
            "failed": 0,
            "print_mode_disabled": True,
            "message": "Print mode is disabled system-wide. Enable it in settings to print tags.",
        }

    if len(tag_numbers) > 500:
        raise HTTPException(status_code=400, detail="Maximum 500 tags per bulk print")

    queued, skipped, failed = [], [], []
    group_id = f"bulk:{uuid.uuid4()}"
    now = get_ist_now_isoformat()

    for seq, tag_num in enumerate(tag_numbers, start=1):
        item = await database.db.stock_items.find_one({"tag_number": tag_num, "deleted_at": None})
        if not item:
            failed.append({"tag_number": tag_num, "reason": "not_found"})
            continue

        unavailable = _stock_item_unavailable_reason(item)
        if unavailable:
            failed.append({"tag_number": tag_num, "reason": unavailable})
            continue

        # Skip already-printed unless forcing
        if item.get("rfid_epc") and not force_reprint:
            skipped.append({"tag_number": tag_num, "reason": "already_printed"})
            continue

        # Generate EPC
        epc = item.get("rfid_epc")
        if not epc:
            epc = tag_number_to_epc(tag_num)

        profile = await label_profiles.get_profile()
        tspl, _ = build_rfid_tspl(item, profile=profile)

        job = {
            "id": str(uuid.uuid4()),
            "type": "stock_rfid_tag",
            "tag_number": tag_num,
            "stock_item_id": str(item.get("id") or tag_num),
            "printer": RFID_PRINTER_NAME,
            "command_language": "TSPL",
            "tspl": tspl,
            "rfid_epc": epc,
            "tag_print_reason": reason or "bulk_print",
            "copies": 1,
            "status": "queued",
            "active": True,
            "attempts": 0,
            "created_at": now,
            "created_by": current_user["username"],
            "claimed_at": None,
            "claimed_by": None,
            "printed_at": None,
            "error": None,
            "force_reprint": force_reprint,
            "reprint_reason": reason if force_reprint else None,
            "resolves_unknown_job_id": None,
            "queue_group_id": group_id,
            "queue_sequence": seq,
        }

        try:
            await database.db.print_jobs.insert_one(dict(job))
            await _sync_print_job_to_stock(job, current_user["username"])
            queued.append(tag_num)
        except Exception as e:
            failed.append({"tag_number": tag_num, "reason": str(e)})

    await create_audit_log(
        action="stock_rfid_bulk_print_queued",
        resource_type="print_job_group",
        resource_id=group_id,
        user=current_user,
        details={
            "queued": len(queued),
            "skipped": len(skipped),
            "failed": len(failed),
            "force_reprint": force_reprint,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return {
        "group_id": group_id,
        "queued": len(queued),
        "skipped": len(skipped),
        "failed": len(failed),
        "queued_tags": queued,
        "skipped_items": skipped,
        "failed_items": failed,
    }
@router.post("/settings/reset-tag-counter")
async def reset_tag_counter(
    payload: TagCounterResetRequest,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Reset the tag number counter to a specific value. Admin-only, irreversible.

    Use case: After deleting wrongly-entered stock, reset the counter to reuse
    those tag numbers. The system enforces that new_value must be >= highest
    existing tag to prevent collisions.

    Safety: checks highest tag_number in stock_items before allowing reset.
    """
    new_value = payload.new_value
    if new_value < NEW_STOCK_TAG_NUMBER_START:
        raise HTTPException(
            status_code=400,
            detail=f"Counter must be >= {NEW_STOCK_TAG_NUMBER_START} (import range is 1001-13999)"
        )

    # Safety check: new value must not collide with existing stock
    highest = await database.db.stock_items.find_one(
        {"deleted_at": None},
        {"tag_number": 1},
        sort=[("tag_number", -1)]
    )
    highest_tag = highest.get("tag_number", 0) if highest else 0

    if new_value <= highest_tag:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot reset to {new_value}: highest existing tag is {highest_tag}. New value must be > {highest_tag} to avoid collisions."
        )

    now = get_ist_now_isoformat()
    old_counter = await database.db.counters.find_one({"_id": TAG_NUMBER_COUNTER_KEY})
    old_sequence = int((old_counter or {}).get("sequence_value", 0))
    old_value = old_sequence + NEW_STOCK_TAG_NUMBER_START
    if new_value < old_value:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot move the tag counter backwards from {old_value} to {new_value}; this could reuse a live tag.",
        )
    # The allocator increments sequence_value before adding its offset. Set the
    # preceding sequence so the next allocation returns exactly new_value.
    next_sequence = new_value - NEW_STOCK_TAG_NUMBER_START

    # Compare-and-set prevents a concurrent stock allocation from being
    # overwritten by this reset after the safety checks have completed.
    counter_update = await database.db.counters.update_one(
        {"_id": TAG_NUMBER_COUNTER_KEY, "sequence_value": old_sequence},
        {"$set": {"sequence_value": next_sequence, "updated_at": now, "updated_by": current_user["username"]}},
        upsert=old_counter is None,
    )
    if old_counter is not None and counter_update.modified_count != 1:
        raise HTTPException(status_code=409, detail="Tag counter changed while checking it; no reset was applied. Refresh and try again.")

    await create_audit_log(
        action="tag_counter_reset",
        resource_type="system_setting",
        resource_id=TAG_NUMBER_COUNTER_KEY,
        user=current_user,
        details={
            "old_value": old_value,
            "new_value": new_value,
            "highest_existing_tag": highest_tag,
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return {
        "counter": TAG_NUMBER_COUNTER_KEY,
        "old_value": old_value,
        "new_value": new_value,
        "highest_existing_tag": highest_tag,
        "updated_by": current_user["username"],
        "updated_at": now,
    }
