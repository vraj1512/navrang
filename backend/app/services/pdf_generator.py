"""
PDF Generation Service - Professional Settlement Vouchers

🎯 PHASE 4: Generate settlement voucher PDFs
Creates professional PDFs for settlements with complete branding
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

# Company details
COMPANY_NAME = "NAVRANG JEWELLERS"
COMPANY_ADDRESS = "Choksi Bazar, Junagadh, Gujarat 362001"
COMPANY_PHONE = "9429159819 / 9898235406"
COMPANY_EMAIL = "contact@navrangjewellers.com"
COMPANY_GST = "24AAKFN2459A1ZK"


def generate_settlement_pdf(settlement_data: dict, supplier_data: dict) -> bytes:
    """
    Generate a professional settlement voucher PDF with complete branding

    Args:
        settlement_data: Settlement record from database
        supplier_data: Supplier record from database

    Returns:
        bytes: PDF file content
    """
    buffer = io.BytesIO()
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
        fontSize=10,
        textColor=colors.HexColor('#64748b'),
        alignment=TA_CENTER,
        fontName='Helvetica'
    )

    # ==================== HEADER SECTION ====================
    # Company Name
    story.append(Paragraph(COMPANY_NAME, company_name_style))

    # Address and contact info
    contact_info = f"{COMPANY_ADDRESS}<br/>{COMPANY_PHONE} | {COMPANY_EMAIL}"
    story.append(Paragraph(contact_info, header_style))

    # GST Number
    gst_style = ParagraphStyle('GST', parent=header_style, fontSize=9, textColor=colors.HexColor('#475569'))
    story.append(Paragraph(f"GSTIN: {COMPANY_GST}", gst_style))

    story.append(Spacer(1, 0.15*inch))

    # Decorative line
    line_data = [['']]
    line_table = Table(line_data, colWidths=[7.2*inch])
    line_table.setStyle(TableStyle([
        ('LINEABOVE', (0, 0), (-1, 0), 3, colors.HexColor('#1e40af')),
        ('LINEBELOW', (0, 0), (-1, 0), 1, colors.HexColor('#60a5fa'))
    ]))
    story.append(line_table)
    story.append(Spacer(1, 0.15*inch))

    # ==================== VOUCHER TITLE ====================
    title_data = [['VOUCHER FORM']]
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

    # ==================== VOUCHER DETAILS ====================
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    voucher_id = settlement_data.get('id', 'N/A')
    settlement_type = settlement_data.get('settlement_type', 'N/A')

    # Format date nicely - DD/MM/YYYY
    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except:
        formatted_date = voucher_date[:10]

    # Handle None values
    supplier_name = supplier_data.get('name') or 'N/A'
    contact_person = supplier_data.get('contact_person') or 'N/A'
    phone = supplier_data.get('phone') or 'N/A'
    supplier_gst = supplier_data.get('gst_number') or 'N/A'
    supplier_address = supplier_data.get('address') or 'N/A'

    # Voucher details table - with supplier GST and address
    details_data = [
        ['Voucher No:', voucher_id[:40], 'Date:', formatted_date],
        ['Supplier Name:', supplier_name, 'Settlement Type:', settlement_type],
        ['Contact Person:', contact_person, 'Phone:', phone],
        ['Supplier GST:', supplier_gst, 'Address:', supplier_address],
    ]

    details_table = Table(details_data, colWidths=[1.5*inch, 2.1*inch, 1.5*inch, 2.1*inch])
    details_table.setStyle(TableStyle([
        # Label columns - bold
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f1f5f9')),
        ('BACKGROUND', (2, 0), (2, -1), colors.HexColor('#f1f5f9')),
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTNAME', (2, 0), (2, -1), 'Helvetica-Bold'),

        # Date cell - yellow highlight
        ('BACKGROUND', (3, 0), (3, 0), colors.HexColor('#fef3c7')),
        ('FONTNAME', (3, 0), (3, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (3, 0), (3, 0), 12),

        # All cells
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (2, 0), (2, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('ALIGN', (3, 0), (3, -1), 'LEFT'),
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
    section_header_data = [['PAYMENT DETAILS']]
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

    # ==================== PAYMENT DETAILS ====================
    # Get values (insurance value in amount field)
    amount = settlement_data.get('amount') or 0  # This is insurance value
    cash_paid = settlement_data.get('cash_paid') or 0

    # Get insurance value (could be in fine_paid or amount depending on settlement type)
    insurance_value = settlement_data.get('fine_paid') or 0
    if insurance_value == 0 and settlement_type and 'fine' in settlement_type.lower():
        # If fine_paid is 0, use amount as insurance value
        insurance_value = amount

    # Build payment breakdown - WITHOUT rate column
    payment_data = [
        ['Description', 'Amount', 'Insurance Value (Rs)']
    ]

    # Add insurance row
    if settlement_type and 'fine' in settlement_type.lower() and amount > 0:
        payment_data.append([
            'Fine Metal/Jewellery',
            f'{amount:.3f} grams',
            f'Rs {insurance_value:,.2f}'
        ])

    # Add cash payment row
    if cash_paid > 0:
        payment_data.append([
            'Cash Payment',
            '-',
            f'Rs {cash_paid:,.2f}'
        ])

    # Calculate total
    total_payment = insurance_value + cash_paid

    # Add total row
    payment_data.append([
        'TOTAL PAYMENT',
        '',
        f'Rs {total_payment:,.2f}'
    ])

    payment_table = Table(payment_data, colWidths=[3.6*inch, 1.8*inch, 1.8*inch])
    payment_table.setStyle(TableStyle([
        # Header row
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1e40af')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 11),

        # Data rows
        ('BACKGROUND', (0, 1), (-1, -2), colors.white),
        ('TEXTCOLOR', (0, 1), (-1, -2), colors.black),
        ('FONTNAME', (0, 1), (-1, -2), 'Helvetica'),
        ('FONTSIZE', (0, 1), (-1, -2), 10),

        # Total row
        ('BACKGROUND', (0, -1), (-1, -1), colors.HexColor('#dbeafe')),
        ('TEXTCOLOR', (0, -1), (-1, -1), colors.HexColor('#1e40af')),
        ('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, -1), (-1, -1), 13),

        # Alignment
        ('ALIGN', (1, 0), (-1, -1), 'RIGHT'),
        ('ALIGN', (0, 0), (0, -1), 'LEFT'),

        # Padding
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('TOPPADDING', (0, 0), (-1, -1), 12),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),

        # Borders - thick grid
        ('GRID', (0, 0), (-1, -1), 2, colors.HexColor('#94a3b8')),
        ('LINEBELOW', (0, 0), (-1, 0), 2, colors.white),
        ('LINEABOVE', (0, -1), (-1, -1), 3, colors.HexColor('#1e40af')),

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

    # ==================== ADDITIONAL INFO ====================
    if settlement_data.get('courier') or settlement_data.get('insurance_value'):
        info_data = []
        if settlement_data.get('courier'):
            info_data.append(['Courier Service:', settlement_data['courier']])
        if settlement_data.get('insurance_value'):
            info_data.append(['Insurance Value:', f"Rs {settlement_data['insurance_value']:,.2f}"])

        if info_data:
            info_table = Table(info_data, colWidths=[2*inch, 3*inch])
            info_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#fef3c7')),
                ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
                ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
                ('FONTNAME', (1, 0), (1, -1), 'Helvetica'),
                ('FONTSIZE', (0, 0), (-1, -1), 9),
                ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
                ('ALIGN', (1, 0), (1, -1), 'LEFT'),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
                ('TOPPADDING', (0, 0), (-1, -1), 8),
                ('LEFTPADDING', (0, 0), (-1, -1), 8),
                ('RIGHTPADDING', (0, 0), (-1, -1), 8),
                ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#cbd5e1')),
            ]))
            story.append(info_table)
            story.append(Spacer(1, 0.3*inch))

    # ==================== SIGNATURE SECTION ====================
    story.append(Spacer(1, 0.6*inch))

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

    logging.info(f"✅ Professional PDF generated for settlement {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
