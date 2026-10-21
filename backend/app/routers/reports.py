"""
Advanced Reporting API Routes

PHASE 6: Business intelligence and analytics reports
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from datetime import datetime, timedelta
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now, IST
from typing import Optional
from collections import defaultdict
import logging

from app import database
from app.dependencies import require_report_access, require_role, verify_firm_access, firm_scope_filter
from app.models.user import UserRole

from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter()


@router.get("/reports/monthly-summary")
async def get_monthly_summary(
    request: Request,
    year: int = Query(..., description="Year (e.g., 2025)"),
    month: int = Query(..., ge=1, le=12, description="Month (1-12)"),
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_report_access)
):
    """
    🎯 PHASE 6: Monthly business summary report
    - Total jewellery entries
    - Total settlements (fine + cash)
    - Outstanding balances
    - Top suppliers by volume
    """
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request)
        firm_filter = firm_scope_filter(verified_firm_id)
        # Create date range for the month (IST timezone-aware)
        start_date = IST.localize(datetime(year, month, 1)).isoformat()
        if month == 12:
            end_date = IST.localize(datetime(year + 1, 1, 1)).isoformat()
        else:
            end_date = IST.localize(datetime(year, month + 1, 1)).isoformat()

        logging.info(f"Monthly summary for {year}-{month:02d}: date range {start_date} to {end_date}")

        # Count jewellery entries
        entries_count = await database.db.jewellery_entries.count_documents({"$and": [firm_filter, {"entry_date": {"$gte": start_date, "$lt": end_date}}]})
        logging.info(f"Found {entries_count} jewellery entries")
        
        # Aggregate settlements
        settlements_pipeline = [
            {"$match": {"$and": [firm_filter, {"settlement_date": {"$gte": start_date, "$lt": end_date}}]}},
            {"$group": {
                "_id": None,
                "total_fine_paid": {"$sum": "$fine_paid"},
                "total_cash_paid": {"$sum": "$cash_paid"},
                "count": {"$sum": 1}
            }}
        ]
        
        settlements_result = await database.db.settlements.aggregate(settlements_pipeline).to_list(1)
        settlements_data = settlements_result[0] if settlements_result else {
            "total_fine_paid": 0,
            "total_cash_paid": 0,
            "count": 0
        }
        logging.info(f"Found {settlements_data['count']} settlements: fine={settlements_data['total_fine_paid']}, cash={settlements_data['total_cash_paid']}")

        # Get current ledger balances
        from app.routers.ledger import get_ledger
        ledger = await get_ledger(request, current_user, verified_firm_id)
        logging.info(f"Retrieved ledger with {len(ledger)} suppliers")

        # FIX: Handle both dict (cached) and Pydantic model (fresh) from ledger
        total_fine_outstanding = sum(
            item.get('total_fine_pending', 0) if isinstance(item, dict) else item.total_fine_pending 
            for item in ledger
        )
        total_cash_outstanding = sum(
            item.get('total_cash_pending', 0) if isinstance(item, dict) else item.total_cash_pending 
            for item in ledger
        )
        
        # Top 5 suppliers by settlement volume
        top_suppliers_pipeline = [
            {"$match": {"$and": [firm_filter, {"settlement_date": {"$gte": start_date, "$lt": end_date}}]}},
            {"$group": {
                "_id": "$supplier_id",
                "supplier_name": {"$first": "$supplier_name"},
                "total_settlements": {"$sum": 1},
                "total_fine": {"$sum": "$fine_paid"},
                "total_cash": {"$sum": "$cash_paid"}
            }},
            {"$sort": {"total_cash": -1}},
            {"$limit": 5}
        ]
        
        top_suppliers = await database.db.settlements.aggregate(top_suppliers_pipeline).to_list(5)
        
        return {
            "period": f"{year}-{month:02d}",
            "firm_id": verified_firm_id,
            "jewellery_entries": entries_count,
            "settlements": {
                "count": settlements_data["count"],
                "total_fine_paid": settlements_data["total_fine_paid"],
                "total_cash_paid": settlements_data["total_cash_paid"]
            },
            "outstanding_balances": {
                "fine": total_fine_outstanding,
                "cash": total_cash_outstanding
            },
            "top_suppliers": top_suppliers
        }
        
    except Exception as e:
        logging.error(f"Monthly summary report failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate report. Please contact support if this persists.")


@router.get("/reports/supplier-activity")
async def get_supplier_activity_report(
    request: Request,
    supplier_id: str,
    days: int = Query(30, ge=1, le=365, description="Number of days to look back"),
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_report_access)
):
    """
    🎯 PHASE 6: Individual supplier activity report
    - Recent entries
    - Recent settlements
    - Balance trend
    """
    try:
        start_date = (get_ist_now() - timedelta(days=days)).isoformat()
        firm_scope = firm_scope_filter(verify_firm_access(firm_id or "NJ", request))
        logging.info(f"Supplier activity report for {supplier_id}, last {days} days, from {start_date}")

        # Get supplier info
        supplier = await database.db.suppliers.find_one({"id": supplier_id})
        if not supplier:
            logging.warning(f"Supplier {supplier_id} not found")
            raise HTTPException(status_code=404, detail="Supplier not found")

        logging.info(f"Found supplier: {supplier['name']}")
        
        # Count entries
        entries_count = await database.db.jewellery_entries.count_documents({
            **firm_scope,
            "items.supplier_id": supplier_id,
            "entry_date": {"$gte": start_date}
        })
        logging.info(f"Found {entries_count} jewellery entries for supplier")

        # Recent settlements
        settlements = await database.db.settlements.find({
            **firm_scope,
            "supplier_id": supplier_id,
            "settlement_date": {"$gte": start_date}
        }).sort("settlement_date", -1).to_list(10)
        logging.info(f"Found {len(settlements)} recent settlements")
        
        # Aggregate totals
        fine_pipeline = [
            {"$match": {
                **firm_scope,
                "items.supplier_id": supplier_id,
                "entry_date": {"$gte": start_date}
            }},
            {"$unwind": "$items"},
            {"$match": {"items.supplier_id": supplier_id}},
            {"$group": {
                "_id": None,
                "total_fine": {"$sum": {"$toDouble": "$items.fine_payable"}},
                "total_cash": {"$sum": {"$toDouble": "$items.extra_charges"}}
            }}
        ]
        
        entries_result = await database.db.jewellery_entries.aggregate(fine_pipeline).to_list(1)
        entries_totals = entries_result[0] if entries_result else {"total_fine": 0, "total_cash": 0}
        logging.info(f"Entries totals: fine={entries_totals['total_fine']}, cash={entries_totals['total_cash']}")

        # FIX: Handle None values in settlements - use 'or 0' instead of get default
        settlements_total = sum(s.get("fine_paid") or 0 for s in settlements)
        cash_total = sum(s.get("cash_paid") or 0 for s in settlements)
        logging.info(f"Settlements totals: fine={settlements_total}, cash={cash_total}")
        
        return {
            "supplier": {
                "id": supplier["id"],
                "name": supplier["name"],
                "contact": supplier.get("contact"),  # FIX: Correct field name from Supplier model
                "address": supplier.get("address")
            },
            "period_days": days,
            "activity": {
                "jewellery_entries": entries_count,
                "settlements_count": len(settlements),
                "fine_from_entries": entries_totals["total_fine"],
                "fine_from_settlements": settlements_total,
                "cash_from_entries": entries_totals["total_cash"],
                "cash_from_settlements": cash_total
            },
            "recent_settlements": settlements
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Supplier activity report failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate report. Please contact support if this persists.")


@router.get("/reports/overdue-summary")
async def get_overdue_summary(
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_report_access)
):
    """
    🎯 PHASE 6: Summary of all overdue items
    - Overdue debits
    - Overdue installments
    - Total outstanding amounts
    """
    try:
        # Build firm filter
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        # Overdue debits
        overdue_debits = await database.db.customer_debits.count_documents({
            "status": "overdue", **firm_filter
        })

        overdue_debits_pipeline = [
            {"$match": {"status": "overdue", **firm_filter}},
            {"$group": {
                "_id": None,
                "total_amount": {"$sum": "$remaining_amount"}
            }}
        ]

        debits_result = await database.db.customer_debits.aggregate(overdue_debits_pipeline).to_list(1)
        debits_total = debits_result[0]["total_amount"] if debits_result else 0

        # Overdue installments
        overdue_schedules = await database.db.installment_schedules.count_documents({
            "status": "overdue", **firm_filter
        })

        overdue_schedules_pipeline = [
            {"$match": {"status": "overdue", **firm_filter}},
            {"$group": {
                "_id": None,
                "total_amount": {"$sum": {"$subtract": ["$due_amount", {"$ifNull": ["$paid_amount", 0]}]}}
            }}
        ]

        schedules_result = await database.db.installment_schedules.aggregate(overdue_schedules_pipeline).to_list(1)
        schedules_total = schedules_result[0]["total_amount"] if schedules_result else 0

        return {
            "overdue_debits": {
                "count": overdue_debits,
                "total_outstanding": debits_total
            },
            "overdue_installments": {
                "count": overdue_schedules,
                "total_outstanding": schedules_total
            },
            "grand_total_overdue": debits_total + schedules_total
        }

    except Exception as e:
        logging.error(f"Overdue summary report failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate report. Please contact support if this persists.")


@router.get("/reports/payment-collection")
async def get_payment_collection_report(
    request: Request,
    start_date: str,
    end_date: str,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_report_access)
):
    """
    🎯 PHASE 6: Payment collection report for date range
    - Total payments received (debits + installments)
    - Payment methods breakdown
    - Daily collection trend
    """
    try:
        # Build firm filter
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        # Debit payments
        debit_payments_pipeline = [
            {"$match": {
                "payment_date": {"$gte": start_date, "$lte": end_date},
                **firm_filter
            }},
            {"$group": {
                "_id": "$payment_method",
                "count": {"$sum": 1},
                "total": {"$sum": "$payment_amount"}
            }}
        ]

        debit_payments = await database.db.customer_debit_payments.aggregate(debit_payments_pipeline).to_list(10)

        # Installment payments
        installment_payments_pipeline = [
            {"$match": {
                "payment_date": {"$gte": start_date, "$lte": end_date},
                **firm_filter
            }},
            {"$group": {
                "_id": "$payment_type",
                "count": {"$sum": 1},
                "total": {"$sum": "$amount"}
            }}
        ]

        installment_payments = await database.db.installment_payments.aggregate(installment_payments_pipeline).to_list(10)

        total_collected = (
            sum(p["total"] for p in debit_payments) +
            sum(p["total"] for p in installment_payments)
        )

        return {
            "period": {
                "start": start_date,
                "end": end_date
            },
            "total_collected": total_collected,
            "debit_payments": {
                "by_method": debit_payments,
                "total": sum(p["total"] for p in debit_payments)
            },
            "installment_payments": {
                "by_type": installment_payments,
                "total": sum(p["total"] for p in installment_payments)
            }
        }

    except Exception as e:
        logging.error(f"Payment collection report failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate report. Please contact support if this persists.")


@router.get("/reports/staff-invoice-report")
async def get_staff_invoice_report(
    request: Request,
    period: str = "month",  # "today" | "week" | "month" | "all"
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Admin-only: invoice counts and totals broken down by staff member and firm (NJ vs IE1)."""
    try:
        firm_id = firm_id if isinstance(firm_id, str) else "NJ"
        verified_firm_id = verify_firm_access(firm_id, request)
        firm_filter = firm_scope_filter(verified_firm_id)
        now_ist = datetime.now(IST)

        if period == "today":
            from_dt = now_ist.replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "week":
            from_dt = now_ist - timedelta(days=7)
        elif period == "month":
            from_dt = now_ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        else:  # "all"
            from_dt = None

        from_str = from_dt.isoformat() if from_dt else None

        # Build match stage
        match_stage = {
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                {"status": {"$ne": "Cancelled"}},
                firm_filter,
            ]
        }
        if from_str:
            match_stage["$and"].append({"created_at": {"$gte": from_str}})

        # Aggregate by (created_by, firm)
        pipeline = [
            {"$match": match_stage},
            {"$group": {
                "_id": {
                    "created_by": "$created_by",
                    "firm": {
                        "$cond": {
                            "if": {"$eq": ["$firm_id", "IE1"]},
                            "then": "IE1",
                            "else": "NJ",
                        }
                    },
                },
                "count": {"$sum": 1},
                "total_amount": {"$sum": "$grand_total"},
                "finalized": {"$sum": {"$cond": [{"$eq": ["$status", "Finalized"]}, 1, 0]}},
            }},
            {"$sort": {"_id.created_by": 1}},
        ]

        cursor = database.db.invoices.aggregate(pipeline)
        agg_rows = await cursor.to_list(length=None)

        # Build user lookup dict (id or username → {username, full_name, role})
        users_cursor = database.db.users.find(
            {"deleted_at": None},
            {"_id": 1, "username": 1, "full_name": 1, "role": 1},
        )
        users_list = await users_cursor.to_list(length=None)
        user_map = {}
        for u in users_list:
            uid = str(u.get("_id", ""))
            uname = u.get("username", "")
            info = {
                "username": uname,
                "full_name": u.get("full_name", uname or uid),
                "role": u.get("role", "staff"),
            }
            if uid:
                user_map[uid] = info
            if uname:
                user_map[uname] = info

        # Pivot into per-staff rows
        staff_data = defaultdict(lambda: {
            "nj": {"count": 0, "total": 0.0, "finalized": 0},
            "ie1": {"count": 0, "total": 0.0, "finalized": 0},
        })

        for row in agg_rows:
            cb = row["_id"].get("created_by") or "unknown"
            firm = row["_id"].get("firm", "NJ").lower()  # "nj" or "ie1"
            staff_data[cb][firm]["count"] += row["count"]
            staff_data[cb][firm]["total"] += round(row["total_amount"], 2)
            staff_data[cb][firm]["finalized"] += row["finalized"]

        result_rows = []
        for cb, data in staff_data.items():
            user_info = user_map.get(cb, {"username": cb, "full_name": cb, "role": "staff"})
            total_count = data["nj"]["count"] + data["ie1"]["count"]
            total_amount = round(data["nj"]["total"] + data["ie1"]["total"], 2)
            result_rows.append({
                "created_by": cb,
                "username": user_info["username"],
                "full_name": user_info["full_name"],
                "role": user_info["role"],
                "nj": data["nj"],
                "ie1": data["ie1"],
                "total_count": total_count,
                "total_amount": total_amount,
            })

        # Sort by total count descending
        result_rows.sort(key=lambda r: r["total_count"], reverse=True)

        return {
            "period": period,
            "firm_id": verified_firm_id,
            "from_date": from_str,
            "rows": result_rows,
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Staff invoice report failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to generate staff invoice report.")
