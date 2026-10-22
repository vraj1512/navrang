"""Stock photo gallery and customer-safe sharing endpoints."""

from datetime import datetime, timedelta, timezone
import base64
import hashlib
import hmac
import logging
import math
import re
import secrets
from typing import Literal, Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, model_validator
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.config import Config
from app.dependencies import require_stock_edit, require_stock_view
from app.services.r2_service import extract_r2_key_from_url, generate_presigned_url
from app.services.stock_gallery_pricing import calculate_stock_estimate, snapshot_profile
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now
from app.utils.security import sanitize_mongodb_input


router = APIRouter(prefix="/stock-gallery", tags=["Stock Gallery"])
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


MAX_PREVIEW_ITEMS = 1000
# A share holds exactly what the public viewer can render. The old fixed 200
# refused a legitimate "all pieces under 4g" slice of 492 while the viewer was
# already built for 1000.
MAX_SHARE_ITEMS = MAX_PREVIEW_ITEMS
PUBLIC_IMAGE_TTL_SECONDS = 900
SHARE_HISTORY_DAYS = 90
# A 4-digit PIN is 10,000 guesses. Lock the share, not just the IP.
PIN_MAX_ATTEMPTS = 5
PIN_LOCKOUT_MINUTES = 15
SHARE_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{24,80}$")


def _utc_iso(value):
    """Mongo returns naive UTC. Without an offset the browser reads it as local
    time, which showed a 7:11 pm link as 1:41 pm."""
    if not value:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()
PIN_PATTERN = re.compile(r"^\d{4,6}$")
PRICE_MODES = {"hidden", "live", "locked"}
RULE_TYPES = {"item", "Fixed", "/g", "%"}


def _fernet() -> Fernet:
    # SECURITY FIX: Use a dedicated Fernet key for gallery tokens, not the JWT secret.
    raw_key = Config.GALLERY_ENCRYPTION_KEY or Config.JWT_SECRET_KEY
    key = base64.urlsafe_b64encode(hashlib.sha256(raw_key.encode("utf-8")).digest())
    return Fernet(key)


def _encrypt_token(token: str) -> str:
    return _fernet().encrypt(token.encode("utf-8")).decode("ascii")


def _decrypt_token(ciphertext: Optional[str]) -> Optional[str]:
    if not ciphertext:
        return None
    try:
        return _fernet().decrypt(ciphertext.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, TypeError):
        return None


def _hash_pin(pin: str, salt: Optional[bytes] = None) -> tuple[str, str]:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 120_000)
    return base64.b64encode(salt).decode("ascii"), base64.b64encode(digest).decode("ascii")


def _verify_pin(pin: str, salt_b64: str, digest_b64: str) -> bool:
    try:
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
    except Exception:
        return False
    actual = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 120_000)
    return hmac.compare_digest(actual, expected)


def _privacy_headers(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, private, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    response.headers["Referrer-Policy"] = "no-referrer"


class GalleryShareFilters(BaseModel):
    category: Optional[str] = Field(None, max_length=100)
    purity: Optional[str] = Field(None, max_length=30)
    min_weight: Optional[float] = Field(None, ge=0)
    max_weight: Optional[float] = Field(None, ge=0)
    search: Optional[str] = Field(None, max_length=100)
    sort: Literal["newest", "weight_low", "weight_high", "tag_new", "tag_old"] = "newest"

    @model_validator(mode="after")
    def validate_weight_range(self):
        if self.min_weight is not None and self.max_weight is not None:
            if self.min_weight > self.max_weight:
                raise ValueError("Minimum weight cannot exceed maximum weight")
        return self


class PricingRuleInput(BaseModel):
    category: Optional[str] = Field(None, max_length=100)
    purity: Optional[str] = Field(None, max_length=30)
    tag_numbers: list[int] = Field(default_factory=list, max_length=MAX_SHARE_ITEMS)
    charge_type: Literal["item", "Fixed", "/g", "%"] = "item"
    rate: float = Field(0, ge=0, le=10_000_000)

    @model_validator(mode="after")
    def validate_rule(self):
        if self.charge_type == "%" and self.rate > 100:
            raise ValueError("Percentage making rate cannot exceed 100")
        self.tag_numbers = list(dict.fromkeys(self.tag_numbers))
        return self


class PricingProfileRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    effective_date: Optional[str] = None
    default_rule: PricingRuleInput = Field(default_factory=PricingRuleInput)
    rules: list[PricingRuleInput] = Field(default_factory=list, max_length=100)
    is_default: bool = False

    @model_validator(mode="after")
    def validate_override_selectors(self):
        for rule in self.rules:
            if not rule.category and not rule.purity and not rule.tag_numbers:
                raise ValueError("Each override needs a category, purity, or stock tag")
        return self


class CreateGalleryShareRequest(BaseModel):
    tag_numbers: list[int] = Field(default_factory=list, max_length=MAX_SHARE_ITEMS)
    filters: Optional[GalleryShareFilters] = None
    title: Optional[str] = Field(None, max_length=80)
    recipient_name: Optional[str] = Field(None, max_length=100)
    recipient_phone: Optional[str] = Field(None, max_length=30)
    recipient_notes: Optional[str] = Field(None, max_length=250)
    customer_label: Optional[str] = Field(None, max_length=80)
    pin: Optional[str] = Field(None, min_length=4, max_length=6)
    watermark_customer: bool = False
    price_mode: Literal["hidden", "live", "locked"] = "hidden"
    pricing_profile_id: Optional[str] = Field(None, max_length=80)
    show_rate: bool = True
    show_breakdown: bool = False
    round_to: Literal[1, 10, 100, 500, 1000] = 100
    expires_in_days: int = Field(7, ge=1, le=30)

    @model_validator(mode="after")
    def require_selection_or_filters(self):
        if not self.tag_numbers and self.filters is None:
            raise ValueError("Select stock items or provide gallery filters")
        self.tag_numbers = list(dict.fromkeys(self.tag_numbers))
        if self.pin and not PIN_PATTERN.fullmatch(self.pin):
            raise ValueError("PIN must contain 4 to 6 digits")
        if self.watermark_customer and not (self.customer_label or "").strip():
            raise ValueError("Customer name is required for watermarking")
        return self


class UpdateGalleryShareRequest(BaseModel):
    title: Optional[str] = Field(None, max_length=80)
    recipient_name: Optional[str] = Field(None, max_length=100)
    recipient_phone: Optional[str] = Field(None, max_length=30)
    recipient_notes: Optional[str] = Field(None, max_length=250)
    customer_label: Optional[str] = Field(None, max_length=80)
    tag_numbers: Optional[list[int]] = Field(None, max_length=MAX_SHARE_ITEMS)
    expires_in_days: Optional[int] = Field(None, ge=1, le=30)
    expires_at: Optional[datetime] = None
    revoke: Optional[bool] = None
    reactivate: bool = False
    pin: Optional[str] = Field(None, min_length=4, max_length=6)
    clear_pin: bool = False
    watermark_customer: Optional[bool] = None
    price_mode: Optional[Literal["hidden", "live", "locked"]] = None
    pricing_profile_id: Optional[str] = Field(None, max_length=80)
    show_rate: Optional[bool] = None
    show_breakdown: Optional[bool] = None
    round_to: Optional[Literal[1, 10, 100, 500, 1000]] = None

    @model_validator(mode="after")
    def validate_update(self):
        if self.pin and not PIN_PATTERN.fullmatch(self.pin):
            raise ValueError("PIN must contain 4 to 6 digits")
        if self.pin and self.clear_pin:
            raise ValueError("Choose either a new PIN or remove the PIN")
        return self


class DuplicateGalleryShareRequest(BaseModel):
    pin: Optional[str] = Field(None, min_length=4, max_length=6)

    @model_validator(mode="after")
    def validate_pin(self):
        if self.pin and not PIN_PATTERN.fullmatch(self.pin):
            raise ValueError("PIN must contain 4 to 6 digits")
        return self


class UnlockGalleryRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6)
    refresh: bool = False


def _live_photo_query() -> dict:
    return {
        "deleted_at": None,
        "status": "in_stock",
        "invoice_id": None,
        "image_urls": {"$exists": True, "$type": "array", "$ne": []},
    }


def _build_gallery_query(
    *,
    category: Optional[str] = None,
    purity: Optional[str] = None,
    min_weight: Optional[float] = None,
    max_weight: Optional[float] = None,
    search: Optional[str] = None,
) -> dict:
    query = _live_photo_query()

    if category:
        clean_category = str(sanitize_mongodb_input(category)).strip()
        query["category"] = {
            "$regex": f"^{re.escape(clean_category)}$",
            "$options": "i",
        }
    if purity:
        clean_purity = str(sanitize_mongodb_input(purity)).strip()
        query["purity"] = {
            "$regex": f"^{re.escape(clean_purity)}$",
            "$options": "i",
        }
    if min_weight is not None or max_weight is not None:
        weight_filter = {}
        if min_weight is not None:
            weight_filter["$gte"] = min_weight
        if max_weight is not None:
            weight_filter["$lte"] = max_weight
        query["net_weight_grams"] = weight_filter
    if search:
        clean_search = str(sanitize_mongodb_input(search)).strip()
        escaped = re.escape(clean_search)
        conditions = [
            {"item_name": {"$regex": escaped, "$options": "i"}},
            {"category": {"$regex": escaped, "$options": "i"}},
            {"size": {"$regex": escaped, "$options": "i"}},
        ]
        if clean_search.isdigit():
            conditions.append({"tag_number": int(clean_search)})
        query["$or"] = conditions

    return query


def _sort_spec(sort: str) -> list[tuple[str, int]]:
    return {
        "weight_low": [("net_weight_grams", 1), ("tag_number", -1)],
        "weight_high": [("net_weight_grams", -1), ("tag_number", -1)],
        "tag_new": [("tag_number", -1)],
        "tag_old": [("tag_number", 1)],
        "newest": [("entry_date", -1), ("tag_number", -1)],
    }.get(sort, [("entry_date", -1), ("tag_number", -1)])


def _image_key(raw_url: str) -> Optional[str]:
    if not raw_url:
        return None
    if raw_url.startswith("/api/images/"):
        return raw_url[len("/api/images/"):]
    key = extract_r2_key_from_url(raw_url)
    if key and key.startswith("http"):
        from urllib.parse import urlparse

        return urlparse(key).path.lstrip("/") or None
    return key or None


def _internal_item(item: dict) -> dict:
    image_urls = item.get("image_urls") or []
    return {
        "tag_number": item.get("tag_number"),
        "item_name": (item.get("item_name") or "Jewellery").strip(),
        "category": (item.get("category") or "Other").strip(),
        "purity": item.get("purity"),
        "net_weight_grams": item.get("net_weight_grams"),
        "gross_weight_grams": item.get("gross_weight_grams"),
        "size": item.get("size"),
        "location": item.get("location"),
        "shelf": item.get("shelf"),
        "storage_location_name": item.get("storage_location_name"),
        "image_urls": image_urls,
        "image_rotations": (item.get("image_rotations") or [])[:len(image_urls)],
        "thumbnail_url": item.get("thumbnail_url") or (image_urls or [None])[0],
        "entry_date": item.get("entry_date"),
    }


def _customer_item(item: dict, rate_doc: Optional[dict] = None, share: Optional[dict] = None) -> dict:
    signed_images = []
    signed_rotations = []
    raw_urls = item.get("image_urls") or []
    rotations = item.get("image_rotations") or []
    seen_urls = set()
    for image_index, raw_url in enumerate(raw_urls):
        if raw_url in seen_urls:
            continue
        seen_urls.add(raw_url)
        key = _image_key(raw_url)
        if key:
            try:
                signed_images.append(generate_presigned_url(key, PUBLIC_IMAGE_TTL_SECONDS))
                signed_rotations.append(rotations[image_index] if image_index < len(rotations) else 0)
            except Exception as exc:
                logging.warning("Skipping unavailable stock gallery image %s: %s", key, exc)

    result = {
        "tag_number": item.get("tag_number"),
        "item_name": (item.get("item_name") or "Jewellery").strip(),
        "category": (item.get("category") or "Other").strip(),
        "purity": item.get("purity"),
        "net_weight_grams": item.get("net_weight_grams"),
        "gross_weight_grams": item.get("gross_weight_grams"),
        "size": item.get("size"),
        "image_urls": signed_images,
        "image_rotations": signed_rotations,
    }
    share = share or {}
    if share.get("price_mode") in {"live", "locked"}:
        estimate = calculate_stock_estimate(
            item,
            rate_doc,
            share.get("pricing_snapshot"),
            round_to=int(share.get("round_to") or 100),
            include_breakdown=bool(share.get("show_breakdown")),
        )
        if estimate:
            result["estimate"] = {
                "estimated_total": estimate["estimated_total"],
                "includes_gst": estimate["includes_gst"],
                "rounded_to": estimate["rounded_to"],
            }
            if estimate.get("breakdown"):
                result["estimate"]["breakdown"] = estimate["breakdown"]
    return result


async def _get_today_rate() -> Optional[dict]:
    today = get_ist_now().date().isoformat()
    return await database.db.gold_rates.find_one({"rate_date": today, "deleted_at": None}, {"_id": 0})


async def _load_pricing_profile(profile_id: Optional[str]) -> Optional[dict]:
    if not profile_id:
        return None
    profile = await database.db.gallery_pricing_profiles.find_one({
        "id": profile_id,
        "deleted_at": None,
    }, {"_id": 0})
    if not profile:
        raise HTTPException(status_code=422, detail="Selected making rate card was not found")
    return profile


async def _validate_share_tags(tag_numbers: list[int]) -> list[int]:
    unique_tags = list(dict.fromkeys(tag_numbers))[:MAX_SHARE_ITEMS]
    if not unique_tags:
        return []
    rows = await database.db.stock_items.find(
        {**_live_photo_query(), "tag_number": {"$in": unique_tags}},
        {"tag_number": 1, "_id": 0},
    ).to_list(MAX_SHARE_ITEMS)
    available = {row["tag_number"] for row in rows}
    return [tag for tag in unique_tags if tag in available]


def _share_url(share: dict) -> Optional[str]:
    token = _decrypt_token(share.get("token_ciphertext"))
    if not token:
        return None
    return f"{Config.DELIVERY_BASE_URL.rstrip('/')}/stock-gallery/s/{token}"


def _as_utc_datetime(value: Optional[datetime]) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _share_state(share: dict, now: datetime) -> str:
    if share.get("revoked_at"):
        return "revoked"
    expires_at = _as_utc_datetime(share.get("expires_at"))
    current_time = _as_utc_datetime(now) or datetime.now(timezone.utc)
    if expires_at and expires_at <= current_time:
        return "expired"
    if expires_at and expires_at <= current_time + timedelta(days=1):
        return "expiring"
    return "active"


async def _record_share_view(share: dict) -> None:
    await database.db.stock_gallery_shares.update_one(
        {"id": share["id"]},
        {"$inc": {"view_count": 1}, "$set": {"last_viewed_at": datetime.now(timezone.utc)}},
    )


async def _build_public_payload(share: dict) -> dict:
    tag_numbers = share.get("tag_numbers") or []
    rows = await database.db.stock_items.find(
        {**_live_photo_query(), "tag_number": {"$in": tag_numbers}},
        {
            "_id": 0,
            "tag_number": 1,
            "item_name": 1,
            "category": 1,
            "purity": 1,
            "net_weight_grams": 1,
            "gross_weight_grams": 1,
            "size": 1,
            "image_urls": 1,
            "image_rotations": 1,
            "making_charge_type": 1,
            "making_charge_rate": 1,
            "making_charges": 1,
            "diamond_charges": 1,
            "rhodium_charges": 1,
            "hallmark_charges": 1,
            "other_charges": 1,
            "addons": 1,
        },
    ).to_list(MAX_SHARE_ITEMS)
    by_tag = {row["tag_number"]: row for row in rows}

    rate_doc = None
    if share.get("price_mode") == "locked":
        rate_doc = share.get("gold_rate_snapshot")
    elif share.get("price_mode") == "live":
        rate_doc = await _get_today_rate()
    items = [_customer_item(by_tag[tag], rate_doc, share) for tag in tag_numbers if tag in by_tag]
    priced_items = sum(1 for item in items if item.get("estimate"))
    pricing = {
        "mode": share.get("price_mode") or "hidden",
        "available": bool(rate_doc and priced_items),
        "rate_date": rate_doc.get("rate_date") if rate_doc else None,
        "last_updated": (rate_doc.get("updated_at") or rate_doc.get("source_updated_at") or rate_doc.get("created_at")) if rate_doc else None,
        "source": rate_doc.get("source") if rate_doc else None,
        "show_rate": bool(share.get("show_rate", True)),
        "show_breakdown": bool(share.get("show_breakdown")),
        "rates": {},
        "disclaimer": "Indicative estimate based on the displayed gold rate. Final price is confirmed at billing.",
    }
    if rate_doc and share.get("show_rate", True):
        used_purities = sorted({str(item.get("purity") or "") for item in rows})
        from app.services.stock_gallery_pricing import rate_for_purity
        for purity in used_purities:
            value = rate_for_purity(rate_doc, purity)
            if value is not None:
                pricing["rates"][purity] = float(value)

    return {
        "title": share.get("title") or "Navrang Jewellers Collection",
        "customer_label": share.get("customer_label"),
        "watermark_customer": bool(share.get("watermark_customer")),
        "items": items,
        "item_count": len(items),
        "original_item_count": len(tag_numbers),
        "expires_at": _utc_iso(share["expires_at"]),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "pricing": pricing,
    }


async def _gallery_facets() -> dict:
    base = _live_photo_query()
    categories = await database.db.stock_items.aggregate([
        {"$match": base},
        {"$group": {"_id": {"$toUpper": {"$trim": {"input": "$category"}}}, "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
    ]).to_list(100)
    purities = await database.db.stock_items.aggregate([
        {"$match": base},
        {"$group": {"_id": "$purity", "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
    ]).to_list(50)
    weights = await database.db.stock_items.aggregate([
        {"$match": base},
        {"$group": {
            "_id": None,
            "min": {"$min": "$net_weight_grams"},
            "max": {"$max": "$net_weight_grams"},
        }},
    ]).to_list(1)
    weight_range = weights[0] if weights else {"min": 0, "max": 0}
    return {
        "categories": [{"value": row["_id"], "count": row["count"]} for row in categories if row.get("_id")],
        "purities": [{"value": row["_id"], "count": row["count"]} for row in purities if row.get("_id")],
        "weight_range": {"min": weight_range.get("min", 0), "max": weight_range.get("max", 0)},
    }


@router.get("")
async def list_stock_gallery(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=60),
    category: Optional[str] = Query(None, max_length=100),
    purity: Optional[str] = Query(None, max_length=30),
    min_weight: Optional[float] = Query(None, ge=0),
    max_weight: Optional[float] = Query(None, ge=0),
    search: Optional[str] = Query(None, max_length=100),
    sort: Literal["newest", "weight_low", "weight_high", "tag_new", "tag_old"] = Query("newest"),
    _: dict = Depends(require_stock_view),
):
    if min_weight is not None and max_weight is not None and min_weight > max_weight:
        raise HTTPException(status_code=422, detail="Minimum weight cannot exceed maximum weight")

    query = _build_gallery_query(
        category=category,
        purity=purity,
        min_weight=min_weight,
        max_weight=max_weight,
        search=search,
    )
    total = await database.db.stock_items.count_documents(query)
    skip = (page - 1) * page_size
    cursor = (
        database.db.stock_items.find(query, {"_id": 0})
        .sort(_sort_spec(sort))
        .skip(skip)
        .limit(page_size)
    )
    items = [_internal_item(item) async for item in cursor]

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
        "facets": await _gallery_facets(),
    }


async def _resolve_payload_tags(payload: CreateGalleryShareRequest) -> list[int]:
    if payload.tag_numbers:
        return await _validate_share_tags(payload.tag_numbers)
    filters = payload.filters or GalleryShareFilters()
    query = _build_gallery_query(
        category=filters.category,
        purity=filters.purity,
        min_weight=filters.min_weight,
        max_weight=filters.max_weight,
        search=filters.search,
    )
    total = await database.db.stock_items.count_documents(query)
    if total > MAX_SHARE_ITEMS:
        raise HTTPException(
            status_code=422,
            detail=f"This view has {total} items. Narrow the filters or select up to {MAX_SHARE_ITEMS} items.",
        )
    rows = await (
        database.db.stock_items.find(query, {"tag_number": 1, "_id": 0})
        .sort(_sort_spec(filters.sort))
        .to_list(MAX_SHARE_ITEMS)
    )
    return [row["tag_number"] for row in rows]


async def _create_share_document(
    payload: CreateGalleryShareRequest,
    current_user: dict,
    *,
    pricing_snapshot_override: Optional[dict] = None,
) -> tuple[dict, str]:
    tag_numbers = await _resolve_payload_tags(payload)
    if not tag_numbers:
        raise HTTPException(status_code=422, detail="No available stock with photos matched this share")

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=payload.expires_in_days)
    if pricing_snapshot_override is not None:
        profile = None
        pricing_snapshot = pricing_snapshot_override
    else:
        profile = await _load_pricing_profile(payload.pricing_profile_id) if payload.price_mode != "hidden" else None
        pricing_snapshot = snapshot_profile(profile)
    rate_snapshot = await _get_today_rate() if payload.price_mode == "locked" else None
    if payload.price_mode == "locked" and not rate_snapshot:
        raise HTTPException(status_code=422, detail="Today's gold rate is required to lock gallery prices")
    pin_salt = pin_hash = None
    if payload.pin:
        pin_salt, pin_hash = _hash_pin(payload.pin)

    document = {
        "id": secrets.token_hex(16),
        "token_hash": token_hash,
        "token_ciphertext": _encrypt_token(token),
        "title": (payload.title or "Navrang Jewellers Collection").strip(),
        "recipient_name": (payload.recipient_name or "").strip() or None,
        "recipient_phone": (payload.recipient_phone or "").strip() or None,
        "recipient_notes": (payload.recipient_notes or "").strip() or None,
        "customer_label": (payload.customer_label or "").strip() or None,
        "pin_salt": pin_salt,
        "pin_hash": pin_hash,
        "watermark_customer": payload.watermark_customer,
        "tag_numbers": tag_numbers,
        "price_mode": payload.price_mode,
        "pricing_profile_id": pricing_snapshot.get("profile_id"),
        "pricing_snapshot": pricing_snapshot,
        "gold_rate_snapshot": rate_snapshot,
        "show_rate": payload.show_rate,
        "show_breakdown": payload.show_breakdown,
        "round_to": payload.round_to,
        "created_by_id": str(current_user.get("id") or ""),
        "created_by": current_user.get("username"),
        "created_at": now,
        "expires_at": expires_at,
        "purge_at": expires_at + timedelta(days=SHARE_HISTORY_DAYS),
        "revoked_at": None,
        "view_count": 0,
        "last_viewed_at": None,
    }
    await database.db.stock_gallery_shares.insert_one(document)
    return document, token


@router.post("/shares")
async def create_gallery_share(
    payload: CreateGalleryShareRequest,
    request: Request,
    current_user: dict = Depends(require_stock_view),
):
    document, token = await _create_share_document(payload, current_user)

    await create_audit_log(
        action="create",
        resource_type="stock_gallery_share",
        resource_id=document["id"],
        user=current_user,
        details={
            "item_count": len(document["tag_numbers"]),
            "expires_at": _utc_iso(document["expires_at"]),
            "price_mode": document["price_mode"],
            "pin_protected": bool(document.get("pin_hash")),
            "recipient_name": document.get("recipient_name"),
        },
        ip_address=request.client.host if request.client else None,
    )

    share_path = f"/stock-gallery/s/{token}"
    base_url = Config.DELIVERY_BASE_URL.rstrip("/")
    return {
        "share_url": f"{base_url}{share_path}",
        "share_path": share_path,
        "share_id": document["id"],
        "item_count": len(document["tag_numbers"]),
        "expires_at": _utc_iso(document["expires_at"]),
    }


@router.get("/shares")
async def list_gallery_shares(
    state: Optional[Literal["active", "expiring", "expired", "revoked", "sold_out"]] = Query(None),
    _: dict = Depends(require_stock_view),
):
    shares = await database.db.stock_gallery_shares.find({}, {"_id": 0}).sort("created_at", -1).limit(200).to_list(200)
    all_tags = {tag for share in shares for tag in share.get("tag_numbers") or []}
    live_rows = await database.db.stock_items.find(
        {**_live_photo_query(), "tag_number": {"$in": list(all_tags)}},
        {"tag_number": 1, "_id": 0},
    ).to_list(MAX_SHARE_ITEMS * 5)
    live_tags = {row["tag_number"] for row in live_rows}
    now = datetime.now(timezone.utc)
    result = []
    for share in shares:
        tags = share.get("tag_numbers") or []
        available_count = sum(1 for tag in tags if tag in live_tags)
        current_state = _share_state(share, now)
        if current_state in {"active", "expiring"} and available_count == 0:
            current_state = "sold_out"
        if state and state != current_state:
            continue
        result.append({
            "id": share.get("id"),
            "title": share.get("title"),
            "recipient_name": share.get("recipient_name"),
            "recipient_phone": share.get("recipient_phone"),
            "recipient_notes": share.get("recipient_notes"),
            "customer_label": share.get("customer_label"),
            "state": current_state,
            "share_url": _share_url(share),
            "tag_numbers": tags,
            "item_count": len(tags),
            "available_count": available_count,
            "created_by": share.get("created_by"),
            "created_at": _utc_iso(share.get("created_at")),
            "expires_at": _utc_iso(share.get("expires_at")),
            "revoked_at": _utc_iso(share.get("revoked_at")),
            "view_count": share.get("view_count", 0),
            "customer_selection": share.get("customer_selection") or [],
            "customer_selection_at": _utc_iso(share.get("customer_selection_at")),
            "last_viewed_at": _utc_iso(share.get("last_viewed_at")),
            "pin_protected": bool(share.get("pin_hash")),
            "price_mode": share.get("price_mode", "hidden"),
            "pricing_profile_id": share.get("pricing_profile_id"),
            "pricing_profile_name": (share.get("pricing_snapshot") or {}).get("name"),
            "show_rate": bool(share.get("show_rate", True)),
            "show_breakdown": bool(share.get("show_breakdown")),
            "round_to": int(share.get("round_to") or 100),
            "watermark_customer": bool(share.get("watermark_customer")),
        })
    return {"shares": result, "total": len(result)}


@router.patch("/shares/{share_id}")
async def update_gallery_share(
    share_id: str,
    payload: UpdateGalleryShareRequest,
    request: Request,
    current_user: dict = Depends(require_stock_view),
):
    share = await database.db.stock_gallery_shares.find_one({"id": share_id})
    if not share:
        raise HTTPException(status_code=404, detail="Shared gallery not found")
    now = datetime.now(timezone.utc)
    updates = {}
    if payload.title is not None:
        updates["title"] = payload.title.strip() or "Navrang Jewellers Collection"
    for field in ("recipient_name", "recipient_phone", "recipient_notes"):
        if field in payload.model_fields_set:
            value = getattr(payload, field)
            updates[field] = value.strip() if value and value.strip() else None
    if payload.customer_label is not None:
        updates["customer_label"] = payload.customer_label.strip() or None
    if payload.tag_numbers is not None:
        tags = await _validate_share_tags(payload.tag_numbers)
        if not tags:
            raise HTTPException(status_code=422, detail="No available stock matched the new selection")
        updates["tag_numbers"] = tags
    if payload.expires_in_days is not None:
        expires_at = now + timedelta(days=payload.expires_in_days)
        updates.update({"expires_at": expires_at, "purge_at": expires_at + timedelta(days=SHARE_HISTORY_DAYS)})
    elif payload.expires_at is not None:
        expires_at = payload.expires_at
        if expires_at.tzinfo is None:
            raise HTTPException(status_code=422, detail="Custom expiry must include a timezone")
        expires_at = expires_at.astimezone(timezone.utc)
        if expires_at <= now:
            raise HTTPException(status_code=422, detail="Custom expiry must be in the future")
        if expires_at > now + timedelta(days=30):
            raise HTTPException(status_code=422, detail="Gallery links can expire at most 30 days from now")
        updates.update({"expires_at": expires_at, "purge_at": expires_at + timedelta(days=SHARE_HISTORY_DAYS)})
    if payload.revoke is True:
        updates["revoked_at"] = now
    elif payload.reactivate:
        if not share.get("token_ciphertext"):
            raise HTTPException(status_code=409, detail="This legacy link cannot be reactivated; duplicate it instead")
        updates["revoked_at"] = None
        if payload.expires_in_days is None and payload.expires_at is None:
            expires_at = now + timedelta(days=7)
            updates.update({"expires_at": expires_at, "purge_at": expires_at + timedelta(days=SHARE_HISTORY_DAYS)})
    if payload.pin:
        pin_salt, pin_hash = _hash_pin(payload.pin)
        updates.update({"pin_salt": pin_salt, "pin_hash": pin_hash})
    elif payload.clear_pin:
        updates.update({"pin_salt": None, "pin_hash": None})
    if payload.watermark_customer is not None:
        updates["watermark_customer"] = payload.watermark_customer
    resulting_watermark = updates.get("watermark_customer", bool(share.get("watermark_customer")))
    resulting_label = updates.get("customer_label", share.get("customer_label"))
    if resulting_watermark and not resulting_label:
        raise HTTPException(status_code=422, detail="Customer name is required for watermarking")
    pricing_profile_was_sent = "pricing_profile_id" in payload.model_fields_set
    if payload.price_mode is not None or pricing_profile_was_sent:
        mode = payload.price_mode or share.get("price_mode") or "hidden"
        if mode == "hidden":
            profile = None
            pricing_snapshot = snapshot_profile(None)
        elif pricing_profile_was_sent:
            profile = await _load_pricing_profile(payload.pricing_profile_id)
            pricing_snapshot = snapshot_profile(profile)
        else:
            profile = None
            pricing_snapshot = share.get("pricing_snapshot") or snapshot_profile(None)
        updates.update({
            "price_mode": mode,
            "pricing_profile_id": pricing_snapshot.get("profile_id"),
            "pricing_snapshot": pricing_snapshot,
            "gold_rate_snapshot": await _get_today_rate() if mode == "locked" else None,
        })
        if mode == "locked" and not updates["gold_rate_snapshot"]:
            raise HTTPException(status_code=422, detail="Today's gold rate is required to lock gallery prices")
    for field in ("show_rate", "show_breakdown", "round_to"):
        value = getattr(payload, field)
        if value is not None:
            updates[field] = value
    updates["updated_at"] = now
    await database.db.stock_gallery_shares.update_one({"id": share_id}, {"$set": updates})
    await create_audit_log(
        action="update", resource_type="stock_gallery_share", resource_id=share_id,
        user=current_user, details={"fields": sorted(updates)},
        ip_address=request.client.host if request.client else None,
    )
    return {"updated": True, "id": share_id}


@router.post("/shares/{share_id}/duplicate")
async def duplicate_gallery_share(
    share_id: str,
    duplicate_request: DuplicateGalleryShareRequest,
    current_user: dict = Depends(require_stock_view),
):
    share = await database.db.stock_gallery_shares.find_one({"id": share_id})
    if not share:
        raise HTTPException(status_code=404, detail="Shared gallery not found")
    profile_id = share.get("pricing_profile_id")
    create_request = CreateGalleryShareRequest(
        tag_numbers=share.get("tag_numbers") or [],
        title=share.get("title"),
        recipient_name=share.get("recipient_name"),
        recipient_phone=share.get("recipient_phone"),
        recipient_notes=share.get("recipient_notes"),
        customer_label=share.get("customer_label"),
        pin=duplicate_request.pin,
        watermark_customer=bool(share.get("watermark_customer")),
        price_mode=share.get("price_mode") or "hidden",
        pricing_profile_id=profile_id,
        show_rate=bool(share.get("show_rate", True)),
        show_breakdown=bool(share.get("show_breakdown")),
        round_to=int(share.get("round_to") or 100),
        expires_in_days=7,
    )
    document, token = await _create_share_document(
        create_request,
        current_user,
        pricing_snapshot_override=share.get("pricing_snapshot") or snapshot_profile(None),
    )
    return {
        "share_id": document["id"],
        "share_url": f"{Config.DELIVERY_BASE_URL.rstrip('/')}/stock-gallery/s/{token}",
        "item_count": len(document["tag_numbers"]),
        "expires_at": _utc_iso(document["expires_at"]),
    }


@router.delete("/shares/{share_id}")
async def delete_gallery_share(
    share_id: str,
    current_user: dict = Depends(require_stock_edit),
):
    """Erase a link for good. Revoked links stay in history; this removes the record."""
    result = await database.db.stock_gallery_shares.delete_one({"id": share_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Gallery link not found")
    await create_audit_log(
        action="delete",
        resource_type="stock_gallery_share",
        resource_id=share_id,
        user=current_user,
        details={"permanent": True},
        ip_address=None,
    )
    return {"deleted": True}


@router.get("/pricing-profiles")
async def list_pricing_profiles(_: dict = Depends(require_stock_view)):
    rows = await database.db.gallery_pricing_profiles.find({"deleted_at": None}, {"_id": 0}).sort(
        [("is_default", -1), ("effective_date", -1), ("created_at", -1)]
    ).to_list(100)
    return {"profiles": rows}


@router.post("/pricing-profiles")
async def create_pricing_profile(
    payload: PricingProfileRequest,
    current_user: dict = Depends(require_stock_edit),
):
    now = datetime.now(timezone.utc)
    profile_id = secrets.token_hex(12)
    effective_date = payload.effective_date or get_ist_now().date().isoformat()
    document = {
        "id": profile_id,
        "name": payload.name.strip(),
        "effective_date": effective_date,
        "default_rule": payload.default_rule.model_dump(),
        "rules": [rule.model_dump() for rule in payload.rules],
        "is_default": payload.is_default,
        "created_by_id": str(current_user.get("id") or ""),
        "created_by": current_user.get("username"),
        "created_at": now,
        "updated_at": now,
        "deleted_at": None,
    }
    await database.db.gallery_pricing_profiles.insert_one(document)
    if payload.is_default:
        await database.db.gallery_pricing_profiles.update_many(
            {"id": {"$ne": profile_id}, "deleted_at": None},
            {"$set": {"is_default": False}},
        )
    document.pop("_id", None)
    return document


@router.put("/pricing-profiles/{profile_id}")
async def update_pricing_profile(
    profile_id: str,
    payload: PricingProfileRequest,
    current_user: dict = Depends(require_stock_edit),
):
    update = {
        "name": payload.name.strip(),
        "effective_date": payload.effective_date or get_ist_now().date().isoformat(),
        "default_rule": payload.default_rule.model_dump(),
        "rules": [rule.model_dump() for rule in payload.rules],
        "is_default": payload.is_default,
        "updated_at": datetime.now(timezone.utc),
    }
    result = await database.db.gallery_pricing_profiles.update_one({"id": profile_id, "deleted_at": None}, {"$set": update})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Making rate card not found")
    if payload.is_default:
        await database.db.gallery_pricing_profiles.update_many(
            {"id": {"$ne": profile_id}, "deleted_at": None},
            {"$set": {"is_default": False}},
        )
    return {"updated": True, "id": profile_id}


@router.post("/pricing-profiles/preview")
async def preview_pricing_profile(
    payload: PricingProfileRequest,
    _: dict = Depends(require_stock_view),
):
    rate_doc = await _get_today_rate()
    if not rate_doc:
        raise HTTPException(status_code=422, detail="Today's gold rate is required to preview this rate card")
    rows = await database.db.stock_items.find(_live_photo_query(), {"_id": 0}).limit(MAX_PREVIEW_ITEMS).to_list(MAX_PREVIEW_ITEMS)
    profile_snapshot = snapshot_profile({
        "name": payload.name.strip(),
        "effective_date": payload.effective_date,
        "default_rule": payload.default_rule.model_dump(),
        "rules": [rule.model_dump() for rule in payload.rules],
    })
    item_snapshot = snapshot_profile(None)
    totals = []
    affected = 0
    for row in rows:
        estimate = calculate_stock_estimate(row, rate_doc, profile_snapshot, round_to=1)
        baseline = calculate_stock_estimate(row, rate_doc, item_snapshot, round_to=1)
        if not estimate:
            continue
        totals.append(estimate["exact_total"])
        if baseline and abs(estimate["exact_total"] - baseline["exact_total"]) >= 0.01:
            affected += 1
    return {
        "item_count": len(rows),
        "priced_count": len(totals),
        "affected_count": affected,
        "minimum_estimate": min(totals) if totals else None,
        "maximum_estimate": max(totals) if totals else None,
        "average_estimate": round(sum(totals) / len(totals), 2) if totals else None,
        "truncated": len(rows) == MAX_PREVIEW_ITEMS,
        "rate_date": rate_doc.get("rate_date"),
    }


@router.delete("/pricing-profiles/{profile_id}")
async def delete_pricing_profile(profile_id: str, current_user: dict = Depends(require_stock_edit)):
    result = await database.db.gallery_pricing_profiles.update_one(
        {"id": profile_id, "deleted_at": None},
        {"$set": {"deleted_at": datetime.now(timezone.utc), "is_default": False}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Making rate card not found")
    return {"deleted": True}


async def _load_public_share(token: str) -> dict:
    if not SHARE_TOKEN_PATTERN.fullmatch(token):
        raise HTTPException(status_code=404, detail="Gallery link not found")
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    share = await database.db.stock_gallery_shares.find_one({
        "token_hash": token_hash,
        "expires_at": {"$gt": now},
        "revoked_at": None,
    })
    if not share:
        raise HTTPException(status_code=404, detail="This gallery link is invalid or has expired")
    return share


MAX_SELECTION_ITEMS = 50


class GallerySelectionRequest(BaseModel):
    tag_numbers: list[int] = Field(default_factory=list, max_length=MAX_SELECTION_ITEMS)
    pin: Optional[str] = None


@router.post("/public/{token}/selection")
async def save_public_selection(token: str, payload: GallerySelectionRequest):
    """The customer's shortlist, so the shop sees it in the gallery manager."""
    share = await _load_public_share(token)
    if share.get("pin_hash"):
        if not payload.pin or not _verify_pin(
            payload.pin, share.get("pin_salt", ""), share.get("pin_hash", "")
        ):
            raise HTTPException(status_code=403, detail="Incorrect gallery PIN")
    # Trust boundary: only pieces actually in this share, never arbitrary tags.
    allowed = set(share.get("tag_numbers") or [])
    picked = [tag for tag in dict.fromkeys(payload.tag_numbers) if tag in allowed]
    if not picked:
        raise HTTPException(status_code=422, detail="No valid pieces selected")
    await database.db.stock_gallery_shares.update_one(
        {"id": share["id"]},
        {"$set": {
            "customer_selection": picked,
            "customer_selection_at": datetime.now(timezone.utc),
        }},
    )
    return {"saved": len(picked)}


@router.get("/public/{token}")
async def get_public_gallery(
    request: Request,
    response: Response,
    token: str,
    refresh: bool = Query(False),
):
    _privacy_headers(response)
    share = await _load_public_share(token)
    if share.get("pin_hash"):
        # Links get forwarded before the PIN is known, so nothing that names the
        # customer rides along: title is free text and usually carries the name.
        return {
            "pin_required": True,
            "title": "Navrang Jewellers Collection",
            "expires_at": _utc_iso(share["expires_at"]),
        }
    if not refresh:
        await _record_share_view(share)
    return await _build_public_payload(share)


@router.post("/public/{token}/unlock")
async def unlock_public_gallery(
    request: Request,
    response: Response,
    token: str,
    payload: UnlockGalleryRequest,
):
    _privacy_headers(response)
    share = await _load_public_share(token)
    if not share.get("pin_hash"):
        if not payload.refresh:
            await _record_share_view(share)
        return await _build_public_payload(share)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    locked_until = share.get("pin_locked_until")
    if locked_until is not None and locked_until.replace(tzinfo=None) > now:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts. Try again shortly.")
    if not PIN_PATTERN.fullmatch(payload.pin) or not _verify_pin(payload.pin, share.get("pin_salt", ""), share.get("pin_hash", "")):
        attempts = int(share.get("pin_failed_attempts") or 0) + 1
        update = {"pin_failed_attempts": attempts}
        if attempts >= PIN_MAX_ATTEMPTS:
            update = {
                "pin_failed_attempts": 0,
                "pin_locked_until": now + timedelta(minutes=PIN_LOCKOUT_MINUTES),
            }
        await database.db.stock_gallery_shares.update_one({"id": share["id"]}, {"$set": update})
        raise HTTPException(status_code=403, detail="Incorrect gallery PIN")
    if share.get("pin_failed_attempts") or share.get("pin_locked_until"):
        await database.db.stock_gallery_shares.update_one(
            {"id": share["id"]}, {"$set": {"pin_failed_attempts": 0, "pin_locked_until": None}}
        )
    if not payload.refresh:
        await _record_share_view(share)
    return await _build_public_payload(share)
