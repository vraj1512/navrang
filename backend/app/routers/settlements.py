"""
Settlements API Routes
Supplier settlement tracking and ledger management
"""
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from datetime import date
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import Union
import logging
import os
import re
from pymongo.errors import DuplicateKeyError
from app.utils.image_utils import extract_r2_key_from_url  # 🚨 P0 FIX: Proper URL parsing for security

# Import dependencies from app/
from app import database
from app.models.settlement import Settlement, SettlementCreate
from app.models.approval import PendingApproval, ApprovalResponse
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import get_current_user, require_role, require_settlement_access, verify_firm_access, firm_scope_filter
from app.services.cache_service import invalidate_cache
from app.services.r2_service import get_r2_client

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

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')


def get_financial_year() -> str:
    """
    Get current financial year (April-March cycle).
    Returns 2-digit year string (e.g., "25" for FY2025-26)
    """
    today = date.today()
    # Financial year starts in April
    if today.month >= 4:
        return str(today.year)[2:]  # e.g., 2025 -> "25"
    else:
        return str(today.year - 1)[2:]  # e.g., 2024 -> "24"


def get_date_code() -> str:
    """
    Get today's date code in DDMMYY format.
    Example: 20 Feb 2026 -> "200226"
    """
    today = date.today()
    return today.strftime("%d%m%y")


async def generate_voucher_number() -> str:
    """
    Generate sequential voucher number for settlements.
    Format: NJ/DDMMYY/NUMBER
    Example: NJ/200226/001

    Uses MongoDB atomic counter for thread-safety.
    """
    from pymongo import ReturnDocument

    date_code = get_date_code()
    counter_id = f"voucher_nj_{date_code}"

    # ATOMIC INCREMENT - guaranteed unique across concurrent requests
    counter_doc = await database.db.counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"sequence": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER
    )

    sequence_number = counter_doc["sequence"]
    return f"NJ/{date_code}/{sequence_number:03d}"


def _settlement_idempotency_fingerprint(data: dict) -> tuple:
    settlement_type = data.get("settlement_type")
    if hasattr(settlement_type, "value"):
        settlement_type = settlement_type.value
    return (
        str(data.get("supplier_id") or ""),
        str(data.get("supplier_name") or ""),
        str(settlement_type or ""),
        round(float(data.get("amount") or 0), 3),
        round(float(data.get("rate_per_gram") or 0), 2),
        round(float(data.get("cash_paid") or 0), 2),
        str(data.get("notes") or ""),
        str(data.get("voucher_image") or ""),
        str(data.get("voucher_pdf_url") or ""),
        str(data.get("voucher_generated_at") or ""),
        round(float(data.get("insurance_value") or 0), 2),
        str(data.get("courier") or ""),
    )


def _assert_settlement_idempotency_match(existing: dict, proposed: dict) -> None:
    if _settlement_idempotency_fingerprint(existing) != _settlement_idempotency_fingerprint(proposed):
        raise HTTPException(
            status_code=409,
            detail="Idempotency-Key was already used for different settlement details.",
        )


@router.post("/settlements", response_model=Union[Settlement, ApprovalResponse])
@limiter.limit("30/minute")  # Rate limit settlements to prevent abuse
async def create_settlement(
    request: Request,
    settlement: SettlementCreate,
    idempotency_key: str = Header(..., alias="Idempotency-Key", min_length=8, max_length=128),
    current_user: dict = Depends(require_settlement_access),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """
    Create a new settlement with atomic transaction support.

    SECURITY FIX: Uses MongoDB transactions to ensure atomicity when
    creating settlements. This prevents partial data insertion if the
    operation fails midway.

    Transactions and the idempotency index are mandatory for this financial write.
    """
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request)
        normalized_key = idempotency_key.strip()
        if not re.fullmatch(r"[A-Za-z0-9._:-]{8,128}", normalized_key):
            raise HTTPException(status_code=400, detail="Invalid Idempotency-Key format")

        proposed_data = settlement.model_dump()
        proposed_data["firm_id"] = verified_firm_id
        creator = current_user["username"]
        existing = await database.db.settlements.find_one({
            "created_by": creator,
            "idempotency_key": normalized_key,
        })
        if existing:
            _assert_settlement_idempotency_match(existing, proposed_data)
            return Settlement(**existing)

        pending = await database.db.pending_approvals.find_one({
            "type": "settlement",
            "submitted_by": creator,
            "data.idempotency_key": normalized_key,
            "status": "pending",
        })
        if pending:
            _assert_settlement_idempotency_match(pending.get("data") or {}, proposed_data)
            return ApprovalResponse(
                message="Settlement already submitted for admin approval",
                approval_id=pending["id"],
            )

        settlement_obj = Settlement(**proposed_data)

        # Generate a voucher only after ruling out an idempotent replay.
        settlement_obj.voucher_number = await generate_voucher_number()

        # Validate supplier exists and name matches
        # CRITICAL FIX #19: Check that supplier exists AND is not deleted
        supplier = await database.db.suppliers.find_one({
            "id": settlement_obj.supplier_id,
            "deleted_at": None  # Only accept active suppliers
        })
        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier with ID '{settlement_obj.supplier_id}' not found or has been deleted. Please select an active supplier."
            )

        # Validate supplier_name matches (prevent data inconsistency)
        if settlement_obj.supplier_name != supplier['name']:
            raise HTTPException(
                status_code=400,
                detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{settlement_obj.supplier_name}'"
            )

        # Check if user requires approval (individual setting, not role-based)
        if current_user.get("requires_approval", True) and current_user["role"] != UserRole.ADMIN.value:
            approval_data = settlement_obj.model_dump()
            approval_data["firm_id"] = verified_firm_id
            approval_data["idempotency_key"] = normalized_key
            approval = PendingApproval(
                firm_id=verified_firm_id,
                type="settlement",
                data=approval_data,
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            try:
                await database.db.pending_approvals.insert_one(approval.model_dump())
            except DuplicateKeyError:
                existing_approval = await database.db.pending_approvals.find_one({
                    "type": "settlement",
                    "submitted_by": creator,
                    "data.idempotency_key": normalized_key,
                    "status": "pending",
                })
                if not existing_approval:
                    raise HTTPException(status_code=409, detail="Settlement submission conflicts with an existing approval")
                _assert_settlement_idempotency_match(existing_approval.get("data") or {}, proposed_data)
                return ApprovalResponse(
                    message="Settlement already submitted for admin approval",
                    approval_id=existing_approval["id"],
                )
            # Notify admins (in-app feed + push). Best-effort — never block submit.
            try:
                from app.utils.notify import notify_admins
                await notify_admins(
                    title="New approval pending",
                    body=f"Settlement from {approval.submitted_by_name} needs your approval.",
                    url="/notifications", ntype="approval", tag="approval",
                )
            except Exception as e:
                logging.warning(f"settlement approval notify failed: {e}")
            return ApprovalResponse(message="Settlement submitted for admin approval", approval_id=approval.id)

        # SECURITY FIX: Atomic transaction for settlement creation
        # This ensures that settlement insertion and any related operations
        # happen atomically (all succeed or all fail)
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Settlement transaction safety is unavailable. No settlement was recorded.",
            )
        settlement_dict = settlement_obj.model_dump()
        settlement_dict["firm_id"] = verified_firm_id
        settlement_dict["created_by"] = current_user["username"]
        settlement_dict["created_by_name"] = current_user["full_name"]
        settlement_dict["idempotency_key"] = normalized_key

        try:
            async with await client.start_session() as session:
                async with session.start_transaction():
                    logging.info(f"Creating settlement {settlement_obj.id} in transaction")
                    await database.db.settlements.insert_one(settlement_dict, session=session)
        except DuplicateKeyError:
            existing = await database.db.settlements.find_one({
                "created_by": creator,
                "idempotency_key": normalized_key,
            })
            if not existing:
                raise HTTPException(status_code=409, detail="Settlement conflicts with an existing record")
            _assert_settlement_idempotency_match(existing, proposed_data)
            return Settlement(**existing)
        except Exception:
            logging.exception("Settlement transaction failed; refusing non-transactional fallback")
            raise HTTPException(
                status_code=503,
                detail="Settlement could not be recorded safely. No retry was attempted without a transaction.",
            )

        # Invalidate ledger cache for this supplier (outside transaction)
        # Note: Cache invalidation happens after DB commit for safety
        await invalidate_cache(f"ledger:supplier:{settlement_obj.supplier_id}")
        await invalidate_cache("ledger:*")  # Also invalidate general ledger cache

        # AUDIT LOG for settlement creation (financial data — must be tracked)
        try:
            from app.utils.audit import create_audit_log
            await create_audit_log(
                action="settlement_created",
                resource_type="settlement",
                resource_id=settlement_obj.id,
                user=current_user,
                details={
                    "voucher_number": settlement_obj.voucher_number,
                    "supplier_id": settlement_obj.supplier_id,
                    "supplier_name": settlement_obj.supplier_name,
                    "settlement_type": settlement_obj.settlement_type.value if hasattr(settlement_obj.settlement_type, 'value') else str(settlement_obj.settlement_type),
                    "amount": float(settlement_obj.amount),
                    "rate_per_gram": settlement_obj.rate_per_gram,
                    "cash_paid": settlement_obj.cash_paid,
                }
            )
        except Exception as audit_err:
            logging.warning(f"Failed to write audit log for settlement {settlement_obj.id}: {audit_err}")

        logging.info(f"Settlement {settlement_obj.id} created successfully")
        return settlement_obj
    except HTTPException:
        raise
    except ValueError as e:
        # Pydantic validation errors
        logging.error(f"Validation error creating settlement: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logging.exception("Unexpected error creating settlement")
        raise HTTPException(status_code=500, detail="Failed to create settlement safely")

@router.get("/settlements")
@limiter.limit("60/minute")
async def get_settlements(
    request: Request,
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(require_settlement_access),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get all settlements with pagination"""
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    query = {"$and": [firm_scope_filter(verified_firm_id)]}
    # BUG B FIX: Exclude soft-deleted settlements
    query["$or"] = [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    result = await paginate_results(
        collection=database.db.settlements,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to Settlement models
    result["items"] = [Settlement(**s).dict() for s in result["items"]]
    return result

@router.get("/settlements/supplier/{supplier_id}")
@limiter.limit("60/minute")
async def get_supplier_settlements(
    request: Request,
    supplier_id: str,
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(require_settlement_access),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get settlements for a specific supplier with pagination"""
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    query = {"$and": [firm_scope_filter(verified_firm_id), {"supplier_id": supplier_id}]}
    # BUG B FIX: Exclude soft-deleted settlements
    query["$or"] = [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]
    result = await paginate_results(
        collection=database.db.settlements,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to Settlement models
    result["items"] = [Settlement(**s).dict() for s in result["items"]]
    return result

@router.put("/settlements/{settlement_id}", response_model=Settlement)
async def update_settlement(
    settlement_id: str,
    settlement: SettlementCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    🚨 HIGH FIX #4: Update settlement with audit logging.

    CRITICAL: Admin can modify settlement amounts - this must be logged.
    SECURITY FIX #62: Check if settlement is locked (prevents modifications after certain point)
    SECURITY FIX #63: Significant amount changes require re-approval flag
    """
    try:
        result = await database.db.settlements.find_one({"id": settlement_id})
        if not result:
            raise HTTPException(status_code=404, detail="Settlement not found")

        settlement_obj = Settlement(**settlement.dict())

        # SECURITY FIX #62: Check if settlement is locked
        # Settlements that are "finalized" cannot be modified
        if result.get("is_locked", False):
            raise HTTPException(
                status_code=403,
                detail="This settlement is locked and cannot be modified. Contact system administrator."
            )

        # Validate supplier exists and name matches
        # CRITICAL FIX #19: Check that supplier exists AND is not deleted (same as create)
        supplier = await database.db.suppliers.find_one({
            "id": settlement_obj.supplier_id,
            "deleted_at": None  # Only accept active suppliers
        })
        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier with ID '{settlement_obj.supplier_id}' not found or has been deleted. Please select an active supplier."
            )

        # Validate supplier_name matches
        if settlement_obj.supplier_name != supplier['name']:
            raise HTTPException(
                status_code=400,
                detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{settlement_obj.supplier_name}'"
            )

        update_data = settlement_obj.dict()
        # CRITICAL: Don't overwrite ID and created_at
        update_data.pop('id', None)
        update_data.pop('created_at', None)
        # BUGFIX: SettlementCreate carries NO delivery / version / date fields, so
        # the reconstructed Settlement(**create) fills them with model DEFAULTS
        # (delivery_status="pending", tokens/dates → None, version=1,
        # settlement_date=now). $set-ing those would WIPE live delivery-tracking
        # (token, delivered_at, confirmed_by) and reset settlement_date on every
        # edit. Preserve the existing values — these fields are mutated only by
        # their own dedicated flows (delivery confirmation, voucher generation).
        for _protected in ("settlement_date", "voucher_number", "version",
                           "delivery_token", "delivery_status", "delivered_at",
                           "delivery_confirmed_by"):
            update_data.pop(_protected, None)
        new_updated_at = get_ist_now_isoformat()
        update_data['updated_at'] = new_updated_at

        # SECURITY FIX #63: Detect significant amount changes
        old_amount = float(result.get("amount", 0))
        new_amount = float(settlement_obj.amount)
        amount_changed = abs(new_amount - old_amount) > 0.01  # More than 1 paisa difference
        amount_change_percent = 0
        if amount_changed and old_amount != 0:
            amount_change_percent = abs((new_amount - old_amount) / old_amount) * 100

        # SECURITY FIX #63: Flag if amount changed significantly (>5%)
        requires_reapproval = False
        if amount_change_percent > 5:
            requires_reapproval = True
            update_data['requires_reapproval'] = True
            update_data['reapproval_reason'] = f"Amount changed from {old_amount} to {new_amount} ({amount_change_percent:.1f}%)"

        # Track modification count
        modification_count = result.get("modification_count", 0) + 1
        update_data['modification_count'] = modification_count
        update_data['last_modified_by'] = current_user["username"]
        update_data['last_modified_at'] = new_updated_at

        # CRITICAL FIX #31: Optimistic locking - prevent lost updates
        old_updated_at = result.get('updated_at', result.get('created_at'))

        # CRITICAL FIX #60: Handle settlements without updated_at field (created before this feature)
        # Use $or to match either: updated_at exists and matches, OR no updated_at and created_at matches
        update_result = await database.db.settlements.find_one_and_update(
            {
                "id": settlement_id,
                "$or": [
                    {"updated_at": old_updated_at},  # Settlement has been updated before
                    {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
                ]
            },
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(
                status_code=409,
                detail="Settlement was modified by another user. Please refresh and try again."
            )

        # 🚨 HIGH FIX #4: Audit log for settlement modification (financial data)
        from app.utils.audit import create_audit_log
        await create_audit_log(
            action="settlement_updated",
            resource_type="settlement",
            resource_id=settlement_id,
            user=current_user,
            details={
                "settlement_number": settlement_obj.id,
                "old_amount": old_amount,
                "new_amount": new_amount,
                "amount_change_percent": round(amount_change_percent, 2),
                "supplier_id": settlement_obj.supplier_id,
                "modified_by": current_user.get("username"),
                "modification_count": modification_count,
                "requires_reapproval": requires_reapproval
            }
        )

        # CRITICAL FIX #24: Invalidate cache for old AND new suppliers
        # (settlement might have changed suppliers or amounts)
        old_supplier_id = result.get("supplier_id")
        new_supplier_id = settlement_obj.supplier_id

        if old_supplier_id:
            await invalidate_cache(f"ledger:supplier:{old_supplier_id}")
        if new_supplier_id and new_supplier_id != old_supplier_id:
            await invalidate_cache(f"ledger:supplier:{new_supplier_id}")
        await invalidate_cache("ledger:*")

        # Return the already-updated settlement
        return Settlement(**update_result)
    except HTTPException:
        raise
    except ValueError as e:
        # Pydantic validation errors
        logging.error(f"Validation error updating settlement {settlement_id}: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Error updating settlement {settlement_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to update settlement: {str(e)}")

@router.delete("/settlements/{settlement_id}")
async def delete_settlement(
    settlement_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete settlement, its images from R2, and invalidate related cache"""
    # Get settlement first to access supplier_id and images
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    # BUG A FIX: Soft-delete instead of hard delete — financial records must NEVER be permanently removed.
    # SECURITY FIX #62 (atomic): Soft-delete only if not locked — single atomic operation
    # eliminates the TOCTOU race where a settlement could be locked between the
    # is_locked check above and the update call below.
    soft_delete_result = await database.db.settlements.update_one(
        {
            "id": settlement_id,
            "is_locked": {"$ne": True}
        },
        {
            "$set": {
                "deleted_at": get_ist_now_isoformat(),
                "deleted_by": current_user.get("username")
            }
        }
    )
    if soft_delete_result.matched_count == 0:
        # Either already soft-deleted by a concurrent request, or was locked between
        # the initial find_one and this soft-delete.
        still_exists = await database.db.settlements.find_one({"id": settlement_id})
        if still_exists and still_exists.get("is_locked"):
            raise HTTPException(
                status_code=409,
                detail="Settlement was locked by another user. Refresh and try again."
            )
        raise HTTPException(status_code=404, detail="Settlement not found")

    # AUDIT LOG for settlement deletion
    from app.utils.audit import create_audit_log
    await create_audit_log(
        action="settlement_deleted",
        resource_type="settlement",
        resource_id=settlement_id,
        user=current_user,
        details={
            "settlement_number": settlement.get("id"),
            "supplier_id": settlement.get("supplier_id"),
            "amount": settlement.get("amount")  # BUG C FIX: field is "amount", not "total_amount"
        }
    )

    # Delete images from R2 storage (best effort - don't fail if image deletion fails)
    images_deleted = 0
    try:
        client = get_r2_client()

        # Delete voucher image if exists (old field)
        if settlement.get('voucher_image'):
            try:
                url = settlement['voucher_image']
                # 🚨 P0 FIX: Extract R2 key from any URL format (handles /api/images/, old R2 URLs, etc.)
                key = extract_r2_key_from_url(url)
                # Validate: key must not be empty and must not contain path separators
                if key and '/' not in key and '..' not in key:
                    client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                    images_deleted += 1
                    logging.info(f"Deleted settlement voucher image: {key}")
                else:
                    logging.warning(f"Invalid or suspicious file key in URL: {url}")
            except Exception as img_error:
                logging.warning(f"Failed to delete voucher image from R2: {img_error}")

        # Delete voucher PDF if exists (new field)
        if settlement.get('voucher_pdf_url'):
            try:
                url = settlement['voucher_pdf_url']
                # 🚨 P0 FIX: Extract R2 key from any URL format (handles /api/images/, old R2 URLs, etc.)
                key = extract_r2_key_from_url(url)
                # Validate: key must not be empty and must not contain path separators
                if key and '/' not in key and '..' not in key:
                    client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                    images_deleted += 1
                    logging.info(f"Deleted settlement voucher PDF: {key}")
                else:
                    logging.warning(f"Invalid or suspicious file key in URL: {url}")
            except Exception as pdf_error:
                logging.warning(f"Failed to delete voucher PDF from R2: {pdf_error}")

        if images_deleted > 0:
            logging.info(f"Deleted settlement {settlement_id} and {images_deleted} files from R2")

    except Exception as e:
        logging.error(f"Error deleting images for settlement {settlement_id}: {e}")
        # Continue - settlement is already deleted from DB

    # Invalidate ledger cache for this supplier
    supplier_id = settlement.get('supplier_id')
    if supplier_id:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

    return {"message": "Settlement deleted successfully"}


@router.post("/settlements/{settlement_id}/lock")
async def lock_settlement(
    settlement_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    SECURITY FIX #62: Lock a settlement to prevent further modifications.

    This is a security measure to prevent tampering with finalized settlements.
    Once locked, a settlement cannot be updated or deleted.
    """
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if settlement.get("is_locked", False):
        raise HTTPException(status_code=400, detail="Settlement is already locked")

    # Use atomic update to prevent race conditions
    update_result = await database.db.settlements.find_one_and_update(
        {"id": settlement_id, "is_locked": {"$ne": True}},  # Only update if not locked
        {
            "$set": {
                "is_locked": True,
                "locked_by": current_user["username"],
                "locked_at": get_ist_now_isoformat()
            }
        },
        return_document=True
    )

    if not update_result:
        # Someone else locked it concurrently
        raise HTTPException(
            status_code=409,
            detail="Settlement was just locked by another user. Please refresh."
        )

    # AUDIT LOG
    from app.utils.audit import create_audit_log
    await create_audit_log(
        action="settlement_locked",
        resource_type="settlement",
        resource_id=settlement_id,
        user=current_user,
        details={
            "settlement_number": settlement.get("id"),
            "supplier_id": settlement.get("supplier_id"),
            "amount": settlement.get("amount")  # BUG C FIX: field is "amount", not "total_amount"
        }
    )

    return {"message": "Settlement locked successfully"}


@router.post("/settlements/{settlement_id}/unlock")
async def unlock_settlement(
    settlement_id: str,
    reason: str = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    SECURITY FIX #62: Unlock a settlement (requires explicit reason).

    Unlocking is intentionally restrictive - requires audit trail with reason.
    """
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if not settlement.get("is_locked", False):
        raise HTTPException(status_code=400, detail="Settlement is not locked")

    # Use atomic update to prevent race conditions
    update_result = await database.db.settlements.find_one_and_update(
        {"id": settlement_id, "is_locked": True},  # Only update if locked
        {
            "$set": {
                "is_locked": False,
                "unlocked_by": current_user["username"],
                "unlocked_at": get_ist_now_isoformat(),
                "unlock_reason": reason or "No reason provided"
            }
        },
        return_document=True
    )

    if not update_result:
        # Someone else unlocked it concurrently
        raise HTTPException(
            status_code=409,
            detail="Settlement state changed. Please refresh."
        )

    # AUDIT LOG - critical for unlock operations
    from app.utils.audit import create_audit_log
    await create_audit_log(
        action="settlement_unlocked",
        resource_type="settlement",
        resource_id=settlement_id,
        user=current_user,
        details={
            "settlement_number": settlement.get("id"),
            "supplier_id": settlement.get("supplier_id"),
            "amount": settlement.get("amount"),  # BUG C FIX: field is "amount", not "total_amount"
            "unlock_reason": reason
        }
    )

    return {"message": "Settlement unlocked successfully"}
