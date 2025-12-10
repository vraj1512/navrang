"""
PDF Generation Service - Professional Approval/Delivery Challan

🎯 PHASE 4: Generate settlement voucher PDFs
Creates professional PDFs for settlements with complete branding
Updated Layout: Single Page, Samor Gold Style (Red Theme, Grid Layout)
Update: Added 6x6.2cm Box Sticker at the bottom
"""
import io
import logging
from datetime import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import inch, cm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Frame, PageTemplate
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT, TA_JUSTIFY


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


def generate_settlement_pdf(settlement_data: dict, supplier_data: dict) -> bytes:
    """
    Generate a professional Approval/Delivery Challan PDF in Samor Gold style (Single Page)
    """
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
    # Extract data securely
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    full_voucher_id = settlement_data.get('id', 'N/A')
    voucher_id = full_voucher_id[-6:] if len(full_voucher_id) > 6 else full_voucher_id
    settlement_type = settlement_data.get('settlement_type', 'Fine')

    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except:
        formatted_date = voucher_date[:10]

    customer_name = supplier_data.get('name') or 'N/A'
    phone = supplier_data.get('contact_number') or supplier_data.get('phone') or 'N/A'
    customer_gst = supplier_data.get('gst_number') or 'N/A'
    customer_address = (supplier_data.get('address') or 'N/A')
    
    # Financials
    # FIX: Fetch 'insurance_value' first (sent from frontend), fallback to 'fine_paid'
    insurance_amount = settlement_data.get('insurance_value') or settlement_data.get('fine_paid') or 0.0
    weight_grams = settlement_data.get('amount') or 0.0
    courier_name = settlement_data.get('courier') or ''
    remarks = settlement_data.get('notes') or ''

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

    # ==================== NEW STICKER SECTION (6cm x 6.2cm) ====================
    # We add a spacer to push the sticker to the empty space at the bottom
    story.append(Spacer(1, 3.5*cm))
    
    # Styles for sticker (Compact)
    sticker_style_left = ParagraphStyle('StickerLeft', parent=styles['Normal'], fontName='Helvetica', fontSize=9, leading=10, alignment=TA_LEFT)
    sticker_style_center = ParagraphStyle('StickerCenter', parent=styles['Normal'], fontName='Helvetica', fontSize=9, leading=10, alignment=TA_CENTER)
    
    # Sticker Content Construction
    sticker_content = [
        Paragraph(f"To, <b>{customer_name.upper()}</b>", sticker_style_left),
        Paragraph(f"{customer_address}", sticker_style_left),
        Paragraph(f"MO NO: {phone}", sticker_style_left),
        Spacer(1, 3),
        Paragraph(f"INS: <b>{insurance_amount:,.2f}</b>", sticker_style_left),
        Paragraph(f"({amount_in_words})", ParagraphStyle('StickerTiny', parent=styles['Normal'], fontSize=7, leading=8)),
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
    
    # Add sticker to the left side (or standard flow)
    # Using a container table to ensure it doesn't stretch if we wanted to center it, 
    # but strictly appending it keeps it left-aligned like a stamp.
    story.append(sticker_table)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Professional Samor-Style PDF generated for {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
