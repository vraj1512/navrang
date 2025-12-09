"""
Data Export Service

🎯 PHASE 5: CSV/Excel export functionality
Export ledger, customer data, settlements for accounting/offline use
"""
import io
import csv
import logging
from datetime import datetime
from typing import List, Dict
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill


def export_ledger_csv(ledger_data: List[Dict]) -> bytes:
    """
    Export ledger data to CSV format
    
    Args:
        ledger_data: List of ledger summary dictionaries
        
    Returns:
        bytes: CSV file content
    """
    output = io.StringIO()
    writer = csv.writer(output)
    
    # Header
    writer.writerow([
        'Supplier Name',
        'Contact Person',
        'Phone',
        'Fine from Entries',
        'Fine from Settlements',
        'Fine Balance',
        'Cash from Entries',
        'Cash from Settlements',
        'Cash Balance'
    ])
    
    # Data rows
    for item in ledger_data:
        writer.writerow([
            item.get('supplier_name', ''),
            item.get('contact_person', ''),
            item.get('phone', ''),
            f"{item.get('total_fine_from_entries', 0):.3f}",
            f"{item.get('total_fine_from_settlements', 0):.3f}",
            f"{item.get('fine_balance', 0):.3f}",
            f"{item.get('total_cash_from_entries', 0):.2f}",
            f"{item.get('total_cash_from_settlements', 0):.2f}",
            f"{item.get('cash_balance', 0):.2f}"
        ])
    
    csv_bytes = output.getvalue().encode('utf-8')
    output.close()
    
    logging.info(f"Exported ledger CSV ({len(ledger_data)} suppliers, {len(csv_bytes)} bytes)")
    return csv_bytes


def export_ledger_excel(ledger_data: List[Dict]) -> bytes:
    """
    Export ledger data to Excel format with formatting
    
    Args:
        ledger_data: List of ledger summary dictionaries
        
    Returns:
        bytes: Excel file content
    """
    wb = Workbook()
    ws = wb.active
    ws.title = "Supplier Ledger"
    
    # Title
    ws['A1'] = "NAVRANG JEWELLERS - SUPPLIER LEDGER"
    ws['A1'].font = Font(size=16, bold=True, color="1a56db")
    ws['A1'].alignment = Alignment(horizontal='center')
    ws.merge_cells('A1:I1')
    
    ws['A2'] = f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"
    ws['A2'].font = Font(size=10, color="666666")
    ws.merge_cells('A2:I2')
    
    # Headers (row 4)
    headers = [
        'Supplier Name', 'Contact Person', 'Phone',
        'Fine from Entries', 'Fine from Settlements', 'Fine Balance',
        'Cash from Entries', 'Cash from Settlements', 'Cash Balance'
    ]
    
    header_fill = PatternFill(start_color="1a56db", end_color="1a56db", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    
    for col_num, header in enumerate(headers, 1):
        cell = ws.cell(row=4, column=col_num)
        cell.value = header
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal='center')
    
    # Data rows
    for row_num, item in enumerate(ledger_data, 5):
        ws.cell(row=row_num, column=1, value=item.get('supplier_name', ''))
        ws.cell(row=row_num, column=2, value=item.get('contact_person', ''))
        ws.cell(row=row_num, column=3, value=item.get('phone', ''))
        ws.cell(row=row_num, column=4, value=float(item.get('total_fine_from_entries', 0)))
        ws.cell(row=row_num, column=5, value=float(item.get('total_fine_from_settlements', 0)))
        ws.cell(row=row_num, column=6, value=float(item.get('fine_balance', 0)))
        ws.cell(row=row_num, column=7, value=float(item.get('total_cash_from_entries', 0)))
        ws.cell(row=row_num, column=8, value=float(item.get('total_cash_from_settlements', 0)))
        ws.cell(row=row_num, column=9, value=float(item.get('cash_balance', 0)))
        
        # Format numbers
        for col in [4, 5, 6]:
            ws.cell(row=row_num, column=col).number_format = '0.000'
        for col in [7, 8, 9]:
            ws.cell(row=row_num, column=col).number_format = '₹#,##0.00'
    
    # Auto-size columns
    for column_cells in ws.columns:
        length = max(len(str(cell.value or '')) for cell in column_cells)
        ws.column_dimensions[column_cells[0].column_letter].width = min(length + 2, 50)
    
    # Save to bytes
    output = io.BytesIO()
    wb.save(output)
    excel_bytes = output.getvalue()
    output.close()
    
    logging.info(f"Exported ledger Excel ({len(ledger_data)} suppliers, {len(excel_bytes)} bytes)")
    return excel_bytes


def export_customers_csv(customers_data: List[Dict]) -> bytes:
    """Export customer list to CSV"""
    output = io.StringIO()
    writer = csv.writer(output)
    
    writer.writerow(['Name', 'Contact', 'Address', 'City', 'State', 'GST', 'Created'])
    
    for customer in customers_data:
        writer.writerow([
            customer.get('name', ''),
            customer.get('contact', ''),
            customer.get('address', ''),
            customer.get('city', ''),
            customer.get('state', ''),
            customer.get('gst_number', ''),
            customer.get('created_at', '')[:10]
        ])
    
    return output.getvalue().encode('utf-8')


def export_settlements_csv(settlements_data: List[Dict]) -> bytes:
    """Export settlements to CSV"""
    output = io.StringIO()
    writer = csv.writer(output)
    
    writer.writerow([
        'Date', 'Supplier', 'Fine Paid', 'Cash Paid', 'Payment Method', 'Notes'
    ])
    
    for settlement in settlements_data:
        writer.writerow([
            settlement.get('settlement_date', '')[:10],
            settlement.get('supplier_name', ''),
            f"{settlement.get('fine_paid', 0):.3f}",
            f"{settlement.get('cash_paid', 0):.2f}",
            settlement.get('payment_method', ''),
            settlement.get('notes', '')
        ])
    
    return output.getvalue().encode('utf-8')
