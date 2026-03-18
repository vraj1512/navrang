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
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import inch, cm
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
    settlement_type = sanitize_pdf_text(settlement_data.get('settlement_type', 'Fine'), 'description')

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
    insurance_amount = sanitize_pdf_number(settlement_data.get('insurance_value') or settlement_data.get('fine_paid'))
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
    receipt_number = validate_dict_field(payment_data, 'receipt_number', 'N/A', 'description')
    order_number = validate_dict_field(payment_data, 'order_number', 'N/A', 'description')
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
    payment_method = sanitize_pdf_text(payment_data.get('payment_method', 'cash'), 'description').upper()

    order_total = sanitize_pdf_number(payment_data.get('order_total'))
    previous_paid = sanitize_pdf_number(payment_data.get('previous_paid'))
    total_paid_after = sanitize_pdf_number(payment_data.get('total_paid_after'))
    balance_after = sanitize_pdf_number(payment_data.get('balance_after'))

    notes = validate_dict_field(payment_data, 'notes', '', 'notes')
    received_by = validate_dict_field(payment_data, 'received_by_name', 'Staff', 'name')

    # Gold payment details - with sanitization
    is_gold_payment = payment_data.get('is_gold_payment', False)
    gold_weight = sanitize_pdf_number(payment_data.get('gold_weight_grams'))
    gold_purity = sanitize_pdf_text(payment_data.get('gold_purity', ''), 'description')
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
    order_number = validate_dict_field(order_data, 'order_number', 'N/A', 'description')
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

    status = sanitize_pdf_text(order_data.get('status', 'booked'), 'description').upper()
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
        item_type = sanitize_pdf_text(item.get('item_type', 'Item'), 'description')
        purity = sanitize_pdf_text(item.get('purity', '22K'), 'description')
        item_desc = f"{item_type.upper()} ({purity})"
        if item.get('description'):
            desc = sanitize_pdf_text(item['description'], 'description')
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
    return_reason = sanitize_pdf_text(return_data.get('return_reason', 'faulty'), 'description').upper()
    insurance_amount = sanitize_pdf_number(return_data.get('insurance_value'))
    weight_grams = sanitize_pdf_number(return_data.get('fine_metal_returned'))
    courier_name = validate_dict_field(return_data, 'courier', 'N/A', 'courier')
    tracking_number = validate_dict_field(return_data, 'tracking_number', 'Pending', 'tracking_number')
    remarks = validate_dict_field(return_data, 'return_notes', '', 'notes')

    # Item details - sanitized
    item_description = validate_dict_field(return_data, 'item_description', 'Item description not available', 'description')
    purity = sanitize_pdf_text(return_data.get('purity', ''), 'description')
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
    Generate a Tanishq-style GST Tax Invoice PDF for Navrang Jewellers.

    Args:
        invoice_data: Dictionary containing invoice details (see CLAUDE.md for schema)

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

    # --- Helper functions ---
    def safe_str(val, default=''):
        if val is None:
            return default
        return sanitize_pdf_text(str(val).strip())

    def safe_num(val, default=0.0, allow_negative=False):
        """Sanitize numeric value. allow_negative=True permits negative values."""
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

    def fmt_amount(val):
        """Format amount with commas (Indian numbering)."""
        if isinstance(val, (int, float)):
            pass
        else:
            val = safe_num(val)
        if val == 0:
            return "0.00"
        negative = val < 0
        val = abs(val)
        integer_part = int(val)
        decimal_part = round((val - integer_part) * 100)
        # Indian comma format: 1,23,456
        s = str(integer_part)
        if len(s) > 3:
            last3 = s[-3:]
            rest = s[:-3]
            # Add commas every 2 digits from right in the remaining part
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

    def draw_text(x, y, text, font='Helvetica', size=9, align='left', max_width=None, color=None):
        """Draw text with alignment support."""
        if color:
            c.setFillColor(color)
        else:
            c.setFillColor(rl_colors.black)
        c.setFont(font, size)
        if align == 'right' and max_width:
            tw = c.stringWidth(text, font, size)
            c.drawString(x + max_width - tw, y, text)
        elif align == 'center' and max_width:
            tw = c.stringWidth(text, font, size)
            c.drawString(x + (max_width - tw) / 2, y, text)
        else:
            c.drawString(x, y, text)
        c.setFillColor(rl_colors.black)

    # --- Extract data ---
    invoice_number = safe_str(invoice_data.get('invoice_number', ''))
    created_at_raw = invoice_data.get('created_at', '')
    try:
        dt = datetime.fromisoformat(str(created_at_raw))
        inv_date = dt.strftime('%d/%m/%Y')
        inv_time = dt.strftime('%I:%M %p').lower()
    except Exception:
        inv_date = safe_str(created_at_raw)
        inv_time = ''

    customer_name = safe_str(invoice_data.get('customer_name', ''), 'name')
    customer_father_name = safe_str(invoice_data.get('customer_father_name', ''))
    customer_address = safe_str(invoice_data.get('customer_address', ''), 'address')
    customer_phone = safe_str(invoice_data.get('customer_phone', ''), 'phone')
    customer_aadhar = safe_str(invoice_data.get('customer_aadhar'))
    customer_pan = safe_str(invoice_data.get('customer_pan'))
    advance_amount = safe_num(invoice_data.get('advance_amount', 0))

    items = invoice_data.get('items', [])
    if not isinstance(items, list):
        items = []

    subtotal = safe_num(invoice_data.get('subtotal'))
    cgst_total = safe_num(invoice_data.get('cgst_total'))
    sgst_total = safe_num(invoice_data.get('sgst_total'))
    grand_total = safe_num(invoice_data.get('grand_total'))
    round_off = safe_num(invoice_data.get('round_off'), allow_negative=True)
    paid_amount = safe_num(invoice_data.get('paid_amount'))
    balance_due = safe_num(invoice_data.get('balance_due'), allow_negative=True)
    amount_in_words = safe_str(invoice_data.get('amount_in_words', ''))
    payments = invoice_data.get('payments', [])
    if not isinstance(payments, list):
        payments = []

    # --- Page margins ---
    margin_left = 28
    margin_right = 28
    page_width = width - margin_left - margin_right
    y = height - 20  # start from top

    # --- Colors ---
    dark_navy = rl_colors.HexColor('#1a1a2e')
    dark_maroon = rl_colors.HexColor('#4a0e0e')
    header_bg = rl_colors.HexColor('#2c2c54')
    light_gray = rl_colors.HexColor('#f0f0f0')
    border_color = rl_colors.HexColor('#333333')
    red_color = rl_colors.HexColor('#cc0000')

    # ============================================================
    # SECTION 1 - TOP HEADER
    # ============================================================

    # Top line: GST | Prayer | Phone
    c.setFont('Helvetica', 6.5)
    c.setFillColor(rl_colors.gray)
    c.drawString(margin_left, y, "GST: 24AAKFN2459A1ZK | PAN: AAKFN2459A")
    prayer = "!! Shree Ganeshay Namah !!"
    prayer_w = c.stringWidth(prayer, 'Helvetica-Oblique', 6.5)
    c.setFont('Helvetica-Oblique', 6.5)
    c.drawString(margin_left + (page_width - prayer_w) / 2, y, prayer)
    phone_text = "+91-9429420243 | +91-9898235406"
    phone_w = c.stringWidth(phone_text, 'Helvetica', 6.5)
    c.drawString(margin_left + page_width - phone_w, y, phone_text)

    # "CUSTOMER COPY" top right
    c.setFont('Helvetica-Bold', 7)
    c.setFillColor(dark_maroon)
    cc_text = "CUSTOMER COPY"
    cc_w = c.stringWidth(cc_text, 'Helvetica-Bold', 7)
    c.drawString(margin_left + page_width - cc_w, y + 10, cc_text)
    c.setFillColor(rl_colors.black)

    y -= 20

    # NAVRANG JEWELLERS - large centered
    c.setFont('Times-Bold', 22)
    c.setFillColor(dark_navy)
    title = "NAVRANG JEWELLERS"
    tw = c.stringWidth(title, 'Times-Bold', 22)
    c.drawString(margin_left + (page_width - tw) / 2, y, title)
    c.setFillColor(rl_colors.black)
    y -= 14

    # Address in italic
    c.setFont('Helvetica-Oblique', 8)
    c.setFillColor(rl_colors.gray)
    addr_line = "Opp. Commercial Co-operative Bank, Choksi Bazar, Junagadh - 362001"
    aw = c.stringWidth(addr_line, 'Helvetica-Oblique', 8)
    c.drawString(margin_left + (page_width - aw) / 2, y, addr_line)
    c.setFillColor(rl_colors.black)
    y -= 10

    # Horizontal line
    c.setStrokeColor(border_color)
    c.setLineWidth(0.8)
    c.line(margin_left, y, margin_left + page_width, y)
    y -= 14

    # "GST INVOICE" centered
    c.setFont('Helvetica-Bold', 12)
    c.setFillColor(dark_navy)
    gi = "GST INVOICE"
    giw = c.stringWidth(gi, 'Helvetica-Bold', 12)
    c.drawString(margin_left + (page_width - giw) / 2, y, gi)
    c.setFillColor(rl_colors.black)
    y -= 8

    # Thin line below GST INVOICE
    c.setLineWidth(0.5)
    c.line(margin_left, y, margin_left + page_width, y)
    y -= 4

    # ============================================================
    # SECTION 2 - SHOP + CUSTOMER (two columns with border)
    # ============================================================
    section2_top = y
    col_mid = margin_left + page_width / 2
    left_x = margin_left + 6
    right_x = col_mid + 6
    right_end = margin_left + page_width - 6
    line_h = 11  # line height for this section

    y -= line_h
    # Left column: TAX INVOICE header
    c.setFont('Helvetica-Bold', 9)
    c.drawString(left_x, y, "TAX INVOICE")

    # Right column: Invoice No
    draw_text(right_x, y, f"Invoice No: {invoice_number}", 'Helvetica-Bold', 8.5,
              'right', right_end - right_x)
    y -= line_h

    c.setFont('Helvetica-Bold', 8.5)
    c.drawString(left_x, y, "Navrang Jewellers")
    date_time_str = f"Date: {inv_date}  Time: {inv_time}"
    draw_text(right_x, y, date_time_str, 'Helvetica', 8, 'right', right_end - right_x)
    y -= line_h

    c.setFont('Helvetica', 7.5)
    c.drawString(left_x, y, "Opp. Commercial Co-operative Bank")
    y -= line_h
    c.drawString(left_x, y, "Choksi Bazar, Junagadh - 362001")

    # Customer details start on right
    cust_y = y
    c.setFont('Helvetica-Bold', 8)
    c.drawString(right_x, cust_y, "CUSTOMER DETAILS:")
    cust_y -= line_h

    y -= line_h
    c.setFont('Helvetica', 7.5)
    c.drawString(left_x, y, "Ph: +91-9429420243 / +91-9898235406")

    c.setFont('Helvetica', 7.5)
    name_display = customer_name
    if customer_father_name:
        name_display = f"{customer_name} S/o {customer_father_name}"
    c.drawString(right_x, cust_y, f"NAME    : {name_display}")
    cust_y -= line_h

    y -= line_h
    c.drawString(left_x, y, "GSTIN: 24AAKFN2459A1ZK")

    # Address might be long, truncate for display
    addr_display = customer_address if len(customer_address) <= 45 else customer_address[:42] + "..."
    c.drawString(right_x, cust_y, f"ADDRESS : {addr_display}")
    cust_y -= line_h

    y -= line_h
    c.drawString(left_x, y, "State Code: 24")

    c.drawString(right_x, cust_y, f"Ph      : {customer_phone}")
    cust_y -= line_h

    if customer_aadhar:
        c.drawString(right_x, cust_y, f"AADHAR  : {customer_aadhar}")
        cust_y -= line_h

    if customer_pan:
        c.drawString(right_x, cust_y, f"PAN     : {customer_pan}")
        cust_y -= line_h

    # Use whichever column went lower
    y = min(y, cust_y) - 6
    section2_bottom = y

    # Draw border box around section 2
    c.setStrokeColor(border_color)
    c.setLineWidth(0.5)
    c.rect(margin_left, section2_bottom, page_width, section2_top - section2_bottom)
    # Vertical divider
    c.line(col_mid, section2_bottom, col_mid, section2_top)

    y -= 4

    # ============================================================
    # SECTION 3 - ITEM TABLE
    # ============================================================

    # Column definitions (must fit ~539 pts)
    # Columns: Detail | Purity | Qty | HSN | GrossWt | NetWt | Rate/g | GrossVal | Making | Stone | SGST | CGST | ProductVal
    col_widths = [90, 28, 24, 28, 38, 38, 42, 52, 48, 42, 36, 36, 52]
    total_table_w = sum(col_widths)
    # Scale to fit page_width
    scale = page_width / total_table_w
    col_widths = [w * scale for w in col_widths]

    headers = [
        "Detail of Ornament\n/ HUID",
        "Purity",
        "Net\nQty",
        "HSN",
        "Gross\nWt (g)",
        "Net\nWt (g)",
        "Rate/g\n(Rs.)",
        "Gross Value\n(Rs.)",
        "Making\nCharges\n(Rs.)",
        "Stone+\nOther\n(Rs.)",
        "SGST\n1.50%",
        "CGST\n1.50%",
        "Product\nValue\n(Rs.)"
    ]

    # Header row background
    table_top = y
    header_h = 28
    c.setFillColor(header_bg)
    c.rect(margin_left, y - header_h, page_width, header_h, fill=1, stroke=1)
    c.setFillColor(rl_colors.white)

    # Draw header text
    hx = margin_left
    for i, hdr in enumerate(headers):
        lines = hdr.split('\n')
        hy = y - 7
        for line in lines:
            c.setFont('Helvetica-Bold', 6)
            lw = c.stringWidth(line, 'Helvetica-Bold', 6)
            # Center in column
            c.drawString(hx + (col_widths[i] - lw) / 2, hy, line)
            hy -= 7
        hx += col_widths[i]

    c.setFillColor(rl_colors.black)
    y -= header_h

    # Draw column vertical lines for header
    c.setStrokeColor(border_color)
    c.setLineWidth(0.3)
    cx = margin_left
    for w in col_widths:
        c.line(cx, table_top, cx, y)
        cx += w
    c.line(cx, table_top, cx, y)  # right edge

    # Data rows
    row_h = 14
    sub_row_h = 10
    total_qty = 0
    total_gross_wt = 0.0
    total_net_wt = 0.0
    total_metal_value = 0.0
    total_making = 0.0
    total_stone = 0.0
    total_sgst = 0.0
    total_cgst = 0.0
    total_product_val = 0.0

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue

        desc = safe_str(item.get('description', ''), 'description')
        sub_desc = safe_str(item.get('sub_description', ''), 'description')
        huid = safe_str(item.get('huid', ''), 'default')
        qty = int(safe_num(item.get('qty', 1)))
        hsn = safe_str(item.get('hsn', '7113'), 'default')
        purity = safe_str(item.get('purity', ''), 'default')
        gross_wt = safe_num(item.get('gross_weight'))
        net_wt = safe_num(item.get('net_weight'))
        metal_rate = safe_num(item.get('metal_rate'))
        metal_value = safe_num(item.get('metal_value'))
        making = safe_num(item.get('making_charge_amount'))
        stone = safe_num(item.get('stone_charge')) + safe_num(item.get('other_charges'))
        sgst_amt = safe_num(item.get('sgst_amount'))
        cgst_amt = safe_num(item.get('cgst_amount'))
        item_total = safe_num(item.get('total_value'))

        total_qty += qty
        total_gross_wt += gross_wt
        total_net_wt += net_wt
        total_metal_value += metal_value
        total_making += making
        total_stone += stone
        total_sgst += sgst_amt
        total_cgst += cgst_amt
        total_product_val += item_total

        # Alternating row background
        if idx % 2 == 0:
            c.setFillColor(light_gray)
            c.rect(margin_left, y - row_h, page_width, row_h, fill=1, stroke=0)
            c.setFillColor(rl_colors.black)

        # Draw data row
        data_cells = [
            desc,
            purity,
            str(qty),
            hsn,
            f"{gross_wt:.3f}",
            f"{net_wt:.3f}",
            fmt_amount(metal_rate),
            fmt_amount(metal_value),
            fmt_amount(making),
            fmt_amount(stone),
            fmt_amount(sgst_amt),
            fmt_amount(cgst_amt),
            fmt_amount(item_total)
        ]

        dx = margin_left
        for ci, cell in enumerate(data_cells):
            c.setFont('Helvetica-Bold' if ci == 0 else 'Helvetica', 7.5)
            if ci == 0:
                # Left align description
                c.drawString(dx + 3, y - 10, cell)
            elif ci in (1, 2, 3):
                # Center align purity, qty, hsn
                cw = c.stringWidth(cell, 'Helvetica', 7.5)
                c.drawString(dx + (col_widths[ci] - cw) / 2, y - 10, cell)
            else:
                # Right align numbers
                cw = c.stringWidth(cell, 'Helvetica', 7.5)
                c.drawString(dx + col_widths[ci] - cw - 3, y - 10, cell)
            dx += col_widths[ci]

        y -= row_h

        # Sub-row: HUID / sub_description
        has_sub = bool(huid or sub_desc)
        extra_sub_rows = 0
        if has_sub:
            sub_text_parts = []
            if sub_desc:
                sub_text_parts.append(sub_desc)
            if huid:
                sub_text_parts.append(f"HUID: {huid}")
            sub_text = " | ".join(sub_text_parts)
            c.setFont('Helvetica', 6.5)
            c.setFillColor(rl_colors.HexColor('#666666'))
            c.drawString(margin_left + 3, y - 8, sub_text)
            c.setFillColor(rl_colors.black)
            y -= sub_row_h
            extra_sub_rows += 1

        # Sub-rows: Addon charges breakdown (Diamond, Rhodium, HM, Kundan, Other)
        item_addons = item.get('addons', [])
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

                # Build addon description text
                name = a_label if a_label else a_type
                parts = [f"  + {name}:"]
                if a_qty > 0:
                    parts.append(f"{a_qty}pc")
                if a_weight > 0:
                    parts.append(f"x {a_weight:.3f}g")
                if a_rate > 0:
                    parts.append(f"@ Rs.{fmt_amount(a_rate)}")
                addon_text = " ".join(parts)
                addon_amt_text = f"Rs.{fmt_amount(a_amount)}"

                c.setFont('Helvetica-Oblique', 6)
                c.setFillColor(rl_colors.HexColor('#555555'))
                c.drawString(margin_left + 8, y - 8, addon_text)
                # Right-align the amount in the Stone+Other column area
                stone_col_x = margin_left + sum(col_widths[:9])  # Stone+Other is column index 9
                stone_col_w = col_widths[9]
                amt_w = c.stringWidth(addon_amt_text, 'Helvetica-Oblique', 6)
                c.drawString(stone_col_x + stone_col_w - amt_w - 3, y - 8, addon_amt_text)
                c.setFillColor(rl_colors.black)
                y -= sub_row_h
                extra_sub_rows += 1

        # Vertical lines for this row
        cx = margin_left
        row_top = y + row_h + (sub_row_h * extra_sub_rows)
        for w in col_widths:
            c.line(cx, row_top, cx, y)
            cx += w
        c.line(cx, row_top, cx, y)

    # --- Grand Total Row ---
    total_row_h = 16
    c.setFillColor(header_bg)
    c.rect(margin_left, y - total_row_h, page_width, total_row_h, fill=1, stroke=1)
    c.setFillColor(rl_colors.white)
    c.setFont('Helvetica-Bold', 7.5)

    total_cells = [
        "TOTAL",
        "",
        str(total_qty),
        "",
        f"{total_gross_wt:.3f}",
        f"{total_net_wt:.3f}",
        "",
        fmt_amount(total_metal_value),
        fmt_amount(total_making),
        fmt_amount(total_stone),
        fmt_amount(total_sgst),
        fmt_amount(total_cgst),
        fmt_amount(total_product_val)
    ]

    dx = margin_left
    for ci, cell in enumerate(total_cells):
        if not cell:
            dx += col_widths[ci]
            continue
        if ci == 0:
            c.drawString(dx + 3, y - 11, cell)
        elif ci in (2, 3):
            cw = c.stringWidth(cell, 'Helvetica-Bold', 7.5)
            c.drawString(dx + (col_widths[ci] - cw) / 2, y - 11, cell)
        else:
            cw = c.stringWidth(cell, 'Helvetica-Bold', 7.5)
            c.drawString(dx + col_widths[ci] - cw - 3, y - 11, cell)
        dx += col_widths[ci]

    # Total row vertical lines
    cx = margin_left
    for w in col_widths:
        c.setStrokeColor(rl_colors.HexColor('#555555'))
        c.line(cx, y, cx, y - total_row_h)
        cx += w
    c.line(cx, y, cx, y - total_row_h)

    c.setFillColor(rl_colors.black)
    c.setStrokeColor(border_color)
    y -= total_row_h
    y -= 6

    # ============================================================
    # SECTION 4 - BOTTOM (two columns: payment left, summary right)
    # ============================================================
    section4_top = y
    left_x = margin_left + 6
    right_col_start = col_mid + 4
    right_end = margin_left + page_width - 6
    right_col_w = right_end - right_col_start

    # --- LEFT COLUMN: Payment details ---
    ly = y - 12
    c.setFont('Helvetica-Bold', 8.5)
    c.drawString(left_x, ly, f"Total Qty Purchased: {total_qty}")
    ly -= 16

    c.setFont('Helvetica-Bold', 8.5)
    c.drawString(left_x, ly, "PAYMENT DETAILS:")
    ly -= 14

    # Payment table header
    pay_col1 = 80
    pay_col2 = 70
    pay_col3 = 80
    c.setFont('Helvetica-Bold', 7)
    c.drawString(left_x, ly, "Payment Mode")
    c.drawString(left_x + pay_col1, ly, "Doc No")
    draw_text(left_x + pay_col1 + pay_col2, ly, "Amount (Rs.)", 'Helvetica-Bold', 7,
              'right', pay_col3)
    ly -= 2
    c.setLineWidth(0.3)
    c.line(left_x, ly, left_x + pay_col1 + pay_col2 + pay_col3, ly)
    ly -= 10

    # Payment rows
    c.setFont('Helvetica', 7.5)
    total_paid_shown = 0.0
    for pmt in payments:
        if not isinstance(pmt, dict):
            continue
        mode = safe_str(pmt.get('mode', ''), 'default')
        ref = safe_str(pmt.get('reference', ''), 'default')
        amt = safe_num(pmt.get('amount'))
        total_paid_shown += amt
        c.drawString(left_x, ly, mode)
        c.drawString(left_x + pay_col1, ly, ref)
        draw_text(left_x + pay_col1 + pay_col2, ly, fmt_amount(amt), 'Helvetica', 7.5,
                  'right', pay_col3)
        ly -= 11

    c.setLineWidth(0.3)
    c.line(left_x, ly + 4, left_x + pay_col1 + pay_col2 + pay_col3, ly + 4)
    ly -= 2

    c.setFont('Helvetica-Bold', 7.5)
    c.drawString(left_x, ly, f"Total Amount Paid:")
    draw_text(left_x + pay_col1 + pay_col2, ly, fmt_amount(paid_amount), 'Helvetica-Bold', 7.5,
              'right', pay_col3)
    ly -= 16

    # Payment received lines
    for pmt in payments:
        if not isinstance(pmt, dict):
            continue
        pmt_date = safe_str(pmt.get('date', ''), 'default')
        mode = safe_str(pmt.get('mode', ''), 'default')
        amt = safe_num(pmt.get('amount'))
        c.setFont('Helvetica', 7)
        c.drawString(left_x, ly, f"{pmt_date} / {mode} RECEIVED: {fmt_amount(amt)}")
        ly -= 10

    ly -= 6
    c.setFont('Helvetica-Bold', 7.5)
    c.drawString(left_x, ly, f"PAID AMOUNT: {amount_in_words}")
    ly -= 4

    # --- RIGHT COLUMN: Bill summary ---
    ry = y - 12
    label_w = right_col_w - 75
    val_w = 75

    def draw_summary_line(label, value, bold=False, color=None):
        nonlocal ry
        font = 'Helvetica-Bold' if bold else 'Helvetica'
        size = 8 if bold else 7.5
        c.setFont(font, size)
        if color:
            c.setFillColor(color)
        c.drawString(right_col_start, ry, label)
        draw_text(right_col_start + label_w, ry, value, font, size, 'right', val_w, color)
        if color:
            c.setFillColor(rl_colors.black)
        ry -= 11

    draw_summary_line("Product total value:", fmt_amount(subtotal))
    draw_summary_line("Additional Other charges:", "0.00")
    draw_summary_line("Other charges:", "0.00")
    draw_summary_line("Total Other charges values:", "0.00")
    draw_summary_line("Net invoice value:", fmt_amount(subtotal))

    # Separator
    c.setLineWidth(0.3)
    c.line(right_col_start, ry + 4, right_end, ry + 4)
    ry -= 2

    draw_summary_line("BILL AMOUNT:", fmt_amount(subtotal), bold=True)
    draw_summary_line(f"CGST (1.50%):", fmt_amount(cgst_total))
    draw_summary_line(f"SGST (1.50%):", fmt_amount(sgst_total))

    # Separator
    c.setLineWidth(0.3)
    c.line(right_col_start, ry + 4, right_end, ry + 4)
    ry -= 2

    draw_summary_line("FINAL AMOUNT:", fmt_amount(grand_total), bold=True)
    draw_summary_line("ROUND OFF:", fmt_amount(round_off))
    if advance_amount > 0:
        draw_summary_line("ADVANCE PAID:", f"(-) {fmt_amount(advance_amount)}")
        net_payable = grand_total - advance_amount
        draw_summary_line("NET PAYABLE:", fmt_amount(max(0, net_payable)), bold=True)
    else:
        draw_summary_line("Total amount to be paid:", fmt_amount(grand_total), bold=True)

    # Balance due - red if credit (negative)
    balance_text = fmt_amount(abs(balance_due))
    if balance_due < 0:
        balance_text = f"{balance_text} CR"
        draw_summary_line("BALANCE DUE:", balance_text, bold=True, color=red_color)
    elif balance_due > 0:
        draw_summary_line("BALANCE DUE:", balance_text, bold=True)
    else:
        draw_summary_line("BALANCE DUE:", "0.00", bold=True)

    # Use whichever column went lower
    y = min(ly, ry) - 4
    section4_bottom = y

    # Draw border box around section 4
    c.setStrokeColor(border_color)
    c.setLineWidth(0.5)
    c.rect(margin_left, section4_bottom, page_width, section4_top - section4_bottom)
    # Vertical divider
    c.line(col_mid, section4_bottom, col_mid, section4_top)

    y -= 6

    # ============================================================
    # SECTION 5 - FOOTNOTES
    # ============================================================
    footnotes = [
        "Please note that the net amount includes Metal Value, Cost of Stones, Making Charges/Wastage Charges, GST and other taxes.",
        "Weight verified and received product in good condition.",
        "I hereby confirm the purity, weight and value of the jewellery.",
        "NA - Not Applicable, since the product is sold by piece/number.",
        "Cash payments of Rs. 2 Lakhs and above require PAN card copy with self-attestation.",
        "Exchange within 7 days with original invoice in same condition.",
        "Hallmarking charges Rs. 45.00/- per piece.",
        "All disputes subject to Junagadh jurisdiction only."
    ]

    c.setFont('Helvetica', 6.5)
    c.setFillColor(rl_colors.HexColor('#444444'))
    for i, note in enumerate(footnotes, 1):
        c.drawString(margin_left + 2, y, f"{i}. {note}")
        y -= 9
    c.setFillColor(rl_colors.black)

    y -= 4

    # ============================================================
    # SECTION 6 - SIGNATURE BLOCK
    # ============================================================
    c.setLineWidth(0.3)
    c.setStrokeColor(border_color)

    sig_top = y
    y -= 12
    c.setFont('Helvetica', 7.5)
    c.drawString(margin_left + 2, y, "Read/Understood and agreed to the terms and conditions:")
    y -= 20

    # Left: customer sig
    c.setFont('Helvetica', 7.5)
    c.drawString(margin_left + 2, y, f"Customer name: _________________________")
    # Right: for Navrang
    c.drawString(col_mid + 30, y, "For Navrang Jewellers")
    y -= 16

    c.drawString(margin_left + 2, y, "Customer signature: _____________________")
    c.drawString(col_mid + 30, y, "Authorised Signatory: ___________________")

    y -= 14
    # E & OE + See overleaf
    c.setFont('Helvetica', 6.5)
    c.setFillColor(rl_colors.gray)
    eoe_text = "E & OE"
    see_text = "See overleaf"
    c.drawString(col_mid + 30, y, eoe_text)
    sw = c.stringWidth(see_text, 'Helvetica', 6.5)
    c.drawString(margin_left + page_width - sw, y, see_text)

    y -= 10
    # Footer abbreviation line
    footer_text = "*G/P/S \u2013 Gold/Platinum/Silver  *HM \u2013 Hallmark  HUID \u2013 Hallmark Unique ID"
    fw = c.stringWidth(footer_text, 'Helvetica', 6)
    c.setFont('Helvetica', 6)
    c.drawString(margin_left + (page_width - fw) / 2, y, footer_text)
    c.setFillColor(rl_colors.black)

    # Border around signature section
    c.setStrokeColor(border_color)
    c.setLineWidth(0.5)
    c.rect(margin_left, y - 4, page_width, sig_top - y + 4)

    # ============================================================
    # FINISH
    # ============================================================
    c.showPage()
    c.save()

    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"GST Invoice PDF generated: {invoice_number} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
