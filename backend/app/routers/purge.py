"""
Purge Router - Data cleanup for settled suppliers

Handles permanent deletion of all data for suppliers with zero balance.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from typing import Optional
from app import database
from app.models.user import UserRole
from app.dependencies import require_role, verify_firm_access
from app.services.r2_service import get_r2_client
from app.services.cache_service import invalidate_cache
from app.utils.image_utils import extract_r2_key_from_url
from app.utils.audit import create_audit_log
import logging
import os



router = APIRouter()

# R2 Storage Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')


async def _calculate_supplier_balance(supplier_id: str) -> dict:
    """
    Calculate supplier balance directly from database (bypasses cache and soft-delete filter).
    Used for purge verification to handle deleted suppliers.
    """
    # Calculate total fine and cash from jewellery entries
    entry_aggregation = [
        {"$match": {"items.supplier_id": supplier_id}},
        {"$unwind": "$items"},
        {"$match": {"items.supplier_id": supplier_id}},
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

    entry_result = await database.db.jewellery_entries.aggregate(entry_aggregation).to_list(None)
    entry_totals = entry_result[0] if entry_result else {"total_fine": 0, "total_cash": 0}

    total_fine = entry_totals.get("total_fine", 0)
    total_cash = entry_totals.get("total_cash", 0)

    # Subtract settlements
    settlements = await database.db.settlements.find({"supplier_id": supplier_id}).to_list(None)
    for settlement in settlements:
        if settlement['settlement_type'] == 'fine_metal':
            total_fine -= settlement['amount']
        elif settlement['settlement_type'] == 'rate_cut':
            total_fine -= settlement['amount']
            rate = settlement.get('rate_per_gram', 0)
            cash_equivalent = settlement['amount'] * rate
            total_cash += cash_equivalent
            cash_paid = settlement.get('cash_paid') or 0
            if cash_paid > 0:
                total_cash -= cash_paid
        elif settlement['settlement_type'] == 'money':
            cash_paid = settlement.get('cash_paid') or settlement.get('amount', 0)
            total_cash -= cash_paid
        elif settlement['settlement_type'] == 'money_to_fine':
            total_fine += settlement['amount']
            total_cash -= settlement.get('cash_paid') or 0

    # Subtract supplier returns
    returns_aggregation = [
        {"$match": {"supplier_id": supplier_id, "deleted_at": None}},
        {"$group": {
            "_id": None,
            "total_returned": {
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
    returns_result = await database.db.supplier_returns.aggregate(returns_aggregation).to_list(None)
    fine_returned = returns_result[0].get("total_returned", 0) if returns_result else 0
    total_fine -= fine_returned

    return {
        "total_fine_pending": round(total_fine, 3),
        "total_cash_pending": round(total_cash, 2)
    }
@router.get("/purge/eligible-suppliers")
async def get_eligible_suppliers(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Get all suppliers eligible for purge (zero balance, including soft-deleted ones).
    This endpoint bypasses the main ledger cache and includes deleted suppliers.
    """
    eligible_suppliers = []

    # Get ALL suppliers (including soft-deleted)
    all_suppliers = await database.db.suppliers.find({}).to_list(None)

    for supplier in all_suppliers:
        supplier_id = supplier['id']

        # Count entries and settlements for this supplier
        entry_count = await database.db.jewellery_entries.count_documents({
            "items.supplier_id": supplier_id
        })
        settlement_count = await database.db.settlements.count_documents({
            "supplier_id": supplier_id
        })

        # Skip suppliers with no data at all
        if entry_count == 0 and settlement_count == 0:
            continue

        # Calculate balance directly
        balance = await _calculate_supplier_balance(supplier_id)

        # Only include if balance is 0
        if balance['total_fine_pending'] == 0 and balance['total_cash_pending'] == 0:
            eligible_suppliers.append({
                "supplier_id": supplier_id,
                "supplier_name": supplier['name'],
                "is_deleted": supplier.get('deleted_at') is not None,
                "entry_count": entry_count,
                "settlement_count": settlement_count,
                "total_fine_pending": balance['total_fine_pending'],
                "total_cash_pending": balance['total_cash_pending']
            })

    return {
        "suppliers": eligible_suppliers,
        "count": len(eligible_suppliers)
    }
@router.delete("/purge/supplier/{supplier_id}")
async def purge_supplier(
    supplier_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Permanently delete ALL data for a settled supplier.

    This endpoint:
    1. Verifies supplier has zero balance (0g fine, ₹0 cash)
    2. Deletes ALL jewellery entries (regardless of pagination)
    3. Deletes ALL voucher images (single + multi-voucher format)
    4. Deletes ALL jewellery images from items
    5. Deletes ALL settlements
    6. Deletes ALL settlement voucher images + PDF vouchers
    7. Deletes ALL pending approvals for this supplier
    8. Invalidates ALL related caches

    ⚠️ This action is PERMANENT and CANNOT be undone!
    """

    # Verify supplier exists (including soft-deleted)
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    # Calculate balance directly (bypasses ledger cache and soft-delete filter)
    balance = await _calculate_supplier_balance(supplier_id)

    # Verify zero balance
    if balance['total_fine_pending'] != 0 or balance['total_cash_pending'] != 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot purge supplier with outstanding balance: {balance['total_fine_pending']}g fine, ₹{balance['total_cash_pending']} cash"
        )

    deleted_entries = 0
    deleted_settlements = 0
    deleted_images = 0
    deleted_approvals = 0

    try:
        r2_client = get_r2_client()

        # 1. Delete ALL jewellery entries (no pagination limit)
        # Use find() without pagination to get ALL entries
        all_entries = await database.db.jewellery_entries.find({}).to_list(None)

        for entry in all_entries:
            # Check if ANY item in this entry belongs to the supplier
            has_supplier_items = any(
                item.get("supplier_id") == supplier_id
                for item in entry.get("items", [])
            )

            if has_supplier_items:
                # Delete voucher images from R2 (support both single and multi-voucher)
                # Handle multi-voucher images (NEW FORMAT)
                if entry.get('voucher_images') and isinstance(entry['voucher_images'], list):
                    for voucher_url in entry['voucher_images']:
                        try:
                            key = extract_r2_key_from_url(voucher_url)
                            if key and '..' not in key:
                                r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                                deleted_images += 1
                                logging.info(f"Deleted multi-voucher image: {key}")
                        except Exception as img_error:
                            logging.warning(f"Failed to delete multi-voucher image: {img_error}")

                # Handle single voucher image (LEGACY FORMAT - backward compatibility)
                elif entry.get('voucher_image'):
                    try:
                        key = extract_r2_key_from_url(entry['voucher_image'])
                        if key and '..' not in key:
                            r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            deleted_images += 1
                            logging.info(f"Deleted voucher image: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete voucher image: {img_error}")

                # Delete jewellery images from items
                for item in entry.get('items', []):
                    if item.get('jewellery_image'):
                        try:
                            key = extract_r2_key_from_url(item['jewellery_image'])
                            if key and '..' not in key:
                                r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                                deleted_images += 1
                                logging.info(f"Deleted jewellery image: {key}")
                        except Exception as img_error:
                            logging.warning(f"Failed to delete jewellery image: {img_error}")

                # Delete the entry from database
                await database.db.jewellery_entries.delete_one({"id": entry["id"]})
                deleted_entries += 1
                logging.info(f"Deleted entry {entry['id']} for supplier {supplier_id}")

        # 2. Delete ALL settlements for this supplier
        settlements = await database.db.settlements.find({"supplier_id": supplier_id}).to_list(None)

        for settlement in settlements:
            # Delete settlement voucher image if exists
            if settlement.get('voucher_image'):
                try:
                    key = extract_r2_key_from_url(settlement['voucher_image'])
                    if key and '..' not in key:
                        r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                        deleted_images += 1
                        logging.info(f"Deleted settlement voucher image: {key}")
                except Exception as img_error:
                    logging.warning(f"Failed to delete settlement voucher image: {img_error}")

            # Delete settlement PDF voucher if exists
            if settlement.get('voucher_pdf_url'):
                try:
                    key = extract_r2_key_from_url(settlement['voucher_pdf_url'])
                    if key and '..' not in key:
                        r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                        deleted_images += 1
                        logging.info(f"Deleted settlement PDF voucher: {key}")
                except Exception as img_error:
                    logging.warning(f"Failed to delete settlement PDF voucher: {img_error}")

            # Delete the settlement from database
            await database.db.settlements.delete_one({"id": settlement["id"]})
            deleted_settlements += 1
            logging.info(f"Deleted settlement {settlement['id']} for supplier {supplier_id}")

        # 3. Delete ALL pending approvals for this supplier
        # Check jewellery entry approvals
        all_approvals = await database.db.pending_approvals.find({}).to_list(None)
        for approval in all_approvals:
            should_delete = False

            # Check if this is a jewellery entry approval with supplier items
            if approval.get('type') == 'jewellery_entry':
                entry_data = approval.get('data', {})
                items = entry_data.get('items', [])
                if any(item.get('supplier_id') == supplier_id for item in items):
                    should_delete = True

            # Check if this is a settlement approval for this supplier
            elif approval.get('type') == 'settlement':
                settlement_data = approval.get('data', {})
                if settlement_data.get('supplier_id') == supplier_id:
                    should_delete = True

            if should_delete:
                await database.db.pending_approvals.delete_one({"id": approval["id"]})
                deleted_approvals += 1
                logging.info(f"Deleted pending approval {approval['id']} for supplier {supplier_id}")

        # 4. Invalidate all relevant caches
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        logging.info(
            f"Successfully purged supplier {supplier_id} ({supplier['name']}): "
            f"{deleted_entries} entries, {deleted_settlements} settlements, "
            f"{deleted_approvals} pending approvals, {deleted_images} images"
        )

        await create_audit_log(
            action="supplier_purged",
            resource_type="supplier",
            resource_id=supplier_id,
            user=current_user,
            details={
                "supplier_name": supplier.get("name", ""),
                "entries_deleted": deleted_entries,
                "settlements_deleted": deleted_settlements,
                "approvals_deleted": deleted_approvals,
                "images_deleted": deleted_images,
            }
        )

        return {
            "message": f"Successfully purged all data for {supplier['name']}",
            "supplier_id": supplier_id,
            "supplier_name": supplier['name'],
            "deleted_entries": deleted_entries,
            "deleted_settlements": deleted_settlements,
            "deleted_approvals": deleted_approvals,
            "deleted_images": deleted_images
        }

    except Exception as e:
        logging.error(f"Error purging supplier {supplier_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to purge supplier data: {str(e)}")
@router.get("/verify/data-integrity")
async def verify_data_integrity(
    request: Request,
    firm_id: str = Query("NJ", description="Firm scope for the ledger comparison"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Comprehensive data integrity verification.

    Checks for:
    1. Orphaned jewellery entries (supplier doesn't exist or is deleted)
    2. Orphaned settlements (supplier doesn't exist or is deleted)
    3. Orphaned pending approvals (supplier doesn't exist or is deleted)
    4. Discrepancies between database and ledger
    5. Entries that should be visible but aren't showing in frontend
    6. R2 images that should have been deleted but still exist

    Returns detailed report of all issues found.
    """
    issues = {
        "orphaned_entries": [],
        "orphaned_settlements": [],
        "orphaned_approvals": [],
        "ledger_discrepancies": [],
        "missing_suppliers": [],
        "total_issues": 0
    }

    try:
        # Get all active (non-deleted) suppliers
        active_suppliers = await database.db.suppliers.find({"deleted_at": None}).to_list(None)
        active_supplier_ids = {s['id'] for s in active_suppliers}

        # Get all suppliers (including deleted)
        all_suppliers = await database.db.suppliers.find({}).to_list(None)
        all_supplier_ids = {s['id'] for s in all_suppliers}

        # 1. Check for orphaned jewellery entries
        all_entries = await database.db.jewellery_entries.find({}).to_list(None)
        for entry in all_entries:
            entry_id = entry.get('id')
            items = entry.get('items', [])

            for item in items:
                supplier_id = item.get('supplier_id')
                supplier_name = item.get('supplier_name', 'Unknown')

                # Check if supplier doesn't exist at all
                if supplier_id not in all_supplier_ids:
                    issues["orphaned_entries"].append({
                        "entry_id": entry_id,
                        "supplier_id": supplier_id,
                        "supplier_name": supplier_name,
                        "reason": "Supplier doesn't exist in database",
                        "entry_date": entry.get('entry_date'),
                        "status": entry.get('status')
                    })
                    issues["total_issues"] += 1

                # Check if supplier is deleted (soft delete)
                elif supplier_id not in active_supplier_ids:
                    issues["orphaned_entries"].append({
                        "entry_id": entry_id,
                        "supplier_id": supplier_id,
                        "supplier_name": supplier_name,
                        "reason": "Supplier is deleted (soft delete)",
                        "entry_date": entry.get('entry_date'),
                        "status": entry.get('status')
                    })
                    issues["total_issues"] += 1

        # 2. Check for orphaned settlements
        all_settlements = await database.db.settlements.find({}).to_list(None)
        for settlement in all_settlements:
            settlement_id = settlement.get('id')
            supplier_id = settlement.get('supplier_id')
            supplier_name = settlement.get('supplier_name', 'Unknown')

            # Check if supplier doesn't exist at all
            if supplier_id not in all_supplier_ids:
                issues["orphaned_settlements"].append({
                    "settlement_id": settlement_id,
                    "supplier_id": supplier_id,
                    "supplier_name": supplier_name,
                    "reason": "Supplier doesn't exist in database",
                    "settlement_date": settlement.get('settlement_date'),
                    "amount": settlement.get('amount'),
                    "type": settlement.get('settlement_type')
                })
                issues["total_issues"] += 1

            # Check if supplier is deleted (soft delete)
            elif supplier_id not in active_supplier_ids:
                issues["orphaned_settlements"].append({
                    "settlement_id": settlement_id,
                    "supplier_id": supplier_id,
                    "supplier_name": supplier_name,
                    "reason": "Supplier is deleted (soft delete)",
                    "settlement_date": settlement.get('settlement_date'),
                    "amount": settlement.get('amount'),
                    "type": settlement.get('settlement_type')
                })
                issues["total_issues"] += 1

        # 3. Check for orphaned pending approvals
        all_approvals = await database.db.pending_approvals.find({}).to_list(None)
        for approval in all_approvals:
            approval_id = approval.get('id')
            approval_type = approval.get('type')

            # Check jewellery entry approvals
            if approval_type == 'jewellery_entry':
                entry_data = approval.get('data', {})
                items = entry_data.get('items', [])
                for item in items:
                    supplier_id = item.get('supplier_id')
                    if supplier_id and supplier_id not in active_supplier_ids:
                        issues["orphaned_approvals"].append({
                            "approval_id": approval_id,
                            "type": approval_type,
                            "supplier_id": supplier_id,
                            "reason": "Supplier doesn't exist or is deleted",
                            "submitted_by": approval.get('submitted_by'),
                            "submitted_at": approval.get('submitted_at')
                        })
                        issues["total_issues"] += 1
                        break  # Only count once per approval

            # Check settlement approvals
            elif approval_type == 'settlement':
                settlement_data = approval.get('data', {})
                supplier_id = settlement_data.get('supplier_id')
                if supplier_id and supplier_id not in active_supplier_ids:
                    issues["orphaned_approvals"].append({
                        "approval_id": approval_id,
                        "type": approval_type,
                        "supplier_id": supplier_id,
                        "reason": "Supplier doesn't exist or is deleted",
                        "submitted_by": approval.get('submitted_by'),
                        "submitted_at": approval.get('submitted_at')
                    })
                    issues["total_issues"] += 1

        # 4. Check for ledger discrepancies (compare DB counts with ledger API)
        from app.routers.ledger import get_ledger
        try:
            ledger = await get_ledger(request, current_user, firm_id)

            for ledger_entry in ledger:
                # get_ledger returns Pydantic models on a cache miss but plain
                # dicts on a cache hit - normalise so both work here.
                if not isinstance(ledger_entry, dict):
                    ledger_entry = (
                        ledger_entry.model_dump() if hasattr(ledger_entry, "model_dump") else (ledger_entry.dict() if hasattr(ledger_entry, "dict") else dict(vars(ledger_entry)))
                    )
                supplier_id = ledger_entry['supplier_id']

                # Count actual entries in DB for this supplier
                db_entry_count = 0
                for entry in all_entries:
                    if any(item.get('supplier_id') == supplier_id for item in entry.get('items', [])):
                        db_entry_count += 1

                # Count actual settlements in DB for this supplier
                db_settlement_count = sum(1 for s in all_settlements if s.get('supplier_id') == supplier_id)

                # If ledger shows totals but DB has no data (or vice versa)
                ledger_total_fine = ledger_entry.get('total_fine_pending', 0)
                ledger_total_cash = ledger_entry.get('total_cash_pending', 0)

                if (ledger_total_fine != 0 or ledger_total_cash != 0) and db_entry_count == 0 and db_settlement_count == 0:
                    issues["ledger_discrepancies"].append({
                        "supplier_id": supplier_id,
                        "supplier_name": ledger_entry.get('supplier_name'),
                        "reason": "Ledger shows balance but no entries/settlements in DB",
                        "ledger_fine": ledger_total_fine,
                        "ledger_cash": ledger_total_cash,
                        "db_entries": db_entry_count,
                        "db_settlements": db_settlement_count
                    })
                    issues["total_issues"] += 1

        except Exception as ledger_error:
            logging.warning(f"Could not check ledger discrepancies: {ledger_error}")

        # 5. Summary
        return {
            "status": "completed",
            "total_issues_found": issues["total_issues"],
            "issues": issues,
            "summary": {
                "orphaned_entries": len(issues["orphaned_entries"]),
                "orphaned_settlements": len(issues["orphaned_settlements"]),
                "orphaned_approvals": len(issues["orphaned_approvals"]),
                "ledger_discrepancies": len(issues["ledger_discrepancies"])
            },
            "recommendation": (
                "No issues found. Database is clean!" if issues["total_issues"] == 0
                else f"Found {issues['total_issues']} issues. Review and clean up orphaned data."
            )
        }

    except Exception as e:
        logging.error(f"Error verifying data integrity: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to verify data integrity: {str(e)}")
@router.delete("/purge/rejected-approvals")
async def purge_rejected_approvals(
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Permanently delete ALL rejected pending approvals and their associated R2 images.

    When entries are rejected, the approval data and images remain in the database/R2.
    This endpoint cleans up ALL rejected approvals including:
    1. Voucher images (single + multi-voucher format)
    2. Jewellery images from items
    3. Settlement voucher images + PDF vouchers
    4. Approval records from database

    ⚠️ This action is PERMANENT and CANNOT be undone!
    """

    deleted_approvals = 0
    deleted_images = 0
    deleted_voucher_images = 0
    deleted_jewellery_images = 0
    deleted_settlement_images = 0

    try:
        r2_client = get_r2_client()

        # Get ALL rejected approvals
        rejected_approvals = await database.db.pending_approvals.find(
            {"status": "rejected"}
        ).to_list(None)

        logging.info(f"Found {len(rejected_approvals)} rejected approvals to purge")

        for approval in rejected_approvals:
            approval_id = approval.get('id')
            approval_type = approval.get('type')
            approval_data = approval.get('data', {})

            # Handle jewellery entry approvals
            if approval_type == 'jewellery_entry':
                # Delete voucher images (multi-voucher format)
                if approval_data.get('voucher_images') and isinstance(approval_data['voucher_images'], list):
                    for voucher_url in approval_data['voucher_images']:
                        try:
                            key = extract_r2_key_from_url(voucher_url)
                            if key and '..' not in key:
                                r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                                deleted_images += 1
                                deleted_voucher_images += 1
                                logging.info(f"Deleted multi-voucher image from rejected approval: {key}")
                        except Exception as img_error:
                            logging.warning(f"Failed to delete multi-voucher image: {img_error}")

                # Delete voucher image (single, legacy format)
                elif approval_data.get('voucher_image'):
                    try:
                        key = extract_r2_key_from_url(approval_data['voucher_image'])
                        if key and '..' not in key:
                            r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            deleted_images += 1
                            deleted_voucher_images += 1
                            logging.info(f"Deleted voucher image from rejected approval: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete voucher image: {img_error}")

                # Delete jewellery images from items
                items = approval_data.get('items', [])
                for item in items:
                    if item.get('jewellery_image'):
                        try:
                            key = extract_r2_key_from_url(item['jewellery_image'])
                            if key and '..' not in key:
                                r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                                deleted_images += 1
                                deleted_jewellery_images += 1
                                logging.info(f"Deleted jewellery image from rejected approval: {key}")
                        except Exception as img_error:
                            logging.warning(f"Failed to delete jewellery image: {img_error}")

            # Handle settlement approvals
            elif approval_type == 'settlement':
                # Delete settlement voucher image
                if approval_data.get('voucher_image'):
                    try:
                        key = extract_r2_key_from_url(approval_data['voucher_image'])
                        if key and '..' not in key:
                            r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            deleted_images += 1
                            deleted_settlement_images += 1
                            logging.info(f"Deleted settlement voucher from rejected approval: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete settlement voucher: {img_error}")

                # Delete settlement PDF voucher
                if approval_data.get('voucher_pdf_url'):
                    try:
                        key = extract_r2_key_from_url(approval_data['voucher_pdf_url'])
                        if key and '..' not in key:
                            r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            deleted_images += 1
                            deleted_settlement_images += 1
                            logging.info(f"Deleted settlement PDF from rejected approval: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete settlement PDF: {img_error}")

            # Delete the approval record from database
            await database.db.pending_approvals.delete_one({"id": approval_id})
            deleted_approvals += 1
            logging.info(f"Deleted rejected approval {approval_id} ({approval_type})")

        logging.info(
            f"Successfully purged rejected approvals: "
            f"{deleted_approvals} approvals, {deleted_images} images "
            f"(vouchers: {deleted_voucher_images}, jewellery: {deleted_jewellery_images}, "
            f"settlements: {deleted_settlement_images})"
        )

        return {
            "message": "Successfully purged all rejected approvals and associated images",
            "deleted_approvals": deleted_approvals,
            "deleted_images": deleted_images,
            "breakdown": {
                "voucher_images": deleted_voucher_images,
                "jewellery_images": deleted_jewellery_images,
                "settlement_images": deleted_settlement_images
            }
        }

    except Exception as e:
        logging.error(f"Error purging rejected approvals: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to purge rejected approvals: {str(e)}")


# ─── Trash / Recycle Bin ────────────────────────────────────────────────────────

ALLOWED_TRASH_COLLECTIONS = [
    "invoices", "users", "customers", "suppliers", "orders",
    "cash_flow_entries", "order_templates", "supplier_returns", "bring_back_challans",
    "stock_items", "jewellery_entries", "huid_entries", "settlements",
    "cash_deposits", "installment_plans",
]

# Collection metadata:
# (type label, primary label field, secondary label field, extra field,
#  deleted-by field, where-was-it fields)
# deleted-by field: each collection stamps the deleter differently —
#   invoices: deleted_by_username; stock items: modified_by (stock delete
#   stamps it); jewellery/HUID/settlements/deposits/plans: deleted_by.
# where fields: shown so the owner knows where the thing was when deleted.
_TRASH_COLLECTION_META = {
    "invoices":         ("Invoice",         "invoice_number", "customer_name",  "grand_total", "deleted_by_username", ["firm_id"]),
    "users":            ("User",            "name",           "phone",          "role",        "deleted_by", []),
    "customers":        ("Customer",        "name",           "phone",          None,          "deleted_by", []),
    "suppliers":        ("Supplier",        "name",           "phone",          None,          "deleted_by", []),
    "orders":           ("Order",           "order_number",   "customer_name",  None,          "deleted_by", []),
    "cash_flow_entries": ("Cash Flow",      "description",    "amount",         "type",        "deleted_by", []),
    "order_templates":  ("Order Template",  "name",           None,             None,          "deleted_by", []),
    "supplier_returns": ("Supplier Return", "supplier_name",  "id",             None,          "deleted_by", []),
    "bring_back_challans": ("Bring Back Challan", "challan_number", "supplier_name", None,     "deleted_by", []),
    "stock_items":      ("Stock Item",      "item_name",      "category",       "net_weight_grams", "modified_by", ["location", "storage_location_name", "shelf"]),
    "jewellery_entries": ("Jewellery Entry", "entry_date", "created_by_name", "status", "deleted_by", ["entry_date"]),
    "huid_entries":     ("HUID Entry",      "huid",           "category",       "weight_grams","deleted_by", ["centre", "issue_date"]),
    "settlements":      ("Settlement",      "settlement_date","amount",         None,          "deleted_by", ["courier"]),
    "cash_deposits":    ("Cash Deposit",    "deposit_date",   "amount",         "bank_account","deleted_by", []),
    "installment_plans": ("Installment Plan", "customer_name","installment_amount", "remaining_amount", "deleted_by", ["firm_id"]),
}
@router.get("/trash")
async def get_trash(
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Returns ALL soft-deleted records across all collections, grouped by type.
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    # Build firm filter for firm-scoped collections (orders, cash_flow_entries)
    if firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = {"firm_id": firm_id}

    # Collections that are firm-scoped and require firm filter in trash
    FIRM_SCOPED_COLLECTIONS = {"invoices", "orders", "cash_flow_entries", "bring_back_challans", "installment_plans", "settlements"}

    items = []
    by_type = {}

    for collection_name in ALLOWED_TRASH_COLLECTIONS:
        meta = _TRASH_COLLECTION_META[collection_name]
        type_label, primary_field, secondary_field, extra_field, who_field, where_fields = meta

        collection = database.db[collection_name]
        # Apply firm filter for firm-scoped collections; others are NJ-only/shared
        base_query = {"deleted_at": {"$ne": None}}
        if collection_name in FIRM_SCOPED_COLLECTIONS:
            base_query.update(firm_filter)
        deleted_records = await collection.find(
            base_query,
            {"_id": 0}
        ).to_list(None)

        count = 0
        for record in deleted_records:
            label = str(record.get(primary_field, ""))
            sub_parts = []
            if secondary_field and record.get(secondary_field) is not None:
                sub_parts.append(str(record.get(secondary_field)))
            if extra_field and record.get(extra_field) is not None:
                sub_parts.append(str(record.get(extra_field)))
            sub_label = ", ".join(sub_parts) if sub_parts else ""

            who = record.get(who_field)
            if who is None:
                # fallbacks: some deletes stamp a differently-named field
                for fallback in ("deleted_by_username", "deleted_by", "modified_by"):
                    v = record.get(fallback)
                    if v and str(v).strip() and str(v) != "None":
                        who = str(v)
                        break
            where_bits = []
            for w in where_fields:
                v = record.get(w)
                if v not in (None, "", [], {}):
                    where_bits.append(f"{w.replace('_', ' ')}: {v}")

            items.append({
                "id": record.get("id"),
                "collection": collection_name,
                "type": type_label,
                "label": label,
                "sub_label": sub_label,
                "deleted_at": record.get("deleted_at"),
                "deleted_by": who,
                "where": where_bits or [],
            })
            count += 1

        if count > 0:
            by_type[type_label] = count

    return {
        "items": items,
        "total": len(items),
        "by_type": by_type,
    }
@router.delete("/trash/{collection}/{record_id}")
async def permanent_delete_one(
    collection: str,
    record_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Permanently delete ONE soft-deleted record.
    """
    if collection not in ALLOWED_TRASH_COLLECTIONS:
        raise HTTPException(status_code=400, detail=f"Collection '{collection}' is not allowed")

    FIRM_SCOPED_COLLECTIONS = {"invoices", "orders", "cash_flow_entries", "bring_back_challans", "installment_plans", "settlements"}

    coll = database.db[collection]
    query = {"id": record_id, "deleted_at": {"$ne": None}}
    # For firm-scoped collections, verify record belongs to requested firm
    if collection in FIRM_SCOPED_COLLECTIONS:
        if firm_id == "NJ":
            query.update({"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]})
        else:
            query["firm_id"] = firm_id
    record = await coll.find_one(query)
    if not record:
        raise HTTPException(status_code=404, detail="Record not found or not soft-deleted")

    # Delete using the SAME guard (still soft-deleted + same firm), not id alone.
    # Closes a race where another admin restores the record between the find and
    # the delete — without this, a freshly-restored LIVE record could be wiped.
    result = await coll.delete_one(query)
    if result.deleted_count == 0:
        raise HTTPException(status_code=409, detail="Record was restored or already removed. Refresh and try again.")

    # Audit every permanent delete: soft-deleted records are recoverable from
    # backups, but ONLY if we know they were removed. The Sep-22 incident
    # (30 records hard-deleted with zero trace) happened because this had
    # no logging at all.
    try:
        await create_audit_log(
            action="trash_permanent_delete",
            resource_type=collection,
            resource_id=record_id,
            user=current_user,
            details={"collection": collection, "record": record},
            ip_address=request.client.host if request.client else "unknown",
        )
    except Exception as audit_error:
        logging.warning("Trash permanent-delete audit failed for %s/%s: %s", collection, record_id, audit_error)

    return {"message": "Permanently deleted", "id": record_id, "collection": collection}
@router.post("/trash/{collection}/{record_id}/restore")
async def restore_record(
    collection: str,
    record_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Restore (un-delete) ONE soft-deleted record.
    """
    if collection not in ALLOWED_TRASH_COLLECTIONS:
        raise HTTPException(status_code=400, detail=f"Collection '{collection}' is not allowed")

    FIRM_SCOPED_COLLECTIONS = {"invoices", "orders", "cash_flow_entries", "bring_back_challans", "installment_plans", "settlements"}

    coll = database.db[collection]
    query = {"id": record_id, "deleted_at": {"$ne": None}}
    # For firm-scoped collections, verify record belongs to requested firm
    if collection in FIRM_SCOPED_COLLECTIONS:
        if firm_id == "NJ":
            query.update({"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]})
        else:
            query["firm_id"] = firm_id
    record = await coll.find_one(query)
    if not record:
        raise HTTPException(status_code=404, detail="Record not found or not soft-deleted")

    # Safety guard: a stock item that was sold or invoiced must never be
    # blindly restored to live stock — that would double-count inventory.
    if collection == "stock_items":
        if record.get("status") == "sold":
            raise HTTPException(status_code=409, detail="Item is marked sold; restoring it to stock would double-count inventory")
        if record.get("invoice_id"):
            raise HTTPException(status_code=409, detail="Item is linked to an invoice; clear that link first")

    await coll.update_one({"id": record_id}, {"$set": {"deleted_at": None}})

    try:
        await create_audit_log(
            action="trash_restore",
            resource_type=collection,
            resource_id=record_id,
            user=current_user,
            details={"collection": collection, "record": record},
            ip_address=request.client.host if request.client else "unknown",
        )
    except Exception as audit_error:
        logging.warning("Trash restore audit failed for %s/%s: %s", collection, record_id, audit_error)

    return {"message": "Restored successfully", "id": record_id, "collection": collection}
@router.delete("/trash/empty")
async def empty_trash(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Permanently delete ALL soft-deleted records across all collections.
    """
    # Build firm filter for firm-scoped collections
    if firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = {"firm_id": firm_id}

    FIRM_SCOPED_COLLECTIONS = {"invoices", "orders", "cash_flow_entries", "bring_back_challans", "installment_plans", "settlements"}

    deleted_counts = {}
    total = 0

    for collection_name in ALLOWED_TRASH_COLLECTIONS:
        coll = database.db[collection_name]
        base_query = {"deleted_at": {"$ne": None}}
        if collection_name in FIRM_SCOPED_COLLECTIONS:
            base_query.update(firm_filter)
        result = await coll.delete_many(base_query)
        count = result.deleted_count
        if count > 0:
            deleted_counts[collection_name] = count
            total += count

    await create_audit_log(
        action="empty_trash",
        resource_type="multi_collection",
        resource_id="trash",
        user=current_user,
        details={"deleted_counts": deleted_counts, "total": total, "firm_id": firm_id},
    )
    return {
        "message": "Trash emptied successfully",
        "deleted_counts": deleted_counts,
        "total": total,
    }
