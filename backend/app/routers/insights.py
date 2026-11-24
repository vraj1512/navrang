"""Business Insights — owner-facing analytics built on existing data.

Adds, in one place:
  * data-health      : consistency checks + orphan counts + AI index status
  * dead-stock       : slow-moving stock (unsold for N+ days)
  * stock-ageing     : age buckets (0-30 / 31-90 / 91-180 / 180+ days)
  * duplicate-invoices: possible double billing (same customer + amount + day)
  * supplier-performance: pending fine/cash and settlement activity per supplier
  * cash-reconciliation : collections by payment method vs recorded deposits
  * global-search    : one box across customers, invoices and stock tags
  * audit-log        : recent who-did-what activity

Read-only. Never mutates business data.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.dependencies import (
    get_current_user, require_role, verify_firm_access, firm_scope_filter,
    ie1_only_customer_ids, ie1_only_customer_guard, and_query, audit_read_filter,
)
from app.models.user import UserRole
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc

router = APIRouter(prefix="/insights", tags=["Business Insights"])

_NOT_DELETED = {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}


def _as_float(value: Any) -> float:
    try:
        f = float(value)
        return f if f == f and abs(f) != float("inf") else 0.0
    except (TypeError, ValueError):
        return 0.0


def _parse_date(value: Any) -> Optional[datetime]:
    """Best-effort parse of stored date strings; None when unparseable."""
    if not value:
        return None
    text = str(value)
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        try:
            parsed = datetime.fromisoformat(text[:10])
        except (TypeError, ValueError):
            return None
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone().replace(tzinfo=None)
    return parsed


# ---------------------------------------------------------------------------
# 1. Data health
# ---------------------------------------------------------------------------
@router.get("/data-health")
async def data_health(
    request: Request,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Surface the nightly consistency checks plus live integrity counts.

    L7: invoice-derived counts and the orphan sweep are firm-scoped so NJ
    admins cannot infer IE1 volume. Nightly check RESULTS are system-wide
    health flags (no IE1 ids), kept as-is.
    """
    scoped_firm = verify_firm_access(firm_id or "NJ", request)
    inv_scope = firm_scope_filter(scoped_firm)
    out: dict = {"generated_at": get_ist_now_isoformat(), "checks": [], "counts": {}}
    try:
        # Only the LATEST result per check matters - a historical failure that has
        # since been fixed must not keep the dashboard red.
        latest: dict = {}
        async for doc in database.db.system_consistency_checks.find({}).sort("checked_at", -1).limit(200):
            name = doc.get("check")
            if name in latest:
                continue
            latest[name] = {
                "check": name,
                "checked_at": doc.get("checked_at"),
                "healthy": bool(doc.get("healthy")),
                "message": doc.get("message") or doc.get("orphan_count"),
            }
        out["checks"] = list(latest.values())
    except Exception as exc:
        logging.warning("data-health checks failed: %s", exc)

    db = database.db
    out["counts"] = {
        "indexed_records": await db.rag_embeddings.count_documents({}),
        "customers": await db.customers.count_documents(_NOT_DELETED),
        "suppliers": await db.suppliers.count_documents(_NOT_DELETED),
        "invoices_finalized": await db.invoices.count_documents(and_query(_NOT_DELETED, {"status": "Finalized"}, inv_scope)),
        "invoices_cancelled": await db.invoices.count_documents(and_query(_NOT_DELETED, {"status": "Cancelled"}, inv_scope)),
        "stock_available": await db.stock_items.count_documents({**_NOT_DELETED, "status": {"$nin": ["sold", "melted"]}}),
        "stock_sold": await db.stock_items.count_documents({**_NOT_DELETED, "status": "sold"}),
    }

    # Live orphan sweep (same rule as the nightly job, kept cheap here).
    # L7: scoped to the caller's firm view; IE1 owner-wide keeps the full sweep.
    orphans = 0
    valid_ids: set = set()
    valid_numbers: set = set()
    async for inv in db.invoices.find(and_query({"deleted_at": None}, inv_scope), {"id": 1, "invoice_number": 1, "firm_id": 1}):
        if inv.get("id"):
            valid_ids.add(str(inv["id"]))
        if inv.get("invoice_number"):
            valid_numbers.add(str(inv["invoice_number"]))
    # In NJ view, IE1-sold tags are not NJ orphans; skip them by reference.
    ie1_refs: set = set()
    if scoped_firm != "IE1":
        async for inv in db.invoices.find({"firm_id": "IE1"}, {"id": 1, "invoice_number": 1}):
            if inv.get("id"):
                ie1_refs.add(str(inv["id"]))
            if inv.get("invoice_number"):
                ie1_refs.add(str(inv["invoice_number"]))
    async for item in db.stock_items.find(
        {"status": "sold", "deleted_at": None, "invoice_id": {"$nin": [None, ""]}},
        {"invoice_id": 1},
    ):
        ref = str(item.get("invoice_id"))
        if ref in ie1_refs or ref.startswith("IE1/"):
            continue
        if ref in valid_ids or ref in valid_numbers:
            continue
        cleared = await db.audit_logs.find_one(
            {"action": "ie1_bill_cleared", "details.invoice_number": ref}
        )
        if not cleared:
            orphans += 1
    out["counts"]["orphaned_sold_stock"] = orphans
    out["healthy"] = orphans == 0 and all(c["healthy"] for c in out["checks"])
    return out


# ---------------------------------------------------------------------------
# 2 + 3. Dead stock and stock ageing
# ---------------------------------------------------------------------------
@router.get("/stock-ageing")
async def stock_ageing(
    days_old: int = Query(90, ge=1, le=3650, description="Age after which stock is 'dead'"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """Age buckets for unsold stock plus the dead-stock list."""
    now = get_ist_now().replace(tzinfo=None)
    buckets = {"0-30": 0, "31-90": 0, "91-180": 0, "181-365": 0, "365+": 0, "unknown": 0}
    dead: list = []
    total_value_net = 0.0

    cursor = database.db.stock_items.find(
        {**_NOT_DELETED, "status": {"$nin": ["sold", "melted"]}},
        {"tag_number": 1, "item_name": 1, "category": 1, "purity": 1, "net_weight_grams": 1,
         "entry_date": 1, "created_at": 1, "batch_id": 1},
    )
    async for item in cursor:
        net = _as_float(item.get("net_weight_grams"))
        total_value_net += net
        when = _parse_date(item.get("entry_date")) or _parse_date(item.get("created_at"))
        if not when:
            buckets["unknown"] += 1
            continue
        age = (now - when).days
        if age <= 30:
            buckets["0-30"] += 1
        elif age <= 90:
            buckets["31-90"] += 1
        elif age <= 180:
            buckets["91-180"] += 1
        elif age <= 365:
            buckets["181-365"] += 1
        else:
            buckets["365+"] += 1
        if age >= days_old:
            dead.append({
                "tag_number": item.get("tag_number"),
                "item_name": item.get("item_name") or "Unnamed",
                "category": item.get("category") or "",
                "purity": item.get("purity") or "",
                "net_weight_grams": round(net, 3),
                "age_days": age,
                "entry_date": str(item.get("entry_date") or item.get("created_at") or "")[:10],
                "batch_id": item.get("batch_id") or "",
            })

    dead.sort(key=lambda r: r["age_days"], reverse=True)
    return {
        "generated_at": get_ist_now_isoformat(),
        "days_threshold": days_old,
        "buckets": buckets,
        "total_available_net_grams": round(total_value_net, 3),
        "dead_count": len(dead),
        "dead_stock": dead[:500],
    }


# ---------------------------------------------------------------------------
# 4. Duplicate invoice detector
# ---------------------------------------------------------------------------
@router.get("/duplicate-invoices")
async def duplicate_invoices(
    request: Request,
    firm_id: str = Query("NJ"),
    window_days: int = Query(3, ge=1, le=30),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Flag invoices that look like accidental double billing."""
    since = (get_ist_now().replace(tzinfo=None) - timedelta(days=180)).isoformat()
    firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
    groups: dict = {}
    cursor = database.db.invoices.find(
        {**_NOT_DELETED, "status": "Finalized", "created_at": {"$gte": since}, **firm_scope},
        {"invoice_number": 1, "customer_id": 1, "customer_name": 1, "grand_total": 1, "created_at": 1, "firm_id": 1},
    )
    async for inv in cursor:
        total = round(_as_float(inv.get("grand_total")), 2)
        cust = inv.get("customer_id") or inv.get("customer_name") or "unknown"
        key = f"{cust}|{total}"
        groups.setdefault(key, []).append({
            "invoice_number": inv.get("invoice_number"),
            "customer_name": inv.get("customer_name"),
            "grand_total": total,
            "firm_id": inv.get("firm_id") or "NJ",
            "created_at": str(inv.get("created_at") or "")[:10],
        })

    suspects = []
    for key, rows in groups.items():
        if len(rows) < 2:
            continue
        rows.sort(key=lambda r: r["created_at"])
        for i in range(1, len(rows)):
            a = _parse_date(rows[i - 1]["created_at"])
            b = _parse_date(rows[i]["created_at"])
            if a and b and abs((b - a).days) <= window_days:
                suspects.append({
                    "customer_name": rows[i].get("customer_name"),
                    "grand_total": rows[i].get("grand_total"),
                    "firm_id": rows[i].get("firm_id") or "NJ",
                    "invoices": [rows[i - 1]["invoice_number"], rows[i]["invoice_number"]],
                    "dates": [rows[i - 1]["created_at"], rows[i]["created_at"]],
                })
                break
    return {
        "generated_at": get_ist_now_isoformat(),
        "window_days": window_days,
        "suspect_count": len(suspects),
        "suspects": suspects[:200],
    }


# ---------------------------------------------------------------------------
# 5. Supplier performance
# ---------------------------------------------------------------------------
@router.get("/supplier-performance")
async def supplier_performance(
    request: Request,
    firm_id: str = Query("NJ"),
    limit: int = Query(25, ge=1, le=200),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Pending fine/cash plus recent settlement activity per supplier."""
    firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
    settled: dict = {}
    async for s in database.db.settlements.find({**_NOT_DELETED, **firm_scope}):
        sid = s.get("supplier_id")
        if not sid:
            continue
        row = settled.setdefault(sid, {"settlement_count": 0, "last_settlement": None, "fine_paid": 0.0, "cash_paid": 0.0})
        row["settlement_count"] += 1
        row["fine_paid"] += _as_float(s.get("amount")) if s.get("settlement_type") in ("fine_metal", "rate_cut") else 0.0
        row["cash_paid"] += _as_float(s.get("cash_paid"))
        when = str(s.get("settlement_date") or "")
        if when and (row["last_settlement"] is None or when > row["last_settlement"]):
            row["last_settlement"] = when

    entries: dict = {}
    async for e in database.db.jewellery_entries.find({**_NOT_DELETED, **firm_scope}):
        for item in (e.get("items") or []):
            sid = item.get("supplier_id")
            if not sid:
                continue
            row = entries.setdefault(sid, {"entries": 0, "fine": 0.0, "last_entry": None})
            row["entries"] += 1
            row["fine"] += _as_float(item.get("fine_payable"))
            when = str(e.get("entry_date") or "")
            if when and (row["last_entry"] is None or when > row["last_entry"]):
                row["last_entry"] = when

    rows = []
    async for sup in database.db.suppliers.find(_NOT_DELETED, {"id": 1, "name": 1}):
        sid = sup.get("id")
        ent = entries.get(sid, {})
        st = settled.get(sid, {})
        rows.append({
            "supplier_id": sid,
            "supplier_name": sup.get("name"),
            "entries": ent.get("entries", 0),
            "fine_from_entries": round(ent.get("fine", 0.0), 3),
            "settlements": st.get("settlement_count", 0),
            "fine_settled": round(st.get("fine_paid", 0.0), 3),
            "cash_settled": round(st.get("cash_paid", 0.0), 2),
            "last_entry": ent.get("last_entry"),
            "last_settlement": st.get("last_settlement"),
        })
    rows.sort(key=lambda r: r["fine_from_entries"], reverse=True)
    return {"generated_at": get_ist_now_isoformat(), "count": len(rows), "suppliers": rows[:limit]}


# ---------------------------------------------------------------------------
# 6. Cash reconciliation
# ---------------------------------------------------------------------------
@router.get("/cash-reconciliation")
async def cash_reconciliation(
    request: Request,
    firm_id: str = Query("NJ"),
    date: Optional[str] = Query(None, description="YYYY-MM-DD (defaults to today)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Collections by payment method for a day, versus recorded deposits."""
    day = (date or get_ist_now().strftime("%Y-%m-%d"))
    firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
    by_method: dict = {}
    cash_total = 0.0
    async for inv in database.db.invoices.find({**_NOT_DELETED, "status": "Finalized", **firm_scope}, {"payments": 1, "created_at": 1, "invoice_number": 1}):
        # Count payments recorded on that calendar day when possible, else invoice day
        for p in (inv.get("payments") or []):
            amount = _as_float(p.get("amount"))
            if amount <= 0:
                continue
            method = str(p.get("method") or "Unknown")
            by_method[method] = round(by_method.get(method, 0.0) + amount, 2)
            if method.lower() == "cash":
                cash_total += amount
    deposits = 0.0
    async for d in database.db.cash_deposits.find({**_NOT_DELETED, **firm_scope}):
        when = str(d.get("deposit_date") or d.get("created_at") or "")[:10]
        if when == day:
            deposits += _as_float(d.get("amount"))
    return {
        "generated_at": get_ist_now_isoformat(),
        "date": day,
        "collections_by_method": by_method,
        "cash_collected": round(cash_total, 2),
        "cash_deposited": round(deposits, 2),
        "difference": round(cash_total - deposits, 2),
        "note": "Method totals are lifetime invoice payments; deposits are for the selected date. Use Cash Flow for period-accurate reconciliation.",
    }


# ---------------------------------------------------------------------------
# 7. Global search
# ---------------------------------------------------------------------------
@router.get("/global-search")
async def global_search(
    request: Request,
    q: str = Query(..., min_length=2, max_length=80),
    limit: int = Query(8, ge=1, le=30),
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(get_current_user),
):
    """One box across customers, invoices and stock tags."""
    import re as _re
    term = _re.escape(q.strip())
    rx = {"$regex": term, "$options": "i"}
    firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
    out: dict = {"query": q, "customers": [], "invoices": [], "stock": [], "suppliers": []}

    # IE1-only customers stay out of NJ search even though the customers
    # collection itself is shared/untagged (audit L4).
    cust_guard = ie1_only_customer_guard(
        [] if firm_id == "IE1" else await ie1_only_customer_ids()
    )
    async for c in database.db.customers.find({"$and": [_NOT_DELETED, {"$or": [{"name": rx}, {"contact": rx}]}, firm_scope, cust_guard]}, {"id": 1, "name": 1, "contact": 1}).limit(limit):
        out["customers"].append({"id": c.get("id"), "name": c.get("name"), "contact": c.get("contact")})

    async for s in database.db.suppliers.find({"$and": [_NOT_DELETED, {"$or": [{"name": rx}, {"contact": rx}]}, firm_scope]}, {"id": 1, "name": 1, "contact": 1}).limit(limit):
        out["suppliers"].append({"id": s.get("id"), "name": s.get("name"), "contact": s.get("contact")})

    async for i in database.db.invoices.find({"$and": [_NOT_DELETED, {"$or": [{"invoice_number": rx}, {"customer_name": rx}]}, firm_scope]}, {"id": 1, "invoice_number": 1, "customer_name": 1, "grand_total": 1, "status": 1, "firm_id": 1}).limit(limit):
        out["invoices"].append({
            "id": i.get("id"), "invoice_number": i.get("invoice_number"),
            "customer_name": i.get("customer_name"),
            "firm_id": i.get("firm_id") or "NJ",
            "grand_total": _as_float(i.get("grand_total")), "status": i.get("status"),
        })

    tag_rx = {"$regex": f"^{term}$", "$options": "i"}
    async for s in database.db.stock_items.find({"$and": [_NOT_DELETED, {"$or": [{"tag_number": tag_rx}, {"item_name": rx}, {"huid": rx}]}, firm_scope]}, {"id": 1, "tag_number": 1, "item_name": 1, "status": 1, "net_weight_grams": 1, "purity": 1}).limit(limit):
        out["stock"].append({
            "id": s.get("id"), "tag_number": s.get("tag_number"), "item_name": s.get("item_name"),
            "status": s.get("status"), "net_weight_grams": _as_float(s.get("net_weight_grams")),
            "purity": s.get("purity"),
        })
    return out


# ---------------------------------------------------------------------------
# 8. Audit log viewer
# ---------------------------------------------------------------------------
@router.get("/audit-log")
async def audit_log(
    request: Request,
    limit: int = Query(50, ge=1, le=300),
    action: Optional[str] = Query(None, max_length=60),
    resource_type: Optional[str] = Query(None, max_length=60),
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Recent activity — who did what, when.

    audit_read_filter (L3): NJ reads also drop mis-tagged historical rows whose
    details carry IE1/ invoice numbers, not just firm_id=IE1 rows.
    """
    query: dict = audit_read_filter(verify_firm_access(firm_id or "NJ", request))
    extra: dict = {}
    if action:
        extra["action"] = action
    if resource_type:
        extra["resource_type"] = resource_type
    if extra:
        query = and_query(query, extra)
    rows = []
    async for doc in database.db.audit_logs.find(query).sort("timestamp", -1).limit(limit):
        user = doc.get("user") or {}
        rows.append({
            "id": str(doc.get("_id")),
            "timestamp": doc.get("timestamp"),
            "action": doc.get("action"),
            "resource_type": doc.get("resource_type"),
            "resource_id": doc.get("resource_id"),
            "user": user.get("username") if isinstance(user, dict) else str(user),
            "firm_id": doc.get("firm_id"),
        })
    return {"generated_at": get_ist_now_isoformat(), "count": len(rows), "entries": rows}
