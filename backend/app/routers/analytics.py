"""
Analytics & Dashboard Metrics API Routes
Business intelligence and dashboard statistics
"""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timedelta, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from typing import Dict, List, Any
import logging

# Import dependencies from app/
from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.services.cache_service import get_cached, set_cached
from app.utils.audit import create_audit_log

router = APIRouter()


@router.get("/analytics/dashboard-metrics")
async def get_dashboard_metrics(
    request,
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
    # 🚨 MEDIUM FIX #3: Audit log for analytics access (financial data)
    await create_audit_log(
        action="analytics_accessed",
        resource_type="analytics",
        resource_id="dashboard_metrics",
        user=current_user,
        details={"endpoint": "dashboard_metrics", "accessed_by": current_user.get("username")}
    )
    # Cache for 2 minutes
    cache_key = "analytics:dashboard_metrics"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for dashboard metrics")
        return cached_result

    try:
        # 1. Calculate total fine and cash pending (from ledger aggregation)
        entry_aggregation = [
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

        # Subtract settlements
        settlements_cursor = database.db.settlements.find({})
        settlements = await settlements_cursor.to_list(length=None)

        total_fine_pending = total_fine_from_entries
        total_cash_pending = total_cash_from_entries

        for settlement in settlements:
            if settlement['settlement_type'] == 'fine_metal':
                total_fine_pending -= settlement['amount']
            elif settlement['settlement_type'] == 'rate_cut':
                total_fine_pending -= settlement['amount']
                rate = settlement.get('rate_per_gram', 11150)
                cash_equivalent = settlement['amount'] * rate
                total_cash_pending += cash_equivalent
                cash_paid = settlement.get('cash_paid') or 0
                if cash_paid > 0:
                    total_cash_pending -= cash_paid
            elif settlement['settlement_type'] == 'money':
                cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
                total_cash_pending -= cash_paid

        # 2. Today's entries count
        today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0)
        today_entries_count = await database.db.jewellery_entries.count_documents({
            "entry_date": {"$gte": today_start.isoformat()}
        })

        # 3. This month's entries count
        month_start = get_ist_now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_entries_count = await database.db.jewellery_entries.count_documents({
            "entry_date": {"$gte": month_start.isoformat()}
        })

        # 4. Last month's entries count (for comparison)
        last_month_start = (month_start - timedelta(days=1)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        last_month_entries_count = await database.db.jewellery_entries.count_documents({
            "entry_date": {
                "$gte": last_month_start.isoformat(),
                "$lt": month_start.isoformat()
            }
        })

        # Calculate percentage change
        if last_month_entries_count > 0:
            entries_change_percent = ((month_entries_count - last_month_entries_count) / last_month_entries_count) * 100
        else:
            entries_change_percent = 100.0 if month_entries_count > 0 else 0.0

        # 5. Pending approvals count
        pending_approvals_count = await database.db.pending_approvals.count_documents({"status": "pending"})

        # 6. Total suppliers count (non-deleted)
        total_suppliers = await database.db.suppliers.count_documents({"deleted_at": None})

        # 7. Total customers count
        total_customers = await database.db.customers.count_documents({}) if hasattr(database.db, 'customers') else 0

        # 8. Overdue installments count
        today = get_ist_now_isoformat()
        overdue_installments = 0
        if hasattr(database.db, 'installment_plans'):
            plans_cursor = database.db.installment_plans.find({"status": {"$ne": "completed"}})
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
    period: str = "week",  # week, month, year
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
    # Cache for 5 minutes
    cache_key = f"analytics:sales_trend:{period}"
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
                    "entry_date": {"$gte": start_date.isoformat()}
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
    limit: int = 5,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains supplier balance data
    Get top suppliers by pending balance (fine + cash converted to single metric)

    Returns:
        List of suppliers with highest pending amounts
    """
    # Cache for 5 minutes
    cache_key = f"analytics:top_suppliers:{limit}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for top suppliers")
        return cached_result

    try:
        # Get all supplier balances (reuse ledger logic)
        from app.routers.ledger import get_ledger
        ledger_data = await get_ledger(_=None)

        # Sort by total pending (fine * avg_rate + cash)
        avg_gold_rate = 7000  # Average rate for comparison purposes

        suppliers_with_total = [
            {
                **supplier.dict(),
                "total_pending_value": (supplier.total_fine_pending * avg_gold_rate) + supplier.total_cash_pending
            }
            for supplier in ledger_data
        ]

        # Sort and limit
        top_suppliers = sorted(suppliers_with_total, key=lambda x: x['total_pending_value'], reverse=True)[:limit]

        result = {
            "suppliers": top_suppliers,
            "avg_gold_rate_used": avg_gold_rate
        }

        # Cache for 5 minutes
        await set_cached(cache_key, result, ttl=300)

        return result

    except Exception as e:
        logging.error(f"Error calculating top suppliers: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate top suppliers")


@router.get("/analytics/recent-activity")
async def get_recent_activity(
    limit: int = 10,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #10: Admin/Staff only - contains activity data
    Get recent activity (entries and settlements)

    Returns:
        Combined list of recent entries and settlements
    """
    try:
        # Get recent entries
        entries_cursor = database.db.jewellery_entries.find().sort("created_at", -1).limit(limit)
        entries = await entries_cursor.to_list(length=limit)

        # Get recent settlements
        settlements_cursor = database.db.settlements.find().sort("created_at", -1).limit(limit)
        settlements = await settlements_cursor.to_list(length=limit)

        # Format and combine
        activity = []

        for entry in entries:
            activity.append({
                "type": "entry",
                "id": entry['id'],
                "supplier_id": entry.get('supplier_id'),
                "date": entry.get('entry_date', entry.get('created_at')),
                "description": f"Jewellery entry with {len(entry.get('items', []))} items",
                "status": entry.get('status', 'pending')
            })

        for settlement in settlements:
            activity.append({
                "type": "settlement",
                "id": settlement['id'],
                "supplier_id": settlement.get('supplier_id'),
                "date": settlement.get('settlement_date', settlement.get('created_at')),
                "description": f"{settlement.get('settlement_type', 'Settlement')} - {settlement.get('supplier_name', 'Unknown')}",
                "amount": settlement.get('amount', 0)
            })

        # Sort by date
        activity.sort(key=lambda x: x['date'], reverse=True)

        return {"activity": activity[:limit]}

    except Exception as e:
        logging.error(f"Error fetching recent activity: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch recent activity")
