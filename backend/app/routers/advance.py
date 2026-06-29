"""
Advance Money Router
Track advance payments from customers, usage against invoices, and receipt generation.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from typing import Optional
import io

from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.advance import AdvanceEntry, AdvanceCreate, AdvanceStatus
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.audit import create_audit_log


class UseAdvanceRequest(BaseModel):
    invoice_id: str = Field(..., min_length=1)
    amount_used: float = Field(..., gt=0)
    # firm_id scopes advance lookup — NJ advance cannot be used for IE1 invoices
    firm_id: Optional[str] = "NJ"

router = APIRouter(tags=["Advances"])


from app.utils.doc_utils import sanitize_doc


# ── Create Advance Entry ─────────────────────────────────────────────────────

@router.post("/advances")
async def create_advance(
    data: AdvanceCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new advance payment entry.

    Supports optional `idempotency_key` to prevent duplicate inserts on network
    retry — if the same key was used in the last 24h, returns the existing record.
    """
    # Idempotency check — protect against double-tap / network retry
    if data.idempotency_key:
        existing = await database.db.advances.find_one({"idempotency_key": data.idempotency_key})
        if existing:
            return sanitize_doc(existing)

    entry = AdvanceEntry(
        customer_id=data.customer_id,
        customer_name=data.customer_name,
        amount=data.amount,
        payment_method=data.payment_method,
        reference_number=data.reference_number,
        notes=data.notes,
        remaining_amount=data.amount,  # initially full amount is remaining
        idempotency_key=data.idempotency_key,
        firm_id=data.firm_id or "NJ",
        created_by=str(current_user.get("_id", current_user.get("id", ""))),
        created_at=get_ist_now_isoformat(),
        updated_at=get_ist_now_isoformat(),
    )
    entry_dict = entry.model_dump()
    try:
        await database.db.advances.insert_one(entry_dict)
    except Exception as e:
        # If the unique idempotency index rejects a concurrent double-tap, return
        # the advance that won the race (idempotent replay) instead of a 500.
        from pymongo.errors import DuplicateKeyError
        if isinstance(e, DuplicateKeyError) and data.idempotency_key:
            existing = await database.db.advances.find_one({"idempotency_key": data.idempotency_key})
            if existing:
                return sanitize_doc(existing)
        raise
    await create_audit_log(
        action="create",
        resource_type="advance",
        resource_id=entry_dict.get("id"),
        user=current_user,
        details={
            "customer_id": entry_dict.get("customer_id"),
            "customer_name": entry_dict.get("customer_name"),
            "amount": entry_dict.get("amount"),
            "payment_method": str(entry_dict.get("payment_method")),
            "reference_number": entry_dict.get("reference_number"),
        },
    )
    return sanitize_doc(entry_dict)


# ── List Advances ────────────────────────────────────────────────────────────

@router.get("/advances")
async def list_advances(
    customer_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    firm_id: Optional[str] = Query("NJ"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """List all advances, optionally filtered by customer_id, status, or firm_id"""
    conditions: list = [
        {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
    ]
    if customer_id:
        conditions.append({"customer_id": customer_id})
    if status:
        conditions.append({"status": status})
    # Firm filter: NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        conditions.append({"firm_id": firm_id})
    else:
        conditions.append({"$or": [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]})
    query: dict = {"$and": conditions}

    skip = (page - 1) * page_size
    results = []
    async for doc in database.db.advances.find(query).sort("created_at", -1).skip(skip).limit(page_size):
        results.append(sanitize_doc(doc))
    total = await database.db.advances.count_documents(query)
    return {"items": results, "total": total, "page": page, "page_size": page_size}


# ── Get Advances for a Customer ──────────────────────────────────────────────
# IMPORTANT: This route MUST come BEFORE /advances/{id} to avoid route conflict

@router.get("/advances/customer/{customer_id}")
async def get_customer_advances(
    customer_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(get_current_user),
):
    """Get all advance entries for a specific customer, scoped to a firm.

    CRITICAL: Only returns advances belonging to the requested firm.
    An NJ advance must never appear when billing under IE1.
    """
    # Build firm-scoped query
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }
    query = {"customer_id": customer_id, **firm_filter}
    results = []
    async for doc in database.db.advances.find(query).sort("created_at", -1).limit(200):
        results.append(sanitize_doc(doc))
    return results


# ── Get Single Advance ───────────────────────────────────────────────────────

@router.get("/advances/{advance_id}")
async def get_advance(
    advance_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(get_current_user),
):
    """Get a single advance by ID.

    FIRM SEPARATION: firm_id filter prevents NJ user from reading an IE1 advance by UUID.
    """
    # Build firm filter — NJ includes legacy records with no firm_id
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }
    doc = await database.db.advances.find_one({"id": advance_id, **firm_filter})
    if not doc:
        raise HTTPException(status_code=404, detail="Advance not found")
    return sanitize_doc(doc)


# ── Use Advance Against Invoice ──────────────────────────────────────────────

@router.put("/advances/{advance_id}/use")
async def use_advance(
    advance_id: str,
    body: UseAdvanceRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Mark advance as used against an invoice.

    Uses atomic MongoDB conditional update to prevent double-spend race condition.
    The update only succeeds if remaining_amount >= amount_used at DB level.
    """
    invoice_id = body.invoice_id
    amount_used = body.amount_used
    firm_id = body.firm_id or "NJ"

    # Build firm filter for the atomic match — prevents NJ advance being consumed by IE1
    if firm_id != "NJ":
        firm_match: dict = {"firm_id": firm_id}
    else:
        firm_match = {
            "$or": [
                {"firm_id": "NJ"},
                {"firm_id": None},
                {"firm_id": {"$exists": False}},
            ]
        }

    # Atomic conditional update: only succeeds if advance is active AND has enough remaining
    # AND belongs to the same firm. Prevents TOCTOU race + cross-firm misuse.
    result = await database.db.advances.find_one_and_update(
        {
            "id": advance_id,
            "status": AdvanceStatus.ACTIVE.value,
            "remaining_amount": {"$gte": amount_used},
            **firm_match,
        },
        {
            "$inc": {
                "used_amount": amount_used,
                "remaining_amount": -amount_used,
            },
            "$set": {"updated_at": get_ist_now_isoformat()},
            "$addToSet": {"used_in_invoices": invoice_id},
        },
        return_document=True,  # return the updated document
    )

    if not result:
        # Distinguish between not found, not active, firm mismatch, and insufficient funds
        advance = await database.db.advances.find_one({"id": advance_id})
        if not advance:
            raise HTTPException(status_code=404, detail="Advance not found")
        if advance.get("status") != AdvanceStatus.ACTIVE.value:
            raise HTTPException(status_code=400, detail="Advance is not active")
        # Firm mismatch check — cross-firm advance usage is blocked
        adv_firm = advance.get("firm_id") or "NJ"
        req_firm = firm_id or "NJ"
        if adv_firm != req_firm:
            raise HTTPException(
                status_code=400,
                detail=f"Advance belongs to firm '{adv_firm}', cannot be used for firm '{req_firm}'"
            )
        remaining = advance.get("remaining_amount", 0)
        raise HTTPException(
            status_code=400,
            detail=f"Cannot use {amount_used}, only {remaining} remaining"
        )

    # If remaining hit 0, mark as Used
    if result.get("remaining_amount", 0) <= 0:
        await database.db.advances.update_one(
            {"id": advance_id, "remaining_amount": {"$lte": 0}},
            {"$set": {"status": AdvanceStatus.USED.value}}
        )
        result["status"] = AdvanceStatus.USED.value

    await create_audit_log(
        action="use",
        resource_type="advance",
        resource_id=advance_id,
        user=current_user,
        details={"invoice_id": invoice_id, "amount_used": amount_used, "remaining": result.get("remaining_amount", 0)},
    )
    return sanitize_doc(result)


# ── Receipt PDF ──────────────────────────────────────────────────────────────

@router.get("/advances/{advance_id}/receipt")
async def advance_receipt_pdf(
    advance_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    """Generate a simple A5 receipt PDF for an advance payment"""
    firm_id = request.query_params.get("firm_id", "NJ")
    if firm_id and firm_id != "NJ":
        firm_filter: dict = {"firm_id": firm_id}
    else:
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    advance = await database.db.advances.find_one({"id": advance_id, **firm_filter})
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")

    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.pagesizes import A5
    from reportlab.lib import colors as rl_colors

    buffer = io.BytesIO()
    width, height = A5
    c = rl_canvas.Canvas(buffer, pagesize=A5)
    c.setTitle("Advance Receipt - Navrang Jewellers")

    margin = 36
    pw = width - 2 * margin

    # ── Emerald header bar ──
    c.setFillColor(rl_colors.HexColor("#047857"))
    c.rect(0, height - 70, width, 70, fill=True, stroke=False)

    c.setFillColor(rl_colors.white)
    c.setFont("Helvetica-Bold", 18)
    c.drawCentredString(width / 2, height - 35, "NAVRANG JEWELLERS")
    c.setFont("Helvetica", 8)
    c.drawCentredString(width / 2, height - 50, "Opp. Commercial Co-op Bank, Choksi Bazar, Junagadh - 362001")
    c.setFont("Helvetica", 7)
    c.drawCentredString(width / 2, height - 60, "Ph: +91-9429420243 / +91-9898235406")

    y = height - 95

    # ── Title ──
    c.setFillColor(rl_colors.HexColor("#047857"))
    c.setFont("Helvetica-Bold", 14)
    c.drawCentredString(width / 2, y, "ADVANCE PAYMENT RECEIPT")
    y -= 30

    # ── Details ──
    c.setFillColor(rl_colors.black)
    details = [
        ("Receipt ID", advance.get("id", "")[:8].upper()),
        ("Date", str(advance.get("created_at", ""))[:10]),
        ("Customer", advance.get("customer_name", "")),
        ("Amount", f"Rs. {advance.get('amount', 0):,.2f}"),
        ("Payment Method", advance.get("payment_method", "")),
    ]
    if advance.get("reference_number"):
        details.append(("Reference", advance["reference_number"]))
    if advance.get("notes"):
        details.append(("Notes", advance["notes"]))
    details.append(("Status", advance.get("status", "")))

    for label, value in details:
        c.setFont("Helvetica-Bold", 10)
        c.drawString(margin, y, f"{label}:")
        c.setFont("Helvetica", 10)
        c.drawString(margin + 120, y, str(value))
        y -= 18

    y -= 20

    # ── Divider ──
    c.setStrokeColor(rl_colors.HexColor("#047857"))
    c.setLineWidth(0.5)
    c.line(margin, y, margin + pw, y)
    y -= 25

    # ── Footer ──
    c.setFont("Helvetica", 8)
    c.setFillColor(rl_colors.gray)
    c.drawCentredString(width / 2, y, "This is a computer-generated receipt and does not require a signature.")
    y -= 12
    c.drawCentredString(width / 2, y, "Thank you for your trust in Navrang Jewellers.")

    c.showPage()
    c.save()
    buffer.seek(0)
    pdf_bytes = buffer.read()

    filename = f"Advance_Receipt_{advance.get('id', 'receipt')[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
