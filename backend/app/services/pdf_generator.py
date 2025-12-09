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
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Image
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT, TA_LEFT
from reportlab.pdfgen import canvas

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
        letterSpacing=2
    )

    header_style = ParagraphStyle(
        'Header',
        parent=styles['Normal'],
        fontSize=10,
        textColor=colors.HexColor('#64748b'),
        alignment=TA_CENTER,
        fontName='Helvetica'
    )

    voucher_title_style = ParagraphStyle(
        'VoucherTitle',
        parent=styles['Normal'],
        fontSize=18,
        textColor=colors.HexColor('#dc2626'),
        spaceAfter=20,
        spaceBefore=10,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold',
        borderWidth=2,
        borderColor=colors.HexColor('#dc2626'),
        borderPadding=8,
        backColor=colors.HexColor('#fee2e2')
    )

    section_heading_style = ParagraphStyle(
        'SectionHeading',
        parent=styles['Heading2'],
        fontSize=12,
        textColor=colors.HexColor('#ffffff'),
        spaceAfter=10,
        fontName='Helvetica-Bold',
        backColor=colors.HexColor('#1e40af'),
        borderPadding=8,
        leftIndent=10
    )

    # ==================== HEADER SECTION ====================
    # Company Name
    story.append(Paragraph(COMPANY_NAME, company_name_style))

    # Address and contact info
    contact_info = f"{COMPANY_ADDRESS}<br/>{COMPANY_PHONE} | {COMPANY_EMAIL}"
    story.append(Paragraph(contact_info, header_style))

    # GST Number
    gst_style = ParagraphStyle('GST', parent=header_style, fontSize=9, textColor=colors.HexColor('#475569'))
    story.append(Paragraph(f"<b>GSTIN:</b> {COMPANY_GST}", gst_style))

    story.append(Spacer(1, 0.15*inch))

    # Decorative line
    line_table = Table([['']], colWidths=[7.2*inch])
    line_table.setStyle(TableStyle([
        ('LINEABOVE', (0, 0), (-1, 0), 3, colors.HexColor('#1e40af')),
        ('LINEBELOW', (0, 0), (-1, 0), 1, colors.HexColor('#60a5fa'))
    ]))
    story.append(line_table)
    story.append(Spacer(1, 0.15*inch))

    # ==================== VOUCHER TITLE ====================
    story.append(Paragraph("SETTLEMENT PAYMENT VOUCHER", voucher_title_style))
    story.append(Spacer(1, 0.2*inch))

    # ==================== VOUCHER DETAILS ====================
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    voucher_id = settlement_data.get('id', 'N/A')
    settlement_type = settlement_data.get('settlement_type', 'N/A')

    # Format date nicely - DD/MM/YYYY
    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
        formatted_time = date_obj.strftime('%I:%M %p')
    except:
        formatted_date = voucher_date[:10]
        formatted_time = ''

    # Handle None values
    supplier_name = supplier_data.get('name') or 'N/A'
    contact_person = supplier_data.get('contact_person') or 'N/A'
    phone = supplier_data.get('phone') or 'N/A'
    address = supplier_data.get('address') or 'N/A'

    # Voucher details in 2 columns
    details_left = [
        ['<b>Voucher No:</b>', voucher_id[:30]],
        ['<b>Supplier Name:</b>', supplier_name],
        ['<b>Contact Person:</b>', contact_person],
    ]

    details_right = [
        ['<b>Date:</b>', formatted_date],
        ['<b>Settlement Type:</b>', settlement_type],
        ['<b>Phone:</b>', phone],
    ]

    # Create tables for left and right columns
    left_table = Table(details_left, colWidths=[1.5*inch, 2.1*inch])
    left_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f1f5f9')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#cbd5e1')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))

    right_table = Table(details_right, colWidths=[1.5*inch, 2.1*inch])
    right_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f1f5f9')),
        ('BACKGROUND', (1, 0), (1, 0), colors.HexColor('#fef3c7')),  # Highlight date
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
        ('FONTNAME', (1, 0), (1, 0), 'Helvetica-Bold'),  # Bold date
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('FONTSIZE', (1, 0), (1, 0), 12),  # Larger date
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#cbd5e1')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))

    # Combine left and right tables
    combined_table = Table([[left_table, right_table]], colWidths=[3.6*inch, 3.6*inch])
    combined_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
    ]))
    story.append(combined_table)
    story.append(Spacer(1, 0.3*inch))

    # ==================== PAYMENT DETAILS ====================
    story.append(Paragraph("PAYMENT DETAILS", section_heading_style))
    story.append(Spacer(1, 0.1*inch))

    # FIX: Calculate fine_paid correctly from amount
    amount = settlement_data.get('amount') or 0
    rate_per_gram = settlement_data.get('rate_per_gram') or 0
    cash_paid = settlement_data.get('cash_paid') or 0

    # Calculate fine_paid based on settlement type
    fine_paid = 0
    if settlement_type and 'fine' in settlement_type.lower():
        if rate_per_gram > 0:
            # If rate is provided, fine_paid = amount * rate
            fine_paid = amount * rate_per_gram
        else:
            # Otherwise, fine_paid is stored directly
            fine_paid = settlement_data.get('fine_paid') or 0

    # Build payment breakdown
    payment_data = [
        ['<b>Description</b>', '<b>Quantity</b>', '<b>Rate</b>', '<b>Amount (₹)</b>']
    ]

    # Add rows based on what exists
    if settlement_type and 'fine' in settlement_type.lower() and amount > 0:
        payment_data.append([
            'Fine Metal Weight',
            f'{amount:.3f} grams',
            f'₹ {rate_per_gram:,.2f}/g' if rate_per_gram > 0 else '-',
            f'₹ {fine_paid:,.2f}'
        ])

    if cash_paid > 0:
        payment_data.append([
            'Cash Payment',
            '-',
            '-',
            f'₹ {cash_paid:,.2f}'
        ])

    # Calculate total
    total_payment = fine_paid + cash_paid

    # Add total row
    payment_data.append([
        '<b>TOTAL PAYMENT</b>',
        '',
        '',
        f'<b>₹ {total_payment:,.2f}</b>'
    ])

    payment_table = Table(payment_data, colWidths=[3*inch, 1.5*inch, 1.5*inch, 1.2*inch])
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
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),

        # Borders
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#94a3b8')),
        ('LINEBELOW', (0, 0), (-1, 0), 2, colors.white),
        ('LINEABOVE', (0, -1), (-1, -1), 2, colors.HexColor('#1e40af')),

        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(payment_table)
    story.append(Spacer(1, 0.3*inch))

    # ==================== NOTES SECTION ====================
    if settlement_data.get('notes'):
        notes_heading = ParagraphStyle('NotesHeading', parent=section_heading_style, backColor=colors.HexColor('#059669'))
        story.append(Paragraph("NOTES / REMARKS", notes_heading))
        story.append(Spacer(1, 0.1*inch))

        notes_text = settlement_data['notes']
        notes_style = ParagraphStyle(
            'Notes',
            parent=styles['Normal'],
            fontSize=10,
            textColor=colors.HexColor('#374151'),
            borderWidth=1,
            borderColor=colors.HexColor('#d1d5db'),
            borderPadding=10,
            backColor=colors.HexColor('#f9fafb')
        )
        story.append(Paragraph(notes_text, notes_style))
        story.append(Spacer(1, 0.3*inch))

    # ==================== ADDITIONAL INFO ====================
    if settlement_data.get('courier') or settlement_data.get('insurance_value'):
        info_data = []
        if settlement_data.get('courier'):
            info_data.append(['Courier Service:', settlement_data['courier']])
        if settlement_data.get('insurance_value'):
            info_data.append(['Insurance Value:', f"₹ {settlement_data['insurance_value']:,.2f}"])

        if info_data:
            info_table = Table(info_data, colWidths=[2*inch, 3*inch])
            info_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#fef3c7')),
                ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
                ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
                ('FONTSIZE', (0, 0), (-1, -1), 9),
                ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#cbd5e1')),
            ]))
            story.append(info_table)
            story.append(Spacer(1, 0.3*inch))

    # ==================== SIGNATURE SECTION ====================
    story.append(Spacer(1, 0.6*inch))

    sig_data = [
        ['', '_________________________________'],
        ['', '<b>Authorized Signatory</b>'],
        ['', f'<b>{COMPANY_NAME}</b>'],
    ]
    sig_table = Table(sig_data, colWidths=[4*inch, 3.2*inch])
    sig_table.setStyle(TableStyle([
        ('ALIGN', (1, 0), (1, -1), 'CENTER'),
        ('FONTNAME', (1, 1), (1, 2), 'Helvetica-Bold'),
        ('FONTSIZE', (1, 0), (1, -1), 10),
        ('BOTTOMPADDING', (1, 0), (1, 0), 15),
        ('TOPPADDING', (1, 1), (1, 1), 8),
        ('TEXTCOLOR', (1, 1), (1, 2), colors.HexColor('#1e40af')),
    ]))
    story.append(sig_table)

    # ==================== FOOTER ====================
    story.append(Spacer(1, 0.4*inch))

    # Decorative line
    story.append(line_table)

    footer_style = ParagraphStyle(
        'Footer',
        parent=styles['Normal'],
        fontSize=8,
        textColor=colors.HexColor('#64748b'),
        alignment=TA_CENTER
    )

    generated_time = datetime.now().strftime('%d/%m/%Y at %I:%M %p')
    story.append(Spacer(1, 0.1*inch))
    story.append(Paragraph(
        f"<b>Generated:</b> {generated_time} | <b>System:</b> Navrang Jewellers Management System",
        footer_style
    ))
    story.append(Paragraph(
        "This is a computer-generated voucher. No physical signature required.",
        footer_style
    ))

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Professional PDF generated for settlement {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
