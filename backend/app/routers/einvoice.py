"""
E-Invoice (NIC IRP Schema 1.1) generator + IRN management.

Workflow:
1. POS generates B2B invoice with buyer GSTIN.
2. User clicks "Generate E-Invoice JSON" → GET /invoices/{id}/einvoice/json
   → downloads IRP-compliant JSON file
3. User uploads JSON to https://einvoice1.gst.gov.in (or via GSP/ASP API)
4. IRP returns IRN + AckNo + AckDate + signed QR
5. User pastes those back via POST /invoices/{id}/einvoice
6. Invoice PDF now prints with IRN + QR (compliance ✓)

For threshold enforcement, e-invoicing is mandatory above ₹5 Cr turnover.
"""
import logging
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from app import database
from app.dependencies import get_current_user, require_role, verify_firm_access
from app.models.user import UserRole
from app.config.seller import get_seller_config
from app.utils.gst_state_codes import state_for_code, code_for_state, state_code_from_gstin
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.audit import create_audit_log



logger = logging.getLogger(__name__)
router = APIRouter(prefix="/einvoice", tags=["E-Invoice (GST IRP)"])


# ─── Models ───────────────────────────────────────────────────────────────────
class IRNSubmission(BaseModel):
    irn: str = Field(..., min_length=64, max_length=64, description="64-char Invoice Reference Number from IRP")
    ack_no: str = Field(..., min_length=1, max_length=20)
    ack_date: str = Field(..., description="DD/MM/YYYY HH:MM:SS as returned by IRP")
    signed_qr: Optional[str] = Field(None, description="Base64-encoded signed QR data from IRP")


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _fmt_dt_ddmmyyyy(iso_str: str) -> str:
    """Convert ISO datetime to DD/MM/YYYY (NIC requirement)."""
    if not iso_str:
        return datetime.now().strftime("%d/%m/%Y")
    try:
        # Handle both YYYY-MM-DD and full ISO
        if "T" in iso_str:
            return datetime.fromisoformat(iso_str.replace("Z", "+00:00")).strftime("%d/%m/%Y")
        return datetime.strptime(iso_str[:10], "%Y-%m-%d").strftime("%d/%m/%Y")
    except Exception:
        return datetime.now().strftime("%d/%m/%Y")


def _round2(n) -> float:
    """Round to 2 decimals — IRP requirement."""
    try:
        return round(float(n or 0), 2)
    except Exception:
        return 0.0


def _build_einvoice_payload(invoice: dict) -> dict:
    """Generate the IRP Schema 1.1 JSON payload from an invoice document."""
    seller = get_seller_config()

    # Validation
    buyer_gstin = (invoice.get("customer_gstin") or "").strip()
    if not buyer_gstin:
        raise HTTPException(400, "Invoice has no buyer GSTIN — only B2B invoices can be e-invoiced")
    if len(buyer_gstin) != 15:
        raise HTTPException(400, f"Invalid buyer GSTIN length: {buyer_gstin}")

    buyer_state_code = invoice.get("place_of_supply_code") or state_code_from_gstin(buyer_gstin)
    seller_state_code = seller["state_code"]
    is_inter_state = buyer_state_code != seller_state_code

    # Build item list
    items_out = []
    for idx, item in enumerate(invoice.get("items") or []):
        # Per-item taxable value (before tax)
        gross = float(item.get("gross_weight", 0) or 0)
        less = float(item.get("less_weight", 0) or 0)
        net = float(item.get("net_weight", 0) or gross - less)
        rate = float(item.get("metal_rate", 0) or 0)
        qty = int(item.get("qty", 1) or 1)

        metal_value = float(item.get("metal_value", net * rate) or 0)
        making = float(item.get("making_charge_amount", 0) or 0)
        addons = float(item.get("addons_total", 0) or 0)
        ass_amt = _round2(metal_value + making + addons)  # taxable value

        cgst = _round2(item.get("cgst_amount", 0))
        sgst = _round2(item.get("sgst_amount", 0))
        igst = _round2(item.get("igst_amount", 0))

        # If old invoice has CGST/SGST stored but this is inter-state, route to IGST
        if is_inter_state and (cgst > 0 or sgst > 0) and igst == 0:
            igst = cgst + sgst
            cgst = 0
            sgst = 0

        items_out.append({
            "SlNo": str(idx + 1),
            "PrdDesc": (item.get("description") or "Jewellery Item")[:300],
            "IsServc": "N",
            "HsnCd": (item.get("hsn") or "71131910").replace(" ", ""),
            "Qty": qty,
            "Unit": "GMS" if (net > 0 or rate > 0) else "PCS",
            "UnitPrice": _round2(rate if rate > 0 else ass_amt / max(qty, 1)),
            "TotAmt": _round2(ass_amt),
            "Discount": 0,
            "AssAmt": _round2(ass_amt),
            "GstRt": 3.0,  # Gold/silver/jewellery = 3% always
            "IgstAmt": _round2(igst),
            "CgstAmt": _round2(cgst),
            "SgstAmt": _round2(sgst),
            "TotItemVal": _round2(ass_amt + cgst + sgst + igst),
        })

    # Aggregate value details
    tax = invoice.get("tax_details") or {}
    cgst_total = _round2(tax.get("cgst_amount", 0))
    sgst_total = _round2(tax.get("sgst_amount", 0))
    igst_total = _round2(tax.get("igst_amount", 0))
    if is_inter_state and igst_total == 0 and (cgst_total + sgst_total) > 0:
        igst_total = cgst_total + sgst_total
        cgst_total = 0
        sgst_total = 0

    ass_val_total = _round2(invoice.get("subtotal", 0))
    round_off = _round2(invoice.get("round_off", 0))
    grand_total = _round2(invoice.get("grand_total", 0))
    discount = _round2(invoice.get("discount_amount", 0))

    # Buyer state name from code
    buyer_state_name = state_for_code(buyer_state_code) or invoice.get("customer_state") or "Gujarat"

    payload = {
        "Version": "1.1",
        "TranDtls": {
            "TaxSch": "GST",
            "SupTyp": "B2B",
            "RegRev": "N",
            "EcmGstin": None,
            "IgstOnIntra": "N",
        },
        "DocDtls": {
            "Typ": "INV",
            "No": (invoice.get("invoice_number") or "")[:16],
            "Dt": _fmt_dt_ddmmyyyy(invoice.get("created_at", "")),
        },
        "SellerDtls": {
            "Gstin": seller["gstin"],
            "LglNm": seller["legal_name"],
            "TrdNm": seller["trade_name"],
            "Addr1": seller["address_line1"],
            **({"Addr2": seller["address_line2"]} if seller.get("address_line2") else {}),
            "Loc": seller["location"],
            "Pin": int(seller["pincode"]) if str(seller["pincode"]).isdigit() else 362001,
            "Stcd": seller["state_code"],
            **({"Ph": seller["phone"]} if seller.get("phone") else {}),
            **({"Em": seller["email"]} if seller.get("email") else {}),
        },
        "BuyerDtls": {
            "Gstin": buyer_gstin,
            "LglNm": (invoice.get("customer_business_name") or invoice.get("customer_name") or "Buyer")[:100],
            "TrdNm": (invoice.get("customer_business_name") or invoice.get("customer_name") or "Buyer")[:100],
            "Pos": buyer_state_code,
            "Addr1": (invoice.get("customer_address") or invoice.get("customer_city") or buyer_state_name)[:100],
            "Loc": (invoice.get("customer_city") or invoice.get("customer_village") or buyer_state_name)[:50],
            "Pin": int(invoice.get("customer_pincode")) if (invoice.get("customer_pincode") or "").isdigit() else 999999,
            "Stcd": buyer_state_code,
            **({"Ph": invoice.get("customer_whatsapp")} if invoice.get("customer_whatsapp") else {}),
        },
        "ItemList": items_out,
        "ValDtls": {
            "AssVal": _round2(ass_val_total),
            "CgstVal": _round2(cgst_total),
            "SgstVal": _round2(sgst_total),
            "IgstVal": _round2(igst_total),
            "OthChrg": 0.0,
            "RndOffAmt": _round2(round_off),
            "Discount": _round2(discount),
            "TotInvVal": _round2(grand_total),
        },
    }
    return payload


# ─── Endpoints ────────────────────────────────────────────────────────────────
@router.get("/seller-config")
async def get_seller_details(_: dict = Depends(get_current_user)):
    """Return seller GST registration details — used by frontend."""
    s = get_seller_config()
    # Hide email if not set
    return {k: v for k, v in s.items() if v}
@router.get("/invoices/{invoice_id}/json")
async def generate_einvoice_json(
    invoice_id: str,
    request: Request,
    download: bool = False,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Generate IRP Schema 1.1 JSON for an invoice. Set ?download=true to force file download."""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(404, "Invoice not found")
    # L7: an NJ admin with an IE1 UUID must not read IE1 buyer GSTIN/values.
    # IE1 invoices require the IE1 firm token (owner flow).
    verify_firm_access(invoice.get("firm_id") or "NJ", request)
    if invoice.get("status") != "Finalized":
        raise HTTPException(400, "Only finalized invoices can be e-invoiced")
    if not invoice.get("customer_gstin"):
        raise HTTPException(400, "Invoice has no customer GSTIN — not a B2B invoice")
    if invoice.get("irn"):
        raise HTTPException(409, f"Invoice already has IRN: {invoice['irn'][:16]}... Use the existing IRN or contact admin.")

    payload = _build_einvoice_payload(invoice)

    # Mark as Pending if not yet
    if not invoice.get("e_invoice_status"):
        await database.db.invoices.update_one(
            {"id": invoice_id},
            {"$set": {"e_invoice_status": "Pending"}}
        )

    if download:
        filename = f"einvoice_{(invoice.get('invoice_number') or invoice_id).replace('/', '_')}.json"
        return JSONResponse(
            content=payload,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    return payload
@router.post("/invoices/{invoice_id}/submit")
async def save_irn_response(
    invoice_id: str,
    submission: IRNSubmission,
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Save IRN + Ack details after manual upload to IRP portal."""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(404, "Invoice not found")
    # L7: writing IRN fields on an IE1 invoice needs the IE1 firm token.
    verify_firm_access(invoice.get("firm_id") or "NJ", request)
    if invoice.get("irn") and invoice.get("e_invoice_status") == "Generated":
        raise HTTPException(409, f"Invoice already has IRN: {invoice['irn']}. Cancel first if you want to re-submit.")

    update = {
        "irn": submission.irn.strip(),
        "ack_no": submission.ack_no.strip(),
        "ack_date": submission.ack_date.strip(),
        "e_invoice_status": "Generated",
        "e_invoice_generated_at": get_ist_now_isoformat(),
    }
    if submission.signed_qr:
        update["e_invoice_signed_qr"] = submission.signed_qr.strip()

    await database.db.invoices.update_one({"id": invoice_id}, {"$set": update})

    await create_audit_log(
        action="einvoice_submitted",
        resource_type="invoice",
        resource_id=invoice_id,
        firm_id=invoice.get("firm_id") or "NJ",
        details={"invoice_number": invoice.get("invoice_number"), "irn": submission.irn[:16] + "..."},
        user=current_user,
    )

    updated = await database.db.invoices.find_one({"id": invoice_id})
    return {
        "message": "E-Invoice IRN saved successfully",
        "irn": updated.get("irn"),
        "ack_no": updated.get("ack_no"),
        "ack_date": updated.get("ack_date"),
        "e_invoice_status": updated.get("e_invoice_status"),
    }
@router.post("/invoices/{invoice_id}/cancel")
async def mark_einvoice_cancelled(
    invoice_id: str,
    request: Request,
    reason: str = "Other",
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Mark e-invoice as cancelled in our DB after cancelling on IRP portal.
    Note: Actual IRP cancellation must be done within 24 hours via the portal/API."""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(404, "Invoice not found")
    # L7: cancelling an IE1 e-invoice needs the IE1 firm token.
    verify_firm_access(invoice.get("firm_id") or "NJ", request)
    if not invoice.get("irn"):
        raise HTTPException(400, "Invoice has no IRN to cancel")

    await database.db.invoices.update_one(
        {"id": invoice_id},
        {"$set": {"e_invoice_status": "Cancelled", "e_invoice_cancel_reason": reason}}
    )
    await create_audit_log(
        action="einvoice_cancelled", resource_type="invoice", resource_id=invoice_id,
        firm_id=invoice.get("firm_id") or "NJ",
        details={"invoice_number": invoice.get("invoice_number"), "reason": reason},
        user=current_user,
    )
    return {"message": "E-invoice marked as cancelled in local DB"}