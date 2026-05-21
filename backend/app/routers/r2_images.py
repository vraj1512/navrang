"""
R2 Image Manager — Read-Only Gallery Endpoints

GET /r2/invoice-images   — jewellery photos from invoice line items, firm-scoped
GET /r2/entry-images     — voucher photos from jewellery entries

Images are returned as /api/images/{key} paths, which the frontend converts to
full URLs via convertToApiUrl(). The existing /api/images/{key} proxy endpoint
in files.py handles presigning internally — this is the same path used by
notifications, approvals, ledger, and invoices throughout the app.
"""
import logging
import math
from typing import Optional

from fastapi import APIRouter, Depends, Query

from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.services.r2_service import extract_r2_key_from_url

router = APIRouter()

# NJ fallback filter — matches explicit "NJ", null, or missing firm_id (legacy docs)
_NJ_FIRM_OR = [
    {"firm_id": "NJ"},
    {"firm_id": None},
    {"firm_id": {"$exists": False}},
]


def _build_firm_filter(firm_id: str) -> dict:
    if firm_id == "IE1":
        return {"firm_id": "IE1"}
    return {"$or": _NJ_FIRM_OR}


def _to_api_url(raw_url: str) -> Optional[str]:
    """Convert a stored R2 value (key or full URL) to the /api/images/{key} path.
    The frontend's convertToApiUrl() turns this into a full authenticated URL.
    Returns None for empty/unparseable values — callers skip those.
    """
    if not raw_url:
        return None
    try:
        key = extract_r2_key_from_url(raw_url)
        return f"/api/images/{key}" if key else None
    except Exception as exc:
        logging.warning(f"r2_images: key extraction failed for '{raw_url}': {exc}")
        return None


# ── Invoice images ────────────────────────────────────────────────────────────

@router.get("/invoice-images")
async def list_invoice_images(
    firm_id: Optional[str] = Query("NJ"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return invoices that have at least one line item with a jewellery photo,
    grouped by invoice. Returns /api/images/{key} paths for use with
    convertToApiUrl() on the frontend. Firm-scoped (NJ / IE1).
    """
    firm_id = firm_id or "NJ"
    firm_filter = _build_firm_filter(firm_id)

    match = {
        "$and": [
            firm_filter,
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            {"status": {"$ne": "Cancelled"}},
            {
                "items": {
                    "$elemMatch": {
                        "item_image": {
                            "$exists": True,
                            "$ne": None,
                            "$ne": "",
                            "$type": "string",
                        }
                    }
                }
            },
        ]
    }

    total = await database.db.invoices.count_documents(match)
    total_pages = max(1, math.ceil(total / page_size))
    skip = (page - 1) * page_size

    cursor = (
        database.db.invoices
        .find(match, {"_id": 0})
        .sort("created_at", -1)
        .skip(skip)
        .limit(page_size)
    )
    raw_invoices = await cursor.to_list(length=page_size)

    items_out = []
    for inv in raw_invoices:
        images = []
        for item in inv.get("items", []):
            raw_url = item.get("item_image")
            api_url = _to_api_url(raw_url)
            if api_url is None:
                continue
            images.append({
                "item_description": item.get("description", ""),
                "purity": item.get("purity", ""),
                "image_url": api_url,          # /api/images/{key}
                "r2_key": extract_r2_key_from_url(raw_url),
            })

        if not images:
            continue

        raw_date = inv.get("created_at", "")
        items_out.append({
            "invoice_id": inv.get("id", ""),
            "invoice_number": inv.get("invoice_number") or inv.get("id", "")[:8],
            "customer_name": inv.get("customer_name", ""),
            "invoice_date": str(raw_date)[:10] if raw_date else "",
            "firm_id": inv.get("firm_id") or "NJ",
            "images": images,
        })

    return {
        "items": items_out,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "firm_id": firm_id,
    }


# ── Jewellery entry images ────────────────────────────────────────────────────

@router.get("/entry-images")
async def list_entry_images(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return jewellery entries that have at least one voucher/item photo,
    grouped by entry. Jewellery entries are NJ-only (suppliers deliver to NJ
    only per business rules) — no firm_id filter applied.
    """
    match = {
        "items": {
            "$elemMatch": {
                "$or": [
                    {
                        "jewellery_image": {
                            "$exists": True,
                            "$ne": None,
                            "$ne": "",
                            "$type": "string",
                        }
                    },
                    {
                        "jewellery_images": {
                            "$exists": True,
                            "$ne": None,
                            "$type": "array",
                            "$not": {"$size": 0},
                        }
                    },
                ]
            }
        }
    }

    total = await database.db.jewellery_entries.count_documents(match)
    total_pages = max(1, math.ceil(total / page_size))
    skip = (page - 1) * page_size

    cursor = (
        database.db.jewellery_entries
        .find(match, {"_id": 0})
        .sort("entry_date", -1)
        .skip(skip)
        .limit(page_size)
    )
    raw_entries = await cursor.to_list(length=page_size)

    items_out = []
    for entry in raw_entries:
        images = []
        for item in entry.get("items", []):
            raw_urls: list = item.get("jewellery_images") or []
            if not raw_urls and item.get("jewellery_image"):
                raw_urls = [item["jewellery_image"]]

            for raw_url in raw_urls:
                api_url = _to_api_url(raw_url)
                if api_url is None:
                    continue
                images.append({
                    "item_description": item.get("item_description", ""),
                    "supplier_name": item.get("supplier_name", ""),
                    "purity": str(item.get("purity", "")),
                    "image_url": api_url,      # /api/images/{key}
                    "r2_key": extract_r2_key_from_url(raw_url),
                })

        if not images:
            continue

        supplier = entry.get("items", [{}])[0].get("supplier_name", "") if entry.get("items") else ""
        items_out.append({
            "entry_id": entry.get("id", ""),
            "entry_date": str(entry.get("entry_date", ""))[:10],
            "supplier_name": supplier,
            "images": images,
        })

    return {
        "items": items_out,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }
