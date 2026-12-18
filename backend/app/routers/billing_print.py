"""Invoice PDF / print-HTML / certificate routes split out of billing.py (pure move, no logic change)."""
import logging
import math
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, Response

from app import database
from app.dependencies import require_billing_view, verify_firm_access
from app.routers.billing_common import _get_logo_b64
from app.utils.invoice_pii import identity_numbers_for_pdf

router = APIRouter(tags=["Billing & POS"])


# ── Invoice PDF ───────────────────────────────────────────────────────────────

@router.get("/invoices/{invoice_id}/pdf")
async def download_invoice_pdf(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Generate and download invoice PDF"""
    from app.services.pdf_generator import generate_invoice_pdf

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    tax = invoice.get("tax_details", {})
    cgst_total = tax.get("cgst_amount", 0.0)
    sgst_total = tax.get("sgst_amount", 0.0)
    igst_total = tax.get("igst_amount", 0.0)  # inter-state: one IGST line, not CGST+SGST
    igst_percent = tax.get("igst_percent", 0.0)
    grand_total = invoice.get("grand_total", 0.0)
    advance_amount = invoice.get("advance_amount", 0) or 0
    paid_amount = sum(p.get("amount", 0) for p in invoice.get("payments", []))
    balance_due = invoice.get("balance_due", grand_total - paid_amount - advance_amount)

    def num_to_words(n: float) -> str:
        """Convert number to Indian English words for invoice"""
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
                'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
                'Seventeen', 'Eighteen', 'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

        n = int(round(abs(n)))
        if n == 0:
            return "Rupees Zero Only"

        def two_digits(num):
            if num < 20:
                return ones[num]
            return tens[num // 10] + ('' if num % 10 == 0 else ' ' + ones[num % 10])

        def three_digits(num):
            if num >= 100:
                return ones[num // 100] + ' Hundred' + ('' if num % 100 == 0 else ' and ' + two_digits(num % 100))
            return two_digits(num)

        parts = []
        if n >= 10000000:  # Crore
            parts.append(two_digits(n // 10000000) + ' Crore')
            n %= 10000000
        if n >= 100000:  # Lakh
            parts.append(two_digits(n // 100000) + ' Lakh')
            n %= 100000
        if n >= 1000:  # Thousand
            parts.append(two_digits(n // 1000) + ' Thousand')
            n %= 1000
        if n > 0:
            parts.append(three_digits(n))

        return 'Rupees ' + ' '.join(parts) + ' Only'

    aadhar_for_pdf, pan_for_pdf = identity_numbers_for_pdf(
        invoice, invoice.get("customer_aadhar"), invoice.get("customer_pan")
    )
    invoice_data = {
        "invoice_number": invoice.get("invoice_number", "DRAFT"),
        "created_at": str(invoice.get("created_at", "")),
        "customer_name": invoice.get("customer_name", ""),
        "customer_address": invoice.get("customer_address", ""),
        "customer_city": invoice.get("customer_city", ""),
        "customer_village": invoice.get("customer_village", ""),
        "customer_state": invoice.get("customer_state", ""),
        "customer_pincode": invoice.get("customer_pincode", ""),
        "customer_phone": invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
        "customer_aadhar": aadhar_for_pdf,
        "customer_pan": pan_for_pdf,
        "customer_father_name": invoice.get("customer_father_name"),
        "customer_prefix": invoice.get("customer_prefix", ""),
        "items": [
            {
                "description": item.get("description", ""),
                "sub_description": item.get("sub_description", ""),
                "huid": item.get("huid", ""),
                "qty": item.get("qty", 1),
                "hsn": item.get("hsn", "7113"),
                "purity": item.get("purity", ""),
                "gross_weight": item.get("gross_weight", 0.0),
                "less_weight": item.get("less_weight", 0.0),
                "net_weight": item.get("net_weight", 0.0),
                "metal_rate": item.get("metal_rate", 0.0),
                "metal_value": item.get("metal_value", 0.0),
                "making_charge_amount": item.get("making_charge_amount", 0.0),
                "making_charge_type": item.get("making_charge_type", "Fixed"),
                "stone_charge": item.get("stone_charge", 0.0),
                "other_charges": item.get("other_charges", 0.0),
                "addons": item.get("addons", []),
                "addons_total": item.get("addons_total", 0.0),
                "cgst_amount": item.get("cgst_amount", 0.0),
                "sgst_amount": item.get("sgst_amount", 0.0),
                "igst_amount": item.get("igst_amount", 0.0),
                "total_value": item.get("total_value_before_tax", 0.0) + item.get("cgst_amount", 0.0) + item.get("sgst_amount", 0.0) + item.get("igst_amount", 0.0),
            }
            for item in invoice.get("items", [])
        ],
        "subtotal": invoice.get("subtotal", 0.0),
        "cgst_total": cgst_total,
        "sgst_total": sgst_total,
        "igst_total": igst_total,
        "igst_percent": igst_percent,
        "is_igst": igst_total > 0,
        "grand_total": grand_total,
        "discount_amount": invoice.get("discount_amount", 0),
        "round_off": round(grand_total) - grand_total,
        "advance_amount": invoice.get("advance_amount", 0),
        "paid_amount": paid_amount,
        "balance_due": balance_due,
        "payments": [
            {
                "mode": p.get("method", ""),
                "reference": p.get("reference_number", ""),
                "amount": p.get("amount", 0.0),
                "date": str(invoice.get("created_at", ""))[:10],
            }
            for p in invoice.get("payments", [])
        ],
        # BUG 3 FIX: GST invoice must show grand_total in words, not paid_amount.
        # If paid_amount=50000 on a 80000 bill, PDF must say "Eighty Thousand",
        # not "Fifty Thousand". The "Amount in Words" line is a legal requirement.
        "amount_in_words": num_to_words(grand_total),
        "old_gold_exchange": invoice.get("old_gold_exchange"),
    }

    from fastapi.concurrency import run_in_threadpool
    pdf_bytes = await run_in_threadpool(generate_invoice_pdf, invoice_data)
    inv_num = str(invoice_data.get("invoice_number", "invoice")).replace("/", "_")
    filename = f"{inv_num}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={filename}",
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache",
        },
    )


@router.get("/invoices/{invoice_id}/print.pdf")
async def download_invoice_print_pdf(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    format: Optional[str] = Query(None, description="Use 'quotation' for the GST quotation"),
    current_user: dict = Depends(require_billing_view),
):
    """The invoice HTML rendered to PDF, for iOS home-screen PWAs.

    window.print() is a no-op inside a standalone iOS web app (WebKit 327504),
    and some iOS builds print the WebView's dark chrome instead of the sheet.
    The invoice page therefore hands this PDF to the native share sheet, which
    carries AirPrint and Save to Files together. WeasyPrint renders the same
    Jinja template the browser shows, so screen and paper stay one design.
    """
    from fastapi.concurrency import run_in_threadpool
    from app.services.invoice_renderer import render_invoice_pdf

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation, same rule as /html and /pdf.
    firm_id = verify_firm_access(firm_id or "NJ", request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if (firm_id == "IE1") != (inv_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")

    template_format = "quotation" if format == "quotation" else None
    # The HTML view prints the customer's Aadhaar/PAN on NJ bills, so the PDF
    # must not silently differ.
    pdf_bytes = await run_in_threadpool(render_invoice_pdf, invoice, True, template_format)
    number = invoice.get("quotation_number") or invoice.get("invoice_number") or "invoice"
    filename = str(number).replace("/", "-")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={filename}.pdf",
            # A printed bill is personal data. Do not let the browser, a proxy,
            # or Cloudflare keep a copy after the response has been read.
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache",
        },
    )


# ── HTML Invoice (browser-printable, themeable) ───────────────────────────────

@router.get("/invoices/{invoice_id}/html", response_class=HTMLResponse)
async def get_invoice_html(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    format: Optional[str] = Query(None, description="Use 'quotation' to render as GST Quotation"),
    current_user: dict = Depends(require_billing_view)
):
    """Render invoice as HTML using the Editorial Luxury theme. Open in browser and print."""
    from jinja2 import Environment, FileSystemLoader, select_autoescape
    import os

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation: prevent cross-firm HTML access
    firm_id = firm_id or "NJ"
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    # Share grouping and precision with the PDF renderer.
    from app.services.invoice_renderer import _fmt_inr as fmt_inr, _fmt_num as fmt_num

    # ── Helper: number to words (Indian) ──
    def num_to_words(n: float) -> str:
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
                'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
                'Seventeen', 'Eighteen', 'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
        n = int(round(abs(float(n or 0))))
        if n == 0:
            return "Zero"

        def two_digits(num):
            if num < 20:
                return ones[num]
            return tens[num // 10] + ('' if num % 10 == 0 else ' ' + ones[num % 10])

        def three_digits(num):
            if num >= 100:
                return ones[num // 100] + ' Hundred' + ('' if num % 100 == 0 else ' and ' + two_digits(num % 100))
            return two_digits(num)

        parts = []
        if n >= 10000000:
            parts.append(two_digits(n // 10000000) + ' Crore')
            n %= 10000000
        if n >= 100000:
            parts.append(two_digits(n // 100000) + ' Lakh')
            n %= 100000
        if n >= 1000:
            parts.append(two_digits(n // 1000) + ' Thousand')
            n %= 1000
        if n > 0:
            parts.append(three_digits(n))
        return 'Rupees ' + ' '.join(parts) + ' Only'

    # ── Format invoice date ──
    from datetime import datetime as _dt
    raw_date = invoice.get("created_at", "")
    try:
        date_obj = _dt.fromisoformat(str(raw_date).replace('Z', '+00:00'))
        invoice_date = date_obj.strftime('%d %B %Y')
    except Exception:
        invoice_date = str(raw_date)[:10] if raw_date else "—"

    # ── Customer display name ──
    # For B2B invoices, the firm/business name is the actual customer (no prefix for businesses)
    prefix = invoice.get("customer_prefix", "")
    name = invoice.get("customer_name", "")
    business_name = invoice.get("customer_business_name", "")
    invoice_gstin = invoice.get("customer_gstin", "")
    is_b2b_html = bool(invoice_gstin and business_name)
    if is_b2b_html:
        customer_display_name = business_name.upper()
    else:
        customer_display_name = f"{prefix} {name}".strip() if prefix else name

    # ── Father name (suppressed for B2B firms) ──
    # Use prefix-aware relationship: Smt/Mrs → w/o, Mr/Shri → S/o, else just name
    father_name_raw = invoice.get("customer_father_name", "")
    father_name = ""
    if father_name_raw and not is_b2b_html:
        prefix_lower = (invoice.get("customer_prefix", "") or "").lower().strip().rstrip(".")
        if prefix_lower in ("smt", "mrs", "shrimati", "श्रीमती"):
            father_name = f"W/o {father_name_raw}"
        elif prefix_lower in ("mr", "shri", "श्री", "kumar"):
            father_name = f"S/o {father_name_raw}"
        else:
            father_name = father_name_raw
    # For B2B, show GSTIN as the secondary line under the firm name
    if is_b2b_html:
        father_name = f"GSTIN: {invoice_gstin}"
        # If contact person name differs from business name, show it as a contact label
        if name and name.upper() != business_name.upper():
            father_name = f"GSTIN: {invoice_gstin} · Contact: {name}"

    # ── Full address — dedupe consecutive identical parts (e.g. village = city) ──
    raw_parts = [
        invoice.get("customer_address", ""),
        invoice.get("customer_village", ""),
        invoice.get("customer_city", ""),
        invoice.get("customer_state", ""),
        invoice.get("customer_pincode", ""),
    ]
    seen = set()
    addr_parts = []
    for p in raw_parts:
        p = (p or "").strip()
        if p and p.lower() not in seen:
            addr_parts.append(p)
            seen.add(p.lower())
    customer_address_full = ", ".join(addr_parts)

    # ── Purity display helper — e.g. "22K" → "22K (916)", "20ct" → "20K (833)", "750" → "18K (750)" ──
    _KARAT_FINENESS = {24: 999, 22: 916, 21: 875, 20: 833, 18: 750, 14: 585, 10: 417, 9: 375}
    _FINENESS_TO_KARAT = {v: k for k, v in _KARAT_FINENESS.items()}

    def _purity_display(raw: str) -> str:
        """Normalize purity to '22K (916)' form. Accepts: 22K, 22k, 22Kt, 22 KT, 20ct, 18 CT, plain 22, fineness 916."""
        if not raw:
            return raw
        import re as _re
        s = str(raw).strip()
        # Skip if already formatted (contains parens)
        if "(" in s and ")" in s:
            return s
        # Karat / ct notation OR plain digit string
        m = _re.match(r"^(\d+)\s*(?:[KkCc][Tt]?)?\s*$", s)
        if m:
            n = int(m.group(1))
            if n in _KARAT_FINENESS:
                return f"{n}K ({_KARAT_FINENESS[n]})"
            if n in _FINENESS_TO_KARAT:  # stored as fineness e.g. "916"
                return f"{_FINENESS_TO_KARAT[n]}K ({n})"
        return raw  # pass-through for anything else (e.g. "Silver", "Diamond")

    # ── Items ──
    items_data = []
    average_rate_items = []
    total_qty = 0
    total_gross = 0.0
    total_net = 0.0
    total_making = 0.0
    subtotal_raw = 0.0

    for item in invoice.get("items", []):
        qty = item.get("qty", 1) or 1
        gross = float(item.get("gross_weight", 0) or 0)
        less = float(item.get("less_weight", 0) or 0)
        net = float(item.get("net_weight", 0) or 0)
        rate = float(item.get("metal_rate", 0) or 0)
        making = float(item.get("making_charge_amount", 0) or 0)
        metal_val = float(item.get("metal_value", 0) or 0)
        addons_total = float(item.get("addons_total", 0) or 0)
        other_charges = float(item.get("other_charges", 0) or 0)
        ghat_type = item.get("ghat_type")
        ghat_value = float(item.get("ghat_value", 0) or 0)
        ghat_amount = float(item.get("ghat_amount", 0) or 0)

        # Subtotal = metal + ghat + making + all item charges (before tax)
        pre_tax = metal_val + ghat_amount + making + addons_total + other_charges

        addons_formatted = []
        for addon in item.get("addons", []):
            amt = float(addon.get("amount", 0) or 0)
            label = addon.get("label") or addon.get("addon_type", "")
            qty_a = addon.get("quantity", "")
            rate_a = addon.get("rate", "")
            calc_text = f"{qty_a} × ₹ {rate_a}" if qty_a and rate_a else "flat charge"
            addons_formatted.append({
                "label": label,
                "addon_type": addon.get("addon_type", ""),
                "calc_text": calc_text,
                "amount_formatted": fmt_inr(amt),
            })
        if other_charges > 0:
            addons_formatted.append({
                "label": "Other item charges",
                "addon_type": "Other",
                "calc_text": "flat charge",
                "amount_formatted": fmt_inr(other_charges),
            })

        raw_rate_parts = item.get("rate_splits") or []
        rate_parts = []
        rate_parts_valid = isinstance(raw_rate_parts, list) and len(raw_rate_parts) >= 2
        for part in raw_rate_parts if rate_parts_valid else []:
            try:
                part_weight = float(part.get("weight", 0) or 0)
                part_rate = float(part.get("rate", 0) or 0)
            except (AttributeError, TypeError, ValueError):
                rate_parts_valid = False
                break
            if not math.isfinite(part_weight) or not math.isfinite(part_rate) or part_weight <= 0 or part_rate <= 0:
                rate_parts_valid = False
                break
            rate_parts.append({
                "weight": f"{part_weight:.3f}",
                "rate": fmt_inr(part_rate),
                "value": fmt_inr(part_weight * part_rate),
                "raw_weight": part_weight,
                "raw_value": part_weight * part_rate,
            })
        if rate_parts_valid:
            split_weight = sum(part["raw_weight"] for part in rate_parts)
            split_value = sum(part["raw_value"] for part in rate_parts)
            weighted_rate = split_value / split_weight
            rate_parts_valid = (
                abs(split_weight - net) <= 0.001
                and abs(split_value - metal_val) <= 0.01
                and abs(weighted_rate - rate) <= 0.011
            )
        if rate_parts_valid:
            average_rate_items.append({
                "description": item.get("description", "Item"),
                "parts": rate_parts,
                "total_weight": f"{split_weight:.3f}",
                "combined_value": fmt_inr(split_value),
                "average_rate": fmt_inr(weighted_rate),
            })

        total_qty += qty
        total_gross += gross
        total_net += net
        total_making += making
        subtotal_raw += pre_tax

        # Ghat column — shows raw input value (grams or ₹), no formula
        if ghat_type == "weight" and ghat_value > 0:
            ghat_display = f"{ghat_value:.3f}g"
        elif ghat_type == "amount" and ghat_amount > 0:
            ghat_display = f"₹{fmt_inr(ghat_amount)}"
        else:
            ghat_display = "—"

        items_data.append({
            "description": item.get("description", ""),
            "sub_description": item.get("sub_description", ""),
            "huid": item.get("huid", ""),
            "qty": qty,
            "purity": _purity_display(item.get("purity", "22K")),
            "gross_weight": f"{gross:.3f}",
            "less_weight": f"{less:.3f}" if less > 0 else "—",
            "net_weight": f"{net:.3f}",
            "ghat_display": ghat_display,
            "rate_per_10g": fmt_num(rate * 10),
            "making_formatted": fmt_num(making),
            "amount_formatted": fmt_inr(pre_tax),
            "addons": addons_formatted,
        })

    # ── Dynamic purity declaration for the T&C buy-back clause ──
    # Templates pre-print the primary purity 916 (22K). Based on the purities of
    # the POS items on THIS invoice:
    #   - all items 916/22K          → primary shown, blank gets a green tick
    #   - only other purities        → primary struck through, others written in
    #   - mix of 916/22K + others    → primary kept, others also written in
    #   - 3+ purities                → all the others listed
    # Non-gold items (Silver/Diamond) carry no karat and are ignored here.
    def _purity_to_karat(raw):
        if not raw:
            return None
        m = re.search(r"(\d+)", str(raw))
        if not m:
            return None
        n = int(m.group(1))
        if n in _KARAT_FINENESS:
            return n
        if n in _FINENESS_TO_KARAT:  # stored as fineness e.g. 916
            return _FINENESS_TO_KARAT[n]
        return None

    _karats_present = []
    for _it in invoice.get("items", []):
        _k = _purity_to_karat(_it.get("purity"))
        if _k and _k not in _karats_present:
            _karats_present.append(_k)
    _extras = sorted([k for k in _karats_present if k != 22], reverse=True)
    _has_primary = 22 in _karats_present
    _has_gold = len(_karats_present) > 0
    purity_decl = {
        "has_gold": _has_gold,
        "primary_struck": _has_gold and not _has_primary,
        "all_primary": _has_primary and not _extras,
        "extra_fineness": ", ".join(str(_KARAT_FINENESS[k]) for k in _extras),
        "extra_karat": ", ".join(f"{k}K" for k in _extras),
        "extra_combined": ", ".join(f"{_KARAT_FINENESS[k]} ({k}K)" for k in _extras),
    }

    # ── Totals ──
    grand_total = float(invoice.get("grand_total", 0) or 0)
    discount = float(invoice.get("discount_amount", 0) or 0)
    advance = float(invoice.get("advance_amount", 0) or 0)
    udhar = float(invoice.get("udhar_amount", 0) or 0)
    balance_due = float(invoice.get("balance_due", 0) or 0)
    round_off = float(invoice.get("round_off", 0) or 0)

    tax = invoice.get("tax_details", {}) or {}
    cgst_total = float(tax.get("cgst_amount", 0) or 0)
    sgst_total = float(tax.get("sgst_amount", 0) or 0)
    if cgst_total == 0 and sgst_total == 0:
        for item in invoice.get("items", []):
            cgst_total += float(item.get("cgst_amount", 0) or 0)
            sgst_total += float(item.get("sgst_amount", 0) or 0)

    # Inter-state sales use IGST (one combined line) instead of CGST+SGST. The data
    # stores it in tax_details.igst_amount; show it when present.
    igst_total = float(tax.get("igst_amount", 0) or 0)
    igst_percent = float(tax.get("igst_percent", 0) or 0)
    is_igst = igst_total > 0

    taxable = subtotal_raw - discount
    total_paid = sum(float(p.get("amount", 0) or 0) for p in invoice.get("payments", []))

    payments_data = []
    for p in invoice.get("payments", []):
        payments_data.append({
            "mode": p.get("method", p.get("mode", "")),          # stored as "method"
            "reference": p.get("reference_number", p.get("reference", "")),  # stored as "reference_number"
            "amount_formatted": fmt_inr(float(p.get("amount", 0) or 0)),
        })

    # ── Mask PII for non-admin ──
    aadhar = invoice.get("customer_aadhar", "") or ""
    pan = invoice.get("customer_pan", "") or ""
    if current_user.get("role") != "admin":
        if len(aadhar) >= 4:
            aadhar = "X" * (len(aadhar) - 4) + aadhar[-4:]
        if len(pan) >= 5:
            pan = "X" * 5 + pan[5:]
    aadhar, pan = identity_numbers_for_pdf(invoice, aadhar, pan)

    # ── e-Invoice (IRP) QR + IRN — only on B2B invoices already e-invoiced ──
    einv_irn = invoice.get("irn") or ""
    einv_qr_b64 = ""
    if einv_irn and invoice.get("e_invoice_signed_qr"):
        try:
            import qrcode as _qrcode, io as _eio, base64 as _eb64
            from qrcode.image.pil import PilImage as _PilImage
            _qr = _qrcode.QRCode(error_correction=_qrcode.constants.ERROR_CORRECT_M, box_size=8, border=2)
            _qr.add_data(invoice["e_invoice_signed_qr"])
            _qr.make(fit=True)
            _qimg = _qr.make_image(image_factory=_PilImage)
            _qbuf = _eio.BytesIO()
            _qimg.save(_qbuf, format="PNG")
            einv_qr_b64 = _eb64.b64encode(_qbuf.getvalue()).decode()
        except Exception as _qerr:
            logging.warning(f"e-invoice QR render failed for {invoice.get('invoice_number')}: {_qerr}")

    # ── Template context ──
    ctx = {
        "inv": {
            "irn": einv_irn,
            "ack_no": invoice.get("ack_no") or "",
            "ack_date": invoice.get("ack_date") or "",
            "e_invoice_qr_b64": einv_qr_b64,
            # For quotation format use the quotation_number; never show "DRAFT" on a quotation.
            "quotation_number": invoice.get("quotation_number") or "",
            "invoice_number": (
                invoice.get("quotation_number") or ""
                if format == "quotation"
                else (invoice.get("invoice_number") or "DRAFT")
            ),
            "invoice_date": invoice_date,
            "firm_id": invoice.get("firm_id") or "NJ",
            "is_ie1": invoice.get("firm_id") == "IE1",
            "is_quotation": format == "quotation",
            "status": invoice.get("status") or "",
            "is_b2b": is_b2b_html,
            "customer_display_name": customer_display_name,
            "customer_father_name": father_name,
            "customer_address_full": customer_address_full,
            "customer_phone": invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
            "customer_gstin": invoice_gstin,
            "customer_aadhar": aadhar,
            "customer_pan": pan,
            "line_items": items_data,
            "average_rate_items": average_rate_items,
            "total_qty": total_qty,
            "total_gross": f"{total_gross:.3f}",
            "total_net": f"{total_net:.3f}",
            "total_making": fmt_num(round(total_making, 2)),  # fmt_num strips .00; round fixes float drift
            "subtotal_formatted": fmt_inr(subtotal_raw),
            "discount_amount": discount,
            "discount_formatted": fmt_inr(discount),
            "taxable_formatted": fmt_inr(taxable),
            "cgst_formatted": fmt_inr(cgst_total),
            "sgst_formatted": fmt_inr(sgst_total),
            "cgst_percent": float(tax.get("cgst_percent", 0) or 0),
            "sgst_percent": float(tax.get("sgst_percent", 0) or 0),
            "igst_formatted": fmt_inr(igst_total),
            "igst_percent": igst_percent,
            "is_igst": is_igst,
            "round_off": round_off,
            "round_off_formatted": (f"+{fmt_inr(round_off)}" if round_off >= 0 else fmt_inr(round_off)),
            "grand_total_formatted": fmt_inr(grand_total),
            "advance_amount": advance,
            "advance_formatted": fmt_inr(advance),
            "udhar_amount": udhar,
            "udhar_formatted": fmt_inr(udhar),
            "total_paid": total_paid,
            "total_paid_formatted": fmt_inr(total_paid),
            "balance_due_formatted": fmt_inr(balance_due),
            "is_paid": balance_due <= 0.5,
            "payments": payments_data,
            "amount_in_words": num_to_words(grand_total),
            "advance_method_label": invoice.get("advance_payment_method", "") or "",
            "notes": invoice.get("notes", ""),
            "payment_due_date": invoice.get("payment_due_date", ""),
        }
    }

    # ── Render template ──
    template_dir = os.path.join(os.path.dirname(__file__), "..", "templates", "invoices")
    template_dir = os.path.abspath(template_dir)
    template_version = (os.getenv("INVOICE_TEMPLATE_VERSION") or "v1").strip().lower()
    if template_version == "v1":
        if invoice.get("firm_id") == "IE1":
            template_file = "v1_ie1.html"
        elif format == "quotation":
            template_file = "v1_quotation.html"
        elif invoice.get("irn"):
            template_file = "v1_einvoice.html"
        else:
            template_file = "v1_editorial.html"
    elif invoice.get("irn"):
        # Keep the IRN/QR clone for B2B invoices that already carry an IRP QR.
        template_file = "v1_einvoice.html"
    else:
        template_file = "v2_invoice.html"

    # Embed logo images as base64 — uses module-level cache, disk read only once per startup.
    ctx["purity_decl"] = purity_decl
    ctx["navrang_logo_b64"] = _get_logo_b64("navrang-logo.png")
    ctx["bis_logo_b64"]     = _get_logo_b64("bis-logo.png")
    ctx["stamp_b64"]        = _get_logo_b64("stamp-authority.png")

    # 🔒 SECURITY (Sep 21 review #1): autoescape ON for .html templates.
    # select_autoescape escapes {{ var }} output in HTML templates, so customer
    # names, addresses, notes, item descriptions and addon labels can no longer
    # inject scripts into the printable invoice page. Templates intentionally
    # passing pre-built HTML would need "|safe" — none do today (verified).
    env = Environment(
        loader=FileSystemLoader(template_dir),
        autoescape=select_autoescape(enabled_extensions=("html",), default_for_string=False),
    )
    from app.services.invoice_renderer import _fmt_inr_indian
    env.filters["inr"] = _fmt_inr_indian
    template = env.get_template(template_file)
    html_content = template.render(**ctx)

    return HTMLResponse(content=html_content, status_code=200)


# ── Certificate of Authenticity ───────────────────────────────────────────────

@router.get("/invoices/{invoice_id}/certificate/{item_index}")
async def generate_certificate(
    invoice_id: str,
    item_index: int,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Generate a Certificate of Authenticity PDF for a specific item"""
    import io as _io
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    items = invoice.get("items", [])
    if item_index < 0 or item_index >= len(items):
        raise HTTPException(status_code=400, detail="Invalid item index")

    item = items[item_index]

    # Build certificate using ReportLab
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors as rl_colors

    buffer = _io.BytesIO()
    width, height = A4
    c = rl_canvas.Canvas(buffer, pagesize=A4)
    c.setTitle("Certificate of Authenticity - Navrang Jewellers")

    margin = 50
    pw = width - 2 * margin

    # Border
    c.setStrokeColor(rl_colors.HexColor('#D4A843'))
    c.setLineWidth(3)
    c.rect(margin - 10, margin - 10, pw + 20, height - 2 * margin + 20)
    c.setLineWidth(1)
    c.rect(margin - 5, margin - 5, pw + 10, height - 2 * margin + 10)

    y = height - 80

    # Header
    c.setFont('Times-Bold', 28)
    c.setFillColor(rl_colors.HexColor('#1a1a2e'))
    title = "CERTIFICATE OF AUTHENTICITY"
    tw = c.stringWidth(title, 'Times-Bold', 28)
    c.drawString(margin + (pw - tw) / 2, y, title)
    y -= 30

    c.setFont('Times-Bold', 16)
    c.setFillColor(rl_colors.HexColor('#D4A843'))
    shop = "NAVRANG JEWELLERS"
    sw = c.stringWidth(shop, 'Times-Bold', 16)
    c.drawString(margin + (pw - sw) / 2, y, shop)
    y -= 14

    c.setFont('Helvetica-Oblique', 9)
    c.setFillColor(rl_colors.gray)
    addr = "Opp. Commercial Co-operative Bank, Choksi Bazar, Junagadh - 362001"
    aw = c.stringWidth(addr, 'Helvetica-Oblique', 9)
    c.drawString(margin + (pw - aw) / 2, y, addr)
    y -= 30

    # Divider
    c.setStrokeColor(rl_colors.HexColor('#D4A843'))
    c.setLineWidth(0.5)
    c.line(margin + 40, y, margin + pw - 40, y)
    y -= 30

    # Certificate text
    c.setFillColor(rl_colors.black)
    c.setFont('Helvetica', 11)
    cert_text = "This is to certify that the following jewellery item has been"
    ctw = c.stringWidth(cert_text, 'Helvetica', 11)
    c.drawString(margin + (pw - ctw) / 2, y, cert_text)
    y -= 16
    cert_text2 = "tested, verified and sold by Navrang Jewellers."
    ctw2 = c.stringWidth(cert_text2, 'Helvetica', 11)
    c.drawString(margin + (pw - ctw2) / 2, y, cert_text2)
    y -= 40

    # Item details table
    details = [
        ("Invoice Number", invoice.get("invoice_number", "")),
        ("Date", str(invoice.get("created_at", ""))[:10]),
        ("Item Description", item.get("description", "")),
        ("Purity / Karatage", item.get("purity", "")),
        ("Gross Weight", f"{item.get('gross_weight', 0):.3f} grams"),
        ("Net Weight", f"{item.get('net_weight', 0):.3f} grams"),
        ("HUID", item.get("huid", "") or "N/A"),
        ("Customer Name", invoice.get("customer_name", "")),
    ]

    for label, value in details:
        c.setFont('Helvetica-Bold', 11)
        c.drawString(margin + 40, y, f"{label}:")
        c.setFont('Helvetica', 11)
        c.drawString(margin + 200, y, str(value))
        y -= 22

    y -= 30

    # Divider
    c.line(margin + 40, y, margin + pw - 40, y)
    y -= 30

    # Guarantee text
    c.setFont('Helvetica', 10)
    guarantee_lines = [
        "We guarantee the purity and weight of this jewellery as stated above.",
        "This certificate is valid as proof of purchase and quality assurance.",
        "For any queries, contact: +91-9429420243 / +91-9898235406",
    ]
    for line in guarantee_lines:
        lw = c.stringWidth(line, 'Helvetica', 10)
        c.drawString(margin + (pw - lw) / 2, y, line)
        y -= 16

    y -= 50

    # Signatures
    c.setFont('Helvetica', 10)
    c.drawString(margin + 40, y, "Customer Signature: ________________")
    c.drawString(margin + pw - 240, y, "For Navrang Jewellers")
    y -= 20
    c.drawString(margin + pw - 240, y, "Authorised Signatory: ________________")

    c.showPage()
    c.save()
    buffer.seek(0)
    pdf_bytes = buffer.read()

    inv_num = str(invoice.get("invoice_number", "cert")).replace("/", "_")
    filename = f"Certificate_{inv_num}_item{item_index + 1}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

