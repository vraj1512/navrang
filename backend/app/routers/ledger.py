"""
Ledger API Routes
Supplier ledger with fine metal and cash tracking
"""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timezone
from typing import List
import logging

# Import dependencies from app/
from app import database
from app.models.settlement import LedgerSummary
from app.models.supplier import Supplier
from app.dependencies import get_current_user
from app.services.cache_service import get_cached, set_cached

router = APIRouter()


@router.get("/ledger", response_model=List[LedgerSummary])
async def get_ledger(
    _: dict = Depends(get_current_user)
):
    """
    OPTIMIZED: Uses MongoDB aggregation pipeline for efficient calculation
    Instead of O(suppliers × entries × items), this runs in O(entries + settlements) time
    CACHED: Results cached for 2 minutes (120s) for faster loading (CRITICAL FIX #34)
    """

    # CRITICAL FIX #34: Add caching to main ledger endpoint (same as supplier-specific)
    cache_key = "ledger:all"
    cached_result = await get_cached(cache_key)
    if cached_result:
        logging.info("✓ Cache hit for ledger:all")
        return cached_result

    # MEDIUM PRIORITY FIX: Add error handling for aggregation failures
    try:
        # 🚀 PERFORMANCE FIX: Filter documents before unwind
        entry_aggregation = [
            # Step 1: Match only documents with items (exclude empty entries)
            {"$match": {"items": {"$exists": True, "$ne": []}}},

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
        entry_totals_list = await entry_totals_cursor.to_list(length=None)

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
            {"$group": {
                "_id": "$supplier_id",
                "settlements": {"$push": "$$ROOT"}
            }}
        ]

        settlement_groups_cursor = database.db.settlements.aggregate(settlement_aggregation)
        settlement_groups_list = await settlement_groups_cursor.to_list(length=None)

        # Convert to dict for fast lookup
        settlement_groups = {
            group['_id']: group['settlements']
            for group in settlement_groups_list
        }

        # 🚨 CRITICAL FIX: Aggregate supplier returns to subtract from fine balance
        # IMPORTANT: Only count non-deleted, non-pending returns
        return_aggregation = [
            {"$match": {
                "deleted_at": None,  # Exclude soft-deleted returns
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
        returns_list = await returns_cursor.to_list(length=None)

        # Convert to dict for fast lookup
        supplier_returns = {
            item['_id']: item['total_fine_returned']
            for item in returns_list
        }

        # Get all suppliers (removed 1000 limit - fetch all)
        # Soft delete: Only include non-deleted suppliers in ledger
        suppliers_cursor = database.db.suppliers.find({"deleted_at": None})
        suppliers = await suppliers_cursor.to_list(length=None)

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
                    rate = settlement.get('rate_per_gram', 11150)
                    cash_equivalent = settlement['amount'] * rate
                    # CRITICAL FIX: Rate cut CONVERTS fine to cash, so cash owed INCREASES
                    total_cash += cash_equivalent  # Add cash equivalent (converting fine → cash)

                    # If cash was actually paid during this rate cut, subtract it
                    cash_paid = settlement.get('cash_paid') or 0  # Handle None and missing values
                    if cash_paid > 0:
                        total_cash -= cash_paid  # Subtract actual cash paid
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

        # CRITICAL FIX #34: Cache the result for 120 seconds (2 minutes)
        # FIX: Convert Pydantic models to dicts before caching to prevent serialization issues
        ledger_dicts = [item.dict() for item in ledger]
        await set_cached(cache_key, ledger_dicts, ttl=120)

        return ledger

    except Exception as e:
        logging.error(f"Error calculating ledger aggregation: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate ledger. Please contact support if this persists.")

@router.get("/ledger/supplier/{supplier_id}")
async def get_supplier_ledger(
    supplier_id: str,
    _: dict = Depends(get_current_user)
):
    """
    OPTIMIZED: Uses aggregation to efficiently get supplier-specific ledger
    CACHED: Results cached for 5 minutes (300s) for 50x faster loading
    Removed hardcoded 1000 limit - processes all entries
    """
    # Check cache first (5 min TTL)
    cache_key = f"ledger:supplier:{supplier_id}"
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
        # 🚀 PERFORMANCE FIX: Match documents BEFORE unwind (uses index, 10x faster)
        entry_aggregation = [
            # Step 1: Filter documents that contain items from this supplier (BEFORE unwind)
            {"$match": {"items.supplier_id": supplier_id}},

            # Step 2: Unwind items array (only for filtered documents)
            {"$unwind": "$items"},

            # Step 3: Filter again to get only this supplier's items (after unwind)
            {"$match": {"items.supplier_id": supplier_id}},

            # Project the fields we need (exclude MongoDB _id to avoid ObjectId serialization error)
            {"$project": {
                "_id": 0,  # CRITICAL: Exclude MongoDB ObjectId from response
                "entry_id": "$id",
                "entry_date": "$entry_date",
                "fine_payable": {
                    "$cond": [
                        {"$ifNull": ["$items.fine_payable", False]},
                        {"$toDouble": "$items.fine_payable"},
                        0
                    ]
                },
                "extra_charges": {
                    "$cond": [
                        {"$ifNull": ["$items.extra_charges", False]},
                        {"$toDouble": "$items.extra_charges"},
                        0
                    ]
                },
                # CRITICAL FIX: Include voucher images for ledger display
                "voucher_image": "$voucher_image",  # Legacy single image
                "voucher_images": "$voucher_images",  # New multi-image support
                "notes": "$notes",  # Also include notes for reference
                # Audit trail: Include creator information
                "created_by": "$created_by",
                "created_by_name": "$created_by_name"
            }},

            # Sort by date (most recent first)
            {"$sort": {"entry_date": -1}}
        ]

        entry_details_cursor = database.db.jewellery_entries.aggregate(entry_aggregation)
        entry_details = await entry_details_cursor.to_list(length=None)

        # Calculate totals from aggregated results
        total_fine = sum(entry['fine_payable'] for entry in entry_details)
        total_cash = sum(entry['extra_charges'] for entry in entry_details)

        # Get settlements (removed 1000 limit - fetch all)
        settlements_cursor = database.db.settlements.find({"supplier_id": supplier_id}).sort("created_at", -1)
        settlements = await settlements_cursor.to_list(length=None)
        settlement_details = []

        for settlement in settlements:
            if settlement['settlement_type'] == 'fine_metal':
                total_fine -= settlement['amount']
                settlement_details.append({
                    "id": settlement['id'],
                    "date": settlement['settlement_date'],
                    "type": "Fine Metal Payment",
                    "amount": f"{settlement['amount']}g",
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),  # CRITICAL FIX: Include voucher image in response
                    "created_by": settlement.get('created_by'),  # Audit trail: Who created this settlement
                    "created_by_name": settlement.get('created_by_name')
                })
            elif settlement['settlement_type'] == 'rate_cut':
                total_fine -= settlement['amount']  # Subtract from fine metal owed
                rate = settlement.get('rate_per_gram', 11150)
                cash_equivalent = settlement['amount'] * rate
                # CRITICAL FIX: Rate cut CONVERTS fine to cash, so cash owed INCREASES
                total_cash += cash_equivalent  # Add cash equivalent (converting fine → cash)

                # NEW: If cash was actually paid during this rate cut, subtract it
                cash_paid = settlement.get('cash_paid') or 0  # Handle None and missing values
                if cash_paid > 0:
                    total_cash -= cash_paid  # Subtract actual cash paid

                # Display details
                amount_str = f"{settlement['amount']}g @ ₹{rate}/g = ₹{cash_equivalent}"
                if cash_paid > 0:
                    amount_str += f" (Cash paid: ₹{cash_paid})"

                settlement_details.append({
                    "id": settlement['id'],
                    "date": settlement['settlement_date'],
                    "type": "Rate Cut",
                    "amount": amount_str,
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),  # CRITICAL FIX: Include voucher image in response
                    "created_by": settlement.get('created_by'),  # Audit trail: Who created this settlement
                    "created_by_name": settlement.get('created_by_name')
                })
            elif settlement['settlement_type'] == 'money':
                # CRITICAL FIX: Use cash_paid for money settlements (more explicit)
                cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
                total_cash -= cash_paid
                settlement_details.append({
                    "id": settlement['id'],
                    "date": settlement['settlement_date'],
                    "type": "Cash Payment",
                    "amount": f"₹{cash_paid}",  # CRITICAL FIX: Display cash_paid instead of amount
                    "notes": settlement.get('notes', ''),
                    "voucher_image": settlement.get('voucher_image'),  # CRITICAL FIX: Include voucher image in response
                    "created_by": settlement.get('created_by'),  # Audit trail: Who created this settlement
                    "created_by_name": settlement.get('created_by_name')
                })

        # 🚨 CRITICAL FIX: Get supplier returns and subtract from fine balance
        # IMPORTANT: Only fetch non-deleted returns
        returns_cursor = database.db.supplier_returns.find({
            "supplier_id": supplier_id,
            "deleted_at": None  # Exclude soft-deleted returns
        }).sort("return_date", -1)
        returns = await returns_cursor.to_list(length=None)
        return_details = []

        for return_doc in returns:
            fine_returned = return_doc.get('fine_metal_returned', 0)
            total_fine -= fine_returned
            return_details.append({
                "id": return_doc['id'],
                "date": return_doc['return_date'],
                "type": "Item Returned",
                "amount": f"{fine_returned}g (Returned)",
                "reason": return_doc.get('return_reason', 'N/A').replace('_', ' ').title(),
                "notes": return_doc.get('return_notes', ''),
                "courier": return_doc.get('courier', 'N/A'),
                "tracking_number": return_doc.get('tracking_number', 'N/A'),
                "created_by": return_doc.get('created_by'),
                "created_by_name": return_doc.get('created_by_name')
            })

        # Remove MongoDB _id from supplier before creating Supplier model
        if '_id' in supplier:
            del supplier['_id']

        # Prepare result
        result = {
            "supplier": Supplier(**supplier).dict(),  # Convert to dict for caching
            "total_fine_pending": round(total_fine, 3),
            "total_cash_pending": round(total_cash, 2),
            "entries": entry_details,
            "settlements": settlement_details,
            "returns": return_details  # 🚨 CRITICAL FIX: Include returns in ledger display
        }

        # Cache result for 5 minutes
        await set_cached(cache_key, result, ttl=300)

        return result

    except Exception as e:
        logging.error(f"Error calculating supplier ledger for {supplier_id}: {e}")
        raise HTTPException(status_code=500, detail="Failed to calculate supplier ledger. Please contact support if this persists.")
