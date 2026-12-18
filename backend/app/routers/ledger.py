"""
Ledger API Routes
Supplier ledger with fine metal and cash tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query, Body
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool
from typing import List, Optional
from pydantic import (
    BaseModel as PydanticModel,
    Field as PydanticField,
    field_validator,
    model_validator,
)
from datetime import datetime
import logging

# Import dependencies from app/
from app import database
from app.models.settlement import LedgerSummary
from app.models.supplier import Supplier
from app.dependencies import require_ledger_access, require_role, verify_firm_access, firm_scope_filter
from app.models.user import UserRole
from app.services.cache_service import get_cached, set_cached, invalidate_cache
from app.services.pdf_generator import generate_supplier_statement_pdf
from app.utils.audit import create_audit_log

# Rate limiter (same pattern as settlements.py)
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter()


@router.get("/ledger", response_model=List[LedgerSummary])
async def get_ledger(
    request: Request,
    current_user: dict = Depends(require_ledger_access),
    firm_id: str = Query("NJ", description="Verified firm context")
):
    """
    OPTIMIZED: Uses MongoDB aggregation pipeline for efficient calculation
    Instead of O(suppliers × entries × items), this runs in O(entries + settlements) time
    CACHED: Results cached for 2 minutes (120s) for faster loading (CRITICAL FIX #34)
    """

    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)

    # SECURITY FIX #15: Audit log for sensitive financial data access
    await create_audit_log(
        action="view",
        resource_type="ledger",
        user=current_user,
        details={"scope": "all_suppliers"},
        ip_address=request.client.host if request.client else None
    )

    # CRITICAL FIX #34: Add caching to main ledger endpoint (same as supplier-specific)
    cache_key = f"ledger:all:{verified_firm_id}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for ledger:all")
        return cached_result

    # MEDIUM PRIORITY FIX: Add error handling for aggregation failures
    try:
        # 🚀 PERFORMANCE FIX: Filter documents before unwind
        # CONSISTENCY FIX: Exclude soft-deleted entries (status == "deleted")
        # to match supplier-specific ledger behaviour and prevent ghost balances.
        entry_aggregation = [
            # Step 1: Match only documents with items (exclude empty entries) and exclude deleted entries
            {"$match": {
                "$and": [firm_filter, {"items": {"$exists": True, "$ne": []}, "status": {"$ne": "deleted"}}]
            }},

            # Step 2: Unwind items array to process each item separately
            {"$unwind": "$items"},

            # Step 3: Group by supplier_id and sum fine_payable and extra_charges
            {"$group": {
                "_id": "$items.supplier_id",
                "total_fine_from_entries": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$items.fine_payable", False]},
                            {"$toDouble": "$items.fine_payable"},
                            0
                        ]
                    }
                },
                "total_cash_from_entries": {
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

        # Execute aggregation (processes ALL entries in one efficient query)
        entry_totals_cursor = database.db.jewellery_entries.aggregate(entry_aggregation)
        entry_totals_list = await entry_totals_cursor.to_list(50000)

        # Convert to dict for fast lookup
        entry_totals = {
            item['_id']: {
                'fine': item['total_fine_from_entries'],
                'cash': item['total_cash_from_entries']
            }
            for item in entry_totals_list
        }

        # OPTIMIZED: Use aggregation to calculate settlement totals per supplier
        settlement_aggregation = [
            {"$match": {"$and": [firm_filter, {"deleted_at": None}]}},
            {"$group": {
                "_id": "$supplier_id",
                "settlements": {"$push": "$$ROOT"}
            }}
        ]

        settlement_groups_cursor = database.db.settlements.aggregate(settlement_aggregation)
        settlement_groups_list = await settlement_groups_cursor.to_list(50000)

        # Convert to dict for fast lookup
        settlement_groups = {
            group['_id']: group['settlements']
            for group in settlement_groups_list
        }

        # 🚨 CRITICAL FIX: Aggregate supplier returns to subtract from fine balance
        # IMPORTANT: Only count non-deleted, non-pending returns
        return_aggregation = [
            {"$match": {
                "$and": [firm_filter, {"deleted_at": None}],  # Exclude soft-deleted returns
            }},
            {"$group": {
                "_id": "$supplier_id",
                "total_fine_returned": {
                    "$sum": {
                        "$cond": [
                            {"$ifNull": ["$fine_metal_returned", False]},
                            {"$toDouble": "$fine_metal_returned"},
                            0
                        ]
                    }
                }
            }}
        ]

        returns_cursor = database.db.supplier_returns.aggregate(return_aggregation)
        returns_list = await returns_cursor.to_list(50000)

        # Convert to dict for fast lookup
        supplier_returns = {
            item['_id']: item['total_fine_returned']
            for item in returns_list
        }

        # Get all suppliers (removed 1000 limit - fetch all)
        # Soft delete: Only include non-deleted suppliers in ledger
        suppliers_cursor = database.db.suppliers.find({"deleted_at": None})
        suppliers = await suppliers_cursor.to_list(5000)

        # Build ledger summary
        ledger = []

        for supplier in suppliers:
            supplier_id = supplier['id']

            # Get entry totals for this supplier
            totals = entry_totals.get(supplier_id, {'fine': 0, 'cash': 0})
            total_fine = totals['fine']
            total_cash = totals['cash']

            # 🚨 CRITICAL FIX: Subtract supplier returns from fine balance
            fine_returned = supplier_returns.get(supplier_id, 0)
            total_fine -= fine_returned

            # Subtract settlements for this supplier
            settlements = settlement_groups.get(supplier_id, [])

            for settlement in settlements:
                if settlement['settlement_type'] == 'fine_metal':
                    total_fine -= settlement['amount']
                elif settlement['settlement_type'] == 'rate_cut':
                    # Rate cut: Converts fine metal debt to cash debt
                    total_fine -= settlement['amount']  # Subtract from fine metal owed
                    rate = settlement.get('rate_per_gram')
                    if not rate:
                        logging.error(f"Missing rate_per_gram for rate_cut settlement {settlement.get('id')} - skipping cash conversion")
                        continue
                    cash_equivalent = settlement['amount'] * rate
                    # CRITICAL FIX: Rate cut CONVERTS fine to cash, so cash owed INCREASES
                    total_cash += cash_equivalent  # Add cash equivalent (converting fine → cash)

                    # If cash was actually paid during this rate cut, subtract it
                    cash_paid = settlement.get('cash_paid') or 0  # Handle None and missing values
                    if cash_paid > 0:
                        total_cash -= cash_paid  # Subtract actual cash paid
                elif settlement['settlement_type'] == 'money_to_fine':
                    # Translation, not a payment: the cash debt is replaced by
                    # a fine debt at the agreed rate. Cash down, fine up.
                    total_fine += settlement['amount']
                    total_cash -= settlement.get('cash_paid') or 0
                elif settlement['settlement_type'] == 'money':
                    # CRITICAL FIX: Use cash_paid for money settlements (more explicit)
                    cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
                    total_cash -= cash_paid

            ledger.append(LedgerSummary(
                supplier_id=supplier_id,
                supplier_name=supplier['name'],
                total_fine_pending=round(total_fine, 3),
                total_cash_pending=round(total_cash, 2)
            ))

        # Cache the global ledger for 30 minutes — entries and settlements change at most
        # 10-50 times per day, so 30 min TTL dramatically reduces DB load.
        # Cache is invalidated immediately on any write (create/update/delete settlement or entry).
        # FIX: Convert Pydantic models to dicts before caching to prevent serialization issues
        ledger_dicts = [item.model_dump() for item in ledger]
        await set_cached(cache_key, ledger_dicts, ttl=1800)

        return ledger

    except Exception as e:
        logging.error(f"Error calculating ledger aggregation: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate ledger. Please contact support if this persists.")

@router.get("/ledger/supplier/{supplier_id}")
async def get_supplier_ledger(
    supplier_id: str,
    request: Request,
    firm_id: str = Query("NJ", description="Verified firm context"),
    _: dict = Depends(require_ledger_access)
):
    """
    OPTIMIZED: Uses aggregation to efficiently get supplier-specific ledger
    CACHED: Results cached for 5 minutes (300s) for 50x faster loading
    Removed hardcoded 1000 limit - processes all entries
    """
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)

    # Check cache first (5 min TTL)
    cache_key = f"ledger:supplier:{supplier_id}:{verified_firm_id}"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info(f"✓ Cache hit for ledger:supplier:{supplier_id}")
        return cached_result

    # Get supplier
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    # MEDIUM PRIORITY FIX: Add error handling for aggregation failures
    try:
        # 🚀 NEW STRUCTURE: Get full entries grouped with their items
        # Find all entries that have items from this supplier
        all_entries = await database.db.jewellery_entries.find({
            "$and": [firm_filter, {"items.supplier_id": supplier_id, "status": {"$ne": "deleted"}}]
        }).sort("entry_date", -1).to_list(50000)

        # Process entries and calculate totals
        entry_details = []
        total_fine = 0
        total_cash = 0

        for entry in all_entries:
            # Filter items for this supplier only
            supplier_items = []
            entry_fine_total = 0
            entry_cash_total = 0

            for idx, item in enumerate(entry.get('items', [])):
                if item.get('supplier_id') == supplier_id:
                    fine = float(item.get('fine_payable', 0))
                    cash = float(item.get('extra_charges', 0))
                    entry_fine_total += fine
                    entry_cash_total += cash

                    supplier_items.append({
                        "item_index": idx,
                        "item_id": f"{entry['id'][-6:]}-I{idx+1}",  # Unique item ID
                        "item_type": item.get('item_type', 'Item'),
                        "item_description": item.get('item_description'),
                        "purity": item.get('purity', 0),
                        "gross_weight": item.get('gross_weight', 0),
                        "net_weight": item.get('net_weight', 0),
                        "wastage_percent": item.get('wastage_percent', 0),  # ✅ ADD wastage_percent
                        "ghat_weight": item.get('ghat_weight', 0),  # ✅ ADD ghat_weight
                        "fine_payable": fine,
                        "extra_charges": cash,
                        "box_number": item.get('box_number'),  # ✅ ADD box_number
                        "melting_percent": item.get('melting_percent', 0),  # ✅ ADD melting_percent
                        "notes": item.get('notes'),  # ✅ ADD item notes
                        "jewellery_image": item.get('jewellery_image'),
                        # Nang/goods passthrough (contract: frontend/src/features/nang/nang.js).
                        # Pure display fields; totals math above is unchanged.
                        "item_kind": item.get('item_kind'),
                        "c_pcs": item.get('c_pcs', 0),
                        "s_pcs": item.get('s_pcs', 0),
                        "rate_per_pc": item.get('rate_per_pc', 0),
                        "pota_amount": item.get('pota_amount', 0),
                        "goods_qty": item.get('goods_qty', 0),
                        "goods_rate": item.get('goods_rate', 0)
                    })

            if supplier_items:
                total_fine += entry_fine_total
                total_cash += entry_cash_total

                entry_details.append({
                    "entry_id": entry['id'],
                    "entry_short_id": f"E-{entry['id'][-6:]}",  # Short unique ID
                    "entry_date": entry['entry_date'],
                    # Read-only label for the IE1 owner-wide list (CLAUDE.md
                    # "Firm visibility"). Writes stay firm-locked, so the UI needs
                    # this to disable actions that would only ever 404.
                    "firm_id": entry.get('firm_id') or 'NJ',
                    "display_order": entry.get('display_order'),
                    "items": supplier_items,
                    "entry_fine_total": round(entry_fine_total, 3),
                    "entry_cash_total": round(entry_cash_total, 2),
                    "voucher_image": entry.get('voucher_image'),
                    "voucher_images": entry.get('voucher_images', []),
                    "notes": entry.get('notes'),
                    "created_by": entry.get('created_by'),
                    "created_by_name": entry.get('created_by_name')
                })

        # Get settlements (removed 1000 limit - fetch all)
        settlements_cursor = database.db.settlements.find({
            "$and": [firm_filter, {"supplier_id": supplier_id, "deleted_at": None}]
        }).sort("created_at", -1)
        settlements = await settlements_cursor.to_list(50000)
        settlement_details = []

        for settlement in settlements:
            if settlement['settlement_type'] == 'fine_metal':
                total_fine -= settlement['amount']
                settlement_details.append({
                    "id": settlement['id'],
                    "short_id": f"S-{settlement['id'][-6:]}",  # Short unique ID
                    "date": settlement['settlement_date'],
                    "firm_id": settlement.get('firm_id') or 'NJ',
                    "display_order": settlement.get('display_order'),
                    "type": "Fine Metal Payment",
                    "settlement_type": "fine_metal",
                    "amount": settlement['amount'],
                    "amount_display": f"{settlement['amount']}g",
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),
                    "courier": settlement.get('courier'),  # CRITICAL: Include courier for PDF download
                    "insurance_value": settlement.get('insurance_value'),  # CRITICAL: Include insurance for PDF download
                    "created_by": settlement.get('created_by'),
                    "created_by_name": settlement.get('created_by_name'),
                    "payment_method": settlement.get('payment_method')
                })
            elif settlement['settlement_type'] == 'rate_cut':
                total_fine -= settlement['amount']
                rate = settlement.get('rate_per_gram')
                if not rate:
                    logging.error(f"Missing rate_per_gram for rate_cut settlement {settlement['id']} - skipping cash conversion")
                    rate = 0
                    cash_equivalent = 0
                else:
                    cash_equivalent = settlement['amount'] * rate
                total_cash += cash_equivalent

                cash_paid = settlement.get('cash_paid') or 0
                if cash_paid > 0:
                    total_cash -= cash_paid

                amount_str = f"{settlement['amount']}g @ ₹{rate}/g = ₹{cash_equivalent}"
                if cash_paid > 0:
                    amount_str += f" (Cash paid: ₹{cash_paid})"

                settlement_details.append({
                    "id": settlement['id'],
                    "short_id": f"S-{settlement['id'][-6:]}",  # Short unique ID
                    "date": settlement['settlement_date'],
                    "firm_id": settlement.get('firm_id') or 'NJ',
                    "display_order": settlement.get('display_order'),
                    "type": "Rate Cut",
                    "settlement_type": "rate_cut",
                    "amount": settlement['amount'],
                    "rate_per_gram": rate,
                    "cash_equivalent": cash_equivalent,
                    "cash_paid": cash_paid,
                    "amount_display": amount_str,
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),
                    "courier": settlement.get('courier'),  # CRITICAL: Include courier for PDF download
                    "insurance_value": settlement.get('insurance_value'),  # CRITICAL: Include insurance for PDF download
                    "created_by": settlement.get('created_by'),
                    "created_by_name": settlement.get('created_by_name'),
                    "payment_method": settlement.get('payment_method')
                })
            elif settlement['settlement_type'] == 'money':
                cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
                total_cash -= cash_paid
                settlement_details.append({
                    "id": settlement['id'],
                    "short_id": f"S-{settlement['id'][-6:]}",  # Short unique ID
                    "date": settlement['settlement_date'],
                    "firm_id": settlement.get('firm_id') or 'NJ',
                    "display_order": settlement.get('display_order'),
                    "type": "Cash Payment",
                    "settlement_type": "money",
                    "amount": cash_paid,
                    "amount_display": f"₹{cash_paid}",
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),
                    "courier": settlement.get('courier'),  # CRITICAL: Include courier for PDF download
                    "insurance_value": settlement.get('insurance_value'),  # CRITICAL: Include insurance for PDF download
                    "created_by": settlement.get('created_by'),
                    "created_by_name": settlement.get('created_by_name'),
                    "payment_method": settlement.get('payment_method')
                })
            elif settlement['settlement_type'] == 'money_to_fine':
                fine_grams = settlement['amount']
                cash_paid = settlement.get('cash_paid') or 0
                rate = settlement.get('rate_per_gram')
                if not rate and fine_grams:
                    rate = round(cash_paid / fine_grams, 2)

                # Cash is converted into fine, so the fine balance grows.
                total_fine += fine_grams
                total_cash -= cash_paid

                amount_str = f"₹{cash_paid:,.2f} → +{fine_grams:g}g"
                if rate:
                    amount_str += f" @ ₹{rate:g}/g"

                settlement_details.append({
                    "id": settlement['id'],
                    "short_id": f"S-{settlement['id'][-6:]}",  # Short unique ID
                    "date": settlement['settlement_date'],
                    "firm_id": settlement.get('firm_id') or 'NJ',
                    "display_order": settlement.get('display_order'),
                    "type": "Money to Fine",
                    "settlement_type": "money_to_fine",
                    "amount": fine_grams,
                    "rate_per_gram": rate,
                    "cash_paid": cash_paid,
                    "amount_display": amount_str,
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),
                    "courier": settlement.get('courier'),
                    "insurance_value": settlement.get('insurance_value'),
                    "created_by": settlement.get('created_by'),
                    "created_by_name": settlement.get('created_by_name'),
                    "payment_method": settlement.get('payment_method')
                })

        # 🚨 CRITICAL FIX: Get supplier returns and subtract from fine balance
        # IMPORTANT: Only fetch non-deleted returns
        returns_cursor = database.db.supplier_returns.find({
            "$and": [firm_filter, {"supplier_id": supplier_id, "deleted_at": None}]
        }).sort("return_date", -1)
        returns = await returns_cursor.to_list(50000)
        return_details = []

        for return_doc in returns:
            fine_returned = return_doc.get('fine_metal_returned', 0)
            total_fine -= fine_returned

            # Link to original entry
            entry_id = return_doc.get('entry_id')
            item_index = return_doc.get('item_index', 0)

            return_details.append({
                "id": return_doc['id'],
                "short_id": f"RV-{return_doc['id'][-6:]}",  # Short unique ID
                "date": return_doc['return_date'],
                "firm_id": return_doc.get('firm_id') or 'NJ',
                "display_order": return_doc.get('display_order'),
                "type": "Item Returned",
                "amount": fine_returned,
                "amount_display": f"{fine_returned}g (Returned)",
                "reason": return_doc.get('return_reason', 'N/A').replace('_', ' ').title(),
                "notes": return_doc.get('return_notes', ''),
                "courier": return_doc.get('courier', 'N/A'),
                "tracking_number": return_doc.get('tracking_number', 'N/A'),
                "insurance_value": return_doc.get('insurance_value', 0),
                # Link to original entry and item
                "entry_id": entry_id,
                "entry_short_id": f"E-{entry_id[-6:]}" if entry_id else None,
                "item_index": item_index,
                "item_id": f"{entry_id[-6:]}-I{item_index+1}" if entry_id else None,
                "item_description": return_doc.get('item_description'),
                # Return item details
                "purity": return_doc.get('purity', 0),
                "gross_weight": return_doc.get('gross_weight', 0),
                "net_weight": return_doc.get('net_weight', 0),
                # Audit trail
                "created_by": return_doc.get('created_by'),
                "created_by_name": return_doc.get('created_by_name')
            })

        # Remove MongoDB _id from supplier before creating Supplier model
        if '_id' in supplier:
            del supplier['_id']

        # Calculate breakdown for verification
        total_entries_fine = sum(e['entry_fine_total'] for e in entry_details)
        total_entries_cash = sum(e['entry_cash_total'] for e in entry_details)

        total_settlements_fine = sum(
            s['amount'] for s in settlement_details
            if s['settlement_type'] in ['fine_metal', 'rate_cut']
        )
        total_money_to_fine_fine = sum(
            s['amount'] for s in settlement_details if s['settlement_type'] == 'money_to_fine'
        )
        total_settlements_cash = sum(s['amount'] for s in settlement_details if s['settlement_type'] == 'money')
        total_rate_cut_cash = sum(s.get('cash_equivalent', 0) for s in settlement_details if s['settlement_type'] == 'rate_cut')
        total_rate_cut_cash_paid = sum(s.get('cash_paid', 0) for s in settlement_details if s['settlement_type'] == 'rate_cut')
        total_money_to_fine_cash = sum(s.get('cash_paid', 0) for s in settlement_details if s['settlement_type'] == 'money_to_fine')

        total_returns_fine = sum(r['amount'] for r in return_details)

        # Prepare result with calculation breakdown
        result = {
            "supplier": Supplier(**supplier).model_dump(),
            "total_fine_pending": round(total_fine, 3),
            "total_cash_pending": round(total_cash, 2),
            "entries": entry_details,
            "settlements": settlement_details,
            "returns": return_details,
            # 🚨 NEW: Calculation breakdown for verification
            "calculation_breakdown": {
                "fine_calculation": {
                    "total_from_entries": round(total_entries_fine, 3),
                    "total_settled": round(total_settlements_fine, 3),
                    "total_money_to_fine_added": round(total_money_to_fine_fine, 3),
                    "total_returned": round(total_returns_fine, 3),
                    "formula": (
                        f"{total_entries_fine:.3f}g (entries) - {total_settlements_fine:.3f}g (settlements)"
                        f" - {total_returns_fine:.3f}g (returns) + {total_money_to_fine_fine:.3f}g (money to fine)"
                        f" = {total_fine:.3f}g"
                    ),
                    "balance": round(total_fine, 3)
                },
                "cash_calculation": {
                    "total_from_entries": round(total_entries_cash, 2),
                    "total_rate_cut_added": round(total_rate_cut_cash, 2),
                    "total_cash_paid": round(
                        total_settlements_cash + total_rate_cut_cash_paid + total_money_to_fine_cash, 2
                    ),
                    "total_money_to_fine": round(total_money_to_fine_cash, 2),
                    "formula": (
                        f"₹{total_entries_cash:.2f} (entries) + ₹{total_rate_cut_cash:.2f} (rate cuts)"
                        f" - ₹{total_settlements_cash:.2f} (cash payments)"
                        f" - ₹{total_rate_cut_cash_paid:.2f} (rate-cut payments)"
                        f" - ₹{total_money_to_fine_cash:.2f} (money to fine)"
                        f" = ₹{total_cash:.2f}"
                    ),
                    "balance": round(total_cash, 2)
                },
                "counts": {
                    "entries": len(entry_details),
                    "settlements": len(settlement_details),
                    "returns": len(return_details)
                }
            }
        }

        # Cache per-supplier ledger for 1 hour — supplier-specific view changes
        # even less frequently than the global view. Invalidated on any write.
        await set_cached(cache_key, result, ttl=3600)

        return result

    except Exception as e:
        logging.error(f"Error calculating supplier ledger for {supplier_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate supplier ledger. Please contact support if this persists.")


@router.get("/ledger/supplier/{supplier_id}/statement.pdf")
async def supplier_statement_pdf(
    supplier_id: str,
    request: Request,
    from_date: Optional[str] = Query(None, alias="from", description="YYYY-MM-DD inclusive"),
    to_date: Optional[str] = Query(None, alias="to", description="YYYY-MM-DD inclusive"),
    firm_id: str = Query("NJ", description="Verified firm context"),
    _: dict = Depends(require_ledger_access),
):
    """
    Printable supplier gold STATEMENT (passbook) — every gold-in entry and every
    gold-out settlement/return in one chronological list with a running fine
    balance, for reconciling against the supplier's handwritten diary.

    Read-only. Mirrors the same fine-balance maths as GET /ledger/supplier/{id}
    (fine = entries.fine_payable − settlements(fine_metal+rate_cut+money_to_fine) − returns)
    so the closing balance matches the dashboard. Optional ?from=&to= (YYYY-MM-DD)
    narrows the period; transactions before `from` roll into the opening balance.
    """
    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    if '_id' in supplier:
        del supplier['_id']

    def _f(x):
        """Safe float — bad/None/non-numeric field never 500s the statement."""
        try:
            return float(x or 0)
        except (TypeError, ValueError):
            return 0.0

    # each txn: {date, ref, particulars, purity, gross, net, fine_in, fine_out, cash_delta}
    txns = []

    # Gold IN — jewellery entries (one row per entry, items aggregated)
    entries = await database.db.jewellery_entries.find({
        "$and": [firm_filter, {"items.supplier_id": supplier_id, "status": {"$ne": "deleted"}}]
    }).to_list(50000)
    for e in entries:
        items = [it for it in e.get("items", []) if it.get("supplier_id") == supplier_id]
        if not items:
            continue
        gross = sum(_f(it.get("gross_weight")) for it in items)
        net = sum(_f(it.get("net_weight")) for it in items)
        fine = sum(_f(it.get("fine_payable")) for it in items)
        cash_in = sum(_f(it.get("extra_charges")) for it in items)
        purities = {str(it.get("purity")) for it in items if it.get("purity") not in (None, "", 0, "0")}
        purity = next(iter(purities)) if len(purities) == 1 else ("Mixed" if purities else "")
        descs = [str(it.get("item_description") or it.get("item_type") or "Item") for it in items]
        particulars = "; ".join(descs[:3]) + (f" +{len(descs) - 3} more" if len(descs) > 3 else "")
        txns.append({"date": str(e.get("entry_date") or e.get("created_at") or ""),
                     "ref": f"E-{e['id'][-6:]}", "particulars": particulars or "Gold received",
                     "purity": purity, "gross": gross, "net": net, "fine_in": fine, "fine_out": 0.0,
                     "cash_delta": cash_in})

    # Gold OUT — settlements
    setts = await database.db.settlements.find({
        "$and": [firm_filter, {"supplier_id": supplier_id, "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}]
    }).to_list(50000)
    for s in setts:
        st = s.get("settlement_type")
        d = str(s.get("settlement_date") or s.get("created_at") or "")
        if st in ("fine_metal", "rate_cut"):
            amt = _f(s.get("amount"))
            cdelta = 0.0
            if st == "rate_cut":
                rate = _f(s.get("rate_per_gram"))
                cdelta = amt * rate - _f(s.get("cash_paid"))
                part = f"Rate-cut {amt:g}g @ Rs.{rate:g}/g"
            else:
                part = "Fine metal settled"
            txns.append({"date": d, "ref": f"S-{s['id'][-6:]}", "particulars": part,
                         "purity": "", "gross": 0.0, "net": 0.0, "fine_in": 0.0, "fine_out": amt,
                         "cash_delta": cdelta})
        elif st == "money_to_fine":
            amt = _f(s.get("amount"))
            cash = _f(s.get("cash_paid"))
            rate = _f(s.get("rate_per_gram"))
            rate_txt = f" @ Rs.{rate:g}/g" if rate else ""
            txns.append({"date": d, "ref": f"S-{s['id'][-6:]}",
                         "particulars": f"Money converted to fine Rs.{cash:,.2f} -> +{amt:g}g{rate_txt}",
                         "purity": "", "gross": 0.0, "net": 0.0, "fine_in": amt, "fine_out": 0.0,
                         "cash_delta": -cash})
        elif st == "money":
            cash = _f(s.get("cash_paid")) or _f(s.get("amount"))
            txns.append({"date": d, "ref": f"S-{s['id'][-6:]}", "particulars": f"Cash payment Rs.{cash:,.2f}",
                         "purity": "", "gross": 0.0, "net": 0.0, "fine_in": 0.0, "fine_out": 0.0,
                         "cash_delta": -cash})

    # Gold OUT — supplier returns (fine returned)
    rets = await database.db.supplier_returns.find({
        "$and": [firm_filter, {"supplier_id": supplier_id, "deleted_at": None}]
    }).to_list(50000)
    for r in rets:
        fr = _f(r.get("fine_metal_returned"))
        reason = str(r.get("return_reason", "") or "").replace("_", " ")
        txns.append({"date": str(r.get("return_date") or r.get("created_at") or ""),
                     "ref": f"RV-{r['id'][-6:]}", "particulars": f"Item returned ({reason})".strip(),
                     "purity": str(r.get("purity", "") or ""), "gross": _f(r.get("gross_weight")),
                     "net": _f(r.get("net_weight")), "fine_in": 0.0, "fine_out": fr, "cash_delta": 0.0})

    # Chronological (ISO date strings sort lexically)
    txns.sort(key=lambda t: t["date"])

    def _bucket(dstr):
        day = (dstr or "")[:10]
        if not day:
            return "in"  # undated record → show it, never silently fold into opening
        if from_date and day < from_date:
            return "before"
        if to_date and day > to_date:
            return "after"
        return "in"

    opening = round(sum((t["fine_in"] - t["fine_out"]) for t in txns if _bucket(t["date"]) == "before"), 3)
    running = opening
    shown, total_in, total_out, cin, cout, cash_pending = [], 0.0, 0.0, 0, 0, 0.0
    for t in txns:
        if _bucket(t["date"]) != "in":
            continue
        running = round(running + t["fine_in"] - t["fine_out"], 3)
        cash_pending += t.get("cash_delta", 0.0)  # cash respects the same date filter as fine
        total_in += t["fine_in"]
        total_out += t["fine_out"]
        if t["fine_in"] > 0:
            cin += 1
        if t["fine_out"] > 0:
            cout += 1
        day = (t["date"] or "")[:10]
        try:
            disp = datetime.strptime(day, "%Y-%m-%d").strftime("%d/%m/%Y")
        except Exception:
            disp = day
        shown.append({**t, "date": disp, "balance": running})

    summary = {"opening": opening, "closing": running, "total_in": round(total_in, 3),
               "total_out": round(total_out, 3), "count_in": cin, "count_out": cout,
               "cash_pending": round(cash_pending, 2)}
    if from_date or to_date:
        label = f"{from_date or 'start'} to {to_date or 'today'}"
    else:
        label = "All time"

    try:
        pdf_bytes = await run_in_threadpool(
            generate_supplier_statement_pdf, supplier, shown, summary, {"label": label}
        )
    except Exception as ex:
        logging.error(f"Supplier statement PDF failed for {supplier_id}: {ex}")
        raise HTTPException(status_code=500, detail="Failed to generate statement PDF.")

    safe_name = "".join(c for c in str(supplier.get("name", "supplier")) if c.isalnum() or c in " -_").strip().replace(" ", "_") or "supplier"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename=statement_{safe_name}.pdf"},
    )


# ─────────────────────────────────────────────────────────────────────────────
# Manual ledger ordering
# ─────────────────────────────────────────────────────────────────────────────

# column -> the collections that make up that visual column.
# "settled_out" is ONE column backed by TWO collections, so a single reorder
# request can order the combined list the user actually sees.
_ORDER_COLLECTIONS = {
    "entries": ("jewellery_entries",),
    "settlements": ("settlements",),
    "returns": ("supplier_returns",),
    "settled_out": ("settlements", "supplier_returns"),
}


class LedgerOrderUpdate(PydanticModel):
    """Reorder one ledger column, or clear its manual order.

    `clear` exists because rewriting display_order in date order is NOT the same
    as having no manual order: the client treats "any row has display_order" as
    "this column is manual", so a rewrite left the column permanently pinned to
    manual mode after the user asked to reset it.
    """
    column: str
    ordered_ids: List[str] = PydanticField(default_factory=list, max_length=5000)
    clear: bool = False

    @field_validator("column")
    @classmethod
    def _check_column(cls, v: str) -> str:
        if v not in _ORDER_COLLECTIONS:
            raise ValueError(f"column must be one of {sorted(_ORDER_COLLECTIONS)}")
        return v

    @model_validator(mode="after")
    def _ids_or_clear(self):
        if self.clear and self.ordered_ids:
            raise ValueError("clear and ordered_ids are mutually exclusive")
        if not self.clear and not self.ordered_ids:
            raise ValueError("ordered_ids is required unless clear is true")
        return self


@router.patch("/ledger/supplier/{supplier_id}/order")
async def update_ledger_order(
    supplier_id: str,
    payload: LedgerOrderUpdate,
    request: Request,
    firm_id: str = Query("NJ", description="Verified firm context"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
    _: dict = Depends(require_ledger_access),
):
    """
    Persist a manual row order for one column of one supplier's ledger.

    Rules:
    - The submitted id set must equal the rows the ledger would show for that
      column and supplier. A stale client cannot silently drop or invent rows.
    - Only `display_order` is written. Amounts, dates and balances are untouched.
    - The per-supplier ledger cache is invalidated, otherwise the saved order
      would not appear for up to an hour.
    """
    from pymongo import UpdateOne

    firm_id = firm_id if isinstance(firm_id, str) else "NJ"
    verified_firm_id = verify_firm_access(firm_id, request)
    firm_filter = firm_scope_filter(verified_firm_id)

    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    projection = {"id": 1, "_id": 0}
    id_to_collection = {}

    for collection_name in _ORDER_COLLECTIONS[payload.column]:
        if collection_name == "jewellery_entries":
            query = {
                "$and": [
                    firm_filter,
                    {"items.supplier_id": supplier_id},
                    {"status": {"$ne": "deleted"}},
                ]
            }
        else:
            query = {
                "$and": [
                    firm_filter,
                    {"supplier_id": supplier_id},
                    {"deleted_at": None},
                ]
            }

        rows = await database.db[collection_name].find(query, projection).to_list(50000)
        for row in rows:
            if row.get("id"):
                id_to_collection[row["id"]] = collection_name

    current_ids = list(id_to_collection.keys())

    if payload.clear:
        cleared = 0
        for collection_name, ids in _group_ids_by_collection(id_to_collection).items():
            if not ids:
                continue
            result = await database.db[collection_name].update_many(
                {"id": {"$in": ids}, **firm_filter},
                {"$unset": {"display_order": ""}},
            )
            cleared += getattr(result, "modified_count", 0)

        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache(f"ledger:supplier:{supplier_id}:{verified_firm_id}")
        await invalidate_cache("ledger:*")

        await create_audit_log(
            action="ledger_order_cleared",
            resource_type="supplier_ledger",
            resource_id=supplier_id,
            user=current_user,
            details={
                "column": payload.column,
                "rows": len(current_ids),
                "supplier_name": supplier.get("name"),
                "firm_id": verified_firm_id,
            },
            ip_address=_safe_remote_address(request),
            firm_id=verified_firm_id,
        )

        return {
            "supplier_id": supplier_id,
            "column": payload.column,
            "cleared": True,
            "updated": cleared,
        }

    if set(current_ids) != set(payload.ordered_ids):
        missing = sorted(set(current_ids) - set(payload.ordered_ids))[:5]
        extra = sorted(set(payload.ordered_ids) - set(current_ids))[:5]
        raise HTTPException(
            status_code=409,
            detail=(
                "This ledger changed since it was loaded. Refresh before reordering. "
                f"Missing from request: {missing}. Not in this ledger: {extra}."
            ),
        )

    if len(set(payload.ordered_ids)) != len(payload.ordered_ids):
        raise HTTPException(status_code=400, detail="ordered_ids contains duplicates")

    # Group the writes per collection. Index is global across the combined
    # column, so settlements and returns interleave correctly when merged.
    operations = {}
    for index, row_id in enumerate(payload.ordered_ids):
        collection_name = id_to_collection[row_id]
        operations.setdefault(collection_name, []).append(
            UpdateOne(
                {"id": row_id, **firm_filter},
                {"$set": {"display_order": index}},
            )
        )

    updated = 0
    for collection_name, ops in operations.items():
        if ops:
            await database.db[collection_name].bulk_write(ops, ordered=False)
            updated += len(ops)

    await invalidate_cache(f"ledger:supplier:{supplier_id}")
    await invalidate_cache(f"ledger:supplier:{supplier_id}:{verified_firm_id}")
    await invalidate_cache("ledger:*")

    await create_audit_log(
        action="ledger_reordered",
        resource_type="supplier_ledger",
        resource_id=supplier_id,
        user=current_user,
        details={
            "column": payload.column,
            "rows": len(payload.ordered_ids),
            "supplier_name": supplier.get("name"),
            "firm_id": verified_firm_id,
        },
        ip_address=_safe_remote_address(request),
        firm_id=verified_firm_id,
    )

    return {
        "supplier_id": supplier_id,
        "column": payload.column,
        "ordered_ids": payload.ordered_ids,
        "updated": updated,
    }


def _group_ids_by_collection(id_to_collection):
    grouped = {}
    for row_id, collection_name in id_to_collection.items():
        grouped.setdefault(collection_name, []).append(row_id)
    return grouped
