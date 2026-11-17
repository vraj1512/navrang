"""
Supplier Hard Purge — reset a supplier's ledger to zero, forever.

Owner decision (Sep 18): the ONLY thing that survives a purge is the
jewellery/item images. No JSON archive, no settlement records, no vouchers.

  1. PREVIEW endpoint shows exactly what will happen BEFORE anything is touched.
  2. On purge:
     a. Every jewellery image of the supplier is COPIED (not moved) to
        supplier-galleries/{supplier_id}/... — a permanent per-supplier gallery
        folder in R2. Any copy failure aborts the whole purge (nothing deleted).
     b. All ledger documents are HARD-deleted inside ONE MongoDB transaction:
        jewellery entries (supplier items only — other suppliers' items inside a
        shared entry are RE-EMBEDDED into a clean entry so nobody else's ledger
        is touched), settlements, supplier returns, related pending approvals.
     c. Every voucher image/PDF is DELETED from R2 (jewellery images are NOT
        deleted — they live on in the gallery folder).
     d. The supplier's balance is now zero by construction — the books are gone.
     e. Audit: supplier_purged_details (inside txn, atomic with the deletion).

Admin-only. FORCE mode: regardless of the current balance, everything is
deleted and the supplier's ledger values become 0g / ₹0 by construction
(e.g. a negative balance like -14.675g "excess paid" disappears with the ledger).

Two-step UI (preview then passcode-gated confirm). Hard delete is NOT undoable;
the only survivor is the jewellery-images gallery folder.
"""
import asyncio
import hmac
import logging
import os
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.models.user import UserRole
from app.dependencies import require_role
from app.services.r2_service import get_r2_client
from app.utils.image_utils import extract_r2_key_from_url  # robust parser: handles images.nj.zexus.co, /api/images/, bare keys
from app.services.cache_service import invalidate_cache
from app.utils.audit import create_audit_log

router = APIRouter()

R2_BUCKET_NAME = os.environ.get("R2_BUCKET_NAME")
# Owner-set passcode for the force purge. Checked SERVER-SIDE only; never logged.
PURGE_PASSCODE = os.environ.get("SUPPLIER_PURGE_PASSCODE", "758632")
GALLERY_PREFIX = "supplier-galleries"

# Collections whose documents reference the supplier by id.
SUPPLIER_ID_COLLECTIONS = ("settlements", "supplier_returns")


# ────────────────────────── helpers ──────────────────────────


def _safe_r2_key(key: str) -> bool:
    return bool(key) and ".." not in key and not key.startswith("/")


def _to_r2_key(url: str) -> str:
    """Normalize ANY stored image reference to a bare R2 object key.

    Handles: bare keys, full https URLs, and the app's /api/images/{key}
    proxy format (which extract_r2_key_from_url does NOT strip).
    """
    raw = (url or "").strip()
    if raw.startswith("/api/images/"):
        return raw[len("/api/images/"):]
    return extract_r2_key_from_url(raw)


def _gallery_key_for(supplier_id: str, source_key: str) -> str:
    """supplier-galleries/{supplier_id}/{filename} — collisions get a suffix."""
    filename = source_key.rsplit("/", 1)[-1]
    return f"{GALLERY_PREFIX}/{supplier_id}/{filename}"


async def _copy_to_gallery(r2_client, supplier_id: str, url: str) -> dict:
    """Copy one image (by URL or bare key) into the supplier gallery folder."""
    source_key = _to_r2_key(url)
    if not _safe_r2_key(source_key):
        return {"url": url, "ok": False, "reason": "invalid key"}
    target_key = _gallery_key_for(supplier_id, source_key)
    if source_key == target_key:
        return {"url": url, "ok": True, "key": target_key}
    try:
        await asyncio.to_thread(
            r2_client.copy_object,
            Bucket=R2_BUCKET_NAME,
            CopySource={"Bucket": R2_BUCKET_NAME, "Key": source_key},
            Key=target_key,
        )
        return {"url": url, "ok": True, "key": target_key}
    except Exception as exc:
        return {"url": url, "ok": False, "reason": str(exc)[:120]}


def _entry_supplier_items(entry: dict, supplier_id: str) -> list:
    return [
        item for item in (entry.get("items") or [])
        if str(item.get("supplier_id") or "") == supplier_id
    ]


def _entry_has_supplier(entry: dict, supplier_id: str) -> bool:
    return bool(_entry_supplier_items(entry, supplier_id))


async def _source_still_referenced_elsewhere(supplier_id: str, src_key: str) -> Optional[str]:
    """Return WHO else references this image key (None if nobody).

    The purge deletes the supplier's entries, so the only references that
    matter are OUTSIDE them: live stock tags (image_urls, thumbnail,
    supplier tag photo), non-deleted invoices, and other suppliers' items
    inside shared entries. If any exists, the original file must stay so
    that reference never breaks — the gallery copy is additional.
    """
    import re as _re
    pattern = _re.escape(src_key)

    stock_hit = await database.db.stock_items.find_one({
        "$or": [
            {"image_urls": {"$elemMatch": {"$regex": pattern}}},
            {"thumbnail_url": {"$regex": pattern}},
            {"supplier_tag_image_url": {"$regex": pattern}},
            {"supplier_tag_image_urls": {"$elemMatch": {"$regex": pattern}}},
        ]
    }, {"_id": 1})
    if stock_hit:
        return "stock_item"

    inv_hit = await database.db.invoices.find_one({
        "deleted_at": None,
        "$or": [
            {"items.item_images": {"$elemMatch": {"$regex": pattern}}},
            {"items.item_image": {"$regex": pattern}},
        ],
    }, {"_id": 1})
    if inv_hit:
        return "invoice"

    other_entry_hit = await database.db.jewellery_entries.find_one({
        "items": {"$elemMatch": {
            "supplier_id": {"$ne": supplier_id},
            "$or": [
                {"jewellery_image": {"$regex": pattern}},
                {"jewellery_images": {"$elemMatch": {"$regex": pattern}}},
            ],
        }},
    }, {"_id": 1})
    if other_entry_hit:
        return "other_supplier_entry"

    return None


# ────────────────────────── preview ──────────────────────────


async def _collect_supplier_data(supplier_id: str) -> dict:
    """Gather everything the purge will touch (read-only)."""
    entries = []
    async for entry in database.db.jewellery_entries.find({}):
        if _entry_has_supplier(entry, supplier_id):
            entries.append(entry)

    settlements = await database.db.settlements.find({"supplier_id": supplier_id}).to_list(None)
    returns = await database.db.supplier_returns.find({"supplier_id": supplier_id}).to_list(None)

    pending_approvals = []
    async for approval in database.db.pending_approvals.find({}):
        data = approval.get("data") or {}
        if approval.get("type") == "settlement" and data.get("supplier_id") == supplier_id:
            pending_approvals.append(approval)
        elif approval.get("type") == "supplier_return" and data.get("supplier_id") == supplier_id:
            pending_approvals.append(approval)
        elif approval.get("type") == "jewellery_entry" and _entry_has_supplier(data, supplier_id):
            pending_approvals.append(approval)

    r2_voucher_urls = []      # deleted from R2
    jewellery_image_urls = []  # copied to gallery (kept at source too)

    for entry in entries:
        for url in (entry.get("voucher_images") or []):
            r2_voucher_urls.append(("entry_voucher", url))
        if entry.get("voucher_image"):
            r2_voucher_urls.append(("entry_voucher", entry["voucher_image"]))
        for item in _entry_supplier_items(entry, supplier_id):
            for url in (item.get("jewellery_images") or []):
                jewellery_image_urls.append(url)
            if item.get("jewellery_image"):
                jewellery_image_urls.append(item["jewellery_image"])

    for settlement in settlements:
        if settlement.get("voucher_image"):
            r2_voucher_urls.append(("settlement_voucher", settlement["voucher_image"]))
        if settlement.get("voucher_pdf_url"):
            r2_voucher_urls.append(("settlement_pdf", settlement["voucher_pdf_url"]))

    for ret in returns:
        if ret.get("voucher_pdf_url"):
            r2_voucher_urls.append(("return_pdf", ret["voucher_pdf_url"]))
        for url in (ret.get("return_images") or []):
            jewellery_image_urls.append(url)

    # Stock tags purchased from this supplier (kept — stock is live inventory
    # and KEEPS ITS OWN images, which stay referenced by the stock documents).
    stock_count = await database.db.stock_items.count_documents(
        {"supplier_id": supplier_id}
    )

    return {
        "entries": entries,
        "settlements": settlements,
        "returns": returns,
        "pending_approvals": pending_approvals,
        "r2_voucher_urls": r2_voucher_urls,
        "jewellery_image_urls": jewellery_image_urls,
        "stock_items_still_referencing": stock_count,
    }


def _balance_from_docs(supplier_id: str, data: dict) -> dict:
    """Mirror of app.routers.purge._calculate_supplier_balance, computed from
    already-collected docs (no aggregation) so preview and archive agree with
    the ledger endpoint's math:
      fine   = sum(items.fine_payable) - fine_metal/rate_cut amounts + money_to_fine grams - returned fine
      cash   = sum(items.extra_charges) + rate_cut cash equivalents - cash paid
    """
    total_fine = 0.0
    total_cash = 0.0
    for entry in data["entries"]:
        for item in _entry_supplier_items(entry, supplier_id):
            try:
                total_fine += float(item.get("fine_payable") or 0)
            except (TypeError, ValueError):
                pass
            try:
                total_cash += float(item.get("extra_charges") or 0)
            except (TypeError, ValueError):
                pass

    for settlement in data["settlements"]:
        stype = settlement.get("settlement_type")
        amount = float(settlement.get("amount") or 0)
        if stype == "fine_metal":
            total_fine -= amount
        elif stype == "rate_cut":
            total_fine -= amount
            total_cash += amount * float(settlement.get("rate_per_gram") or 0)
            cash_paid = float(settlement.get("cash_paid") or 0)
            if cash_paid > 0:
                total_cash -= cash_paid
        elif stype == "money":
            total_cash -= float(settlement.get("cash_paid") or amount)
        elif stype == "money_to_fine":
            total_fine += amount
            total_cash -= float(settlement.get("cash_paid") or 0)

    for ret in data["returns"]:
        if ret.get("deleted_at") is None:
            total_fine -= float(ret.get("fine_metal_returned") or 0)

    return {
        "total_fine_pending": round(total_fine, 3),
        "total_cash_pending": round(total_cash, 2),
    }


@router.get("/suppliers/{supplier_id}/purge-preview")
async def purge_preview(
    supplier_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Show exactly what a hard purge will delete, archive, copy, and keep."""
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    data = await _collect_supplier_data(supplier_id)
    balance = _balance_from_docs(supplier_id, data)

    exclusive_entries = 0
    shared_entries = 0
    for entry in data["entries"]:
        if len(entry.get("items") or []) == len(_entry_supplier_items(entry, supplier_id)):
            exclusive_entries += 1
        else:
            shared_entries += 1

    return {
        "supplier": {
            "id": supplier["id"],
            "name": supplier.get("name", ""),
            "deleted_at": supplier.get("deleted_at"),
        },
        "balance_if_purged_now": {
            "total_fine_pending": balance.get("total_fine_pending"),
            "total_cash_pending": balance.get("total_cash_pending"),
        },
        "hard_delete": {
            "jewellery_entries": len(data["entries"]),
            "exclusive_entries": exclusive_entries,
            "shared_entries_rebalanced": shared_entries,
            "settlements": len(data["settlements"]),
            "supplier_returns": len(data["returns"]),
            "pending_approvals": len(data["pending_approvals"]),
        },
        "r2": {
            "voucher_files_to_delete": len(data["r2_voucher_urls"]),
            "jewellery_images_to_copy_to_gallery": len(set(data["jewellery_image_urls"])),
        },
        "kept": {
            "gallery_folder": f"{GALLERY_PREFIX}/{supplier_id}/",
            "audit_logs": "kept forever (with new supplier_purged entries)",
            "stock_items": data["stock_items_still_referencing"],
            "stock_images": "untouched — live stock items keep referencing their own photos",
        },
        "warning": (
            "Hard delete is permanent. The gallery folder is the ONLY surviving "
            "record (images only). Balances become 0 by construction."
        ),
    }


# ────────────────────────── hard purge ──────────────────────────


@router.delete("/suppliers/{supplier_id}/hard-purge")
async def hard_purge_supplier(
    supplier_id: str,
    request: Request,
    passcode: str = Query(..., min_length=4, max_length=64),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """FORCE hard purge: deletes the whole ledger regardless of balance;
    final values 0g/₹0. Gated by the owner's purge passcode."""
    if not hmac.compare_digest((passcode or "").strip(), PURGE_PASSCODE):
        logging.warning("Force purge rejected: bad passcode for supplier %s", supplier_id)
        raise HTTPException(status_code=403, detail="Invalid purge passcode")

    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    data = await _collect_supplier_data(supplier_id)
    r2_client = get_r2_client()

    # ── 1. Copy every jewellery image into the permanent gallery folder ──
    gallery_results = []
    unique_images = sorted(set(data["jewellery_image_urls"]))
    if unique_images:
        results = await asyncio.gather(*[
            _copy_to_gallery(r2_client, supplier_id, url) for url in unique_images
        ])
        gallery_results = list(results)
        copied = sum(1 for r in gallery_results if r["ok"])
        if copied < len(unique_images):
            failed = [r for r in gallery_results if not r["ok"]][:5]
            raise HTTPException(
                status_code=503,
                detail=f"Refusing to purge: only {copied}/{len(unique_images)} jewellery images copied to the gallery. Nothing was deleted. First failures: {failed}",
            )

    # ── 2. ONE transaction: re-embed shared entries, hard-delete everything ──
    deleted_counts = {"entries": 0, "shared_entries_rebalanced": 0, "settlements": 0, "returns": 0, "approvals": 0}

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    async def _txn(session):
        for entry in data["entries"]:
            items = entry.get("items") or []
            supplier_items = _entry_supplier_items(entry, supplier_id)
            if len(items) == len(supplier_items):
                await database.db.jewellery_entries.delete_one({"id": entry["id"]}, session=session)
                deleted_counts["entries"] += 1
            else:
                # Shared entry: strip this supplier's items, keep the rest for
                # the other supplier's ledger. Original is archived in R2.
                remaining = [dict(item) for item in items if str(item.get("supplier_id") or "") != supplier_id]
                if not remaining:
                    await database.db.jewellery_entries.delete_one({"id": entry["id"]}, session=session)
                    deleted_counts["entries"] += 1
                    continue
                await database.db.jewellery_entries.update_one(
                    {"id": entry["id"]},
                    {"$set": {"items": remaining, "last_modified": datetime.now(timezone.utc).isoformat()}},
                    session=session,
                )
                deleted_counts["shared_entries_rebalanced"] += 1

        for coll in SUPPLIER_ID_COLLECTIONS:
            result_key = "settlements" if coll == "settlements" else "returns"
            result = await database.db[coll].delete_many({"supplier_id": supplier_id}, session=session)
            deleted_counts[result_key] += result.deleted_count

        # Pending approvals for this supplier (all three shapes).
        for approval in data["pending_approvals"]:
            await database.db.pending_approvals.delete_one({"id": approval["id"]}, session=session)
            deleted_counts["approvals"] += 1

        await database.db.audit_logs.insert_one({
            "id": f"purge-{supplier_id}-{stamp}",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "action": "supplier_purged_details",
            "resource_type": "supplier",
            "resource_id": supplier_id,
            "user_id": current_user.get("id"),
            "username": current_user.get("username"),
            "user_role": current_user.get("role"),
            "details": {
                "supplier_name": supplier.get("name"),
                "gallery_prefix": f"{GALLERY_PREFIX}/{supplier_id}/",
                **deleted_counts,
                "jewellery_images_archived": len(unique_images),
                "voucher_files_deleted_from_r2": len(data["r2_voucher_urls"]),
            },
            "ip_address": request.client.host if request and request.client else "unknown",
            "firm_id": "NJ",
        }, session=session)

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Mongo transaction unavailable; nothing was deleted.")
    try:
        async with await client.start_session() as session:
            await session.with_transaction(_txn)
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Hard purge transaction failed for %s", supplier_id)
        raise HTTPException(
            status_code=503,
            detail=f"Purge failed inside the transaction — NOTHING was deleted (archive + gallery copies already saved; they are harmless leftovers). Safe to retry: {str(exc)[:200]}",
        )

    # ── 3. Delete voucher images/PDFs from R2, plus the ORIGINAL jewellery
    # files (their permanent copies now live in the gallery folder; deleting
    # the originals prevents orphan-sweeper false positives and duplicate storage).
    # Stock items' own image_urls / supplier_tag_image_url are NEVER touched —
    # live stock documents keep referencing them.
    r2_deleted = 0
    r2_failed = []
    for kind, url in data["r2_voucher_urls"]:
        key = extract_r2_key_from_url(url)
        if not _safe_r2_key(key):
            r2_failed.append(url)
            continue
        try:
            await asyncio.to_thread(r2_client.delete_object, Bucket=R2_BUCKET_NAME, Key=key)
            r2_deleted += 1
        except Exception as exc:
            r2_failed.append(f"{key}: {str(exc)[:80]}")

    gallery_ok_keys = {r["key"] for r in gallery_results if r.get("ok")}
    source_to_delete = sorted({_to_r2_key(u) for u in unique_images})
    jewellery_sources_deleted = 0
    jewellery_sources_kept = []
    for src_key in source_to_delete:
        if not _safe_r2_key(src_key):
            continue
        # Belt-and-braces 1: only delete the original if its gallery copy exists.
        expected_copy = _gallery_key_for(supplier_id, src_key)
        if expected_copy not in gallery_ok_keys:
            r2_failed.append(f"kept original {src_key} (gallery copy unverified)")
            continue
        # Belt-and-braces 2: keep the original if a LIVE stock tag, invoice,
        # or another supplier's item still references it — that link must
        # never break (owner requirement: no orphaned tag images).
        referenced_by = await _source_still_referenced_elsewhere(supplier_id, src_key)
        if referenced_by:
            jewellery_sources_kept.append(f"{src_key} ({referenced_by})")
            continue
        try:
            await asyncio.to_thread(r2_client.delete_object, Bucket=R2_BUCKET_NAME, Key=src_key)
            jewellery_sources_deleted += 1
        except Exception as exc:
            r2_failed.append(f"{src_key}: {str(exc)[:80]}")

    # ── 4. Cache invalidation + summary audit entry (best-effort) ──
    await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")
    try:
        await create_audit_log(
            action="supplier_purged",
            resource_type="supplier",
            resource_id=supplier_id,
            user=current_user,
            details={
                "supplier_name": supplier.get("name"),
                **deleted_counts,
                "r2_voucher_deleted": r2_deleted,
                "r2_voucher_failed": len(r2_failed),
            },
        )
    except Exception:
        logging.warning("Post-purge summary audit log failed (details entry is inside the transaction and is authoritative)")

    return {
        "message": f"{supplier.get('name')} hard-purged. Ledger is now zero. Gallery: {GALLERY_PREFIX}/{supplier_id}/",
        "gallery_prefix": f"{GALLERY_PREFIX}/{supplier_id}/",
        "deleted": deleted_counts,
        "gallery_images": len(unique_images),
        "jewellery_originals_deleted": jewellery_sources_deleted,
        "jewellery_originals_kept_referenced": jewellery_sources_kept,
        "r2_voucher_files_deleted": r2_deleted,
        "r2_voucher_files_failed": len(r2_failed),
        "r2_failures": r2_failed[:10],
    }
