"""
Digital Delivery Challan Router
CGST Rule 55-compliant delivery challans for goods movement.
Handles creation, listing, PDF download, delivery confirmation,
and job-work return reconciliation.
"""
import logging
import uuid
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool

from app import database
from app.dependencies import get_current_user, require_role, verify_firm_access
from app.models.challan import (
    DigitalChallan, DigitalChallanCreate, ChallanClose, PURITY_HSN_MAP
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

router = APIRouter(prefix="/challans", tags=["Delivery Challan"])

IST = ZoneInfo("Asia/Kolkata")


# ── Counter helper ────────────────────────────────────────────────────────────

async def _next_challan_number(firm_id: str = "NJ") -> str:
    """Atomically generate the next NJ/DC/{year}/{seq:03d} challan number."""
    year = datetime.now(IST).year
    counter_key = f"challan_number_{year}_{firm_id}"
    counter = await database.db.counters.find_one_and_update(
        {"_id": counter_key},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    seq = counter["sequence_value"]
    # Firm-correct prefix: NJ → "NJ/DC/...", IE1 → "IE1/DC/...". The counter above
    # is already per-firm (counter_key includes firm_id), so sequences never
    # collide. Previously hardcoded "NJ" mislabeled IE1 challans as NJ.
    return f"{firm_id}/DC/{year}/{seq:03d}"


# ── Create ────────────────────────────────────────────────────────────────────

@router.post("", status_code=201)
async def create_challan(
    request: Request,
    payload: DigitalChallanCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Create a new delivery challan (CGST Rule 55 compliant)."""
    # Defense-in-depth: validate the firm_id in the body against the IE1
    # token. Middleware already gates ?firm_id=IE1 URLs, but the firm_id
    # in the POST body needs its own check so a NJ-authenticated user
    # cannot pollute the IE1 firm's challan series.
    payload_firm = payload.firm_id or "NJ"
    payload_firm = verify_firm_access(payload_firm, request)

    # Auto-derive HSN for each item based on purity
    items = []
    for item in payload.items:
        item_dict = item.model_dump()
        if not item_dict.get("hsn") or item_dict["hsn"] == "7114":
            item_dict["hsn"] = PURITY_HSN_MAP.get(
                item_dict.get("purity", ""), "7113"
            )
        items.append(item_dict)

    challan_number = await _next_challan_number(payload_firm)

    challan = DigitalChallan(
        challan_number=challan_number,
        consignee_name=payload.consignee_name,
        consignee_gstin=payload.consignee_gstin,
        consignee_address=payload.consignee_address,
        consignee_contact=payload.consignee_contact,
        supplier_id=payload.supplier_id,
        items=items,
        purpose=payload.purpose,
        purpose_detail=payload.purpose_detail,
        vehicle_number=payload.vehicle_number,
        driver_name=payload.driver_name,
        driver_id=payload.driver_id,
        transporter_gstin=payload.transporter_gstin,
        security_seal=payload.security_seal,
        place_of_supply=payload.place_of_supply,
        expected_return_date=payload.expected_return_date,
        issue_latitude=payload.issue_latitude,
        issue_longitude=payload.issue_longitude,
        issue_location_captured_at=get_ist_now_isoformat() if payload.issue_latitude else None,
        firm_id=payload_firm,
        created_by=current_user.get("username", ""),
    )

    await database.db.challans.insert_one(challan.model_dump())
    await create_audit_log(
        action="create", resource_type="challan",
        resource_id=challan.id, user=current_user,
        details={"challan_number": challan_number, "consignee": payload.consignee_name, "purpose": payload.purpose},
        ip_address=request.client.host if request.client else None,
    )
    return sanitize_doc(challan.model_dump())


# ── List ──────────────────────────────────────────────────────────────────────

@router.get("")
async def list_challans(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    search: Optional[str] = None,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """List challans with pagination and optional filters."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    base_clauses = [
        {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
        _firm_match_clause(firm_id),
    ]
    if status:
        base_clauses.append({"status": status})
    if search:
        import re
        safe = re.escape(search.strip())
        base_clauses.append({"$or": [
            {"challan_number": {"$regex": safe, "$options": "i"}},
            {"consignee_name": {"$regex": safe, "$options": "i"}},
        ]})
    query: dict = {"$and": base_clauses}

    total = await database.db.challans.count_documents(query)
    skip = (page - 1) * page_size
    cursor = database.db.challans.find(query).sort("created_at", -1).skip(skip).limit(page_size)
    items = []
    async for doc in cursor:
        items.append(sanitize_doc(doc))

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, -(-total // page_size)),  # ceiling division
    }


# ── Firm-isolation helper ─────────────────────────────────────────────────────

def _firm_match_clause(firm_id: str) -> dict:
    """Mongo clause that matches a doc belonging to the given firm.
    For NJ: also matches legacy docs with firm_id absent/null."""
    if firm_id == "IE1":
        return {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    return {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


# ── Get one ───────────────────────────────────────────────────────────────────

@router.get("/{challan_id}")
async def get_challan(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    doc = await database.db.challans.find_one({
        "id": challan_id,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    })
    if not doc:
        raise HTTPException(404, "Challan not found")
    return sanitize_doc(doc)


# ── Update (status / logistics) ───────────────────────────────────────────────

@router.put("/{challan_id}")
async def update_challan(
    challan_id: str,
    updates: dict,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    allowed = {
        "status", "vehicle_number", "driver_name", "driver_id",
        "transporter_gstin", "security_seal", "expected_return_date",
        "purpose_detail", "consignee_contact",
    }
    clean = {k: v for k, v in updates.items() if k in allowed}
    if not clean:
        raise HTTPException(400, "No updatable fields provided")
    clean["updated_at"] = get_ist_now_isoformat()
    result = await database.db.challans.find_one_and_update(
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
        raise HTTPException(404, "Challan not found")
    return sanitize_doc(result)


# ── Soft delete ───────────────────────────────────────────────────────────────

@router.delete("/{challan_id}")
async def delete_challan(
    challan_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    firm_id = verify_firm_access(firm_id or "NJ", request)
    result = await database.db.challans.find_one_and_update(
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
        raise HTTPException(404, "Challan not found")
    await create_audit_log(
        action="delete", resource_type="challan",
        resource_id=challan_id, user=current_user,
        details={"challan_number": result.get("challan_number")},
    )
    return {"message": "Challan deleted"}


# ── PDF Download (generates 3-copy PDF) ─────────────────────────────────────

@router.get("/{challan_id}/pdf")
async def download_challan_pdf(
    request: Request,
    challan_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Generate and download the 3-copy (Original/Duplicate/Triplicate) challan PDF."""
    from fastapi.responses import Response
    from app.services.pdf_generator import generate_challan_pdf
    from app.config import Config

    firm_id = verify_firm_access(firm_id or "NJ", request)
    doc = await database.db.challans.find_one({
        "id": challan_id,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    })
    if not doc:
        raise HTTPException(404, "Challan not found")

    # Generate delivery token on first PDF download (same pattern as settlements).
    # Atomic: if two parallel PDF requests race, only the first write succeeds;
    # the second falls back to reading the now-set token. Prevents two PDFs
    # being issued with different tokens that don't match the persisted one.
    from app.services.pdf_generator import generate_delivery_token, delivery_token_expiry_iso
    delivery_token = doc.get("delivery_token")
    if not delivery_token:
        new_token = generate_delivery_token()
        updated = await database.db.challans.find_one_and_update(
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
                "updated_at": get_ist_now_isoformat(),
            }},
            return_document=True,
        )
        if updated:
            delivery_token = updated.get("delivery_token") or new_token
        else:
            # Race lost — another request set the token first; re-read it
            refreshed = await database.db.challans.find_one(
                {"id": challan_id}, {"delivery_token": 1}
            )
            delivery_token = (refreshed or {}).get("delivery_token") or new_token
        doc["delivery_token"] = delivery_token

    # Build QR URL pointing to delivery confirmation
    base_url = getattr(Config, "DELIVERY_BASE_URL", "https://nj.zexus.co")
    qr_url = f"{base_url}/api/delivery/challan/{delivery_token}"

    pdf_bytes = await run_in_threadpool(generate_challan_pdf, doc, qr_url)

    challan_num = doc.get("challan_number", challan_id[-8:]).replace("/", "_")
    consignee = "".join(
        c for c in (doc.get("consignee_name") or "")[:18]
        if c.isalnum() or c in " _"
    ).strip().replace(" ", "_") or "challan"

    filename = f"{challan_num}_{consignee}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={filename}"},
    )


# ── Close / Reconcile ────────────────────────────────────────────────────────

@router.put("/{challan_id}/close")
async def close_challan(
    challan_id: str,
    payload: ChallanClose,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Mark challan as closed after goods are returned. Records weight reconciliation."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    doc = await database.db.challans.find_one({
        "id": challan_id,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    })
    if not doc:
        raise HTTPException(404, "Challan not found")
    if doc.get("status") == "closed":
        raise HTTPException(400, "Challan is already closed")

    update = {
        "status": "closed",
        "return_date": payload.return_date,
        "return_notes": payload.return_notes,
        "items_returned": [r.model_dump() for r in payload.items_returned],
        "updated_at": get_ist_now_isoformat(),
    }
    result = await database.db.challans.find_one_and_update(
        {"id": challan_id},
        {"$set": update},
        return_document=True,
    )
    await create_audit_log(
        action="close", resource_type="challan",
        resource_id=challan_id, user=current_user,
        details={
            "challan_number": doc.get("challan_number"),
            "return_date": payload.return_date,
            "items_returned_count": len(payload.items_returned),
        },
    )
    return sanitize_doc(result)


# ── Stats ─────────────────────────────────────────────────────────────────────

@router.get("/stats/summary")
async def challan_stats(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Quick stats for the challan list header."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    base = {
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _firm_match_clause(firm_id),
        ],
    }
    total = await database.db.challans.count_documents(base)
    open_count = await database.db.challans.count_documents({**base, "status": "open"})
    dispatched = await database.db.challans.count_documents({**base, "status": "dispatched"})
    closed = await database.db.challans.count_documents({**base, "status": {"$in": ["received", "closed"]}})
    return {"total": total, "open": open_count, "dispatched": dispatched, "closed": closed}
