"""
Gold Purchase / Period Reconciliation Router

Provides:
- Period creation with frozen sales snapshot (cash vs online split, GST collected)
- Cash deposit tracking against each period
- Supplier purchase logging for input GST credit
- Net GST payable calculation (output − input)
- PDF export

Admin-only access enforced on all endpoints.
"""
import re
import logging
from typing import Optional
from html import escape as html_escape
from fastapi import APIRouter, Depends, HTTPException, Query
from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.gold_purchase import (
    ReconciliationPeriodCreate, ReconciliationPeriod, PeriodSnapshot, PeriodPatch,
    CashDepositCreate, CashDeposit,
    SupplierPurchaseCreate, SupplierPurchase,
)
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.audit import create_audit_log
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/gold-purchase", tags=["Gold Purchase / Reconciliation"])

# Online payment methods — all non-cash methods + advance count as online
ONLINE_METHODS = {"UPI", "Card", "Bank Transfer", "Cheque"}


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _extract_invoice_number(invoice_number: str) -> Optional[int]:
    """Extract numeric portion from 'NJ/1/INV/0027' or 'NJ/1/INV/000027'."""
    if not invoice_number:
        return None
    m = re.search(r'(\d+)$', invoice_number)
    return int(m.group(1)) if m else None


NJ_FIRM_FILTER = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


def _build_invoice_query(start_invoice, end_invoice, start_date, end_date) -> dict:
    """Build MongoDB query for NJ-only finalized invoices matching the period filter.
    IE1 invoices are tax-free and must never appear in GST reconciliation.
    """
    q = {
        "status": "Finalized",
        "$or": NJ_FIRM_FILTER["$or"],   # exclude IE1
    }
    if start_date:
        sd = start_date if "T" in start_date else f"{start_date}T00:00:00+05:30"
        q.setdefault("created_at", {})["$gte"] = sd
    if end_date:
        ed = end_date if "T" in end_date else f"{end_date}T23:59:59+05:30"
        q.setdefault("created_at", {})["$lte"] = ed
    return q


def _invoice_payment_breakdown(inv: dict) -> dict:
    """Return per-invoice cash/online/balance breakdown including advance.
    Old Gold Exchange counts as cash for display purposes.
    Cash = Cash payments + Old Gold + cash advance
    Online = UPI/Card/Bank Transfer/Cheque payments + online advance
    """
    cash = 0.0
    online = 0.0
    old_gold = 0.0

    for p in inv.get("payments") or []:
        method = (p.get("method") or p.get("mode") or "").strip()
        amt = float(p.get("amount", 0) or 0)
        if method == "Cash":
            cash += amt
        elif method == "Old Gold Exchange":
            cash += amt
            old_gold += amt
        elif method in ONLINE_METHODS:
            online += amt

    adv_amt = float(inv.get("advance_amount", 0) or 0)
    if adv_amt > 0:
        adv_method = (inv.get("advance_payment_method") or "").strip()
        if adv_method == "Cash":
            cash += adv_amt
        else:
            online += adv_amt

    tax = inv.get("tax_details") or {}
    output_gst = float(tax.get("cgst_amount", 0) or 0) + float(tax.get("sgst_amount", 0) or 0)

    return {
        "cash_received": round(cash, 2),
        "online_received": round(online, 2),
        "old_gold_received": round(old_gold, 2),
        "balance_due": round(float(inv.get("balance_due", 0) or 0), 2),
        "advance_amount": round(adv_amt, 2),
        "output_gst": round(output_gst, 2),
    }


async def _compute_snapshot_from_ids(invoice_ids: list) -> PeriodSnapshot:
    """Compute snapshot from an explicit list of invoice IDs (used after user tick/untick)."""
    snap = PeriodSnapshot()
    if not invoice_ids:
        return snap
    async for inv in database.db.invoices.find({"id": {"$in": invoice_ids}, **NJ_FIRM_FILTER}):
        snap.invoice_count += 1
        snap.invoice_ids.append(inv.get("id", ""))
        snap.total_sales += float(inv.get("grand_total", 0) or 0)
        tax = inv.get("tax_details") or {}
        snap.output_cgst += float(tax.get("cgst_amount", 0) or 0)
        snap.output_sgst += float(tax.get("sgst_amount", 0) or 0)
        for p in inv.get("payments") or []:
            method = p.get("method") or p.get("mode") or ""
            amt = float(p.get("amount", 0) or 0)
            if method == "Cash":
                snap.total_cash += amt
            elif method in ONLINE_METHODS:
                snap.total_online += amt
        adv_amt = float(inv.get("advance_amount", 0) or 0)
        if adv_amt > 0:
            adv_method = inv.get("advance_payment_method") or ""
            if adv_method == "Cash":
                snap.total_cash += adv_amt
            else:
                snap.total_online += adv_amt
    snap.output_gst = snap.output_cgst + snap.output_sgst
    for f in ("total_sales", "total_cash", "total_online", "output_cgst", "output_sgst", "output_gst"):
        setattr(snap, f, round(getattr(snap, f), 2))
    return snap


async def _compute_snapshot(start_invoice, end_invoice, start_date, end_date) -> PeriodSnapshot:
    """Compute sales breakdown for finalized invoices matching the filter."""
    q = _build_invoice_query(start_invoice, end_invoice, start_date, end_date)

    snap = PeriodSnapshot()
    async for inv in database.db.invoices.find(q):
        inv_num = _extract_invoice_number(inv.get("invoice_number", ""))
        # Apply invoice number range filter (in code, since old/new format differ)
        if start_invoice is not None and (inv_num is None or inv_num < start_invoice):
            continue
        if end_invoice is not None and (inv_num is None or inv_num > end_invoice):
            continue

        snap.invoice_count += 1
        snap.invoice_ids.append(inv.get("id", ""))
        snap.total_sales += float(inv.get("grand_total", 0) or 0)

        # Tax (output GST)
        tax = inv.get("tax_details") or {}
        snap.output_cgst += float(tax.get("cgst_amount", 0) or 0)
        snap.output_sgst += float(tax.get("sgst_amount", 0) or 0)

        # Cash vs Online — payments
        for p in inv.get("payments") or []:
            method = p.get("method") or p.get("mode") or ""
            amt = float(p.get("amount", 0) or 0)
            if method == "Cash":
                snap.total_cash += amt
            elif method in ONLINE_METHODS:
                snap.total_online += amt
            # "Old Gold Exchange" intentionally excluded from both buckets

        # Advance — classify by how it was actually collected (Cash vs Online)
        adv_amt = float(inv.get("advance_amount", 0) or 0)
        if adv_amt > 0:
            adv_method = inv.get("advance_payment_method") or ""
            if adv_method == "Cash":
                snap.total_cash += adv_amt
            else:
                # Default to online for UPI/Card/Bank/Cheque AND legacy invoices without method
                snap.total_online += adv_amt

    snap.output_gst = snap.output_cgst + snap.output_sgst
    # Round to 2 dp
    for f in ("total_sales", "total_cash", "total_online", "output_cgst", "output_sgst", "output_gst"):
        setattr(snap, f, round(getattr(snap, f), 2))
    return snap


def _compute_purchase_split(amount_paid: float) -> dict:
    """3% GST gold purchase: amount_paid / 1.03 = taxable, GST = amount − taxable, split 1.5/1.5."""
    taxable = round(amount_paid / 1.03, 2)
    total_gst = round(amount_paid - taxable, 2)
    cgst = round(total_gst / 2, 2)
    sgst = round(total_gst - cgst, 2)  # avoid floating-point split mismatch
    return {"taxable_amount": taxable, "total_gst": total_gst, "cgst_amount": cgst, "sgst_amount": sgst}


def _strip_id(doc: dict) -> dict:
    """Remove MongoDB _id for clean JSON response."""
    if doc and "_id" in doc:
        doc.pop("_id", None)
    return doc


# ─── Preview (live calc, not saved) ───────────────────────────────────────────
@limiter.limit("60/minute")
@router.get("/preview")
async def preview_period(
    start_invoice: Optional[int] = None,
    end_invoice: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    buffer_percent: float = 10.0,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Live calculation of sales breakdown — does NOT save."""
    if start_invoice is None and end_invoice is None and start_date is None and end_date is None:
        raise HTTPException(400, "At least one filter required (invoice range or date range)")
    snap = await _compute_snapshot(start_invoice, end_invoice, start_date, end_date)
    suggested = round(snap.total_cash * (1 - buffer_percent / 100), 2)
    return {
        "snapshot": snap.model_dump(),
        "suggested_deposit": suggested,
        "buffer_amount": round(snap.total_cash - suggested, 2),
    }


# ─── Periods CRUD ─────────────────────────────────────────────────────────────
@limiter.limit("60/minute")
@router.post("/periods")
async def create_period(
    payload: ReconciliationPeriodCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    if (payload.start_invoice is None and payload.end_invoice is None
            and payload.start_date is None and payload.end_date is None):
        raise HTTPException(400, "At least one filter required")

    snap = await _compute_snapshot(payload.start_invoice, payload.end_invoice,
                                    payload.start_date, payload.end_date)

    period = ReconciliationPeriod(
        name=payload.name.strip(),
        start_invoice=payload.start_invoice,
        end_invoice=payload.end_invoice,
        start_date=payload.start_date,
        end_date=payload.end_date,
        buffer_percent=payload.buffer_percent,
        snapshot=snap,
        created_by=str(current_user.get("id", current_user.get("_id", ""))),
    )
    await database.db.reconciliation_periods.insert_one(period.model_dump())

    await create_audit_log(
        action="create_reconciliation_period",
        resource_type="reconciliation_period",
        resource_id=period.id,
        details={"name": period.name, "total_sales": snap.total_sales, "output_gst": snap.output_gst},
        user=current_user,
    )
    return period.model_dump()


@limiter.limit("60/minute")


@router.get("/periods")
async def list_periods(_: dict = Depends(require_role([UserRole.ADMIN]))):
    items = []
    async for doc in database.db.reconciliation_periods.find().sort("created_at", -1):
        items.append(_strip_id(doc))
    return {"periods": items}


@limiter.limit("60/minute")


@router.get("/periods/{period_id}")
async def get_period_detail(period_id: str, _: dict = Depends(require_role([UserRole.ADMIN]))):
    period = await database.db.reconciliation_periods.find_one({"id": period_id})
    if not period:
        raise HTTPException(404, "Period not found")
    period = _strip_id(period)

    # Deposits
    deposits = []
    async for d in database.db.cash_deposits.find({"period_id": period_id, "deleted_at": None}).sort("deposit_date", 1):
        deposits.append(_strip_id(d))
    deposited_total = sum(d.get("amount", 0) for d in deposits)

    # Supplier purchases — match by period_id OR auto-match by date if period has date range
    purchase_period_scope = {"$or": [{"period_id": period_id}]}
    if period.get("start_date") and period.get("end_date"):
        purchase_period_scope["$or"].append({
            "period_id": None,
            "invoice_date": {"$gte": period["start_date"], "$lte": period["end_date"]},
        })
    purchase_query = {
        "$and": [
            purchase_period_scope,
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
        ]
    }
    purchases = []
    async for p in database.db.supplier_purchases.find(purchase_query).sort("invoice_date", 1):
        purchases.append(_strip_id(p))
    input_gst_total = round(sum(p.get("total_gst", 0) for p in purchases), 2)
    input_taxable_total = round(sum(p.get("taxable_amount", 0) for p in purchases), 2)
    purchase_paid_total = round(sum(p.get("amount_paid", 0) for p in purchases), 2)

    snap = period.get("snapshot") or {}
    output_gst = float(snap.get("output_gst", 0) or 0)
    suggested_deposit = round(float(snap.get("total_cash", 0) or 0) * (1 - period.get("buffer_percent", 10) / 100), 2)

    return {
        "period": period,
        "deposits": deposits,
        "supplier_purchases": purchases,
        "summary": {
            "suggested_deposit": suggested_deposit,
            "buffer_amount": round(float(snap.get("total_cash", 0) or 0) - suggested_deposit, 2),
            "deposited_total": round(deposited_total, 2),
            "remaining_to_deposit": round(suggested_deposit - deposited_total, 2),
            "input_gst_total": input_gst_total,
            "input_taxable_total": input_taxable_total,
            "purchase_paid_total": purchase_paid_total,
            "net_gst_payable": round(output_gst - input_gst_total, 2),
        },
    }


@limiter.limit("60/minute")


@router.patch("/periods/{period_id}")
async def patch_period(
    period_id: str,
    patch: PeriodPatch,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    update = {k: v for k, v in patch.model_dump(exclude_unset=True).items() if v is not None}
    if not update:
        raise HTTPException(400, "No fields to update")
    if update.get("status") == "closed":
        update["closed_at"] = get_ist_now_isoformat()
    elif update.get("status") == "open":
        update["closed_at"] = None
    result = await database.db.reconciliation_periods.find_one_and_update(
        {"id": period_id}, {"$set": update}, return_document=True
    )
    if not result:
        raise HTTPException(404, "Period not found")
    return _strip_id(result)


@limiter.limit("60/minute")


@router.put("/periods/{period_id}")
async def put_period(
    period_id: str,
    patch: PeriodPatch,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """PUT alias for PATCH — frontend uses put() helper."""
    return await patch_period(period_id, patch, current_user)


@limiter.limit("60/minute")


@router.get("/periods/{period_id}/invoices")
async def get_period_invoices(
    period_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Return all invoices in scope for this period with included/excluded status."""
    period = await database.db.reconciliation_periods.find_one({"id": period_id})
    if not period:
        raise HTTPException(404, "Period not found")

    base_ids = set((period.get("snapshot") or {}).get("invoice_ids") or [])
    extra_ids = set(period.get("extra_invoice_ids") or [])
    excluded_ids = set(period.get("excluded_invoice_ids") or [])
    all_ids = list(base_ids | extra_ids)

    invoices = []
    async for inv in database.db.invoices.find({"id": {"$in": all_ids}}):
        inv_id = inv.get("id", "")
        breakdown = _invoice_payment_breakdown(inv)
        invoices.append({
            "id": inv_id,
            "invoice_number": inv.get("invoice_number"),
            "customer_name": inv.get("customer_name", ""),
            "customer_whatsapp": inv.get("customer_whatsapp", ""),
            "grand_total": float(inv.get("grand_total", 0) or 0),
            "created_at": inv.get("created_at", ""),
            "is_extra": inv_id in extra_ids,
            "included": inv_id not in excluded_ids,
            **breakdown,
        })
    invoices.sort(key=lambda x: x.get("invoice_number") or "", reverse=True)
    return {"invoices": invoices}


@limiter.limit("60/minute")


@router.post("/periods/{period_id}/recompute")
async def recompute_period(
    period_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Recompute snapshot from current included invoice set (after tick/untick or adding invoices)."""
    period = await database.db.reconciliation_periods.find_one({"id": period_id})
    if not period:
        raise HTTPException(404, "Period not found")
    if period.get("status") == "closed":
        raise HTTPException(400, "Reopen the period before recomputing")

    base_ids = set((period.get("snapshot") or {}).get("invoice_ids") or [])
    extra_ids = set(period.get("extra_invoice_ids") or [])
    excluded_ids = set(period.get("excluded_invoice_ids") or [])
    effective_ids = list((base_ids | extra_ids) - excluded_ids)

    snap = await _compute_snapshot_from_ids(effective_ids)
    await database.db.reconciliation_periods.update_one(
        {"id": period_id}, {"$set": {"snapshot": snap.model_dump()}}
    )
    await create_audit_log(
        action="recompute_reconciliation_period",
        resource_type="reconciliation_period",
        resource_id=period_id,
        details={"invoice_count": snap.invoice_count, "output_gst": snap.output_gst},
        user=current_user,
    )
    return {"snapshot": snap.model_dump()}


@limiter.limit("60/minute")


@router.delete("/periods/{period_id}")
async def delete_period(period_id: str, current_user: dict = Depends(require_role([UserRole.ADMIN]))):
    period = await database.db.reconciliation_periods.find_one({"id": period_id})
    if not period:
        raise HTTPException(404, "Period not found")
    # Cascade: deposits soft-deleted (financial records must never be hard-dropped);
    # supplier purchases are unlinked (period_id = None). The linked cash_flow_entries
    # are intentionally left intact — they are the real ledger and the money was
    # deposited regardless of this analysis period.
    await database.db.cash_deposits.update_many(
        {"period_id": period_id},
        {"$set": {"deleted_at": get_ist_now_isoformat()}},
    )
    await database.db.supplier_purchases.update_many(
        {
            "period_id": period_id,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        },
        {"$set": {"period_id": None}},
    )
    await database.db.reconciliation_periods.delete_one({"id": period_id})
    await create_audit_log(
        action="delete_reconciliation_period", resource_type="reconciliation_period",
        resource_id=period_id, details={"name": period.get("name")}, user=current_user,
    )
    return {"message": "Period deleted"}


# ─── Cash Deposits ────────────────────────────────────────────────────────────
async def _insert_deposit_and_cash_flow(session, cash_flow_doc: dict, deposit_doc: dict):
    await database.db.cash_flow_entries.insert_one(cash_flow_doc, session=session)
    await database.db.cash_deposits.insert_one(deposit_doc, session=session)


@limiter.limit("60/minute")


@router.post("/periods/{period_id}/deposits")
async def add_deposit(
    period_id: str,
    payload: CashDepositCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    period = await database.db.reconciliation_periods.find_one({"id": period_id})
    if not period:
        raise HTTPException(404, "Period not found")

    deposit = CashDeposit(
        period_id=period_id,
        amount=payload.amount,
        deposit_date=payload.deposit_date,
        bank_account=payload.bank_account,
        reference=payload.reference,
        notes=payload.notes,
        created_by=str(current_user.get("id", current_user.get("_id", ""))),
    )

    # The deposit and its ledger entry are one financial operation. If either
    # insert fails, MongoDB aborts both so reconciliation cannot drift.
    from app.utils.datetime_utils import get_ist_now_isoformat
    import uuid

    cash_flow_id = str(uuid.uuid4())
    cf_doc = {
        "id": cash_flow_id,
        "type": "OUT",
        "amount": payload.amount,
        "payment_method": "Cash",
        "category": "Bank Deposit",
        "description": f"Bank deposit · {period.get('name', period_id)}"
                      + (f" · {payload.bank_account}" if payload.bank_account else "")
                      + (f" · {payload.reference}" if payload.reference else ""),
        "transaction_date": payload.deposit_date,
        "user_id": current_user.get("id"),
        "user_name": current_user.get("username") or current_user.get("name"),
        "approved": True,
        "approval_status": "approved",
        "approved_by": current_user.get("id"),
        "approved_at": get_ist_now_isoformat(),
        "created_at": get_ist_now_isoformat(),
        "source": "gold_purchase_module",
        "source_period_id": period_id,
    }
    deposit.cash_flow_entry_id = cash_flow_id
    deposit_doc = deposit.model_dump()

    try:
        async with await database.client.start_session() as session:
            await session.with_transaction(
                lambda active: _insert_deposit_and_cash_flow(
                    active, cf_doc, deposit_doc
                )
            )
    except Exception:
        logger.exception("Cash deposit transaction failed; no deposit was recorded")
        raise HTTPException(
            status_code=503,
            detail="Deposit could not be recorded safely. No deposit or ledger entry was saved.",
        )
    return deposit_doc


@limiter.limit("60/minute")


@router.delete("/periods/{period_id}/deposits/{deposit_id}")
async def delete_deposit(
    period_id: str, deposit_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    dep = await database.db.cash_deposits.find_one({"id": deposit_id, "period_id": period_id})
    if not dep:
        raise HTTPException(404, "Deposit not found")
    # Also remove the auto-created cash flow entry
    if dep.get("cash_flow_entry_id"):
        await database.db.cash_flow_entries.delete_one({"id": dep["cash_flow_entry_id"]})
    await database.db.cash_deposits.delete_one({"id": deposit_id})
    return {"message": "Deposit deleted"}


# ─── Supplier Purchases ───────────────────────────────────────────────────────
@limiter.limit("60/minute")
@router.post("/supplier-purchases")
async def add_supplier_purchase(
    payload: SupplierPurchaseCreate,
    period_id: Optional[str] = Query(None, description="Optionally link to a period"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    split = _compute_purchase_split(payload.amount_paid)

    # If period_id not provided, try auto-matching by invoice_date falling within a period's date range
    matched_period_id = period_id
    if not matched_period_id:
        async for p in database.db.reconciliation_periods.find({
            "start_date": {"$exists": True, "$ne": None},
            "end_date": {"$exists": True, "$ne": None},
        }):
            sd = p.get("start_date", "")
            ed = p.get("end_date", "")
            if sd and ed and sd <= payload.invoice_date <= ed:
                matched_period_id = p.get("id")
                break

    purchase = SupplierPurchase(
        supplier_id=payload.supplier_id,
        supplier_name=payload.supplier_name.strip(),
        amount_paid=round(payload.amount_paid, 2),
        taxable_amount=split["taxable_amount"],
        cgst_amount=split["cgst_amount"],
        sgst_amount=split["sgst_amount"],
        total_gst=split["total_gst"],
        invoice_date=payload.invoice_date,
        invoice_number=payload.invoice_number,
        notes=payload.notes,
        period_id=matched_period_id,
        created_by=str(current_user.get("id", current_user.get("_id", ""))),
    )
    await database.db.supplier_purchases.insert_one(purchase.model_dump())
    return purchase.model_dump()


@limiter.limit("60/minute")


@router.get("/supplier-purchases")
async def list_supplier_purchases(
    period_id: Optional[str] = None,
    from_date: Optional[str] = Query(None, alias="from"),
    to_date: Optional[str] = Query(None, alias="to"),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    q = {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}
    if period_id:
        q["period_id"] = period_id
    if from_date or to_date:
        date_q = {}
        if from_date: date_q["$gte"] = from_date
        if to_date: date_q["$lte"] = to_date
        q["invoice_date"] = date_q

    items = []
    async for doc in database.db.supplier_purchases.find(q).sort("invoice_date", -1):
        items.append(_strip_id(doc))
    return {"purchases": items}


@limiter.limit("60/minute")


@router.put("/supplier-purchases/{purchase_id}")
async def update_supplier_purchase(
    purchase_id: str,
    payload: SupplierPurchaseCreate,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    split = _compute_purchase_split(payload.amount_paid)
    update = {
        "supplier_id": payload.supplier_id,
        "supplier_name": payload.supplier_name.strip(),
        "amount_paid": round(payload.amount_paid, 2),
        "taxable_amount": split["taxable_amount"],
        "cgst_amount": split["cgst_amount"],
        "sgst_amount": split["sgst_amount"],
        "total_gst": split["total_gst"],
        "invoice_date": payload.invoice_date,
        "invoice_number": payload.invoice_number,
        "notes": payload.notes,
    }
    result = await database.db.supplier_purchases.find_one_and_update(
        {
            "id": purchase_id,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        },
        {"$set": update},
        return_document=True
    )
    if not result:
        raise HTTPException(404, "Purchase not found")
    return _strip_id(result)


@limiter.limit("60/minute")


@router.delete("/supplier-purchases/{purchase_id}")
async def delete_supplier_purchase(
    purchase_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    deleted_at = get_ist_now_isoformat()
    purchase = await database.db.supplier_purchases.find_one_and_update(
        {
            "id": purchase_id,
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        },
        {"$set": {
            "deleted_at": deleted_at,
            "deleted_by": current_user.get("username"),
        }},
        return_document=True,
    )
    if not purchase:
        raise HTTPException(404, "Purchase not found")
    await create_audit_log(
        action="delete_supplier_purchase",
        resource_type="supplier_purchase",
        resource_id=purchase_id,
        details={
            "supplier_id": purchase.get("supplier_id"),
            "supplier_name": purchase.get("supplier_name"),
            "amount_paid": purchase.get("amount_paid"),
            "invoice_number": purchase.get("invoice_number"),
            "soft_delete": True,
        },
        user=current_user,
    )
    return {"message": "Purchase archived", "deleted_at": deleted_at}


# ─── PDF Export (one-page summary for accountant) ─────────────────────────────
@limiter.limit("60/minute")
@router.get("/periods/{period_id}/pdf")
async def export_period_pdf(period_id: str, _: dict = Depends(require_role([UserRole.ADMIN]))):
    """Generate a one-page PDF summary for the accountant."""
    detail = await get_period_detail(period_id, {})  # type: ignore
    # Note: simple HTML-based PDF — leverages the existing PDF infrastructure
    from fastapi.responses import HTMLResponse
    period = detail["period"]
    snap = period.get("snapshot", {})
    s = detail["summary"]
    deposits = detail["deposits"]
    purchases = detail["supplier_purchases"]

    def fmt(n):
        try: return f"₹{float(n or 0):,.2f}"
        except: return "₹0.00"

    def esc(value):
        """Escape user-controlled values for safe HTML insertion."""
        return html_escape(str(value if value is not None else ''))

    deposits_rows = "".join([
        f"<tr><td>{esc(d.get('deposit_date',''))}</td><td>{esc(d.get('bank_account','—'))}</td>"
        f"<td>{esc(d.get('reference','—'))}</td><td style='text-align:right'>{fmt(d.get('amount'))}</td></tr>"
        for d in deposits
    ]) or "<tr><td colspan='4' style='text-align:center;color:#999'>No deposits yet</td></tr>"

    purchase_rows = "".join([
        f"<tr><td>{esc(p.get('invoice_date',''))}</td><td>{esc(p.get('supplier_name',''))}</td>"
        f"<td>{esc(p.get('invoice_number','—'))}</td>"
        f"<td style='text-align:right'>{fmt(p.get('taxable_amount'))}</td>"
        f"<td style='text-align:right'>{fmt(p.get('total_gst'))}</td>"
        f"<td style='text-align:right'>{fmt(p.get('amount_paid'))}</td></tr>"
        for p in purchases
    ]) or "<tr><td colspan='6' style='text-align:center;color:#999'>No purchases logged</td></tr>"

    html = f"""
    <!DOCTYPE html><html><head><meta charset="UTF-8"><title>{esc(period.get('name','Period'))}</title>
    <style>
      @page {{ size: A4; margin: 18mm; }}
      body {{ font-family: -apple-system, sans-serif; color: #222; font-size: 11px; }}
      h1 {{ margin: 0 0 4px 0; }}
      h2 {{ margin: 18px 0 6px 0; font-size: 13px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }}
      .kpi {{ display: inline-block; width: 24%; padding: 8px; box-sizing: border-box; vertical-align: top; }}
      .kpi-label {{ font-size: 9px; color: #888; text-transform: uppercase; }}
      .kpi-val {{ font-size: 14px; font-weight: bold; margin-top: 2px; }}
      table {{ width: 100%; border-collapse: collapse; margin-top: 4px; }}
      th, td {{ border-bottom: 1px solid #eee; padding: 4px 6px; text-align: left; font-size: 10px; }}
      th {{ background: #f8f8f8; }}
      .net {{ background: #fff7ed; padding: 12px; margin-top: 12px; border: 1px solid #fdba74; }}
      .net .big {{ font-size: 22px; font-weight: bold; color: #c2410c; }}
    </style></head><body>
    <h1>{esc(period.get('name','Reconciliation Period'))}</h1>
    <p style="color:#666;margin:0">
      {('Date: '+esc(period.get('start_date',''))+' to '+esc(period.get('end_date',''))) if period.get('start_date') else ''}
      {('Invoices: #'+esc(str(period.get('start_invoice','')))+' to #'+esc(str(period.get('end_invoice','')))) if period.get('start_invoice') is not None else ''}
      &nbsp;·&nbsp; {snap.get('invoice_count', 0)} invoices · Status: {esc(period.get('status','open').upper())}
    </p>

    <h2>Sales Summary</h2>
    <div>
      <div class="kpi"><div class="kpi-label">Total Sales</div><div class="kpi-val">{fmt(snap.get('total_sales'))}</div></div>
      <div class="kpi"><div class="kpi-label">Cash</div><div class="kpi-val">{fmt(snap.get('total_cash'))}</div></div>
      <div class="kpi"><div class="kpi-label">Online</div><div class="kpi-val">{fmt(snap.get('total_online'))}</div></div>
      <div class="kpi"><div class="kpi-label">Output GST (3%)</div><div class="kpi-val">{fmt(snap.get('output_gst'))}</div></div>
    </div>

    <h2>Cash Deposits ({period.get('buffer_percent',10)}% buffer)</h2>
    <p style="margin:0 0 6px 0;color:#666">
      Suggested: <b>{fmt(s['suggested_deposit'])}</b> ·
      Deposited: <b>{fmt(s['deposited_total'])}</b> ·
      Remaining: <b>{fmt(s['remaining_to_deposit'])}</b>
    </p>
    <table>
      <thead><tr><th>Date</th><th>Bank</th><th>Reference</th><th style="text-align:right">Amount</th></tr></thead>
      <tbody>{deposits_rows}</tbody>
    </table>

    <h2>Supplier Purchases (Input GST)</h2>
    <table>
      <thead><tr><th>Date</th><th>Supplier</th><th>Inv #</th><th style="text-align:right">Taxable</th><th style="text-align:right">GST</th><th style="text-align:right">Total Paid</th></tr></thead>
      <tbody>{purchase_rows}</tbody>
    </table>
    <p style="margin-top:6px;color:#666">
      Total Input GST: <b>{fmt(s['input_gst_total'])}</b> · Total Paid to Suppliers: <b>{fmt(s['purchase_paid_total'])}</b>
    </p>

    <div class="net">
      <div class="kpi-label">Net GST Payable</div>
      <div class="big">{fmt(s['net_gst_payable'])}</div>
      <div style="color:#666;font-size:10px">= Output GST {fmt(snap.get('output_gst'))} − Input GST {fmt(s['input_gst_total'])}</div>
    </div>
    </body></html>
    """
    return HTMLResponse(content=html)