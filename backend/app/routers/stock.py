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
    TagNumberGenerateResponse,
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

# Tag number ranges (fixed — see CONTEXT.md):
#   1001–13999 : Online Munim import stock (preserved from physical tags)
#   14000+     : all new stock going forward
# Counter key is global (not year-scoped) since tag numbers are globally unique.
TAG_NUMBER_COUNTER_KEY = "tag_number_seq"


async def get_next_tag_number_from_counter() -> int:
    """Get the next tag number for new stock using an atomic MongoDB counter.

    Starts at 14000 (first new-stock tag number after import range).
    Uses MongoDB atomic $inc so concurrent requests never get the same number.
    """
    counter = await database.db.counters.find_one_and_update(
        {"_id": TAG_NUMBER_COUNTER_KEY},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
    )
    # On first ever call, sequence_value == 1. Offset to 14000.
    raw = counter["sequence_value"]
    return raw + 13999  # 1 → 14000, 2 → 14001, etc.


def generate_tag_data(tag_number: int) -> dict:
    """Return identity fields for a stock item.

    id = str(tag_number) — tag number IS the record ID.
    Pricing (gold_value, total_amount, gst_amount, customer_price) is NOT stored —
    always calculated fresh at POS using today's gold rate.
    """
    return {
        "id": str(tag_number),
        "tag_number": tag_number,
    }


# ============================================================================
# BARCODE ENDPOINTS
# ============================================================================

@router.get("/tag/next", response_model=TagNumberGenerateResponse)
async def get_next_tag_number(
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """
    Preview the next available tag number without creating an item.
    Useful for pre-checking before stock entry.
    The actual tag number is locked in atomically on POST /stock creation.
    """
    tag_num = await get_next_tag_number_from_counter()
    tag_data = generate_tag_data(tag_num)
    return TagNumberGenerateResponse(
        tag_number=tag_data["tag_number"],
        id=tag_data["id"],
        message=f"Next available tag number: {tag_data['tag_number']}"
    )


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
    # Assign tag number atomically — prevents duplicates under concurrent stock entry
    tag_num = await get_next_tag_number_from_counter()
    tag_data = generate_tag_data(tag_num)

    # Build full stock item.
    # Pricing (gold_value, total_amount, gst_amount, customer_price) is NOT stored —
    # calculated fresh at POS using today's gold rate.
    now = get_ist_now_isoformat()
    stock_item = StockItem(
        **tag_data,
        **item.model_dump(),
        entry_date=now,
        entered_by=current_user["username"],
        last_modified=now
    )

    # Insert into database
    await database.db.stock_items.insert_one(stock_item.model_dump())

    # Audit log
    await create_audit_log(
        action="stock_create",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": stock_item.tag_number,
            "item_name": stock_item.item_name,
            "category": stock_item.category,
            "purity": stock_item.purity,
            "net_weight_grams": stock_item.net_weight_grams,
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    logging.info(f"Stock item created: tag {stock_item.tag_number} by {current_user['username']}")
    return stock_item


@router.get("", response_model=StockListResponse)
async def list_stock_items(
    request: Request,
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
    status: Optional[StockStatus] = Query(None, description="Filter by status"),
    category: Optional[str] = Query(None, description="Filter by category"),
    location: Optional[StockLocation] = Query(None, description="Filter by location"),
    search: Optional[str] = Query(None, description="Search in item_name, huid, or tag_number"),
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
        search_conditions = [
            {"item_name": {"$regex": escaped_search, "$options": "i"}},
            {"huid": {"$regex": escaped_search, "$options": "i"}},
        ]
        # Also match tag_number if search looks like a number
        if str(sanitized_search).isdigit():
            search_conditions.append({"tag_number": int(sanitized_search)})
        query["$or"] = search_conditions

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


@router.get("/{tag_number}", response_model=StockItem)
async def get_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """Get a stock item by tag number (the integer on the physical label)."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    return StockItem(**item)


@router.patch("/{tag_number}", response_model=StockItem)
async def update_stock_item(
    tag_number: int,
    update_data: StockItemUpdate,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """Update a stock item's details by tag number."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    update_fields = update_data.model_dump(exclude_unset=True)
    if not update_fields:
        raise HTTPException(status_code=400, detail="No fields to update")

    update_fields["last_modified"] = get_ist_now_isoformat()
    update_fields["modified_by"] = current_user["username"]

    # net_weight must stay in sync if any weight field changes
    weight_fields = {"gross_weight_grams", "less_weight_grams", "packaging_weight_grams", "melting_ghat_grams"}
    if weight_fields & update_fields.keys():
        merged = {**item, **update_fields}
        update_fields["net_weight_grams"] = round(
            merged.get("gross_weight_grams", 0)
            - merged.get("less_weight_grams", 0)
            - merged.get("packaging_weight_grams", 0)
            - merged.get("melting_ghat_grams", 0),
            4
        )

    await database.db.stock_items.update_one(
        {"tag_number": tag_number},
        {"$set": update_fields}
    )

    updated_item = await database.db.stock_items.find_one({"tag_number": tag_number})

    await create_audit_log(
        action="stock_update",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": tag_number,
            "fields_updated": list(update_fields.keys())
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return StockItem(**updated_item)


@router.delete("/{tag_number}")
async def delete_stock_item(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """
    Soft-delete a stock item by tag number.
    Only allowed for items that have not been sold (status must not be 'sold').
    """
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    if item["status"] == StockStatus.SOLD.value:
        raise HTTPException(status_code=400, detail="Cannot delete a sold stock item")

    if item.get("invoice_id"):
        raise HTTPException(status_code=400, detail="Cannot delete item that has been invoiced")

    now = get_ist_now_isoformat()
    await database.db.stock_items.update_one(
        {"tag_number": tag_number},
        {"$set": {"deleted_at": now, "modified_by": current_user["username"]}}
    )

    await create_audit_log(
        action="stock_delete",
        resource_type="stock_item",
        user=current_user,
        details={"tag_number": tag_number, "item_name": item["item_name"]},
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Stock item {tag_number} deleted"}


# ============================================================================
# STATUS MANAGEMENT
# ============================================================================

@router.post("/{tag_number}/status")
async def update_stock_status(
    tag_number: int,
    new_status: StockStatus,
    request: Request,
    current_user: dict = Depends(require_inventory_write)
):
    """Update stock item status by tag number."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    old_status = item["status"]

    await database.db.stock_items.update_one(
        {"tag_number": tag_number},
        {"$set": {
            "status": new_status.value,
            "last_modified": get_ist_now_isoformat(),
            "modified_by": current_user["username"]
        }}
    )

    await create_audit_log(
        action="stock_status_change",
        resource_type="stock_item",
        user=current_user,
        details={
            "tag_number": tag_number,
            "old_status": old_status,
            "new_status": new_status.value
        },
        ip_address=request.client.host if request.client else "unknown"
    )

    return {"message": f"Tag {tag_number}: status {old_status} → {new_status.value}"}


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
            }
        }
    ]

    return await database.db.stock_items.aggregate(pipeline).to_list(100)


# ============================================================================
# LABEL/ZPL ENDPOINTS
# ============================================================================

@router.get("/{tag_number}/zpl")
async def get_label_zpl(
    tag_number: int,
    request: Request,
    current_user: dict = Depends(require_inventory_read)
):
    """
    Generate ZPL code for printing label on Zebra ZD220.
    Label size: 81mm x 12mm. Barcode encodes the tag number directly.
    """
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")

    # ZPL template for 81mm x 12mm label
    # Left ~20mm: pre-printed BIS logo (physical label has it)
    # The barcode encodes the tag_number integer as a string — scanner returns e.g. "1058"
    zpl = f"""^XA
^FX Settings
^PW648^LL96^CI28
^FX Line 1: Product Name
^FO80,5^A0N,20,20^FD{item['item_name'][:30]}^FS
^FX Line 2: Weights
^FO80,28^A0N,18,18^FDGW:{item['gross_weight_grams']:.3f}g NW:{item['net_weight_grams']:.3f}g^FS
^FX Line 3: Making + Charges
^FO80,50^A0N,16,16^FDMC:{item['making_code']}|D:{item['diamond_charges']:.0f}|R:{item['rhodium_charges']:.0f}^FS
^FX Line 4: Size + HUID
^FO80,70^A0N,16,16^FDS:{item['size'] or '-'}^FS
^FO400,70^A0N,16,16^FDHUID:{item['huid'] or 'N/A'}^FS
^FX Barcode (right side) — encodes tag_number
^FO480,10^BY2,2,50^BCN,50,N,N,N^FD{item['tag_number']}^FS
^FO480,65^A0N,20,20^FD{item['tag_number']}^FS
^XZ"""

    return {
        "tag_number": item["tag_number"],
        "zpl": zpl,
        "label_size_mm": {"width": 81, "height": 12},
        "printer": "Zebra ZD220"
    }
