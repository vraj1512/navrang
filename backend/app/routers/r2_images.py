"""
R2 Image Manager — Read-Only Gallery Endpoints

GET /r2/invoice-images   — jewellery photos from invoice line items, firm-scoped
GET /r2/entry-images     — voucher photos from jewellery entries (T2, to be added)

Presigned URLs are generated server-side (1-hour expiry). R2 credentials never
leave the backend. IE1 firm access is enforced by IE1FirmAccessMiddleware before
this router runs — no additional token checks needed here.
"""
import logging
import math
from typing import Optional

from fastapi import APIRouter, Depends, Query

from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.services.r2_service import generate_presigned_url, extract_r2_key_from_url

router = APIRouter()

# NJ fallback filter — matches explicit "NJ", null, or missing firm_id (legacy docs)
_NJ_FIRM_OR = [
    {"firm_id": "NJ"},
    {"firm_id": None},
    {"firm_id": {"$exists": False}},
]

PRESIGN_EXPIRY = 3600  # 1 hour, matching r2_service default


def _build_firm_filter(firm_id: str) -> dict:
    if firm_id == "IE1":
        return {"firm_id": "IE1"}
    return {"$or": _NJ_FIRM_OR}


def _safe_presign(raw_url: str) -> Optional[str]:
    """Generate a presigned URL from a stored R2 value (key or full URL).
    Returns None on any R2 error so a single bad image never fails the response.
    """
    if not raw_url:
        return None
    try:
        key = extract_r2_key_from_url(raw_url)
        if not key:
            return None
        return generate_presigned_url(key, expires_in=PRESIGN_EXPIRY)
    except Exception as exc:
        logging.warning(f"r2_images: presign failed for '{raw_url}': {exc}")
        return None


# ── T1: Invoice images ────────────────────────────────────────────────────────

@router.get("/invoice-images")
async def list_invoice_images(
    firm_id: Optional[str] = Query("NJ"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return invoices that have at least one line item with a jewellery photo,
    grouped by invoice, with presigned image URLs. Firm-scoped (NJ / IE1).
    """
    firm_id = firm_id or "NJ"
    firm_filter = _build_firm_filter(firm_id)

    # Match invoices:
    # 1. Correct firm
    # 2. Not cancelled / soft-deleted
    # 3. At least one item has item_image set to a non-empty string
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
            if not raw_url:
                continue
            presigned = _safe_presign(raw_url)
            if presigned is None:
                continue
            images.append({
                "item_description": item.get("description", ""),
                "purity": item.get("purity", ""),
                "presigned_url": presigned,
                "r2_key": extract_r2_key_from_url(raw_url) if raw_url else "",
            })

        if not images:
            continue  # invoice had item_image fields but all failed presign

        # Normalise date to YYYY-MM-DD for display
        raw_date = inv.get("created_at", "")
        invoice_date = str(raw_date)[:10] if raw_date else ""

        items_out.append({
            "invoice_id": inv.get("id", ""),
            "invoice_number": inv.get("invoice_number") or inv.get("id", "")[:8],
            "customer_name": inv.get("customer_name", ""),
            "invoice_date": invoice_date,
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


# ── T2: Jewellery entry images ─────────────────────────────────────────────────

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
    # Match entries where at least one item has jewellery_image (string)
    # OR a non-empty jewellery_images array.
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
            # Normalise: prefer jewellery_images list, fall back to jewellery_image
            raw_urls: list = item.get("jewellery_images") or []
            if not raw_urls and item.get("jewellery_image"):
                raw_urls = [item["jewellery_image"]]

            for raw_url in raw_urls:
                presigned = _safe_presign(raw_url)
                if presigned is None:
                    continue
                images.append({
                    "item_description": item.get("item_description", ""),
                    "supplier_name": item.get("supplier_name", ""),
                    "purity": str(item.get("purity", "")),
                    "presigned_url": presigned,
                    "r2_key": extract_r2_key_from_url(raw_url) if raw_url else "",
                })

        if not images:
            continue

        entry_date = str(entry.get("entry_date", ""))[:10]
        # supplier_name: use first item's supplier as the group label
        supplier = ""
        if entry.get("items"):
            supplier = entry["items"][0].get("supplier_name", "")

        items_out.append({
            "entry_id": entry.get("id", ""),
            "entry_date": entry_date,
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
