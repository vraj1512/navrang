"""
Data Export API Routes

PHASE 4 & 5: PDF generation and CSV/Excel exports
Supports streaming for large datasets to prevent OOM.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks, Request
from fastapi.responses import Response, StreamingResponse
from fastapi.concurrency import run_in_threadpool
from datetime import datetime
import re, zipfile, uuid, asyncio
from typing import Optional
import logging
import os as _os

from app import database

from app.models.user import UserRole
from app.dependencies import require_role, verify_firm_access, firm_scope_filter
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
    settlement = await database.db.settlements.find_one({
        "id": settlement_id,
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
    })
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
            from app.services.pdf_generator import delivery_token_expiry_iso
            await database.db.settlements.update_one(
                {"id": settlement_id},
                {"$set": {
                    "delivery_token": delivery_token,
                    "delivery_status": "pending",
                    "token_expiry": delivery_token_expiry_iso(),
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
    request: Request,
    firm_id: str = Query("NJ", description="Firm scope for the ledger"),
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
        ledger_items = await get_ledger(request, current_user, firm_id)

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
    request: Request,
    firm_id: str = Query("NJ", description="Firm scope for the ledger"),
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
        ledger_items = await get_ledger(request, current_user, firm_id)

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
    request: Request,
    supplier_id: str = None,
    firm_id: str = "NJ",
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    PHASE 5: Export settlements to CSV
    Optional supplier_id filter. Uses streaming for large datasets.
    """
    try:
        query = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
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


# ─── Bulk Invoice ZIP (CA Pack) — NJ firm only ────────────────────────────────
# Job state stored in Redis (shared across all 4 gunicorn workers).
# ZIP file written to /tmp (shared filesystem on Oracle VPS).
# Jobs auto-expire: Redis TTL = 1 h; temp files cleaned on download.

_ZIP_DIR  = "/tmp"
_JOB_TTL  = 3600   # Redis TTL in seconds
_NJ_FILTER = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}

def _job_key(job_id: str) -> str:
    return f"bulk_zip_job:{job_id}"

def _zip_path(job_id: str) -> str:
    return _os.path.join(_ZIP_DIR, f"navrang_bulk_{job_id}.zip")


async def _set_job(job_id: str, data: dict):
    from app.services.cache_service import set_cached
    await set_cached(_job_key(job_id), data, ttl=_JOB_TTL, strip_sensitive=False, validate=False)


async def _get_job(job_id: str) -> dict | None:
    from app.services.cache_service import get_cached
    return await get_cached(_job_key(job_id), validate=False)


async def _delete_job(job_id: str) -> None:
    """Remove the Redis job entry. Best-effort — never raises."""
    try:
        from app.services.cache_service import invalidate_cache
        await invalidate_cache(_job_key(job_id), validate=False)
    except Exception as e:
        logging.warning(f"Bulk ZIP job {job_id}: could not delete Redis entry: {e}")


def _purge_zip_file(job_id: str) -> None:
    """Remove the ZIP file from /tmp. Best-effort — never raises."""
    try:
        zp = _zip_path(job_id)
        if _os.path.exists(zp):
            _os.remove(zp)
    except OSError as e:
        logging.warning(f"Bulk ZIP job {job_id}: could not remove ZIP file: {e}")


async def _purge_stale_zips(keep_job_id: Optional[str] = None) -> int:
    """Aggressively sweep /tmp for navrang_bulk_*.zip files left over from
    previous jobs.

    A ZIP is KEPT only if BOTH conditions hold:
      • its filename job_id matches keep_job_id (the one currently being
        downloaded — about to be cleaned up by the caller), OR
      • its Redis entry exists AND status is "queued" or "processing"
        (i.e., another job is actively building it right now).

    Everything else — done/error jobs, jobs whose Redis entry has expired,
    files with malformed names, or anything orphaned — is deleted.

    Returns the number of files removed.
    """
    import time as _time
    removed = 0
    try:
        for fname in _os.listdir(_ZIP_DIR):
            if not (fname.startswith("navrang_bulk_") and fname.endswith(".zip")):
                continue
            fpath = _os.path.join(_ZIP_DIR, fname)

            # Extract job_id from "navrang_bulk_{job_id}.zip"
            try:
                file_job_id = fname[len("navrang_bulk_"):-len(".zip")]
            except Exception:
                file_job_id = ""

            # Skip the one we're about to clean up explicitly
            if keep_job_id and file_job_id == keep_job_id:
                continue

            # Look up Redis status for this file's job
            keep = False
            if file_job_id:
                try:
                    job = await _get_job(file_job_id)
                    if job and job.get("status") in ("queued", "processing"):
                        # Job is actively running — must not delete its ZIP
                        keep = True
                except Exception:
                    pass

            # Last-resort safety net: don't delete files written within the
            # last 60 seconds even if Redis says nothing — guards against a
            # race where the build coroutine has just written the file but
            # not yet set Redis to "done".
            if not keep:
                try:
                    if _time.time() - _os.path.getmtime(fpath) < 60:
                        keep = True
                except OSError:
                    pass

            if keep:
                continue

            try:
                _os.remove(fpath)
                removed += 1
            except OSError:
                pass
    except OSError:
        pass
    return removed


async def _build_invoice_zip(job_id: str, invoice_ids: list):
    """
    Background task: render each NJ invoice as PDF and pack into ZIP.
    Two speedups vs sequential:
      1. All invoices fetched from MongoDB in ONE batched query.
      2. PDFs generated in parallel (max 4 concurrent WeasyPrint threads) so a
         26-invoice job runs in ~15–25 s instead of 2–5 min.
    Fonts are cached in invoice_renderer so the Google Fonts CDN is hit only once.
    """
    from app.services.invoice_renderer import render_invoice_pdf

    total = len(invoice_ids)
    await _set_job(job_id, {"status": "processing", "progress": 0, "total": total, "error": None})
    try:
        # ── Batch-fetch all invoices in ONE query (not N sequential find_one calls) ──
        docs = await database.db.invoices.find({"id": {"$in": invoice_ids}}).to_list(length=total + 10)
        inv_map = {doc["id"]: doc for doc in docs}

        loop      = asyncio.get_running_loop()
        semaphore = asyncio.Semaphore(4)   # max 4 WeasyPrint threads at once (matches CPU count)
        progress  = {"done": 0}            # asyncio is single-threaded so plain dict is safe here
        results   = [None] * total         # pre-allocate to preserve invoice order in ZIP

        # Per-invoice render timeout: if one invoice has a broken image URL or
        # font fetch that hangs, the whole gather() would block forever.
        # 60s is generous — typical invoice renders in 1–3 seconds.
        PER_INVOICE_TIMEOUT = 60
        failures = []  # list of (invoice_number, reason) for the README

        async def _render_one(idx: int, inv_id: str):
            async with semaphore:
                inv = inv_map.get(inv_id)
                inv_num_human = (inv.get("invoice_number") if inv else None) or inv_id[-8:]
                if not inv:
                    failures.append((inv_num_human, "missing in DB"))
                    progress["done"] += 1
                    await _set_job(job_id, {"status": "processing", "progress": progress["done"], "total": total, "error": None})
                    return
                try:
                    pdf_bytes = await asyncio.wait_for(
                        loop.run_in_executor(
                            None, lambda doc=inv: render_invoice_pdf(doc, show_full_pii=True)
                        ),
                        timeout=PER_INVOICE_TIMEOUT,
                    )
                    inv_num  = inv_num_human.replace("/", "_").replace(" ", "_")
                    customer = "".join(c for c in (inv.get("customer_name") or "")[:18] if c.isalnum() or c in " _")
                    filename = f"{inv_num}_{customer.strip().replace(' ', '_') or 'invoice'}.pdf"
                    results[idx] = (filename, pdf_bytes)
                except asyncio.TimeoutError:
                    failures.append((inv_num_human, f"render timed out (>{PER_INVOICE_TIMEOUT}s)"))
                    logging.error(f"Bulk ZIP job {job_id}: invoice {inv_num_human} timed out — skipping")
                except Exception as e:
                    failures.append((inv_num_human, f"render error: {e}"))
                    logging.error(f"Bulk ZIP job {job_id}: invoice {inv_num_human} failed: {e}")
                finally:
                    progress["done"] += 1
                    await _set_job(job_id, {"status": "processing", "progress": progress["done"], "total": total, "error": None})

        # return_exceptions=True so one bad render can never deadlock the batch.
        # Individual failures are tracked in `failures` list and reported in the README.
        await asyncio.gather(
            *[_render_one(i, inv_id) for i, inv_id in enumerate(invoice_ids)],
            return_exceptions=True,
        )

        # Pack results into ZIP (order preserved by results list)
        zip_file = _zip_path(job_id)
        with zipfile.ZipFile(zip_file, "w", zipfile.ZIP_DEFLATED) as zf:
            for entry in results:
                if entry:
                    zf.writestr(entry[0], entry[1])

            successful = sum(1 for r in results if r)
            readme_lines = [
                "NAVRANG JEWELLERS — INVOICE PACK",
                "=================================",
                f"Generated: {datetime.now().strftime('%d %B %Y %H:%M')}",
                f"Requested: {total} invoices",
                f"Packed:    {successful} invoices",
            ]
            if failures:
                readme_lines.append(f"Failed:    {len(failures)} invoices (see below)")
                readme_lines.append("")
                readme_lines.append("Invoices that did NOT make it into this ZIP:")
                for num, reason in failures:
                    readme_lines.append(f"  • {num}  —  {reason}")
            readme_lines.append("")
            readme_lines.append("Files are A4 PDF invoices ready to share with your CA.")
            readme_lines.append("Open any PDF directly in Adobe Reader, Chrome, or any PDF viewer.")
            zf.writestr("README.txt", "\n".join(readme_lines) + "\n")

        await _set_job(job_id, {"status": "done", "progress": total, "total": total, "error": None})
        logging.info(f"Bulk ZIP job {job_id}: {total} NJ invoices packed")
    except Exception as e:
        await _set_job(job_id, {"status": "error", "progress": 0, "total": total, "error": str(e)})
        # Clean up partial ZIP on error
        try: _os.remove(_zip_path(job_id))
        except OSError: pass
        logging.error(f"Bulk ZIP job {job_id} failed: {e}")
@router.post("/exports/invoices/bulk-zip")
async def start_bulk_invoice_zip(
    background_tasks: BackgroundTasks,
    start_invoice: int = Query(..., description="First invoice number (numeric part)"),
    end_invoice:   int = Query(..., description="Last invoice number (numeric part)"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Queue a bulk NJ-only invoice HTML ZIP. Returns job_id. Poll GET /exports/bulk-jobs/{id}."""
    if end_invoice < start_invoice:
        raise HTTPException(400, "end_invoice must be >= start_invoice")
    if end_invoice - start_invoice > 499:
        raise HTTPException(400, "Maximum 500 invoices per export")

    # CA Pack rules — NJ FINALIZED invoices ONLY:
    #   • status == "Finalized"  →  excludes quotations (Estimate), drafts, cancelled
    #   • firm_id NJ (or legacy missing)  →  excludes IE1 (tax-free, never in GST filing)
    #   • invoice_number set AND not IE1/* prefix  →  belt-and-suspenders against data drift
    #   • not soft-deleted
    query = {
        "status": "Finalized",
        "invoice_number": {"$exists": True, "$ne": None, "$not": {"$regex": "^IE1/"}},
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            _NJ_FILTER,
        ],
    }
    invoices = await database.db.invoices.find(query, {"id": 1, "invoice_number": 1, "firm_id": 1}).to_list(length=10000)

    invoice_ids = []
    for inv in invoices:
        inv_num = inv.get("invoice_number") or ""
        # Triple-check: reject anything that looks like an IE1 number even if it slipped past the query
        if inv_num.startswith("IE1/"):
            continue
        # Reject if firm_id is explicitly set to anything other than NJ
        firm = inv.get("firm_id")
        if firm and firm != "NJ":
            continue
        m = re.search(r'(\d+)$', inv_num)
        if m and start_invoice <= int(m.group(1)) <= end_invoice:
            invoice_ids.append(inv["id"])

    if not invoice_ids:
        raise HTTPException(404, f"No finalized NJ invoices found in range #{start_invoice}–#{end_invoice}")

    job_id = str(uuid.uuid4())
    await _set_job(job_id, {"status": "queued", "progress": 0, "total": len(invoice_ids), "error": None})

    # Pre-job sweep — clean up any stale ZIPs from past jobs before starting this one.
    # keep_job_id=job_id ensures we don't touch the file we're about to create.
    try:
        swept = await _purge_stale_zips(keep_job_id=job_id)
        if swept:
            logging.info(f"Bulk ZIP pre-job sweep: removed {swept} stale ZIP file(s)")
    except Exception as e:
        logging.warning(f"Bulk ZIP pre-job sweep failed (non-fatal): {e}")

    background_tasks.add_task(_build_invoice_zip, job_id, invoice_ids)
    return {"job_id": job_id, "total": len(invoice_ids)}
@router.get("/exports/bulk-jobs/{job_id}")
async def get_bulk_job_status(
    job_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Poll status of a bulk ZIP job (Redis-backed, safe across all gunicorn workers)."""
    job = await _get_job(job_id)
    if not job:
        raise HTTPException(404, "Job not found or expired (jobs expire after 1 hour)")
    return {"job_id": job_id, "status": job["status"], "progress": job["progress"],
            "total": job["total"], "error": job.get("error")}
@router.get("/exports/bulk-jobs/{job_id}/download")
async def download_bulk_zip(
    job_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Download the completed ZIP file, then wipe everything from the server.

    Cleanup is GUARANTEED via try/finally — runs even if the client disconnects
    after we read the bytes, or if Redis is unreachable:
      • the ZIP file in /tmp is deleted
      • the Redis job entry is deleted
      • any older stale ZIP files (>30 min) are swept too
    """
    job = await _get_job(job_id)
    if not job:
        raise HTTPException(404, "Job not found or expired")
    if job["status"] != "done":
        raise HTTPException(400, f"Job is '{job['status']}' — not ready yet")

    zip_file = _zip_path(job_id)
    if not _os.path.exists(zip_file):
        # The Redis entry is stale — clean it up so the user gets a fresh state
        await _delete_job(job_id)
        raise HTTPException(500, "ZIP file missing on server — please regenerate")

    try:
        with open(zip_file, "rb") as f:
            content = f.read()
        filename = f"NJ_invoices_{datetime.now().strftime('%Y%m%d_%H%M%S')}.zip"
        return Response(
            content=content,
            media_type="application/zip",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )
    finally:
        # Wipe everything related to this job — runs even on exception/disconnect
        _purge_zip_file(job_id)
        await _delete_job(job_id)
        # Opportunistic sweep — remove ALL other navrang_bulk_*.zip files
        # whose job is not actively queued/processing (orphaned, done, error,
        # or whose Redis entry has expired). keep_job_id=None because we've
        # already purged our own file above.
        try:
            swept = await _purge_stale_zips(keep_job_id=None)
            if swept:
                logging.info(f"Bulk ZIP cleanup: removed {swept} stale ZIP file(s) from {_ZIP_DIR}")
        except Exception as e:
            logging.warning(f"Bulk ZIP cleanup sweep failed (non-fatal): {e}")


# ─── Invoice GST Excel Export ──────────────────────────────────────────────────
ONLINE_METHODS = {"UPI", "Card", "Bank Transfer", "Cheque"}


def _extract_inv_num(invoice_number: str) -> Optional[int]:
    if not invoice_number:
        return None
    m = re.search(r'(\d+)$', invoice_number)
    return int(m.group(1)) if m else None


def _inv_payment_split(inv: dict) -> dict:
    """Split payments into CASH_REC, BANK_REC, ADVANCE_CASH, ADVANCE_BANK."""
    cash_rec = 0.0
    bank_rec = 0.0
    for p in inv.get("payments") or []:
        method = (p.get("method") or p.get("mode") or "").strip()
        amt = float(p.get("amount", 0) or 0)
        if method in ("Cash", "Old Gold Exchange"):
            cash_rec += amt
        elif method in ONLINE_METHODS:
            bank_rec += amt

    adv_amt = float(inv.get("advance_amount", 0) or 0)
    adv_method = (inv.get("advance_payment_method") or "").strip()
    adv_cash = adv_amt if adv_method == "Cash" else 0.0
    adv_bank = adv_amt if adv_method != "Cash" else 0.0

    return {
        "cash_rec": round(cash_rec, 2),
        "bank_rec": round(bank_rec, 2),
        "adv_cash": round(adv_cash, 2),
        "adv_bank": round(adv_bank, 2),
    }
@router.get("/exports/invoices/csv")
async def export_invoices_csv(
    request:       Request,
    start_date:    Optional[str] = Query(None, description="YYYY-MM-DD"),
    end_date:      Optional[str] = Query(None, description="YYYY-MM-DD"),
    start_invoice: Optional[int] = Query(None, description="Invoice number from (numeric part)"),
    end_invoice:   Optional[int] = Query(None, description="Invoice number to (numeric part)"),
    firm_id:       str           = Query("NJ"),
    current_user:  dict          = Depends(require_role([UserRole.ADMIN])),
):
    """
    Export finalized invoices to CSV in GST reconciliation format.
    Columns: Invoice No. | NAME | Sale | TAXABLE | FINAL Amount | DISCOUNT |
             ROUND OFF | TOTAL RECEIVABLE | BANK REC | CASH REC | ADVANCE CASH |
             ADVANCE BANK | CGST | SGST | TOTAL GST | DEBIT
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    # Build query
    if firm_id == "IE1":
        firm_filter = {"firm_id": "IE1"}
    else:
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}

    query: dict = {
        "status": "Finalized",
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            firm_filter,
        ],
    }
    if start_date:
        sd = start_date if "T" in start_date else f"{start_date}T00:00:00+05:30"
        query.setdefault("created_at", {})["$gte"] = sd
    if end_date:
        ed = end_date if "T" in end_date else f"{end_date}T23:59:59+05:30"
        query.setdefault("created_at", {})["$lte"] = ed

    try:
        invoices = await database.db.invoices.find(query).sort("invoice_number", 1).to_list(length=10000)

        # Apply invoice number range filter in-code (handles NJ/1/INV/0001 format)
        if start_invoice is not None or end_invoice is not None:
            filtered = []
            for inv in invoices:
                n = _extract_inv_num(inv.get("invoice_number", ""))
                if n is None:
                    continue
                if start_invoice is not None and n < start_invoice:
                    continue
                if end_invoice is not None and n > end_invoice:
                    continue
                filtered.append(inv)
            invoices = filtered

        # Build CSV
        rows = []
        header = [
            "Invoice No.", "NAME", "",
            "TAXABLE", "FINAL Amount", "DISCOUNT", "ROUND OFF",
            "TOTAL RECEIVABLE",
            "BANK REC", "CASH REC", "ADVANCE CASH", "ADVANCE BANK",
            "CGST", "SGST", "TOTAL GST",
            "DEBIT",
        ]
        rows.append(",".join(header))

        for inv in invoices:
            tax       = inv.get("tax_details") or {}
            subtotal  = float(inv.get("subtotal", 0) or 0)
            discount  = float(inv.get("discount_amount", 0) or 0)
            taxable   = round(subtotal - discount, 2)
            grand     = float(inv.get("grand_total", 0) or 0)
            # Stored as grand_total - after_discount: positive = bill rounded up,
            # negative = rounded down. Kept as a plain number so Excel can sum it.
            round_off = float(inv.get("round_off", 0) or 0)
            bal_due   = float(inv.get("balance_due", 0) or 0)
            cgst      = float(tax.get("cgst_amount", 0) or 0)
            sgst      = float(tax.get("sgst_amount", 0) or 0)
            total_gst = round(cgst + sgst, 2)
            split     = _inv_payment_split(inv)

            row = [
                sanitize_csv_value(inv.get("invoice_number") or ""),
                sanitize_csv_value(inv.get("customer_name") or ""),
                "",                          # empty column — user adds tag manually
                f"{taxable:.2f}",
                f"{grand:.2f}",
                f"{discount:.2f}",
                f"{round_off:.2f}",
                f"{bal_due:.2f}",
                f"{split['bank_rec']:.2f}",
                f"{split['cash_rec']:.2f}",
                f"{split['adv_cash']:.2f}",
                f"{split['adv_bank']:.2f}",
                f"{cgst:.2f}",
                f"{sgst:.2f}",
                f"{total_gst:.2f}",
                f"{bal_due:.2f}",
            ]
            rows.append(",".join(row))

        csv_content = "\n".join(rows)
        filename = f"invoices_{firm_id}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
        return Response(
            content=csv_content.encode("utf-8-sig"),  # utf-8-sig adds BOM so Excel opens correctly
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )
    except Exception as e:
        logging.error(f"Invoice CSV export failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to export invoices.")
