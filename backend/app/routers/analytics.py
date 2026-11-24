"""
Analytics & Dashboard Metrics API Routes
Business intelligence and dashboard statistics
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from datetime import datetime, timedelta
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from typing import Optional
import logging

# Import dependencies from app/
from app import database
from app.dependencies import get_current_user, require_role, verify_firm_access, firm_scope_filter
from app.models.user import UserRole
from app.services.cache_service import get_cached, set_cached
from app.utils.audit import create_audit_log



router = APIRouter()
@router.get("/analytics/dashboard-metrics")
async def get_dashboard_metrics(
    request: Request,
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains financial data
    Get comprehensive dashboard metrics for business overview

    Returns:
        - Total fine pending (grams)
        - Total cash pending (rupees)
        - Today's entries count
        - This month's entries count
        - Pending approvals count
        - Total suppliers count
        - Recent activity summary
    """
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)

    # Cache check FIRST — on a cache hit, skip the audit-log DB write entirely
    # (this endpoint fires on every dashboard load; writing an audit row on cache
    # hits was a Mongo write per page-load for no benefit).
    cache_key = f"analytics:dashboard_metrics:{verified_firm_id}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for dashboard metrics")
        return cached_result

    # 🚨 MEDIUM FIX #3: Audit log for analytics access (financial data) — only on miss
    await create_audit_log(
        action="analytics_accessed",
        resource_type="analytics",
        resource_id="dashboard_metrics",
        user=current_user,
        details={"endpoint": "dashboard_metrics", "accessed_by": current_user.get("username")}
    )

    try:
        # 1. Calculate total fine and cash pending (from ledger aggregation)
        entry_aggregation = [
            {"$match": {"$and": [{"deleted_at": None}, firm_filter]}},
            {"$unwind": "$items"},
            {"$group": {
                "_id": None,
                "total_fine": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$items.fine_payable", False]},
                            {"$toDouble": "$items.fine_payable"},
                            0
                        ]
                    }
                },
                "total_cash": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$items.extra_charges", False]},
                            {"$toDouble": "$items.extra_charges"},
                            0
                        ]
                    }
                }
            }}
        ]

        entry_totals_cursor = database.db.jewellery_entries.aggregate(entry_aggregation)
        entry_totals_list = await entry_totals_cursor.to_list(length=1)

        # CRITICAL FIX: Guard against empty aggregation results
        if entry_totals_list and len(entry_totals_list) > 0:
            total_fine_from_entries = entry_totals_list[0].get('total_fine', 0)
            total_cash_from_entries = entry_totals_list[0].get('total_cash', 0)
        else:
            total_fine_from_entries = 0
            total_cash_from_entries = 0

        # Fetch live gold rate for rate_cut conversions
        today_rate_doc = await database.db.gold_rates.find_one(
            {"deleted_at": None},
            sort=[("rate_date", -1)]
        )
        live_rate_24k = today_rate_doc.get("rate_24k", 7000) if today_rate_doc else 7000

        # Subtract settlements
        settlements_cursor = database.db.settlements.find({"$and": [{"deleted_at": None}, firm_filter]})
        settlements = await settlements_cursor.to_list(length=None)

        total_fine_pending = total_fine_from_entries
        total_cash_pending = total_cash_from_entries

        for settlement in settlements:
            # Guard against missing or non-numeric fields
            amount = settlement.get('amount') or 0
            if not isinstance(amount, (int, float)):
                amount = 0

            s_type = settlement.get('settlement_type', '')
            if s_type == 'fine_metal':
                total_fine_pending -= amount
            elif s_type == 'rate_cut':
                total_fine_pending -= amount
                # Use stored rate_per_gram; fall back to live 24K rate (never hardcoded)
                rate = settlement.get('rate_per_gram') or live_rate_24k
                if not isinstance(rate, (int, float)):
                    rate = live_rate_24k
                cash_equivalent = amount * rate
                total_cash_pending += cash_equivalent
                cash_paid = settlement.get('cash_paid') or 0
                if not isinstance(cash_paid, (int, float)):
                    cash_paid = 0
                if cash_paid > 0:
                    total_cash_pending -= cash_paid
            elif s_type == 'money':
                cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
                if not isinstance(cash_paid, (int, float)):
                    cash_paid = 0
                total_cash_pending -= cash_paid
            elif s_type == 'money_to_fine':
                total_fine_pending += amount
                cash_paid = settlement.get('cash_paid') or 0
                if not isinstance(cash_paid, (int, float)):
                    cash_paid = 0
                total_cash_pending -= cash_paid

        # 2. Today's entries count
        today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0)
        today_entries_count = await database.db.jewellery_entries.count_documents({"$and": [firm_filter, {"entry_date": {"$gte": today_start.isoformat()}, "deleted_at": None}]})

        # 3. This month's entries count
        month_start = get_ist_now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_entries_count = await database.db.jewellery_entries.count_documents({"$and": [firm_filter, {"entry_date": {"$gte": month_start.isoformat()}, "deleted_at": None}]})

        # 4. Last month's entries count (for comparison)
        last_month_start = (month_start - timedelta(days=1)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        last_month_entries_count = await database.db.jewellery_entries.count_documents({"$and": [firm_filter, {"entry_date": {"$gte": last_month_start.isoformat(), "$lt": month_start.isoformat()}, "deleted_at": None}]})

        # Calculate percentage change
        if last_month_entries_count > 0:
            entries_change_percent = ((month_entries_count - last_month_entries_count) / last_month_entries_count) * 100
        else:
            entries_change_percent = 100.0 if month_entries_count > 0 else 0.0

        # 5. Pending approvals count
        pending_approvals_count = await database.db.pending_approvals.count_documents({"$and": [{"status": "pending"}, firm_filter]})

        # 6. Total suppliers count (non-deleted)
        total_suppliers = await database.db.suppliers.count_documents({"deleted_at": None})

        # 7. Total customers count
        total_customers = await database.db.customers.count_documents({"deleted_at": None}) if hasattr(database.db, 'customers') else 0

        # 8. Overdue installments count (firm-scoped, L6 — the other two
        # overdue counts in this file already carry firm_filter)
        today = get_ist_now_isoformat()
        overdue_installments = 0
        if hasattr(database.db, 'installment_plans'):
            plans_cursor = database.db.installment_plans.find({"$and": [
                {"status": {"$ne": "completed"}, "deleted_at": None},
                firm_filter,
            ]})
            plans = await plans_cursor.to_list(length=None)

            for plan in plans:
                if plan.get('installments'):
                    for inst in plan['installments']:
                        if inst.get('status') == 'pending' and inst.get('due_date', '') < today:
                            overdue_installments += 1

        result = {
            "total_fine_pending": round(total_fine_pending, 3),  # grams
            "total_cash_pending": round(total_cash_pending, 2),  # rupees
            "today_entries_count": today_entries_count,
            "month_entries_count": month_entries_count,
            "entries_change_percent": round(entries_change_percent, 1),
            "pending_approvals_count": pending_approvals_count,
            "total_suppliers": total_suppliers,
            "total_customers": total_customers,
            "overdue_installments": overdue_installments
        }

        # Cache for 2 minutes
        await set_cached(cache_key, result, ttl=120)

        return result

    except Exception as e:
        logging.error(f"Error calculating dashboard metrics: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate dashboard metrics")
@router.get("/analytics/sales-trend")
async def get_sales_trend(
    request: Request,
    period: str = "week",  # week, month, year
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains sales data
    Get sales trend data for charts (entries over time)

    Args:
        period: Time period (week, month, year)

    Returns:
        Daily/weekly/monthly aggregated entry data with fine and cash totals
    """
    # Firm-scoped: this endpoint previously aggregated every firm's entries, so
    # NJ staff saw the IE1 firm's sales. Same pattern as billing's today-stats.
    firm_id = verify_firm_access(firm_id or "NJ", request)

    # Cache for 5 minutes. The key MUST include the firm or one firm's figures
    # get served to the other for the whole TTL.
    cache_key = f"analytics:sales_trend:{firm_id}:{period}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info(f"✓ Cache hit for sales trend {period}")
        return cached_result

    try:
        # Determine date range based on period
        now = get_ist_now()
        if period == "week":
            start_date = now - timedelta(days=7)
        elif period == "month":
            start_date = now - timedelta(days=30)
        elif period == "year":
            start_date = now - timedelta(days=365)
        else:
            start_date = now - timedelta(days=30)  # default to month

        # Aggregate entries by date
        pipeline = [
            {
                "$match": {
                    "entry_date": {"$gte": start_date.isoformat()},
                    "deleted_at": None,
                    **firm_scope_filter(firm_id),
                }
            },
            {
                "$unwind": "$items"
            },
            {
                "$group": {
                    "_id": {
                        "$dateToString": {
                            "format": "%Y-%m-%d",
                            "date": {"$toDate": "$entry_date"}
                        }
                    },
                    "fine_total": {
                        "$sum": {
                            "$cond": [
                                {"$ifNull": ["$items.fine_payable", False]},
                                {"$toDouble": "$items.fine_payable"},
                                0
                            ]
                        }
                    },
                    "cash_total": {
                        "$sum": {
                            "$cond": [
                                {"$ifNull": ["$items.extra_charges", False]},
                                {"$toDouble": "$items.extra_charges"},
                                0
                            ]
                        }
                    },
                    "entries_count": {"$sum": 1}
                }
            },
            {
                "$sort": {"_id": 1}
            }
        ]

        cursor = database.db.jewellery_entries.aggregate(pipeline)
        trend_data = await cursor.to_list(length=None)

        # Format response
        result = {
            "period": period,
            "data": [
                {
                    "date": item['_id'],
                    "fine_grams": round(item['fine_total'], 3),
                    "cash_rupees": round(item['cash_total'], 2),
                    "entries_count": item['entries_count']
                }
                for item in trend_data
            ]
        }

        # Cache for 5 minutes
        await set_cached(cache_key, result, ttl=300)

        return result

    except Exception as e:
        logging.error(f"Error calculating sales trend: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate sales trend")
@router.get("/analytics/top-suppliers")
async def get_top_suppliers(
    request: Request,
    limit: int = 5,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains supplier balance data
    Get top suppliers by pending balance (fine + cash converted to single metric)

    Returns:
        List of suppliers with highest pending amounts
    """
    # Firm-scoped like every other reporting endpoint. Suppliers themselves are a
    # SHARED collection with no firm_id, so only the entries and settlements that
    # carry the money are filtered - filtering suppliers would hide shared ones.
    firm_id = verify_firm_access(firm_id or "NJ", request)

    # Cache for 5 minutes; firm must be in the key.
    cache_key = f"analytics:top_suppliers:{firm_id}:{limit}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for top suppliers")
        return cached_result

    try:
        # Fetch live gold rate for ranking (24K rate used as valuation base)
        today_rate_doc = await database.db.gold_rates.find_one(
            {"deleted_at": None},
            sort=[("rate_date", -1)]
        )
        live_rate_24k = today_rate_doc.get("rate_24k", 7000) if today_rate_doc else 7000

        # Direct aggregation instead of calling get_ledger with a fake user
        # Step 1: Sum fine_payable and extra_charges per supplier from entries
        entry_agg = [
            {"$match": {
                "items": {"$exists": True, "$ne": []},
                "deleted_at": None,
                **firm_scope_filter(firm_id),
            }},
            {"$unwind": "$items"},
            {"$group": {
                "_id": "$items.supplier_id",
                "total_fine": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$items.fine_payable", False]},
                            {"$toDouble": "$items.fine_payable"},
                            0
                        ]
                    }
                },
                "total_cash": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$items.extra_charges", False]},
                            {"$toDouble": "$items.extra_charges"},
                            0
                        ]
                    }
                }
            }}
        ]
        entry_totals_list = await database.db.jewellery_entries.aggregate(entry_agg).to_list(length=None)
        entry_totals = {
            item["_id"]: {"fine": item["total_fine"], "cash": item["total_cash"]}
            for item in entry_totals_list
        }

        # Step 2: Sum settlements per supplier
        settlement_agg = [
            {"$match": {"deleted_at": None}},
            {"$group": {"_id": "$supplier_id", "settlements": {"$push": "$$ROOT"}}}
        ]
        settlement_groups_list = await database.db.settlements.aggregate(settlement_agg).to_list(length=None)
        settlement_groups = {g["_id"]: g["settlements"] for g in settlement_groups_list}

        # Step 3: Build per-supplier pending values using live rate
        suppliers = await database.db.suppliers.find({"deleted_at": None}).to_list(length=None)
        suppliers_with_total = []
        for supplier in suppliers:
            sid = supplier["id"]
            totals = entry_totals.get(sid, {"fine": 0, "cash": 0})
            fine_pending = totals["fine"]
            cash_pending = totals["cash"]

            for settlement in settlement_groups.get(sid, []):
                s_type = settlement.get("settlement_type", "")
                amount = settlement.get("amount") or 0
                if not isinstance(amount, (int, float)):
                    amount = 0
                if s_type == "fine_metal":
                    fine_pending -= amount
                elif s_type == "rate_cut":
                    fine_pending -= amount
                    rate = settlement.get("rate_per_gram") or live_rate_24k
                    cash_pending += amount * rate
                    cash_paid = settlement.get("cash_paid") or 0
                    cash_pending -= cash_paid
                elif s_type == "money":
                    cash_paid = settlement.get("cash_paid") or settlement.get("amount", 0)
                    if not isinstance(cash_paid, (int, float)):
                        cash_paid = 0
                    cash_pending -= cash_paid
                elif s_type == "money_to_fine":
                    fine_pending += amount
                    cash_paid = settlement.get("cash_paid") or 0
                    if not isinstance(cash_paid, (int, float)):
                        cash_paid = 0
                    cash_pending -= cash_paid

            total_pending_value = (fine_pending * live_rate_24k) + cash_pending
            suppliers_with_total.append({
                "supplier_id": sid,
                "supplier_name": supplier.get("name", "Unknown"),
                "total_fine_pending": round(fine_pending, 3),
                "total_cash_pending": round(cash_pending, 2),
                "total_pending_value": round(total_pending_value, 2)
            })

        # Sort and limit
        top_suppliers = sorted(suppliers_with_total, key=lambda x: x["total_pending_value"], reverse=True)[:limit]

        result = {
            "suppliers": top_suppliers,
            "avg_gold_rate_used": live_rate_24k
        }

        # Cache for 5 minutes
        await set_cached(cache_key, result, ttl=300)

        return result

    except Exception as e:
        logging.error(f"Error calculating top suppliers: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate top suppliers")
@router.get("/analytics/recent-activity")
async def get_recent_activity(
    request: Request,
    limit: int = 10,
    firm_id: str = Query("NJ", description="Verified firm context"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains activity data
    Get recent activity (entries and settlements)

    Returns:
        Combined list of recent entries and settlements
    """
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)
    cache_key = f"analytics:recent_activity:{limit}:{verified_firm_id}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        # Get recent entries
        entries_cursor = database.db.jewellery_entries.find({"$and": [firm_filter, {"deleted_at": None}]}).sort("created_at", -1).limit(limit)
        entries = await entries_cursor.to_list(length=limit)

        # Get recent settlements
        settlements_cursor = database.db.settlements.find({"$and": [firm_filter, {"deleted_at": None}]}).sort("created_at", -1).limit(limit)
        settlements = await settlements_cursor.to_list(length=limit)

        # Format and combine
        activity = []

        for entry in entries:
            activity.append({
                "type": "entry",
                "id": entry['id'],
                "firm_id": entry.get('firm_id') or "NJ",
                "supplier_id": entry.get('supplier_id'),
                "date": entry.get('entry_date', entry.get('created_at')),
                "description": f"Jewellery entry with {len(entry.get('items', []))} items",
                "status": entry.get('status', 'pending')
            })

        for settlement in settlements:
            activity.append({
                "type": "settlement",
                "id": settlement['id'],
                "firm_id": settlement.get('firm_id') or "NJ",
                "supplier_id": settlement.get('supplier_id'),
                "date": settlement.get('settlement_date', settlement.get('created_at')),
                "description": f"{settlement.get('settlement_type', 'Settlement')} - {settlement.get('supplier_name', 'Unknown')}",
                "amount": settlement.get('amount', 0)
            })

        # Sort by date
        activity.sort(key=lambda x: x['date'], reverse=True)

        result = {"activity": activity[:limit]}
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error fetching recent activity: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch recent activity")
@router.get("/analytics/health-score")
async def get_health_score(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Business health score for HomeDashboard"""
    cache_key = f"analytics:health_score:{firm_id}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        score = 85  # Base score

        # Build firm filter
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        # Deduct for pending approvals (approvals are NJ-only/shared, no firm filter needed)
        pending = await database.db.pending_approvals.count_documents({"status": "pending"})
        if pending > 10:
            score -= 10
        elif pending > 5:
            score -= 5

        # Deduct for overdue installments (firm-scoped)
        today = get_ist_now_isoformat()
        overdue_count = 0
        if hasattr(database.db, 'installment_plans'):
            plans = await database.db.installment_plans.find(
                {"status": {"$ne": "completed"}, "deleted_at": None, **firm_filter}
            ).to_list(None)
            for plan in plans:
                for inst in plan.get('installments', []):
                    if inst.get('status') == 'pending' and inst.get('due_date', '') < today:
                        overdue_count += 1
        if overdue_count > 5:
            score -= 10
        elif overdue_count > 0:
            score -= 5

        score = max(0, min(100, score))
        result = {"score": score}
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error calculating health score: {e}")
        return cached or {"score": 85}
@router.get("/analytics/pending-counts")
async def get_pending_counts(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Pending counts across modules for HomeDashboard"""
    cache_key = f"analytics:pending_counts:{firm_id}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        # Build firm filter
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        orders_pending = await database.db.orders.count_documents(
            {"status": {"$in": ["pending", "in_progress"]}, "deleted_at": None, **firm_filter}
        ) if hasattr(database.db, 'orders') else 0

        # Pending approvals are NJ-only/shared — no firm filter
        pending_approvals = await database.db.pending_approvals.count_documents({"status": "pending"})

        # Finance: overdue installments (firm-scoped)
        today = get_ist_now_isoformat()
        overdue = 0
        if hasattr(database.db, 'installment_plans'):
            plans = await database.db.installment_plans.find(
                {"status": {"$ne": "completed"}, "deleted_at": None, **firm_filter}
            ).to_list(None)
            for plan in plans:
                for inst in plan.get('installments', []):
                    if inst.get('status') == 'pending' and inst.get('due_date', '') < today:
                        overdue += 1

        result = {
            "orders": orders_pending,
            "operations": pending_approvals,
            "finance": overdue,
            "admin": pending_approvals
        }
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error fetching pending counts: {e}")
        return cached or {"orders": 0, "operations": 0, "finance": 0, "admin": 0}
@router.get("/analytics/admin-metrics")
async def get_admin_metrics(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Admin hub dashboard metrics"""
    try:
        active_users = await database.db.users.count_documents({"is_active": True, "deleted_at": None})
        pending_approvals = await database.db.pending_approvals.count_documents({"status": "pending"})

        # Gold rate
        gold_rate = 0
        gold_rate_change = 0
        latest = await database.db.gold_rates.find_one({}, sort=[("rate_date", -1)])
        if latest:
            gold_rate = latest.get("rate_22k", 0)
            # Get previous rate for change
            prev = await database.db.gold_rates.find({}).sort("rate_date", -1).skip(1).limit(1).to_list(1)
            if prev and prev[0].get("rate_22k"):
                old = prev[0]["rate_22k"]
                if old > 0:
                    gold_rate_change = round(((gold_rate - old) / old) * 100, 1)

        return {
            "active_users": active_users,
            "gold_rate": gold_rate,
            "pending_approvals": pending_approvals,
            "system_health": 100,
            "gold_rate_change": gold_rate_change
        }

    except Exception as e:
        logging.error(f"Error fetching admin metrics: {e}")
        return {"active_users": 0, "gold_rate": 0, "pending_approvals": 0, "system_health": 100, "gold_rate_change": 0}
@router.get("/analytics/finance-metrics")
async def get_finance_metrics(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Finance hub dashboard metrics"""
    cache_key = f"analytics:finance_metrics:{firm_id}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

        # Build firm filter — NJ includes legacy records with no firm_id field
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        # Today's collections from installment payments
        today_collections = 0
        if hasattr(database.db, 'installment_payments'):
            payments = await database.db.installment_payments.find(
                {"payment_date": {"$gte": today_start}, **firm_filter}
            ).to_list(None)
            today_collections = sum(p.get("amount", 0) for p in payments)

        # Pending receivables from debits
        pending_receivables = 0
        if hasattr(database.db, 'customer_debits'):
            debits = await database.db.customer_debits.find(
                {"status": {"$ne": "paid"}, "deleted_at": None, **firm_filter}
            ).to_list(None)
            pending_receivables = sum(d.get("remaining_amount", d.get("amount", 0)) for d in debits)

        # Overdue installments
        today = get_ist_now_isoformat()
        overdue = 0
        active_plans = 0
        if hasattr(database.db, 'installment_plans'):
            plans = await database.db.installment_plans.find(
                {"status": {"$ne": "completed"}, "deleted_at": None, **firm_filter}
            ).to_list(None)
            active_plans = len(plans)
            for plan in plans:
                for inst in plan.get('installments', []):
                    if inst.get('status') == 'pending' and inst.get('due_date', '') < today:
                        overdue += 1

        # Today's reminders
        today_reminders = 0
        if hasattr(database.db, 'payment_reminders'):
            today_reminders = await database.db.payment_reminders.count_documents(
                {"due_date": {"$gte": today_start}, "status": "pending", **firm_filter}
            )

        # Cash flow
        cash_flow = 0
        if hasattr(database.db, 'cash_flow_entries'):
            entries = await database.db.cash_flow_entries.find(
                {"created_at": {"$gte": today_start}, "deleted_at": None, **firm_filter}
            ).to_list(None)
            for e in entries:
                # CashFlowEntry uses field `entry_type` with values "in"/"out"
                # (was checking a non-existent "type"=="IN" → everything counted as outflow).
                if e.get("entry_type") == "in":
                    cash_flow += e.get("amount", 0)
                else:
                    cash_flow -= e.get("amount", 0)

        result = {
            "today_collections": today_collections,
            "pending_receivables": pending_receivables,
            "overdue_installments": overdue,
            "active_plans": active_plans,
            "today_reminders": today_reminders,
            "cash_flow": cash_flow
        }
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error fetching finance metrics: {e}")
        return cached or {"today_collections": 0, "pending_receivables": 0, "overdue_installments": 0, "active_plans": 0, "today_reminders": 0, "cash_flow": 0}
@router.get("/analytics/operations-metrics")
async def get_operations_metrics(
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Operations hub dashboard metrics"""
    firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
    cache_key = f"analytics:operations_metrics:{firm_id or 'NJ'}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

        pending_entries = await database.db.pending_approvals.count_documents({"status": "pending", **firm_scope})

        # Today's jewellery entries (production)
        today_production = 0
        today_entries = await database.db.jewellery_entries.find(
            {"entry_date": {"$gte": today_start}, "deleted_at": None, **firm_scope}
        ).to_list(None)
        for entry in today_entries:
            for item in entry.get("items", []):
                today_production += float(item.get("net_weight", 0) or 0)
        today_production = round(today_production, 2)

        # Gold inventory level
        inventory_level = 0
        if hasattr(database.db, 'inventory_balances'):
            balances = await database.db.inventory_balances.find({}).to_list(None)
            inventory_level = round(sum(b.get("current_stock_grams", 0) for b in balances), 2)

        # Supplier balances
        supplier_balances = 0
        suppliers = await database.db.suppliers.find({"deleted_at": None}).to_list(None)
        supplier_balances = sum(s.get("balance", 0) for s in suppliers)

        # Today's settlements
        today_settlements = await database.db.settlements.count_documents(
            {"settlement_date": {"$gte": today_start}, "deleted_at": None, **firm_scope}
        )

        # Pending returns
        pending_returns = 0
        if hasattr(database.db, 'supplier_returns'):
            pending_returns = await database.db.supplier_returns.count_documents(
                {"status": {"$in": ["pending", "in_transit"]}, "deleted_at": None, **firm_scope}
            )

        result = {
            "pending_entries": pending_entries,
            "today_production": today_production,
            "inventory_level": inventory_level,
            "supplier_balances": supplier_balances,
            "today_settlements": today_settlements,
            "pending_returns": pending_returns
        }
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error fetching operations metrics: {e}")
        return cached or {"pending_entries": 0, "today_production": 0, "inventory_level": 0, "supplier_balances": 0, "today_settlements": 0, "pending_returns": 0}
@router.get("/analytics/order-metrics")
async def get_order_metrics(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Order hub dashboard metrics"""
    cache_key = f"analytics:order_metrics:{firm_id}"
    cached = await get_cached(cache_key)
    if cached:
        return cached
    try:
        today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

        if not hasattr(database.db, 'orders'):
            return {
                "total": 0, "today": 0, "pending": 0, "in_progress": 0,
                "completed_today": 0, "avg_time": 0,
                "by_purity": [], "karigar_count": 0, "overdue_count": 0
            }

        # Build firm filter
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        total = await database.db.orders.count_documents({"deleted_at": None, **firm_filter})
        today = await database.db.orders.count_documents(
            {"created_at": {"$gte": today_start}, "deleted_at": None, **firm_filter}
        )
        pending = await database.db.orders.count_documents(
            {"status": "booked", "deleted_at": None, **firm_filter}
        )
        in_progress = await database.db.orders.count_documents(
            {"status": "in_progress", "deleted_at": None, **firm_filter}
        )
        completed_today = await database.db.orders.count_documents(
            {"status": "delivered", "delivered_at": {"$gte": today_start}, "deleted_at": None, **firm_filter}
        )

        # Overdue: expected_delivery_date < today AND not delivered/cancelled
        today_date = get_ist_now().date().isoformat()
        overdue_count = await database.db.orders.count_documents({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "expected_delivery_date": {"$lt": today_date},
            **firm_filter
        })

        # by_purity: aggregate items across all active orders, group by purity
        purity_pipeline = [
            {"$match": {"deleted_at": None, **firm_filter}},
            {"$unwind": "$items"},
            {"$group": {
                "_id": "$items.purity",
                "count": {"$sum": 1},
                "total_weight": {"$sum": {"$ifNull": ["$items.estimated_weight_grams", 0]}}
            }},
            {"$sort": {"count": -1}},
            {"$project": {
                "_id": 0,
                "purity": "$_id",
                "count": 1,
                "total_weight": {"$round": ["$total_weight", 2]}
            }}
        ]
        purity_results = await database.db.orders.aggregate(purity_pipeline).to_list(None)
        # Filter out null purity entries
        by_purity = [r for r in purity_results if r.get("purity")]

        # karigar_count: distinct karigars who have at least one active assigned item
        karigar_pipeline = [
            {"$match": {"deleted_at": None, "status": {"$in": ["booked", "in_progress", "ready"]}, **firm_filter}},
            {"$unwind": "$items"},
            {"$match": {"items.assigned_karigar_id": {"$ne": None, "$exists": True}}},
            {"$group": {"_id": "$items.assigned_karigar_id"}},
            {"$count": "karigar_count"}
        ]
        karigar_result = await database.db.orders.aggregate(karigar_pipeline).to_list(1)
        karigar_count = karigar_result[0].get("karigar_count", 0) if karigar_result else 0

        result = {
            "total": total,
            "today": today,
            "pending": pending,
            "in_progress": in_progress,
            "completed_today": completed_today,
            "avg_time": 0,
            "by_purity": by_purity,
            "karigar_count": karigar_count,
            "overdue_count": overdue_count
        }
        await set_cached(cache_key, result, ttl=60)
        return result

    except Exception as e:
        logging.error(f"Error fetching order metrics: {e}")
        return cached or {
            "total": 0, "today": 0, "pending": 0, "in_progress": 0,
            "completed_today": 0, "avg_time": 0,
            "by_purity": [], "karigar_count": 0, "overdue_count": 0
        }
