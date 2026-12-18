"""
Approval System API Routes
Entry approval workflow for staff submissions
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.transactions import TransactionUnavailable, run_in_transaction
from typing import List, Optional
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
import logging
import os
from app.utils.image_utils import extract_r2_key_from_url  # 🚨 CRITICAL FIX: Use centralized URL parser

# Import dependencies from app/
from app import database
from app.models.approval import PendingApproval
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.utils.audit import create_audit_log
from app.dependencies import (
    require_role, require_admin_or_staff, require_approvals_access, verify_firm_access,
    firm_scope_filter, firm_document_guard, require_document_firm,
)
from app.config import Config

# The approvals list is firm-scoped like the supplier books: the IE1 owner-wide
# view deliberately includes NJ rows. Without this exception an admin in that
# view could SEE every pending entry but every approve/reject returned
# 404 "Not found" from the cross-firm write guard. Only admins may cross firms;
# staff still get 404 for the other firm's rows.
_approval_guard = firm_document_guard(
    "pending_approvals", "approval_id", allow_admin_cross_firm=True
)
from app.services.cache_service import invalidate_cache
from app.services.r2_service import get_r2_client

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')



router = APIRouter()


def _may_self_approve(user: dict | None) -> bool:
    """Whether this account is allowed to approve a request it submitted itself.

    Four-eyes exists so no single employee can slip a document past a second
    pair of eyes. The owner (Config.OWNER_USERNAME) is the business's own final
    signature, and blocking him left his own requests (weight changes,
    settlements) permanently stuck whenever no other admin was available. Every
    owner self-approval is flagged in the audit log; everyone else still needs a
    second admin.
    """
    if not user:
        return False
    return str(user.get("username") or "").strip() == str(Config.OWNER_USERNAME or "").strip()


class ApprovalSubmission(BaseModel):
    type: str = Field(..., min_length=1, max_length=50)
    data: dict = Field(...)
    notes: Optional[str] = Field(None, max_length=500)


# ==================== HELPER FUNCTIONS ====================

def delete_image_from_r2(image_url: str) -> bool:
    """
    Delete image from R2 storage given its full URL.

    Returns True if deleted successfully, False otherwise.
    """
    if not image_url:
        return False

    try:
        key = extract_r2_key_from_url(image_url)
        if not key:
            logging.warning(f"Could not extract key from URL: {image_url}")
            return False

        client = get_r2_client()
        client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
        logging.info(f"Deleted orphaned image: {key}")
        return True
    except Exception as e:
        logging.error(f"Failed to delete image {image_url}: {e}")
        return False


def cleanup_rejected_approval_images(approval_data: dict):
    """
    Delete all images associated with a rejected approval.

    Handles both jewellery entries and settlements.
    """
    approval_type = approval_data.get("type")
    data = approval_data.get("data", {})

    deleted_count = 0
    failed_count = 0

    if approval_type == "jewellery_entry":
        # Delete voucher images
        voucher_images = data.get("voucher_images", [])
        if isinstance(voucher_images, list):
            for img_url in voucher_images:
                if delete_image_from_r2(img_url):
                    deleted_count += 1
                else:
                    failed_count += 1

        # Also check old single voucher_image field
        voucher_image = data.get("voucher_image")
        if voucher_image and voucher_image not in voucher_images:
            if delete_image_from_r2(voucher_image):
                deleted_count += 1
            else:
                failed_count += 1

        # Delete jewellery item images
        items = data.get("items", [])
        for item in items:
            jewellery_image = item.get("jewellery_image")
            if jewellery_image:
                if delete_image_from_r2(jewellery_image):
                    deleted_count += 1
                else:
                    failed_count += 1

    elif approval_type == "settlement":
        # Delete settlement voucher image
        voucher_image = data.get("voucher_image")
        if voucher_image:
            if delete_image_from_r2(voucher_image):
                deleted_count += 1
            else:
                failed_count += 1

    if deleted_count > 0:
        logging.info(f"Cleaned up {deleted_count} orphaned images from rejected {approval_type}")
    if failed_count > 0:
        logging.warning(f"Failed to delete {failed_count} images from rejected {approval_type}")

    return {"deleted": deleted_count, "failed": failed_count}


_APPROVAL_FIRMS = ("NJ", "IE1")


def _approval_firm(approval: dict) -> Optional[str]:
    """The firm an approval belongs to, or None when it cannot be told.

    Legacy approvals carry no firm_id. Guessing NJ would put an IE1 voucher /
    entry into the NJ book, so callers fall back to the supplier or invoice
    they already loaded instead.
    """
    firm = approval.get("firm_id")
    if firm in _APPROVAL_FIRMS:
        return firm
    data_firm = (approval.get("data") or {}).get("firm_id")
    return data_firm if data_firm in _APPROVAL_FIRMS else None


async def _invoice_firm(approval: dict) -> str:
    """The firm of the bill an approval acts on (weight change, HUID sale).

    The bill's own firm decides its book: finalizing an IE1 bill with the
    approval's firm (or a blind NJ default) failed the IE1/NJ check inside
    billing._finalize_invoice_in_transaction with "Invoice not found", so the
    weights were approved but the bill never finalized.
    """
    invoice_id = str((approval.get("data") or {}).get("invoice_id") or "").strip()
    if invoice_id:
        invoice = await database.db.invoices.find_one(
            {"id": invoice_id, "deleted_at": None}, {"firm_id": 1}
        )
        firm = (invoice or {}).get("firm_id")
        if firm in _APPROVAL_FIRMS:
            return firm
    return _approval_firm(approval) or "NJ"


async def _insert_settlement_from_approval(approval: dict, approval_id: str, session) -> None:
    """Validate and insert the settlement carried by an approval.

    Extracted from approve_entry so the same code runs inside the approval
    transaction (session != None) and, when transactions are unavailable,
    as the standalone non-atomic path (session=None). Raises on invalid
    data; the caller's transaction (if any) rolls the status flip back.
    """
    data = approval["data"]
    settlement_id = data.get("id", "NO_ID")
    logging.info(
        f"Inserting settlement from approval {approval_id}, settlement_id={settlement_id}"
    )

    if not data.get("supplier_id") or not data.get("supplier_name"):
        logging.error(f"❌ Settlement {settlement_id} missing supplier_id or supplier_name!")
        raise HTTPException(
            status_code=400,
            detail="Invalid approval data: missing supplier_id or supplier_name in settlement"
        )

    settlement_data = data.copy()
    # A staff submission always carries the firm, but a legacy approval does
    # not, and a hand-typed typo ("nj") hides the row from both firm books.
    # The approval's own firm is the honest answer; None if even that is blank.
    if settlement_data.get("firm_id") not in _APPROVAL_FIRMS:
        settlement_data["firm_id"] = _approval_firm(approval)
    # Preserve who submitted this settlement for audit trail
    settlement_data["created_by"] = approval.get("submitted_by")
    settlement_data["created_by_name"] = approval.get("submitted_by_name")

    await database.db.settlements.insert_one(settlement_data, session=session)
    logging.info(f"✅ Inserted settlement {settlement_id} (approval {approval_id})")

    # Invalidate ledger cache
    await invalidate_cache(f"ledger:supplier:{data['supplier_id']}")
    await invalidate_cache("ledger:*")


async def _insert_jewellery_entry_from_approval(approval: dict, session) -> dict:
    """Normalize and insert the jewellery entry carried by an approval.

    Returns the normalized document. Runs inside the approval transaction
    when one is active (session != None).
    """
    from app.models.jewellery import JewelleryEntry

    entry_data = approval["data"].copy()
    entry_data["status"] = "approved"  # Set status to approved when admin approves
    if entry_data.get("firm_id") not in _APPROVAL_FIRMS:
        entry_data["firm_id"] = _approval_firm(approval)

    # Preserve who submitted this entry for audit trail
    entry_data["created_by"] = approval.get("submitted_by")
    entry_data["created_by_name"] = approval.get("submitted_by_name")

    # Process through Pydantic model to run validators and normalization
    # (ensures normalize_voucher_images validator runs)
    entry_obj = JewelleryEntry(**entry_data)
    normalized_data = entry_obj.model_dump()

    await database.db.jewellery_entries.insert_one(normalized_data, session=session)

    # Invalidate ledger cache for affected suppliers
    supplier_ids = set(item["supplier_id"] for item in approval["data"]["items"])
    for supplier_id in supplier_ids:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache("ledger:*")
    return normalized_data


async def _materialize_supplier_return_approval(approval: dict, session=None) -> tuple[dict, bool]:
    """Create an approved supplier return once; return (document, replayed).

    When called inside an approval transaction, `session` must be threaded
    into every query/insert so all reads and writes commit (or abort)
    together with the pending-approval status flip.
    """
    from app.models.supplier_return import SupplierReturn

    return_obj = SupplierReturn(**approval["data"])
    supplier = await database.db.suppliers.find_one({
        "id": return_obj.supplier_id,
        "deleted_at": None,
    }, session=session)
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier no longer exists")
    if supplier.get("name") != return_obj.supplier_name:
        raise HTTPException(status_code=400, detail="Supplier name no longer matches")

    entry = await database.db.jewellery_entries.find_one({"id": return_obj.entry_id}, session=session)
    if not entry:
        raise HTTPException(status_code=404, detail="Jewellery entry no longer exists")
    if return_obj.item_index >= len(entry.get("items", [])):
        raise HTTPException(status_code=400, detail="Supplier return item no longer exists")
    if entry["items"][return_obj.item_index].get("supplier_id") != return_obj.supplier_id:
        raise HTTPException(status_code=400, detail="Supplier return item belongs to another supplier")

    identity = {
        "entry_id": return_obj.entry_id,
        "item_index": return_obj.item_index,
        "deleted_at": None,
    }
    existing = await database.db.supplier_returns.find_one(identity, session=session)
    if existing:
        await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
        await invalidate_cache("ledger:*")
        return existing, True

    return_data = return_obj.model_dump()
    if return_data.get("firm_id") not in _APPROVAL_FIRMS:
        # The entry that owns the item is the authority on its firm; an approval
        # written before returns were stamped may carry no firm at all.
        entry_firm = entry.get("firm_id")
        return_data["firm_id"] = (
            entry_firm if entry_firm in _APPROVAL_FIRMS else _approval_firm(approval)
        )
    return_data["created_by"] = approval.get("submitted_by")
    return_data["created_by_name"] = approval.get("submitted_by_name")
    try:
        await database.db.supplier_returns.insert_one(return_data, session=session)
    except DuplicateKeyError:
        existing = await database.db.supplier_returns.find_one(identity, session=session)
        if not existing:
            raise
        await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
        await invalidate_cache("ledger:*")
        return existing, True

    await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
    await invalidate_cache("ledger:*")
    return return_data, False


_WEIGHT_CHANGE_APPROVAL_TYPE = "stock_weight_change"


async def _validate_weight_change_approval(approval: dict) -> None:
    """Ensure the admin reviews the same bill weights the staff requested.

    The request is bound to a fingerprint of the bill (items, totals, payments).
    If the bill or the stock record moved after the request, the approval is
    stale and must be raised again — otherwise an admin could approve weights
    nobody is actually billing.
    """
    from app.routers import billing

    data = approval.get("data") or {}
    invoice_id = str(data.get("invoice_id") or "").strip()
    if not invoice_id:
        raise HTTPException(status_code=400, detail="Invalid weight change approval: missing invoice")
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice:
        raise HTTPException(status_code=409, detail="This bill is no longer available for weight approval")
    if invoice.get("status") not in {"Draft", "Estimate"}:
        raise HTTPException(status_code=409, detail="Only an unfinalized bill can be approved for a weight change")
    if data.get("invoice_fingerprint") != billing._weight_change_fingerprint(invoice):
        raise HTTPException(
            status_code=409,
            detail="The bill changed after this request. Review the current bill and request approval again.",
        )
    requested = {
        (str(change.get("barcode") or ""), round(float(change.get("billed_net_weight") or 0), 3))
        for change in (data.get("weight_changes") or [])
    }
    current = {
        (str(change.get("barcode") or ""), round(float(change.get("billed_net_weight") or 0), 3))
        for change in await billing._invoice_weight_change_lines(invoice.get("items") or [])
    }
    if not requested or requested != current:
        raise HTTPException(
            status_code=409,
            detail="The billed weights changed after this request. Request approval again.",
        )


async def _apply_weight_change_approval(approval: dict, session, reviewer: dict | None = None) -> dict:
    """Move each approved tag to the billed weight, keeping the original one.

    The stock item ends up with:
      * gross/net weights = the approved (physically true) weights
      * original_* = the scale weights from before the change, once
      * billed_* = the weights on the bill, plus who approved and why
      * weight_change_history = one auditable entry per change
    """
    from app.routers import billing

    data = approval.get("data") or {}
    changes = data.get("weight_changes") or []
    if not changes:
        raise HTTPException(status_code=409, detail="This weight change request has no changed weights")
    approver = (reviewer or {}).get("username") or approval.get("reviewed_by") or "admin"
    reason_label = data.get("reason_label") or billing._weight_change_reason_label(data.get("reason"))
    note = str(data.get("note") or "").strip()
    now = get_ist_now_isoformat()
    applied = []
    for change in changes:
        barcode = str(change.get("barcode") or "").strip()
        if not barcode:
            raise HTTPException(status_code=409, detail="A weight change line is missing its stock tag")
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} was not found")
        if stock.get("status") != "in_stock" or stock.get("invoice_id"):
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {change.get('tag_number') or barcode} is no longer available to sell",
            )
        try:
            stock_net = float(stock.get("net_weight_grams") or 0)
            approved_net = float(change.get("billed_net_weight") or 0)
            approved_gross = float(change.get("billed_gross_weight") or 0)
            approved_less = float(change.get("billed_less_weight") or 0)
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} has invalid weight data") from exc
        if abs(approved_net - float(change.get("stock_net_weight") or 0)) <= 0.005:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {barcode} already matches the billed weight; request again from the current bill",
            )
        if abs(stock_net - float(change.get("stock_net_weight") or 0)) > 0.005:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {barcode} weight changed after this request. Request approval again.",
            )
        update_fields = {
            "gross_weight_grams": round(approved_gross, 3),
            "less_weight_grams": round(approved_less, 3),
            "net_weight_grams": round(approved_net, 3),
            "billed_gross_weight_grams": round(approved_gross, 3),
            "billed_net_weight_grams": round(approved_net, 3),
            "weight_link_reason": f"{reason_label}{f' — {note}' if note else ''} (approved by {approver})",
            "weight_linked_by": approver,
            "weight_linked_at": now,
            "last_modified": now,
            "modified_by": approver,
        }
        update_ops = {"$set": update_fields}
        if stock.get("original_gross_weight_grams") is None and stock.get("original_net_weight_grams") is None:
            update_fields["original_gross_weight_grams"] = round(float(stock.get("gross_weight_grams") or 0), 3)
            update_fields["original_net_weight_grams"] = round(stock_net, 3)
        update_ops["$push"] = {
            "weight_change_history": {
                "at": now,
                "by": approver,
                "approval_id": approval.get("id"),
                "reason": data.get("reason"),
                "reason_label": reason_label,
                "note": note,
                "from_gross_weight": round(float(stock.get("gross_weight_grams") or 0), 3),
                "from_net_weight": round(stock_net, 3),
                "to_gross_weight": round(approved_gross, 3),
                "to_net_weight": round(approved_net, 3),
            }
        }
        result = await database.db.stock_items.update_one(
            {
                "id": barcode,
                "deleted_at": None,
                "status": "in_stock",
                "invoice_id": None,
            },
            update_ops,
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {change.get('tag_number') or barcode} changed while approving — refresh and retry",
            )
        applied.append({
            "barcode": barcode,
            "tag_number": change.get("tag_number"),
            "from_net_weight": round(stock_net, 3),
            "to_net_weight": round(approved_net, 3),
        })
    return {
        "invoice_id": str(data.get("invoice_id") or ""),
        "firm_id": await _invoice_firm(approval),
        "applied": applied,
    }


async def _finalize_weight_change_bill(invoice_id: str, firm_id: str, current_user: dict) -> dict:
    """Finalize the approved bill; a failure here never undoes the approval.

    The weights are physically true once the piece is altered, so they stay
    applied even if the bill cannot be finalized yet (for example a payment
    figure an admin still has to correct). The staff member is told exactly
    what is left to do.
    """
    from app.routers import billing

    client = database.get_mongo_client()
    if client is None:
        return {
            "finalized": False,
            "warning": "Weight approved, but the bill could not be finalized automatically. Open the bill and finalize it.",
        }
    try:
        async with await client.start_session() as session:
            updated, replayed = await session.with_transaction(
                lambda active_session: billing._finalize_invoice_in_transaction(
                    invoice_id,
                    firm_id,
                    None,
                    current_user,
                    session=active_session,
                )
            )
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
        logging.warning("Weight change approved but bill %s not finalized: %s", invoice_id, detail)
        return {
            "finalized": False,
            "warning": f"Weight approved, but the bill still needs attention: {detail}",
        }
    except Exception as exc:  # pragma: no cover - defensive
        logging.exception("Weight change approval could not finalize bill %s", invoice_id)
        return {
            "finalized": False,
            "warning": f"Weight approved, but the bill could not be finalized automatically: {exc}",
        }
    if not replayed:
        try:
            await create_audit_log(
                action="finalize",
                resource_type="invoice",
                resource_id=invoice_id,
                user=current_user,
                details={
                    "invoice_number": updated.get("invoice_number"),
                    "grand_total": updated.get("grand_total"),
                    "via": "weight_change_approval",
                },
                firm_id=firm_id,
            )
        except Exception as audit_error:  # pragma: no cover - defensive
            logging.warning("Audit failed for weight-change finalize %s: %s", invoice_id, audit_error)
        try:
            await billing._push_sold_huids_to_manager(updated, current_user)
        except Exception as push_error:  # pragma: no cover - defensive
            logging.warning("HUID push failed after weight-change finalize %s: %s", invoice_id, push_error)
    return {
        "finalized": True,
        "invoice_number": updated.get("invoice_number"),
        "grand_total": updated.get("grand_total"),
    }


async def _validate_ie1_huid_sale_approval(approval: dict) -> None:
    """Ensure an admin reviews the same live bill and HUID tags that were requested."""
    from app.routers import billing

    data = approval.get("data") or {}
    invoice_id = str(data.get("invoice_id") or "").strip()
    if not invoice_id:
        raise HTTPException(status_code=400, detail="Invalid HUID sale approval: missing invoice")
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice or (invoice.get("firm_id") or "NJ") != "IE1":
        raise HTTPException(status_code=409, detail="This bill is no longer available for HUID sale approval")
    if invoice.get("status") not in {"Draft", "Estimate"}:
        raise HTTPException(status_code=409, detail="Only an unfinalized bill can be approved")
    if data.get("invoice_fingerprint") != billing._ie1_huid_sale_approval_fingerprint(invoice):
        raise HTTPException(status_code=409, detail="The bill changed after this request. Review the current bill and request approval again.")
    restricted = await billing._ie1_restricted_huid_sale_details(invoice.get("items") or [])
    if not restricted or restricted != data.get("restricted_stock"):
        raise HTTPException(status_code=409, detail="The restricted HUID tags changed after this request. Request approval again.")


@router.post("/approvals")
async def submit_for_approval(
    approval_data: ApprovalSubmission,
    current_user: dict = Depends(require_role([UserRole.STAFF])),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Submit entry for admin approval (Staff only)"""
    verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
    approval = PendingApproval(
        firm_id=verified_firm_id,
        type=approval_data.type,
        data=approval_data.data,
        submitted_by=current_user["username"],
        submitted_by_name=current_user["full_name"]
    )

    await database.db.pending_approvals.insert_one(approval.model_dump())

    # AUDIT LOG
    await create_audit_log(
        action="submit_approval",
        resource_type="approval",
        resource_id=approval.id,
        user=current_user,
        details={
            "type": approval.type,
            "submitted_by": approval.submitted_by
        }
    )

    # Notify all admins (in-app feed + push). Best-effort — never block submit.
    try:
        from app.utils.notify import notify_user
        type_label = "Settlement" if approval.type == "settlement" else "Jewellery entry"
        admins = await database.db.users.find(
            {"role": "admin", "is_active": {"$ne": False}, "deleted_at": None}, {"id": 1}
        ).to_list(length=50)
        for admin in admins:
            await notify_user(
                admin.get("id"),
                title="New approval pending",
                body=f"{type_label} from {approval.submitted_by_name} needs your approval.",
                url="/notifications",
                ntype="approval",
                tag="approval",
            )
    except Exception as e:
        logging.warning(f"approval notify failed: {e}")

    return {"message": "Submitted for approval", "approval_id": approval.id}

@router.get("/approvals")
async def get_pending_approvals(
    page: int = 1,
    page_size: int = 50,
    status: str = "pending",
    supplier_id: Optional[str] = Query(None, description="Only this supplier's requests"),
    current_user: dict = Depends(require_approvals_access),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get pending approvals with pagination (Admin or users with approvals_manage module)"""
    verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
    query = {"$and": [firm_scope_filter(verified_firm_id), {"status": status}]} if status else firm_scope_filter(verified_firm_id)
    if isinstance(supplier_id, str) and supplier_id:
        # A settlement stores supplier_id at data.supplier_id; a jewellery entry
        # stores it only inside data.items[]. Checked against the live database:
        # 197 of 197 entry approvals have the id on the item, none at the top.
        # Matching only the top level silently hid every pending entry from the
        # supplier's ledger.
        query = {
            "$and": [
                query,
                {
                    "$or": [
                        {"data.supplier_id": supplier_id},
                        {"data.items.supplier_id": supplier_id},
                    ]
                },
            ]
        }
    result = await paginate_results(
        collection=database.db.pending_approvals,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="submitted_at",
        sort_order=-1
    )

    # Transform to PendingApproval models
    result["items"] = [PendingApproval(**approval).model_dump() for approval in result["items"]]
    return result

@router.post("/approvals/{approval_id}/approve")
async def approve_entry(
    request: Request,
    approval_id: str,
    current_user: dict = Depends(require_approvals_access),
    _: None = Depends(_approval_guard)
):
    """Approve a pending entry (Admin or users with approvals_manage module)"""
    try:
        approval = await database.db.pending_approvals.find_one({"id": approval_id})
        if not approval:
            raise HTTPException(status_code=404, detail="Approval not found")

        # SECURITY FIX: Four-eyes principle - prevent self-approval, except for
        # the owner (the business's own final signature; audited below).
        if approval.get("submitted_by") == current_user.get("username") and not _may_self_approve(current_user):
            raise HTTPException(
                status_code=403,
                detail="Cannot approve your own request. Another admin must approve this entry."
            )

        if approval["type"] == "ie1_huid_sale":
            if current_user.get("role") != UserRole.ADMIN.value:
                raise HTTPException(status_code=403, detail="Only an admin can approve a restricted HUID sale")
            await _validate_ie1_huid_sale_approval(approval)

        if approval["type"] == _WEIGHT_CHANGE_APPROVAL_TYPE:
            if current_user.get("role") != UserRole.ADMIN.value:
                raise HTTPException(status_code=403, detail="Only an admin can approve a stock weight change")
            await _validate_weight_change_approval(approval)

        # 🚨 P0 FIX: Validate data BEFORE marking as approved (prevent race condition)
        # Previous code marked as approved first, then validated, then rolled back on error
        # This created a window where invalid data was marked as approved
        if approval["type"] == "jewellery_entry":
            # Validate all items have required supplier fields
            if "items" in approval["data"]:
                for item in approval["data"]["items"]:
                    if not item.get("supplier_id") or not item.get("supplier_name"):
                        raise HTTPException(
                            status_code=400,
                            detail="Invalid approval data: missing supplier_id or supplier_name in items"
                        )

        # Transactional approval (review #3): the status flip and the
        # materializing insert happen inside ONE transaction, so a crash or
        # error between the two can no longer leave an approval marked
        # approved with no settlement/entry behind it. The insert work runs
        # first inside the transaction; the status flip is the final write and
        # acts as the guard against double-approval. If the flip races
        # (another admin won), with_transaction aborts and the insert rolls
        # back with it.
        async def _apply_approval(session):
            if approval["type"] == "jewellery_entry":
                await _insert_jewellery_entry_from_approval(approval, session)
            elif approval["type"] == "settlement":
                await _insert_settlement_from_approval(approval, approval_id, session)
            elif approval["type"] == "supplier_return":
                await _materialize_supplier_return_approval(approval, session)
            elif approval["type"] == "ie1_huid_sale":
                pass  # approval only; bill conversion happens separately
            elif approval["type"] == _WEIGHT_CHANGE_APPROVAL_TYPE:
                await _apply_weight_change_approval(approval, session, current_user)
            else:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unknown approval type: {approval['type']}"
                )

            update_result = await database.db.pending_approvals.find_one_and_update(
                {
                    "id": approval_id,
                    "status": "pending"  # Only update if still pending
                },
                {
                    "$set": {
                        "status": "approved",
                        "reviewed_by": current_user["username"],
                        "reviewed_at": get_ist_now_isoformat()
                    }
                },
                session=session,
                return_document=True
            )
            if not update_result:
                # Already approved or rejected by another admin. Raising inside
                # the transaction aborts it, rolling back the insert above.
                raise HTTPException(
                    status_code=409,
                    detail="Approval has already been processed. Refresh to see current status."
                )
            return update_result

        await run_in_transaction(_apply_approval)

        # A weight change is the one approval that also finishes the bill: the
        # stock weights now match the bill, so finalization cannot fail on the
        # weight gate any more. A finalize refusal never undoes the approval.
        weight_change_result = None
        if approval["type"] == _WEIGHT_CHANGE_APPROVAL_TYPE:
            weight_change_result = await _finalize_weight_change_bill(
                str((approval.get("data") or {}).get("invoice_id") or ""),
                await _invoice_firm(approval),
                current_user,
            )

        # AUDIT LOG
        await create_audit_log(
            action="approve_entry",
            resource_type="approval",
            resource_id=approval_id,
            user=current_user,
            details={
                "type": approval["type"],
                "submitted_by": approval.get("submitted_by"),
                "status": "approved",
                "self_approval": approval.get("submitted_by") == current_user.get("username"),
            }
        )

        try:
            from app.utils.notify import notify_username
            _t = {
                "settlement": "settlement",
                "supplier_return": "supplier return",
                "ie1_huid_sale": "restricted HUID sale",
                "stock_weight_change": "weight change",
            }.get(approval.get("type"), "jewellery entry")
            await notify_username(
                approval.get("submitted_by"),
                title="Approval approved",
                body=f"Your {_t} was approved.",
                url="/notifications", ntype="approval", tag="approval",
            )
        except Exception as e:
            logging.warning(f"approve notify failed: {e}")

        if weight_change_result is not None:
            response = {
                "message": "Weight change approved",
                **weight_change_result,
            }
            if weight_change_result.get("finalized"):
                response["message"] = (
                    f"Weight change approved and bill {weight_change_result.get('invoice_number') or ''} finalized"
                ).strip()
                try:
                    from app.utils.notify import notify_username
                    await notify_username(
                        approval.get("submitted_by"),
                        title="Bill finalized",
                        body=(
                            f"Weight change approved. Bill {weight_change_result.get('invoice_number') or ''} "
                            "was finalized."
                        ),
                        url="/invoices", ntype="approval", tag="weight-change",
                    )
                except Exception as notify_error:
                    logging.warning(f"weight change finalize notify failed: {notify_error}")
            return response
        return {"message": "Entry approved and processed"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error approving entry {approval_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to approve entry. Please try again.")

@router.post("/approvals/bulk-approve")
async def bulk_approve_entries(
    request: Request,
    approval_ids: List[str],
    current_user: dict = Depends(require_approvals_access)
):
    """
    Bulk approve multiple pending entries (Admin only)

    SECURITY FIX: Each approval is validated individually including self-approval check.
    Uses atomic updates to prevent TOCTOU race conditions.

    Returns summary of successful and failed approvals
    """
    if not approval_ids or len(approval_ids) == 0:
        raise HTTPException(status_code=400, detail="No approval IDs provided")

    if len(approval_ids) > 100:
        raise HTTPException(status_code=400, detail="Cannot bulk approve more than 100 entries at once")

    results = {
        "successful": [],
        "failed": [],
        "total": len(approval_ids)
    }

    # Track self-approval attempts for security monitoring
    self_approval_attempts = []

    is_admin = current_user.get("role") == UserRole.ADMIN.value

    for approval_id in approval_ids:
        try:
            # SECURITY: Get approval first to validate before atomic update
            approval = await database.db.pending_approvals.find_one({"id": approval_id})
            if approval:
                # Admin in the IE1 owner-wide view may clear an NJ row; the
                # list shows it there, so rejecting the write with 404 would
                # leave the entry stuck. Staff remain firm-locked.
                require_document_firm(
                    approval, request, allow_cross_firm=is_admin
                )
            if not approval:
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Approval not found"
                })
                continue

            # SECURITY FIX: Four-eyes principle - prevent self-approval in bulk
            # (owner exempt, like the single approve path).
            if approval.get("submitted_by") == current_user.get("username") and not _may_self_approve(current_user):
                self_approval_attempts.append(approval_id)
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Cannot approve your own request"
                })
                continue

            if approval["type"] == "ie1_huid_sale":
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Restricted HUID sales must be reviewed one at a time by an admin",
                })
                continue

            if approval["type"] == _WEIGHT_CHANGE_APPROVAL_TYPE:
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Weight changes finalize a bill and must be reviewed one at a time by an admin",
                })
                continue

            # Transactional per-item approval (review #3): insert + status
            # flip commit together or not at all, same as approve_entry.
            async def _apply_bulk_one(session):
                if approval["type"] == "jewellery_entry":
                    await _insert_jewellery_entry_from_approval(approval, session)
                elif approval["type"] == "settlement":
                    await _insert_settlement_from_approval(approval, approval_id, session)
                elif approval["type"] == "supplier_return":
                    await _materialize_supplier_return_approval(approval, session)
                else:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unknown approval type: {approval['type']}"
                    )

                update_result = await database.db.pending_approvals.find_one_and_update(
                    {
                        "id": approval_id,
                        "status": "pending"
                    },
                    {
                        "$set": {
                            "status": "approved",
                            "reviewed_by": current_user["username"],
                            "reviewed_at": get_ist_now_isoformat()
                        }
                    },
                    session=session,
                    return_document=True
                )
                if not update_result:
                    raise HTTPException(
                        status_code=409,
                        detail="Approval has already been processed"
                    )
                return update_result

            try:
                await run_in_transaction(_apply_bulk_one)
            except HTTPException as http_exc:
                results["failed"].append({
                    "id": approval_id,
                    "reason": http_exc.detail,
                })
                continue
            except Exception as e:
                logging.error(f"Error bulk approving {approval_id}: {str(e)}")
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Processing error"
                })
                continue

            if approval["type"] == "jewellery_entry":
                results["successful"].append({
                    "id": approval_id,
                    "type": "jewellery_entry"
                })
            elif approval["type"] == "settlement":
                results["successful"].append({
                    "id": approval_id,
                    "type": "settlement"
                })
            elif approval["type"] == "supplier_return":
                results["successful"].append({
                    "id": approval_id,
                    "type": "supplier_return",
                })

        except Exception as e:
            logging.error(f"Error bulk approving {approval_id}: {str(e)}")
            results["failed"].append({
                "id": approval_id,
                "reason": "Processing error"
            })

    # Invalidate general ledger cache once at the end
    await invalidate_cache("ledger:*")

    # AUDIT LOG - include self-approval attempts for security monitoring
    await create_audit_log(
        action="bulk_approve_entries",
        resource_type="approval",
        user=current_user,
        details={
            "total_requested": len(approval_ids),
            "successful_count": len(results["successful"]),
            "failed_count": len(results["failed"]),
            "failed_ids": [f["id"] for f in results["failed"]],
            "self_approval_attempts": self_approval_attempts
        }
    )

    return {
        "message": f"Bulk approval completed: {len(results['successful'])} successful, {len(results['failed'])} failed",
        "successful_count": len(results["successful"]),
        "failed_count": len(results["failed"]),
        "total": results["total"],
        "details": results
    }

@router.post("/approvals/{approval_id}/edit-and-approve")
async def edit_and_approve_entry(
    request: Request,
    approval_id: str,
    updated_data: dict,
    current_user: dict = Depends(require_approvals_access)
):
    """
    Edit a pending entry and approve it in one step (Admin only)

    This allows admins to fix minor errors (like 10gm -> 10.1gm) without
    rejecting and making staff re-upload images.

    SECURITY FIX #64: Self-approval check added before atomic update
    """
    # SECURITY FIX #64: Check for self-approval BEFORE atomic update
    # Fetch the approval first to validate submitter
    original_approval = await database.db.pending_approvals.find_one({"id": approval_id})
    if not original_approval:
        raise HTTPException(status_code=404, detail="Approval not found")

    # Same owner-wide rule as approve/reject. This endpoint previously skipped
    # the firm check entirely, so it both blocked the legitimate IE1-admin case
    # and allowed any caller with approvals access to edit the other firm's row.
    require_document_firm(
        original_approval,
        request,
        allow_cross_firm=current_user.get("role") == UserRole.ADMIN.value,
    )

    # SECURITY FIX: Four-eyes principle - prevent self-approval (owner exempt)
    if original_approval.get("submitted_by") == current_user.get("username") and not _may_self_approve(current_user):
        raise HTTPException(
            status_code=403,
            detail="Cannot approve your own request. Another admin must approve this entry."
        )

    # Merge updated fields into existing data BEFORE any write. This is pure
    # computation; nothing is persisted until the transaction below commits.
    # (Review #3: previously the status flip happened first and manual
    # rollbacks tried to undo inserts; now the flip is the last write inside
    # a single transaction instead.)
    entry_data = original_approval["data"].copy()

    # Special handling for items array - preserve supplier_id and supplier_name
    if "items" in updated_data and "items" in entry_data:
        updated_items = updated_data["items"]
        original_items = entry_data["items"]

        # Merge each item individually to preserve supplier fields
        merged_items = []
        NUMERIC_FIELDS = ['purity', 'gross_weight', 'net_weight', 'wastage_percent',
                          'ghat_weight', 'fine_payable', 'extra_charges']

        for i, updated_item in enumerate(updated_items):
            if i < len(original_items):
                # Start with original item (has supplier_id, supplier_name, images)
                merged_item = original_items[i].copy()
                # Update only the edited fields
                merged_item.update(updated_item)

                # Type coercion: Ensure numeric fields are floats, not strings
                for field in NUMERIC_FIELDS:
                    if field in merged_item and merged_item[field] is not None:
                        try:
                            merged_item[field] = float(merged_item[field]) if merged_item[field] != '' else 0.0
                        except (ValueError, TypeError):
                            logging.warning(f"Invalid value for {field}: {merged_item[field]}, defaulting to 0.0")
                            merged_item[field] = 0.0

                # Validate required fields are present
                if not merged_item.get('supplier_id') or not merged_item.get('supplier_name'):
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid entry data: supplier_id and supplier_name are required"
                    )

                merged_items.append(merged_item)
            else:
                # New item (shouldn't happen in edit flow, but handle it)
                merged_items.append(updated_item)

        # Replace items with merged version
        entry_data["items"] = merged_items

        # Remove items from updated_data to prevent double update below
        updated_data_copy = updated_data.copy()
        del updated_data_copy["items"]
        entry_data.update(updated_data_copy)
    else:
        # No items to merge, just update normally
        entry_data.update(updated_data)

    # Preserve critical fields - use .get() to handle missing fields safely
    # Keep original ID if it exists
    if "id" in original_approval["data"]:
        entry_data["id"] = original_approval["data"]["id"]

    # Set created_by from submitted_by (approval metadata), not from data
    entry_data["created_by"] = original_approval["submitted_by"]
    entry_data["created_by_name"] = original_approval.get("submitted_by_name")

    # Keep original timestamp if it exists, otherwise create new one
    if "created_at" in original_approval["data"]:
        entry_data["created_at"] = original_approval["data"]["created_at"]
    else:
        entry_data["created_at"] = original_approval["submitted_at"]

    # Add edit tracking
    entry_data["edited_by"] = current_user["username"]
    entry_data["edited_at"] = get_ist_now_isoformat()
    entry_data["was_edited_before_approval"] = True
    entry_data["status"] = "approved"

    if original_approval["type"] == "settlement":
        # Validate settlement shape before any write (raises 400 on bad data)
        from app.models.approval import SettlementData
        try:
            SettlementData(
                supplier_id=entry_data.get("supplier_id", ""),
                supplier_name=entry_data.get("supplier_name", ""),
                settlement_type=entry_data.get("settlement_type", ""),
                amount=float(entry_data.get("amount", 0)),
                settlement_date=entry_data.get("settlement_date", ""),
                notes=entry_data.get("notes"),
                rate_per_gram=float(entry_data.get("rate_per_gram")) if entry_data.get("rate_per_gram") else None,
                cash_paid=float(entry_data.get("cash_paid")) if entry_data.get("cash_paid") else None,
                voucher_image=entry_data.get("voucher_image")
            )
        except Exception as validation_error:
            logging.error(f"Settlement validation failed: {validation_error}")
            raise HTTPException(
                status_code=400,
                detail=f"Invalid settlement data: {str(validation_error)}"
            )

    # The admin's edit payload can carry firm_id=None (or no firm at all). A
    # materialised row belongs to the firm the request was submitted in, never
    # to a blind None overwrite that hides it from both firm ledgers.
    if entry_data.get("firm_id") not in _APPROVAL_FIRMS:
        entry_data["firm_id"] = _approval_firm(original_approval)

    # Transactional edit-and-approve (review #3): insert + status flip +
    # edited-data persist commit together or not at all.
    async def _apply_edit_approval(session):
        if original_approval["type"] == "jewellery_entry":
            from app.models.jewellery import JewelleryEntry
            entry_obj = JewelleryEntry(**entry_data)
            normalized_data = entry_obj.model_dump()
            logging.info(f"Inserting jewellery entry from approval {approval_id} (edit-and-approve)")
            await database.db.jewellery_entries.insert_one(normalized_data, session=session)

            supplier_ids = set(item["supplier_id"] for item in normalized_data["items"])
            for supplier_id in supplier_ids:
                await invalidate_cache(f"ledger:supplier:{supplier_id}")
            await invalidate_cache("ledger:*")

        elif original_approval["type"] == "settlement":
            await database.db.settlements.insert_one(entry_data.copy(), session=session)
            await invalidate_cache(f"ledger:supplier:{entry_data['supplier_id']}")
            await invalidate_cache("ledger:*")

        elif original_approval["type"] == "supplier_return":
            edited_approval = {**original_approval, "data": entry_data}
            await _materialize_supplier_return_approval(edited_approval, session)

        # Atomic status flip with pending check; losing a race aborts the
        # whole transaction (insert included).
        approval = await database.db.pending_approvals.find_one_and_update(
            {
                "id": approval_id,
                "status": "pending"  # Only update if still pending
            },
            {
                "$set": {
                    "status": "approved",
                    "reviewed_by": current_user["username"],
                    "reviewed_at": get_ist_now_isoformat()
                }
            },
            session=session,
            return_document=True
        )

        if not approval:
            # Already approved or rejected by another admin, or deleted
            existing = await database.db.pending_approvals.find_one({"id": approval_id}, session=session)
            if not existing:
                raise HTTPException(status_code=404, detail="Approval not found")
            raise HTTPException(
                status_code=409,
                detail="Approval has already been processed. Refresh to see current status."
            )

        # Save the edited data in the same transaction
        await database.db.pending_approvals.update_one(
            {"id": approval_id},
            {
                "$set": {
                    "data": entry_data,  # Save edited data
                    "was_edited": True
                }
            },
            session=session,
        )
        return approval

    await run_in_transaction(_apply_edit_approval)

    # AUDIT LOG
    await create_audit_log(
        action="edit_and_approve_entry",
        resource_type="approval",
        resource_id=approval_id,
        user=current_user,
        details={
            "type": approval["type"],
            "submitted_by": approval.get("submitted_by"),
            "edited_fields": list(updated_data.keys()),
            "status": "approved"
        }
    )

    return {
        "message": "Entry edited and approved successfully",
        "edited_fields": list(updated_data.keys())
    }

@router.post("/approvals/{approval_id}/reject")
async def reject_entry(
    approval_id: str,
    rejection_data: dict,
    current_user: dict = Depends(require_approvals_access),
    _: None = Depends(_approval_guard)
):
    """
    Reject a pending entry (Admin only)

    IMPORTANT: This will delete all associated images (vouchers, jewellery photos)
    from R2 storage to prevent orphaned files.
    """
    # Fetch first so we can preserve the submitted data for cleanup and audit.
    # Rejection cancels a request; it does not authorize a financial mutation.
    # Therefore the submitter may reject their own pending request, while the
    # separate four-eyes rule remains enforced by the approve endpoint.
    approval = await database.db.pending_approvals.find_one({"id": approval_id})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval not found")

    # CRITICAL FIX #25: Check if approval is still pending before rejecting
    # Use atomic update with status check to prevent invalid state transitions
    update_result = await database.db.pending_approvals.find_one_and_update(
        {
            "id": approval_id,
            "status": "pending"  # Only reject if still pending
        },
        {
            "$set": {
                "status": "rejected",
                "reviewed_by": current_user["username"],
                "reviewed_at": get_ist_now_isoformat(),
                "rejection_reason": rejection_data.get("reason", "No reason provided")
            }
        },
        return_document=True
    )

    if not update_result:
        # Already approved or rejected
        raise HTTPException(
            status_code=409,
            detail="Approval has already been processed. Refresh to see current status."
        )

    # 🗑️ CLEANUP: Delete all images associated with rejected approval
    # This prevents orphaned images in R2 storage
    cleanup_result = cleanup_rejected_approval_images(update_result)

    logging.info(
        f"Rejected approval {approval_id} by {current_user['username']}. "
        f"Deleted {cleanup_result['deleted']} images, failed {cleanup_result['failed']}"
    )

    # AUDIT LOG
    await create_audit_log(
        action="reject_entry",
        resource_type="approval",
        resource_id=approval_id,
        user=current_user,
        details={
            "type": update_result.get("type", "unknown"),
            "reason": rejection_data.get("reason"),
            "images_deleted": cleanup_result["deleted"]
        }
    )

    try:
        from app.utils.notify import notify_username
        _approval_type = (update_result or {}).get("type")
        _t = {
            "settlement": "settlement",
            "stock_weight_change": "weight change",
        }.get(_approval_type, "jewellery entry")
        _reject_reason = str(rejection_data.get("reason") or "").strip()
        _reason_line = f": {_reject_reason}" if (_approval_type == "stock_weight_change" and _reject_reason) else ""
        await notify_username(
            (update_result or {}).get("submitted_by"),
            title="Approval rejected",
            body=f"Your {_t} was rejected{_reason_line}.",
            url="/notifications", ntype="approval", tag="approval",
        )
    except Exception as e:
        logging.warning(f"reject notify failed: {e}")

    return {
        "message": "Entry rejected",
        "images_deleted": cleanup_result["deleted"],
        "images_failed": cleanup_result["failed"]
    }

@router.get("/approvals/count")
async def get_approval_count(
    current_user: dict = Depends(require_admin_or_staff),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get count of pending approvals for notifications (Admin or Staff)"""
    verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
    count = await database.db.pending_approvals.count_documents({"$and": [firm_scope_filter(verified_firm_id), {"status": "pending"}]})
    return {"count": count}
