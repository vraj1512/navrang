"""
Stock Router - KARAT ERP
Stock management API with barcode generation and label printing.
Routes under /api/stock/ prefix.
"""

from fastapi import APIRouter, HTTPException, Query, Depends, Request
from typing import Optional, List
import logging
import re

from app import database
from app.utils.security import sanitize_mongodb_input
from app.models.stock import (
    StockItem,
    StockItemCreate,
    StockItemUpdate,
    StockItemSummary,
    StockListResponse,
    BarcodeGenerateResponse,
    StockStatus,
    StockLocation
)
from app.dependencies import (
    require_inventory_read,
    require_inventory_write,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat

router = APIRouter(prefix="/stock", tags=["Stock"])

# Barcode generation constants
BARCODE_PREFIX = "NAV"  # Navrang Jewellers
BARCODE_SEPARATOR = "-"


async def get_next_barcode_sequence(year: int) -> int:
    """Get the next sequential barcode number for the given year.

    BUG 4 FIX: Previous implementation used aggregate $max which is NOT atomic.
    Two concurrent requests could both read the same max sequence and generate
    duplicate barcodes (e.g., NAV-26-00000042 issued to two different items).

    Fix: Use MongoDB atomic counter (same pattern as invoice_number counter).
    This guarantees uniqueness even under concurrent stock entry.
    """
    counter_id = f"barcode_seq_{year}"
    counter = await database.db.counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    return counter["sequence_value"]


def generate_barcode(year: int, sequence: int) -> dict:
    """Generate barcode components from year and sequence"""
    year_short = year % 100  # Get last 2 digits (2026 -> 26)
    sequence_padded = f"{sequence:08d}"  # Pad to 8 digits
    barcode = f"{BARCODE_PREFIX}{BARCODE_SEPARATOR}{year_short:02d}{BARCODE_SEPARATOR}{sequence_padded}"

    return {
        "barcode": barcode,
        "barcode_short": f"{year_short:02d}{sequence_padded}",  # e.g. "2600000001" — year prefix prevents cross-year collisions
        "barcode_year": year_short,
        "barcode_sequence": sequence,
        "id": barcode  # ID same as barcode
    }


def calculate_pricing(item: StockItemCreate, gold_value: float) -> dict:
    """Calculate all pricing fields"""
    # Gold value is already calculated
    total_amount = (
        gold_value +
        item.making_charges +
        item.diamond_charges +
        item.rhodium_charges +
        item.hallmark_charges +
        item.other_charges
    )

    gst_rate = 0.03  # 3% GST on jewellery
    gst_amount = total_amount * gst_rate
    customer_price = total_amount + gst_amount

    return {
        "gold_value": round(gold_value, 2),
        "total_amount": round(total_amount, 2),
        "gst_amount": round(gst_amount, 2),
        "customer_price": round(customer_price, 2)
    }


# ============================================================================
# BARCODE ENDPOINTS
# ============================================================================

@router.get("/barcode/next", response_model=BarcodeGenerateResponse)
async def get_next_barcode(
    request: Request,
    year: Optional[int] = Query(None, description="Year for barcode (defaults to current year)"),
    current_user: dict = Depends(require_inventory_read)
):
    """
    Generate the next available barcode without creating an item.
    Useful for pre-generating barcodes before stock entry.
    """
    barcode_year = year or get_ist_now().year
    sequence = await get_next_barcode_sequence(barcode_year)
    barcode_data = generate_barcode(barcode_year, sequence)

    return BarcodeGenerateResponse(
        barcode=barcode_data["barcode"],
        barcode_short=barcode_data["barcode_short"],
        barcode_year=barcode_data["barcode_year"],
        barcode_sequence=barcode_data["barcode_sequence"],
        message=f"Next available barcode for year {barcode_year}"
    )


@router.get("/barcode/preview/{sequence}", response_model=dict)
async def preview_barcode(
    sequence: int,
    year: Optional[int] = Query(None, description="Year (defaults to current)"),
    current_user: dict = Depends(require_inventory_read)
):
    """Preview what a barcode would look like for a given sequence"""
    barcode_year = year or get_ist_now().year
    return generate_barcode(barcode_year, sequence)


# ============================================================================
# STOCK CRUD ENDPOINTS
# ============================================================================

@router.post("", response_model=StockItem, status_code=201)
async def create_stock_item(
    request: Request,
    item: StockItemCreate,
    current_user: dict = Depends(require_inventory_write)
):
    """
    Create a new stock item with auto-generated barcode.

    The barcode is generated automatically based on the current year
    and the next available sequence number.
    """
    # Generate barcode
    current_year = get_ist_now().year
    sequence = await get_next_barcode_sequence(current_year)
    barcode_data = generate_barcode(current_year, sequence)

    # Calculate gold value
    gold_value = item.net_weight_grams * item.gold_rate_per_gram

    # Calculate pricing
    pricing = calculate_pricing(item, gold_value)

    # Build full stock item
    now = get_ist_now_isoformat()
    stock_item = StockItem(
        **barcode_data,
        **item.model_dump(),
        **pricing,
        entry_date=now,
        entered_by=current_user["username"],
        last_modified=now
    )

    # Insert into database
    result = await database.db.stock_items.insert_one(stock_item.model_dump())

    # Audit log
    await create_audit_log(
        action="stock_create",
        resource_type="stock_item",
        user=current_user,
        details={
            "barcode": stock_item.barcode,
            "item_name": stock_item.item_name,
            "category": stock_item.category,
            "customer_price": stock_item.customer_price
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"Stock item created: {stock_item.barcode} by {current_user['username']}")
    return stock_item


@router.get("", response_model=StockListResponse)
async def list_stock_items(
    request: Request,
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
    status: Optional[StockStatus] = Query(None, description="Filter by status"),
    category: Optional[str] = Query(None, description="Filter by category"),
    location: Optional[StockLocation] = Query(None, description="Filter by location"),
    search: Optional[str] = Query(None, description="Search in item_name, barcode, huid"),
    current_user: dict = Depends(require_inventory_read)
):
    """
    List stock items with pagination and filters.
    """
    # Build query
    query = {}
    if status:
        query["status"] = status.value
    if category:
        query["category"] = category
    if location:
        query["location"] = location.value
    if search:
        # 🔒 CRITICAL SECURITY FIX: Sanitize and escape user input to prevent NoSQL injection
        # CVE-NJ-001: Previous code allowed regex injection and MongoDB operator injection
        sanitized_search = sanitize_mongodb_input(search)
        escaped_search = re.escape(str(sanitized_search))
        query["$or"] = [
            {"item_name": {"$regex": escaped_search, "$options": "i"}},
            {"barcode": {"$regex": escaped_search, "$options": "i"}},
            {"barcode_short": {"$regex": escaped_search, "$options": "i"}},
            {"huid": {"$regex": escaped_search, "$options": "i"}}
        ]

    # Get total count
    total = await database.db.stock_items.count_documents(query)

    # Calculate pagination
    skip = (page - 1) * page_size
    total_pages = (total + page_size - 1) // page_size

    # Get items
    cursor = database.db.stock_items.find(query).sort("entry_date", -1).skip(skip).limit(page_size)
    items = [StockItem(**doc) async for doc in cursor]

    return StockListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages
    )


@router.get("/summary", response_model=List[StockItemSummary])
async def get_stock_summary(
    request: Request,
    status: Optional[StockStatus] = Query(None),
    limit: int = Query(100, le=500),
    current_user: dict = Depends(require_inventory_read)
):
    """Get lightweight stock summary for quick lookups"""
    query = {}
    if status:
        query["status"] = status.value

    cursor = database.db.stock_items.find(query).sort("entry_date", -1).limit(limit)
    items = [StockItemSummary(**doc) async for doc in cursor]
    return items


@router.get("/{barcode}", response_model=StockItem)
async def get_stock_item(
    barcode: str,
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """
    Get a stock item by barcode.
    Accepts full barcode (NAV-26-00013321) or short code (00013321)
    """
    # Try full barcode first, then short code
    item = await database.db.stock_items.find_one({"barcode": barcode})
    if not item:
        item = await database.db.stock_items.find_one({"barcode_short": barcode})

    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: {barcode}")

    return StockItem(**item)


@router.patch("/{barcode}", response_model=StockItem)
async def update_stock_item(
    barcode: str,
    update_data: StockItemUpdate,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """Update a stock item's details"""
    # Find item
    item = await database.db.stock_items.find_one({"barcode": barcode})
    if not item:
        item = await database.db.stock_items.find_one({"barcode_short": barcode})

    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: {barcode}")

    # Build update document
    update_fields = update_data.model_dump(exclude_unset=True)
    if not update_fields:
        raise HTTPException(status_code=400, detail="No fields to update")

    # Add modification metadata
    update_fields["last_modified"] = get_ist_now_isoformat()
    update_fields["modified_by"] = current_user["username"]

    # If pricing-related fields changed, recalculate
    pricing_fields = {"net_weight_grams", "gold_rate_per_gram", "making_charges",
                      "diamond_charges", "rhodium_charges", "hallmark_charges", "other_charges"}
    if pricing_fields & update_fields.keys():
        # Get current values merged with updates
        merged = {**item, **update_fields}
        gold_value = merged["net_weight_grams"] * merged["gold_rate_per_gram"]
        pricing = calculate_pricing(StockItemCreate(**merged), gold_value)
        update_fields.update(pricing)

    # Perform update
    await database.db.stock_items.update_one(
        {"barcode": item["barcode"]},
        {"$set": update_fields}
    )

    # Get updated item
    updated_item = await database.db.stock_items.find_one({"barcode": item["barcode"]})

    # Audit log
    await create_audit_log(
        action="stock_update",
        resource_type="stock_item",
        user=current_user,
        details={
            "barcode": item["barcode"],
            "fields_updated": list(update_fields.keys())
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return StockItem(**updated_item)


@router.delete("/{barcode}")
async def delete_stock_item(
    barcode: str,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """
    Delete a stock item.
    Only allowed for in_stock items that haven't been sold.
    """
    # Find item
    item = await database.db.stock_items.find_one({"barcode": barcode})
    if not item:
        item = await database.db.stock_items.find_one({"barcode_short": barcode})

    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: {barcode}")

    # Check if can be deleted
    if item["status"] not in [StockStatus.IN_STOCK.value, StockStatus.RETURNED.value]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete item with status: {item['status']}"
        )

    if item.get("invoice_id"):
        raise HTTPException(
            status_code=400,
            detail="Cannot delete item that has been invoiced"
        )

    # Delete
    await database.db.stock_items.delete_one({"barcode": item["barcode"]})

    # Audit log
    await create_audit_log(
        action="stock_delete",
        resource_type="stock_item",
        user=current_user,
        details={
            "barcode": item["barcode"],
            "item_name": item["item_name"]
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Stock item {barcode} deleted successfully"}


# ============================================================================
# STATUS MANAGEMENT
# ============================================================================

@router.post("/{barcode}/status")
async def update_stock_status(
    barcode: str,
    new_status: StockStatus,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """Update stock item status"""
    item = await database.db.stock_items.find_one({"barcode": barcode})
    if not item:
        item = await database.db.stock_items.find_one({"barcode_short": barcode})

    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: {barcode}")

    old_status = item["status"]

    await database.db.stock_items.update_one(
        {"barcode": item["barcode"]},
        {
            "$set": {
                "status": new_status.value,
                "last_modified": get_ist_now_isoformat(),
                "modified_by": current_user["username"]
            }
        }
    )

    await create_audit_log(
        action="stock_status_change",
        resource_type="stock_item",
        user=current_user,
        details={
            "barcode": item["barcode"],
            "old_status": old_status,
            "new_status": new_status.value
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Status updated from {old_status} to {new_status.value}"}


# ============================================================================
# STATISTICS & REPORTS
# ============================================================================

@router.get("/stats/summary")
async def get_stock_stats(
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """Get stock statistics summary"""
    pipeline = [
        {
            "$group": {
                "_id": "$status",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"},
                "total_value": {"$sum": "$customer_price"}
            }
        }
    ]

    status_stats = await database.db.stock_items.aggregate(pipeline).to_list(100)

    # Get category breakdown
    category_pipeline = [
        {
            "$group": {
                "_id": "$category",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"}
            }
        },
        {"$sort": {"count": -1}},
        {"$limit": 10}
    ]

    category_stats = await database.db.stock_items.aggregate(category_pipeline).to_list(10)

    # Total counts
    total_items = await database.db.stock_items.count_documents({"status": StockStatus.IN_STOCK.value})
    total_weight = sum(s.get("total_weight", 0) for s in status_stats if s["_id"] == StockStatus.IN_STOCK.value)

    return {
        "total_items_in_stock": total_items,
        "total_weight_grams": total_weight,
        "by_status": status_stats,
        "by_category": category_stats
    }


@router.get("/stats/by-location")
async def get_stock_by_location(
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """Get stock breakdown by location"""
    pipeline = [
        {"$match": {"status": StockStatus.IN_STOCK.value}},
        {
            "$group": {
                "_id": "$location",
                "count": {"$sum": 1},
                "total_weight": {"$sum": "$gross_weight_grams"},
                "total_value": {"$sum": "$customer_price"}
            }
        }
    ]

    return await database.db.stock_items.aggregate(pipeline).to_list(100)


# ============================================================================
# LABEL/ZPL ENDPOINTS
# ============================================================================

@router.get("/{barcode}/zpl")
async def get_label_zpl(
    barcode: str,
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """
    Generate ZPL code for printing label on Zebra ZD220.
    Label size: 81mm x 12mm
    """
    item = await database.db.stock_items.find_one({"barcode": barcode})
    if not item:
        item = await database.db.stock_items.find_one({"barcode_short": barcode})

    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: {barcode}")

    # ZPL template for 81mm x 12mm label
    # Pre-printed BIS logo area: 20mm left side
    zpl = f"""^XA
^FX Settings
^PW648^LL96^CI28
^FX Line 1: Brand + Product Name
^FO80,5^A0N,20,20^FD{item['item_name'][:30]}^FS
^FX Line 2: Weights
^FO80,28^A0N,18,18^FDGW:{item['gross_weight_grams']:.3f}g NW:{item['net_weight_grams']:.3f}g^FS
^FX Line 3: Making + Charges
^FO80,50^A0N,16,16^FDMC:{item['making_code']}|D:{item['diamond_charges']:.0f}|R:{item['rhodium_charges']:.0f}^FS
^FX Line 4: Size + HUID
^FO80,70^A0N,16,16^FDS:{item['size'] or '-'}^FS
^FO400,70^A0N,16,16^FDHUID:{item['huid'] or 'N/A'}^FS
^FX Barcode (right side)
^FO480,10^BY2,2,50^BCN,50,N,N,N^FD{item['barcode']}^FS
^FO480,65^A0N,16,16^FD{item['barcode_short']}^FS
^XZ"""

    return {
        "barcode": item["barcode"],
        "zpl": zpl,
        "label_size_mm": {"width": 81, "height": 12},
        "printer": "Zebra ZD220"
    }
