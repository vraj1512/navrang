"""
PDF Generation Service - Professional Approval/Delivery Challan

🎯 PHASE 4: Generate settlement voucher PDFs
Creates professional PDFs for settlements with complete branding
Updated Layout: Single Page, Samor Gold Style (Red Theme, Grid Layout)
Update: Added 6x6.2cm Box Sticker at the bottom
Update: Added QR Code for delivery confirmation tracking
"""
import html
import io
import logging
import re
import secrets
import os
from datetime import datetime
from reportlab.lib.pagesizes import A4, landscape

from app.utils.gold_rates import HALLMARK_RATE_PER_PIECE
from reportlab.lib.units import inch, cm, mm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Frame, PageTemplate, Image
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT, TA_JUSTIFY
import qrcode
from qrcode.image.pil import PilImage
from app.config import Config

# Delivery confirmation base URL from config
DELIVERY_BASE_URL = Config.DELIVERY_BASE_URL


# ==================== SECURITY FUNCTIONS ====================

# Maximum field lengths to prevent DoS in PDF generation
MAX_FIELD_LENGTHS = {
    'name': 100,
    'address': 200,
    'phone': 20,
    'gst_number': 20,
    'email': 100,
    'notes': 500,
    'remarks': 300,
    'city': 50,
    'pin_code': 10,
    'description': 200,
    'tracking_number': 50,
    'courier': 50,
}

# Dangerous HTML tags that should never appear in PDF content
DANGEROUS_HTML_TAGS = [
    'script', 'iframe', 'object', 'embed', 'link', 'meta',
    'style', 'form', 'input', 'button', 'javascript'
]

# Dangerous patterns in user input
DANGEROUS_PATTERNS = [
    r'javascript:',
    r'data:',
    r'vbscript:',
    r'onload=',
    r'onerror=',
    r'onclick=',
    r'<\s*!',
]


def sanitize_pdf_text(text: str, field_type: str = 'default') -> str:
    """
    Sanitize user input for safe embedding in PDF.

    Args:
        text: User-supplied text
        field_type: Type of field for length limits

    Returns:
        Sanitized text safe for PDF embedding
    """
    if text is None:
        return ''

    # Convert to string and strip whitespace
    text = str(text).strip()

    # Apply length limits
    max_length = MAX_FIELD_LENGTHS.get(field_type, MAX_FIELD_LENGTHS.get('default', 200))
    text = text[:max_length]

    # Remove dangerous HTML/JavaScript patterns
    for pattern in DANGEROUS_PATTERNS:
        text = re.sub(pattern, '', text, flags=re.IGNORECASE)

    # Remove dangerous HTML tags
    for tag in DANGEROUS_HTML_TAGS:
        # Remove opening tags
        text = re.sub(r'<\s*' + re.escape(tag) + r'\b[^>]*>', '', text, flags=re.IGNORECASE)
        # Remove closing tags
        text = re.sub(r'<\s*/\s*' + re.escape(tag) + r'\s*>', '', text, flags=re.IGNORECASE)

    # Escape HTML entities for Paragraph safety
    # Note: We don't use html.escape because we want to allow basic formatting like <b>, <i>, <br>
    # But we do escape dangerous characters
    text = text.replace('&', '&amp;')
    text = text.replace('<', '&lt;').replace('>', '&gt;')
    text = text.replace('"', '&quot;').replace("'", '&apos;')

    return text


def sanitize_pdf_number(value, default=0.0) -> float:
    """
    Validate and sanitize numeric values for PDF.

    Args:
        value: Value to sanitize
        default: Default value if invalid

    Returns:
        Safe float value
    """
    try:
        if value is None:
            return default
        # Convert to float and ensure it's not infinite or NaN
        result = float(value)
        if not (float('-inf') < result < float('inf')):
            return default
        # Limit to reasonable range (0 to 1 billion)
        return max(0, min(result, 1_000_000_000))
    except (ValueError, TypeError):
        return default


def sanitize_pdf_html(text: str, field_type: str = 'default') -> str:
    """
    Sanitize text that will be used with limited HTML tags (b, i, br, u).
    Allows basic formatting but removes dangerous content.

    Args:
        text: User-supplied text
        field_type: Type of field for length limits

    Returns:
        Sanitized text with safe HTML formatting only
    """
    if text is None:
        return ''

    text = str(text).strip()

    # Apply length limits first
    max_length = MAX_FIELD_LENGTHS.get(field_type, MAX_FIELD_LENGTHS.get('default', 200))
    text = text[:max_length]

    # Remove dangerous patterns
    for pattern in DANGEROUS_PATTERNS:
        text = re.sub(pattern, '', text, flags=re.IGNORECASE)

    # Remove dangerous HTML tags
    for tag in DANGEROUS_HTML_TAGS:
        text = re.sub(r'<\s*/\s*' + re.escape(tag) + r'\s*>', '', text, flags=re.IGNORECASE)
        text = re.sub(r'<\s*' + re.escape(tag) + r'\b[^>]*>', '', text, flags=re.IGNORECASE)

    # Only allow safe tags: b, i, u, br, p (with basic attributes)
    # Remove any tag attributes except for simple cases
    text = re.sub(r'<(b|i|u|br|p)\s+[^>]*>', r'<\1>', text, flags=re.IGNORECASE)

    # Escape script-like content in attributes
    text = html.escape(text)

    # Unescape safe tags (restore them)
    for tag in ['b', 'i', 'u', 'br', 'p']:
        text = text.replace(f'&lt;{tag}&gt;', f'<{tag}>')
        text = text.replace(f'&lt;/{tag}&gt;', f'</{tag}>')
        text = text.replace(f'&lt;{tag}/&gt;', f'<{tag}/>')
        text = text.replace(f'&lt;{tag} /&gt;', f'<{tag} />')

    return text


def validate_dict_field(data: dict, field: str, default='', field_type: str = 'default') -> str:
    """
    Safely extract and validate a field from a dictionary.

    Args:
        data: Source dictionary
        field: Field name
        default: Default value if missing or invalid
        field_type: Type of field for length limits

    Returns:
        Sanitized field value
    """
    if not isinstance(data, dict):
        return default

    value = data.get(field, default)
    return sanitize_pdf_text(value, field_type)


def generate_delivery_token() -> str:
    """Generate a secure unique token for delivery confirmation"""
    return secrets.token_urlsafe(32)


def delivery_token_expiry_iso() -> str:
    """Expiry (IST ISO) for a token issued now.

    Review #9: delivery tokens previously never expired. Mirrors
    app/routers/delivery.py DELIVERY_TOKEN_TTL_DAYS (kept in sync).
    """
    import os
    from datetime import timedelta

    from app.utils.datetime_utils import get_ist_now

    ttl_days = int(os.getenv("DELIVERY_TOKEN_TTL_DAYS", "90"))
    return (get_ist_now() + timedelta(days=ttl_days)).isoformat()


def generate_qr_code_image(url: str, size: int = 150) -> io.BytesIO:
    """
    Generate a QR code image for the given URL.

    Args:
        url: The URL to encode in the QR code
        size: Size of the QR code in pixels

    Returns:
        BytesIO buffer containing the PNG image
    """
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)

    img = qr.make_image(fill_color="black", back_color="white")

    # Resize to desired size
    img = img.resize((size, size))

    # Save to buffer
    buffer = io.BytesIO()
    img.save(buffer, format='PNG')
    buffer.seek(0)

    return buffer


def number_to_words(num):
    """Convert number to Indian rupees format in words"""
    try:
        if num is None:
            return "Zero Rupees Only"

        # Handle decimals
        rupees = int(num)
        paise = int(round((num - rupees) * 100))

        # Arrays for conversion
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
        teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']

        def convert_below_thousand(n):
            if n == 0:
                return ''
            elif n < 10:
                return ones[n]
            elif n < 20:
                return teens[n - 10]
            elif n < 100:
                return tens[n // 10] + (' ' + ones[n % 10] if n % 10 != 0 else '')
            else:
                return ones[n // 100] + ' Hundred' + (' ' + convert_below_thousand(n % 100) if n % 100 != 0 else '')

        if rupees == 0 and paise == 0:
            return 'Zero Rupees Only'

        # Indian number system: crore, lakh, thousand, hundred
        crore = rupees // 10000000
        rupees %= 10000000
        lakh = rupees // 100000
        rupees %= 100000
        thousand = rupees // 1000
        rupees %= 1000

        result = []
        if crore > 0:
            result.append(convert_below_thousand(crore) + ' Crore')
        if lakh > 0:
            result.append(convert_below_thousand(lakh) + ' Lakh')
        if thousand > 0:
            result.append(convert_below_thousand(thousand) + ' Thousand')
        if rupees > 0:
            result.append(convert_below_thousand(rupees))

        words = ' '.join(result)
        if not words:
            words = 'Zero'

        words += ' Rupees'

        if paise > 0:
            words += ' and ' + convert_below_thousand(paise) + ' Paise'

        return words + ' Only'
    except Exception as e:
        logging.error(f"Error in number_to_words: {e}")
        return "Amount in Words Error"

# Company details
COMPANY_NAME = "NAVRANG JEWELLERS"
COMPANY_ADDRESS = "Choksi Bazar, Junagadh, Gujarat 362001"
COMPANY_PHONE = "9429159819 / 9898235406"
COMPANY_EMAIL = "contact@navrangjewellers.com"
COMPANY_GST = "24AAKFN2459A1ZK"

# Samor Gold Style Theme Colors
THEME_COLOR = colors.HexColor('#8B0000')  # Dark Red/Maroon
LIGHT_THEME_COLOR = colors.HexColor('#FFF5F5')
BORDER_COLOR = colors.HexColor('#8B0000')


def generate_supplier_statement_pdf(supplier_data: dict, rows: list, summary: dict, period: dict) -> bytes:
    """
    Supplier gold STATEMENT (passbook) — chronological fine-metal tally for
    reconciling against a supplier's handwritten diary. Read-only; no DB writes.

    rows: list of dicts with keys:
        date (str dd/mm/yyyy), ref, particulars, purity, gross, net,
        fine_in (float), fine_out (float), balance (float)
    summary: opening, closing, total_in, total_out, count_in, count_out, cash_pending
    period: label (str)
    Returns: pdf_bytes
    """
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=landscape(A4),
        leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm, bottomMargin=12 * mm,
        title=f"Supplier Statement - {supplier_data.get('name', '')}",
    )
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle('stCell', parent=styles['Normal'], fontSize=7.5, leading=9)
    title_style = ParagraphStyle('stTitle', parent=styles['Title'], fontSize=15, textColor=THEME_COLOR, spaceAfter=1)
    h_style = ParagraphStyle('stH', parent=styles['Normal'], fontSize=10.5, spaceAfter=2)
    sub_style = ParagraphStyle('stSub', parent=styles['Normal'], fontSize=8.5, textColor=colors.HexColor('#555555'), leading=12)

    def g(x):
        try:
            return f"{float(x):,.3f}"
        except Exception:
            return "0.000"

    elems = [Paragraph(COMPANY_NAME, title_style),
             Paragraph("Supplier Gold Statement &mdash; Fine Metal Tally", h_style)]
    sup_line = f"<b>Supplier:</b> {sanitize_pdf_text(supplier_data.get('name', ''), 'name')}"
    if supplier_data.get('contact'):
        sup_line += f" &nbsp;&middot;&nbsp; <b>Contact:</b> {sanitize_pdf_text(str(supplier_data.get('contact')), 'phone')}"
    if supplier_data.get('gst_number'):
        sup_line += f" &nbsp;&middot;&nbsp; <b>GST:</b> {sanitize_pdf_text(str(supplier_data.get('gst_number')), 'gst_number')}"
    elems.append(Paragraph(sup_line, sub_style))
    elems.append(Paragraph(
        f"<b>Period:</b> {sanitize_pdf_text(str(period.get('label', 'All time')), 'description')}"
        f" &nbsp;&middot;&nbsp; <b>Generated:</b> {datetime.now().strftime('%d/%m/%Y %H:%M')}", sub_style))
    elems.append(Spacer(1, 4 * mm))

    header = ["Date", "Ref", "Particulars", "Purity", "Gross (g)", "Net (g)",
              "Fine In (+g)", "Fine Out (-g)", "Balance (g)"]
    data = [header]
    data.append(["", "", Paragraph("<b>Opening balance</b>", cell_style), "", "", "", "", "", g(summary.get('opening', 0))])
    for r in rows:
        data.append([
            r.get('date', ''),
            r.get('ref', ''),
            Paragraph(sanitize_pdf_text(str(r.get('particulars', '') or ''), 'description'), cell_style),
            str(r.get('purity', '') or ''),
            g(r['gross']) if r.get('gross') else '',
            g(r['net']) if r.get('net') else '',
            g(r['fine_in']) if r.get('fine_in') else '',
            g(r['fine_out']) if r.get('fine_out') else '',
            g(r.get('balance', 0)),
        ])
    data.append(["", "", Paragraph(f"<b>Totals</b> ({summary.get('count_in', 0)} in, {summary.get('count_out', 0)} out)", cell_style),
                 "", "", "", g(summary.get('total_in', 0)), g(summary.get('total_out', 0)), ""])
    data.append(["", "", Paragraph("<b>Closing balance (fine owed to supplier)</b>", cell_style),
                 "", "", "", "", "", g(summary.get('closing', 0))])

    col_widths = [22 * mm, 22 * mm, 69 * mm, 16 * mm, 22 * mm, 22 * mm, 24 * mm, 24 * mm, 26 * mm]
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), THEME_COLOR),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 8),
        ('FONTSIZE', (0, 1), (-1, -1), 7.5),
        ('ALIGN', (3, 1), (-1, -1), 'RIGHT'),
        ('GRID', (0, 0), (-1, -1), 0.3, colors.HexColor('#d9c9a8')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ROWBACKGROUNDS', (0, 2), (-1, -3), [colors.white, colors.HexColor('#fbf7ee')]),
        ('BACKGROUND', (0, 1), (-1, 1), colors.HexColor('#eef3ff')),
        ('BACKGROUND', (0, -2), (-1, -2), colors.HexColor('#fff3cd')),
        ('BACKGROUND', (0, -1), (-1, -1), colors.HexColor('#e7f5e9')),
        ('FONTNAME', (0, -2), (-1, -1), 'Helvetica-Bold'),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
    ]))
    elems.append(tbl)
    elems.append(Spacer(1, 4 * mm))

    note = ("Fine balance = Gold received (entries) &minus; Fine settled &minus; Fine returned. "
            "A positive closing balance is fine gold still owed to the supplier; a negative "
            "balance means the supplier has been over-settled.")
    if summary.get('cash_pending'):
        note += f" Cash balance (separate): Rs.{float(summary.get('cash_pending', 0)):,.2f}."
    elems.append(Paragraph(note, sub_style))
    elems.append(Spacer(1, 9 * mm))
    elems.append(Paragraph(
        "Verified against supplier diary by: ____________________ &nbsp;&nbsp; Date: __________ "
        "&nbsp;&nbsp; Supplier sign: ____________________", sub_style))

    doc.build(elems)
    buf.seek(0)
    return buf.getvalue()


def generate_settlement_pdf(settlement_data: dict, supplier_data: dict, is_pending: bool = False, delivery_token: str = None) -> tuple:
    """
    Generate a professional Approval/Delivery Challan PDF in Samor Gold style (Single Page)

    Args:
        settlement_data: Settlement data dictionary
        supplier_data: Supplier data dictionary
        is_pending: If True, add "PENDING APPROVAL" watermark (for staff downloads before admin approval)
        delivery_token: Unique token for QR code delivery confirmation (generated if not provided)

    Returns:
        Tuple of (pdf_bytes, delivery_token)
    """
    # Generate delivery token if not provided
    if not delivery_token:
        delivery_token = generate_delivery_token()

    buffer = io.BytesIO()

    # Reduced margins to ensure single page fit
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=20,
        leftMargin=20,
        topMargin=20,
        bottomMargin=20
    )

    story = []
    styles = getSampleStyleSheet()

    # --- Styles ---
    # Main Company Title
    title_style = ParagraphStyle(
        'CompanyTitle',
        parent=styles['Heading1'],
        fontName='Times-Bold',
        fontSize=28,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=32
    )

    # Company Subtitle/Details
    company_details_style = ParagraphStyle(
        'CompanyDetails',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_RIGHT,
        leading=14  # Increased spacing between address lines
    )

    # Header for boxes
    box_header_style = ParagraphStyle(
        'BoxHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8,
        textColor=THEME_COLOR,
        alignment=TA_LEFT
    )

    # Content for boxes
    box_content_style = ParagraphStyle(
        'BoxContent',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_LEFT,
        leading=12
    )

    # Terms text
    terms_style = ParagraphStyle(
        'Terms',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=7,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=9
    )

    # ==================== DATA PREPARATION ====================
    # Extract data securely with sanitization
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    full_voucher_id = settlement_data.get('id', 'N/A')
    # Use voucher_number if available (e.g., SET-25-0001), else fall back to UUID suffix
    voucher_number = settlement_data.get('voucher_number')
    if voucher_number:
        voucher_id = voucher_number  # Use human-readable voucher number
    else:
        voucher_id = full_voucher_id[-6:].upper() if len(full_voucher_id) > 6 else full_voucher_id.upper()
    raw_settlement_type = settlement_data.get('settlement_type', 'Fine')
    settlement_type = sanitize_pdf_text({
        'fine_metal': 'Fine Metal',
        'rate_cut': 'Rate Cut',
        'money': 'Money',
        'money_to_fine': 'Money to Fine',
    }.get(raw_settlement_type, raw_settlement_type))

    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError) as e:
        logging.warning(f"Date parsing failed for '{voucher_date}': {e}")
        formatted_date = voucher_date[:10] if isinstance(voucher_date, str) and len(voucher_date) >= 10 else 'N/A'

    # Sanitize all user-supplied data
    customer_name = validate_dict_field(supplier_data, 'name', 'N/A', 'name')
    phone = validate_dict_field(supplier_data, 'contact', 'N/A', 'phone')
    customer_gst = validate_dict_field(supplier_data, 'gst_number', 'N/A', 'gst_number')

    # Build complete address with city, state and pincode (sanitized)
    address_parts = []
    if supplier_data.get('address'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('address'), 'address'))
    if supplier_data.get('city'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('city'), 'city'))
    if supplier_data.get('state'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('state'), 'city'))
    if supplier_data.get('pin_code'):
        pincode = sanitize_pdf_text(supplier_data.get('pin_code'), 'pin_code')
        address_parts.append(pincode)
    customer_address = ', '.join(address_parts) if address_parts else 'N/A'

    # Financials - sanitize numeric values
    insurance_amount = sanitize_pdf_number(
        settlement_data.get('insurance_value')
        or settlement_data.get('fine_paid')
        or (settlement_data.get('cash_paid') if raw_settlement_type == 'money_to_fine' else None)
    )
    weight_grams = sanitize_pdf_number(settlement_data.get('amount'))
    courier_name = validate_dict_field(settlement_data, 'courier', '', 'courier')
    remarks = validate_dict_field(settlement_data, 'notes', '', 'notes')

    # ==================== HEADER LAYOUT ====================
    # Row 1: Logo/Name (Left) and Address/Contact (Right)

    # Left cell content: Name + Line
    company_name_para = Paragraph(COMPANY_NAME, title_style)
    # Right cell content: Address block - Increased font size and spacing
    address_block = f"""
    <b>{COMPANY_ADDRESS}</b><br/>
    Ph: {COMPANY_PHONE}<br/>
    Email: {COMPANY_EMAIL}<br/>
    <b>GSTIN: {COMPANY_GST}</b>
    """
    company_addr_para = Paragraph(address_block, company_details_style)

    header_data = [[company_name_para, company_addr_para]]
    # Adjusted column widths to push address further right for "Space"
    header_table = Table(header_data, colWidths=[4.0*inch, 3.5*inch])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (0,0), 0),
        ('RIGHTPADDING', (1,0), (1,0), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 15),
    ]))
    story.append(header_table)

    # ==================== PENDING APPROVAL WATERMARK (if applicable) ====================
    if is_pending:
        from reportlab.pdfgen import canvas
        from reportlab.lib.colors import Color

        # Create a watermark function
        def add_pending_watermark(canvas_obj, doc):
            """Add PENDING APPROVAL watermark diagonal across the page"""
            canvas_obj.saveState()
            canvas_obj.setFont("Helvetica-Bold", 60)
            canvas_obj.setFillColor(Color(1, 0, 0, alpha=0.15))  # Red with 15% opacity

            # Rotate canvas for diagonal text
            canvas_obj.translate(300, 400)
            canvas_obj.rotate(45)

            # Draw watermark text
            canvas_obj.drawCentredString(0, 0, "PENDING APPROVAL")
            canvas_obj.restoreState()

        # Override build to use our custom page template
        def build_with_watermark(doc, story):
            """Build document with watermark"""
            from reportlab.platypus import Frame
            page_width, page_height = A4

            # Create frame for content (leaving margins)
            frame = Frame(
                doc.leftMargin,
                doc.bottomMargin,
                page_width - doc.leftMargin - doc.rightMargin,
                page_height - doc.topMargin - doc.bottomMargin,
                leftPadding=0, rightPadding=0,
                topPadding=0, bottomPadding=0
            )

            # Create template with watermark
            template = PageTemplate(id='watermark', frames=[frame], onPage=add_pending_watermark)
            doc.addPageTemplates(template)

            # Build
            story_build = []
            for elem in story:
                story_build.append(elem)

            doc.build(story_build)

        # Use custom build with watermark
        build_with_watermark(doc, story)

        # Get PDF bytes
        pdf_bytes = buffer.getvalue()
        buffer.close()

        logging.info(f"✅ Professional PDF with PENDING APPROVAL watermark generated for {voucher_id} ({len(pdf_bytes)} bytes)")
        return pdf_bytes

    # ==================== CHALLAN STRIP ====================
    # Red strip with white text
    strip_text = Paragraph("<b>APPROVAL / DELIVERY CHALLAN</b>", ParagraphStyle('Strip', fontSize=12, textColor=colors.white, alignment=TA_CENTER))
    strip_table = Table([[strip_text]], colWidths=[7.5*inch])
    strip_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(strip_table)

    # ==================== CUSTOMER DETAILS GRID ====================
    info_data = [
        [
            Paragraph("CHALLAN NO:", box_header_style),
            Paragraph(f"<b>{voucher_id}</b>", box_content_style),
            Paragraph("DATE:", box_header_style),
            Paragraph(f"<b>{formatted_date}</b>", box_content_style)
        ],
        [
            Paragraph("CUSTOMER NAME:", box_header_style),
            Paragraph(f"<b>{customer_name.upper()}</b>", box_content_style),
            Paragraph("CUSTOMER GST:", box_header_style),
            Paragraph(f"{customer_gst}", box_content_style)
        ],
        [
            Paragraph("ADDRESS:", box_header_style),
            Paragraph(f"{customer_address}", box_content_style),
            Paragraph("PHONE:", box_header_style),
            Paragraph(f"{phone}", box_content_style)
        ]
    ]

    info_table = Table(info_data, colWidths=[1.2*inch, 3.3*inch, 1.2*inch, 1.8*inch])
    info_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR), # Label cols light red
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
    ]))
    story.append(info_table)

    # ==================== ITEM TABLE ====================
    # Headers
    items_header = [
        Paragraph("<b>S.No.</b>", ParagraphStyle('H_Center', parent=box_header_style, alignment=TA_CENTER)),
        Paragraph("<b>ITEM NAME / DESCRIPTION</b>", ParagraphStyle('H_Left', parent=box_header_style, alignment=TA_LEFT)),
        Paragraph("<b>GROSS WEIGHT</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT)),
        Paragraph("<b>AMOUNT (Rs.)</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT))
    ]

    # Data Row (User requested Insurance Amount to be in Amount column)
    item_row = [
        Paragraph("1", ParagraphStyle('C_Center', parent=box_content_style, alignment=TA_CENTER)),
        Paragraph(f"Fine Metal 24k999\n<i>({settlement_type})</i>", box_content_style),
        Paragraph(f"{weight_grams:.3f} gm", ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT)),
        Paragraph(f"{insurance_amount:,.2f}", ParagraphStyle('C_RightBold', parent=box_content_style, fontName='Helvetica-Bold', alignment=TA_RIGHT))
    ]

    # Empty rows to fill space
    empty_row = ["", "", "", ""]

    item_data = [items_header, item_row]
    # Reduced to 4 empty rows to ensure single page fits easily on all printers
    for _ in range(4):
        item_data.append(empty_row)

    # Total Row
    total_row = [
        "",
        Paragraph("<b>TOTAL</b>", ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT)),
        Paragraph(f"<b>{weight_grams:.3f} gm</b>", ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT)),
        Paragraph(f"<b>{insurance_amount:,.2f}</b>", ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT))
    ]
    item_data.append(total_row)

    item_table = Table(item_data, colWidths=[0.6*inch, 3.9*inch, 1.5*inch, 1.5*inch])
    item_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), LIGHT_THEME_COLOR), # Header bg
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('MINROWHEIGHT', (0,0), (-1,-1), 24), # Fixed row height
        ('TOPPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(item_table)

    # ==================== FOOTER SECTION ====================
    amount_in_words = number_to_words(insurance_amount)

    # Left Side Content
    courier_para = Paragraph(f"<b>Courier / Angadia:</b> {courier_name}", box_content_style)
    remarks_para = Paragraph(f"<b>Remarks:</b> {remarks}", box_content_style)

    # Approx Amount (Insurance Value)
    approx_amt_para = Paragraph(f"<b>Approx Amount / Insurance Value Rs.:</b> {insurance_amount:,.2f}",
                               ParagraphStyle('Amt', parent=box_content_style, fontSize=11, textColor=THEME_COLOR))

    words_para = Paragraph(f"<b>Amount in Words:</b><br/>{amount_in_words}",
                          ParagraphStyle('Words', parent=box_content_style, fontSize=9, leading=11))

    terms_text = """
    <b>NOTE:</b><br/>
    1. We are sending for your selection & approval.<br/>
    2. A proper sales bill will be sent to you after your final approval.<br/>
    3. Subject to Junagadh Jurisdiction.
    """
    terms_para = Paragraph(terms_text, terms_style)

    left_cell_data = [
        [courier_para],
        [remarks_para],
        [approx_amt_para],
        [words_para],
        [Spacer(1, 10)],
        [terms_para]
    ]
    left_subtable = Table(left_cell_data, colWidths=[4.8*inch])
    left_subtable.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('GRID', (0,0), (-1,2), 0.5, BORDER_COLOR), # Lines between rows
        ('LINEBELOW', (0,3), (0,3), 0.5, BORDER_COLOR),
    ]))

    # Right Side Content (Signature)
    sig_text = f"""
    <br/><br/>
    For, <b>{COMPANY_NAME}</b>
    <br/><br/><br/><br/><br/>
    <b>Authorized Signatory</b>
    """
    sig_para = Paragraph(sig_text, ParagraphStyle('Sig', parent=box_content_style, alignment=TA_CENTER))

    right_cell_data = [[sig_para]]
    right_subtable = Table(right_cell_data, colWidths=[2.7*inch])
    right_subtable.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
    ]))

    # Combine Left and Right into Footer Table
    footer_data = [[left_subtable, right_subtable]]
    footer_table = Table(footer_data, colWidths=[4.8*inch, 2.7*inch])
    footer_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (-1,-1), 0),
        ('RIGHTPADDING', (0,0), (-1,-1), 0),
        ('TOPPADDING', (0,0), (-1,-1), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 0),
    ]))
    story.append(footer_table)

    # Generated Timestamp (Tiny at bottom)
    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    timestamp = Paragraph(f"Generated: {generated_time} | System: Navrang Jewellers Management System",
                          ParagraphStyle('Tiny', parent=styles['Normal'], fontSize=6, textColor=colors.gray, alignment=TA_CENTER))
    story.append(Spacer(1, 5))
    story.append(timestamp)

    # ==================== TWO SEPARATE BOXES SIDE BY SIDE ====================
    # Box 1: PARCEL TAG (6.5cm x 7cm) - paste on parcel
    # Box 2: QR CODE (4cm x 7cm) - keep for scanning
    # Space between for easy cutting with scissors

    story.append(Spacer(1, 0.3*cm))

    # Styles for sticker - slightly smaller font for more content
    sticker_style_left = ParagraphStyle('StickerLeft', parent=styles['Normal'], fontName='Helvetica', fontSize=8, leading=10, alignment=TA_LEFT)
    sticker_style_center = ParagraphStyle('StickerCenter', parent=styles['Normal'], fontName='Helvetica', fontSize=8, leading=10, alignment=TA_CENTER)
    sticker_style_bold = ParagraphStyle('StickerBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=10, alignment=TA_CENTER)
    sticker_style_tiny = ParagraphStyle('StickerTiny', parent=styles['Normal'], fontName='Helvetica', fontSize=7, leading=8)

    # PARCEL BOX CONTENT - 6.5cm x 7cm - FULL ADDRESS, NO TRUNCATION
    # Split address into multiple lines if needed
    address_lines = []
    if len(customer_address) > 40:
        # Split at comma or space
        words = customer_address.split()
        current_line = ""
        for word in words:
            if len(current_line + " " + word) <= 45:
                current_line = (current_line + " " + word).strip()
            else:
                address_lines.append(current_line)
                current_line = word
        if current_line:
            address_lines.append(current_line)
    else:
        address_lines = [customer_address]

    parcel_content = [
        Paragraph(f"To: <b>{customer_name.upper()}</b>", sticker_style_left),
    ]
    # Add all address lines
    for line in address_lines[:3]:  # Max 3 lines
        parcel_content.append(Paragraph(line, sticker_style_tiny))
    parcel_content.append(Paragraph(f"MO: {phone}", sticker_style_left))
    parcel_content.append(Spacer(1, 3))
    parcel_content.append(Paragraph(f"INS: Rs. {insurance_amount:,.0f}", sticker_style_left))
    # Split amount in words if too long
    if len(amount_in_words) > 50:
        parcel_content.append(Paragraph(f"({amount_in_words[:50]}...)", sticker_style_tiny))
    else:
        parcel_content.append(Paragraph(f"({amount_in_words})", sticker_style_tiny))
    parcel_content.append(Spacer(1, 5))
    parcel_content.append(Paragraph("─" * 25, sticker_style_center))
    parcel_content.append(Paragraph(f"<b>{COMPANY_NAME}</b>", sticker_style_bold))
    parcel_content.append(Paragraph("CHOKSI BAZAR, JUNAGADH", sticker_style_center))
    parcel_content.append(Paragraph("9898235406 / 9429159819", sticker_style_center))
    parcel_content.append(Spacer(1, 3))
    parcel_content.append(Paragraph(f"<b>Voucher: {voucher_id}</b>", sticker_style_bold))

    # Generate QR code URL - Use /api/settlements/delivery/ which definitely routes to backend
    qr_url = f"{DELIVERY_BASE_URL}/api/delivery/settlement/{delivery_token}"
    qr_buffer = generate_qr_code_image(qr_url, size=90)

    # Create QR code image for PDF
    qr_image = Image(qr_buffer, width=2.5*cm, height=2.5*cm)

    # QR CODE BOX CONTENT - 4cm x 7cm
    qr_style_center = ParagraphStyle('QRCenter', parent=styles['Normal'], fontName='Helvetica', fontSize=7, leading=9, alignment=TA_CENTER)
    qr_style_bold = ParagraphStyle('QRBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=10, alignment=TA_CENTER)

    qr_content = [
        Spacer(1, 10),
        Paragraph("<b>SCAN TO</b>", qr_style_bold),
        Paragraph("<b>CONFIRM</b>", qr_style_bold),
        Paragraph("<b>DELIVERY</b>", qr_style_bold),
        Spacer(1, 8),
        qr_image,
        Spacer(1, 8),
        Paragraph(f"<b>{voucher_id}</b>", qr_style_bold),
        Spacer(1, 5),
        Paragraph("Scan QR code", qr_style_center),
        Paragraph("to confirm receipt", qr_style_center),
    ]

    # PARCEL BOX - 6.5cm x 7cm (slightly larger for full address)
    parcel_table = Table([[parcel_content]], colWidths=[6.5*cm], rowHeights=[7*cm])
    parcel_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 2, colors.black),      # Thick black border
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
    ]))

    # QR CODE BOX - 4cm x 7cm (same height as parcel)
    qr_table = Table([[qr_content]], colWidths=[4*cm], rowHeights=[7*cm])
    qr_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 2, THEME_COLOR),       # Maroon border
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
        ('LEFTPADDING', (0,0), (-1,-1), 3),
        ('RIGHTPADDING', (0,0), (-1,-1), 3),
        ('TOPPADDING', (0,0), (-1,-1), 3),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3),
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#FFF5F5')),
    ]))

    # COMBINED: Two boxes side by side with 0.5cm gap for cutting
    combined_data = [[parcel_table, Spacer(0.5*cm, 0), qr_table]]
    combined_table = Table(combined_data, colWidths=[6.5*cm, 0.5*cm, 4*cm])
    combined_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (-1,-1), 0),
        ('RIGHTPADDING', (0,0), (-1,-1), 0),
        ('TOPPADDING', (0,0), (-1,-1), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 0),
    ]))
    story.append(combined_table)

    # Cut instruction
    cut_instruction = Paragraph("Cut between boxes | Parcel box -> paste on package | QR box -> keep for scanning",
                                 ParagraphStyle('CutNote', parent=styles['Normal'], fontSize=6, textColor=colors.gray, alignment=TA_CENTER))
    story.append(Spacer(1, 2))
    story.append(cut_instruction)

    # Build PDF with optional watermark
    if is_pending:
        # Add PENDING APPROVAL watermark
        from reportlab.pdfgen import canvas
        from reportlab.lib.colors import Color

        # Create watermark function for onPage
        def add_pending_watermark(canvas_obj, doc):
            """Add PENDING APPROVAL watermark diagonal across the page"""
            canvas_obj.saveState()
            canvas_obj.setFont("Helvetica-Bold", 70)
            canvas_obj.setFillColor(Color(1, 0, 0, alpha=0.12))  # Red with 12% opacity

            # Get page dimensions
            page_width, page_height = A4

            # Position for diagonal watermark (center of page)
            canvas_obj.translate(page_width / 2, page_height / 2)
            canvas_obj.rotate(45)

            # Draw watermark text centered
            text_width = canvas_obj.stringWidth("PENDING APPROVAL", "Helvetica-Bold", 70)
            canvas_obj.drawCentredString(0, 0, "PENDING APPROVAL")

            # Also draw a smaller one at top for visibility
            canvas_obj.restoreState()
            canvas_obj.saveState()
            canvas_obj.setFont("Helvetica-Bold", 16)
            canvas_obj.setFillColor(Color(1, 0, 0, alpha=0.8))
            canvas_obj.drawString(20, page_height - 50, "*** PENDING APPROVAL ***")

            canvas_obj.restoreState()

        # Build with watermark
        doc.build(story, onFirstPage=add_pending_watermark, onLaterPages=add_pending_watermark)
    else:
        # Normal build without watermark
        doc.build(story)

    pdf_bytes = buffer.getvalue()
    buffer.close()

    status_text = "with PENDING APPROVAL watermark" if is_pending else "approved"
    logging.info(f"✅ Professional Samor-Style PDF generated ({status_text}) for {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes, delivery_token


def generate_jama_chitti_pdf(payment_data: dict, order_data: dict) -> bytes:
    """
    Generate a professional Jama Chitti (Payment Receipt) PDF for order payments.

    Jama Chitti (જમા ચીઠ્ઠી) = Payment receipt in Gujarati jewellery business

    Args:
        payment_data: OrderPayment dict with payment details
        order_data: Order dict with order details

    Returns:
        PDF as bytes
    """
    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=25,
        leftMargin=25,
        topMargin=25,
        bottomMargin=25
    )

    story = []
    styles = getSampleStyleSheet()

    # --- Styles ---
    title_style = ParagraphStyle(
        'CompanyTitle',
        parent=styles['Heading1'],
        fontName='Times-Bold',
        fontSize=26,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=30
    )

    receipt_title_style = ParagraphStyle(
        'ReceiptTitle',
        parent=styles['Heading2'],
        fontName='Helvetica-Bold',
        fontSize=16,
        textColor=colors.white,
        alignment=TA_CENTER,
        leading=20
    )

    company_details_style = ParagraphStyle(
        'CompanyDetails',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_RIGHT,
        leading=14
    )

    box_header_style = ParagraphStyle(
        'BoxHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        textColor=THEME_COLOR,
        alignment=TA_LEFT
    )

    box_content_style = ParagraphStyle(
        'BoxContent',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=11,
        textColor=colors.black,
        alignment=TA_LEFT,
        leading=14
    )

    amount_style = ParagraphStyle(
        'Amount',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=18,
        textColor=THEME_COLOR,
        alignment=TA_CENTER,
        leading=22
    )

    # ==================== DATA PREPARATION ====================
    # Sanitize all user input fields
    receipt_number = validate_dict_field(payment_data, 'receipt_number', 'N/A')
    order_number = validate_dict_field(payment_data, 'order_number', 'N/A')
    customer_name = validate_dict_field(payment_data, 'customer_name', 'N/A', 'name')
    customer_phone = validate_dict_field(payment_data, 'customer_phone', 'N/A', 'phone')

    payment_date = payment_data.get('payment_date', '')
    try:
        date_obj = datetime.fromisoformat(payment_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError) as e:
        logging.warning(f"Payment date parsing failed for '{payment_date}': {e}")
        formatted_date = payment_date[:10] if payment_date else 'N/A'

    # Sanitize numeric values
    amount = sanitize_pdf_number(payment_data.get('amount'))
    payment_method = sanitize_pdf_text(payment_data.get('payment_method', 'cash')).upper()

    order_total = sanitize_pdf_number(payment_data.get('order_total'))
    previous_paid = sanitize_pdf_number(payment_data.get('previous_paid'))
    total_paid_after = sanitize_pdf_number(payment_data.get('total_paid_after'))
    balance_after = sanitize_pdf_number(payment_data.get('balance_after'))

    notes = validate_dict_field(payment_data, 'notes', '', 'notes')
    received_by = validate_dict_field(payment_data, 'received_by_name', 'Staff', 'name')

    # Gold payment details - with sanitization
    is_gold_payment = payment_data.get('is_gold_payment', False)
    gold_weight = sanitize_pdf_number(payment_data.get('gold_weight_grams'))
    gold_purity = sanitize_pdf_text(payment_data.get('gold_purity', ''))
    gold_rate = sanitize_pdf_number(payment_data.get('gold_rate_used'))
    gold_value = sanitize_pdf_number(payment_data.get('gold_value'))

    # ==================== HEADER ====================
    company_name_para = Paragraph(COMPANY_NAME, title_style)
    address_block = f"""
    <b>{COMPANY_ADDRESS}</b><br/>
    Ph: {COMPANY_PHONE}<br/>
    <b>GSTIN: {COMPANY_GST}</b>
    """
    company_addr_para = Paragraph(address_block, company_details_style)

    header_data = [[company_name_para, company_addr_para]]
    header_table = Table(header_data, colWidths=[4.0*inch, 3.5*inch])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (0,0), 0),
        ('RIGHTPADDING', (1,0), (1,0), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 12),
    ]))
    story.append(header_table)

    # ==================== RECEIPT TITLE STRIP ====================
    # Bilingual title: English and Gujarati
    strip_text = Paragraph("<b>PAYMENT RECEIPT / જમા ચીઠ્ઠી (JAMA CHITTI)</b>", receipt_title_style)
    strip_table = Table([[strip_text]], colWidths=[7.5*inch])
    strip_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(strip_table)
    story.append(Spacer(1, 10))

    # ==================== RECEIPT & ORDER INFO ====================
    info_data = [
        [
            Paragraph("RECEIPT NO:", box_header_style),
            Paragraph(f"<b>{receipt_number}</b>", box_content_style),
            Paragraph("DATE:", box_header_style),
            Paragraph(f"<b>{formatted_date}</b>", box_content_style)
        ],
        [
            Paragraph("ORDER NO:", box_header_style),
            Paragraph(f"<b>{order_number}</b>", box_content_style),
            Paragraph("PAYMENT MODE:", box_header_style),
            Paragraph(f"<b>{payment_method}</b>", box_content_style)
        ],
        [
            Paragraph("CUSTOMER:", box_header_style),
            Paragraph(f"<b>{customer_name.upper()}</b>", box_content_style),
            Paragraph("PHONE:", box_header_style),
            Paragraph(f"{customer_phone}", box_content_style)
        ]
    ]

    info_table = Table(info_data, colWidths=[1.2*inch, 3.0*inch, 1.4*inch, 1.9*inch])
    info_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
    ]))
    story.append(info_table)
    story.append(Spacer(1, 15))

    # ==================== PAYMENT AMOUNT (BIG) ====================
    amount_in_words = number_to_words(amount)

    amount_box_data = [
        [Paragraph("AMOUNT RECEIVED / રકમ મળેલ:", box_header_style)],
        [Paragraph(f"Rs. {amount:,.2f}", amount_style)],
        [Paragraph(f"({amount_in_words})", ParagraphStyle('Words', parent=box_content_style, fontSize=10, alignment=TA_CENTER))]
    ]

    amount_table = Table(amount_box_data, colWidths=[7.5*inch])
    amount_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 1.5, THEME_COLOR),
        ('BACKGROUND', (0,0), (-1,-1), LIGHT_THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 10),
        ('BOTTOMPADDING', (0,0), (-1,-1), 10),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
    ]))
    story.append(amount_table)
    story.append(Spacer(1, 15))

    # ==================== GOLD PAYMENT DETAILS (if applicable) ====================
    if is_gold_payment and gold_weight:
        gold_data = [
            [
                Paragraph("GOLD PAYMENT DETAILS:", box_header_style),
                "", "", ""
            ],
            [
                Paragraph("Weight:", box_header_style),
                Paragraph(f"{gold_weight:.3f} grams", box_content_style),
                Paragraph("Purity:", box_header_style),
                Paragraph(f"{gold_purity or '22K'}", box_content_style)
            ],
            [
                Paragraph("Rate Used:", box_header_style),
                Paragraph(f"Rs. {gold_rate:,.2f}/gram", box_content_style),
                Paragraph("Gold Value:", box_header_style),
                Paragraph(f"Rs. {gold_value:,.2f}", box_content_style)
            ]
        ]

        gold_table = Table(gold_data, colWidths=[1.2*inch, 2.55*inch, 1.2*inch, 2.55*inch])
        gold_table.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
            ('SPAN', (0,0), (-1,0)),
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor('#FFD700')),
            ('BACKGROUND', (0,1), (0,-1), LIGHT_THEME_COLOR),
            ('BACKGROUND', (2,1), (2,-1), LIGHT_THEME_COLOR),
            ('TOPPADDING', (0,0), (-1,-1), 6),
            ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ]))
        story.append(gold_table)
        story.append(Spacer(1, 15))

    # ==================== PAYMENT SUMMARY ====================
    summary_data = [
        [
            Paragraph("ORDER TOTAL:", box_header_style),
            Paragraph(f"Rs. {order_total:,.2f}", ParagraphStyle('Right', parent=box_content_style, alignment=TA_RIGHT))
        ],
        [
            Paragraph("PREVIOUSLY PAID:", box_header_style),
            Paragraph(f"Rs. {previous_paid:,.2f}", ParagraphStyle('Right', parent=box_content_style, alignment=TA_RIGHT))
        ],
        [
            Paragraph("THIS PAYMENT:", box_header_style),
            Paragraph(f"Rs. {amount:,.2f}", ParagraphStyle('RightBold', parent=box_content_style, fontName='Helvetica-Bold', alignment=TA_RIGHT))
        ],
        [
            Paragraph("<b>TOTAL PAID TO DATE:</b>", box_header_style),
            Paragraph(f"<b>Rs. {total_paid_after:,.2f}</b>", ParagraphStyle('RightBold', parent=box_content_style, alignment=TA_RIGHT))
        ],
        [
            Paragraph("<b>BALANCE REMAINING:</b>", ParagraphStyle('RedHeader', parent=box_header_style, textColor=colors.red)),
            Paragraph(f"<b>Rs. {balance_after:,.2f}</b>", ParagraphStyle('RightRed', parent=box_content_style, textColor=colors.red, fontName='Helvetica-Bold', alignment=TA_RIGHT))
        ]
    ]

    summary_table = Table(summary_data, colWidths=[4.0*inch, 3.5*inch])
    summary_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('LINEABOVE', (0,-2), (-1,-2), 1.5, BORDER_COLOR),
    ]))
    story.append(summary_table)
    story.append(Spacer(1, 15))

    # ==================== NOTES ====================
    if notes:
        notes_data = [[Paragraph(f"<b>Notes:</b> {notes}", box_content_style)]]
        notes_table = Table(notes_data, colWidths=[7.5*inch])
        notes_table.setStyle(TableStyle([
            ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
            ('TOPPADDING', (0,0), (-1,-1), 8),
            ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ]))
        story.append(notes_table)
        story.append(Spacer(1, 15))

    # ==================== FOOTER / SIGNATURE ====================
    footer_data = [
        [
            Paragraph(f"<b>Received By:</b> {received_by}", box_content_style),
            Paragraph(f"""
            For, <b>{COMPANY_NAME}</b>
            <br/><br/><br/>
            <b>Authorized Signatory</b>
            """, ParagraphStyle('Sig', parent=box_content_style, alignment=TA_CENTER))
        ]
    ]

    footer_table = Table(footer_data, colWidths=[4.0*inch, 3.5*inch])
    footer_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (0,0), 'TOP'),
        ('VALIGN', (1,0), (1,0), 'BOTTOM'),
        ('TOPPADDING', (0,0), (-1,-1), 10),
        ('BOTTOMPADDING', (0,0), (-1,-1), 10),
        ('MINROWHEIGHT', (0,0), (-1,-1), 80),
    ]))
    story.append(footer_table)

    # ==================== TIMESTAMP ====================
    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    timestamp = Paragraph(
        f"Generated: {generated_time} | This is a computer-generated receipt | Navrang Jewellers Management System",
        ParagraphStyle('Tiny', parent=styles['Normal'], fontSize=7, textColor=colors.gray, alignment=TA_CENTER)
    )
    story.append(Spacer(1, 10))
    story.append(timestamp)

    # ==================== CUSTOMER COPY STRIP ====================
    story.append(Spacer(1, 20))
    copy_text = Paragraph("<b>--- CUSTOMER COPY / ગ્રાહક નકલ ---</b>",
                         ParagraphStyle('Copy', parent=styles['Normal'], fontSize=10, textColor=colors.gray, alignment=TA_CENTER))
    story.append(copy_text)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Jama Chitti PDF generated for {receipt_number} - ₹{amount:,.2f} ({len(pdf_bytes)} bytes)")
    return pdf_bytes


def generate_order_receipt_pdf(order_data: dict) -> bytes:
    """
    Generate a professional Order Receipt PDF with item details and images.

    Args:
        order_data: Order dict with full order details including items

    Returns:
        PDF as bytes
    """
    from reportlab.platypus import Image as RLImage
    import requests
    from io import BytesIO
    import os

    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=25,
        leftMargin=25,
        topMargin=25,
        bottomMargin=25
    )

    story = []
    styles = getSampleStyleSheet()

    # --- Styles ---
    title_style = ParagraphStyle(
        'CompanyTitle',
        parent=styles['Heading1'],
        fontName='Times-Bold',
        fontSize=26,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=30
    )

    receipt_title_style = ParagraphStyle(
        'ReceiptTitle',
        parent=styles['Heading2'],
        fontName='Helvetica-Bold',
        fontSize=16,
        textColor=colors.white,
        alignment=TA_CENTER,
        leading=20
    )

    company_details_style = ParagraphStyle(
        'CompanyDetails',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_RIGHT,
        leading=14
    )

    box_header_style = ParagraphStyle(
        'BoxHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        textColor=THEME_COLOR,
        alignment=TA_LEFT
    )

    box_content_style = ParagraphStyle(
        'BoxContent',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_LEFT,
        leading=12
    )

    # ==================== DATA PREPARATION ====================
    # Sanitize all user input fields
    order_number = validate_dict_field(order_data, 'order_number', 'N/A')
    customer_name = validate_dict_field(order_data, 'customer_name', 'N/A', 'name')
    customer_phone = validate_dict_field(order_data, 'customer_phone', 'N/A', 'phone')
    customer_address = validate_dict_field(order_data, 'customer_address', 'N/A', 'address')

    order_date = order_data.get('created_at', '')
    try:
        date_obj = datetime.fromisoformat(order_date.replace('Z', '+00:00'))
        formatted_order_date = date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError) as e:
        logging.warning(f"Order date parsing failed for '{order_date}': {e}")
        formatted_order_date = order_date[:10] if order_date else 'N/A'

    delivery_date = order_data.get('expected_delivery_date', '')
    try:
        del_date_obj = datetime.fromisoformat(delivery_date.replace('Z', '+00:00'))
        formatted_delivery_date = del_date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError) as e:
        logging.warning(f"Delivery date parsing failed for '{delivery_date}': {e}")
        formatted_delivery_date = delivery_date[:10] if delivery_date else 'N/A'

    status = sanitize_pdf_text(order_data.get('status', 'booked')).upper()
    items = order_data.get('items', [])

    # Sanitize numeric values
    subtotal = sanitize_pdf_number(order_data.get('subtotal'))
    discount_amount = sanitize_pdf_number(order_data.get('discount_amount'))
    grand_total = sanitize_pdf_number(order_data.get('grand_total'))
    total_paid = sanitize_pdf_number(order_data.get('total_paid'))
    balance_remaining = sanitize_pdf_number(order_data.get('balance_remaining'))
    payment_percentage = sanitize_pdf_number(order_data.get('payment_percentage'))

    special_instructions = validate_dict_field(order_data, 'special_instructions', '', 'notes')

    # ==================== HEADER ====================
    company_name_para = Paragraph(COMPANY_NAME, title_style)
    address_block = f"""
    <b>{COMPANY_ADDRESS}</b><br/>
    Ph: {COMPANY_PHONE}<br/>
    <b>GSTIN: {COMPANY_GST}</b>
    """
    company_addr_para = Paragraph(address_block, company_details_style)

    header_data = [[company_name_para, company_addr_para]]
    header_table = Table(header_data, colWidths=[4.0*inch, 3.5*inch])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (0,0), 0),
        ('RIGHTPADDING', (1,0), (1,0), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 12),
    ]))
    story.append(header_table)

    # ==================== ORDER TITLE STRIP ====================
    strip_text = Paragraph("<b>ORDER RECEIPT / ઓર્ડર રસીદ</b>", receipt_title_style)
    strip_table = Table([[strip_text]], colWidths=[7.5*inch])
    strip_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(strip_table)
    story.append(Spacer(1, 10))

    # ==================== ORDER & CUSTOMER INFO ====================
    info_data = [
        [
            Paragraph("ORDER NO:", box_header_style),
            Paragraph(f"<b>{order_number}</b>", box_content_style),
            Paragraph("DATE:", box_header_style),
            Paragraph(f"<b>{formatted_order_date}</b>", box_content_style)
        ],
        [
            Paragraph("STATUS:", box_header_style),
            Paragraph(f"<b>{status}</b>", box_content_style),
            Paragraph("DELIVERY DATE:", box_header_style),
            Paragraph(f"<b>{formatted_delivery_date}</b>", box_content_style)
        ],
        [
            Paragraph("CUSTOMER:", box_header_style),
            Paragraph(f"<b>{customer_name.upper()}</b>", box_content_style),
            Paragraph("PHONE:", box_header_style),
            Paragraph(f"{customer_phone}", box_content_style)
        ]
    ]

    if customer_address and customer_address != 'N/A':
        info_data.append([
            Paragraph("ADDRESS:", box_header_style),
            Paragraph(f"{customer_address}", box_content_style),
            "", ""
        ])

    info_table = Table(info_data, colWidths=[1.2*inch, 3.0*inch, 1.4*inch, 1.9*inch])
    info_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
    ]))
    story.append(info_table)
    story.append(Spacer(1, 12))

    # ==================== ORDER ITEMS TABLE ====================
    items_header = [
        Paragraph("<b>S.No</b>", ParagraphStyle('H_Center', parent=box_header_style, alignment=TA_CENTER)),
        Paragraph("<b>ITEM DESCRIPTION</b>", box_header_style),
        Paragraph("<b>WEIGHT</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT)),
        Paragraph("<b>RATE</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT)),
        Paragraph("<b>AMOUNT</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT))
    ]

    items_data = [items_header]

    for idx, item in enumerate(items, 1):
        # Sanitize item data
        item_type = sanitize_pdf_text(item.get('item_type', 'Item'))
        purity = sanitize_pdf_text(item.get('purity', '22K'))
        item_desc = f"{item_type.upper()} ({purity})"
        if item.get('description'):
            desc = sanitize_pdf_text(item['description'])
            item_desc += f"\n{desc[:50]}"

        # Sanitize numeric values
        weight = sanitize_pdf_number(item.get('estimated_weight_grams'))
        rate = sanitize_pdf_number(item.get('locked_gold_rate'))
        total = sanitize_pdf_number(item.get('item_total'))

        row = [
            Paragraph(str(idx), ParagraphStyle('C_Center', parent=box_content_style, alignment=TA_CENTER)),
            Paragraph(item_desc, box_content_style),
            Paragraph(f"{weight:.2f}g", ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT)),
            Paragraph(f"Rs. {rate:,.0f}", ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT)),
            Paragraph(f"Rs. {total:,.2f}", ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT, fontName='Helvetica-Bold'))
        ]
        items_data.append(row)

    items_table = Table(items_data, colWidths=[0.5*inch, 3.0*inch, 1.0*inch, 1.0*inch, 2.0*inch])
    items_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), LIGHT_THEME_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(items_table)
    story.append(Spacer(1, 12))

    # ==================== FINANCIAL SUMMARY ====================
    summary_data = [
        [
            Paragraph("SUBTOTAL:", box_header_style),
            Paragraph(f"Rs. {subtotal:,.2f}", ParagraphStyle('Right', parent=box_content_style, alignment=TA_RIGHT))
        ]
    ]

    if discount_amount > 0:
        summary_data.append([
            Paragraph(f"DISCOUNT ({order_data.get('discount_percent', 0)}%):", box_header_style),
            Paragraph(f"- Rs. {discount_amount:,.2f}", ParagraphStyle('Right', parent=box_content_style, alignment=TA_RIGHT, textColor=colors.red))
        ])

    summary_data.extend([
        [
            Paragraph("<b>GRAND TOTAL:</b>", box_header_style),
            Paragraph(f"<b>Rs. {grand_total:,.2f}</b>", ParagraphStyle('RightBold', parent=box_content_style, alignment=TA_RIGHT, fontName='Helvetica-Bold', fontSize=12))
        ],
        [
            Paragraph("AMOUNT PAID:", box_header_style),
            Paragraph(f"Rs. {total_paid:,.2f} ({payment_percentage:.0f}%)", ParagraphStyle('Right', parent=box_content_style, alignment=TA_RIGHT, textColor=colors.green))
        ],
        [
            Paragraph("<b>BALANCE DUE:</b>", ParagraphStyle('RedHeader', parent=box_header_style, textColor=colors.red)),
            Paragraph(f"<b>Rs. {balance_remaining:,.2f}</b>", ParagraphStyle('RightRed', parent=box_content_style, alignment=TA_RIGHT, textColor=colors.red, fontName='Helvetica-Bold', fontSize=12))
        ]
    ])

    summary_table = Table(summary_data, colWidths=[5.0*inch, 2.5*inch])
    summary_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('LINEABOVE', (0,-2), (-1,-2), 1.5, BORDER_COLOR),
    ]))
    story.append(summary_table)
    story.append(Spacer(1, 12))

    # ==================== SPECIAL INSTRUCTIONS ====================
    if special_instructions:
        inst_data = [[Paragraph(f"<b>Special Instructions:</b><br/>{special_instructions}", box_content_style)]]
        inst_table = Table(inst_data, colWidths=[7.5*inch])
        inst_table.setStyle(TableStyle([
            ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
            ('BACKGROUND', (0,0), (-1,-1), colors.HexColor('#FFFACD')),
            ('TOPPADDING', (0,0), (-1,-1), 8),
            ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ]))
        story.append(inst_table)
        story.append(Spacer(1, 12))

    # ==================== TERMS & CONDITIONS ====================
    terms_text = """
    <b>TERMS & CONDITIONS:</b><br/>
    1. Delivery date is approximate and may vary based on production schedule.<br/>
    2. Final weight and billing will be done at the time of delivery.<br/>
    3. Advance paid is non-refundable for custom orders.<br/>
    4. Items will not be delivered unless full payment is received.<br/>
    5. Please check items carefully at the time of delivery.<br/>
    6. Subject to Junagadh Jurisdiction.
    """
    terms_para = Paragraph(terms_text, ParagraphStyle('Terms', parent=box_content_style, fontSize=8, leading=10))

    terms_table = Table([[terms_para]], colWidths=[7.5*inch])
    terms_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(terms_table)
    story.append(Spacer(1, 15))

    # ==================== SIGNATURE ====================
    sig_data = [
        [
            Paragraph("<b>Customer Signature</b><br/><br/><br/>___________________", box_content_style),
            Paragraph(f"For, <b>{COMPANY_NAME}</b><br/><br/><br/><b>Authorized Signatory</b>", ParagraphStyle('Sig', parent=box_content_style, alignment=TA_CENTER))
        ]
    ]

    sig_table = Table(sig_data, colWidths=[3.75*inch, 3.75*inch])
    sig_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
        ('TOPPADDING', (0,0), (-1,-1), 10),
        ('BOTTOMPADDING', (0,0), (-1,-1), 10),
        ('MINROWHEIGHT', (0,0), (-1,-1), 60),
    ]))
    story.append(sig_table)

    # ==================== TIMESTAMP ====================
    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    timestamp = Paragraph(
        f"Generated: {generated_time} | This is a computer-generated order receipt | Navrang Jewellers Management System",
        ParagraphStyle('Tiny', parent=styles['Normal'], fontSize=7, textColor=colors.gray, alignment=TA_CENTER)
    )
    story.append(Spacer(1, 10))
    story.append(timestamp)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Order Receipt PDF generated for {order_number} ({len(pdf_bytes)} bytes)")
    return pdf_bytes


def generate_supplier_return_pdf(return_data: dict, supplier_data: dict, entry_data: dict = None, delivery_token: str = None) -> tuple:
    """
    Generate a professional Supplier Return Voucher PDF
    Similar to settlement voucher but for returning faulty/damaged items to suppliers

    Args:
        return_data: Return data dictionary
        supplier_data: Supplier data dictionary
        entry_data: Optional entry data dictionary
        delivery_token: Unique token for QR code delivery confirmation (generated if not provided)

    Returns:
        Tuple of (pdf_bytes, delivery_token)
    """
    # Generate delivery token if not provided
    if not delivery_token:
        delivery_token = generate_delivery_token()

    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=20,
        leftMargin=20,
        topMargin=20,
        bottomMargin=20
    )

    story = []
    styles = getSampleStyleSheet()

    # --- Styles ---
    title_style = ParagraphStyle(
        'CompanyTitle',
        parent=styles['Heading1'],
        fontName='Times-Bold',
        fontSize=28,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=32
    )

    company_details_style = ParagraphStyle(
        'CompanyDetails',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_RIGHT,
        leading=14
    )

    box_header_style = ParagraphStyle(
        'BoxHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8,
        textColor=THEME_COLOR,
        alignment=TA_LEFT
    )

    box_content_style = ParagraphStyle(
        'BoxContent',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_LEFT,
        leading=12
    )

    terms_style = ParagraphStyle(
        'Terms',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=7,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=9
    )

    # ==================== DATA PREPARATION ====================
    return_date = return_data.get('return_date', datetime.now().isoformat())
    full_return_id = return_data.get('id', 'N/A')
    return_id = full_return_id[-6:] if len(full_return_id) > 6 else full_return_id

    try:
        date_obj = datetime.fromisoformat(return_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError) as e:
        logging.warning(f"Return date parsing failed for '{return_date}': {e}")
        formatted_date = return_date[:10] if isinstance(return_date, str) and len(return_date) >= 10 else 'N/A'

    # Sanitize all user input
    supplier_name = validate_dict_field(supplier_data, 'name',
                                       validate_dict_field(return_data, 'supplier_name', 'N/A', 'name'), 'name')
    phone = validate_dict_field(supplier_data, 'contact', 'N/A', 'phone')
    supplier_gst = validate_dict_field(supplier_data, 'gst_number', 'N/A', 'gst_number')

    # Build complete address with city, state and pincode (sanitized)
    address_parts = []
    if supplier_data.get('address'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('address'), 'address'))
    if supplier_data.get('city'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('city'), 'city'))
    if supplier_data.get('state'):
        address_parts.append(sanitize_pdf_text(supplier_data.get('state'), 'city'))
    if supplier_data.get('pin_code'):
        pincode = sanitize_pdf_text(supplier_data.get('pin_code'), 'pin_code')
        address_parts.append(pincode)
    supplier_address = ', '.join(address_parts) if address_parts else 'N/A'

    # Return details - sanitized
    return_reason = sanitize_pdf_text(return_data.get('return_reason', 'faulty')).upper()
    insurance_amount = sanitize_pdf_number(return_data.get('insurance_value'))
    weight_grams = sanitize_pdf_number(return_data.get('fine_metal_returned'))
    courier_name = validate_dict_field(return_data, 'courier', 'N/A', 'courier')
    tracking_number = validate_dict_field(return_data, 'tracking_number', 'Pending', 'tracking_number')
    remarks = validate_dict_field(return_data, 'return_notes', '', 'notes')

    # Item details - sanitized
    item_description = validate_dict_field(return_data, 'item_description', 'Item description not available')
    purity = sanitize_pdf_text(return_data.get('purity', ''))
    gross_weight = sanitize_pdf_number(return_data.get('gross_weight'))
    net_weight = sanitize_pdf_number(return_data.get('net_weight'))

    # ==================== HEADER LAYOUT ====================
    company_name_para = Paragraph(COMPANY_NAME, title_style)
    address_block = f"""
    <b>{COMPANY_ADDRESS}</b><br/>
    Ph: {COMPANY_PHONE}<br/>
    Email: {COMPANY_EMAIL}<br/>
    <b>GSTIN: {COMPANY_GST}</b>
    """
    company_addr_para = Paragraph(address_block, company_details_style)

    header_data = [[company_name_para, company_addr_para]]
    header_table = Table(header_data, colWidths=[4.0*inch, 3.5*inch])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (0,0), 0),
        ('RIGHTPADDING', (1,0), (1,0), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 15),
    ]))
    story.append(header_table)

    # ==================== RETURN CHALLAN STRIP ====================
    strip_text = Paragraph("<b>SUPPLIER RETURN VOUCHER</b>", ParagraphStyle('Strip', fontSize=12, textColor=colors.white, alignment=TA_CENTER))
    strip_table = Table([[strip_text]], colWidths=[7.5*inch])
    strip_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(strip_table)

    # ==================== RETURN DETAILS GRID ====================
    info_data = [
        [
            Paragraph("RETURN VOUCHER NO:", box_header_style),
            Paragraph(f"<b>RV-{return_id}</b>", box_content_style),
            Paragraph("DATE:", box_header_style),
            Paragraph(f"<b>{formatted_date}</b>", box_content_style)
        ],
        [
            Paragraph("SUPPLIER NAME:", box_header_style),
            Paragraph(f"<b>{supplier_name.upper()}</b>", box_content_style),
            Paragraph("SUPPLIER GST:", box_header_style),
            Paragraph(f"{supplier_gst}", box_content_style)
        ],
        [
            Paragraph("CONTACT:", box_header_style),
            Paragraph(f"{phone}", box_content_style),
            Paragraph("RETURN REASON:", box_header_style),
            Paragraph(f"<b>{return_reason}</b>", box_content_style)
        ],
        [
            Paragraph("ADDRESS:", box_header_style),
            Paragraph(f"{supplier_address}", box_content_style),
            Paragraph("", box_header_style),
            Paragraph("", box_content_style)
        ]
    ]
    info_table = Table(info_data, colWidths=[1.4*inch, 2.35*inch, 1.4*inch, 2.35*inch])
    info_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(Spacer(1, 5))
    story.append(info_table)

    # ==================== ITEM DETAILS ====================
    story.append(Spacer(1, 15))

    item_details_data = [
        [Paragraph("<b>ITEM DETAILS</b>", box_header_style), "", "", ""],
        [
            Paragraph("DESCRIPTION:", box_header_style),
            Paragraph(f"{item_description}", box_content_style),
            Paragraph("PURITY:", box_header_style),
            Paragraph(f"<b>{purity}</b>", box_content_style)
        ],
        [
            Paragraph("GROSS WEIGHT:", box_header_style),
            Paragraph(f"<b>{gross_weight:.3f} gms</b>", box_content_style),
            Paragraph("NET WEIGHT:", box_header_style),
            Paragraph(f"<b>{net_weight:.3f} gms</b>", box_content_style)
        ],
        [
            Paragraph("FINE METAL RETURNED:", box_header_style),
            Paragraph(f"<b style='color: red; font-size: 12pt'>{weight_grams:.3f} gms</b>", box_content_style),
            Paragraph("", box_header_style),
            Paragraph("", box_content_style)
        ]
    ]
    item_table = Table(item_details_data, colWidths=[1.4*inch, 2.35*inch, 1.4*inch, 2.35*inch])
    item_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), THEME_COLOR),
        ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('BACKGROUND', (0,1), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,1), (2,-1), LIGHT_THEME_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('SPAN', (0,0), (3,0)),
    ]))
    story.append(item_table)

    # ==================== SHIPPING DETAILS ====================
    story.append(Spacer(1, 15))

    shipping_data = [
        [Paragraph("<b>SHIPPING & INSURANCE DETAILS</b>", box_header_style), "", "", ""],
        [
            Paragraph("COURIER:", box_header_style),
            Paragraph(f"<b>{courier_name}</b>", box_content_style),
            Paragraph("TRACKING NO:", box_header_style),
            Paragraph(f"{tracking_number}", box_content_style)
        ],
        [
            Paragraph("INSURANCE VALUE:", box_header_style),
            Paragraph(f"<b style='font-size: 12pt'>Rs. {insurance_amount:,.2f}</b>", box_content_style),
            Paragraph("", box_header_style),
            Paragraph("", box_content_style)
        ],
        [
            Paragraph("AMOUNT IN WORDS:", box_header_style),
            Paragraph(f"{number_to_words(insurance_amount)}", box_content_style),
            Paragraph("", box_header_style),
            Paragraph("", box_content_style)
        ]
    ]
    shipping_table = Table(shipping_data, colWidths=[1.4*inch, 2.35*inch, 1.4*inch, 2.35*inch])
    shipping_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), THEME_COLOR),
        ('TEXTCOLOR', (0,0), (-1,0), colors.white),
        ('BACKGROUND', (0,1), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,1), (2,-1), LIGHT_THEME_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('SPAN', (0,0), (3,0)),
        ('SPAN', (1,3), (3,3)),
    ]))
    story.append(shipping_table)

    # ==================== REMARKS ====================
    if remarks:
        story.append(Spacer(1, 15))
        remarks_data = [
            [Paragraph("<b>REMARKS/NOTES:</b>", box_header_style)],
            [Paragraph(f"{remarks}", box_content_style)]
        ]
        remarks_table = Table(remarks_data, colWidths=[7.5*inch])
        remarks_table.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
            ('BACKGROUND', (0,0), (-1,0), LIGHT_THEME_COLOR),
            ('VALIGN', (0,0), (-1,-1), 'TOP'),
            ('LEFTPADDING', (0,0), (-1,-1), 6),
            ('RIGHTPADDING', (0,0), (-1,-1), 6),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ]))
        story.append(remarks_table)

    # ==================== TERMS & CONDITIONS ====================
    story.append(Spacer(1, 15))

    terms_text = """
    <b>TERMS & CONDITIONS:</b><br/>
    1. This return voucher is issued for defective/faulty items supplied by the supplier mentioned above.<br/>
    2. The item(s) mentioned in this voucher are being returned via courier service with insurance coverage.<br/>
    3. Supplier is requested to acknowledge receipt and issue credit note/replacement within 7 working days.<br/>
    4. Any damage during transit will be claimed through insurance. Courier tracking number provided above.<br/>
    5. This is an official document generated by Navrang Jewellers ERP System.<br/>
    """
    terms_para = Paragraph(terms_text, terms_style)
    terms_table = Table([[terms_para]], colWidths=[7.5*inch])
    terms_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,-1), LIGHT_THEME_COLOR),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(terms_table)

    # ==================== SIGNATURE SECTION ====================
    # Replaced with QR code delivery confirmation
    story.append(Spacer(1, 15))

    # Generate QR code URL for supplier return
    qr_url = f"{DELIVERY_BASE_URL}/api/delivery/supplier_return/{delivery_token}"
    qr_buffer = generate_qr_code_image(qr_url, size=100)

    # Create QR code image for PDF
    qr_image = Image(qr_buffer, width=2.5*cm, height=2.5*cm)

    # QR Code section with signature on left
    qr_style_center = ParagraphStyle('QRCenter', parent=styles['Normal'], fontName='Helvetica', fontSize=7, leading=9, alignment=TA_CENTER)
    qr_style_bold = ParagraphStyle('QRBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8, leading=10, alignment=TA_CENTER)

    sig_left = Paragraph("<b>AUTHORIZED SIGNATORY</b><br/>(Navrang Jewellers)<br/><br/><br/>_________________", box_content_style)

    qr_right_content = [
        Paragraph("<b>SCAN TO CONFIRM</b>", qr_style_bold),
        Paragraph("<b>RECEIPT</b>", qr_style_bold),
        qr_image,
        Paragraph(f"RV-{return_id}", qr_style_center),
    ]

    qr_right_table = Table([[qr_right_content]], colWidths=[3.5*cm])
    qr_right_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
    ]))

    sig_data = [[sig_left, "", qr_right_table]]
    sig_table = Table(sig_data, colWidths=[3*inch, 1.5*inch, 3*cm])
    sig_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('ALIGN', (2,0), (2,0), 'CENTER'),
    ]))
    story.append(sig_table)

    # ==================== TIMESTAMP ====================
    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    timestamp = Paragraph(
        f"Generated: {generated_time} | This is a computer-generated supplier return voucher | Navrang Jewellers Management System",
        ParagraphStyle('Tiny', parent=styles['Normal'], fontSize=7, textColor=colors.gray, alignment=TA_CENTER)
    )
    story.append(Spacer(1, 10))
    story.append(timestamp)

    # ==================== STICKER SECTION (6cm x 6.2cm) - FOR PARCEL BOX ====================
    # Add spacer to push sticker to empty space at bottom
    story.append(Spacer(1, 3.5*cm))

    # Styles for sticker (Compact)
    sticker_style_left = ParagraphStyle('StickerLeft', parent=styles['Normal'], fontName='Helvetica', fontSize=9, leading=10, alignment=TA_LEFT)
    sticker_style_center = ParagraphStyle('StickerCenter', parent=styles['Normal'], fontName='Helvetica', fontSize=9, leading=10, alignment=TA_CENTER)

    # Amount in words for insurance value
    insurance_in_words = number_to_words(insurance_amount)

    # Sticker Content Construction - Supplier details for parcel
    sticker_content = [
        Paragraph(f"To, <b>{supplier_name.upper()}</b>", sticker_style_left),
        Paragraph(f"{supplier_address}", sticker_style_left),
        Paragraph(f"MO NO: {phone}", sticker_style_left),
        Spacer(1, 3),
        Paragraph(f"INS: <b>{insurance_amount:,.2f}</b>", sticker_style_left),
        Paragraph(f"({insurance_in_words})", ParagraphStyle('StickerTiny', parent=styles['Normal'], fontSize=7, leading=8)),
        Spacer(1, 3),
        Paragraph("----------------------------------------------", sticker_style_center),
        Spacer(1, 2),
        Paragraph(f"<b>{COMPANY_NAME}</b>", sticker_style_center),
        Paragraph("CHOKSI BAZAR, JUNAGADH", sticker_style_center),
        Paragraph("9898235406 / 9429159819", sticker_style_center),
    ]

    # Create the Sticker Table with fixed dimensions
    # 6 cm width, 6.2 cm height
    sticker_table = Table([[sticker_content]], colWidths=[6*cm], rowHeights=[6.2*cm])
    sticker_table.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 1, colors.black),      # Box Border
        ('VALIGN', (0,0), (-1,-1), 'TOP'),             # Content aligns to top
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
    ]))

    # Add sticker to the left side (can be cut and pasted on parcel box)
    story.append(sticker_table)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Supplier Return PDF generated for RV-{return_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes, delivery_token


# ==================== GST TAX INVOICE PDF ====================

def generate_invoice_pdf(invoice_data: dict) -> bytes:
    """
    Generate a premium GST Tax Invoice PDF for Navrang Jewellers.
    Luxury jewellery-brand design with maroon/gold color scheme,
    elegant typography, and professional layout.

    Args:
        invoice_data: Dictionary containing invoice details

    Returns:
        Raw PDF bytes
    """
    from reportlab.pdfgen import canvas
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.lib import colors as rl_colors

    buffer = io.BytesIO()
    width, height = A4  # 595.27 x 841.89 points

    c = canvas.Canvas(buffer, pagesize=A4)
    c.setTitle("GST Tax Invoice - Navrang Jewellers")

    # ── Helper functions ──────────────────────────────────────────

    def safe_str(val, default=''):
        if val is None:
            return default
        return sanitize_pdf_text(str(val).strip())

    def safe_num(val, default=0.0, allow_negative=False):
        try:
            if val is None:
                return default
            result = float(val)
            if not (float('-inf') < result < float('inf')):
                return default
            if allow_negative:
                sign = -1 if result < 0 else 1
                return sign * min(abs(result), 1_000_000_000)
            return max(0, min(result, 1_000_000_000))
        except (ValueError, TypeError):
            return default

    def fmt_ind(val):
        """Format amount with Indian comma grouping (lakhs/crores)."""
        if not isinstance(val, (int, float)):
            val = safe_num(val)
        if val == 0:
            return "0.00"
        negative = val < 0
        val = abs(round(val, 2))
        integer_part = int(val)
        decimal_part = int(round(val * 100)) % 100
        s = str(integer_part)
        if len(s) > 3:
            last3 = s[-3:]
            rest = s[:-3]
            parts = []
            while len(rest) > 2:
                parts.insert(0, rest[-2:])
                rest = rest[:-2]
            if rest:
                parts.insert(0, rest)
            s = ','.join(parts) + ',' + last3
        result = f"{s}.{decimal_part:02d}"
        if negative:
            result = f"-{result}"
        return result

    def draw_text(x, y_pos, text, font='Helvetica', size=9,
                  align='left', max_width=None, color=None):
        if color:
            c.setFillColor(color)
        else:
            c.setFillColor(rl_colors.black)
        c.setFont(font, size)
        if align == 'right' and max_width:
            tw = c.stringWidth(text, font, size)
            c.drawString(x + max_width - tw, y_pos, text)
        elif align == 'center' and max_width:
            tw = c.stringWidth(text, font, size)
            c.drawString(x + (max_width - tw) / 2, y_pos, text)
        else:
            c.drawString(x, y_pos, text)
        c.setFillColor(rl_colors.black)

    def truncate(text, font, size, max_w):
        """Truncate text to fit within max_w points, adding '...' if needed."""
        if c.stringWidth(text, font, size) <= max_w:
            return text
        while len(text) > 0 and c.stringWidth(text + '...', font, size) > max_w:
            text = text[:-1]
        return text + '...'

    def draw_gold_line(x1, y_pos, x2, thickness=0.8):
        """Draw a gold accent line."""
        c.setStrokeColor(GOLD)
        c.setLineWidth(thickness)
        c.line(x1, y_pos, x2, y_pos)

    def draw_double_line(x1, y_pos, x2, gap=2, thickness=0.5):
        """Draw elegant double line."""
        c.setStrokeColor(MAROON)
        c.setLineWidth(thickness)
        c.line(x1, y_pos, x2, y_pos)
        c.line(x1, y_pos - gap, x2, y_pos - gap)

    # ── Extract data ──────────────────────────────────────────────

    invoice_number = safe_str(invoice_data.get('invoice_number', ''))
    created_at_raw = invoice_data.get('created_at', '')
    try:
        dt = datetime.fromisoformat(str(created_at_raw))
        inv_date = dt.strftime('%d %B %Y')
    except Exception:
        inv_date = safe_str(created_at_raw)

    customer_prefix = safe_str(invoice_data.get('customer_prefix', ''))
    customer_name_raw = safe_str(invoice_data.get('customer_name', ''))
    # ── B2B billing: when GSTIN is present, the BILL is issued to the FIRM (business name),
    # not the contact person. Prefer business_name as the primary "Bill To" name.
    customer_gstin = safe_str(invoice_data.get('customer_gstin', ''))
    customer_business_name = safe_str(invoice_data.get('customer_business_name', ''))
    is_b2b_invoice = bool(customer_gstin and customer_business_name)
    if is_b2b_invoice:
        # Firm is the customer — no prefix (Mr/Mrs etc.) for businesses
        customer_name = customer_business_name.upper()
    else:
        customer_name = f"{customer_prefix} {customer_name_raw}".strip() if customer_prefix else customer_name_raw
    customer_father_name = safe_str(invoice_data.get('customer_father_name', ''))
    # Build full address from parts
    addr_parts = []
    raw_addr = safe_str(invoice_data.get('customer_address', ''))
    if raw_addr:
        addr_parts.append(raw_addr)
    village = safe_str(invoice_data.get('customer_village', ''))
    city = safe_str(invoice_data.get('customer_city', ''))
    if village and village.lower() != city.lower():
        addr_parts.append(village)
    if city:
        addr_parts.append(city)
    state = safe_str(invoice_data.get('customer_state', ''))
    if state:
        addr_parts.append(state)
    pincode = safe_str(invoice_data.get('customer_pincode', ''))
    if pincode:
        addr_parts.append(f"- {pincode}")
    customer_address = ', '.join(addr_parts) if addr_parts else ''
    customer_phone = safe_str(invoice_data.get('customer_phone', ''))
    customer_aadhar = safe_str(invoice_data.get('customer_aadhar'))
    customer_pan = safe_str(invoice_data.get('customer_pan'))

    items = invoice_data.get('items', [])
    if not isinstance(items, list):
        items = []

    subtotal = safe_num(invoice_data.get('subtotal'))
    cgst_total = safe_num(invoice_data.get('cgst_total'))
    sgst_total = safe_num(invoice_data.get('sgst_total'))
    igst_total = safe_num(invoice_data.get('igst_total'))
    igst_percent = safe_num(invoice_data.get('igst_percent'))
    is_igst = bool(invoice_data.get('is_igst')) or igst_total > 0
    grand_total = safe_num(invoice_data.get('grand_total'))
    round_off = safe_num(invoice_data.get('round_off'), allow_negative=True)
    discount_amount = safe_num(invoice_data.get('discount_amount'))
    advance_amount = safe_num(invoice_data.get('advance_amount'))
    paid_amount = safe_num(invoice_data.get('paid_amount'))
    balance_due = safe_num(invoice_data.get('balance_due'), allow_negative=True)
    amount_in_words = safe_str(invoice_data.get('amount_in_words', ''))
    payments = invoice_data.get('payments', [])
    if not isinstance(payments, list):
        payments = []

    # ── Layout constants ──────────────────────────────────────────

    ML = 30                          # margin left
    MR = 30                          # margin right
    PW = width - ML - MR             # printable page width (~535 pts)
    col_mid = ML + PW / 2            # vertical center divider x

    # Premium Jewellery Color Palette
    MAROON = rl_colors.HexColor('#6B0F1A')       # Deep maroon — primary brand
    MAROON_LIGHT = rl_colors.HexColor('#8B1A2B')  # Lighter maroon for headers
    GOLD = rl_colors.HexColor('#B8860B')           # Dark gold accent
    GOLD_LIGHT = rl_colors.HexColor('#DAA520')     # Lighter gold for text
    CREAM = rl_colors.HexColor('#FFF8F0')          # Warm cream background
    CREAM_ROW = rl_colors.HexColor('#FDF5ED')      # Alternating row cream
    BORDER = rl_colors.HexColor('#8B1A2B')         # Maroon border
    BORDER_LIGHT = rl_colors.HexColor('#D4A574')   # Light gold border
    RED = rl_colors.HexColor('#B22222')            # Firebrick for balance due
    DARK_TEXT = rl_colors.HexColor('#2C1810')      # Very dark brown text
    MED_TEXT = rl_colors.HexColor('#5C3A28')       # Medium brown text
    LIGHT_TEXT = rl_colors.HexColor('#8B7355')     # Light brown for secondary
    WHITE = rl_colors.white
    BLACK = rl_colors.black

    y = height - 14  # start near top

    # ==============================================================
    # PAGE BACKGROUND — Warm cream wash for luxury feel
    # ==============================================================
    c.setFillColor(rl_colors.HexColor('#FFFDF8'))
    c.rect(0, 0, width, height, fill=1, stroke=0)

    # Outer decorative border — double line maroon frame
    c.setStrokeColor(MAROON)
    c.setLineWidth(1.8)
    c.rect(ML - 6, 14, PW + 12, height - 28)
    c.setStrokeColor(GOLD)
    c.setLineWidth(0.5)
    c.rect(ML - 3, 17, PW + 6, height - 34)

    # Decorative corner flourishes (small L-shapes in gold)
    corner_len = 18
    c.setStrokeColor(GOLD)
    c.setLineWidth(1.2)
    # Top-left
    c.line(ML - 6, height - 14, ML - 6 + corner_len, height - 14)
    c.line(ML - 6, height - 14, ML - 6, height - 14 - corner_len)
    # Top-right
    c.line(ML + PW + 6, height - 14, ML + PW + 6 - corner_len, height - 14)
    c.line(ML + PW + 6, height - 14, ML + PW + 6, height - 14 - corner_len)
    # Bottom-left
    c.line(ML - 6, 14, ML - 6 + corner_len, 14)
    c.line(ML - 6, 14, ML - 6, 14 + corner_len)
    # Bottom-right
    c.line(ML + PW + 6, 14, ML + PW + 6 - corner_len, 14)
    c.line(ML + PW + 6, 14, ML + PW + 6, 14 + corner_len)

    # ==============================================================
    # SECTION 1 — PREMIUM MAROON HEADER BANNER
    # ==============================================================

    # Thick gold line at very top
    draw_gold_line(ML, y + 4, ML + PW, 2.0)

    # Main maroon banner — taller, more prominent
    bar_h = 24
    c.setFillColor(MAROON)
    c.rect(ML, y - bar_h, PW, bar_h, fill=1, stroke=0)

    # Left: GST in gold
    c.setFillColor(GOLD_LIGHT)
    c.setFont('Helvetica', 7.5)
    c.drawString(ML + 10, y - 15, "GSTIN: 24AAKFN2459A1ZK")

    # Center: Prayer in elegant italic
    prayer = "|| Shree Ganeshay Namah ||"
    c.setFont('Times-Italic', 9)
    pw = c.stringWidth(prayer, 'Times-Italic', 9)
    c.drawString(ML + (PW - pw) / 2, y - 15, prayer)

    # Right: PAN
    pan_txt = "PAN: AAKFN2459A"
    c.setFont('Helvetica', 7.5)
    phw = c.stringWidth(pan_txt, 'Helvetica', 7.5)
    c.drawString(ML + PW - phw - 10, y - 15, pan_txt)

    c.setFillColor(BLACK)
    y -= bar_h

    # Gold accent line under banner
    draw_gold_line(ML, y, ML + PW, 1.5)

    y -= 10

    # ==============================================================
    # SECTION 2 — SHOP BRANDING (centered, luxurious)
    # ==============================================================

    # "CUSTOMER COPY" — subtle, top-right
    c.setFont('Helvetica', 6.5)
    c.setFillColor(LIGHT_TEXT)
    cc = "CUSTOMER COPY"
    ccw = c.stringWidth(cc, 'Helvetica', 6.5)
    c.drawString(ML + PW - ccw, y + 3, cc)
    c.setFillColor(BLACK)

    # Shop name — large with letter spacing for luxury feel
    c.setFont('Times-Bold', 30)
    c.setFillColor(MAROON)
    title = "NAVRANG JEWELLERS"
    # Letter-spaced rendering for premium look
    letter_spacing = 3.5
    total_title_w = c.stringWidth(title, 'Times-Bold', 30) + letter_spacing * (len(title) - 1)
    tx = ML + (PW - total_title_w) / 2
    for ch in title:
        c.drawString(tx, y - 4, ch)
        tx += c.stringWidth(ch, 'Times-Bold', 30) + letter_spacing
    c.setFillColor(BLACK)
    y -= 24

    # Gold decorative divider under shop name
    divider_w = PW * 0.35
    divider_x = ML + (PW - divider_w) / 2
    draw_gold_line(divider_x, y, divider_x + divider_w, 1.0)
    # Small diamond shape at center
    cx_diamond = ML + PW / 2
    c.setFillColor(GOLD)
    c.saveState()
    c.translate(cx_diamond, y)
    c.rotate(45)
    c.rect(-2.5, -2.5, 5, 5, fill=1, stroke=0)
    c.restoreState()
    c.setFillColor(BLACK)
    y -= 8

    # Address — refined
    c.setFont('Helvetica', 8.5)
    c.setFillColor(MED_TEXT)
    addr = "Opp. Commercial Co-operative Bank, Choksi Bazar, Junagadh - 362001"
    aw = c.stringWidth(addr, 'Helvetica', 8.5)
    c.drawString(ML + (PW - aw) / 2, y, addr)
    y -= 13

    # Phone numbers centered
    phones = "Ph: +91-9429420243  |  +91-9898235406"
    c.setFont('Helvetica', 8)
    phw2 = c.stringWidth(phones, 'Helvetica', 8)
    c.drawString(ML + (PW - phw2) / 2, y, phones)
    c.setFillColor(BLACK)
    y -= 10

    # Decorative double line separator
    draw_double_line(ML, y, ML + PW, 2.5, 0.7)
    y -= 14

    # "GST TAX INVOICE" — centered, prominent with maroon background pill
    gi = "GST TAX INVOICE"
    c.setFont('Times-Bold', 13)
    giw = c.stringWidth(gi, 'Times-Bold', 13)
    pill_w = giw + 40
    pill_x = ML + (PW - pill_w) / 2
    # Maroon pill background
    c.setFillColor(MAROON)
    c.roundRect(pill_x, y - 4, pill_w, 20, 3, fill=1, stroke=0)
    # White text
    c.setFillColor(WHITE)
    c.drawString(ML + (PW - giw) / 2, y, gi)
    c.setFillColor(BLACK)
    y -= 12

    # ==============================================================
    # SECTION 3 — INVOICE + CUSTOMER DETAILS (two-column box)
    # ==============================================================

    sec3_top = y
    LH = 12.5               # line height — more generous

    # Left column positions
    lx = ML + 8
    # Right column positions
    rx = col_mid + 10
    re_x = ML + PW - 8

    y -= LH

    # ── Left: Invoice / Shop info ──
    c.setFont('Helvetica-Bold', 9)
    c.setFillColor(MAROON)
    c.drawString(lx, y, "SELLER DETAILS")
    c.setFillColor(BLACK)

    # Right: Invoice number in maroon
    c.setFont('Helvetica-Bold', 9)
    c.setFillColor(MAROON)
    inv_label = f"Invoice: {invoice_number}"
    inv_lw = c.stringWidth(inv_label, 'Helvetica-Bold', 9)
    c.drawString(re_x - inv_lw, y, inv_label)
    c.setFillColor(BLACK)
    y -= LH

    c.setFont('Helvetica-Bold', 8.5)
    c.setFillColor(DARK_TEXT)
    c.drawString(lx, y, "Navrang Jewellers")
    # Date/Time right-aligned
    dt_str = f"Date: {inv_date}"
    draw_text(rx, y, dt_str, 'Helvetica', 8.5, 'right', re_x - rx, DARK_TEXT)
    y -= LH

    c.setFont('Helvetica', 8)
    c.setFillColor(MED_TEXT)
    c.drawString(lx, y, "Opp. Commercial Co-operative Bank")
    y -= LH * 0.85
    c.drawString(lx, y, "Choksi Bazar, Junagadh - 362001, Gujarat")
    y -= LH * 0.85
    c.drawString(lx, y, "GSTIN: 24AAKFN2459A1ZK  |  State: 24-Gujarat")
    c.setFillColor(BLACK)
    y -= LH * 0.6

    # Thin divider line
    c.setStrokeColor(BORDER_LIGHT)
    c.setLineWidth(0.4)
    c.line(ML + 4, y, ML + PW - 4, y)
    y -= LH * 0.6

    # ── Customer details section ──
    c.setFont('Helvetica-Bold', 9)
    c.setFillColor(MAROON)
    c.drawString(lx, y, "BILL TO")
    c.setFillColor(BLACK)
    y -= LH

    # Customer name (bold, larger)
    name_disp = customer_name
    if is_b2b_invoice:
        # For firms: show "BUSINESS NAME · GSTIN: ..." on the main line
        name_disp = f"{customer_name}   GSTIN: {customer_gstin}"
        # For B2B, customer_father_name field carries the contact person (set by POS in firm mode)
        if customer_father_name:
            name_disp = f"{name_disp}   (Contact: {customer_father_name})"
    elif customer_father_name:
        name_disp = f"{customer_name}  S/o {customer_father_name}"
    c.setFont('Helvetica-Bold', 9)
    c.setFillColor(DARK_TEXT)
    c.drawString(lx, y, name_disp)
    c.setFillColor(BLACK)
    y -= LH

    # Address — left side, Phone — right side
    c.setFont('Helvetica', 8)
    c.setFillColor(MED_TEXT)
    if customer_address:
        # Wrap address if needed
        max_addr_w = col_mid - lx - 8
        if c.stringWidth(customer_address, 'Helvetica', 8) <= max_addr_w:
            c.drawString(lx, y, customer_address)
        else:
            line1 = customer_address
            while len(line1) > 0 and c.stringWidth(line1, 'Helvetica', 8) > max_addr_w:
                line1 = line1[:-1]
            brk = max(line1.rfind(','), line1.rfind(' '))
            if brk > 10:
                line1 = customer_address[:brk + 1].strip()
            c.drawString(lx, y, line1)
            line2 = customer_address[len(line1):].strip().lstrip(',').strip()
            if line2:
                y -= LH * 0.85
                c.drawString(lx, y, line2)

    # Phone on the right
    if customer_phone:
        c.setFont('Helvetica', 8)
        draw_text(rx, y, f"Phone: {customer_phone}", 'Helvetica', 8, 'right', re_x - rx, MED_TEXT)
    y -= LH

    # Aadhar and PAN on same line if present
    id_parts = []
    if customer_aadhar:
        masked = f"XXXX XXXX {customer_aadhar[-4:]}" if len(customer_aadhar) >= 4 else customer_aadhar
        id_parts.append(f"Aadhar: {masked}")
    if customer_pan:
        id_parts.append(f"PAN: {customer_pan}")
    if id_parts:
        c.setFont('Helvetica', 7.5)
        c.drawString(lx, y, "  |  ".join(id_parts))
        y -= LH * 0.85

    c.setFillColor(BLACK)
    y -= 4
    sec3_bottom = y

    # Draw elegant box with maroon border
    c.setStrokeColor(MAROON)
    c.setLineWidth(0.8)
    c.rect(ML, sec3_bottom, PW, sec3_top - sec3_bottom)

    y -= 6

    # ==============================================================
    # SECTION 4 — ITEMS TABLE (streamlined 9 columns)
    # ==============================================================

    # Simplified columns — combined GST into one, removed redundant ones
    # Sr | Description | Purity | HSN | Gross Wt | Net Wt | Rate | Making | Amount
    raw_cols = [22, 120, 36, 34, 48, 48, 56, 56, 68]
    scale = PW / sum(raw_cols)
    CW = [w * scale for w in raw_cols]

    headers = [
        "Sr.",
        "Description",
        "Purity",
        "HSN",
        "Gross\nWt (g)",
        "Net\nWt (g)",
        "Rate/g\n(Rs.)",
        "Making\n(Rs.)",
        "Amount\n(Rs.)"
    ]

    # ── Table header row ──
    tbl_top = y
    hdr_h = 26
    c.setFillColor(MAROON)
    c.rect(ML, y - hdr_h, PW, hdr_h, fill=1, stroke=0)
    c.setFillColor(WHITE)

    hx = ML
    for i, hdr in enumerate(headers):
        lines = hdr.split('\n')
        total_text_h = len(lines) * 8.5
        start_y = y - (hdr_h - total_text_h) / 2 - 7
        for li, line in enumerate(lines):
            c.setFont('Helvetica-Bold', 7.5)
            lw = c.stringWidth(line, 'Helvetica-Bold', 7.5)
            c.drawString(hx + (CW[i] - lw) / 2, start_y - li * 8.5, line)
        hx += CW[i]

    c.setFillColor(BLACK)
    y -= hdr_h

    # ── Data rows ──
    ROW_H = 16
    SUB_H = 11
    sum_qty = 0
    sum_gwt = 0.0
    sum_nwt = 0.0
    sum_metal = 0.0
    sum_making = 0.0
    sum_stone = 0.0
    sum_sgst = 0.0
    sum_cgst = 0.0
    sum_product = 0.0
    total_addons_amt = 0.0

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue

        desc = safe_str(item.get('description', ''))
        sub_desc = safe_str(item.get('sub_description', ''))
        huid = safe_str(item.get('huid', ''))
        qty = int(safe_num(item.get('qty', 1)))
        hsn = safe_str(item.get('hsn', '7113'))
        purity = safe_str(item.get('purity', ''))
        gross_wt = safe_num(item.get('gross_weight'))
        net_wt = safe_num(item.get('net_weight'))
        metal_rate = safe_num(item.get('metal_rate'))
        metal_value = safe_num(item.get('metal_value'))
        making = safe_num(item.get('making_charge_amount'))
        stone_charge = safe_num(item.get('stone_charge'))
        other_charges = safe_num(item.get('other_charges'))
        addons_total = safe_num(item.get('addons_total'))
        stone_other = stone_charge + other_charges
        sgst_amt = safe_num(item.get('sgst_amount'))
        cgst_amt = safe_num(item.get('cgst_amount'))
        igst_amt = safe_num(item.get('igst_amount'))
        item_total = safe_num(item.get('total_value'))

        sum_qty += qty
        sum_gwt += gross_wt
        sum_nwt += net_wt
        sum_metal += metal_value
        sum_making += making
        sum_stone += stone_other
        sum_sgst += sgst_amt
        sum_cgst += cgst_amt
        sum_product += item_total
        total_addons_amt += addons_total

        # Calculate total row height
        extra_rows = 0
        has_sub = bool(huid or sub_desc)
        if has_sub:
            extra_rows += 1
        item_addons = item.get('addons', [])
        if isinstance(item_addons, list):
            addon_count = sum(1 for a in item_addons if isinstance(a, dict) and (safe_num(a.get('amount', 0)) > 0 or safe_str(a.get('addon_type', ''))))
            extra_rows += addon_count

        full_row_h = ROW_H + (SUB_H * extra_rows)

        # Alternating warm cream rows
        if idx % 2 == 0:
            c.setFillColor(CREAM_ROW)
            c.rect(ML, y - full_row_h, PW, full_row_h, fill=1, stroke=0)
            c.setFillColor(BLACK)

        # Bottom border for each row
        c.setStrokeColor(BORDER_LIGHT)
        c.setLineWidth(0.2)
        c.line(ML, y - full_row_h, ML + PW, y - full_row_h)

        # 9-column data: Sr, Description, Purity, HSN, Gross, Net, Rate, Making, Amount
        cells = [
            (str(idx + 1), 'center', 'Helvetica', 8),
            (desc, 'left', 'Helvetica-Bold', 8),
            (purity, 'center', 'Helvetica', 8),
            (hsn, 'center', 'Helvetica', 7.5),
            (f"{gross_wt:.3f}", 'right', 'Helvetica', 8),
            (f"{net_wt:.3f}", 'right', 'Helvetica', 8),
            (fmt_ind(metal_rate), 'right', 'Helvetica', 8),
            (fmt_ind(making), 'right', 'Helvetica', 8),
            (fmt_ind(item_total), 'right', 'Helvetica-Bold', 8.5),
        ]

        dx = ML
        for ci, (cell_text, align, font, sz) in enumerate(cells):
            c.setFont(font, sz)
            c.setFillColor(DARK_TEXT)
            if ci == 1:
                disp = truncate(cell_text, font, sz, CW[ci] - 8)
                c.drawString(dx + 4, y - 11, disp)
            elif align == 'center':
                cw = c.stringWidth(cell_text, font, sz)
                c.drawString(dx + (CW[ci] - cw) / 2, y - 11, cell_text)
            else:
                cw = c.stringWidth(cell_text, font, sz)
                c.drawString(dx + CW[ci] - cw - 4, y - 11, cell_text)
            dx += CW[ci]

        c.setFillColor(BLACK)
        y -= ROW_H

        # Sub-row: HUID + sub_description + weight details
        actual_extra = 0
        if has_sub:
            parts = []
            if sub_desc:
                parts.append(sub_desc)
            if huid:
                parts.append(f"HUID: {huid}")
            # Add metal value and stone/other for transparency
            detail_parts = []
            if metal_value > 0:
                detail_parts.append(f"Metal: Rs.{fmt_ind(metal_value)}")
            if stone_other > 0:
                detail_parts.append(f"Stone+Other: Rs.{fmt_ind(stone_other)}")
            if sgst_amt > 0 or cgst_amt > 0 or igst_amt > 0:
                detail_parts.append(f"GST: Rs.{fmt_ind(sgst_amt + cgst_amt + igst_amt)}")
            sub_text = " | ".join(parts)
            if detail_parts:
                sub_text += "   " + " | ".join(detail_parts)

            c.setFont('Helvetica', 6.5)
            c.setFillColor(LIGHT_TEXT)
            c.drawString(ML + CW[0] + 6, y - 8, truncate(sub_text, 'Helvetica', 6.5, PW - CW[0] - 14))
            c.setFillColor(BLACK)
            y -= SUB_H
            actual_extra += 1

        # Sub-rows: Addon breakdown
        if isinstance(item_addons, list) and len(item_addons) > 0:
            for addon in item_addons:
                if not isinstance(addon, dict):
                    continue
                a_type = safe_str(addon.get('addon_type', ''))
                a_label = safe_str(addon.get('label', ''))
                a_qty = int(safe_num(addon.get('quantity', 1)))
                a_weight = safe_num(addon.get('weight', 0))
                a_rate = safe_num(addon.get('rate', 0))
                a_amount = safe_num(addon.get('amount', 0))
                if a_amount == 0 and a_type == '':
                    continue

                name = a_label if a_label else a_type
                desc_parts = [f"+ {name}"]
                if a_qty > 0:
                    desc_parts.append(f"{a_qty} pc")
                if a_weight > 0:
                    desc_parts.append(f"x {a_weight:.3f}g")
                if a_rate > 0:
                    desc_parts.append(f"@ Rs.{fmt_ind(a_rate)}")
                addon_desc = "  ".join(desc_parts)
                addon_amt_str = f"Rs.{fmt_ind(a_amount)}"

                c.setFont('Helvetica-Oblique', 6.5)
                c.setFillColor(GOLD)
                c.drawString(ML + CW[0] + 10, y - 8, addon_desc)
                # Right-align amount in last column
                last_col_x = ML + sum(CW[:-1])
                amw = c.stringWidth(addon_amt_str, 'Helvetica-Oblique', 6.5)
                c.drawString(last_col_x + CW[-1] - amw - 4, y - 8, addon_amt_str)
                c.setFillColor(BLACK)
                y -= SUB_H
                actual_extra += 1

    # ── Calculate fixed bottom sections height ──
    # We need to know how much space footer sections need so we can
    # fill the items table to stretch the invoice to full A4.
    # Footer sections: Terms (~50pt) + Signatures (~75pt) + Footer bar (14pt) + gaps (~20pt) = ~160pt
    # Payment/Summary section: ~200pt estimate
    FOOTER_RESERVED = 160  # terms + signatures + footer bar
    PAYMENT_RESERVED = 200  # payment/summary section estimate
    BOTTOM_MARGIN = 20     # margin at very bottom of page

    # Calculate how much empty space we need to fill in the items table
    # to push everything to the bottom of the page
    items_end_y = y  # current y after all item rows
    space_needed_below = FOOTER_RESERVED + PAYMENT_RESERVED + BOTTOM_MARGIN
    target_table_bottom = space_needed_below + 18  # +18 for total row height

    # Add empty rows to fill the table area
    empty_row_h = ROW_H
    while y - empty_row_h - 18 > target_table_bottom:  # 18 = total row height
        # Draw alternating empty row
        row_idx = len(items) + ((items_end_y - y) // empty_row_h)
        if int(row_idx) % 2 == 0:
            c.setFillColor(CREAM_ROW)
            c.rect(ML, y - empty_row_h, PW, empty_row_h, fill=1, stroke=0)
            c.setFillColor(BLACK)
        # Light bottom border
        c.setStrokeColor(BORDER_LIGHT)
        c.setLineWidth(0.15)
        c.line(ML, y - empty_row_h, ML + PW, y - empty_row_h)
        y -= empty_row_h

    # ── TOTAL row — maroon background ──
    tot_h = 20
    c.setFillColor(MAROON)
    c.rect(ML, y - tot_h, PW, tot_h, fill=1, stroke=0)
    c.setFillColor(WHITE)
    c.setFont('Helvetica-Bold', 8.5)

    # Total cells: Sr(empty), TOTAL, Purity(empty), HSN(Qty), Gross, Net, Rate(empty), Making, Amount
    tot_cells = [
        ("", 'center'),
        ("TOTAL", 'left'),
        ("", 'center'),
        (f"Qty: {sum_qty}", 'center'),
        (f"{sum_gwt:.3f}", 'right'),
        (f"{sum_nwt:.3f}", 'right'),
        ("", 'right'),
        (fmt_ind(sum_making), 'right'),
        (fmt_ind(sum_product), 'right'),
    ]

    dx = ML
    for ci, (cell_text, align) in enumerate(tot_cells):
        if not cell_text:
            dx += CW[ci]
            continue
        cw_txt = c.stringWidth(cell_text, 'Helvetica-Bold', 8.5)
        if align == 'left':
            c.drawString(dx + 4, y - 13, cell_text)
        elif align == 'center':
            c.drawString(dx + (CW[ci] - cw_txt) / 2, y - 13, cell_text)
        else:
            c.drawString(dx + CW[ci] - cw_txt - 4, y - 13, cell_text)
        dx += CW[ci]

    c.setFillColor(BLACK)
    y -= tot_h

    # Outer border around entire table (header + rows + total)
    c.setStrokeColor(MAROON)
    c.setLineWidth(0.8)
    c.rect(ML, y, PW, tbl_top - y)

    # Gold accent line under totals
    draw_gold_line(ML, y, ML + PW, 1.2)
    y -= 8

    # ==============================================================
    # SECTION 5 — PAYMENT (left) + BILL SUMMARY (right)
    # ==============================================================
    sec5_top = y
    lx = ML + 10
    rcx = col_mid + 12
    rcx_end = ML + PW - 10
    rc_w = rcx_end - rcx

    # ── LEFT COLUMN: Payment Details ──
    ly = y - 16
    c.setFont('Helvetica-Bold', 9.5)
    c.setFillColor(MAROON)
    c.drawString(lx, ly, "PAYMENT DETAILS")
    c.setFillColor(BLACK)
    ly -= 18

    # Payment table header
    pc1 = 85   # Mode width
    pc2 = 65   # Ref width
    pc3 = 82   # Amount width
    c.setFont('Helvetica-Bold', 8)
    c.setFillColor(DARK_TEXT)
    c.drawString(lx, ly, "Mode")
    c.drawString(lx + pc1, ly, "Reference")
    draw_text(lx + pc1 + pc2, ly, "Amount (Rs.)", 'Helvetica-Bold', 8, 'right', pc3)
    ly -= 4
    c.setStrokeColor(MAROON)
    c.setLineWidth(0.5)
    c.line(lx, ly, lx + pc1 + pc2 + pc3, ly)
    ly -= 13

    # Payment rows
    for pmt in payments:
        if not isinstance(pmt, dict):
            continue
        mode = safe_str(pmt.get('mode', ''))
        ref = safe_str(pmt.get('reference', ''))
        amt = safe_num(pmt.get('amount'))
        c.setFont('Helvetica', 8.5)
        c.setFillColor(MED_TEXT)
        c.drawString(lx, ly, mode)
        c.drawString(lx + pc1, ly, ref)
        draw_text(lx + pc1 + pc2, ly, fmt_ind(amt), 'Helvetica', 8.5, 'right', pc3, DARK_TEXT)
        ly -= 14

    c.setStrokeColor(BORDER_LIGHT)
    c.setLineWidth(0.4)
    c.line(lx, ly + 5, lx + pc1 + pc2 + pc3, ly + 5)
    ly -= 6

    c.setFont('Helvetica-Bold', 9)
    c.setFillColor(DARK_TEXT)
    c.drawString(lx, ly, "Total Paid:")
    draw_text(lx + pc1 + pc2, ly, f"Rs. {fmt_ind(paid_amount)}", 'Helvetica-Bold', 9, 'right', pc3, MAROON)
    ly -= 20

    # Amount in words
    c.setFont('Helvetica-Bold', 7.5)
    c.setFillColor(DARK_TEXT)
    words_label = f"In Words: {amount_in_words}"
    max_words_w = col_mid - ML - 20
    if c.stringWidth(words_label, 'Helvetica-Bold', 7.5) > max_words_w:
        c.setFont('Helvetica-Bold', 6.5)
    c.drawString(lx, ly, truncate(words_label, c._fontname, c._fontsize, max_words_w))
    c.setFillColor(BLACK)
    ly -= 6

    # ── RIGHT COLUMN: Bill Summary ──
    ry = y - 16
    lbl_w = rc_w - 95
    val_w = 95

    c.setFont('Helvetica-Bold', 9.5)
    c.setFillColor(MAROON)
    c.drawString(rcx, ry, "BILL SUMMARY")
    c.setFillColor(BLACK)
    ry -= 18

    def summary_line(label, value, bold=False, color=None, size_override=None):
        nonlocal ry
        font = 'Helvetica-Bold' if bold else 'Helvetica'
        sz = size_override if size_override else (9 if bold else 8.5)
        c.setFont(font, sz)
        txt_color = color if color else (DARK_TEXT if bold else MED_TEXT)
        c.setFillColor(txt_color)
        c.drawString(rcx, ry, label)
        draw_text(rcx + lbl_w, ry, value, font, sz, 'right', val_w, txt_color)
        c.setFillColor(BLACK)
        ry -= 13

    summary_line("Subtotal:", f"Rs. {fmt_ind(subtotal)}")

    if discount_amount > 0:
        summary_line("Discount:", f"(-) Rs. {fmt_ind(discount_amount)}", color=RED)

    if advance_amount > 0:
        summary_line("Advance Deducted:", f"(-) Rs. {fmt_ind(advance_amount)}", color=GOLD)

    if total_addons_amt > 0:
        summary_line("Addon Charges:", f"Rs. {fmt_ind(total_addons_amt)}")

    if is_igst:
        # Inter-state sale → single IGST line (CGST+SGST are zero here).
        summary_line(f"IGST ({igst_percent:.2f}%):", f"Rs. {fmt_ind(igst_total)}")
    else:
        summary_line("CGST (1.50%):", f"Rs. {fmt_ind(cgst_total)}")
        summary_line("SGST (1.50%):", f"Rs. {fmt_ind(sgst_total)}")

    if round_off != 0:
        summary_line("Round Off:", f"Rs. {fmt_ind(round_off)}")

    # Separator before grand total
    c.setStrokeColor(MAROON)
    c.setLineWidth(0.6)
    c.line(rcx, ry + 5, rcx_end, ry + 5)
    ry -= 6

    # Grand total — prominent
    c.setFillColor(MAROON)
    c.setFont('Helvetica-Bold', 12)
    c.drawString(rcx, ry, "GRAND TOTAL:")
    gt_str = f"Rs. {fmt_ind(grand_total)}"
    gt_w = c.stringWidth(gt_str, 'Helvetica-Bold', 12)
    c.drawString(rcx_end - gt_w, ry, gt_str)
    c.setFillColor(BLACK)
    ry -= 18

    # Balance due
    if balance_due != 0:
        draw_double_line(rcx, ry + 6, rcx_end, 2, 0.4)
        ry -= 2
        if balance_due < 0:
            bal_text = f"Rs. {fmt_ind(abs(balance_due))} CR"
            summary_line("BALANCE:", bal_text, bold=True, color=rl_colors.HexColor('#006600'))
        else:
            summary_line("BALANCE DUE:", f"Rs. {fmt_ind(balance_due)}", bold=True, color=RED)
    else:
        summary_line("BALANCE:", "PAID IN FULL", bold=True, color=rl_colors.HexColor('#006600'))

    # Use whichever column went lower
    y = min(ly, ry) - 8
    sec5_bottom = y

    # Elegant box around payment/summary section
    c.setStrokeColor(MAROON)
    c.setLineWidth(0.6)
    c.rect(ML, sec5_bottom, PW, sec5_top - sec5_bottom)
    # Vertical divider — dotted style
    c.setStrokeColor(BORDER_LIGHT)
    c.setLineWidth(0.4)
    c.setDash(3, 3)
    c.line(col_mid, sec5_bottom + 4, col_mid, sec5_top - 4)
    c.setDash()  # Reset to solid

    y -= 6

    # ==============================================================
    # SECTION 6 — TERMS & CONDITIONS (compact, elegant)
    # ==============================================================
    footnotes = [
        "Net amount includes Metal Value, Stones, Making/Wastage, GST and other applicable charges.",
        "Weight verified and product received in good condition. Purity, weight and value confirmed.",
        "Cash payments of Rs. 2 Lakhs+ require PAN copy with self-attestation.",
        "Exchange within 7 days with original invoice, product in same condition.",
        # Printed from the same constant that charges the customer, so the bill
        # can never state a different amount than the one billed.
        f"Hallmarking charges Rs. {HALLMARK_RATE_PER_PIECE:g}/- per piece.  |  All disputes: Junagadh jurisdiction.",
    ]

    c.setFont('Helvetica-Bold', 7.5)
    c.setFillColor(MAROON)
    c.drawString(ML + 4, y, "Terms & Conditions:")
    y -= 10

    c.setFont('Helvetica', 6.5)
    c.setFillColor(LIGHT_TEXT)
    for i, note in enumerate(footnotes, 1):
        c.drawString(ML + 8, y, f"{i}. {note}")
        y -= 8
    c.setFillColor(BLACK)
    y -= 4

    # ==============================================================
    # SECTION 7 — SIGNATURE BLOCK (premium feel, pushed to bottom)
    # ==============================================================

    # Gold line separator
    draw_gold_line(ML, y, ML + PW, 0.6)
    y -= 8

    sig_top = y

    y -= 12
    c.setFont('Helvetica', 7.5)
    c.setFillColor(MED_TEXT)
    c.drawString(ML + 8, y, "I have read and agree to the terms and conditions above.")
    y -= 32

    # Left: Customer
    c.setFont('Helvetica', 8.5)
    c.setFillColor(DARK_TEXT)
    c.drawString(ML + 8, y, f"Name: {customer_name}")
    y -= 22

    c.setFont('Helvetica', 8)
    c.setFillColor(MED_TEXT)
    c.drawString(ML + 8, y, "Customer Signature")

    # Right: Shop
    c.setFont('Helvetica-Bold', 8.5)
    c.setFillColor(MAROON)
    c.drawString(col_mid + 40, y + 22, "For Navrang Jewellers")
    c.setFont('Helvetica', 8)
    c.setFillColor(MED_TEXT)
    c.drawString(col_mid + 40, y, "Authorised Signatory")

    y -= 14

    # Bottom decorative bar — anchored to page bottom
    bar_y = BOTTOM_MARGIN
    c.setFillColor(MAROON)
    c.rect(ML, bar_y, PW, 16, fill=1, stroke=0)
    c.setFillColor(GOLD_LIGHT)
    c.setFont('Helvetica', 7)
    footer = "NAVRANG JEWELLERS  |  Choksi Bazar, Junagadh  |  +91-9429420243  |  Thank You for Your Trust"
    fw = c.stringWidth(footer, 'Helvetica', 7)
    c.drawString(ML + (PW - fw) / 2, bar_y + 5, footer)

    # Top gold accent on footer bar
    draw_gold_line(ML, bar_y + 16, ML + PW, 1.0)

    # E & OE line above footer bar
    c.setFont('Helvetica', 6)
    c.setFillColor(LIGHT_TEXT)
    c.drawString(ML + 6, bar_y + 20, "E & OE")
    eoe_r = "*G/P/S - Gold/Platinum/Silver  *HM - Hallmark  HUID - Hallmark Unique ID"
    eoe_w = c.stringWidth(eoe_r, 'Helvetica', 6)
    c.drawString(ML + PW - eoe_w - 6, bar_y + 20, eoe_r)

    c.setFillColor(BLACK)

    # ==============================================================
    # FINISH
    # ==============================================================
    c.showPage()
    c.save()

    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"GST Invoice PDF generated: {invoice_number} ({len(pdf_bytes)} bytes)")
    return pdf_bytes


# ══════════════════════════════════════════════════════════════════════════════
# DIGITAL DELIVERY CHALLAN PDF — CGST Rule 55 Compliant
# 3-copy: Original for Consignee / Duplicate for Transporter / Triplicate for Consignor
# ══════════════════════════════════════════════════════════════════════════════

def generate_challan_pdf(challan_data: dict, qr_url: str) -> bytes:
    """
    Generate a 3-page CGST Rule 55 Delivery Challan PDF using ReportLab.
    Each page is a copy: Original / Duplicate / Triplicate.

    Args:
        challan_data: DigitalChallan dict from MongoDB
        qr_url:       Full URL encoded in the QR code for delivery confirmation

    Returns:
        PDF bytes
    """
    from reportlab.lib.colors import HexColor
    from reportlab.platypus import PageBreak

    # ── Theme ──
    MAROON = HexColor('#8B0000')
    MAROON_LIGHT = HexColor('#FFF0F0')
    COPY_COLORS = {
        "ORIGINAL FOR CONSIGNEE": HexColor('#8B0000'),
        "DUPLICATE FOR TRANSPORTER": HexColor('#0D4E8A'),
        "TRIPLICATE FOR CONSIGNOR": HexColor('#1A6B3A'),
    }

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        rightMargin=18, leftMargin=18, topMargin=18, bottomMargin=18
    )
    styles = getSampleStyleSheet()

    def _s(name, **kw):
        return ParagraphStyle(name, parent=styles['Normal'], **kw)

    title_st  = _s('CT', fontName='Times-Bold', fontSize=22, textColor=MAROON, leading=26)
    addr_st   = _s('CA', fontName='Helvetica', fontSize=8, alignment=TA_RIGHT, leading=11, textColor=colors.black)
    hdr_st    = _s('CH', fontName='Helvetica-Bold', fontSize=7, textColor=MAROON)
    val_st    = _s('CV', fontName='Helvetica', fontSize=9, textColor=colors.black, leading=11)
    bold_val  = _s('CBV', fontName='Helvetica-Bold', fontSize=9, textColor=colors.black)
    small_st  = _s('CS', fontName='Helvetica', fontSize=7, textColor=colors.HexColor('#555555'), leading=9)
    terms_st  = _s('CTm', fontName='Helvetica', fontSize=6.5, textColor=MAROON, leading=9)

    # ── Data extraction ──
    challan_num  = sanitize_pdf_text(challan_data.get('challan_number', 'N/A'))
    raw_date     = challan_data.get('challan_date', datetime.now().isoformat())
    try:
        dt = datetime.fromisoformat(raw_date.replace('Z', '+00:00'))
        fmt_date = dt.strftime('%d/%m/%Y  %H:%M')
    except Exception:
        fmt_date = raw_date[:16] if raw_date else 'N/A'

    consignor_name  = COMPANY_NAME
    consignor_gstin = COMPANY_GST
    consignor_addr  = sanitize_pdf_text(challan_data.get('consignor_address', COMPANY_ADDRESS), 'address')

    consignee_name  = sanitize_pdf_text(challan_data.get('consignee_name', 'N/A'), 'name')
    consignee_gstin = sanitize_pdf_text(challan_data.get('consignee_gstin') or 'N/A', 'gst_number')
    consignee_addr  = sanitize_pdf_text(challan_data.get('consignee_address') or 'N/A', 'address')
    consignee_ph    = sanitize_pdf_text(challan_data.get('consignee_contact') or '', 'phone')

    purpose         = sanitize_pdf_text(challan_data.get('purpose', 'Job Work'))
    purpose_detail  = sanitize_pdf_text(challan_data.get('purpose_detail') or '', 'notes')
    place_of_supply = sanitize_pdf_text(challan_data.get('place_of_supply', 'Gujarat (24)'))

    vehicle_num     = sanitize_pdf_text(challan_data.get('vehicle_number') or '—')
    driver_name     = sanitize_pdf_text(challan_data.get('driver_name') or '—')
    driver_id       = sanitize_pdf_text(challan_data.get('driver_id') or '—')
    transporter_gst = sanitize_pdf_text(challan_data.get('transporter_gstin') or '—')
    seal_num        = sanitize_pdf_text(challan_data.get('security_seal') or '—')
    exp_return      = sanitize_pdf_text(challan_data.get('expected_return_date') or '—')

    items           = challan_data.get('items') or []

    # ── QR Code ──
    qr_buf = generate_qr_code_image(qr_url, size=120)
    qr_img = Image(qr_buf, width=2.2*cm, height=2.2*cm)

    # ── Total taxable value ──
    total_gw  = sum(sanitize_pdf_number(i.get('gross_weight', 0)) for i in items)
    total_nw  = sum(sanitize_pdf_number(i.get('net_weight', 0)) for i in items)
    total_val = sum(sanitize_pdf_number(i.get('taxable_value', 0)) for i in items)

    def _build_copy(copy_label: str):
        """Build one full page of the challan (one copy)."""
        copy_color = COPY_COLORS.get(copy_label, MAROON)
        story_part = []

        # ── Company header ──
        hdr_data = [[
            Paragraph(COMPANY_NAME, title_st),
            Paragraph(
                f"<b>{COMPANY_ADDRESS}</b><br/>"
                f"Ph: {COMPANY_PHONE}<br/>"
                f"GSTIN: {COMPANY_GST}",
                addr_st
            ),
        ]]
        hdr_tbl = Table(hdr_data, colWidths=[3.8*inch, 3.4*inch])
        hdr_tbl.setStyle(TableStyle([
            ('VALIGN', (0,0), (-1,-1), 'TOP'),
            ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ]))
        story_part.append(hdr_tbl)

        # ── Challan strip ──
        strip_para = Paragraph(
            f"<b>DELIVERY CHALLAN — {challan_num}</b>",
            _s('Strip', fontName='Helvetica-Bold', fontSize=11,
               textColor=colors.white, alignment=TA_CENTER)
        )
        copy_para = Paragraph(
            copy_label,
            _s('CopyLabel', fontName='Helvetica-Bold', fontSize=9,
               textColor=colors.white, alignment=TA_RIGHT)
        )
        strip_tbl = Table([[strip_para, copy_para]], colWidths=[4.5*inch, 2.7*inch])
        strip_tbl.setStyle(TableStyle([
            ('BACKGROUND', (0,0), (-1,-1), copy_color),
            ('TOPPADDING', (0,0), (-1,-1), 5),
            ('BOTTOMPADDING', (0,0), (-1,-1), 5),
            ('LEFTPADDING', (0,0), (0,0), 8),
            ('RIGHTPADDING', (1,0), (1,0), 8),
        ]))
        story_part.append(strip_tbl)
        story_part.append(Spacer(1, 4))

        # ── Details grid: Challan No / Date / Place of Supply ──
        meta_data = [[
            Paragraph("CHALLAN NO.", hdr_st),
            Paragraph(f"<b>{challan_num}</b>", bold_val),
            Paragraph("DATE & TIME OF REMOVAL", hdr_st),
            Paragraph(f"<b>{fmt_date}</b>", bold_val),
            Paragraph("PLACE OF SUPPLY", hdr_st),
            Paragraph(f"<b>{place_of_supply}</b>", bold_val),
        ]]
        meta_tbl = Table(meta_data, colWidths=[1.1*inch, 1.1*inch, 1.5*inch, 1.2*inch, 1.1*inch, 1.2*inch])
        meta_tbl.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, MAROON),
            ('BACKGROUND', (0,0), (0,0), MAROON_LIGHT),
            ('BACKGROUND', (2,0), (2,0), MAROON_LIGHT),
            ('BACKGROUND', (4,0), (4,0), MAROON_LIGHT),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
            ('LEFTPADDING', (0,0), (-1,-1), 5),
        ]))
        story_part.append(meta_tbl)
        story_part.append(Spacer(1, 4))

        # ── Consignor / Consignee ──
        party_data = [[
            Paragraph("CONSIGNOR (SENDER)", hdr_st),
            Paragraph("", hdr_st),
            Paragraph("CONSIGNEE (RECIPIENT)", hdr_st),
            Paragraph("", hdr_st),
        ],[
            Paragraph(f"<b>{consignor_name}</b>", bold_val),
            Paragraph(f"GSTIN: {consignor_gstin}", small_st),
            Paragraph(f"<b>{consignee_name}</b>", bold_val),
            Paragraph(f"GSTIN: {consignee_gstin}", small_st),
        ],[
            Paragraph(consignor_addr, small_st),
            Paragraph("", small_st),
            Paragraph(consignee_addr, small_st),
            Paragraph(f"Ph: {consignee_ph}" if consignee_ph else "", small_st),
        ]]
        party_tbl = Table(party_data, colWidths=[2.1*inch, 1.6*inch, 2.1*inch, 1.4*inch])
        party_tbl.setStyle(TableStyle([
            ('BOX', (0,0), (1,-1), 0.8, MAROON),
            ('BOX', (2,0), (3,-1), 0.8, MAROON),
            ('BACKGROUND', (0,0), (0,0), MAROON_LIGHT),
            ('BACKGROUND', (2,0), (2,0), MAROON_LIGHT),
            ('TOPPADDING', (0,0), (-1,-1), 3),
            ('BOTTOMPADDING', (0,0), (-1,-1), 3),
            ('LEFTPADDING', (0,0), (-1,-1), 5),
            ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ]))
        story_part.append(party_tbl)
        story_part.append(Spacer(1, 4))

        # ── Purpose & Logistics ──
        purpose_full = purpose + (f" — {purpose_detail}" if purpose_detail else "")
        logistics_data = [[
            Paragraph("PURPOSE OF SUPPLY", hdr_st),
            Paragraph(f"<b>{purpose_full}</b>", bold_val),
            Paragraph("VEHICLE NO.", hdr_st),
            Paragraph(f"<b>{vehicle_num}</b>", bold_val),
        ],[
            Paragraph("DRIVER / CARRIER", hdr_st),
            Paragraph(driver_name, val_st),
            Paragraph("DRIVER ID (DL/AADHAAR)", hdr_st),
            Paragraph(driver_id, val_st),
        ],[
            Paragraph("TRANSPORTER GSTIN", hdr_st),
            Paragraph(transporter_gst, val_st),
            Paragraph("SECURITY SEAL NO.", hdr_st),
            Paragraph(seal_num, val_st),
        ]]
        log_tbl = Table(logistics_data, colWidths=[1.5*inch, 2.2*inch, 1.5*inch, 2.0*inch])
        log_tbl.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, MAROON),
            ('BACKGROUND', (0,0), (0,0), MAROON_LIGHT),
            ('BACKGROUND', (2,0), (2,0), MAROON_LIGHT),
            ('BACKGROUND', (0,1), (0,1), MAROON_LIGHT),
            ('BACKGROUND', (2,1), (2,1), MAROON_LIGHT),
            ('BACKGROUND', (0,2), (0,2), MAROON_LIGHT),
            ('BACKGROUND', (2,2), (2,2), MAROON_LIGHT),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
            ('LEFTPADDING', (0,0), (-1,-1), 5),
        ]))
        story_part.append(log_tbl)
        story_part.append(Spacer(1, 4))

        # ── Items table ──
        item_header = [
            Paragraph("S.No", hdr_st),
            Paragraph("Description of Goods", hdr_st),
            Paragraph("Purity / Fineness", hdr_st),
            Paragraph("HSN", hdr_st),
            Paragraph("GW (g)", hdr_st),
            Paragraph("NW (g)", hdr_st),
            Paragraph("Taxable Value (₹)", hdr_st),
        ]
        item_rows = [item_header]
        for idx, item in enumerate(items, 1):
            item_rows.append([
                Paragraph(str(idx), val_st),
                Paragraph(sanitize_pdf_text(item.get('description', ''), 'notes'), val_st),
                Paragraph(sanitize_pdf_text(item.get('purity', ''), 'notes'), val_st),
                Paragraph(sanitize_pdf_text(str(item.get('hsn', '7113'))), val_st),
                Paragraph(f"{sanitize_pdf_number(item.get('gross_weight', 0)):.3f}", val_st),
                Paragraph(f"{sanitize_pdf_number(item.get('net_weight', 0)):.3f}", val_st),
                Paragraph(f"{sanitize_pdf_number(item.get('taxable_value', 0)):,.2f}", val_st),
            ])
        # Total row
        item_rows.append([
            Paragraph("", val_st),
            Paragraph("<b>TOTAL</b>", bold_val),
            Paragraph("", val_st),
            Paragraph("", val_st),
            Paragraph(f"<b>{total_gw:.3f}</b>", bold_val),
            Paragraph(f"<b>{total_nw:.3f}</b>", bold_val),
            Paragraph(f"<b>{total_val:,.2f}</b>", bold_val),
        ])
        items_tbl = Table(item_rows, colWidths=[0.35*inch, 1.9*inch, 1.0*inch, 0.5*inch, 0.7*inch, 0.7*inch, 1.05*inch])
        items_tbl.setStyle(TableStyle([
            ('GRID', (0,0), (-1,-1), 0.5, MAROON),
            ('BACKGROUND', (0,0), (-1,0), MAROON_LIGHT),
            ('BACKGROUND', (0,-1), (-1,-1), MAROON_LIGHT),
            ('ALIGN', (4,0), (-1,-1), 'RIGHT'),
            ('TOPPADDING', (0,0), (-1,-1), 4),
            ('BOTTOMPADDING', (0,0), (-1,-1), 4),
            ('LEFTPADDING', (0,0), (-1,-1), 4),
        ]))
        story_part.append(items_tbl)
        story_part.append(Spacer(1, 4))

        # ── Expected return date (for job work) ──
        if purpose == "Job Work":
            ret_data = [[
                Paragraph("EXPECTED RETURN DATE", hdr_st),
                Paragraph(f"<b>{exp_return}</b>", bold_val),
                Paragraph("", hdr_st),
                Paragraph("", val_st),
            ]]
            ret_tbl = Table(ret_data, colWidths=[1.5*inch, 1.5*inch, 2.0*inch, 2.2*inch])
            ret_tbl.setStyle(TableStyle([
                ('GRID', (0,0), (-1,-1), 0.5, MAROON),
                ('BACKGROUND', (0,0), (0,0), MAROON_LIGHT),
                ('TOPPADDING', (0,0), (-1,-1), 4),
                ('BOTTOMPADDING', (0,0), (-1,-1), 4),
                ('LEFTPADDING', (0,0), (-1,-1), 5),
            ]))
            story_part.append(ret_tbl)
            story_part.append(Spacer(1, 4))

        # ── Terms ──
        terms_lines = [
            "1. This challan is issued under CGST Rule 55 for movement of goods without a tax invoice.",
            "2. For job work: goods must be returned within 1 year (capital goods: 3 years) per Section 143 CGST Act.",
            "3. This document must accompany the goods during transit. Valid only with authorized signatory.",
            "4. Taxable value shown is the intended/insurance value for transit purposes.",
        ]
        for t in terms_lines:
            story_part.append(Paragraph(t, terms_st))
        story_part.append(Spacer(1, 6))

        # ── Footer: Signature + QR ──
        sig_block = Paragraph(
            "<br/><br/>________________________<br/>"
            f"<b>{COMPANY_NAME}</b><br/>Authorized Signatory",
            _s('Sig', fontName='Helvetica', fontSize=8, alignment=TA_LEFT)
        )
        qr_caption = Paragraph(
            f"<b>SCAN TO CONFIRM RECEIPT</b><br/>{challan_num}",
            _s('QRC', fontName='Helvetica', fontSize=7, alignment=TA_CENTER, leading=9)
        )
        qr_cell = Table([[qr_img], [qr_caption]], colWidths=[1.2*inch])
        qr_cell.setStyle(TableStyle([
            ('ALIGN', (0,0), (-1,-1), 'CENTER'),
            ('TOPPADDING', (0,0), (-1,-1), 2),
        ]))
        footer_tbl = Table([[sig_block, qr_cell]], colWidths=[5.6*inch, 1.6*inch])
        footer_tbl.setStyle(TableStyle([
            ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
            ('TOPPADDING', (0,0), (-1,-1), 4),
        ]))
        story_part.append(footer_tbl)

        # ── Timestamp footer ──
        story_part.append(Spacer(1, 3))
        story_part.append(Paragraph(
            f"Generated by Navrang ERP  ·  {challan_num}  ·  {fmt_date}  ·  {copy_label}",
            _s('FT', fontName='Helvetica', fontSize=6, textColor=colors.grey, alignment=TA_CENTER)
        ))

        return story_part

    # Build all 3 copies
    story = []
    for label in ["ORIGINAL FOR CONSIGNEE", "DUPLICATE FOR TRANSPORTER", "TRIPLICATE FOR CONSIGNOR"]:
        story.extend(_build_copy(label))
        story.append(PageBreak())
    story = story[:-1]  # remove trailing PageBreak

    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()
    logging.info(f"Delivery Challan PDF generated: {challan_data.get('challan_number')} ({len(pdf_bytes)} bytes)")
    return pdf_bytes


# ══════════════════════════════════════════════════════════════════════════════
# BRING BACK CHALLAN PDF — Jewelry being brought FROM supplier TO Navrang
# Similar to settlement PDF but with focus on delivery person and insurance coverage
# ══════════════════════════════════════════════════════════════════════════════

def generate_bring_back_challan_pdf(challan_data: dict, supplier_data: dict, qr_url: str) -> bytes:
    """
    Generate a professional Bring Back Challan PDF for jewelry being brought from supplier to Navrang.
    Includes government compliance stamp, insurance details, and delivery person tracking.

    Args:
        challan_data: BringBackChallan dict from MongoDB
        supplier_data: Supplier dict from MongoDB
        qr_url: Full URL encoded in QR code for delivery confirmation

    Returns:
        PDF bytes
    """
    buffer = io.BytesIO()

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=20,
        leftMargin=20,
        topMargin=20,
        bottomMargin=20
    )

    story = []
    styles = getSampleStyleSheet()

    # --- Styles ---
    title_style = ParagraphStyle(
        'CompanyTitle',
        parent=styles['Heading1'],
        fontName='Times-Bold',
        fontSize=28,
        textColor=THEME_COLOR,
        alignment=TA_LEFT,
        leading=32
    )

    company_details_style = ParagraphStyle(
        'CompanyDetails',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_RIGHT,
        leading=14
    )

    box_header_style = ParagraphStyle(
        'BoxHeader',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8,
        textColor=THEME_COLOR,
        alignment=TA_LEFT
    )

    box_content_style = ParagraphStyle(
        'BoxContent',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        textColor=colors.black,
        alignment=TA_LEFT,
        leading=12
    )

    # ==================== DATA PREPARATION ====================
    challan_number = sanitize_pdf_text(challan_data.get('challan_number', 'N/A'))

    created_at = challan_data.get('created_at', datetime.now().isoformat())
    try:
        date_obj = datetime.fromisoformat(created_at.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except (ValueError, TypeError, AttributeError):
        formatted_date = created_at[:10] if created_at else 'N/A'

    # Supplier details (FROM)
    supplier_name = validate_dict_field(supplier_data, 'name', 'N/A', 'name')
    supplier_address_parts = []
    if supplier_data.get('address'):
        supplier_address_parts.append(sanitize_pdf_text(supplier_data.get('address'), 'address'))
    if supplier_data.get('city'):
        supplier_address_parts.append(sanitize_pdf_text(supplier_data.get('city'), 'city'))
    if supplier_data.get('state'):
        supplier_address_parts.append(sanitize_pdf_text(supplier_data.get('state'), 'city'))
    if supplier_data.get('pin_code'):
        supplier_address_parts.append(sanitize_pdf_text(supplier_data.get('pin_code'), 'pin_code'))
    supplier_address = ', '.join(supplier_address_parts) if supplier_address_parts else 'N/A'
    supplier_phone = validate_dict_field(supplier_data, 'contact', '', 'phone')
    supplier_gstin = validate_dict_field(supplier_data, 'gst_number', '', 'gst_number')

    # Delivery person details
    delivery_person = sanitize_pdf_text(challan_data.get('delivery_person_name', 'N/A'), 'name')
    delivery_phone = sanitize_pdf_text(challan_data.get('delivery_person_phone') or '', 'phone')
    vehicle_number = sanitize_pdf_text(challan_data.get('vehicle_number') or '', 'notes')

    # Financial details
    insurance_value = sanitize_pdf_number(challan_data.get('insurance_value', 0))
    is_order = challan_data.get('is_order', False)
    is_paid = challan_data.get('is_paid', False)
    payment_amount = sanitize_pdf_number(challan_data.get('payment_amount', 0))
    payment_mode = sanitize_pdf_text(challan_data.get('payment_mode') or '', 'notes')
    remarks = sanitize_pdf_text(challan_data.get('remarks') or '', 'remarks')

    # Items
    items = challan_data.get('items', [])
    total_weight = sum(sanitize_pdf_number(item.get('weight_grams', 0)) for item in items)
    total_quantity = sum(int(item.get('quantity', 0)) for item in items)

    # ==================== HEADER ====================
    company_name_para = Paragraph(COMPANY_NAME, title_style)
    address_block = f"""
    <b>{COMPANY_ADDRESS}</b><br/>
    Ph: {COMPANY_PHONE}<br/>
    Email: {COMPANY_EMAIL}<br/>
    <b>GSTIN: {COMPANY_GST}</b>
    """
    company_addr_para = Paragraph(address_block, company_details_style)

    header_data = [[company_name_para, company_addr_para]]
    header_table = Table(header_data, colWidths=[4.0*inch, 3.5*inch])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (0,0), 0),
        ('RIGHTPADDING', (1,0), (1,0), 0),
        ('BOTTOMPADDING', (0,0), (-1,-1), 15),
    ]))
    story.append(header_table)

    # ==================== CHALLAN STRIP ====================
    strip_text = Paragraph("<b>BRING BACK CHALLAN / DELIVERY VOUCHER</b>",
                          ParagraphStyle('Strip', fontSize=12, textColor=colors.white, alignment=TA_CENTER))
    strip_table = Table([[strip_text]], colWidths=[7.5*inch])
    strip_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(strip_table)

    # ==================== CHALLAN INFO ====================
    info_data = [
        [
            Paragraph("CHALLAN NO:", box_header_style),
            Paragraph(f"<b>{challan_number}</b>", box_content_style),
            Paragraph("DATE:", box_header_style),
            Paragraph(f"<b>{formatted_date}</b>", box_content_style)
        ]
    ]

    info_table = Table(info_data, colWidths=[1.2*inch, 3.3*inch, 1.2*inch, 1.8*inch])
    info_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
    ]))
    story.append(info_table)

    # ==================== FROM/TO SECTION ====================
    party_data = [
        [
            Paragraph("FROM (SUPPLIER):", box_header_style),
            Paragraph("TO (NAVRANG JEWELLERS):", box_header_style),
        ],
        [
            Paragraph(f"<b>{supplier_name.upper()}</b>", box_content_style),
            Paragraph(f"<b>{COMPANY_NAME}</b>", box_content_style),
        ],
        [
            Paragraph(supplier_address, ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
            Paragraph(f"{COMPANY_ADDRESS}", ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
        ],
        [
            Paragraph(f"Ph: {supplier_phone}" if supplier_phone else "",
                     ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
            Paragraph(f"Ph: {COMPANY_PHONE}", ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
        ],
        [
            Paragraph(f"GSTIN: {supplier_gstin}" if supplier_gstin else "",
                     ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
            Paragraph(f"GSTIN: {COMPANY_GST}", ParagraphStyle('Small', parent=box_content_style, fontSize=9)),
        ],
    ]

    party_table = Table(party_data, colWidths=[3.75*inch, 3.75*inch])
    party_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), LIGHT_THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    story.append(party_table)

    # ==================== DELIVERY PERSON DETAILS ====================
    delivery_data = [
        [
            Paragraph("DELIVERY PERSON:", box_header_style),
            Paragraph(f"<b>{delivery_person}</b>", box_content_style),
            Paragraph("PHONE:", box_header_style),
            Paragraph(delivery_phone or "—", box_content_style),
        ],
        [
            Paragraph("VEHICLE NUMBER:", box_header_style),
            Paragraph(vehicle_number or "—", box_content_style),
            Paragraph("PURPOSE:", box_header_style),
            Paragraph("Bring Back to Navrang", box_content_style),
        ]
    ]

    delivery_table = Table(delivery_data, colWidths=[1.5*inch, 2.0*inch, 1.2*inch, 2.8*inch])
    delivery_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (0,-1), LIGHT_THEME_COLOR),
        ('BACKGROUND', (2,0), (2,-1), LIGHT_THEME_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(delivery_table)

    # ==================== ITEMS TABLE ====================
    item_header = [
        Paragraph("<b>S.No</b>", ParagraphStyle('H_Center', parent=box_header_style, alignment=TA_CENTER)),
        Paragraph("<b>ITEM DESCRIPTION</b>", box_header_style),
        Paragraph("<b>PURITY</b>", box_header_style),
        Paragraph("<b>WEIGHT (g)</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT)),
        Paragraph("<b>QTY</b>", ParagraphStyle('H_Right', parent=box_header_style, alignment=TA_RIGHT)),
    ]

    item_rows = [item_header]
    for idx, item in enumerate(items, 1):
        item_rows.append([
            Paragraph(str(idx), ParagraphStyle('C_Center', parent=box_content_style, alignment=TA_CENTER)),
            Paragraph(sanitize_pdf_text(item.get('description', ''), 'description'), box_content_style),
            Paragraph(sanitize_pdf_text(item.get('purity', ''), 'notes'), box_content_style),
            Paragraph(f"{sanitize_pdf_number(item.get('weight_grams', 0)):.3f}",
                     ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT)),
            Paragraph(str(int(item.get('quantity', 1))),
                     ParagraphStyle('C_Right', parent=box_content_style, alignment=TA_RIGHT)),
        ])

    # Add empty rows to fill space
    for _ in range(max(0, 5 - len(items))):
        item_rows.append([Paragraph("", box_content_style) for _ in range(5)])

    # Total row
    item_rows.append([
        Paragraph("", box_content_style),
        Paragraph("<b>TOTAL</b>", ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT)),
        Paragraph("", box_content_style),
        Paragraph(f"<b>{total_weight:.3f}</b>",
                 ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT)),
        Paragraph(f"<b>{total_quantity}</b>",
                 ParagraphStyle('T_Right', parent=box_content_style, alignment=TA_RIGHT)),
    ])

    item_table = Table(item_rows, colWidths=[0.5*inch, 3.5*inch, 1.3*inch, 1.2*inch, 1.0*inch])
    item_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('BACKGROUND', (0,0), (-1,0), LIGHT_THEME_COLOR),
        ('BACKGROUND', (0,-1), (-1,-1), LIGHT_THEME_COLOR),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('LEFTPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(item_table)

    # ==================== INSURANCE & PAYMENT INFO ====================
    amount_in_words = number_to_words(insurance_value)

    insurance_payment_data = [
        [
            Paragraph("<b>INSURANCE VALUE:</b>", box_content_style),
            Paragraph(f"<b>Rs. {insurance_value:,.2f}</b>",
                     ParagraphStyle('Amt', parent=box_content_style, fontSize=11, textColor=THEME_COLOR)),
        ],
        [
            Paragraph("<b>Amount in Words:</b>", box_content_style),
            Paragraph(amount_in_words, ParagraphStyle('Words', parent=box_content_style, fontSize=9)),
        ],
    ]

    if is_paid and payment_amount > 0:
        insurance_payment_data.append([
            Paragraph(f"<b>PAYMENT MADE:</b>", box_content_style),
            Paragraph(f"Rs. {payment_amount:,.2f} via {payment_mode}", box_content_style),
        ])

    if is_order:
        insurance_payment_data.append([
            Paragraph("<b>TYPE:</b>", box_content_style),
            Paragraph("Order Fulfillment", box_content_style),
        ])

    if remarks:
        insurance_payment_data.append([
            Paragraph("<b>REMARKS:</b>", box_content_style),
            Paragraph(remarks, ParagraphStyle('Remarks', parent=box_content_style, fontSize=9)),
        ])

    ins_pay_table = Table(insurance_payment_data, colWidths=[1.5*inch, 6.0*inch])
    ins_pay_table.setStyle(TableStyle([
        ('GRID', (0,0), (-1,-1), 0.5, BORDER_COLOR),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(ins_pay_table)

    # ==================== IMPORTANT NOTES ====================
    story.append(Spacer(1, 8))
    terms_text = """
    <b>IMPORTANT NOTES:</b><br/>
    1. This challan serves as proof of jewelry being transported from supplier to Navrang Jewellers.<br/>
    2. In case of government inspection or loss, this document validates legal possession and insurance coverage.<br/>
    3. The delivery person must carry valid ID proof along with this challan during transit.<br/>
    4. Upon delivery, scan the QR code below to confirm receipt and complete the transaction.<br/>
    5. Subject to Junagadh Jurisdiction. All disputes to be settled in Junagadh courts only.
    """
    terms_para = Paragraph(terms_text, ParagraphStyle('Terms', parent=styles['Normal'],
                                                      fontSize=7, textColor=THEME_COLOR, leading=9))
    story.append(terms_para)

    # ==================== FOOTER: SIGNATURE + QR + STAMP ====================
    story.append(Spacer(1, 10))

    # Generate QR code
    qr_buffer = generate_qr_code_image(qr_url, size=100)
    qr_image = Image(qr_buffer, width=2.5*cm, height=2.5*cm)

    # Load authority stamp
    import os
    stamp_path = os.path.join(os.path.dirname(__file__), '../templates/invoices/assets/stamp-authority.png')
    stamp_img = None
    if os.path.exists(stamp_path):
        try:
            stamp_img = Image(stamp_path, width=3.5*cm, height=3.5*cm)
        except Exception:
            pass

    # Left: Signature block
    sig_text = f"""
    <br/><br/>
    For, <b>{COMPANY_NAME}</b>
    <br/><br/><br/>
    <b>Authorized Signatory</b>
    """
    sig_para = Paragraph(sig_text, ParagraphStyle('Sig', parent=box_content_style, alignment=TA_LEFT))

    # Center: Authority Stamp
    if stamp_img:
        stamp_cell = [[stamp_img], [Paragraph("<b>NJ Authority Stamp</b>",
                                              ParagraphStyle('StampLabel', parent=box_content_style,
                                                           fontSize=7, alignment=TA_CENTER))]]
    else:
        stamp_cell = [[Paragraph("<b>[STAMP]</b>", ParagraphStyle('StampPlaceholder',
                                                                   parent=box_content_style,
                                                                   fontSize=16, alignment=TA_CENTER))]]

    stamp_subtable = Table(stamp_cell, colWidths=[2.5*inch])
    stamp_subtable.setStyle(TableStyle([
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
    ]))

    # Right: QR code
    qr_cell = [[qr_image],
               [Paragraph(f"<b>SCAN TO CONFIRM</b><br/>DELIVERY",
                         ParagraphStyle('QRLabel', parent=box_content_style, fontSize=7, alignment=TA_CENTER))]]
    qr_subtable = Table(qr_cell, colWidths=[1.8*inch])
    qr_subtable.setStyle(TableStyle([
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
        ('TOPPADDING', (0,0), (-1,-1), 2),
    ]))

    footer_data = [[sig_para, stamp_subtable, qr_subtable]]
    footer_table = Table(footer_data, colWidths=[2.5*inch, 2.5*inch, 2.5*inch])
    footer_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('ALIGN', (0,0), (0,0), 'LEFT'),
        ('ALIGN', (1,0), (1,0), 'CENTER'),
        ('ALIGN', (2,0), (2,0), 'CENTER'),
        ('TOPPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(footer_table)

    # ==================== TIMESTAMP ====================
    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    timestamp = Paragraph(
        f"Generated: {generated_time} | Challan: {challan_number} | System: Navrang Jewellers Management System",
        ParagraphStyle('Tiny', parent=styles['Normal'], fontSize=6, textColor=colors.gray, alignment=TA_CENTER)
    )
    story.append(Spacer(1, 8))
    story.append(timestamp)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Bring Back Challan PDF generated: {challan_number} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
