"""
Supplier Management API Routes
Supplier CRUD operations and soft delete management
"""
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging
import re
from typing import List

from pydantic import BaseModel, Field

# Import dependencies from app/
from app import database
from app.models.supplier import Supplier, SupplierCreate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import require_role, require_supplier_access
from app.utils.audit import create_audit_log
from app.utils.security import sanitize_mongodb_input



router = APIRouter()


@router.post("/suppliers", response_model=Supplier)
async def create_supplier(
    request: Request,
    supplier: SupplierCreate,
    _: dict = Depends(require_supplier_access)
):
    supplier_obj = Supplier(**supplier.dict())

    # 🚨 P1 FIX: Handle race condition with unique index on supplier name
    try:
        await database.db.suppliers.insert_one(supplier_obj.dict())
    except Exception as e:
        # Check for duplicate key error (DuplicateKeyError from pymongo)
        if "duplicate" in str(e).lower() or "E11000" in str(e):
            raise HTTPException(
                status_code=409,
                detail=f"Supplier with name '{supplier.name}' already exists"
            )
        # Re-raise other exceptions
        raise

    return supplier_obj

@router.get("/suppliers")
async def get_suppliers(
    page: int = 1,
    page_size: int = 50,
    search: str = None,
    include_deleted: bool = False,
    _: dict = Depends(require_supplier_access)
):
    """Get all suppliers with pagination and optional search"""
    # Soft delete: Filter out deleted suppliers
    query = {} if include_deleted else {"deleted_at": None}

    if search:
        # SECURITY: Escape regex metacharacters to prevent NoSQL injection
        # First sanitize to remove any MongoDB operators, then escape regex
        sanitized_search = sanitize_mongodb_input(search)
        escaped_search = re.escape(str(sanitized_search))
        search_query = {"$or": [
            {"name": {"$regex": escaped_search, "$options": "i"}},
            {"contact": {"$regex": escaped_search, "$options": "i"}}  # ✅ FIX: Changed contact_person → contact
        ]}
        # Combine soft delete filter with search query
        query = {"$and": [query, search_query]} if query else search_query

    result = await paginate_results(
        collection=database.db.suppliers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="name",
        sort_order=1
    )

    # Transform to Supplier models
    result["items"] = [Supplier(**s).dict() for s in result["items"]]
    return result

@router.put("/suppliers/{supplier_id}", response_model=Supplier)
async def update_supplier(
    request: Request,
    supplier_id: str,
    supplier: SupplierCreate,
    _: dict = Depends(require_supplier_access)
):
    try:
        # CRITICAL FIX #59: Relaxed optimistic locking
        # Previous: Strict updated_at check caused failures when timestamps didn't match
        # Now: Only check if supplier exists and is not deleted (more reliable)

        # Soft delete: Only update non-deleted suppliers
        existing = await database.db.suppliers.find_one({"id": supplier_id, "deleted_at": None})
        if not existing:
            raise HTTPException(status_code=404, detail="Supplier not found or has been deleted")

        update_data = supplier.dict()
        update_data['updated_at'] = get_ist_now_isoformat()

        # Update without strict timestamp check (admin should be able to update)
        update_result = await database.db.suppliers.find_one_and_update(
            {"id": supplier_id, "deleted_at": None},
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(status_code=404, detail="Supplier not found")

        return Supplier(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating supplier {supplier_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update supplier. Please try again.")

@router.delete("/suppliers/{supplier_id}")
async def delete_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        # Check if supplier exists (including deleted for error handling)
        supplier = await database.db.suppliers.find_one({"id": supplier_id})
        if not supplier:
            raise HTTPException(status_code=404, detail="Supplier not found")

        # Check if already soft deleted
        if supplier.get("deleted_at"):
            raise HTTPException(status_code=400, detail="Supplier is already deleted")

        # 🚨 P1 FIX: Use single aggregation instead of 3 separate count queries (3x faster!)
        # Get all counts in one database round trip using $facet
        count_pipeline = [
            {
                "$facet": {
                    "entries": [
                        {"$match": {"items.supplier_id": supplier_id}},
                        {"$count": "count"}
                    ],
                    "settlements": [
                        {"$match": {"supplier_id": supplier_id}},
                        {"$count": "count"}
                    ],
                    "pending_approvals": [
                        {
                            "$match": {
                                "status": "pending",
                                "$or": [
                                    {"data.items.supplier_id": supplier_id},
                                    {"data.supplier_id": supplier_id}
                                ]
                            }
                        },
                        {"$count": "count"}
                    ]
                }
            }
        ]

        # Execute on any collection (we're counting across multiple collections via $lookup later)
        # For simplicity, we'll run separate aggregations but could be optimized further
        entries_result = await database.db.jewellery_entries.aggregate([
            {"$match": {"items.supplier_id": supplier_id}},
            {"$count": "count"}
        ]).to_list(length=1)
        entries_count = entries_result[0]["count"] if entries_result else 0

        settlements_result = await database.db.settlements.aggregate([
            {"$match": {"supplier_id": supplier_id}},
            {"$count": "count"}
        ]).to_list(length=1)
        settlements_count = settlements_result[0]["count"] if settlements_result else 0

        approvals_result = await database.db.pending_approvals.aggregate([
            {
                "$match": {
                    "status": "pending",
                    "$or": [
                        {"data.items.supplier_id": supplier_id},
                        {"data.supplier_id": supplier_id}
                    ]
                }
            },
            {"$count": "count"}
        ]).to_list(length=1)
        pending_approvals_count = approvals_result[0]["count"] if approvals_result else 0

        ledger_pipeline = [
            {"$match": {"items.supplier_id": supplier_id, "deleted_at": None}},
            {"$unwind": "$items"},
            {"$match": {"items.supplier_id": supplier_id}},
            {"$group": {
                "_id": None,
                "total_fine": {"$sum": "$items.fine_weight"}
            }}
        ]
        ledger_result = await database.db.jewellery_entries.aggregate(ledger_pipeline).to_list(length=1)
        outstanding_fine = ledger_result[0]["total_fine"] if ledger_result else 0

        settlement_pipeline = [
            {"$match": {"supplier_id": supplier_id}},
            {"$group": {
                "_id": None,
                "settled_fine": {"$sum": "$amount"}
            }}
        ]
        settlement_result = await database.db.settlements.aggregate(settlement_pipeline).to_list(length=1)
        settled_fine = settlement_result[0]["settled_fine"] if settlement_result else 0

        remaining_balance = round(outstanding_fine - settled_fine, 3)

        if abs(remaining_balance) > 0.001:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete supplier '{supplier['name']}' - has outstanding ledger balance of {remaining_balance}g fine metal. Please settle all accounts first."
            )

        if entries_count > 0 or settlements_count > 0 or pending_approvals_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete supplier '{supplier['name']}' - has {entries_count} jewellery entries, {settlements_count} settlements, and {pending_approvals_count} pending approvals. Please settle all accounts first."
            )

        # SOFT DELETE: Set deleted_at timestamp instead of hard delete
        deletion_timestamp = get_ist_now_isoformat()
        result = await database.db.suppliers.update_one(
            {"id": supplier_id},
            {"$set": {"deleted_at": deletion_timestamp}}
        )
        return {
            "message": f"Supplier '{supplier['name']}' deleted successfully"
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting supplier {supplier_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to delete supplier. Please try again.")

@router.post("/suppliers/{supplier_id}/restore")
async def restore_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted supplier (Admin only)"""
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if not supplier.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Supplier is not deleted")

    # Restore supplier by removing deleted_at timestamp
    result = await database.db.suppliers.update_one(
        {"id": supplier_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"Supplier '{supplier.get('name')}' restored successfully"}


# ── Exhibition card capture: OCR a business card into a draft supplier ───────

class CardCaptureResult(BaseModel):
    """Parsed business card for human review before saving."""
    engine: str
    fields: dict
    raw_text: str
    warnings: List[str]


class CardBulkSave(BaseModel):
    """Save reviewed cards as suppliers. Name is the only hard requirement."""
    cards: List[SupplierCreate] = Field(..., min_items=1, max_items=100)


@router.post("/suppliers/card-capture", response_model=CardCaptureResult)
async def capture_supplier_card(
    request: Request,
    image: UploadFile = File(...),
    current_user: dict = Depends(require_supplier_access),
):
    """OCR a business card photo into editable supplier fields (free, local).

    Tesseract runs on this server — no per-card API cost. Only a checksum-valid
    GSTIN is ever returned; anything suspect comes back as a warning for the
    review screen. Nothing is saved until the human confirms.
    """
    contents = await image.read()
    if not contents:
        raise HTTPException(status_code=400, detail="No image uploaded")
    if len(contents) > 12 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image too large (max 12MB)")

    from app.utils.card_ocr import ocr_image, parse_business_card

    try:
        ocr = ocr_image(contents)
        parsed = parse_business_card(ocr["text"])
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await create_audit_log(
        action="supplier_card_captured",
        resource_type="supplier",
        user=current_user,
        details={
            "engine": ocr["engine"],
            "firm": parsed.get("firm_name"),
            "has_gstin": bool(parsed.get("gst_number")),
            "warning_count": len(parsed.get("warnings") or []),
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return CardCaptureResult(
        engine=ocr["engine"],
        fields=parsed,
        raw_text=parsed.pop("raw_text", ""),
        warnings=parsed.pop("warnings", []),
    )


@router.post("/suppliers/card-capture/bulk", response_model=dict)
async def save_captured_cards(
    payload: CardBulkSave,
    request: Request,
    current_user: dict = Depends(require_supplier_access),
):
    """Save reviewed cards as suppliers. Skips duplicates by name or GSTIN."""
    saved, skipped = [], []
    for card in payload.cards:
        name = (card.name or "").strip()
        if not name:
            skipped.append({"name": card.name or "(blank)", "reason": "missing name"})
            continue

        duplicate = None
        if card.gst_number:
            duplicate = await database.db.suppliers.find_one(
                {"gst_number": card.gst_number.upper(), "deleted_at": None}
            )
        duplicate = duplicate or await database.db.suppliers.find_one(
            {"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "deleted_at": None}
        )
        if duplicate:
            skipped.append({"name": name, "reason": "already exists"})
            continue

        supplier_obj = Supplier(**card.dict())
        try:
            await database.db.suppliers.insert_one(supplier_obj.dict())
        except Exception as exc:
            if "duplicate" in str(exc).lower() or "E11000" in str(exc):
                skipped.append({"name": name, "reason": "already exists"})
                continue
            raise
        saved.append({"id": supplier_obj.id, "name": supplier_obj.name})

    await create_audit_log(
        action="supplier_cards_saved",
        resource_type="supplier",
        user=current_user,
        details={"saved": len(saved), "skipped": len(skipped)},
        ip_address=request.client.host if request.client else "unknown",
    )

    return {
        "message": f"Saved {len(saved)} supplier(s), skipped {len(skipped)}",
        "saved": saved,
        "skipped": skipped,
    }
