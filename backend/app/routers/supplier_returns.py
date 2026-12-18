"""
Supplier Returns API Routes
Handle returns of faulty/damaged items to suppliers
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from app.utils.datetime_utils import get_ist_now_isoformat
from typing import Union, Optional
import logging
from pymongo.errors import DuplicateKeyError

from app import database
from app.models.supplier_return import SupplierReturn, SupplierReturnCreate, SupplierReturnUpdate, ReturnReason
from app.models.approval import PendingApproval, ApprovalResponse
from app.models.user import UserRole
from app.dependencies import (
    get_current_user, require_role, verify_firm_access, firm_scope_filter,
    firm_document_guard, cross_firm_write_note, firm_for_supplier_write,
)

_return_guard = firm_document_guard(
    "supplier_returns", "return_id", allow_admin_cross_firm=True
)
from app.services.cache_service import invalidate_cache
from app.utils.doc_utils import sanitize_doc

from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter()


@router.post("/supplier-returns", response_model=Union[SupplierReturn, ApprovalResponse])
async def create_supplier_return(
    request: Request,
    supplier_return: SupplierReturnCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """
    Create a new supplier return for faulty/damaged items.

    **Workflow:**
    1. Validate supplier exists
    2. Validate entry exists
    3. Validate item_index is within entry's items array
    4. Create return record (or send to approval if staff)
    """
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request)
        return_obj = SupplierReturn(**supplier_return.model_dump())

        # Validate supplier exists and is not deleted
        supplier = await database.db.suppliers.find_one({
            "id": return_obj.supplier_id,
            "deleted_at": None
        })
        if not supplier:
            raise HTTPException(
                status_code=404,
                detail=f"Supplier with ID '{return_obj.supplier_id}' not found or has been deleted"
            )

        # Validate supplier name matches
        if return_obj.supplier_name != supplier['name']:
            raise HTTPException(
                status_code=400,
                detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{return_obj.supplier_name}'"
            )

        # Validate jewellery entry exists
        entry = await database.db.jewellery_entries.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": return_obj.entry_id}]})
        if not entry:
            raise HTTPException(
                status_code=404,
                detail=f"Jewellery entry with ID '{return_obj.entry_id}' not found"
            )

        # A return belongs to the book of the entry it returns from. The IE1
        # session is an owner-wide view, so returning an NJ supplier's item from
        # it used to stamp the return IE1 and hide it from the NJ ledger (same
        # incident class as the IE1-stamped settlements).
        entry_firm = entry.get("firm_id")
        if entry_firm not in ("NJ", "IE1"):
            entry_firm = await firm_for_supplier_write(verified_firm_id, [return_obj.supplier_id])
        verified_firm_id = entry_firm
        return_obj.firm_id = verified_firm_id

        # Validate item_index is within range
        if return_obj.item_index >= len(entry['items']):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid item_index {return_obj.item_index}. Entry has only {len(entry['items'])} items"
            )

        # Validate entry belongs to the specified supplier
        entry_item = entry['items'][return_obj.item_index]
        if entry_item['supplier_id'] != return_obj.supplier_id:
            raise HTTPException(
                status_code=400,
                detail=f"Item does not belong to supplier '{return_obj.supplier_name}'"
            )

        # 🚨 CRITICAL: Check for duplicate returns (prevent counting same item multiple times)
        existing_return = await database.db.supplier_returns.find_one({
            "entry_id": return_obj.entry_id,
            "item_index": return_obj.item_index,
            "deleted_at": None  # Only check non-deleted returns
        })
        if existing_return:
            raise HTTPException(
                status_code=400,
                detail=f"This item has already been returned (Return ID: {existing_return['id'][-6:]}). Cannot create duplicate return."
            )

        # Check if user requires approval
        if current_user.get("requires_approval", True) and current_user["role"] != UserRole.ADMIN.value:
            approval = PendingApproval(
                firm_id=verified_firm_id,
                type="supplier_return",
                data=return_obj.model_dump(),
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            try:
                await database.db.pending_approvals.insert_one(approval.model_dump())
            except DuplicateKeyError:
                existing_approval = await database.db.pending_approvals.find_one({
                    "type": "supplier_return",
                    "data.entry_id": supplier_return.entry_id,
                    "data.item_index": supplier_return.item_index,
                    "status": "pending",
                })
                if not existing_approval:
                    raise HTTPException(status_code=409, detail="A return request already exists for this item")
                return ApprovalResponse(
                    message="Supplier return is already pending admin approval",
                    approval_id=existing_approval["id"],
                )
            # Notify admins (in-app feed + push). Best-effort — never block submit.
            try:
                from app.utils.notify import notify_admins
                await notify_admins(
                    title="New approval pending",
                    body=f"Supplier return from {approval.submitted_by_name} needs your approval.",
                    url="/notifications", ntype="approval", tag="approval",
                )
            except Exception as e:
                logging.warning(f"supplier return approval notify failed: {e}")
            return ApprovalResponse(
                message="Supplier return submitted for admin approval",
                approval_id=approval.id
            )

        # Admin can create directly
        return_dict = return_obj.model_dump()
        return_dict["created_by"] = current_user["username"]
        return_dict["created_by_name"] = current_user["full_name"]

        # Issue 3: the return record + its audit entry commit together or not at all.
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Supplier return transaction is unavailable. No return was recorded.",
            )

        async def _create_return_in_transaction(active_session):
            await database.db.supplier_returns.insert_one(return_dict, session=active_session)
            from app.utils.audit import create_audit_log
            await create_audit_log(
                action="supplier_return_created",
                resource_type="supplier_return",
                resource_id=return_obj.id,
                user=current_user,
                details={
                    "supplier_id": return_obj.supplier_id,
                    "supplier_name": return_obj.supplier_name,
                    "entry_id": return_obj.entry_id,
                    "item_index": return_obj.item_index,
                    "fine_metal_returned": float(getattr(return_obj, 'fine_metal_returned', 0) or 0),
                    "gross_weight": float(getattr(return_obj, 'gross_weight', 0) or 0),
                    "net_weight": float(getattr(return_obj, 'net_weight', 0) or 0),
                    "return_reason": str(getattr(return_obj, 'return_reason', '')),
                },
                session=active_session,
            )

        try:
            async with await client.start_session() as session:
                await session.with_transaction(_create_return_in_transaction)
        except DuplicateKeyError:
            raise HTTPException(
                status_code=409,
                detail="This item has already been returned. Refresh the page to see the existing return.",
            )
        except HTTPException:
            raise
        except Exception:
            logging.exception("Supplier return transaction failed for entry %s", return_obj.entry_id)
            raise HTTPException(
                status_code=503,
                detail="Supplier return could not be recorded safely. Nothing was changed, safe to retry.",
            )

        # 🚨 CRITICAL FIX: Invalidate BOTH supplier-specific AND global ledger cache
        await invalidate_cache(f"ledger:supplier:{return_obj.supplier_id}")
        await invalidate_cache("ledger:*")  # ✅ FIX: Invalidate global ledger too

        return return_obj

    except HTTPException:
        raise
    except ValueError as e:
        logging.error(f"Validation error creating supplier return: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Error creating supplier return: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to create supplier return: {str(e)}")


@router.get("/supplier-returns")
async def get_supplier_returns(
    supplier_id: Optional[str] = None,
    status: Optional[str] = None,
    return_reason: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
    request: Request = None
):
    """
    Get all supplier returns with optional filters.

    **Filters:**
    - supplier_id: Filter by supplier
    - status: Filter by return status (pending, shipped, acknowledged, completed)
    - return_reason: Filter by reason (faulty, wrong_item, etc.)
    """
    try:
        requested_firm_id = request.query_params.get("firm_id", "NJ") if request else "NJ"
        verified_firm_id = verify_firm_access(requested_firm_id, request) if request else "NJ"
        query = {"$and": [firm_scope_filter(verified_firm_id), {"deleted_at": None}]}

        if supplier_id:
            query["supplier_id"] = supplier_id

        if status:
            query["status"] = status

        if return_reason:
            query["return_reason"] = return_reason

        cursor = (
            database.db.supplier_returns
            .find(query, {"_id": 0})
            .sort("created_at", -1)
            .skip(skip)
            .limit(limit)
        )
        returns = await cursor.to_list(length=limit)

        total = await database.db.supplier_returns.count_documents(query)

        return {
            "returns": returns,
            "total": total,
            "skip": skip,
            "limit": limit
        }
    except Exception as e:
        logging.error(f"Error fetching supplier returns: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch supplier returns: {str(e)}")


@router.get("/supplier-returns/{return_id}")
async def get_supplier_return(
    return_id: str,
    current_user: dict = Depends(get_current_user),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """Get a specific supplier return by ID"""
    try:
        # Exclude soft-deleted returns (deleted_at:None matches missing-or-null).
        verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
        supplier_return = await database.db.supplier_returns.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": return_id, "deleted_at": None}]})
        if not supplier_return:
            raise HTTPException(status_code=404, detail="Supplier return not found")

        # Also fetch the original entry for reference
        entry = await database.db.jewellery_entries.find_one({"id": supplier_return['entry_id']})
        if entry:
            supplier_return['original_entry'] = {
                "id": entry['id'],
                "entry_date": entry['entry_date'],
                "item": entry['items'][supplier_return['item_index']] if supplier_return['item_index'] < len(entry['items']) else None
            }

        return sanitize_doc(supplier_return)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error fetching supplier return: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch supplier return: {str(e)}")


@router.put("/supplier-returns/{return_id}")
async def update_supplier_return(
    return_id: str,
    update_data: SupplierReturnUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    request: Request = None,
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """
    Update supplier return (status, tracking, etc.)

    **Updatable fields:**
    - status
    - tracking_number
    - acknowledged_by_supplier
    - return_notes
    """
    try:
        # Exclude soft-deleted returns — a deleted return must not be mutated.
        verified_firm_id = verify_firm_access(firm_id if isinstance(firm_id, str) else "NJ", request) if request else "NJ"
        supplier_return = await database.db.supplier_returns.find_one({"$and": [firm_scope_filter(verified_firm_id), {"id": return_id, "deleted_at": None}]})
        if not supplier_return:
            raise HTTPException(status_code=404, detail="Supplier return not found")

        update_dict = {k: v for k, v in update_data.model_dump().items() if v is not None}

        if not update_dict:
            raise HTTPException(status_code=400, detail="No fields to update")

        # ── Date correction ──────────────────────────────────────────────
        # A corrected date is an accounting event, not a display tweak: admin
        # only, validated, and it keeps the original clock time so stored
        # values stay full ISO timestamps (string sorting keeps working).
        old_return_date = supplier_return.get('return_date')
        if 'return_date' in update_dict:
            if current_user.get("role") != UserRole.ADMIN:
                raise HTTPException(
                    status_code=403,
                    detail="Only an admin can correct a return date.",
                )

            from datetime import date as _date, datetime as _datetime, timezone as _tz, timedelta as _td
            _ist = _tz(_td(hours=5, minutes=30))
            try:
                target_day = _date.fromisoformat(str(update_dict['return_date']).strip()[:10])
            except ValueError:
                raise HTTPException(status_code=400, detail="return_date must be YYYY-MM-DD")

            if target_day > _datetime.now(_ist).date():
                raise HTTPException(status_code=400, detail="Return date cannot be in the future")

            keep_time = None
            if old_return_date:
                try:
                    keep_time = _datetime.fromisoformat(
                        str(old_return_date).replace('Z', '+00:00')
                    ).timetz()
                except ValueError:
                    keep_time = None

            if keep_time is not None:
                update_dict['return_date'] = _datetime.combine(target_day, keep_time).isoformat()
            else:
                noon = _datetime.min.time().replace(hour=12)
                update_dict['return_date'] = _datetime.combine(
                    target_day, noon
                ).replace(tzinfo=_ist).isoformat()

        # Add acknowledgement timestamp if supplier acknowledged
        if update_data.acknowledged_by_supplier:
            update_dict["acknowledged_at"] = get_ist_now_isoformat()

        # Invalidate cache (both supplier-specific AND global ledger)
        await invalidate_cache(f"ledger:supplier:{supplier_return['supplier_id']}")
        await invalidate_cache("ledger:*")

        # Issue 3: status change + audit log are one atomic unit.
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Supplier return update transaction is unavailable. Nothing was changed.",
            )

        async def _update_return_in_transaction(active_session):
            tx_result = await database.db.supplier_returns.update_one(
                {"id": return_id, "deleted_at": None},
                {"$set": update_dict},
                session=active_session,
            )
            if tx_result.modified_count == 0:
                raise HTTPException(status_code=404, detail="Supplier return not found or no changes made")
            from app.utils.audit import create_audit_log
            await create_audit_log(
                action="supplier_return_updated",
                resource_type="supplier_return",
                resource_id=return_id,
                user=current_user,
                details={
                    "supplier_id": supplier_return.get('supplier_id'),
                    "fields_changed": list(update_dict.keys()),
                    "old_return_date": old_return_date,
                    "new_return_date": update_dict.get('return_date'),
                },
                session=active_session,
            )
            return tx_result

        try:
            async with await client.start_session() as session:
                result = await session.with_transaction(_update_return_in_transaction)
        except HTTPException:
            raise
        except Exception:
            logging.exception("Supplier return update transaction failed for %s", return_id)
            raise HTTPException(
                status_code=503,
                detail="Supplier return update failed — nothing was changed, safe to retry.",
            )

        updated_return = await database.db.supplier_returns.find_one({"id": return_id, "deleted_at": None})
        return sanitize_doc(updated_return)

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating supplier return: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to update supplier return: {str(e)}")


@router.delete("/supplier-returns/{return_id}")
async def delete_supplier_return(
    return_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    request: Request = None,
    _: None = Depends(_return_guard)
):
    """
    Soft delete a supplier return (Admin only).
    Sets deleted_at timestamp instead of hard deleting.
    This ensures ledger calculations remain correct.
    """
    try:
        from app.utils.datetime_utils import get_ist_now_isoformat

        # Check if return exists
        supplier_return = await database.db.supplier_returns.find_one({"id": return_id})
        if not supplier_return:
            raise HTTPException(status_code=404, detail="Supplier return not found")

        # Check if already deleted
        if supplier_return.get('deleted_at'):
            raise HTTPException(status_code=400, detail="Supplier return already deleted")

        # Issue 3: soft-delete + audit log commit together.
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(
                status_code=503,
                detail="Supplier return delete transaction is unavailable. Nothing was changed.",
            )

        async def _delete_return_in_transaction(active_session):
            tx_result = await database.db.supplier_returns.update_one(
                {"id": return_id, "deleted_at": None},
                {"$set": {
                    "deleted_at": get_ist_now_isoformat(),
                    "deleted_by": current_user["username"]
                }},
                session=active_session,
            )
            if tx_result.modified_count == 0:
                raise HTTPException(
                    status_code=409,
                    detail="Supplier return changed or was already deleted. Refresh and try again.",
                )
            from app.utils.audit import create_audit_log
            await create_audit_log(
                action="supplier_return_deleted",
                resource_type="supplier_return",
                resource_id=return_id,
                user=current_user,
                details={
                    "supplier_id": supplier_return.get('supplier_id'),
                    "entry_id": supplier_return.get('entry_id'),
                    "item_index": supplier_return.get('item_index'),
                    "fine_metal_returned": supplier_return.get('fine_metal_returned'),
                    **cross_firm_write_note(request),
                },
                session=active_session,
            )
            return tx_result

        try:
            async with await client.start_session() as session:
                result = await session.with_transaction(_delete_return_in_transaction)
        except HTTPException:
            raise
        except Exception:
            logging.exception("Supplier return delete transaction failed for %s", return_id)
            raise HTTPException(
                status_code=503,
                detail="Supplier return delete failed — nothing was changed, safe to retry.",
            )

        # 🚨 CRITICAL: Invalidate cache so ledger recalculates without this return
        await invalidate_cache(f"ledger:supplier:{supplier_return['supplier_id']}")
        await invalidate_cache("ledger:*")

        return {"message": "Supplier return deleted successfully (soft delete)"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting supplier return: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to delete supplier return: {str(e)}")


@router.post("/supplier-returns/bulk-delete")
async def bulk_delete_duplicate_returns(
    entry_id: str,
    item_index: int,
    keep_return_id: str = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    EMERGENCY ENDPOINT: Bulk delete duplicate returns for the same entry+item.
    Keeps the specified return_id, deletes all others.

    Use case: Clean up when same item was returned multiple times by mistake.
    """
    try:
        from app.utils.datetime_utils import get_ist_now_isoformat

        # Find all returns for this entry+item
        all_returns = await database.db.supplier_returns.find({
            "entry_id": entry_id,
            "item_index": item_index,
            "deleted_at": None
        }).to_list(None)

        if len(all_returns) == 0:
            raise HTTPException(status_code=404, detail="No returns found for this entry+item")

        if len(all_returns) == 1:
            return {
                "message": "Only 1 return found, no duplicates to delete",
                "kept_count": 1,
                "deleted_count": 0
            }

        # If keep_return_id not specified, keep the first one (oldest)
        if not keep_return_id:
            all_returns.sort(key=lambda x: x.get('created_at', ''))
            keep_return_id = all_returns[0]['id']

        # Verify the keep_return_id exists
        keep_return = next((r for r in all_returns if r['id'] == keep_return_id), None)
        if not keep_return:
            raise HTTPException(status_code=400, detail=f"Return ID {keep_return_id} not found in this entry+item")

        # Get supplier_id for cache invalidation
        supplier_id = keep_return['supplier_id']

        # Delete all others
        duplicates = [r for r in all_returns if r['id'] != keep_return_id]

        deleted_ids = []
        for dup in duplicates:
            result = await database.db.supplier_returns.update_one(
                {"id": dup['id']},
                {"$set": {
                    "deleted_at": get_ist_now_isoformat(),
                    "deleted_by": current_user["username"],
                    "deletion_reason": f"Duplicate return - keeping {keep_return_id[-6:]}"
                }}
            )
            if result.modified_count > 0:
                deleted_ids.append(dup['id'][-6:])

        # Invalidate cache
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        return {
            "message": "Duplicate returns deleted successfully",
            "kept_return_id": keep_return_id[-6:],
            "deleted_count": len(deleted_ids),
            "deleted_ids": deleted_ids,
            "entry_id": entry_id,
            "item_index": item_index
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error bulk deleting duplicate returns: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to bulk delete: {str(e)}")


@router.get("/suppliers/{supplier_id}/entries")
async def get_supplier_entries(
    supplier_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Get all jewellery entries for a specific supplier (for return selection).
    Only returns entries that have items from this supplier.
    Marks items that have already been returned (to prevent duplicates).
    """
    try:
        # Find all entries that contain items from this supplier
        entries = await database.db.jewellery_entries.find({
            "items.supplier_id": supplier_id,
            "status": {"$ne": "deleted"}  # Exclude deleted entries
        }).sort("entry_date", -1).to_list(length=1000)

        # 🚨 CRITICAL: Get all existing returns to mark already-returned items
        existing_returns = await database.db.supplier_returns.find({
            "supplier_id": supplier_id,
            "deleted_at": None  # Only count non-deleted returns
        }).to_list(length=1000)

        # Create a set of (entry_id, item_index) tuples for already-returned items
        returned_items = {
            (ret['entry_id'], ret['item_index'])
            for ret in existing_returns
        }

        # Filter and format entries
        result = []
        for entry in entries:
            # Get only items from this supplier
            supplier_items = []
            for idx, item in enumerate(entry['items']):
                if item['supplier_id'] == supplier_id:
                    # Mark if already returned
                    already_returned = (entry['id'], idx) in returned_items
                    supplier_items.append({
                        **item,
                        "item_index": idx,
                        "already_returned": already_returned  # NEW: Flag to prevent duplicate returns
                    })

            if supplier_items:
                result.append({
                    "id": entry['id'],
                    "entry_date": entry['entry_date'],
                    "items": supplier_items,
                    "voucher_images": entry.get('voucher_images', []),
                    "notes": entry.get('notes')
                })

        return {"entries": result, "total": len(result)}

    except Exception as e:
        logging.error(f"Error fetching supplier entries: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch supplier entries: {str(e)}")


@router.get("/supplier-returns/{return_id}/pdf")
async def generate_return_pdf(
    return_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Generate PDF voucher for a supplier return.
    Similar to settlement PDF but for item returns.
    Uses thread pool to avoid blocking the event loop.
    NEW: QR code for delivery confirmation tracking.
    """
    try:
        from app.services.pdf_generator import generate_supplier_return_pdf
        from fastapi.concurrency import run_in_threadpool
        from datetime import datetime

        # Exclude soft-deleted returns from PDF regeneration.
        supplier_return = await database.db.supplier_returns.find_one({"id": return_id, "deleted_at": None})
        if not supplier_return:
            raise HTTPException(status_code=404, detail="Supplier return not found")

        supplier = await database.db.suppliers.find_one({"id": supplier_return['supplier_id']})
        if not supplier:
            raise HTTPException(status_code=404, detail="Supplier not found")

        entry = await database.db.jewellery_entries.find_one({"id": supplier_return['entry_id']})

        # Get existing delivery token or generate new one
        delivery_token = supplier_return.get('delivery_token')

        # Generate PDF with QR code
        pdf_bytes, delivery_token = await run_in_threadpool(
            generate_supplier_return_pdf, supplier_return, supplier, entry, delivery_token
        )

        # Save delivery token to database if not already saved
        if not supplier_return.get('delivery_token'):
            from app.services.pdf_generator import delivery_token_expiry_iso
            await database.db.supplier_returns.update_one(
                {"id": return_id},
                {"$set": {
                    "delivery_token": delivery_token,
                    "delivery_status": "pending",
                    "token_expiry": delivery_token_expiry_iso(),
                    "voucher_generated_at": get_ist_now_isoformat()
                }}
            )
            logging.info(f"Saved delivery token for supplier return {return_id}")

        from fastapi.responses import Response
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"inline; filename=supplier_return_{return_id[-6:]}.pdf"
            }
        )

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error generating return PDF: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to generate PDF: {str(e)}")
