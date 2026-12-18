"""Stock reconciliation helpers split out of billing.py (pure move, no logic change)."""
import logging
import math

from fastapi import HTTPException

from app import database
from app.utils.datetime_utils import get_ist_now_isoformat
from app.routers.billing_common import _invoice_stock_barcodes, _normalized_purity
from app.routers.billing_huid import _pull_released_huids_back


def _validate_invoice_stock_lines(items: list[dict]) -> None:
    """Reject tracked stock lines that cannot be safely claimed and valued."""
    for index, item in enumerate(items or [], start=1):
        if not isinstance(item, dict):
            continue
        barcode = str(item.get("barcode") or "").strip()
        item_id = str(item.get("item_id") or "").strip()
        has_stock_identity = bool(barcode or item_id)
        if item.get("is_unstock") and has_stock_identity:
            raise HTTPException(
                status_code=422,
                detail=f"Invoice item {index} has a stock tag and cannot be marked off-book",
            )
        if not item.get("is_unstock") and not has_stock_identity:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Invoice item {index} must be explicitly marked off-book "
                    "or include a stock tag"
                ),
            )
        if item_id and not barcode:
            raise HTTPException(
                status_code=422,
                detail=f"Invoice item {index} has a stock identity but no claimable barcode",
            )
        if barcode:
            try:
                net_weight = float(item.get("net_weight") or 0)
                metal_rate = float(item.get("metal_rate") or 0)
            except (TypeError, ValueError, OverflowError) as exc:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} has invalid stock weight or gold rate",
                ) from exc
            if not math.isfinite(net_weight) or net_weight <= 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} must have positive net weight",
                )
            if not math.isfinite(metal_rate) or metal_rate <= 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} must have a positive gold rate",
                )


async def _restore_invoice_stock_in_session(invoice: dict, *, session) -> None:
    invoice_id = invoice["id"]
    for item in invoice.get("items", []):
        if not item.get("barcode") or item.get("is_unstock", False):
            continue
        result = await database.db.stock_items.update_one(
            {
                "id": str(item["barcode"]),
                "status": "sold",
                "invoice_id": invoice_id,
            },
            {
                "$set": {"status": "in_stock", "last_modified": get_ist_now_isoformat()},
                "$unset": {"sold_at": "", "invoice_id": ""},
            },
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {item['barcode']} is no longer linked to this invoice",
            )
        # The piece is back in the shop, so pull the HUIDs it released to the
        # HUID Manager back onto it. This is data tidiness, not money or stock
        # safety, so it must never break the restore transaction: skip it when
        # there is nothing to pull and log any failure instead of raising.
        try:
            restored_stock = await database.db.stock_items.find_one(
                {"id": str(item["barcode"])},
                {"id": 1, "huids": 1, "released_huids": 1},
                session=session,
            )
            if restored_stock and restored_stock.get("released_huids"):
                await _pull_released_huids_back(restored_stock, session=session)
        except Exception as huid_restore_error:
            logging.warning(
                "HUID Manager pull-back after restoring tag %s failed: %s",
                item.get("barcode"),
                huid_restore_error,
            )


async def _reconcile_corrected_stock_in_session(
    invoice_id: str,
    old_items: list[dict],
    new_items: list[dict],
    *,
    session,
) -> None:
    old_barcodes = set(_invoice_stock_barcodes(old_items))
    new_barcodes = set(_invoice_stock_barcodes(new_items))
    removed = sorted(old_barcodes - new_barcodes)
    added = sorted(new_barcodes - old_barcodes)
    retained = sorted(old_barcodes & new_barcodes)

    await _validate_invoice_stock_records_in_session(new_items, session=session)
    for barcode in retained:
        stock = await database.db.stock_items.find_one({"id": barcode, "deleted_at": None}, session=session)
        if not stock or stock.get("status") != "sold" or stock.get("invoice_id") != invoice_id:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} is no longer linked to this invoice")
    for barcode in removed:
        result = await database.db.stock_items.update_one(
            {"id": barcode, "deleted_at": None, "status": "sold", "invoice_id": invoice_id},
            {
                "$set": {"status": "in_stock", "last_modified": get_ist_now_isoformat()},
                "$unset": {"sold_at": "", "invoice_id": ""},
            },
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} could not be released safely")
    if added:
        await _claim_invoice_stock_items_in_session(invoice_id, added, session=session)


async def _claim_invoice_stock_items_in_session(
    invoice_id: str,
    barcodes: list[str],
    *,
    session,
) -> list[str]:
    """Claim every stock tag or let the surrounding transaction abort all claims."""
    claimed = []
    now = get_ist_now_isoformat()
    for barcode in barcodes:
        result = await database.db.stock_items.update_one(
            {
                "id": barcode,
                "deleted_at": None,
                "status": "in_stock",
                "invoice_id": None,
                # Legacy/imported stock has no required-workflow flag. New stock always
                # sets it and must be attached_tallied before finalization can claim it —
                # unless an admin explicitly allowed a no-tag sale (allow_no_tag_sale),
                # e.g. imported old stock being sold while its RFID tag is still pending.
                "$or": [
                    {"tag_workflow_required": {"$ne": True}},
                    {"tag_workflow_state": "attached_tallied"},
                    {"tag_workflow_state": "allow_no_tag_sale"},
                ],
            },
            {"$set": {
                "status": "sold",
                "sold_at": now,
                "invoice_id": invoice_id,
            }},
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Stock tag {barcode} is deleted, unavailable, already sold, "
                    "or has not completed RFID verification"
                ),
            )
        claimed.append(barcode)
    # Sold tags leave any stock set they belonged to. When fewer than two unsold
    # pieces remain, dissolve the set so stale "sold together" hints never show.
    set_groups: dict[str, list[int]] = {}
    for barcode in claimed:
        doc = await database.db.stock_items.find_one(
            {"id": barcode}, {"set_group_id": 1, "set_member_tags": 1}, session=session,
        )
        if doc and doc.get("set_group_id"):
            group_id = str(doc["set_group_id"])
            members = set(set_groups.get(group_id, [])) | {int(barcode)}
            members.update(int(t) for t in (doc.get("set_member_tags") or []))
            set_groups[group_id] = sorted(members)
    for group_id, member_tags in set_groups.items():
        remaining = await database.db.stock_items.find({
            "tag_number": {"$in": member_tags},
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": ["sold", "melted"]},
        }, {"tag_number": 1}, session=session).to_list(len(member_tags) or 1)
        remaining_tags = sorted(int(doc["tag_number"]) for doc in remaining)
        sold_out_tags = sorted(set(member_tags) - set(remaining_tags))
        if sold_out_tags:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": sold_out_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
                session=session,
            )
        if len(remaining_tags) >= 2:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": remaining_tags}, "deleted_at": None},
                {"$set": {"set_member_tags": remaining_tags}},
                session=session,
            )
        else:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": member_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
                session=session,
            )
    return claimed


async def _validate_invoice_stock_records_in_session(items: list[dict], *, session) -> None:
    """Compare every tracked bill line to its authoritative stock record."""
    for item in items:
        barcode = str(item.get("barcode") or "").strip()
        if not barcode or item.get("is_unstock", False):
            continue
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} was not found")
        item_id = str(item.get("item_id") or "").strip()
        if item_id and item_id != str(stock.get("id") or ""):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} has a mismatched item identity")
        try:
            billed_weight = float(item.get("net_weight"))
            stock_weight = float(stock.get("net_weight_grams"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} has invalid weight data") from exc
        if (
            not math.isfinite(billed_weight)
            or not math.isfinite(stock_weight)
            or abs(billed_weight - stock_weight) > 0.005
        ):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} net weight does not match inventory")
        if _normalized_purity(item.get("purity")) != _normalized_purity(stock.get("purity")):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} purity does not match inventory")
