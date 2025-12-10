"""
PDF Generation Service - Professional Approval/Delivery Challan

🎯 PHASE 4: Generate settlement voucher PDFs
Creates professional PDFs for settlements with complete branding
Updated Layout: A4 Size, Approval/Delivery Challan Format
"""
import io
import logging
from datetime import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT


def number_to_words(num):
    """Convert number to Indian rupees format in words"""
    # Handle decimals
    rupees = int(num)
    paise = int((num - rupees) * 100)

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

    if rupees == 0:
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

    words = ' '.join(result) + ' Rupees'

    if paise > 0:
        words += ' and ' + convert_below_thousand(paise) + ' Paise'

    return words + ' Only'

# Company details
COMPANY_NAME = "NAVRANG JEWELLERS"
COMPANY_ADDRESS = "Choksi Bazar, Junagadh, Gujarat 362001"
COMPANY_PHONE = "9429159819 / 9898235406"
COMPANY_EMAIL = "contact@navrangjewellers.com"
COMPANY_GST = "24AAKFN2459A1ZK"


def generate_settlement_pdf(settlement_data: dict, supplier_data: dict) -> bytes:
    """
    Generate a professional Approval/Delivery Challan PDF with complete branding

    Args:
        settlement_data: Settlement record from database
        supplier_data: Supplier/Customer record from database

    Returns:
        bytes: PDF file content
    """
    buffer = io.BytesIO()
    # Ensure A4 size for instant printing
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        rightMargin=40,
        leftMargin=40,
        topMargin=30,
        bottomMargin=30
    )
    story = []
    styles = getSampleStyleSheet()

    # Custom styles
    company_name_style = ParagraphStyle(
        'CompanyName',
        parent=styles['Heading1'],
        fontSize=32,
        textColor=colors.HexColor('#0f172a'),
        spaceAfter=5,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold',
    )

    header_style = ParagraphStyle(
        'Header',
        parent=styles['Normal'],
        fontSize=14,
        textColor=colors.HexColor('#0f172a'),
        alignment=TA_CENTER,
        fontName='Helvetica-Bold',
        spaceAfter=4,
    )

    # ==================== HEADER SECTION ====================
    # Company Name
    story.append(Paragraph(COMPANY_NAME, company_name_style))

    # Address
    story.append(Paragraph(COMPANY_ADDRESS, header_style))

    # Contact and Email
    contact_style = ParagraphStyle('Contact', parent=header_style, fontSize=13)
    story.append(Paragraph(f"{COMPANY_PHONE} | {COMPANY_EMAIL}", contact_style))

    # GST Number
    gst_style = ParagraphStyle('GST', parent=header_style, fontSize=13, textColor=colors.HexColor('#1e40af'))
    story.append(Paragraph(f"GSTIN: {COMPANY_GST}", gst_style))

    story.append(Spacer(1, 0.25*inch))

    # Decorative line
    line_data = [['']]
    line_table = Table(line_data, colWidths=[7.2*inch])
    line_table.setStyle(TableStyle([
        ('LINEABOVE', (0, 0), (-1, 0), 3, colors.HexColor('#1e40af')),
        ('LINEBELOW', (0, 0), (-1, 0), 1, colors.HexColor('#60a5fa'))
    ]))
    story.append(line_table)
    story.append(Spacer(1, 0.15*inch))

    # ==================== CHALLAN TITLE ====================
    # UPDATED: Changed title to APPROVAL/DELIVERY CHALLAN
    title_data = [['APPROVAL/DELIVERY CHALLAN']]
    title_table = Table(title_data, colWidths=[7.2*inch])
    title_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#fee2e2')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.HexColor('#dc2626')),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('FONTNAME', (0, 0), (-1, -1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 18),
        ('TOPPADDING', (0, 0), (-1, -1), 12),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('BOX', (0, 0), (-1, -1), 2, colors.HexColor('#dc2626')),
    ]))
    story.append(title_table)
    story.append(Spacer(1, 0.2*inch))

    # ==================== CHALLAN DETAILS ====================
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    full_voucher_id = settlement_data.get('id', 'N/A')
    voucher_id = full_voucher_id[-8:] if len(full_voucher_id) > 8 else full_voucher_id
    settlement_type = settlement_data.get('settlement_type', 'N/A')

    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except:
        formatted_date = voucher_date[:10]

    # Handle None values and fetch correct fields
    customer_name = supplier_data.get('name') or 'N/A'
    
    # UPDATED: Prioritize 'contact_number' then 'phone'
    phone = supplier_data.get('contact_number') or supplier_data.get('phone') or 'N/A'
    
    # UPDATED: Label logic changed to Customer GST
    customer_gst = supplier_data.get('gst_number') or 'N/A'
    
    # Address handling
    supplier_address = (supplier_data.get('address') or 'N/A')

    # UPDATED: Table Structure
    # Row 1: Challan No | Date
    # Row 2: Customer Name | Item Type (Previously Settlement Type)
    # Row 3: Phone | Customer GST
    # Row 4: Address (Spans across)
    
    # Note: Column widths adjusted slightly to accommodate long label "APPROVAL/DELIVERY CHALLAN NO.:-"
    details_data = [
        ['APPROVAL/DELIVERY CHALLAN NO.:-', voucher_id, 'Date:', formatted_date],
        ['Customer Name:', customer_name[:30], 'Item Type:', settlement_type],
        ['Phone:', phone, 'Customer GST:', customer_gst],
        ['Address:', supplier_address, '', ''], # Empty cells for spanning
    ]

    details_table = Table(details_data, colWidths=[2.6*inch, 2.0*inch, 1.2*inch, 1.4*inch])
    details_table.setStyle(TableStyle([
        # Label columns - bold
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f1f5f9')), # Col 0 Labels
        ('BACKGROUND', (2, 0), (2, 2), colors.HexColor('#f1f5f9')), # Col 2 Labels (Row 0-2)
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTNAME', (2, 0), (2, -1), 'Helvetica-Bold'),

        # Date cell - yellow highlight
        ('BACKGROUND', (3, 0), (3, 0), colors.HexColor('#fef3c7')),
        ('FONTNAME', (3, 0), (3, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (3, 0), (3, 0), 12),

        # Address Span: Make address big by spanning columns 1, 2, and 3 in the last row
        ('SPAN', (1, 3), (-1, 3)),
        
        # All cells
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'), # Labels aligned right
        ('ALIGN', (2, 0), (2, -1), 'RIGHT'), # Labels aligned right
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),  # Values aligned left
        ('ALIGN', (3, 0), (3, -1), 'LEFT'),  # Values aligned left
        
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#cbd5e1')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(details_table)
    story.append(Spacer(1, 0.3*inch))

    # ==================== SECTION HEADER ====================
    # UPDATED: Changed to ITEM DETAILS
    section_header_data = [['ITEM DETAILS']]
    section_header_table = Table(section_header_data, colWidths=[7.2*inch])
    section_header_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#1e40af')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.white),
        ('FONTNAME', (0, 0), (-1, -1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 12),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('LEFTPADDING', (0, 0), (-1, -1), 12),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.append(section_header_table)
    story.append(Spacer(1, 0.1*inch))

    # ==================== PAYMENT/ITEM DETAILS ====================
    insurance_value = settlement_data.get('fine_paid') or 0
    cash_paid = settlement_data.get('cash_paid') or 0
    fine_grams = settlement_data.get('amount') or 0

    payment_data = [
        ['1. Fine metal 24k999', 'Amount (Rs.)'],
        [f'{fine_grams:.3f} gm', f'Rs. {insurance_value:,.2f}']
    ]

    payment_table = Table(payment_data, colWidths=[4.8*inch, 2.4*inch])
    payment_table.setStyle(TableStyle([
        # Header row
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1e40af')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 12),

        # Data row
        ('BACKGROUND', (0, 1), (-1, 1), colors.white),
        ('TEXTCOLOR', (0, 1), (-1, 1), colors.black),
        ('FONTNAME', (0, 1), (-1, 1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 1), (-1, 1), 11),

        # Alignment
        ('ALIGN', (1, 0), (-1, -1), 'RIGHT'),
        ('ALIGN', (0, 0), (0, -1), 'LEFT'),

        # Padding
        ('BOTTOMPADDING', (0, 0), (-1, -1), 14),
        ('TOPPADDING', (0, 0), (-1, -1), 14),
        ('LEFTPADDING', (0, 0), (-1, -1), 12),
        ('RIGHTPADDING', (0, 0), (-1, -1), 12),

        # Borders
        ('GRID', (0, 0), (-1, -1), 2, colors.HexColor('#1e40af')),
        ('LINEBELOW', (0, 0), (-1, 0), 2, colors.white),

        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(payment_table)
    story.append(Spacer(1, 0.3*inch))

    # ==================== NOTES SECTION ====================
    if settlement_data.get('notes'):
        notes_header_data = [['NOTES / REMARKS']]
        notes_header_table = Table(notes_header_data, colWidths=[7.2*inch])
        notes_header_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#059669')),
            ('TEXTCOLOR', (0, 0), (-1, -1), colors.white),
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica-Bold'),
            ('FONTSIZE', (0, 0), (-1, -1), 12),
            ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
            ('LEFTPADDING', (0, 0), (-1, -1), 12),
            ('TOPPADDING', (0, 0), (-1, -1), 10),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ]))
        story.append(notes_header_table)
        story.append(Spacer(1, 0.1*inch))

        notes_text = settlement_data['notes']
        notes_data = [[notes_text]]
        notes_table = Table(notes_data, colWidths=[7.2*inch])
        notes_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f9fafb')),
            ('TEXTCOLOR', (0, 0), (-1, -1), colors.HexColor('#374151')),
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 0), (-1, -1), 10),
            ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
            ('LEFTPADDING', (0, 0), (-1, -1), 12),
            ('RIGHTPADDING', (0, 0), (-1, -1), 12),
            ('TOPPADDING', (0, 0), (-1, -1), 12),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
            ('BOX', (0, 0), (-1, -1), 1.5, colors.HexColor('#d1d5db')),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ]))
        story.append(notes_table)
        story.append(Spacer(1, 0.3*inch))

    # ==================== BOTTOM SECTION ====================

    # Courier name
    courier_name = settlement_data.get('courier') or 'N/A'
    courier_data = [['Courier Name:', courier_name]]
    courier_table = Table(courier_data, colWidths=[2*inch, 5.2*inch])
    courier_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, 0), colors.HexColor('#f1f5f9')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('FONTNAME', (0, 0), (0, 0), 'Helvetica-Bold'),
        ('FONTNAME', (1, 0), (1, 0), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('ALIGN', (0, 0), (0, 0), 'RIGHT'),
        ('ALIGN', (1, 0), (1, 0), 'LEFT'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#cbd5e1')),
    ]))
    story.append(courier_table)
    story.append(Spacer(1, 0.15*inch))

    # Insurance value
    insurance_data = [['Insurance Value:', f"Rs. {insurance_value:,.2f}"]]
    insurance_table = Table(insurance_data, colWidths=[2*inch, 5.2*inch])
    insurance_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, 0), colors.HexColor('#f1f5f9')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('FONTNAME', (0, 0), (0, 0), 'Helvetica-Bold'),
        ('FONTNAME', (1, 0), (1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('ALIGN', (0, 0), (0, 0), 'RIGHT'),
        ('ALIGN', (1, 0), (1, 0), 'LEFT'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#cbd5e1')),
    ]))
    story.append(insurance_table)
    story.append(Spacer(1, 0.15*inch))

    # Amount in words
    amount_words = number_to_words(insurance_value)
    amount_words_data = [['Amount in Words:', amount_words]]
    amount_words_table = Table(amount_words_data, colWidths=[2*inch, 5.2*inch])
    amount_words_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, 0), colors.HexColor('#fef3c7')),
        ('BACKGROUND', (1, 0), (1, 0), colors.HexColor('#fffbeb')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('FONTNAME', (0, 0), (0, 0), 'Helvetica-Bold'),
        ('FONTNAME', (1, 0), (1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('ALIGN', (0, 0), (0, 0), 'RIGHT'),
        ('ALIGN', (1, 0), (1, 0), 'LEFT'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#f59e0b')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(amount_words_table)
    story.append(Spacer(1, 0.5*inch))

    # ==================== SIGNATURE SECTION ====================

    sig_data = [
        ['', '_________________________________'],
        ['', 'Authorized Signatory'],
        ['', COMPANY_NAME],
    ]
    sig_table = Table(sig_data, colWidths=[4*inch, 3.2*inch])
    sig_table.setStyle(TableStyle([
        ('ALIGN', (1, 0), (1, -1), 'CENTER'),
        ('FONTNAME', (1, 1), (1, 2), 'Helvetica-Bold'),
        ('FONTSIZE', (1, 0), (1, -1), 10),
        ('BOTTOMPADDING', (1, 0), (1, 0), 20),
        ('TOPPADDING', (1, 1), (1, 1), 8),
        ('TEXTCOLOR', (1, 1), (1, 2), colors.HexColor('#1e40af')),
    ]))
    story.append(sig_table)

    # ==================== FOOTER ====================
    story.append(Spacer(1, 0.4*inch))

    # Decorative line
    story.append(line_table)

    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    story.append(Spacer(1, 0.1*inch))

    footer_data = [
        [f'Generated: {generated_time} | System: Navrang Jewellers Management System'],
        ['This is a computer-generated voucher. No physical signature required.']
    ]
    footer_table = Table(footer_data, colWidths=[7.2*inch])
    footer_table.setStyle(TableStyle([
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.HexColor('#64748b')),
        ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
    ]))
    story.append(footer_table)

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Professional Approval/Delivery Challan generated for {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
