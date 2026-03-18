"""
Advance Money Router
Track advance payments from customers, usage against invoices, and receipt generation.
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from typing import Optional
import io

from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.advance import AdvanceEntry, AdvanceCreate, AdvanceStatus
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(tags=["Advances"])


def sanitize_doc(doc):
    """Convert MongoDB doc to JSON-safe dict (stringify _id)"""
    if doc is None:
        return None
    d = dict(doc)
    if "_id" in d:
        d["_id"] = str(d["_id"])
    return d


# ── Create Advance Entry ─────────────────────────────────────────────────────

@router.post("/advances")
async def create_advance(
    data: AdvanceCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create a new advance payment entry"""
    entry = AdvanceEntry(
        customer_id=data.customer_id,
        customer_name=data.customer_name,
        amount=data.amount,
        payment_method=data.payment_method,
        reference_number=data.reference_number,
        notes=data.notes,
        remaining_amount=data.amount,  # initially full amount is remaining
        created_by=str(current_user.get("_id", current_user.get("id", ""))),
        created_at=get_ist_now_isoformat(),
        updated_at=get_ist_now_isoformat(),
    )
    entry_dict = entry.model_dump()
    await database.db.advances.insert_one(entry_dict)
    return sanitize_doc(entry_dict)


# ── List Advances ────────────────────────────────────────────────────────────

@router.get("/advances")
async def list_advances(
    customer_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    """List all advances, optionally filtered by customer_id or status"""
    query = {}
    if customer_id:
        query["customer_id"] = customer_id
    if status:
        query["status"] = status

    results = []
    async for doc in database.db.advances.find(query).sort("created_at", -1).limit(500):
        results.append(sanitize_doc(doc))
    return results


# ── Get Advances for a Customer ──────────────────────────────────────────────
# IMPORTANT: This route MUST come BEFORE /advances/{id} to avoid route conflict

@router.get("/advances/customer/{customer_id}")
async def get_customer_advances(
    customer_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Get all advance entries for a specific customer"""
    results = []
    async for doc in database.db.advances.find({"customer_id": customer_id}).sort("created_at", -1):
        results.append(sanitize_doc(doc))
    return results


# ── Get Single Advance ───────────────────────────────────────────────────────

@router.get("/advances/{advance_id}")
async def get_advance(
    advance_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Get a single advance by ID"""
    doc = await database.db.advances.find_one({"id": advance_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Advance not found")
    return sanitize_doc(doc)


# ── Use Advance Against Invoice ──────────────────────────────────────────────

@router.put("/advances/{advance_id}/use")
async def use_advance(
    advance_id: str,
    body: dict,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Mark advance as used against an invoice.
    Body: { "invoice_id": "...", "amount_used": 1234.0 }
    """
    invoice_id = body.get("invoice_id")
    amount_used = body.get("amount_used", 0)

    if not invoice_id:
        raise HTTPException(status_code=400, detail="invoice_id is required")
    if amount_used <= 0:
        raise HTTPException(status_code=400, detail="amount_used must be positive")

    advance = await database.db.advances.find_one({"id": advance_id})
    if not advance:
        raise HTTPException(status_code=404, detail="Advance not found")

    if advance.get("status") != AdvanceStatus.ACTIVE.value:
        raise HTTPException(status_code=400, detail="Advance is not active")

    remaining = advance.get("remaining_amount", 0)
    if amount_used > remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot use {amount_used}, only {remaining} remaining"
        )

    new_used = advance.get("used_amount", 0) + amount_used
    new_remaining = advance.get("amount", 0) - new_used
    new_status = AdvanceStatus.USED.value if new_remaining <= 0 else AdvanceStatus.ACTIVE.value

    update_set = {
        "used_amount": new_used,
        "remaining_amount": max(new_remaining, 0),
        "status": new_status,
        "updated_at": get_ist_now_isoformat(),
    }

    await database.db.advances.update_one(
        {"id": advance_id},
        {"$set": update_set, "$addToSet": {"used_in_invoices": invoice_id}}
    )
    updated = await database.db.advances.find_one({"id": advance_id})
    return sanitize_doc(updated)


# ── Receipt PDF ──────────────────────────────────────────────────────────────

@router.get("/advances/{advance_id}/receipt")
async def advance_receipt_pdf(
    advance_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Generate a simple A5 receipt PDF for an advance payment"""
    advance = await database.db.advances.find_one({"id": advance_id})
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
        headers={"Content-Disposition": f"inline; filename={filename}"},
    )
