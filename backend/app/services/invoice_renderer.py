"""
Shared invoice HTML renderer.
Used by both the /invoices/{id}/html endpoint and the bulk ZIP export.
"""
import os
import re
import base64
import shutil
from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.utils.invoice_pii import identity_numbers_for_pdf

# Karat → fineness map for the buy-back purity declaration (matches billing.py).
_KARAT_FINENESS = {24: 999, 22: 916, 21: 875, 20: 833, 18: 750, 14: 585, 10: 417, 9: 375}
_FINENESS_TO_KARAT = {v: k for k, v in _KARAT_FINENESS.items()}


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


def _build_purity_decl(invoice: dict) -> dict:
    """Build the purity_decl block the invoice templates reference on the buy-back
    T&C line. Kept in sync with billing.py's inline version."""
    karats_present = []
    for it in invoice.get("items", []) or []:
        k = _purity_to_karat(it.get("purity"))
        if k and k not in karats_present:
            karats_present.append(k)
    extras = sorted([k for k in karats_present if k != 22], reverse=True)
    has_primary = 22 in karats_present
    has_gold = len(karats_present) > 0
    return {
        "has_gold": has_gold,
        "primary_struck": has_gold and not has_primary,
        "all_primary": has_primary and not extras,
        "extra_fineness": ", ".join(str(_KARAT_FINENESS[k]) for k in extras),
        "extra_karat": ", ".join(f"{k}K" for k in extras),
        "extra_combined": ", ".join(f"{_KARAT_FINENESS[k]} ({k}K)" for k in extras),
    }

_TEMPLATE_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "templates", "invoices")
)
_ASSETS_DIR = os.path.join(_TEMPLATE_DIR, "assets")


def _read_b64(filename: str) -> str:
    path = os.path.join(_ASSETS_DIR, filename)
    if os.path.exists(path):
        with open(path, "rb") as f:
            return "data:image/png;base64," + base64.b64encode(f.read()).decode()
    return ""


def _fmt_inr(n) -> str:
    if n is None:
        return "0.00"
    return f"{float(n):,.2f}"


def _fmt_inr_indian(value) -> str:
    """Regroup an already-formatted amount as 12,09,940.31 (v2 only).

    The rest of the ERP keeps the western grouping it has always printed.
    v2 opts in through the Jinja filter so old templates and API strings do
    not change under existing callers.
    """
    if value is None:
        return ""
    s = str(value).strip()
    if not s:
        return s
    sign = ""
    if s[0] in "+-−":
        sign, s = s[0], s[1:].strip()
    core = re.sub(r"[^0-9.]", "", s)
    if not core or core.count(".") > 1:
        return str(value)
    whole, dot, frac = core.partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    return sign + whole + (dot + frac if dot else "")


def _fmt_num(n) -> str:
    if n is None:
        return "0"
    val = float(n)
    return f"{int(val):,}" if val == int(val) else f"{val:,.2f}"


def _num_to_words(n: float) -> str:
    ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
            'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
            'Seventeen', 'Eighteen', 'Nineteen']
    tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
    n = int(round(abs(float(n or 0))))
    if n == 0:
        return "Zero"

    def two(num):
        return ones[num] if num < 20 else tens[num // 10] + ('' if num % 10 == 0 else ' ' + ones[num % 10])

    def three(num):
        return (ones[num // 100] + ' Hundred' + ('' if num % 100 == 0 else ' and ' + two(num % 100))) if num >= 100 else two(num)

    parts = []
    for limit, label in [(10000000, 'Crore'), (100000, 'Lakh'), (1000, 'Thousand')]:
        if n >= limit:
            parts.append(two(n // limit) + f' {label}')
            n %= limit
    if n > 0:
        parts.append(three(n))
    return 'Rupees ' + ' '.join(parts) + ' Only'


def _purity_display(raw) -> str:
    """Normalize purity to the '22K (916)' form the HTML endpoint prints.

    The shared renderer used to pass the raw value through, so the same invoice
    could read '22K' in the browser and '916' in the CA-pack PDF.
    """
    if not raw:
        return raw or ""
    s = str(raw).strip()
    if "(" in s and ")" in s:
        return s
    m = re.match(r"^(\d+)\s*(?:[KkCc][Tt]?)?\s*$", s)
    if m:
        n = int(m.group(1))
        if n in _KARAT_FINENESS:
            return f"{n}K ({_KARAT_FINENESS[n]})"
        if n in _FINENESS_TO_KARAT:
            k = _FINENESS_TO_KARAT[n]
            return f"{k}K ({n})"
        return s
    return s


def _ghat_display(item: dict) -> str:
    """Raw ghat input as printed: grams or rupees, never a computed value."""
    ghat_type = item.get("ghat_type")
    ghat_value = float(item.get("ghat_value", 0) or 0)
    ghat_amount = float(item.get("ghat_amount", 0) or 0)
    if ghat_type == "weight" and ghat_value > 0:
        return f"{ghat_value:.3f}g"
    if ghat_type == "amount" and ghat_amount > 0:
        return f"₹{_fmt_inr(ghat_amount)}"
    return "—"


def render_invoice_html(invoice: dict, show_full_pii: bool = True, template_format: str = None) -> str:
    """
    Render an invoice dict as a self-contained HTML string using the existing
    Jinja2 templates. Logos are embedded as base64 so the file is printable offline.

    show_full_pii: if False, mask all but last 4 digits of Aadhar/PAN (for staff).
    template_format: 'quotation' renders the GST quotation instead of the invoice.
    """
    from datetime import datetime as _dt

    # ── Date ──
    raw_date = invoice.get("created_at", "")
    try:
        date_obj = _dt.fromisoformat(str(raw_date).replace('Z', '+00:00'))
        invoice_date = date_obj.strftime('%d %B %Y')
    except Exception:
        invoice_date = str(raw_date)[:10] if raw_date else "—"

    # ── Customer display name ──
    prefix = invoice.get("customer_prefix", "")
    name = invoice.get("customer_name", "")
    business_name = invoice.get("customer_business_name", "")
    invoice_gstin = invoice.get("customer_gstin", "")
    is_b2b = bool(invoice_gstin and business_name)
    customer_display_name = business_name.upper() if is_b2b else (f"{prefix} {name}".strip() if prefix else name)

    # ── Father name / GSTIN line ──
    father_name_raw = invoice.get("customer_father_name", "")
    father_name = ""
    if father_name_raw and not is_b2b:
        p = (invoice.get("customer_prefix", "") or "").lower().strip().rstrip(".")
        prefix_map = {"smt": "W/o", "mrs": "W/o", "shrimati": "W/o", "श्रीमती": "W/o",
                      "mr": "S/o", "shri": "S/o", "श्री": "S/o", "kumar": "S/o"}
        rel = prefix_map.get(p, "")
        father_name = f"{rel} {father_name_raw}".strip() if rel else father_name_raw
    if is_b2b:
        father_name = f"GSTIN: {invoice_gstin}"
        if name and name.upper() != business_name.upper():
            father_name = f"GSTIN: {invoice_gstin} · Contact: {name}"

    # ── Address ──
    raw_parts = [invoice.get(k, "") for k in
                 ("customer_address", "customer_village", "customer_city",
                  "customer_state", "customer_pincode")]
    seen: set = set()
    addr_parts = []
    for p in raw_parts:
        p = (p or "").strip()
        if p and p.lower() not in seen:
            addr_parts.append(p)
            seen.add(p.lower())
    customer_address_full = ", ".join(addr_parts)

    # ── Items ──
    items_data = []
    total_qty = total_gross = total_net = total_making = subtotal_raw = 0.0
    for item in (invoice.get("items") or []):
        qty = item.get("qty", 1) or 1
        gross = float(item.get("gross_weight", 0) or 0)
        less = float(item.get("less_weight", 0) or 0)
        net = float(item.get("net_weight", 0) or 0)
        rate = float(item.get("metal_rate", 0) or 0)
        making = float(item.get("making_charge_amount", 0) or 0)
        metal_val = float(item.get("metal_value", 0) or 0)
        addons_total = float(item.get("addons_total", 0) or 0)
        other_charges = float(item.get("other_charges", 0) or 0)
        ghat_amount = float(item.get("ghat_amount", 0) or 0)
        # Subtotal = metal + ghat + making + all item charges (before tax).
        # Ghat was missing here, so every ghat invoice in the CA-pack PDF
        # printed a subtotal below its own line totals.
        pre_tax = metal_val + ghat_amount + making + addons_total + other_charges
        addons_formatted = []
        for addon in (item.get("addons") or []):
            amt = float(addon.get("amount", 0) or 0)
            label = addon.get("label") or addon.get("addon_type", "")
            qty_a = addon.get("quantity", "")
            rate_a = addon.get("rate", "")
            calc_text = f"{qty_a} × ₹ {rate_a}" if qty_a and rate_a else "flat charge"
            addons_formatted.append({"label": label, "addon_type": addon.get("addon_type", ""),
                                     "calc_text": calc_text, "amount_formatted": _fmt_inr(amt)})
        if other_charges > 0:
            addons_formatted.append({
                "label": "Other item charges",
                "addon_type": "Other",
                "calc_text": "flat charge",
                "amount_formatted": _fmt_inr(other_charges),
            })
        total_qty += qty
        total_gross += gross
        total_net += net
        total_making += making
        subtotal_raw += pre_tax
        items_data.append({
            "description": item.get("description", ""),
            "sub_description": item.get("sub_description", ""),
            "huid": item.get("huid", ""),
            "qty": qty,
            "purity": _purity_display(item.get("purity", "22K")),
            "gross_weight": f"{gross:.3f}",
            # Both fields must be present: the template decides whether to show
            # the Less/Ghat columns by comparing them with '—'. An undefined
            # value compares as different, which printed a phantom column and
            # shifted every number one cell to the left.
            "less_weight": f"{less:.3f}" if less > 0 else "—",
            "net_weight": f"{net:.3f}",
            "ghat_display": _ghat_display(item),
            "rate_per_10g": _fmt_num(rate * 10),
            "making_formatted": _fmt_num(making),
            "amount_formatted": _fmt_inr(pre_tax),
            "addons": addons_formatted,
        })

    # ── Totals ──
    grand_total = float(invoice.get("grand_total", 0) or 0)
    discount = float(invoice.get("discount_amount", 0) or 0)
    advance = float(invoice.get("advance_amount", 0) or 0)
    udhar = float(invoice.get("udhar_amount", 0) or 0)
    balance_due = float(invoice.get("balance_due", 0) or 0)
    round_off = float(invoice.get("round_off", 0) or 0)
    tax = invoice.get("tax_details") or {}
    cgst_total = float(tax.get("cgst_amount", 0) or 0)
    sgst_total = float(tax.get("sgst_amount", 0) or 0)

    # Short label for HOW the advance was received — printed next to the
    # "Less: Advance adjusted" row so the owner/CA can see at a glance whether
    # the advance hit cash or bank.
    _ADV_METHOD_LABELS = {
        "Cash": "CASH",
        "UPI": "UPI",
        "Card": "CARD",
        "Bank Transfer": "BANK",
        "Cheque": "CHEQUE",
        "Old Gold Exchange": "OLD GOLD",
    }
    adv_method_raw = (invoice.get("advance_payment_method") or "").strip()
    advance_method_label = _ADV_METHOD_LABELS.get(adv_method_raw, adv_method_raw.upper() if adv_method_raw else "")
    if cgst_total == 0 and sgst_total == 0:
        for item in (invoice.get("items") or []):
            cgst_total += float(item.get("cgst_amount", 0) or 0)
            sgst_total += float(item.get("sgst_amount", 0) or 0)
    # Inter-state (IGST) — one combined line instead of CGST+SGST. Mirrors billing.py.
    igst_total = float(tax.get("igst_amount", 0) or 0)
    igst_percent = float(tax.get("igst_percent", 0) or 0)
    is_igst = igst_total > 0
    # Purity declaration block for the buy-back T&C line (template refs purity_decl.*).
    # Must be built here too — without it the shared renderer (bulk CA-pack ZIP) throws
    # "'purity_decl' is undefined" and every invoice PDF fails. Mirrors billing.py.
    purity_decl = _build_purity_decl(invoice)
    taxable = subtotal_raw - discount
    total_paid = sum(float(p.get("amount", 0) or 0) for p in (invoice.get("payments") or []))
    payments_data = [{"mode": p.get("method", p.get("mode", "")),
                      "reference": p.get("reference_number", p.get("reference", "")),
                      "amount_formatted": _fmt_inr(float(p.get("amount", 0) or 0))}
                     for p in (invoice.get("payments") or [])]

    # ── Document variant ──
    # v2 uses one template for NJ, IE1 and quotations; these flags drive the
    # title, colour, tax rows and the "estimate" wording. v1 stays byte-for-byte
    # untouched behind INVOICE_TEMPLATE_VERSION=v1.
    is_quotation = template_format == "quotation"
    firm_id = invoice.get("firm_id") or "NJ"
    is_ie1 = firm_id == "IE1"
    invoice_status = invoice.get("status") or ""
    cgst_percent = float(tax.get("cgst_percent", 0) or 0)
    sgst_percent = float(tax.get("sgst_percent", 0) or 0)
    if cgst_total and not cgst_percent:
        cgst_percent = 1.5
    if sgst_total and not sgst_percent:
        sgst_percent = 1.5

    # ── PII ──
    aadhar = invoice.get("customer_aadhar", "") or ""
    pan = invoice.get("customer_pan", "") or ""
    if not show_full_pii:
        if len(aadhar) >= 4:
            aadhar = "X" * (len(aadhar) - 4) + aadhar[-4:]
        if len(pan) >= 5:
            pan = "X" * 5 + pan[5:]
    aadhar, pan = identity_numbers_for_pdf(invoice, aadhar, pan)

    ctx = {
        "navrang_logo_b64": _read_b64("navrang-logo.png"),
        "bis_logo_b64":     _read_b64("bis-logo.png"),
        "stamp_b64":        _read_b64("stamp-authority.png"),
        "purity_decl":      purity_decl,
        "inv": {
            "quotation_number": invoice.get("quotation_number") or "",
            "invoice_number":   (invoice.get("quotation_number") or "") if is_quotation else (invoice.get("invoice_number") or "DRAFT"),
            "invoice_date":     invoice_date,
            "firm_id":          firm_id,
            "is_ie1":           is_ie1,
            "is_quotation":     is_quotation,
            "status":           invoice_status,
            "is_b2b":           is_b2b,
            "customer_display_name": customer_display_name,
            "customer_father_name":  father_name,
            "customer_address_full": customer_address_full,
            "customer_phone":   invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
            "customer_gstin":   invoice_gstin,
            "customer_aadhar":  aadhar,
            "customer_pan":     pan,
            "line_items":       items_data,
            "total_qty":        total_qty,
            "total_gross":      f"{total_gross:.3f}",
            "total_net":        f"{total_net:.3f}",
            "total_making":     _fmt_inr(total_making),
            "subtotal_formatted": _fmt_inr(subtotal_raw),
            "discount_amount":  discount,
            "discount_formatted": _fmt_inr(discount),
            "taxable_formatted": _fmt_inr(taxable),
            "cgst_formatted":   _fmt_inr(cgst_total),
            "sgst_formatted":   _fmt_inr(sgst_total),
            "cgst_percent":     cgst_percent,
            "sgst_percent":     sgst_percent,
            "igst_formatted":   _fmt_inr(igst_total),
            "igst_percent":     igst_percent,
            "is_igst":          is_igst,
            "round_off":        round_off,
            "round_off_formatted": (f"+{_fmt_inr(round_off)}" if round_off >= 0 else _fmt_inr(round_off)),
            "grand_total_formatted": _fmt_inr(grand_total),
            "advance_amount":   advance,
            "advance_formatted": _fmt_inr(advance),
            "advance_method_label": advance_method_label,
            "udhar_amount":     udhar,
            "udhar_formatted":  _fmt_inr(udhar),
            "total_paid":       total_paid,
            "total_paid_formatted": _fmt_inr(total_paid),
            "balance_due_formatted": _fmt_inr(balance_due),
            "is_paid":          balance_due <= 0.5,
            "payments":         payments_data,
            "amount_in_words":  _num_to_words(grand_total),
            "notes":            invoice.get("notes", ""),
            "payment_due_date": invoice.get("payment_due_date", ""),
        },
    }

    # v1 is the live design. v2 stays available for preview/iteration only.
    template_version = (os.getenv("INVOICE_TEMPLATE_VERSION") or "v1").strip().lower()
    if template_version == "v1":
        if invoice.get("firm_id") == "IE1":
            template_file = "v1_ie1.html"
        elif template_format == "quotation":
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
    # 🔒 SECURITY (Sep 21 review #1): autoescape ON — same rule as billing.py.
    env = Environment(
        loader=FileSystemLoader(_TEMPLATE_DIR),
        autoescape=select_autoescape(enabled_extensions=("html",), default_for_string=False),
    )
    env.filters["inr"] = _fmt_inr_indian
    return env.get_template(template_file).render(**ctx)


# WeasyPrint renders all backgrounds by default — no browser "Background graphics" switch needed.
# Hard-clamp the sheet to A4 dimensions with !important so any other rule in the
# template (including @media print or stale calc() values) can't push it over the
# page edge and clip the right side. Also force the items table to a safe inner
# width (192mm = 210 − 9mm padding × 2). This is the bulletproof fix for the
# "right edge of CA Pack PDFs gets trimmed" issue.
_PDF_CSS = """
@page { size: A4; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; }
.sheet {
    width: 210mm !important;
    height: 297mm !important;
    box-sizing: border-box !important;
    margin: 0 !important;
    padding: 7mm 9mm 6mm 9mm !important;
    overflow: hidden !important;
    max-width: 210mm !important;
}
.sheet > * { max-width: 192mm !important; }
table.items { width: 100% !important; max-width: 192mm !important; table-layout: fixed !important; }
/* WeasyPrint computes fixed table columns slightly tighter than the browser,
   so the last digits of Labour and Amount could touch. Shrink the type a
   little rather than the columns: the PDF is only the iOS fallback and the
   CA-pack export, and both read better with breathing room. */
table.items { font-size: 7.4pt !important; }
table.items thead th { font-size: 5.9pt !important; letter-spacing: 0.1em !important; }
table.items thead th .sub { font-size: 5.6pt !important; letter-spacing: 0.1em !important; }
.summary, .totals, .pay-table, .signoff, .trust, .footrule, .masthead, .parties, .items-wrap { max-width: 192mm !important; }
"""

# ── Font/resource cache ─────────────────────────────────────────────────────
# Google Fonts are fetched from CDN on every WeasyPrint call by default.
# This module-level cache means the CDN is hit only ONCE per server restart;
# all subsequent invoices in the same batch get fonts from RAM in microseconds.
import threading as _threading
_URL_CACHE: dict = {}
_URL_LOCK = _threading.Lock()


def _default_url_fetcher():
    """WeasyPrint >=66 replaced the dict-returning ``default_url_fetcher`` with
    the callable ``URLFetcher`` class (returns URLFetcherResponse). Support both."""
    from weasyprint import urls
    if hasattr(urls, "URLFetcher"):
        return urls.URLFetcher()
    return urls.default_url_fetcher  # WeasyPrint <66


def _cached_url_fetcher(url: str):
    """WeasyPrint URL fetcher with in-memory cache for Google Fonts CDN resources.

    Critical: the default fetcher may return an open file handle (``file_obj``
    in the legacy dict result, or the body stream of a URLFetcherResponse).
    If we cache and return the same object to multiple parallel threads, the
    first thread reads and closes the stream; every other thread crashes with
    "I/O operation on closed file". Fix: drain the stream to bytes at
    cache-write time and hand every caller its own copy of the result.
    """
    _CDN = ("fonts.googleapis.com", "fonts.gstatic.com")
    fetcher = _default_url_fetcher()
    if any(c in url for c in _CDN):
        with _URL_LOCK:
            cached = _URL_CACHE.get(url)
        if cached is not None:
            # fresh copy per caller — bytes are immutable, safe to share
            if isinstance(cached, tuple):
                body, headers, status = cached
                from weasyprint.urls import URLFetcherResponse
                return URLFetcherResponse(url, body, headers, status)
            return dict(cached)
        # Cache miss — fetch from network (happens once per unique URL per process restart)
        try:
            result = fetcher(url)
            if isinstance(result, dict):  # legacy WeasyPrint dict result
                if result.get("file_obj") is not None:
                    content = result["file_obj"].read()
                    result = {k: v for k, v in result.items() if k != "file_obj"}
                    result["string"] = content
                entry = result
            else:  # URLFetcherResponse — drain to bytes so it is safe for concurrent reuse
                try:
                    body = result.read()
                    entry = (body, result.headers, result.status)
                finally:
                    result.close()
        except Exception:
            from weasyprint import urls as _urls
            if hasattr(_urls, "URLFetcher"):
                entry = (b"", {"Content-Type": "text/css"}, 200)
            else:
                entry = {"string": b"", "mime_type": "text/css"}
        with _URL_LOCK:
            _URL_CACHE[url] = entry
        if isinstance(entry, tuple):
            body, headers, status = entry
            from weasyprint.urls import URLFetcherResponse
            return URLFetcherResponse(url, body, headers, status)
        return dict(entry)
    return fetcher(url)


def render_invoice_pdf(invoice: dict, show_full_pii: bool = True, template_format: str = None) -> bytes:
    """
    Convert an invoice to PDF bytes using WeasyPrint.
    Fonts are cached in-process so CDN is only hit once across all invoices in a batch.
    """
    from weasyprint import HTML, CSS  # imported lazily so the module loads without weasyprint installed
    from weasyprint.text.fonts import FontConfiguration

    html_content = render_invoice_html(
        invoice, show_full_pii=show_full_pii, template_format=template_format
    )
    font_config = FontConfiguration()
    # The editable templates now own their @page geometry. Only the legacy
    # e-invoice clone still needs the old hard clamp; applying it to v1/v2
    # would cut off their second page.
    stylesheets = [CSS(string=_PDF_CSS)] if invoice.get("irn") else []
    try:
        return (
            HTML(string=html_content, base_url=_TEMPLATE_DIR, url_fetcher=_cached_url_fetcher)
            .write_pdf(
                stylesheets=stylesheets,
                font_config=font_config,
            )
        )
    finally:
        # WeasyPrint writes per-render font subsets to /tmp/weasyprint-* and
        # only removes them in FontConfiguration.__del__, which can be delayed
        # by the document's reference cycle. Delete the folder now so printing
        # a bill leaves no font or PDF residue on the server.
        # WeasyPrint >=63 leaves _folder as None until a font is downloaded.
        folder = getattr(font_config, "_folder", None)
        if folder:
            shutil.rmtree(folder, ignore_errors=True)
