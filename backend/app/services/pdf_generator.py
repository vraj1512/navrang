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
from reportlab.lib.enums import TA_CENTER, TA_RIGHT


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
    doc = SimpleDocTemplate(buffer, pagesize=A4)
    story = []
    styles = getSampleStyleSheet()
    
    # Custom styles
    title_style = ParagraphStyle(
        'CustomTitle',
        parent=styles['Heading1'],
        fontSize=24,
        textColor=colors.HexColor('#1a56db'),
        spaceAfter=30,
        alignment=TA_CENTER
    )
    
    heading_style = ParagraphStyle(
        'CustomHeading',
        parent=styles['Heading2'],
        fontSize=14,
        textColor=colors.HexColor('#374151'),
        spaceAfter=12
    )
    
    # Company Header
    story.append(Paragraph("NAVRANG JEWELLERS", title_style))
    story.append(Paragraph("Settlement Voucher", styles['Heading2']))
    story.append(Spacer(1, 0.3*inch))
    
    # Voucher Details
    voucher_date = settlement_data.get('settlement_date', datetime.now().isoformat())
    voucher_id = settlement_data.get('id', 'N/A')

    # FIX: Handle None values in contact info - use 'or' to prevent None concatenation
    contact_person = supplier_data.get('contact_person') or 'N/A'
    phone = supplier_data.get('phone') or 'N/A'
    contact_info = f'{contact_person} - {phone}'

    details_data = [
        ['Voucher No:', voucher_id],
        ['Date:', voucher_date[:10]],
        ['Supplier:', supplier_data.get('name', 'N/A')],
        ['Contact:', contact_info]
    ]
    
    details_table = Table(details_data, colWidths=[2*inch, 4*inch])
    details_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f3f4f6')),
        ('TEXTCOLOR', (0, 0), (-1, -1), colors.black),
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#e5e7eb'))
    ]))
    
    story.append(details_table)
    story.append(Spacer(1, 0.5*inch))
    
    # Settlement Breakdown
    story.append(Paragraph("Settlement Breakdown", heading_style))

    # FIX: Handle None values - use 'or 0' to prevent format string errors with None
    fine_paid = settlement_data.get('fine_paid') or 0
    cash_paid = settlement_data.get('cash_paid') or 0
    payment_method = settlement_data.get('payment_method') or 'N/A'
    
    breakdown_data = [
        ['Description', 'Amount (₹)'],
        ['Fine Metal Payment', f'₹ {fine_paid:,.2f}'],
        ['Cash Payment', f'₹ {cash_paid:,.2f}'],
        ['Payment Method', payment_method],
    ]
    
    breakdown_table = Table(breakdown_data, colWidths=[4*inch, 2*inch])
    breakdown_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1a56db')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('ALIGN', (1, 0), (1, -1), 'RIGHT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#e5e7eb')),
        ('BACKGROUND', (0, 1), (-1, -1), colors.white),
    ]))
    
    story.append(breakdown_table)
    story.append(Spacer(1, 0.5*inch))
    
    # Notes section
    if settlement_data.get('notes'):
        story.append(Paragraph("Notes:", heading_style))
        story.append(Paragraph(settlement_data['notes'], styles['BodyText']))
        story.append(Spacer(1, 0.3*inch))
    
    # Signature section
    story.append(Spacer(1, inch))
    sig_data = [
        ['_____________________', '_____________________'],
        ['Authorized Signature', 'Supplier Signature'],
    ]
    sig_table = Table(sig_data, colWidths=[3*inch, 3*inch])
    sig_table.setStyle(TableStyle([
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('FONTSIZE', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 20),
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
    story.append(Paragraph(
        f"Generated on {datetime.now().strftime('%Y-%m-%d %H:%M:%S')} | Navrang Jewellers Management System",
        footer_style
    ))
    
    # Build PDF
    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()
    
    logging.info(f"Generated PDF for settlement {voucher_id} ({len(pdf_bytes)} bytes)")
    return pdf_bytes
