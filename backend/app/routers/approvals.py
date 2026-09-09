"""
Approval System API Routes
Entry approval workflow for staff submissions
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from app.utils.datetime_utils import get_ist_now_isoformat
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
from app.dependencies import require_role, require_admin_or_staff, require_approvals_access, verify_firm_access, firm_scope_filter
from app.services.cache_service import invalidate_cache
from app.services.r2_service import get_r2_client

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')

# Import rate limiter from main server
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)

router = APIRouter()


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


async def _materialize_supplier_return_approval(approval: dict) -> tuple[dict, bool]:
    """Create an approved supplier return once; return (document, replayed)."""
    from app.models.supplier_return import SupplierReturn

    return_obj = SupplierReturn(**approval["data"])
    supplier = await database.db.suppliers.find_one({
        "id": return_obj.supplier_id,
        "deleted_at": None,
    })
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier no longer exists")
    if supplier.get("name") != return_obj.supplier_name:
        raise HTTPException(status_code=400, detail="Supplier name no longer matches")

    entry = await database.db.jewellery_entries.find_one({"id": return_obj.entry_id})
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
    existing = await database.db.supplier_returns.find_one(identity)
    if existing:
        await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
        await invalidate_cache("ledger:*")
        return existing, True

    return_data = return_obj.dict()
    return_data["created_by"] = approval.get("submitted_by")
    return_data["created_by_name"] = approval.get("submitted_by_name")
    try:
        await database.db.supplier_returns.insert_one(return_data)
    except DuplicateKeyError:
        existing = await database.db.supplier_returns.find_one(identity)
        if not existing:
            raise
        await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
        await invalidate_cache("ledger:*")
        return existing, True

    await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
    await invalidate_cache("ledger:*")
    return return_data, False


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

    await database.db.pending_approvals.insert_one(approval.dict())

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
            {"role": "admin", "is_active": True, "deleted_at": None}, {"id": 1}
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
    current_user: dict = Depends(require_approvals_access),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get pending approvals with pagination (Admin or users with approvals_manage module)"""
    verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
    query = {"$and": [firm_scope_filter(verified_firm_id), {"status": status}]} if status else firm_scope_filter(verified_firm_id)
    result = await paginate_results(
        collection=database.db.pending_approvals,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="submitted_at",
        sort_order=-1
    )

    # Transform to PendingApproval models
    result["items"] = [PendingApproval(**approval).dict() for approval in result["items"]]
    return result

@router.post("/approvals/{approval_id}/approve")
@limiter.limit("60/minute")  # Rate limit approvals to prevent abuse
async def approve_entry(
    request: Request,
    approval_id: str,
    current_user: dict = Depends(require_approvals_access)
):
    """Approve a pending entry (Admin or users with approvals_manage module)"""
    try:
        approval = await database.db.pending_approvals.find_one({"id": approval_id})
        if not approval:
            raise HTTPException(status_code=404, detail="Approval not found")

        # SECURITY FIX: Four-eyes principle - prevent self-approval
        if approval.get("submitted_by") == current_user.get("username"):
            raise HTTPException(
                status_code=403,
                detail="Cannot approve your own request. Another admin must approve this entry."
            )

        if approval["type"] == "ie1_huid_sale":
            if current_user.get("role") != UserRole.ADMIN.value:
                raise HTTPException(status_code=403, detail="Only an admin can approve a restricted HUID sale")
            await _validate_ie1_huid_sale_approval(approval)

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

        # Now that data is valid, mark as approved atomically
        # CRITICAL FIX #21: Use atomic update with status check to ensure only one approval succeeds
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
            return_document=True
        )

        if not update_result:
            # Already approved or rejected by another admin
            raise HTTPException(
                status_code=409,
                detail="Approval has already been processed. Refresh to see current status."
            )

        # Now insert the entry (approval is already marked, data is validated)
        if approval["type"] == "jewellery_entry":
            # CRITICAL FIX: Run data through JewelleryEntry model to ensure normalization
            # This ensures normalize_voucher_images validator runs (converts voucher_image -> voucher_images)
            from app.models.jewellery import JewelleryEntry

            entry_data = approval["data"].copy()
            entry_data["status"] = "approved"  # CRITICAL: Set status to approved when admin approves

            # CRITICAL: Preserve who submitted this entry for audit trail
            entry_data["created_by"] = approval.get("submitted_by")
            entry_data["created_by_name"] = approval.get("submitted_by_name")

            # Process through Pydantic model to run validators and normalization
            entry_obj = JewelleryEntry(**entry_data)
            normalized_data = entry_obj.dict()

            await database.db.jewellery_entries.insert_one(normalized_data)

            # Invalidate ledger cache for affected suppliers
            supplier_ids = set(item["supplier_id"] for item in approval["data"]["items"])
            for supplier_id in supplier_ids:
                await invalidate_cache(f"ledger:supplier:{supplier_id}")
            await invalidate_cache("ledger:*")

        elif approval["type"] == "settlement":
            settlement_id = approval["data"].get("id", "NO_ID")
            logging.info(f"🔄 Regular approve: Inserting settlement from approval {approval_id}, settlement_id={settlement_id}")
            logging.info(f"Settlement data fields: {list(approval['data'].keys())}")
            logging.info(f"Settlement supplier_id={approval['data'].get('supplier_id')}, supplier_name={approval['data'].get('supplier_name')}")

            # Validate settlement has supplier fields
            if not approval["data"].get("supplier_id") or not approval["data"].get("supplier_name"):
                logging.error(f"❌ Settlement {settlement_id} missing supplier_id or supplier_name!")
                # Rollback: Mark as pending again
                await database.db.pending_approvals.update_one(
                    {"id": approval_id},
                    {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                )
                raise HTTPException(
                    status_code=400,
                    detail="Invalid approval data: missing supplier_id or supplier_name in settlement"
                )

            # Add to settlements collection (settlements don't have status field, so no need to update)
            settlement_data = approval["data"].copy()
            # CRITICAL: Preserve who submitted this settlement for audit trail
            settlement_data["created_by"] = approval.get("submitted_by")
            settlement_data["created_by_name"] = approval.get("submitted_by_name")

            try:
                await database.db.settlements.insert_one(settlement_data)
                logging.info(f"✅ Successfully inserted settlement {settlement_id} into settlements collection")

                # Verify it was inserted
                verify = await database.db.settlements.find_one({"id": settlement_id})
                if verify:
                    logging.info(f"✅ Verified: Settlement {settlement_id} exists in database")
                else:
                    logging.error(f"❌ CRITICAL: Settlement {settlement_id} NOT found after insert!")
            except Exception as insert_error:
                logging.error(f"❌ CRITICAL: Failed to insert settlement {settlement_id}: {str(insert_error)}")
                logging.error(f"Settlement data: {settlement_data}")
                # Rollback: Mark as pending again
                await database.db.pending_approvals.update_one(
                    {"id": approval_id},
                    {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                )
                raise HTTPException(
                    status_code=500,
                    detail=f"Failed to insert settlement: {str(insert_error)}"
                )

            # Invalidate ledger cache
            await invalidate_cache(f"ledger:supplier:{approval['data']['supplier_id']}")
            await invalidate_cache("ledger:*")

        elif approval["type"] == "supplier_return":
            try:
                await _materialize_supplier_return_approval(approval)
            except Exception:
                await database.db.pending_approvals.update_one(
                    {"id": approval_id, "status": "approved"},
                    {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}},
                )
                raise

        elif approval["type"] == "ie1_huid_sale":
            pass

        # AUDIT LOG
        await create_audit_log(
            action="approve_entry",
            resource_type="approval",
            resource_id=approval_id,
            user=current_user,
            details={
                "type": approval["type"],
                "submitted_by": approval.get("submitted_by"),
                "status": "approved"
            }
        )

        try:
            from app.utils.notify import notify_username
            _t = {
                "settlement": "settlement",
                "supplier_return": "supplier return",
                "ie1_huid_sale": "restricted HUID sale",
            }.get(approval.get("type"), "jewellery entry")
            await notify_username(
                approval.get("submitted_by"),
                title="Approval approved",
                body=f"Your {_t} was approved.",
                url="/notifications", ntype="approval", tag="approval",
            )
        except Exception as e:
            logging.warning(f"approve notify failed: {e}")

        return {"message": "Entry approved and processed"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error approving entry {approval_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to approve entry. Please try again.")

@router.post("/approvals/bulk-approve")
@limiter.limit("30/minute")  # Rate limit bulk approvals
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

    for approval_id in approval_ids:
        try:
            # SECURITY: Get approval first to validate before atomic update
            approval = await database.db.pending_approvals.find_one({"id": approval_id})
            if not approval:
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Approval not found"
                })
                continue

            # SECURITY FIX: Four-eyes principle - prevent self-approval in bulk
            if approval.get("submitted_by") == current_user.get("username"):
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

            # Atomically mark as approved with status check (TOCTOU fix)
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
                return_document=True
            )

            if not update_result:
                results["failed"].append({
                    "id": approval_id,
                    "reason": "Already processed"
                })
                continue

            # Process based on type
            if approval["type"] == "jewellery_entry":
                # Validate items
                if "items" in approval["data"]:
                    valid = True
                    for item in approval["data"]["items"]:
                        if not item.get("supplier_id") or not item.get("supplier_name"):
                            valid = False
                            break

                    if not valid:
                        # Rollback
                        await database.db.pending_approvals.update_one(
                            {"id": approval_id},
                            {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                        )
                        results["failed"].append({
                            "id": approval_id,
                            "reason": "Invalid data: missing supplier info"
                        })
                        continue

                # CRITICAL FIX: Run data through JewelleryEntry model to ensure normalization
                from app.models.jewellery import JewelleryEntry

                entry_data = approval["data"].copy()
                entry_data["status"] = "approved"

                # CRITICAL: Preserve who submitted this entry for audit trail
                entry_data["created_by"] = approval.get("submitted_by")
                entry_data["created_by_name"] = approval.get("submitted_by_name")

                # Process through Pydantic model to run validators and normalization
                entry_obj = JewelleryEntry(**entry_data)
                normalized_data = entry_obj.dict()

                await database.db.jewellery_entries.insert_one(normalized_data)

                # Invalidate cache
                supplier_ids = set(item["supplier_id"] for item in approval["data"]["items"])
                for supplier_id in supplier_ids:
                    await invalidate_cache(f"ledger:supplier:{supplier_id}")

                results["successful"].append({
                    "id": approval_id,
                    "type": "jewellery_entry"
                })

            elif approval["type"] == "settlement":
                # Validate settlement
                if not approval["data"].get("supplier_id") or not approval["data"].get("supplier_name"):
                    # Rollback
                    await database.db.pending_approvals.update_one(
                        {"id": approval_id},
                        {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
                    )
                    results["failed"].append({
                        "id": approval_id,
                        "reason": "Invalid data: missing supplier info"
                    })
                    continue

                # Insert settlement
                settlement_data = approval["data"].copy()
                # CRITICAL: Preserve who submitted this settlement for audit trail
                settlement_data["created_by"] = approval.get("submitted_by")
                settlement_data["created_by_name"] = approval.get("submitted_by_name")
                await database.db.settlements.insert_one(settlement_data)

                # Invalidate cache
                await invalidate_cache(f"ledger:supplier:{approval['data']['supplier_id']}")

                results["successful"].append({
                    "id": approval_id,
                    "type": "settlement"
                })

            elif approval["type"] == "supplier_return":
                try:
                    await _materialize_supplier_return_approval(approval)
                except Exception:
                    await database.db.pending_approvals.update_one(
                        {"id": approval_id, "status": "approved"},
                        {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}},
                    )
                    raise
                results["successful"].append({
                    "id": approval_id,
                    "type": "supplier_return",
                })

            else:
                results["failed"].append({
                    "id": approval_id,
                    "reason": f"Unknown type: {approval['type']}"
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
@limiter.limit("60/minute")  # Rate limit approvals to prevent abuse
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

    # SECURITY FIX: Four-eyes principle - prevent self-approval
    if original_approval.get("submitted_by") == current_user.get("username"):
        raise HTTPException(
            status_code=403,
            detail="Cannot approve your own request. Another admin must approve this entry."
        )

    # CRITICAL FIX #21: Use atomic find_one_and_update to prevent race conditions
    # Mark as approved FIRST atomically (same pattern as regular approve endpoint)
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
        return_document=True
    )

    if not approval:
        # Already approved or rejected by another admin, or doesn't exist
        existing = await database.db.pending_approvals.find_one({"id": approval_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Approval not found")
        else:
            raise HTTPException(
                status_code=409,
                detail="Approval has already been processed. Refresh to see current status."
            )

    # Merge updated fields into existing data
    # This allows partial updates (only send changed fields)
    entry_data = approval["data"].copy()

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
    if "id" in approval["data"]:
        entry_data["id"] = approval["data"]["id"]

    # Set created_by from submitted_by (approval metadata), not from data
    entry_data["created_by"] = approval["submitted_by"]
    entry_data["created_by_name"] = approval.get("submitted_by_name")

    # Keep original timestamp if it exists, otherwise create new one
    if "created_at" in approval["data"]:
        entry_data["created_at"] = approval["data"]["created_at"]
    else:
        entry_data["created_at"] = approval["submitted_at"]

    # Add edit tracking
    entry_data["edited_by"] = current_user["username"]
    entry_data["edited_at"] = get_ist_now_isoformat()
    entry_data["was_edited_before_approval"] = True
    entry_data["status"] = "approved"  # CRITICAL: Set status to approved when admin approves

    # Process the approved entry with updated data
    if approval["type"] == "jewellery_entry":
        # CRITICAL FIX: Run data through JewelleryEntry model to ensure normalization
        from app.models.jewellery import JewelleryEntry

        try:
            # Process through Pydantic model to run validators and normalization
            entry_obj = JewelleryEntry(**entry_data)
            normalized_data = entry_obj.dict()

            # CRITICAL: Log entry data before insert to debug disappearing entries
            logging.info(f"Inserting jewellery entry from approval {approval_id}")
            logging.info(f"Entry has {len(normalized_data.get('items', []))} items")

            insert_result = await database.db.jewellery_entries.insert_one(normalized_data)
            logging.info(f"Successfully inserted entry with ID: {normalized_data.get('id', 'NO_ID')}")
        except Exception as insert_error:
            logging.error(f"CRITICAL: Failed to insert jewellery entry: {str(insert_error)}")
            logging.error(f"Entry data keys: {list(entry_data.keys())}")
            # Rollback approval status
            await database.db.pending_approvals.update_one(
                {"id": approval_id},
                {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
            )
            raise HTTPException(
                status_code=500,
                detail=f"Failed to save entry to database: {str(insert_error)}"
            )

        # CRITICAL FIX #24: Invalidate ledger cache for affected suppliers
        supplier_ids = set(item["supplier_id"] for item in normalized_data["items"])
        for supplier_id in supplier_ids:
            await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

    elif approval["type"] == "settlement":
        from app.models.approval import SettlementData
        settlement_id = entry_data.get("id", "NO_ID")
        logging.info(f"Inserting settlement from approval {approval_id}, settlement_id={settlement_id}")
        logging.info(f"Settlement data fields: {list(entry_data.keys())}")
        logging.info(f"Settlement supplier_id={entry_data.get('supplier_id')}, supplier_name={entry_data.get('supplier_name')}")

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
            await database.db.pending_approvals.update_one(
                {"id": approval_id},
                {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
            )
            raise HTTPException(
                status_code=400,
                detail=f"Invalid settlement data: {str(validation_error)}"
            )

        entry_data["created_by"] = approval["submitted_by"]
        entry_data["created_by_name"] = approval.get("submitted_by_name")

        try:
            await database.db.settlements.insert_one(entry_data)
            logging.info(f"✅ Successfully inserted settlement {settlement_id} into settlements collection")

            # Verify it was inserted
            verify = await database.db.settlements.find_one({"id": settlement_id})
            if verify:
                logging.info(f"✅ Verified: Settlement {settlement_id} exists in database")
            else:
                logging.error(f"❌ CRITICAL: Settlement {settlement_id} NOT found after insert!")
        except Exception as insert_error:
            logging.error(f"CRITICAL: Failed to insert settlement {settlement_id}: {str(insert_error)}")
            # Rollback approval status
            await database.db.pending_approvals.update_one(
                {"id": approval_id},
                {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}}
            )
            raise HTTPException(
                status_code=500,
                detail=f"Failed to save settlement to database: {str(insert_error)}"
            )

        # CRITICAL FIX #24: Invalidate ledger cache for settlement supplier
        await invalidate_cache(f"ledger:supplier:{entry_data['supplier_id']}")
        await invalidate_cache("ledger:*")

    elif approval["type"] == "supplier_return":
        entry_data["status"] = approval["data"].get("status", "pending")
        edited_approval = {**approval, "data": entry_data}
        try:
            await _materialize_supplier_return_approval(edited_approval)
        except Exception:
            await database.db.pending_approvals.update_one(
                {"id": approval_id, "status": "approved"},
                {"$set": {"status": "pending", "reviewed_by": None, "reviewed_at": None}},
            )
            raise

    # Save the updated data (status/reviewed_by/reviewed_at already set atomically above)
    await database.db.pending_approvals.update_one(
        {"id": approval_id},
        {
            "$set": {
                "data": entry_data,  # Save edited data
                "was_edited": True
            }
        }
    )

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
    current_user: dict = Depends(require_approvals_access)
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
        _t = "settlement" if (update_result or {}).get("type") == "settlement" else "jewellery entry"
        await notify_username(
            (update_result or {}).get("submitted_by"),
            title="Approval rejected",
            body=f"Your {_t} was rejected.",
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
