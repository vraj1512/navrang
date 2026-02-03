"""
Data Export Service

PHASE 5: CSV/Excel export functionality
Export ledger, customer data, settlements for accounting/offline use
Supports streaming for large datasets to prevent OOM.
"""
import io
import csv
import logging
from datetime import datetime
from typing import List, Dict, AsyncIterator
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill


MAX_MEMORY_RECORDS = 50000


def sanitize_csv_value(value: str) -> str:
    """
    Sanitize value to prevent CSV/Excel formula injection.
    
    Excel interprets cells starting with =, +, -, @, tab, or CR as formulas.
    Prefix with single quote (') to force text interpretation.
    """
    if not isinstance(value, str):
        return value
    value = str(value)
    if value and value[0] in ('=', '+', '-', '@', '\t', '\r', '\n'):
        return "'" + value
    return value


async def stream_csv_export(
    cursor,
    headers: List[str],
    row_formatter,
    batch_size: int = 1000
) -> AsyncIterator[bytes]:
    """
    Stream CSV export from MongoDB cursor to prevent OOM.
    
    Args:
        cursor: MongoDB async cursor
        headers: CSV header row
        row_formatter: Function to format each document into a CSV row
        batch_size: Number of records to process at a time
    
    Yields:
        CSV content in chunks
    """
    output = io.StringIO()
    writer = csv.writer(output)
    
    writer.writerow(headers)
    yield output.getvalue().encode('utf-8')
    output.truncate(0)
    output.seek(0)
    
    count = 0
    async for doc in cursor:
        row = row_formatter(doc)
        writer.writerow(row)
        count += 1
        
        if count % batch_size == 0:
            yield output.getvalue().encode('utf-8')
            output.truncate(0)
            output.seek(0)
            logging.info(f"Streamed {count} records...")
    
    remaining = output.getvalue()
    if remaining:
        yield remaining.encode('utf-8')
    
    logging.info(f"Stream export complete: {count} total records")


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
        'Fine Metal Pending (grams)',
        'Cash Pending (₹)'
    ])

    # Data rows
    for item in ledger_data:
        writer.writerow([
            sanitize_csv_value(item.get('supplier_name', '')),
            f"{item.get('total_fine_pending', 0):.3f}",
            f"{item.get('total_cash_pending', 0):.2f}"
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
    ws.merge_cells('A1:C1')

    ws['A2'] = f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}"
    ws['A2'].font = Font(size=10, color="666666")
    ws.merge_cells('A2:C2')

    # Headers (row 4)
    headers = [
        'Supplier Name',
        'Fine Metal Pending (grams)',
        'Cash Pending (₹)'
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
        ws.cell(row=row_num, column=1, value=sanitize_csv_value(item.get('supplier_name', '')))
        ws.cell(row=row_num, column=2, value=float(item.get('total_fine_pending', 0)))
        ws.cell(row=row_num, column=3, value=float(item.get('total_cash_pending', 0)))

        # Format numbers
        ws.cell(row=row_num, column=2).number_format = '0.000'
        ws.cell(row=row_num, column=3).number_format = '₹#,##0.00'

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
            sanitize_csv_value(customer.get('name', '')),
            sanitize_csv_value(customer.get('contact', '')),
            sanitize_csv_value(customer.get('address', '')),
            sanitize_csv_value(customer.get('city', '')),
            sanitize_csv_value(customer.get('state', '')),
            sanitize_csv_value(customer.get('gst_number', '')),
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
            sanitize_csv_value(settlement.get('supplier_name', '')),
            f"{settlement.get('fine_paid', 0):.3f}",
            f"{settlement.get('cash_paid', 0):.2f}",
            sanitize_csv_value(settlement.get('payment_method', '')),
            sanitize_csv_value(settlement.get('notes', ''))
        ])
    
    return output.getvalue().encode('utf-8')
