"""
Data Export API Routes

PHASE 4 & 5: PDF generation and CSV/Excel exports
Supports streaming for large datasets to prevent OOM.
"""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response, StreamingResponse
from fastapi.concurrency import run_in_threadpool
from datetime import datetime
import logging

from app import database
from app.models.user import UserRole
from app.dependencies import require_role
from app.services.pdf_generator import generate_settlement_pdf
from app.services.export_service import (
    export_ledger_csv,
    export_ledger_excel,
    export_customers_csv,
    export_settlements_csv,
    stream_csv_export,
    sanitize_csv_value,
    MAX_MEMORY_RECORDS
)

router = APIRouter()


@router.get("/exports/settlement/{settlement_id}/pdf")
async def export_settlement_pdf(
    settlement_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    PHASE 4: Generate PDF voucher for settlement
    Returns a professional PDF document for printing/emailing
    Uses thread pool to avoid blocking the event loop.

    NEW: Staff can download vouchers for pending settlements with "PENDING APPROVAL" watermark
    NEW: QR code for delivery confirmation tracking
    """
    logging.info(f"PDF download requested for settlement_id={settlement_id} by user={current_user.get('username')}")

    # Get settlement data
    settlement = await database.db.settlements.find_one({"id": settlement_id})
    is_pending = False

    if not settlement:
        logging.info(f"Settlement {settlement_id} not found in settlements collection, checking pending_approvals...")
        # Accept either the settlement's own data.id OR the approval document's id.
        # SettlementForm sends the approval_id returned by the create endpoint;
        # NotificationCenter sends approval.data.id — both must work.
        pending = await database.db.pending_approvals.find_one({
            "$or": [{"data.id": settlement_id}, {"id": settlement_id}],
            "type": "settlement"
        })
        if pending:
            logging.info(f"Settlement {settlement_id} found in pending_approvals, generating PDF with watermark")
            settlement = pending.get('data', {})
            settlement['id'] = settlement.get('id') or settlement_id
            is_pending = True
        else:
            raise HTTPException(status_code=404, detail="Settlement not found")

    logging.info(f"Settlement {settlement_id} found: supplier={settlement.get('supplier_name')}, type={settlement.get('settlement_type')}, pending={is_pending}")

    supplier = await database.db.suppliers.find_one({"id": settlement["supplier_id"]})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    try:
        # Get existing delivery token or generate new one
        delivery_token = settlement.get('delivery_token')

        # Pass is_pending flag and delivery token to PDF generator
        pdf_bytes, delivery_token = await run_in_threadpool(
            generate_settlement_pdf, settlement, supplier, is_pending, delivery_token
        )

        # Save delivery token to database if not already saved (only for approved settlements)
        if not is_pending and not settlement.get('delivery_token'):
            await database.db.settlements.update_one(
                {"id": settlement_id},
                {"$set": {
                    "delivery_token": delivery_token,
                    "delivery_status": "pending",
                    "voucher_generated_at": datetime.now().isoformat()
                }}
            )
            logging.info(f"Saved delivery token for settlement {settlement_id}")

        filename = f"settlement_{settlement_id}_{datetime.now().strftime('%Y%m%d')}.pdf"

        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"PDF generation failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate PDF. Please contact support if this persists.")


@router.get("/exports/ledger/csv")
async def export_ledger_to_csv(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    🎯 PHASE 5: Export complete ledger to CSV
    Admin only - sensitive financial data
    """
    try:
        # Fetch ledger data directly from database
        from app.models.settlement import LedgerSummary
        from app.routers.ledger import get_ledger

        # Get ledger summaries
        ledger_items = await get_ledger(current_user)

        # Convert Pydantic models to dicts with proper field names
        ledger_data = []
        for item in ledger_items:
            if isinstance(item, LedgerSummary):
                ledger_data.append({
                    'supplier_name': item.supplier_name,
                    'total_fine_pending': item.total_fine_pending,
                    'total_cash_pending': item.total_cash_pending
                })
            elif isinstance(item, dict):
                ledger_data.append({
                    'supplier_name': item.get('supplier_name', ''),
                    'total_fine_pending': item.get('total_fine_pending', 0),
                    'total_cash_pending': item.get('total_cash_pending', 0)
                })

        csv_bytes = export_ledger_csv(ledger_data)

        filename = f"ledger_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"

        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"CSV export failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to export CSV. Please contact support if this persists.")


@router.get("/exports/ledger/excel")
async def export_ledger_to_excel(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    🎯 PHASE 5: Export complete ledger to Excel with formatting
    Admin only - sensitive financial data
    """
    try:
        from app.models.settlement import LedgerSummary
        from app.routers.ledger import get_ledger

        # Get ledger summaries
        ledger_items = await get_ledger(current_user)

        # Convert Pydantic models to dicts with proper field names
        ledger_data = []
        for item in ledger_items:
            if isinstance(item, LedgerSummary):
                ledger_data.append({
                    'supplier_name': item.supplier_name,
                    'total_fine_pending': item.total_fine_pending,
                    'total_cash_pending': item.total_cash_pending
                })
            elif isinstance(item, dict):
                ledger_data.append({
                    'supplier_name': item.get('supplier_name', ''),
                    'total_fine_pending': item.get('total_fine_pending', 0),
                    'total_cash_pending': item.get('total_cash_pending', 0)
                })

        excel_bytes = export_ledger_excel(ledger_data)

        filename = f"ledger_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"

        return Response(
            content=excel_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"Excel export failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to export Excel. Please contact support if this persists.")


@router.get("/exports/customers/csv")
async def export_customers_to_csv(
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    PHASE 5: Export customer list to CSV
    Uses streaming for large datasets to prevent OOM.
    """
    try:
        count = await database.db.customers.count_documents({"deleted_at": None})
        filename = f"customers_{datetime.now().strftime('%Y%m%d')}.csv"
        
        if count > MAX_MEMORY_RECORDS:
            logging.info(f"Large export detected ({count} customers), using streaming...")
            cursor = database.db.customers.find({"deleted_at": None}).sort("name", 1)
            
            def format_customer(c):
                return [
                    sanitize_csv_value(c.get('name', '')),
                    sanitize_csv_value(c.get('contact', '')),
                    sanitize_csv_value(c.get('address', '')),
                    sanitize_csv_value(c.get('city', '')),
                    sanitize_csv_value(c.get('state', '')),
                    sanitize_csv_value(c.get('gst_number', '')),
                    (c.get('created_at', '') or '')[:10]
                ]
            
            headers = ['Name', 'Contact', 'Address', 'City', 'State', 'GST', 'Created']
            
            return StreamingResponse(
                stream_csv_export(cursor, headers, format_customer),
                media_type="text/csv",
                headers={"Content-Disposition": f"attachment; filename={filename}"}
            )
        
        customers = await database.db.customers.find(
            {"deleted_at": None}
        ).sort("name", 1).to_list(length=MAX_MEMORY_RECORDS)
        
        csv_bytes = export_customers_csv(customers)
        
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"Customer export failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to export customers. Please contact support if this persists.")


@router.get("/exports/settlements/csv")
async def export_settlements_to_csv(
    supplier_id: str = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    PHASE 5: Export settlements to CSV
    Optional supplier_id filter. Uses streaming for large datasets.
    """
    try:
        query = {}
        if supplier_id:
            query["supplier_id"] = supplier_id
        
        count = await database.db.settlements.count_documents(query)
        filename = f"settlements_{datetime.now().strftime('%Y%m%d')}.csv"
        
        if count > MAX_MEMORY_RECORDS:
            logging.info(f"Large export detected ({count} settlements), using streaming...")
            cursor = database.db.settlements.find(query).sort("settlement_date", -1)
            
            def format_settlement(s):
                return [
                    (s.get('settlement_date', '') or '')[:10],
                    sanitize_csv_value(s.get('supplier_name', '')),
                    f"{s.get('fine_paid', 0):.3f}",
                    f"{s.get('cash_paid', 0):.2f}",
                    sanitize_csv_value(s.get('payment_method', '')),
                    sanitize_csv_value(s.get('notes', ''))
                ]
            
            headers = ['Date', 'Supplier', 'Fine Paid', 'Cash Paid', 'Payment Method', 'Notes']
            
            return StreamingResponse(
                stream_csv_export(cursor, headers, format_settlement),
                media_type="text/csv",
                headers={"Content-Disposition": f"attachment; filename={filename}"}
            )
        
        settlements = await database.db.settlements.find(query).sort(
            "settlement_date", -1
        ).to_list(length=MAX_MEMORY_RECORDS)
        
        csv_bytes = export_settlements_csv(settlements)
        
        return Response(
            content=csv_bytes,
            media_type="text/csv",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"Settlements export failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to export settlements. Please contact support if this persists.")
