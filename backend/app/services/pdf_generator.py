"""
PDF Generation Service

🎯 PHASE 4: Generate settlement voucher PDFs
Creates professional PDFs for settlements with company branding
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


def generate_settlement_pdf(settlement_data: dict, supplier_data: dict) -> bytes:
    """
    Generate a professional settlement voucher PDF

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
        rightMargin=50,
        leftMargin=50,
        topMargin=50,
        bottomMargin=50
    )
    story = []
    styles = getSampleStyleSheet()

    # Custom styles
    title_style = ParagraphStyle(
        'CustomTitle',
        parent=styles['Heading1'],
        fontSize=28,
        textColor=colors.HexColor('#1a56db'),
        spaceAfter=10,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold'
    )

    subtitle_style = ParagraphStyle(
        'Subtitle',
        parent=styles['Normal'],
        fontSize=16,
        textColor=colors.HexColor('#4b5563'),
        spaceAfter=30,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold'
    )

    heading_style = ParagraphStyle(
        'CustomHeading',
        parent=styles['Heading2'],
        fontSize=13,
        textColor=colors.HexColor('#1f2937'),
        spaceAfter=12,
        fontName='Helvetica-Bold'
    )

    # Company Header
    story.append(Paragraph("NAVRANG JEWELLERS", title_style))
    story.append(Paragraph("Settlement Payment Voucher", subtitle_style))

    # Add horizontal line
    story.append(Spacer(1, 0.1*inch))

    # Voucher Details - Make date VERY visible
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    voucher_id = settlement_data.get('id', 'N/A')
    settlement_type = settlement_data.get('settlement_type', 'N/A')

    # Format date nicely - DD/MM/YYYY
    try:
        date_obj = datetime.fromisoformat(voucher_date.replace('Z', '+00:00'))
        formatted_date = date_obj.strftime('%d/%m/%Y')
    except:
        formatted_date = voucher_date[:10]

    # FIX: Handle None values in contact info
    contact_person = supplier_data.get('contact_person') or 'N/A'
    phone = supplier_data.get('phone') or 'N/A'
    supplier_name = supplier_data.get('name') or 'N/A'

    details_data = [
        ['Voucher No:', voucher_id],
        ['Date:', formatted_date],
        ['Settlement Type:', settlement_type],
        ['Supplier:', supplier_name],
        ['Contact Person:', contact_person],
        ['Phone:', phone]
    ]

    details_table = Table(details_data, colWidths=[2.2*inch, 4*inch])
    details_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#e5e7eb')),
        ('BACKGROUND', (1, 1), (1, 1), colors.HexColor('#fef3c7')),  # Highlight date row
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTNAME', (1, 1), (1, 1), 'Helvetica-Bold'),  # Bold date
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('FONTSIZE', (1, 1), (1, 1), 13),  # Larger date font
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('TOPPADDING', (0, 0), (-1, -1), 12),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#9ca3af')),
        ('LINEBELOW', (0, 1), (-1, 1), 2, colors.HexColor('#f59e0b'))  # Underline date
    ]))

    story.append(details_table)
    story.append(Spacer(1, 0.4*inch))

    # Settlement Breakdown
    story.append(Paragraph("Payment Details", heading_style))

    # FIX: Handle None values
    amount = settlement_data.get('amount') or 0
    fine_paid = settlement_data.get('fine_paid') or 0
    cash_paid = settlement_data.get('cash_paid') or 0
    rate_per_gram = settlement_data.get('rate_per_gram') or 0

    # Build payment breakdown based on settlement type
    breakdown_data = [
        ['Description', 'Amount']
    ]

    if settlement_type and 'fine' in settlement_type.lower():
        breakdown_data.append(['Fine Metal Weight (grams)', f'{amount:.3f}g'])
        breakdown_data.append(['Fine Metal Value', f'₹ {fine_paid:,.2f}'])

    if rate_per_gram > 0:
        breakdown_data.append(['Rate per Gram', f'₹ {rate_per_gram:,.2f}'])

    if cash_paid > 0:
        breakdown_data.append(['Cash Paid', f'₹ {cash_paid:,.2f}'])

    # Add total
    total_value = fine_paid + cash_paid
    breakdown_data.append(['TOTAL PAYMENT', f'₹ {total_value:,.2f}'])

    breakdown_table = Table(breakdown_data, colWidths=[4*inch, 2.2*inch])
    breakdown_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1a56db')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('BACKGROUND', (0, -1), (-1, -1), colors.HexColor('#dbeafe')),
        ('ALIGN', (1, 0), (1, -1), 'RIGHT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('FONTSIZE', (0, -1), (-1, -1), 13),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 14),
        ('TOPPADDING', (0, 0), (-1, -1), 14),
        ('GRID', (0, 0), (-1, -1), 1.5, colors.HexColor('#9ca3af')),
        ('BACKGROUND', (0, 1), (-1, -2), colors.white),
    ]))

    story.append(breakdown_table)
    story.append(Spacer(1, 0.4*inch))

    # Notes section
    if settlement_data.get('notes'):
        story.append(Paragraph("Notes:", heading_style))
        notes_style = ParagraphStyle(
            'Notes',
            parent=styles['Normal'],
            fontSize=10,
            textColor=colors.HexColor('#374151')
        )
        story.append(Paragraph(settlement_data['notes'], notes_style))
        story.append(Spacer(1, 0.3*inch))

    # Signature section - ONLY Navrang Jewellers (NO supplier signature)
    story.append(Spacer(1, 0.8*inch))

    sig_data = [
        ['_______________________________'],
        ['Authorized Signatory'],
        ['Navrang Jewellers'],
    ]
    sig_table = Table(sig_data, colWidths=[3*inch])
    sig_table.setStyle(TableStyle([
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('FONTNAME', (0, 1), (0, 2), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 20),
        ('TOPPADDING', (0, 1), (-1, 1), 5),
    ]))
    story.append(sig_table)

    # Footer
    story.append(Spacer(1, 0.5*inch))
    footer_style = ParagraphStyle(
        'Footer',
        parent=styles['Normal'],
        fontSize=8,
        textColor=colors.HexColor('#6b7280'),
        alignment=TA_CENTER
    )

    generated_time = datetime.now().strftime('%d/%m/%Y %I:%M %p')
    story.append(Paragraph(
        f"Generated on {generated_time} | Navrang Jewellers Management System",
        footer_style
    ))
    story.append(Paragraph(
        "This is a computer-generated voucher and does not require a physical signature",
        footer_style
    ))

    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    logging.info(f"✅ Generated PDF for settlement {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
