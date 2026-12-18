"""
Bring Back Challan Router
Tracks jewelry being brought FROM suppliers TO Navrang Jewellers.
Provides delivery documentation for insurance and government compliance.
"""
import logging
import uuid
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from app import database
from app.dependencies import get_current_user, require_role, verify_firm_access
from app.models.bring_back_challan import (
    BringBackChallan, BringBackChallanCreate
)
from app.models.user import UserRole
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc

from slowapi import Limiter
from slowapi.util import get_remote_address

def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

router = APIRouter(prefix="/bring-back-challans", tags=["Bring Back Challan"])

IST = ZoneInfo("Asia/Kolkata")


# ── Counter helper ────────────────────────────────────────────────────────────

async def _next_challan_number(firm_id: str = "NJ") -> str:
    """Atomically generate the next BB/{firm_id}/{year}/{seq:03d} challan number."""
    year = datetime.now(IST).year
    counter_key = f"bring_back_challan_{year}_{firm_id}"
    counter = await database.db.counters.find_one_and_update(
        {"_id": counter_key},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    seq = counter["sequence_value"]
    return f"BB/{firm_id}/{year}/{seq:03d}"


# ── Firm-isolation helper ─────────────────────────────────────────────────────

def _firm_match_clause(firm_id: str) -> dict:
    """Mongo clause that matches a doc belonging to the given firm.
    For NJ: also matches legacy docs with firm_id absent/null."""
    if firm_id == "IE1":
        return {"firm_id": "IE1"}
    return {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


# ── Create ────────────────────────────────────────────────────────────────────

@router.post("", status_code=201)
async def create_bring_back_challan(
    request: Request,
    payload: BringBackChallanCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Create a new bring back challan for jewelry being brought from supplier to Navrang."""
    # Firm access validation
    payload_firm = payload.firm_id or "NJ"
    payload_firm = verify_firm_access(payload_firm, request)

    # Validate supplier exists
    supplier = await database.db.suppliers.find_one({
        "id": payload.supplier_id,
        "deleted_at": None
    })
    if not supplier:
        raise HTTPException(
            status_code=404,
            detail=f"Supplier with ID '{payload.supplier_id}' not found or has been deleted."
        )

    # Validate supplier name matches
    if payload.supplier_name != supplier['name']:
        raise HTTPException(
            status_code=400,
            detail=f"Supplier name mismatch. Expected '{supplier['name']}', got '{payload.supplier_name}'"
        )

    challan_number = await _next_challan_number(payload_firm)

    challan = BringBackChallan(
        challan_number=challan_number,
        supplier_id=payload.supplier_id,
        supplier_name=payload.supplier_name,
        supplier_address=payload.supplier_address,
        supplier_contact=payload.supplier_contact,
        supplier_gstin=payload.supplier_gstin,
        items=[item.model_dump() for item in payload.items],
        insurance_value=payload.insurance_value,
        delivery_person_name=payload.delivery_person_name,
        delivery_person_phone=payload.delivery_person_phone,
        vehicle_number=payload.vehicle_number,
        is_order=payload.is_order,
        is_paid=payload.is_paid,
        payment_amount=payload.payment_amount,
        payment_mode=payload.payment_mode,
        remarks=payload.remarks,
        expected_arrival_date=payload.expected_arrival_date,
        firm_id=payload_firm,
        created_by=current_user.get("username", ""),
        created_by_name=current_user.get("full_name", ""),
    )

    await database.db.bring_back_challans.insert_one(challan.model_dump())
    
    await create_audit_log(
        action="create", resource_type="bring_back_challan",
        resource_id=challan.id, user=current_user,
        details={
            "challan_number": challan_number,
            "supplier_name": payload.supplier_name,
            "delivery_person": payload.delivery_person_name,
            "insurance_value": float(payload.insurance_value),
            "items_count": len(payload.items)
        },
        ip_address=request.client.host if request.client else None,
    )
    
    return sanitize_doc(challan.model_dump())


# ── List ──────────────────────────────────────────────────────────────────────

@router.get("")
async def list_bring_back_challans(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    search: Optional[str] = None,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """List bring back challans with pagination and optional filters."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    base_clauses = [
        {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
        _firm_match_clause(firm_id),
    ]
    if status:
        base_clauses.append({"delivery_status": status})
    if search:
        import re
        safe = re.escape(search.strip())
        base_clauses.append({"$or": [
            {"challan_number": {"$regex": safe, "$options": "i"}},
            {"supplier_name": {"$regex": safe, "$options": "i"}},
            {"delivery_person_name": {"$regex": safe, "$options": "i"}},
        ]})
    query: dict = {"$and": base_clauses}

    total = await database.db.bring_back_challans.count_documents(query)
    skip = (page - 1) * page_size
    cursor = database.db.bring_back_challans.find(query).sort("created_at", -1).skip(skip).limit(page_size)
    items = []
    async for doc in cursor:
        items.append(sanitize_doc(doc))

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, -(-total // page_size)),
    }


# ── Stats ───────────────────────────────────────────────────────────────────────

@router.get("/stats/summary")
async def bring_back_challan_stats(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Quick stats for the bring back challan list header."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    base = {
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    }
    total = await database.db.bring_back_challans.count_documents(base)
    pending = await database.db.bring_back_challans.count_documents({"$and": base["$and"] + [{"delivery_status": "pending"}]})
    delivered = await database.db.bring_back_challans.count_documents({"$and": base["$and"] + [{"delivery_status": "delivered"}]})
    return {"total": total, "pending": pending, "delivered": delivered}


# ── Get one ───────────────────────────────────────────────────────────────────

@router.get("/{challan_id}")
async def get_bring_back_challan(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    doc = await database.db.bring_back_challans.find_one({
        "id": challan_id,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    })
    if not doc:
        raise HTTPException(404, "Bring back challan not found")
    return sanitize_doc(doc)


# ── Update ────────────────────────────────────────────────────────────────────

@router.put("/{challan_id}")
async def update_bring_back_challan(
    challan_id: str,
    updates: dict,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    # Delivery receipt status is set only by the token-gated public confirmation
    # endpoint. Staff edits must not bypass the carrier's QR proof of delivery.
    allowed = {
        "delivery_person_name", "delivery_person_phone", "vehicle_number",
        "remarks", "expected_arrival_date", "payment_amount", "payment_mode",
        "is_paid"
    }
    clean = {k: v for k, v in updates.items() if k in allowed}
    if not clean:
        raise HTTPException(400, "No updatable fields provided")
    clean["updated_at"] = get_ist_now_isoformat()
    result = await database.db.bring_back_challans.find_one_and_update(
        {
            "id": challan_id,
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                _firm_match_clause(firm_id),
            ],
        },
        {"$set": clean},
        return_document=True,
    )
    if not result:
        raise HTTPException(404, "Bring back challan not found")
    await create_audit_log(
        action="update", resource_type="bring_back_challan",
        resource_id=challan_id, user=current_user,
        details={"challan_number": result.get("challan_number"), "updated_fields": sorted(clean.keys())},
        ip_address=request.client.host if request.client else None,
    )
    return sanitize_doc(result)


# ── Soft delete ───────────────────────────────────────────────────────────────

@router.delete("/{challan_id}")
async def delete_bring_back_challan(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    result = await database.db.bring_back_challans.find_one_and_update(
        {
            "id": challan_id,
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                _firm_match_clause(firm_id),
            ],
        },
        {"$set": {"deleted_at": get_ist_now_isoformat(), "updated_at": get_ist_now_isoformat()}},
        return_document=True,
    )
    if not result:
        raise HTTPException(404, "Bring back challan not found")
    await create_audit_log(
        action="delete", resource_type="bring_back_challan",
        resource_id=challan_id, user=current_user,
        details={"challan_number": result.get("challan_number")},
    )
    return {"message": "Bring back challan deleted"}


# ── PDF Download ──────────────────────────────────────────────────────────────

@router.get("/{challan_id}/pdf")
async def download_bring_back_challan_pdf(
    request: Request,
    challan_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Generate and download the bring back challan PDF with NJ stamp and QR code."""
    from app.services.pdf_generator import generate_bring_back_challan_pdf, generate_delivery_token, delivery_token_expiry_iso
    from app.config import Config

    firm_id = verify_firm_access(firm_id or "NJ", request)
    doc = await database.db.bring_back_challans.find_one({
        "id": challan_id,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    })
    if not doc:
        raise HTTPException(404, "Bring back challan not found")

    # Get supplier details
    supplier = await database.db.suppliers.find_one({"id": doc.get("supplier_id")})
    if not supplier:
        raise HTTPException(404, "Supplier not found")

    # Generate delivery token on first PDF download (atomic)
    delivery_token = doc.get("delivery_token")
    if not delivery_token:
        new_token = generate_delivery_token()
        updated = await database.db.bring_back_challans.find_one_and_update(
            {
                "id": challan_id,
                "$or": [
                    {"delivery_token": {"$exists": False}},
                    {"delivery_token": None},
                    {"delivery_token": ""},
                ],
                "$and": [_firm_match_clause(firm_id)],
            },
            {"$set": {
                "delivery_token": new_token,
                "delivery_status": "pending",
                "token_expiry": delivery_token_expiry_iso(),
                "pdf_generated_at": get_ist_now_isoformat(),
                "updated_at": get_ist_now_isoformat(),
            }},
            return_document=True,
        )
        if updated:
            delivery_token = updated.get("delivery_token") or new_token
        else:
            # Race lost — another request set the token first; re-read it
            refreshed = await database.db.bring_back_challans.find_one(
                {"id": challan_id}, {"delivery_token": 1}
            )
            delivery_token = (refreshed or {}).get("delivery_token") or new_token
        doc["delivery_token"] = delivery_token

    # Build QR URL pointing to delivery confirmation
    base_url = getattr(Config, "DELIVERY_BASE_URL", "https://nj.zexus.co")
    qr_url = f"{base_url}/api/delivery/bring-back-challan/{delivery_token}"

    pdf_bytes = await run_in_threadpool(generate_bring_back_challan_pdf, doc, supplier, qr_url)

    challan_num = doc.get("challan_number", challan_id[-8:]).replace("/", "_")
    supplier_name = "".join(
        c for c in (doc.get("supplier_name") or "")[:18]
        if c.isalnum() or c in " _"
    ).strip().replace(" ", "_") or "challan"

    filename = f"{challan_num}_{supplier_name}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={filename}"},
    )


# ── Admin: Mark Delivered ─────────────────────────────────────────────────────

@router.post("/{challan_id}/admin-mark-delivered")
async def admin_mark_delivered(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Admin shortcut to mark challan delivered without QR confirmation.
    Use when QR flow is not practical (damaged code, carrier unavailable, etc.)."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    
    result = await database.db.bring_back_challans.find_one_and_update(
        {
            "id": challan_id,
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                _firm_match_clause(firm_id),
            ],
        },
        {"$set": {
            "delivery_status": "delivered",
            "delivered_at": get_ist_now_isoformat(),
            "delivery_confirmed_by": current_user.get("username", ""),
            "admin_override": True,
            "updated_at": get_ist_now_isoformat(),
        }},
        return_document=True,
    )
    
    if not result:
        raise HTTPException(404, "Bring back challan not found")
    
    await create_audit_log(
        action="admin_mark_delivered",
        resource_type="bring_back_challan",
        resource_id=challan_id,
        user=current_user,
        details={
            "challan_number": result.get("challan_number"),
            "supplier_name": result.get("supplier_name"),
            "method": "admin_override"
        },
        ip_address=request.client.host if request.client else None,
    )
    
    return sanitize_doc(result)


# ── Admin: Permanent Delete ───────────────────────────────────────────────────

@router.delete("/{challan_id}/permanent")
async def permanent_delete_bring_back_challan(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Permanently delete a bring back challan from the database.
    IRREVERSIBLE. Should only be used for test data or erroneous entries.
    The challan must already be soft-deleted."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    
    # Must be soft-deleted first (safety check)
    doc = await database.db.bring_back_challans.find_one({
        "id": challan_id,
        "deleted_at": {"$ne": None},
        "$and": [_firm_match_clause(firm_id)],
    })
    
    if not doc:
        raise HTTPException(
            404,
            "Challan not found or not soft-deleted. Soft-delete first before permanent deletion."
        )
    
    challan_number = doc.get("challan_number", challan_id)
    supplier_name = doc.get("supplier_name", "")
    
    await database.db.bring_back_challans.delete_one({"id": challan_id})
    
    await create_audit_log(
        action="permanent_delete",
        resource_type="bring_back_challan",
        resource_id=challan_id,
        user=current_user,
        details={
            "challan_number": challan_number,
            "supplier_name": supplier_name,
            "warning": "IRREVERSIBLE_DELETION"
        },
        ip_address=request.client.host if request.client else None,
    )
    
    return {"message": "Bring back challan permanently deleted"}
