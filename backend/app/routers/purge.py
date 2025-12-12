"""
Purge Router - Data cleanup for settled suppliers

Handles permanent deletion of all data for suppliers with zero balance.
"""
from fastapi import APIRouter, Depends, HTTPException
from app import database
from app.models.user import UserRole
from app.dependencies import require_role
from app.services.r2_service import get_r2_client
from app.services.cache_service import invalidate_cache
from urllib.parse import urlparse
import logging
import os

router = APIRouter()

# R2 Storage Configuration
R2_BUCKET_NAME = os.environ.get('R2_BUCKET_NAME')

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
    3. Deletes ALL settlements
    4. Deletes ALL images from cloud storage
    5. Invalidates caches

    ⚠️ This action is PERMANENT and CANNOT be undone!
    """

    # Verify supplier exists
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    # Get current ledger balance
    from app.routers.ledger import get_ledger
    ledger = await get_ledger(current_user)
    supplier_ledger = next((l for l in ledger if l['supplier_id'] == supplier_id), None)

    if not supplier_ledger:
        raise HTTPException(status_code=404, detail="Supplier ledger not found")

    # Verify zero balance
    if supplier_ledger['total_fine_pending'] != 0 or supplier_ledger['total_cash_pending'] != 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot purge supplier with outstanding balance: {supplier_ledger['total_fine_pending']}g fine, ₹{supplier_ledger['total_cash_pending']} cash"
        )

    deleted_entries = 0
    deleted_settlements = 0
    deleted_images = 0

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
                # Delete voucher image from R2
                if entry.get('voucher_image'):
                    try:
                        url = entry['voucher_image']
                        parsed = urlparse(url)
                        key = parsed.path.lstrip('/')
                        if key and '/' not in key and '..' not in key:
                            r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                            deleted_images += 1
                            logging.info(f"Deleted voucher image: {key}")
                    except Exception as img_error:
                        logging.warning(f"Failed to delete voucher image: {img_error}")

                # Delete jewellery images from items
                for item in entry.get('items', []):
                    if item.get('jewellery_image'):
                        try:
                            url = item['jewellery_image']
                            parsed = urlparse(url)
                            key = parsed.path.lstrip('/')
                            if key and '/' not in key and '..' not in key:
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
            # Delete voucher image if exists
            if settlement.get('voucher_image'):
                try:
                    url = settlement['voucher_image']
                    parsed = urlparse(url)
                    key = parsed.path.lstrip('/')
                    if key and '/' not in key and '..' not in key:
                        r2_client.delete_object(Bucket=R2_BUCKET_NAME, Key=key)
                        deleted_images += 1
                        logging.info(f"Deleted settlement voucher: {key}")
                except Exception as img_error:
                    logging.warning(f"Failed to delete settlement voucher: {img_error}")

            # Delete the settlement from database
            await database.db.settlements.delete_one({"id": settlement["id"]})
            deleted_settlements += 1
            logging.info(f"Deleted settlement {settlement['id']} for supplier {supplier_id}")

        # 3. Invalidate all relevant caches
        await invalidate_cache(f"ledger:supplier:{supplier_id}")
        await invalidate_cache("ledger:*")

        logging.info(
            f"Successfully purged supplier {supplier_id} ({supplier['name']}): "
            f"{deleted_entries} entries, {deleted_settlements} settlements, {deleted_images} images"
        )

        return {
            "message": f"Successfully purged all data for {supplier['name']}",
            "supplier_id": supplier_id,
            "supplier_name": supplier['name'],
            "deleted_entries": deleted_entries,
            "deleted_settlements": deleted_settlements,
            "deleted_images": deleted_images
        }

    except Exception as e:
        logging.error(f"Error purging supplier {supplier_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to purge supplier data: {str(e)}")
