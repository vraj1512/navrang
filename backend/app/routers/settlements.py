"""
Settlements API Routes
Supplier settlement tracking and ledger management
"""
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Body
from datetime import date
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import List, Optional, Union
from pydantic import BaseModel as PydanticModel, Field as PydanticField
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
from app.dependencies import (
    get_current_user, require_role, require_settlement_access, verify_firm_access,
    firm_scope_filter, firm_document_guard, cross_firm_write_note,
    firm_for_supplier_write,
)

_settlement_guard = firm_document_guard(
    "settlements", "settlement_id", allow_admin_cross_firm=True
)
from app.services.cache_service import invalidate_cache
from app.utils.audit import create_audit_log
from app.services.r2_service import get_r2_client



router = APIRouter()

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')


async def _pending_settlement_approval(settlement_id: str):
    """A settlement that exists only inside an approval.

    A staff-submitted settlement is not written to ``settlements`` until an
    admin approves it; until then its id lives at ``pending_approvals.data.id``.
    Editing or withdrawing it by that id must find the approval, not 404.
    """
    if not settlement_id:
        return None
    return await database.db.pending_approvals.find_one({
        "type": "settlement",
        "status": "pending",
        "$or": [{"data.id": settlement_id}, {"id": settlement_id}],
    })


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


async def generate_voucher_number(firm_id: str = "NJ") -> str:
    """
    Generate sequential voucher number for settlements.
    Format: {FIRM}/DDMMYY/NUMBER - NJ/200226/001 or IE1/200226/001

    Each firm has its own daily counter (same rule as challan numbering), so an
    IE1 voucher can never carry an NJ number. Previously the prefix was
    hardcoded "NJ", which mislabeled IE1 settlements as NJ ones.

    Uses MongoDB atomic counter for thread-safety.
    """
    from pymongo import ReturnDocument

    prefix = "IE1" if firm_id == "IE1" else "NJ"
    date_code = get_date_code()
    counter_id = f"voucher_{prefix.lower()}_{date_code}"

    # ATOMIC INCREMENT - guaranteed unique across concurrent requests
    counter_doc = await database.db.counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"sequence": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER
    )

    sequence_number = counter_doc["sequence"]
    return f"{prefix}/{date_code}/{sequence_number:03d}"


def _normalize_settlement_money(data: dict) -> dict:
    """Force every settlement number to its exact precision before persisting.

    Rupee fields are exact paise (2dp). `amount` is grams for metal
    settlements, so it keeps 3dp — 0.201 g must not be stored as 0.20 g.
    Both use Decimal HALF-UP, so no float dust can be stored.
    """
    from decimal import Decimal, ROUND_HALF_UP
    from app.utils.money_utils import money_round, to_decimal
    settlement_type = data.get("settlement_type")
    if hasattr(settlement_type, "value"):
        settlement_type = settlement_type.value
    amount_places = Decimal("0.01") if settlement_type == "money" else Decimal("0.001")
    if data.get("amount") is not None:
        data["amount"] = float(
            to_decimal(data["amount"]).quantize(amount_places, rounding=ROUND_HALF_UP)
        )
    for field in ("cash_paid", "insurance_value", "rate_per_gram"):
        if data.get(field) is not None:
            data[field] = float(money_round(data[field]))
    return data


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
        str(data.get("payment_method") or ""),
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
        # The IE1 session is an owner-wide view, so an NJ supplier can be settled
        # while it is active. Keep the write in the firm whose book it settles:
        # 10 NJ settlements (incl. Astmangal NJ/151226/004) were stamped IE1 and
        # vanished from the NJ ledger.
        verified_firm_id = await firm_for_supplier_write(verified_firm_id, [settlement.supplier_id])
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
        settlement_obj.voucher_number = await generate_voucher_number(verified_firm_id)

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
            approval_data = _normalize_settlement_money(approval_data)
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
        settlement_dict = _normalize_settlement_money(settlement_dict)

        try:
            async with await client.start_session() as session:
                async def _create_in_transaction(active_session):
                    logging.info(f"Creating settlement {settlement_obj.id} in transaction")
                    await database.db.settlements.insert_one(settlement_dict, session=active_session)
                    # AUDIT LOG rides the SAME transaction (Issue 3): the voucher and
                    # its audit entry commit together or neither happens.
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
                            "payment_method": settlement_obj.payment_method,
                        },
                        session=active_session,
                    )
                await session.with_transaction(_create_in_transaction)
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
    result["items"] = [Settlement(**s).model_dump() for s in result["items"]]
    return result

@router.get("/settlements/supplier/{supplier_id}")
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
    result["items"] = [Settlement(**s).model_dump() for s in result["items"]]
    return result

@router.put("/settlements/{settlement_id}", response_model=Settlement)
async def update_settlement(
    settlement_id: str,
    settlement: SettlementCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_settlement_guard)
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
            pending = await _pending_settlement_approval(settlement_id)
            if pending:
                settlement_obj = Settlement(**settlement.model_dump())
                supplier = await database.db.suppliers.find_one({
                    "id": settlement_obj.supplier_id,
                    "deleted_at": None,
                })
                if not supplier:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Supplier with ID '{settlement_obj.supplier_id}' not found or has been deleted. Please select an active supplier.",
                    )
                if settlement_obj.supplier_name != supplier["name"]:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{settlement_obj.supplier_name}'",
                    )
                data = dict(pending.get("data") or {})
                data.update({
                    "supplier_id": settlement_obj.supplier_id,
                    "supplier_name": settlement_obj.supplier_name,
                    "settlement_type": getattr(settlement_obj.settlement_type, "value", settlement_obj.settlement_type),
                    "amount": settlement_obj.amount,
                    "rate_per_gram": settlement_obj.rate_per_gram,
                    "cash_paid": settlement_obj.cash_paid,
                    "notes": settlement_obj.notes,
                    "insurance_value": settlement_obj.insurance_value,
                    "courier": settlement_obj.courier,
                    "payment_method": settlement_obj.payment_method,
                })
                now = get_ist_now_isoformat()
                await database.db.pending_approvals.update_one(
                    {"id": pending["id"], "status": "pending"},
                    {"$set": {"data": data, "updated_at": now}},
                )
                await create_audit_log(
                    action="settlement_pending_update",
                    resource_type="settlement",
                    resource_id=settlement_id,
                    user=current_user,
                    details={"approval_id": pending["id"], "fields": ["supplier_id", "supplier_name", "settlement_type", "amount", "cash_paid", "notes"]},
                )
                return Settlement(**data)
        if not result:
            raise HTTPException(status_code=404, detail="Settlement not found")

        settlement_obj = Settlement(**settlement.model_dump())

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

        update_data = settlement_obj.model_dump()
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
                           "delivery_confirmed_by",
                           # SettlementCreate carries no firm_id, so the
                           # reconstructed model has firm_id=None and $set-ing
                           # it UN-STAMPS the row out of its firm's ledger
                           # (production: 105 NJ/ vouchers ended up with a null
                           # firm_id). An edit never moves a settlement between
                           # firms, so never send the field.
                           "firm_id"):
            update_data.pop(_protected, None)
        # Voucher images: SettlementCreate defaults voucher_images to [] and
        # voucher_image to None when the caller doesn't send them. Only
        # overwrite when the client explicitly supplies values — otherwise
        # every edit from a client that doesn't carry voucher state would
        # silently wipe the stored vouchers.
        if not settlement_obj.voucher_images:
            update_data.pop('voucher_images', None)
        if settlement_obj.voucher_image is None:
            update_data.pop('voucher_image', None)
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
        # Issue 3: the financial edit + its audit entry now run in ONE transaction —
        # either both commit or neither does.
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Settlement update transaction is unavailable. Nothing was changed.",
            )
        async def _update_in_transaction(active_session):
            tx_update_result = await database.db.settlements.find_one_and_update(
                {
                    "id": settlement_id,
                    "$or": [
                        {"updated_at": old_updated_at},  # Settlement has been updated before
                        {"updated_at": {"$exists": False}, "created_at": old_updated_at}  # Never updated
                    ]
                },
                {"$set": update_data},
                return_document=True,
                session=active_session,
            )
            if not tx_update_result:
                raise HTTPException(
                    status_code=409,
                    detail="Settlement was modified by another user. Please refresh and try again."
                )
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
                },
                session=active_session,
            )
            return tx_update_result

        try:
            async with await client.start_session() as session:
                update_result = await session.with_transaction(_update_in_transaction)
        except HTTPException:
            raise
        except Exception:
            logging.exception("Settlement update transaction failed for %s", settlement_id)
            raise HTTPException(
                status_code=503,
                detail="Settlement update failed — nothing was changed, safe to retry.",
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


@router.post("/settlements/{settlement_id}/voucher-images")
async def attach_settlement_voucher_images(
    settlement_id: str,
    request: Request,
    image_urls: List[str] = Body(..., description="Uploaded voucher image URLs to append (max 20 total)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_settlement_guard)
):
    """
    Attach uploaded voucher/receipt image(s) to an EXISTING settlement.

    Used from the Ledger: the entry is made first (often by staff), the admin
    then photographs the physical voucher and attaches it after the fact.
    Appends to voucher_images[], mirrors into legacy voucher_image when empty.
    """
    if not isinstance(image_urls, list) or not image_urls:
        raise HTTPException(status_code=400, detail="image_urls must be a non-empty list")

    result = await database.db.settlements.find_one({"id": settlement_id, "deleted_at": None})
    if not result:
        pending = await _pending_settlement_approval(settlement_id)
        if pending:
            cleaned = []
            for u in image_urls:
                if not isinstance(u, str) or not u.strip():
                    raise HTTPException(status_code=400, detail="image_urls must contain URL strings")
                cleaned.append(u.strip())
            data = dict(pending.get("data") or {})
            existing = list(data.get("voucher_images") or [])
            if data.get("voucher_image") and data["voucher_image"] not in existing:
                existing.append(data["voucher_image"])
            if len(existing) + len(cleaned) > 20:
                raise HTTPException(status_code=400, detail=f"Maximum 20 voucher images per settlement (currently {len(existing)})")
            new_list = existing + cleaned
            data["voucher_images"] = new_list
            data["voucher_image"] = data.get("voucher_image") or new_list[0]
            await database.db.pending_approvals.update_one(
                {"id": pending["id"], "status": "pending"},
                {"$set": {"data": data, "updated_at": get_ist_now_isoformat()}},
            )
            return {"message": f"Attached {len(cleaned)} voucher image(s)", "voucher_images": new_list}
    if not result:
        raise HTTPException(status_code=404, detail="Settlement not found")

    existing = result.get("voucher_images") or []
    if result.get("voucher_image") and result.get("voucher_image") not in existing:
        existing = existing + [result["voucher_image"]]

    cleaned = []
    for u in image_urls:
        if not isinstance(u, str) or not u.strip():
            raise HTTPException(status_code=400, detail="image_urls must contain URL strings")
        cleaned.append(u.strip())
    if len(existing) + len(cleaned) > 20:
        raise HTTPException(status_code=400, detail=f"Maximum 20 voucher images per settlement (currently {len(existing)})")

    new_list = existing + cleaned
    update_fields = {
        "voucher_images": new_list,
        "voucher_image": result.get("voucher_image") or new_list[0],
        "updated_at": get_ist_now_isoformat(),
        "last_modified_by": current_user["username"],
        "last_modified_at": get_ist_now_isoformat(),
    }
    await database.db.settlements.update_one({"id": settlement_id}, {"$set": update_fields})

    try:
        await create_audit_log(
            action="settlement_vouchers_attached",
            resource_type="settlement",
            resource_id=settlement_id,
            user=current_user,
            details={"attached": cleaned, "total_vouchers": len(new_list)},
            ip_address=request.client.host if request.client else "unknown",
        )
    except Exception as audit_error:
        logging.warning("Settlement voucher-attach audit failed for %s: %s", settlement_id, audit_error)

    await invalidate_cache(f"ledger:supplier:{result.get('supplier_id')}")
    await invalidate_cache("ledger:*")
    return {"message": f"Attached {len(cleaned)} voucher image(s)", "voucher_images": new_list}


@router.delete("/settlements/{settlement_id}")
async def delete_settlement(
    settlement_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    request: Request = None,
    _: None = Depends(_settlement_guard)
):
    """Delete settlement, its images from R2, and invalidate related cache"""
    # Get settlement first to access supplier_id and images
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    if not settlement:
        pending = await _pending_settlement_approval(settlement_id)
        if pending:
            now = get_ist_now_isoformat()
            await database.db.pending_approvals.update_one(
                {"id": pending["id"], "status": "pending"},
                {"$set": {
                    "status": "rejected",
                    "rejected_by": current_user.get("username"),
                    "rejected_at": now,
                    "rejection_reason": "Withdrawn before approval",
                    "updated_at": now,
                }},
            )
            try:
                await create_audit_log(
                    action="settlement_pending_withdraw",
                    resource_type="settlement",
                    resource_id=settlement_id,
                    user=current_user,
                    details={"approval_id": pending["id"], "supplier_id": (pending.get("data") or {}).get("supplier_id")},
                )
            except Exception as audit_error:
                logging.warning("Pending settlement withdraw audit failed for %s: %s", settlement_id, audit_error)
            return {"message": "Pending settlement withdrawn", "approval_id": pending["id"]}
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    # Issue 3: soft-delete + audit log run in ONE transaction — the books and
    # the audit trail can never disagree about whether this voucher existed.
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Settlement delete transaction is unavailable. Nothing was changed.",
        )
    from app.utils.audit import create_audit_log

    async def _delete_in_transaction(active_session):
        tx_result = await database.db.settlements.update_one(
            {
                "id": settlement_id,
                "is_locked": {"$ne": True},
                "deleted_at": None,
            },
            {
                "$set": {
                    "deleted_at": get_ist_now_isoformat(),
                    "deleted_by": current_user.get("username")
                }
            },
            session=active_session,
        )
        if tx_result.modified_count == 0:
            raise HTTPException(status_code=409, detail="Settlement was locked, already deleted, or changed. Refresh and try again.")
        await create_audit_log(
            action="settlement_deleted",
            resource_type="settlement",
            resource_id=settlement_id,
            user=current_user,
            details={
                "settlement_number": settlement.get("id"),
                "supplier_id": settlement.get("supplier_id"),
                "amount": settlement.get("amount"),  # BUG C FIX: field is "amount", not "total_amount"
                **cross_firm_write_note(request),
            },
            session=active_session,
        )
        return tx_result

    try:
        async with await client.start_session() as session:
            soft_delete_result = await session.with_transaction(_delete_in_transaction)
    except HTTPException:
        raise
    except Exception:
        logging.exception("Settlement delete transaction failed for %s", settlement_id)
        raise HTTPException(
            status_code=503,
            detail="Settlement delete failed — nothing was changed, safe to retry.",
        )
    if soft_delete_result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Settlement not found")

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
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_settlement_guard)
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
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_settlement_guard)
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


# ─────────────────────────────────────────────────────────────────────────────
# Date correction
# ─────────────────────────────────────────────────────────────────────────────
#
# `PUT /settlements/{id}` deliberately preserves settlement_date (see the
# protected-fields block above). A mistyped date therefore needs its own
# endpoint: it is a one-field accounting correction, it is audit-logged, and it
# must never touch amounts, delivery tracking or the voucher.

class SettlementDateUpdate(PydanticModel):
    date: str = PydanticField(..., min_length=8, max_length=40,
                              description="Correct date, YYYY-MM-DD")


def _reanchor_settlement_date(existing: Optional[str], new_date: str) -> str:
    """Move a settlement to a new calendar day, keeping its original time of day.

    Keeping the clock time means the stored value stays a full ISO timestamp, so
    lexicographic sorting and existing reports keep working unchanged.
    """
    from datetime import datetime, timezone, timedelta

    ist = timezone(timedelta(hours=5, minutes=30))
    try:
        target_day = date.fromisoformat(str(new_date).strip()[:10])
    except ValueError:
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")

    if target_day > datetime.now(ist).date():
        raise HTTPException(status_code=400, detail="Settlement date cannot be in the future")

    keep_time = None
    if existing:
        try:
            parsed = datetime.fromisoformat(str(existing).replace("Z", "+00:00"))
            keep_time = parsed.timetz()
        except ValueError:
            keep_time = None

    if keep_time is not None:
        return datetime.combine(target_day, keep_time).isoformat()

    # No usable original timestamp: settle on midday IST so the row cannot slip
    # into the previous day for any downstream timezone.
    noon = datetime.min.time().replace(hour=12)
    return datetime.combine(target_day, noon).replace(tzinfo=ist).isoformat()


@router.patch("/settlements/{settlement_id}/date")
async def update_settlement_date(
    settlement_id: str,
    payload: SettlementDateUpdate,
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: None = Depends(_settlement_guard),
):
    """Correct a settlement date. Admin only, blocked when the row is locked."""
    result = await database.db.settlements.find_one({"id": settlement_id})
    if not result:
        pending = await _pending_settlement_approval(settlement_id)
        if pending:
            data = dict(pending.get("data") or {})
            old_date = data.get("settlement_date")
            new_value = _reanchor_settlement_date(old_date, payload.date)
            if new_value == old_date:
                return {"id": settlement_id, "settlement_date": old_date, "changed": False}
            data["settlement_date"] = new_value
            await database.db.pending_approvals.update_one(
                {"id": pending["id"], "status": "pending"},
                {"$set": {"data": data, "updated_at": get_ist_now_isoformat()}},
            )
            return {"id": settlement_id, "settlement_date": new_value, "changed": True}
    if not result:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if result.get("is_locked", False):
        raise HTTPException(
            status_code=403,
            detail="This settlement is locked. Unlock it before changing its date.",
        )

    old_date = result.get("settlement_date")
    new_value = _reanchor_settlement_date(old_date, payload.date)

    if new_value == old_date:
        return {"id": settlement_id, "settlement_date": old_date, "changed": False}

    update_result = await database.db.settlements.find_one_and_update(
        {"id": settlement_id, "settlement_date": old_date},
        {
            "$set": {"settlement_date": new_value, "updated_at": get_ist_now_isoformat()},
            "$inc": {"version": 1},
        },
        return_document=True,
    )
    if not update_result:
        raise HTTPException(
            status_code=409,
            detail="Settlement changed while you were editing. Refresh and try again.",
        )

    supplier_id = result.get("supplier_id")
    if supplier_id:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache(f"ledger:supplier:{supplier_id}:{result.get('firm_id') or 'NJ'}")
    await invalidate_cache("ledger:*")
    await invalidate_cache("dashboard:*")

    await create_audit_log(
        action="settlement_date_corrected",
        resource_type="settlement",
        resource_id=settlement_id,
        user=current_user,
        details={
            "supplier_id": supplier_id,
            "old_date": old_date,
            "new_date": new_value,
            "corrected_by": current_user.get("username"),
        },
        ip_address=request.client.host if request and request.client else None,
        firm_id=result.get("firm_id") or "NJ",
    )

    return {
        "id": settlement_id,
        "settlement_date": new_value,
        "previous_date": old_date,
        "changed": True,
    }


class PaymentMethodUpdate(PydanticModel):
    payment_method: Optional[str] = None


@router.patch("/settlements/{settlement_id}/payment-method")
async def update_payment_method(
    settlement_id: str,
    payload: PaymentMethodUpdate,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Update payment_method on an existing settlement. Works for rate_cut and money types."""
    valid = {"rtgs", "cash", None, ""}
    pm = payload.payment_method
    if pm == "":
        pm = None
    if pm not in valid:
        raise HTTPException(status_code=400, detail="payment_method must be 'rtgs', 'cash', or null")

    from bson import ObjectId
    if ObjectId.is_valid(settlement_id):
        result = await database.db.settlements.find_one({"_id": ObjectId(settlement_id)})
    else:
        result = await database.db.settlements.find_one({"id": settlement_id})

    if not result:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if result.get("type") not in ("rate_cut", "money"):
        raise HTTPException(status_code=400, detail="Payment method only applies to rate_cut and money settlements")

    old_pm = result.get("payment_method")
    if pm == old_pm:
        return {"id": settlement_id, "payment_method": pm, "changed": False}

    query = {"_id": result["_id"]}
    update_result = await database.db.settlements.find_one_and_update(
        query,
        {
            "$set": {"payment_method": pm, "updated_at": get_ist_now_isoformat()},
            "$inc": {"version": 1},
        },
        return_document=True,
    )
    if not update_result:
        raise HTTPException(status_code=409, detail="Concurrent update conflict. Try again.")

    supplier_id = result.get("supplier_id")
    if supplier_id:
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache(f"ledger:supplier:{supplier_id}:{result.get('firm_id') or 'NJ'}")
    await invalidate_cache("ledger:*")
    await invalidate_cache("dashboard:*")

    await create_audit_log(
        action="settlement_payment_method_updated",
        resource_type="settlement",
        resource_id=settlement_id,
        user=current_user,
        details={
            "supplier_id": supplier_id,
            "old_payment_method": old_pm,
            "new_payment_method": pm,
            "changed_by": current_user.get("username"),
        },
        ip_address=request.client.host if request and request.client else None,
        firm_id=result.get("firm_id") or "NJ",
    )

    return {
        "id": settlement_id,
        "payment_method": pm,
        "previous_payment_method": old_pm,
        "changed": True,
    }
