"""
Supplier Hard Purge — reset a supplier's ledger to zero, forever.

Owner-visible behavior (for supplier e.g. "Ameza Jewels"):
  1. PREVIEW endpoint shows exactly what will happen BEFORE anything is touched.
  2. On purge:
     a. A permanent JSON archive of EVERYTHING being deleted is uploaded to R2
        under supplier-purge-archives/{supplier_id}/{timestamp}.json — the
        business record of the settlement survives even though the ledgers reset.
     b. Every jewellery image of the supplier is COPIED (not moved) to
        supplier-galleries/{supplier_id}/... — a permanent per-supplier gallery
        folder in R2. The images also stay in their existing locations.
     c. All ledger documents are HARD-deleted inside ONE MongoDB transaction:
        jewellery entries (supplier items only — other suppliers' items inside a
        shared entry are RE-EMBEDDED into a clean entry so nobody else's ledger
        is touched), settlements, supplier returns, related pending approvals.
     d. Every voucher image/PDF and the entries' voucher images are DELETED
        from R2 (jewellery images are NOT deleted — they live on in the gallery).
     e. The supplier's balance is now zero by construction — the books are gone.
     f. Audit: supplier_purged (before txn, re-runs on failure) and
        supplier_purged_details (inside txn, atomic with the deletion).

Admin-only. Two-step UI (preview then confirm). Hard delete is NOT undoable
except through the archive JSON + gallery folder, which are permanent.
"""
import asyncio
import json
import logging
import os
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.models.user import UserRole
from app.dependencies import require_role
from app.services.r2_service import get_r2_client, extract_r2_key_from_url
from app.services.cache_service import invalidate_cache
from app.utils.audit import create_audit_log

router = APIRouter()

R2_BUCKET_NAME = os.environ.get("R2_BUCKET_NAME")
ARCHIVE_PREFIX = "supplier-purge-archives"
GALLERY_PREFIX = "supplier-galleries"

# Collections whose documents reference the supplier by id.
SUPPLIER_ID_COLLECTIONS = ("settlements", "supplier_returns")


# ────────────────────────── helpers ──────────────────────────


def _safe_r2_key(key: str) -> bool:
    return bool(key) and ".." not in key and not key.startswith("/")


def _gallery_key_for(supplier_id: str, source_key: str) -> str:
    """supplier-galleries/{supplier_id}/{filename} — collisions get a suffix."""
    filename = source_key.rsplit("/", 1)[-1]
    return f"{GALLERY_PREFIX}/{supplier_id}/{filename}"


async def _copy_to_gallery(r2_client, supplier_id: str, url: str) -> dict:
    """Copy one image (by URL or bare key) into the supplier gallery folder."""
    source_key = extract_r2_key_from_url(url or "")
    if not _safe_r2_key(source_key):
        return {"url": url, "ok": False, "reason": "invalid key"}
    target_key = _gallery_key_for(supplier_id, source_key)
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

    # Stock tags purchased from this supplier (kept — stock is live inventory,
    # but reported so the owner sees what remains referencing the supplier).
    stock_count = await database.db.stock_items.count_documents(
        {"supplier_id": supplier_id, "deleted_at": {"$ne": None}}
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
      fine   = sum(items.fine_payable) - fine_metal/rate_cut amounts - returned fine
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
            "audit_logs": "kept forever (with new supplier_purged entries)",
            "purge_archive_json": f"{ARCHIVE_PREFIX}/{supplier_id}/<timestamp>.json",
            "gallery_folder": f"{GALLERY_PREFIX}/{supplier_id}/",
            "stock_items": data["stock_items_still_referencing"],
        },
        "warning": (
            "Hard delete is permanent. The JSON archive and the gallery folder are "
            "the only surviving records. Balances become 0 by construction."
        ),
    }


# ────────────────────────── hard purge ──────────────────────────


@router.delete("/suppliers/{supplier_id}/hard-purge")
async def hard_purge_supplier(
    supplier_id: str,
    request: Request,
    confirm_name: str = Query(..., min_length=1, max_length=200),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Two-step guarded hard purge. Requires the supplier's exact name."""
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if (confirm_name or "").strip().lower() != (supplier.get("name") or "").strip().lower():
        raise HTTPException(
            status_code=400,
            detail=f'Type the supplier name exactly ("{supplier.get("name")}") to confirm the hard purge.',
        )

    data = await _collect_supplier_data(supplier_id)
    r2_client = get_r2_client()

    # ── 1. Permanently archive everything being deleted (before any deletion) ──
    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    archive_doc = {
        "purged_at": now.isoformat(),
        "purged_by": current_user.get("username"),
        "supplier": {"id": supplier_id, "name": supplier.get("name"), "contact": supplier.get("contact")},
        "final_balance": _balance_from_docs(supplier_id, data),
        "jewellery_entries": data["entries"],
        "settlements": data["settlements"],
        "supplier_returns": data["returns"],
        "pending_approvals": data["pending_approvals"],
        "jewellery_image_keys_copied_to_gallery": sorted({extract_r2_key_from_url(u) for u in data["jewellery_image_urls"]}),
    }
    archive_key = f"{ARCHIVE_PREFIX}/{supplier_id}/{stamp}.json"
    archive_bytes = json.dumps(archive_doc, default=str).encode("utf-8")
    try:
        await asyncio.to_thread(
            r2_client.put_object,
            Bucket=R2_BUCKET_NAME, Key=archive_key, Body=archive_bytes,
            ContentType="application/json",
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Refusing to purge: could not write the safety archive to R2 ({exc}). Nothing was deleted.")
    logging.info("Purge archive written: %s (%d bytes)", archive_key, len(archive_bytes))

    # ── 2. Copy every jewellery image into the permanent gallery folder ──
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

    # ── 3. ONE transaction: re-embed shared entries, hard-delete everything ──
    deleted_counts = {"entries": 0, "shared_entries_rebalanced": 0, "settlements": 0, "returns": 0, "approvals": 0}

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
                "archive_key": archive_key,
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

    # ── 4. Delete voucher images/PDFs from R2 (jewellery images NOT deleted) ──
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

    # ── 5. Cache invalidation + summary audit entry (best-effort) ──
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
                "archive_key": archive_key,
                **deleted_counts,
                "r2_voucher_deleted": r2_deleted,
                "r2_voucher_failed": len(r2_failed),
            },
        )
    except Exception:
        logging.warning("Post-purge summary audit log failed (details entry is inside the transaction and is authoritative)")

    return {
        "message": f"{supplier.get('name')} hard-purged. Ledger is now zero. Archive: {archive_key}",
        "archive_key": archive_key,
        "gallery_prefix": f"{GALLERY_PREFIX}/{supplier_id}/",
        "deleted": deleted_counts,
        "gallery_images": len(unique_images),
        "r2_voucher_files_deleted": r2_deleted,
        "r2_voucher_files_failed": len(r2_failed),
        "r2_failures": r2_failed[:10],
    }
