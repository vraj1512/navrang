"""
R2 Image Manager — Gallery + Storage-Management Endpoints

GET  /r2/invoice-images    — jewellery photos from invoice line items, firm-scoped
GET  /r2/entry-images      — voucher/item photos from jewellery entries (NJ only)
GET  /r2/voucher-images    — settlement voucher images + supplier-return photos
GET  /r2/stats             — image counts per category (for the Linked overview tab)
GET  /r2/orphaned-images   — R2 objects not referenced in any DB document (expensive scan)
DELETE /r2/orphaned-images/{key} — delete a single orphaned R2 object

Images are returned as /api/images/{key} paths which the frontend converts to
full URLs via convertToApiUrl(). The /api/images/{key} proxy in files.py handles
presigning — same path used by invoices, ledger, and notifications throughout.
"""
import asyncio
import logging
import math
from typing import Optional

from fastapi import APIRouter, Depends, Query, HTTPException, Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.dependencies import require_role, get_current_user
from app.models.user import UserRole
from app.services.r2_service import extract_r2_key_from_url, delete_file_from_r2, list_r2_objects
from app.utils.audit import create_audit_log

router = APIRouter()

# Rate limiter — same pattern as auth.py. Shared Redis storage if REDIS_URL is set;
# falls back to in-memory (acceptable since these are admin-only endpoints).
limiter = Limiter(key_func=get_remote_address)

# ── Firm helpers ───────────────────────────────────────────────────────────────

_NJ_FIRM_OR = [
    {"firm_id": "NJ"},
    {"firm_id": None},
    {"firm_id": {"$exists": False}},
]

_NOT_DELETED = {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}


def _build_firm_filter(firm_id: str) -> dict:
    if firm_id == "IE1":
        return {"firm_id": "IE1"}
    return {"$or": _NJ_FIRM_OR}


def _to_api_url(raw_url: str) -> Optional[str]:
    """Convert a stored R2 value (key or full URL) to the /api/images/{key} path.

    Three stored formats are handled:
      • /api/images/{key}          — new format (returned by /upload since security fix)
      • https://pub-xxx.r2.dev/key — standard R2 public URL
      • https://custom.domain/key  — custom CDN domain (older records)
    """
    if not raw_url:
        return None
    # New-format: images uploaded via /upload already return "/api/images/{key}".
    # Wrapping again would produce "/api/images//api/images/..." (broken double path).
    if raw_url.startswith("/api/images/"):
        return raw_url
    try:
        key = extract_r2_key_from_url(raw_url)
        # If extraction failed (custom domain / unrecognised HTTPS format), fall back
        # to urlparse path extraction so older records remain accessible in the gallery.
        if key and key.startswith("http"):
            from urllib.parse import urlparse
            bare = urlparse(key).path.lstrip("/")
            return f"/api/images/{bare}" if bare else None
        return f"/api/images/{key}" if key else None
    except Exception as exc:
        logging.warning(f"r2_images: key extraction failed for '{raw_url}': {exc}")
        return None


def _normalize_key(raw: str) -> Optional[str]:
    """Return a bare R2 object key from any image reference format.

    Handles:
      • Full R2 URLs:     https://pub-xxx.r2.dev/uploads/foo.jpg  → uploads/foo.jpg
      • API proxy paths:  /api/images/uploads/foo.jpg             → uploads/foo.jpg
      • Custom domain:    https://images.nj.zexus.co/foo.jpg      → foo.jpg
      • Bare keys:        uploads/foo.jpg                         → uploads/foo.jpg

    Returns None only when we truly cannot extract a key and it would be unsafe
    to classify the file as unreferenced (R2-SEC-004).
    """
    if not raw:
        return None
    if raw.startswith("/api/images/"):
        return raw[len("/api/images/"):]
    try:
        key = extract_r2_key_from_url(raw)
        # If extraction returned the original full URL unchanged, the URL uses a
        # custom domain (e.g. https://images.nj.zexus.co/...) that extract_r2_key
        # doesn't recognise. Fall back to urlparse path extraction to avoid
        # classifying legitimately-linked images as orphaned (false positives).
        if key and key.startswith("http"):
            from urllib.parse import urlparse
            bare = urlparse(key).path.lstrip("/")
            if bare:
                return bare
            logging.warning(f"r2_images: unrecognised URL format, skipping: {raw!r}")
            return None
        return key or None
    except Exception:
        return None


def _stock_image_references(stock_item: dict) -> list[str]:
    """Return every R2-backed image reference stored on a stock item."""
    references = list(stock_item.get("image_urls") or [])
    for field in ("thumbnail_url", "supplier_tag_image_url"):
        if stock_item.get(field):
            references.append(stock_item[field])
    return references


def _invoice_item_image_references(item: dict) -> list[str]:
    """Return legacy and multi-photo invoice image references without duplicates."""
    references = list(item.get("item_images") or [])
    if item.get("item_image"):
        references.insert(0, item["item_image"])
    return list(dict.fromkeys(url for url in references if url))


# ── Collect all DB-referenced R2 keys (used by orphaned scan) ─────────────────

async def _collect_all_referenced_keys() -> set:
    """Walk EVERY collection that stores R2 image or PDF URLs and return the
    set of normalised object keys currently referenced in the database.

    If a key is missing here, the corresponding R2 file will appear in the
    Orphaned tab even though it is legitimately linked to a record.
    """
    keys: set = set()

    def _add(url: str) -> None:
        k = _normalize_key(url)
        if k:
            keys.add(k)

    # ── Invoices ──────────────────────────────────────────────────────────────
    # item_image is the legacy primary photo; item_images stores up to five.
    async for inv in database.db.invoices.find(_NOT_DELETED, {"items": 1, "_id": 0}):
        for item in inv.get("items", []):
            for url in _invoice_item_image_references(item):
                _add(url)

    # ── Jewellery entries ─────────────────────────────────────────────────────
    # Entry-level: voucher_image / voucher_images  (uploaded when creating entry)
    # Item-level:  jewellery_image / jewellery_images (per-piece photos)
    async for entry in database.db.jewellery_entries.find(
        {},
        {"voucher_image": 1, "voucher_images": 1, "items": 1, "_id": 0},
    ):
        _add(entry.get("voucher_image", ""))
        for url in entry.get("voucher_images") or []:
            _add(url)
        for item in entry.get("items", []):
            _add(item.get("jewellery_image", ""))
            for url in item.get("jewellery_images") or []:
                _add(url)

    # ── Settlements ───────────────────────────────────────────────────────────
    # voucher_image / voucher_images: photos of the physical voucher
    # voucher_pdf_url: generated PDF stored in R2 (was missing — caused false orphans)
    async for s in database.db.settlements.find(
        {}, {"voucher_image": 1, "voucher_images": 1, "voucher_pdf_url": 1, "_id": 0}
    ):
        _add(s.get("voucher_image", ""))
        for url in s.get("voucher_images") or []:
            _add(url)
        _add(s.get("voucher_pdf_url", ""))   # ← was missing

    # ── Supplier returns ──────────────────────────────────────────────────────
    # return_images: photos of the returned pieces
    # voucher_pdf_url: generated return document PDF (was missing)
    async for r in database.db.supplier_returns.find(
        _NOT_DELETED, {"return_images": 1, "voucher_pdf_url": 1, "_id": 0}
    ):
        for url in r.get("return_images") or []:
            _add(url)
        _add(r.get("voucher_pdf_url", ""))   # ← was missing

    # ── Orders ────────────────────────────────────────────────────────────────
    # reference_images, delivery_photos, delivery_signature_image: already present
    # scanned_order_image: scan of hand-written order sheet (was missing)
    # items[].design_images: per-item design reference photos (was missing)
    async for order in database.db.orders.find(
        _NOT_DELETED,
        {
            "reference_images": 1,
            "delivery_photos": 1,
            "delivery_signature_image": 1,
            "scanned_order_image": 1,   # ← was missing
            "items": 1,                  # ← design_images per item was missing
            "_id": 0,
        },
    ):
        for url in order.get("reference_images") or []:
            _add(url)
        for url in order.get("delivery_photos") or []:
            _add(url)
        _add(order.get("delivery_signature_image", ""))
        _add(order.get("scanned_order_image", ""))           # ← was missing
        for item in order.get("items") or []:
            for url in item.get("design_images") or []:
                _add(url)                                    # ← was missing

    # ── Order payments ────────────────────────────────────────────────────────
    # receipt_image: photo of cash/cheque receipt (was missing)
    # pdf_url:       generated Jama Chitti (payment receipt) PDF (was missing)
    async for pmt in database.db.order_payments.find(
        {}, {"receipt_image": 1, "pdf_url": 1, "_id": 0}
    ):
        _add(pmt.get("receipt_image", ""))   # ← was missing
        _add(pmt.get("pdf_url", ""))         # ← was missing

    # ── Order changes ─────────────────────────────────────────────────────────
    # images[]: change-documentation photos attached to order change requests (was missing)
    async for chg in database.db.order_changes.find(
        {}, {"images": 1, "_id": 0}
    ):
        for url in chg.get("images") or []:
            _add(url)                        # ← was missing

    # ── Pending approvals ─────────────────────────────────────────────────────
    # Voucher and jewellery-item photos uploaded during staff approval submissions
    # live only in this collection until the approval is actioned (approved →
    # images move to jewellery_entries; rejected → images deleted by cleanup_rejected
    # in approvals.py). PENDING approvals are not covered by any other scan,
    # so omitting this caused their images to appear as orphaned.
    async for approval in database.db.pending_approvals.find(
        {}, {"data.voucher_image": 1, "data.voucher_images": 1, "data.items": 1, "_id": 0}
    ):
        data = approval.get("data") or {}
        _add(data.get("voucher_image", ""))
        for url in data.get("voucher_images") or []:
            _add(url)
        for item in data.get("items") or []:
            _add(item.get("jewellery_image", ""))
            for url in item.get("jewellery_images") or []:
                _add(url)

    # ── Stock items ──────────────────────────────────────────────────────────
    # Product photos and supplier-tag photos are uploaded before the stock
    # record is saved. They must be included here or the admin orphan scanner
    # can falsely classify live inventory photos as safe to delete.
    async for stock_item in database.db.stock_items.find(
        _NOT_DELETED,
        {"image_urls": 1, "thumbnail_url": 1, "supplier_tag_image_url": 1, "_id": 0},
    ):
        for url in _stock_image_references(stock_item):
            _add(url)

    return keys


# ── Invoice images ────────────────────────────────────────────────────────────

@router.get("/invoice-images")
async def list_invoice_images(
    firm_id: Optional[str] = Query("NJ"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Invoices that have at least one line item with a jewellery photo.
    Firm-scoped: NJ sees NJ invoices, IE1 sees IE1 invoices.
    """
    firm_id = firm_id or "NJ"
    firm_filter = _build_firm_filter(firm_id)

    match = {
        "$and": [
            firm_filter,
            _NOT_DELETED,
            {"status": {"$ne": "Cancelled"}},
            {
                "items": {
                    "$elemMatch": {
                        "$or": [
                            {"item_image": {"$exists": True, "$ne": None, "$ne": "", "$type": "string"}},
                            {"item_images.0": {"$exists": True}},
                        ]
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
            for raw_url in _invoice_item_image_references(item):
                api_url = _to_api_url(raw_url)
                if api_url is None:
                    continue
                images.append({
                    "item_description": item.get("description", ""),
                    "purity": item.get("purity", ""),
                    "image_url": api_url,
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
    supplier_id: Optional[str] = Query(None, description="Filter by supplier_id (optional)"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Jewellery entries that have at least one voucher/item photo.
    Entries are NJ-only (suppliers deliver to NJ per business rules).
    Pass supplier_id to restrict to entries containing items from a specific supplier.
    """
    item_match_or = [
        {"jewellery_image": {"$exists": True, "$ne": None, "$ne": "", "$type": "string"}},
        {"jewellery_images": {"$exists": True, "$ne": None, "$type": "array", "$not": {"$size": 0}}},
    ]
    elem_match: dict = {"$or": item_match_or}
    if supplier_id:
        elem_match["supplier_id"] = supplier_id
    match = {"items": {"$elemMatch": elem_match}}

    total = await database.db.jewellery_entries.count_documents(match)
    total_pages = max(1, math.ceil(total / page_size))
    skip = (page - 1) * page_size

    # Sort by entry_date AND _id as tiebreaker so pagination is deterministic even
    # when many entries share the same date (otherwise skip/limit can return overlapping
    # items across pages, which looks like "images don't change" in the UI).
    cursor = (
        database.db.jewellery_entries
        .find(match, {"_id": 0})
        .sort([("entry_date", -1), ("id", -1)])
        .skip(skip)
        .limit(page_size)
    )
    raw_entries = await cursor.to_list(length=page_size)

    # DEBUG — remove after pagination bug confirmed fixed in production
    logging.info(
        f"[r2/entry-images] page={page} page_size={page_size} supplier_id={supplier_id} "
        f"total={total} returned={len(raw_entries)} "
        f"first_ids={[e.get('id', '')[:8] for e in raw_entries[:3]]}"
    )

    items_out = []
    for entry in raw_entries:
        images = []
        for item in entry.get("items", []):
            if supplier_id and item.get("supplier_id") != supplier_id:
                continue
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
                    "image_url": api_url,
                    "r2_key": extract_r2_key_from_url(raw_url),
                })
        if not images:
            continue
        # If filtering by supplier, label the group with that supplier's name (not the first item's)
        if supplier_id:
            supplier = next(
                (it.get("supplier_name", "") for it in entry.get("items", []) if it.get("supplier_id") == supplier_id),
                "",
            )
        else:
            supplier = (entry.get("items") or [{}])[0].get("supplier_name", "")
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


# ── Voucher images (settlements + supplier returns) ───────────────────────────

@router.get("/voucher-images")
async def list_voucher_images(
    supplier_id: Optional[str] = Query(None, description="Filter by supplier_id (optional)"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Recent settlement voucher images and supplier-return photos.
    Settlements and returns are supplier-global (no firm_id), so all records
    are returned regardless of the active firm. Returns up to 50 of each.
    Pass supplier_id to restrict to a specific supplier.
    """
    settlement_match: dict = {"voucher_image": {"$exists": True, "$ne": None, "$ne": ""}}
    if supplier_id:
        settlement_match["supplier_id"] = supplier_id

    # Settlements with a voucher_image
    s_cursor = (
        database.db.settlements
        .find(
            settlement_match,
            {"_id": 0, "id": 1, "supplier_name": 1, "settlement_date": 1,
             "voucher_number": 1, "voucher_image": 1, "voucher_images": 1},
        )
        .sort("settlement_date", -1)
        .limit(50)
    )
    raw_settlements = await s_cursor.to_list(length=50)

    settlements_out = []
    for s in raw_settlements:
        raw_urls = s.get("voucher_images") or []
        if not raw_urls and s.get("voucher_image"):
            raw_urls = [s["voucher_image"]]
        images = []
        for url in raw_urls:
            api_url = _to_api_url(url)
            if api_url:
                images.append({"image_url": api_url, "label": "Voucher"})
        if not images:
            continue
        settlements_out.append({
            "settlement_id": s.get("id", ""),
            "supplier_name": s.get("supplier_name", ""),
            "settlement_date": str(s.get("settlement_date", ""))[:10],
            "voucher_number": s.get("voucher_number", ""),
            "images": images,
        })

    # Supplier returns with return_images
    returns_match: dict = {
        **_NOT_DELETED,
        "return_images": {"$exists": True, "$ne": None, "$not": {"$size": 0}},
    }
    if supplier_id:
        returns_match["supplier_id"] = supplier_id
    r_cursor = (
        database.db.supplier_returns
        .find(
            returns_match,
            {"_id": 0, "id": 1, "supplier_name": 1, "return_date": 1, "return_images": 1},
        )
        .sort("return_date", -1)
        .limit(50)
    )
    raw_returns = await r_cursor.to_list(length=50)

    returns_out = []
    for r in raw_returns:
        images = []
        for i, url in enumerate(r.get("return_images") or []):
            api_url = _to_api_url(url)
            if api_url:
                images.append({"image_url": api_url, "label": f"Photo {i + 1}"})
        if not images:
            continue
        returns_out.append({
            "return_id": r.get("id", ""),
            "supplier_name": r.get("supplier_name", ""),
            "return_date": str(r.get("return_date", ""))[:10],
            "images": images,
        })

    return {
        "settlements": settlements_out,
        "supplier_returns": returns_out,
        "total_settlements": len(settlements_out),
        "total_returns": len(returns_out),
    }


# ── Stats (Linked overview tab) ───────────────────────────────────────────────

@router.get("/stats")
async def get_r2_stats(
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Image counts per category. Used by the Linked overview tab to show totals
    at a glance without loading every image. Invoice count is firm-scoped;
    others are global (no firm_id on those collections).
    """
    firm_id = firm_id or "NJ"
    firm_filter = _build_firm_filter(firm_id)

    invoice_match = {
        "$and": [
            firm_filter,
            _NOT_DELETED,
            {"status": {"$ne": "Cancelled"}},
            {"items": {"$elemMatch": {
                "$or": [
                    {"item_image": {"$exists": True, "$ne": None, "$ne": "", "$type": "string"}},
                    {"item_images.0": {"$exists": True}},
                ]
            }}},
        ]
    }
    entry_match = {
        "items": {"$elemMatch": {"$or": [
            {"jewellery_image": {"$exists": True, "$ne": None, "$ne": "", "$type": "string"}},
            {"jewellery_images": {"$exists": True, "$ne": None, "$type": "array", "$not": {"$size": 0}}},
        ]}}
    }

    invoice_count = await database.db.invoices.count_documents(invoice_match)
    entry_count = await database.db.jewellery_entries.count_documents(entry_match)
    settlement_count = await database.db.settlements.count_documents(
        {"voucher_image": {"$exists": True, "$ne": None, "$ne": ""}}
    )
    return_count = await database.db.supplier_returns.count_documents({
        **_NOT_DELETED,
        "return_images": {"$exists": True, "$ne": None, "$not": {"$size": 0}},
    })

    return {
        "invoice_images": invoice_count,
        "entry_images": entry_count,
        "settlement_images": settlement_count,
        "return_images": return_count,
        "total": invoice_count + entry_count + settlement_count + return_count,
        "firm_id": firm_id,
    }


# ── Orphaned images scan ──────────────────────────────────────────────────────

@router.get("/orphaned-images")
@limiter.limit("1/minute")   # R2-SEC-002: expensive — full R2 bucket list + 5-collection DB walk
async def list_orphaned_images(
    request: Request,          # required by slowapi rate limiter
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Compare the R2 bucket listing against all DB references and return files
    that have no corresponding database record.

    This is an expensive operation — it lists every object in the R2 bucket
    and does a full walk of all image-bearing collections. Admin-only, on-demand.
    Rate-limited to 1/minute to prevent DoS via repeated full-bucket scans.
    """
    # Collect all R2 objects and all DB references concurrently
    r2_objects, referenced_keys = await asyncio.gather(
        list_r2_objects(),
        _collect_all_referenced_keys(),
    )

    orphaned = []
    for obj in r2_objects:
        key = obj["key"]
        if key not in referenced_keys:
            size = obj["size"]
            orphaned.append({
                "key": key,
                "size": size,
                "size_mb": round(size / (1024 * 1024), 3),
                "last_modified": obj["last_modified"],
                "image_url": f"/api/images/{key}",
            })

    # Newest orphans first
    orphaned.sort(key=lambda x: x["last_modified"], reverse=True)
    total_size = sum(o["size"] for o in orphaned)

    return {
        "orphaned": orphaned,
        "total_r2_files": len(r2_objects),
        "total_referenced": len(referenced_keys),
        "total_orphaned": len(orphaned),
        "total_size_mb": round(total_size / (1024 * 1024), 2),
    }


@router.delete("/orphaned-images/{r2_key:path}")
@limiter.limit("20/minute")   # R2-SEC-003: prevent rapid-fire scripted deletion
async def delete_orphaned_image(
    request: Request,           # required by slowapi rate limiter
    r2_key: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Permanently delete a single orphaned file from R2. Deletion is audited."""
    # R2-SEC-001: verify this key is not referenced in any DB record before
    # deleting. Prevents permanent loss of live invoice/entry/settlement images
    # via crafted requests or stale scan results. Full DB walk is acceptable here
    # because this is admin-only and on-demand (not a hot path).
    referenced = await _collect_all_referenced_keys()
    if r2_key in referenced:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete: file is referenced in a database record. "
                   "Re-run the orphaned scan to get an up-to-date list.",
        )

    success = delete_file_from_r2(r2_key)
    if not success:
        raise HTTPException(status_code=500, detail="Failed to delete file from R2.")

    await create_audit_log(
        action="delete",
        resource_type="r2_file",
        resource_id=r2_key,
        user=current_user,
        details={"type": "orphaned_cleanup", "key": r2_key},
    )

    return {"deleted": True, "key": r2_key}


# ── Image picker gallery (staff-accessible, used during live billing) ─────────

async def _picker_entry_images() -> list:
    """Walk jewellery_entries and collect all item jewellery photos.
    Entries are firm-agnostic (shared across firms per architecture).
    """
    results = []
    cursor = database.db.jewellery_entries.find(
        {},
        {
            "_id": 0,
            "items.jewellery_images": 1,
            "items.jewellery_image": 1,
            "items.item_description": 1,
            "items.purity": 1,
            "items.supplier_name": 1,
        },
    ).sort("entry_date", -1)
    async for entry in cursor:
        for item in entry.get("items", []):
            raw_urls = list(item.get("jewellery_images") or [])
            if not raw_urls and item.get("jewellery_image"):
                raw_urls = [item["jewellery_image"]]
            for raw_url in raw_urls:
                api_url = _to_api_url(raw_url)
                if not api_url:
                    continue
                desc_parts = [
                    item.get("item_description") or "",
                    str(item.get("purity") or ""),
                    item.get("supplier_name") or "",
                ]
                description = " · ".join(p for p in desc_parts if p)
                results.append({
                    "image_url": api_url,
                    "description": description or "Jewellery item",
                    "source": "entries",
                })
    return results


async def _picker_invoice_images(firm_id: str) -> list:
    """Walk invoices (firm-scoped) and collect all line-item photos."""
    firm_filter = _build_firm_filter(firm_id)
    match = {
        "$and": [
            firm_filter,
            _NOT_DELETED,
            {"status": {"$ne": "Cancelled"}},
            {"$or": [
                {"items.item_image": {"$exists": True, "$ne": None}},
                {"items.item_images.0": {"$exists": True}},
            ]},
        ]
    }
    results = []
    cursor = database.db.invoices.find(
        match,
        {
            "_id": 0,
            "customer_name": 1,
            "items.item_image": 1,
            "items.item_images": 1,
            "items.description": 1,
            "items.purity": 1,
        },
    ).sort("created_at", -1)
    async for inv in cursor:
        customer = inv.get("customer_name", "")
        for item in inv.get("items", []):
            for raw_url in _invoice_item_image_references(item):
                api_url = _to_api_url(raw_url)
                if not api_url:
                    continue
                desc_parts = [
                    item.get("description") or "",
                    str(item.get("purity") or ""),
                ]
                description = " · ".join(p for p in desc_parts if p)
                if customer:
                    description = f"{description} — {customer}" if description else customer
                results.append({
                    "image_url": api_url,
                    "description": description or "Invoice item",
                    "source": "invoices",
                })
    return results


@router.get("/image-picker-gallery")
@limiter.limit("60/minute")
async def image_picker_gallery(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    source: str = Query("entries"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    _: dict = Depends(get_current_user),
):
    """Lightweight image gallery for the inline picker during invoice creation/editing.

    Returns jewellery-entry item photos (source=entries, firm-agnostic) or invoice
    line-item photos (source=invoices, firm-scoped). Staff-accessible — no admin role
    required. Orphaned images are intentionally excluded (expensive R2 scan is not
    appropriate during live billing on a phone).
    """
    firm_id = firm_id or "NJ"

    if source == "entries":
        all_items = await _picker_entry_images()
    elif source == "invoices":
        all_items = await _picker_invoice_images(firm_id)
    else:
        raise HTTPException(status_code=422, detail="source must be 'entries' or 'invoices'")

    total = len(all_items)
    skip = (page - 1) * page_size
    page_items = all_items[skip: skip + page_size]

    return {
        "items": page_items,
        "total": total,
        "page": page,
        "has_next": (skip + page_size) < total,
    }


# ── Supplier list (for filter dropdown) ───────────────────────────────────────

@router.get("/suppliers")
async def list_image_suppliers(
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Distinct suppliers that have at least one entry-image, voucher image,
    or supplier-return image. Used to populate the image-manager filter dropdown.
    Returns [{id, name}] sorted by name.
    """
    supplier_ids: set = set()

    # Suppliers appearing in jewellery entries with images
    entry_ids = await database.db.jewellery_entries.distinct(
        "items.supplier_id",
        {
            "items": {
                "$elemMatch": {
                    "$or": [
                        {"jewellery_image": {"$exists": True, "$ne": None, "$ne": "", "$type": "string"}},
                        {"jewellery_images": {"$exists": True, "$ne": None, "$type": "array", "$not": {"$size": 0}}},
                    ]
                }
            }
        },
    )
    supplier_ids.update([x for x in entry_ids if x])

    # Suppliers appearing in settlements with a voucher image
    sett_ids = await database.db.settlements.distinct(
        "supplier_id",
        {"voucher_image": {"$exists": True, "$ne": None, "$ne": ""}},
    )
    supplier_ids.update([x for x in sett_ids if x])

    # Suppliers appearing in supplier returns with images
    ret_ids = await database.db.supplier_returns.distinct(
        "supplier_id",
        {**_NOT_DELETED, "return_images": {"$exists": True, "$ne": None, "$not": {"$size": 0}}},
    )
    supplier_ids.update([x for x in ret_ids if x])

    if not supplier_ids:
        return {"suppliers": []}

    cursor = database.db.suppliers.find(
        {"id": {"$in": list(supplier_ids)}, **_NOT_DELETED},
        {"_id": 0, "id": 1, "name": 1},
    ).sort("name", 1)
    suppliers = await cursor.to_list(length=500)
    return {"suppliers": suppliers}


# ── Duplicate-image detection (exact bytes via MD5) ──────────────────────────

def _key_from_image_url(image_url: str) -> Optional[str]:
    """Pull the R2 key out of an /api/images/{key} path, full R2 URL, or bare key."""
    if not image_url:
        return None
    s = image_url.strip()
    if s.startswith("/api/images/"):
        return s[len("/api/images/"):]
    if s.startswith("http"):
        return extract_r2_key_from_url(s)
    return s


@router.get("/duplicate-check")
async def duplicate_check(
    image_url: str = Query(..., description="image_url, /api/images/key, or raw R2 key"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Find other uploaded files with the same MD5 (exact byte-for-byte duplicates).
    Returns the source file's hash + every other file_uploads record sharing it
    (excluding the source itself). Empty list = no duplicates.
    """
    key = _key_from_image_url(image_url)
    if not key:
        raise HTTPException(status_code=422, detail="Could not extract R2 key from image_url")

    source = await database.db.file_uploads.find_one({"key": key}, {"_id": 0})
    if not source:
        raise HTTPException(status_code=404, detail="File not found in upload registry")

    md5 = source.get("md5")
    if not md5:
        return {
            "source": source,
            "md5": None,
            "duplicates": [],
            "count": 0,
            "note": "Source file was uploaded before MD5 hashing was enabled. Re-upload to enable dedup.",
        }

    dup_cursor = database.db.file_uploads.find(
        {"md5": md5, "key": {"$ne": key}},
        {"_id": 0},
    ).limit(200)
    duplicates = await dup_cursor.to_list(length=200)
    return {
        "source": source,
        "md5": md5,
        "duplicates": duplicates,
        "count": len(duplicates),
    }


@router.get("/duplicates")
async def list_all_duplicates(
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Group every uploaded file by MD5; return only groups with 2+ files.
    Sorted by group size (largest first). For the Duplicates tab in R2ImageManager.
    """
    pipeline = [
        {"$match": {"md5": {"$exists": True, "$ne": None}}},
        {"$group": {
            "_id": "$md5",
            "count": {"$sum": 1},
            "files": {"$push": {
                "key": "$key",
                "owner_id": "$owner_id",
                "uploaded_at": "$uploaded_at",
                "content_type": "$content_type",
                "size_bytes": "$size_bytes",
            }},
        }},
        {"$match": {"count": {"$gte": 2}}},
        {"$sort": {"count": -1}},
        {"$limit": 200},
    ]
    cursor = database.db.file_uploads.aggregate(pipeline)
    groups_raw = await cursor.to_list(length=200)
    groups = []
    for g in groups_raw:
        groups.append({
            "md5": g["_id"],
            "count": g["count"],
            "files": g["files"],
        })
    return {"groups": groups, "total_groups": len(groups)}
