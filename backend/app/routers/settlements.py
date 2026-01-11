"""
Settlements API Routes
Supplier settlement tracking and ledger management
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from typing import Union
import logging
import os
from app.utils.image_utils import extract_r2_key_from_url  # 🚨 P0 FIX: Proper URL parsing for security

# Import dependencies from app/
from app import database
from app.models.settlement import Settlement, SettlementCreate
from app.models.approval import PendingApproval, ApprovalResponse
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import get_current_user, require_role
from app.services.cache_service import invalidate_cache
from app.services.r2_service import get_r2_client
from app.config import Config

# Import rate limiter from main server
from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)

router = APIRouter()

# R2 Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')


@router.post("/settlements", response_model=Union[Settlement, ApprovalResponse])
@limiter.limit("30/minute")  # Rate limit settlements to prevent abuse
async def create_settlement(
    request: Request,
    settlement: SettlementCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    try:
        settlement_obj = Settlement(**settlement.dict())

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
        if current_user.get("requires_approval", True) and current_user["role"] != "admin":
            approval = PendingApproval(
                type="settlement",
                data=settlement_obj.dict(),
                submitted_by=current_user["username"],
                submitted_by_name=current_user["full_name"]
            )
            await database.db.pending_approvals.insert_one(approval.dict())
            return ApprovalResponse(message="Settlement submitted for admin approval", approval_id=approval.id)

        # Admin can create directly
        settlement_dict = settlement_obj.dict()
        # Set creator information for audit trail
        settlement_dict["created_by"] = current_user["username"]
        settlement_dict["created_by_name"] = current_user["full_name"]
        await database.db.settlements.insert_one(settlement_dict)

        # Invalidate ledger cache for this supplier
        await invalidate_cache(f"ledger:supplier:{settlement_obj.supplier_id}")
        await invalidate_cache("ledger:*")  # Also invalidate general ledger cache

        return settlement_obj
    except HTTPException:
        raise
    except ValueError as e:
        # Pydantic validation errors
        logging.error(f"Validation error creating settlement: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Error creating settlement: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to create settlement: {str(e)}")

@router.get("/settlements")
async def get_settlements(
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get all settlements with pagination"""
    result = await paginate_results(
        collection=database.db.settlements,
        query={},
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Transform to Settlement models
    result["items"] = [Settlement(**s).dict() for s in result["items"]]
    return result

@router.get("/settlements/supplier/{supplier_id}")
async def get_supplier_settlements(
    supplier_id: str,
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get settlements for a specific supplier with pagination"""
    result = await paginate_results(
        collection=database.db.settlements,
        query={"supplier_id": supplier_id},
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
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        result = await database.db.settlements.find_one({"id": settlement_id})
        if not result:
            raise HTTPException(status_code=404, detail="Settlement not found")

        settlement_obj = Settlement(**settlement.dict())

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
        new_updated_at = get_ist_now_isoformat()
        update_data['updated_at'] = new_updated_at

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
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Delete settlement, its images from R2, and invalidate related cache"""
    # Get settlement first to access supplier_id and images
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    # Delete from database
    result = await database.db.settlements.delete_one({"id": settlement_id})
    if result.deleted_count == 0:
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
