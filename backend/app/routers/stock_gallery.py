"""Stock photo gallery and customer-safe sharing endpoints."""

from datetime import datetime, timedelta, timezone
import hashlib
import logging
import math
import re
import secrets
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, model_validator
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.config import Config
from app.dependencies import require_stock_view
from app.services.r2_service import extract_r2_key_from_url, generate_presigned_url
from app.utils.audit import create_audit_log
from app.utils.security import sanitize_mongodb_input


router = APIRouter(prefix="/stock-gallery", tags=["Stock Gallery"])
limiter = Limiter(key_func=get_remote_address)

MAX_SHARE_ITEMS = 200
PUBLIC_IMAGE_TTL_SECONDS = 3600
SHARE_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{24,80}$")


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


class CreateGalleryShareRequest(BaseModel):
    tag_numbers: list[int] = Field(default_factory=list, max_length=MAX_SHARE_ITEMS)
    filters: Optional[GalleryShareFilters] = None
    title: Optional[str] = Field(None, max_length=80)
    expires_in_days: int = Field(7, ge=1, le=30)

    @model_validator(mode="after")
    def require_selection_or_filters(self):
        if not self.tag_numbers and self.filters is None:
            raise ValueError("Select stock items or provide gallery filters")
        self.tag_numbers = list(dict.fromkeys(self.tag_numbers))
        return self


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
        "image_urls": item.get("image_urls") or [],
        "thumbnail_url": item.get("thumbnail_url") or (item.get("image_urls") or [None])[0],
        "entry_date": item.get("entry_date"),
    }


def _customer_item(item: dict) -> dict:
    signed_images = []
    for raw_url in item.get("image_urls") or []:
        key = _image_key(raw_url)
        if key:
            try:
                signed_images.append(generate_presigned_url(key, PUBLIC_IMAGE_TTL_SECONDS))
            except Exception as exc:
                logging.warning("Skipping unavailable stock gallery image %s: %s", key, exc)

    return {
        "tag_number": item.get("tag_number"),
        "item_name": (item.get("item_name") or "Jewellery").strip(),
        "category": (item.get("category") or "Other").strip(),
        "purity": item.get("purity"),
        "net_weight_grams": item.get("net_weight_grams"),
        "gross_weight_grams": item.get("gross_weight_grams"),
        "size": item.get("size"),
        "image_urls": signed_images,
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


@router.post("/shares")
async def create_gallery_share(
    payload: CreateGalleryShareRequest,
    request: Request,
    current_user: dict = Depends(require_stock_view),
):
    if payload.tag_numbers:
        query = {**_live_photo_query(), "tag_number": {"$in": payload.tag_numbers}}
        available = await database.db.stock_items.find(query, {"tag_number": 1, "_id": 0}).to_list(MAX_SHARE_ITEMS)
        available_tags = {row["tag_number"] for row in available}
        tag_numbers = [tag for tag in payload.tag_numbers if tag in available_tags]
    else:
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
        tag_numbers = [row["tag_number"] for row in rows]

    if not tag_numbers:
        raise HTTPException(status_code=422, detail="No available stock with photos matched this share")

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=payload.expires_in_days)
    title = (payload.title or "Navrang Jewellers Collection").strip()

    await database.db.stock_gallery_shares.insert_one({
        "id": secrets.token_hex(16),
        "token_hash": token_hash,
        "title": title,
        "tag_numbers": tag_numbers,
        "created_by_id": str(current_user.get("id") or ""),
        "created_by": current_user.get("username"),
        "created_at": now,
        "expires_at": expires_at,
        "revoked_at": None,
    })

    await create_audit_log(
        action="create",
        resource_type="stock_gallery_share",
        resource_id=token_hash[:16],
        user=current_user,
        details={"item_count": len(tag_numbers), "expires_at": expires_at.isoformat()},
        ip_address=request.client.host if request.client else None,
    )

    share_path = f"/stock-gallery/s/{token}"
    base_url = Config.DELIVERY_BASE_URL.rstrip("/")
    return {
        "share_url": f"{base_url}{share_path}",
        "share_path": share_path,
        "item_count": len(tag_numbers),
        "expires_at": expires_at.isoformat(),
    }


@router.get("/public/{token}")
@limiter.limit("60/minute")
async def get_public_gallery(request: Request, token: str):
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

    tag_numbers = share.get("tag_numbers") or []
    rows = await database.db.stock_items.find(
        {**_live_photo_query(), "tag_number": {"$in": tag_numbers}},
        {"_id": 0},
    ).to_list(MAX_SHARE_ITEMS)
    by_tag = {row["tag_number"]: row for row in rows}
    items = [_customer_item(by_tag[tag]) for tag in tag_numbers if tag in by_tag]

    return {
        "title": share.get("title") or "Navrang Jewellers Collection",
        "items": items,
        "item_count": len(items),
        "original_item_count": len(tag_numbers),
        "expires_at": share["expires_at"].isoformat(),
        "generated_at": now.isoformat(),
    }
