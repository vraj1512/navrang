"""
Order Management API Routes

Complete order lifecycle:
- Multi-item order creation with rate locking
- Order updates and modifications
- Payment recording (Jama Chitti)
- Change logging
- Dashboard and analytics
- Karigar assignment
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from datetime import date, timedelta, datetime
from typing import Optional, List
import logging

from app import database
from app.models.order import (
    Order, OrderCreate, OrderUpdate,
    OrderItem, OrderItemCreate, OrderItemUpdate,
    OrderPayment, OrderPaymentCreate,
    OrderChange, OrderChangeCreate,
    OrderReminder,
    OrderStatus, ItemStatus, ChangeType, PaymentMethod,
    OrderSummary, OrderDueItem
)
from app.models.user import UserRole
from app.dependencies import require_role
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from app.utils.audit import create_audit_log
from app.utils.pagination import paginate_results
from app.services.r2_service import delete_files_from_r2

router = APIRouter(tags=["Orders"])


# ============== HELPER FUNCTIONS ==============

async def generate_order_number() -> str:
    """Generate unique order number: NJ-YYYY-NNNN"""
    year = date.today().year
    prefix = f"NJ-{year}-"

    # Get highest order number for this year
    last_order = await database.db.orders.find_one(
        {"order_number": {"$regex": f"^{prefix}"}},
        sort=[("order_number", -1)]
    )

    if last_order:
        try:
            # CRITICAL FIX: Validate format before parsing
            order_num_str = last_order["order_number"].split("-")[-1]
            if not order_num_str.isdigit():
                logging.error(f"Invalid order number format: {last_order['order_number']}")
                new_num = 1
            else:
                last_num = int(order_num_str)
                new_num = last_num + 1
        except (ValueError, IndexError, KeyError) as e:
            logging.error(f"Order number parsing failed: {e}. Starting from 1.")
            new_num = 1
    else:
        new_num = 1

    return f"{prefix}{new_num:04d}"


async def generate_receipt_number() -> str:
    """Generate unique receipt number: JC-YYYY-NNNN"""
    year = date.today().year
    prefix = f"JC-{year}-"

    last_receipt = await database.db.order_payments.find_one(
        {"receipt_number": {"$regex": f"^{prefix}"}},
        sort=[("receipt_number", -1)]
    )

    if last_receipt:
        try:
            # CRITICAL FIX: Validate format before parsing
            receipt_num_str = last_receipt["receipt_number"].split("-")[-1]
            if not receipt_num_str.isdigit():
                logging.error(f"Invalid receipt number format: {last_receipt['receipt_number']}")
                new_num = 1
            else:
                last_num = int(receipt_num_str)
                new_num = last_num + 1
        except (ValueError, IndexError, KeyError) as e:
            logging.error(f"Receipt number parsing failed: {e}. Starting from 1.")
            new_num = 1
    else:
        new_num = 1

    return f"{prefix}{new_num:04d}"


async def get_rate_for_purity(purity: str, rate_date: Optional[str] = None) -> float:
    """Get gold rate for a specific purity"""
    purity = purity.upper().replace(' ', '').replace('KT', 'K')
    purity_map = {
        '24': '24K', '24K': '24K', '999': '24K',
        '22': '22K', '22K': '22K', '916': '22K',
        '18': '18K', '18K': '18K', '750': '18K',
        '14': '14K', '14K': '14K', '585': '14K',
        '20': '20K', '20K': '20K',
        '21': '21K', '21K': '21K',
    }
    normalized = purity_map.get(purity, '22K')

    # Get rate
    if rate_date:
        rate = await database.db.gold_rates.find_one({"rate_date": rate_date})
    else:
        rate = await database.db.gold_rates.find_one({}, sort=[("rate_date", -1)])

    if not rate:
        raise HTTPException(
            status_code=400,
            detail="No gold rate found. Please enter today's rate first."
        )

    rate_24k = rate["rate_24k"]

    multipliers = {
        '24K': 1.0,
        '22K': rate["rate_22k"] / rate_24k if rate["rate_22k"] else 0.916,
        '18K': 0.75,
        '14K': 0.585,
        '20K': 0.833,
        '21K': 0.875,
    }

    return round(rate_24k * multipliers.get(normalized, 0.916), 2)


# ============== ORDER CRUD ==============

@router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Create a new order with multiple items.

    Rate is locked at time of order creation.
    Optional: Create customer record if customer_id not provided.
    Optional: Record advance payment immediately.
    """
    # Generate order number
    order_number = await generate_order_number()

    # Process items and lock rates
    order_items = []
    for item_data in order_data.items:
        # 🎯 PRODUCTION FIX: Use provided rate, only fetch if missing
        if item_data.locked_gold_rate and item_data.locked_gold_rate > 0:
            locked_rate = item_data.locked_gold_rate
        else:
            # Try to get rate from database only if not provided
            try:
                locked_rate = await get_rate_for_purity(item_data.purity)
            except HTTPException:
                # If no rate in database, use a sensible default
                # This allows orders to be created even without gold_rates table
                default_rates = {
                    '24K': 7800, '22K': 7200, '20K': 6700,
                    '18K': 6200, '14K': 4500
                }
                purity_normalized = item_data.purity.upper().replace(' ', '')
                locked_rate = default_rates.get(purity_normalized, 7200)
                logging.warning(f"Using default rate {locked_rate} for {item_data.purity} (gold_rates not configured)")

        order_item = OrderItem(
            item_type=item_data.item_type,
            item_type_custom=item_data.item_type_custom,
            description=item_data.description,
            description_english=item_data.description_english,
            purity=item_data.purity,
            estimated_weight_grams=item_data.estimated_weight_grams,
            size=item_data.size,
            quantity=item_data.quantity,
            has_stones=item_data.has_stones,
            stone_type=item_data.stone_type,
            stone_color=item_data.stone_color,
            stone_weight_carats=item_data.stone_weight_carats,
            stone_count=item_data.stone_count,
            stone_details=item_data.stone_details,
            locked_gold_rate=locked_rate,
            making_charge_type=item_data.making_charge_type,
            making_rate_per_gram=item_data.making_rate_per_gram,
            making_charges_fixed=item_data.making_charges_fixed,
            stone_charges=item_data.stone_charges,
            hallmark_charges=item_data.hallmark_charges,
            other_charges=item_data.other_charges,
            other_charges_description=item_data.other_charges_description,
            design_images=item_data.design_images,
            design_notes=item_data.design_notes
        )
        order_items.append(order_item)

    # Create customer record if requested
    customer_id = order_data.customer_id
    if order_data.create_customer_record and not customer_id:
        from app.models.customer import Customer
        import uuid

        # Check if customer with phone already exists
        existing_customer = await database.db.customers.find_one({
            "phone": order_data.customer_phone
        })

        if existing_customer:
            customer_id = existing_customer["id"]
        else:
            new_customer = {
                "id": str(uuid.uuid4()),
                "name": order_data.customer_name,
                "phone": order_data.customer_phone,
                "whatsapp": order_data.customer_whatsapp or order_data.customer_phone,
                "address": order_data.customer_address,
                "source": "order",
                "created_at": get_ist_now_isoformat(),
                "created_by": current_user["id"]
            }
            await database.db.customers.insert_one(new_customer)
            customer_id = new_customer["id"]
            logging.info(f"Created customer record for {order_data.customer_name}")

    # Create order
    order = Order(
        order_number=order_number,
        customer_id=customer_id,
        customer_name=order_data.customer_name,
        customer_phone=order_data.customer_phone,
        customer_address=order_data.customer_address,
        customer_whatsapp=order_data.customer_whatsapp or order_data.customer_phone,
        occasion=order_data.occasion,
        order_notes=order_data.order_notes,
        special_instructions=order_data.special_instructions,
        reference_images=order_data.reference_images,
        items=order_items,
        discount_percent=order_data.discount_percent,
        discount_amount=order_data.discount_amount or 0,  # 🎯 FIX: Convert None to 0
        discount_reason=order_data.discount_reason,
        expected_delivery_date=order_data.expected_delivery_date,
        source=order_data.source,
        voice_recordings=order_data.voice_recordings,
        scanned_order_image=order_data.scanned_order_image,
        created_by=current_user["id"],
        created_by_name=current_user.get("username"),
        status_history=[{
            "status": "booked",
            "timestamp": get_ist_now_isoformat(),
            "by": current_user.get("username"),
            "notes": "Order created"
        }]
    )

    # Save order
    await database.db.orders.insert_one(order.dict())

    # Record advance payment if provided
    if order_data.advance_amount and order_data.advance_amount > 0:
        receipt_number = await generate_receipt_number()

        payment = OrderPayment(
            order_id=order.id,
            order_number=order.order_number,
            customer_name=order.customer_name,
            customer_phone=order.customer_phone,
            amount=order_data.advance_amount,
            payment_method=order_data.advance_payment_method,
            receipt_number=receipt_number,
            order_total=order.grand_total,
            previous_paid=0,
            total_paid_after=order_data.advance_amount,
            balance_after=order.grand_total - order_data.advance_amount,
            notes=order_data.advance_notes or "Advance payment",
            received_by=current_user["id"],
            received_by_name=current_user.get("username")
        )

        await database.db.order_payments.insert_one(payment.dict())

        # Update order payment tracking
        await database.db.orders.update_one(
            {"id": order.id},
            {"$set": {
                "total_paid": order_data.advance_amount,
                "balance_remaining": order.grand_total - order_data.advance_amount,
                "payment_count": 1,
                "payment_percentage": round((order_data.advance_amount / order.grand_total) * 100, 2)
            }}
        )

        # Re-fetch order with updated payment info
        order_dict = await database.db.orders.find_one({"id": order.id})
        order = Order(**order_dict)

    # Audit log
    await create_audit_log(
        action="create",
        resource_type="order",
        resource_id=order.id,
        user=current_user,
        details={
            "order_number": order.order_number,
            "customer": order.customer_name,
            "items_count": len(order_items),
            "grand_total": order.grand_total,
            "advance": order_data.advance_amount or 0
        }
    )

    # 📱 Send WhatsApp order confirmation
    try:
        from app.services.whatsapp_service import (
            send_whatsapp_message,
            format_order_confirmation_message,
            NotificationType
        )

        message = format_order_confirmation_message(order.dict())
        whatsapp_result = await send_whatsapp_message(
            phone=order.customer_phone,
            message=message,
            notification_type=NotificationType.ORDER_CONFIRMATION
        )

        if whatsapp_result.get("success"):
            logging.info(f"✅ WhatsApp order confirmation sent to {order.customer_phone}")
        else:
            logging.warning(f"⚠️ WhatsApp failed: {whatsapp_result.get('error')}")

    except Exception as e:
        logging.error(f"❌ WhatsApp notification error: {e}")
        # Don't fail order creation if WhatsApp fails

    logging.info(f"Order {order_number} created for {order.customer_name} - {len(order_items)} items, Total: ₹{order.grand_total}")

    return order


@router.get("/orders/{order_id}", response_model=Order)
async def get_order(
    order_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """Get order details by ID"""
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return Order(**order)


@router.get("/orders/by-number/{order_number}", response_model=Order)
async def get_order_by_number(
    order_number: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """Get order details by order number (NJ-2025-0001)"""
    order = await database.db.orders.find_one({
        "order_number": order_number.upper(),
        "deleted_at": None
    })
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return Order(**order)


@router.get("/orders")
async def list_orders(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    customer_phone: Optional[str] = None,
    customer_name: Optional[str] = None,
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    sort_by: str = "created_at",
    sort_order: int = -1,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List orders with filtering and pagination.

    Filters:
    - status: booked, in_progress, ready, delivered, on_hold, cancelled
    - customer_phone: Phone number filter
    - customer_name: Name search (partial match)
    - from_date/to_date: Date range filter
    """
    query = {"deleted_at": None}

    if status:
        query["status"] = status
    if customer_phone:
        query["customer_phone"] = {"$regex": customer_phone}
    if customer_name:
        query["customer_name"] = {"$regex": customer_name, "$options": "i"}
    if from_date:
        query["order_date"] = {"$gte": from_date}
    if to_date:
        if "order_date" in query:
            query["order_date"]["$lte"] = to_date
        else:
            query["order_date"] = {"$lte": to_date}

    result = await paginate_results(
        collection=database.db.orders,
        query=query,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        sort_order=sort_order
    )

    # Convert 'items' to 'orders' for frontend compatibility
    result["orders"] = [Order(**o).dict() for o in result["items"]]
    del result["items"]
    return result


@router.put("/orders/{order_id}", response_model=Order)
async def update_order(
    order_id: str,
    order_data: OrderUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update order details (not items)"""
    existing = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    update_dict = {k: v for k, v in order_data.dict().items() if v is not None}
    update_dict["updated_at"] = get_ist_now_isoformat()
    update_dict["updated_by"] = current_user["id"]

    # Handle status change
    if order_data.status and order_data.status != existing["status"]:
        status_entry = {
            "status": order_data.status,
            "timestamp": get_ist_now_isoformat(),
            "by": current_user.get("username"),
            "notes": order_data.status_notes or f"Status changed to {order_data.status}"
        }
        update_dict["status_history"] = existing.get("status_history", []) + [status_entry]

        # Log change
        change = OrderChange(
            order_id=order_id,
            order_number=existing["order_number"],
            change_type=ChangeType.OTHER,
            field_name="status",
            old_value=existing["status"],
            new_value=order_data.status,
            reason=order_data.status_notes,
            created_by=current_user["id"],
            created_by_name=current_user.get("username")
        )
        await database.db.order_changes.insert_one(change.dict())

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": update_dict}
    )

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.delete("/orders/{order_id}")
async def cancel_order(
    order_id: str,
    force: bool = Query(False, description="Permanently delete order (cannot be undone)"),
    reason: str = Query(None, min_length=10, description="Cancellation reason"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Cancel/soft-delete an order, or permanently delete with force=true.

    Admin only. Requires reason for soft delete.
    """
    # For force delete, find any order (even already deleted)
    if force:
        existing = await database.db.orders.find_one({"id": order_id})
    else:
        existing = await database.db.orders.find_one({"id": order_id, "deleted_at": None})

    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    # FORCE DELETE: Permanently delete order and all related data
    if force:
        logging.warning(f"🔥 FORCE DELETE requested for order {order_id} by {current_user.get('username')}")

        # STEP 1: Collect all image URLs from the order (for R2 deletion AFTER database cleanup)
        images_to_delete = []

        # Collect design images from order items
        for item in existing.get("items", []):
            if item.get("design_images"):
                images_to_delete.extend(item["design_images"])

        # Collect delivery photos
        if existing.get("delivery_photos"):
            images_to_delete.extend(existing["delivery_photos"])

        # Collect delivery signature image
        if existing.get("delivery_signature_image"):
            images_to_delete.append(existing["delivery_signature_image"])

        logging.info(f"📋 Collected {len(images_to_delete)} images for R2 cleanup after database deletion")

        # STEP 2: Delete from DATABASE FIRST (most critical - prevents broken references)
        try:
            # Delete all related payment records
            payments_result = await database.db.order_payments.delete_many({"order_id": order_id})
            logging.info(f"✅ Deleted {payments_result.deleted_count} payment records from database")

            # Delete the order itself from database
            await database.db.orders.delete_one({"id": order_id})
            logging.info(f"✅ Deleted order {existing['order_number']} from database")

        except Exception as e:
            logging.error(f"❌ CRITICAL: Database deletion failed for order {order_id}: {e}")
            raise HTTPException(
                status_code=500,
                detail=f"Failed to delete order from database: {str(e)}"
            )

        # STEP 3: Now delete images from R2 (best effort - won't block if fails)
        r2_deleted = 0
        r2_failed = 0
        r2_failed_urls = []

        if images_to_delete:
            logging.info(f"🗑️ Starting R2 cleanup: {len(images_to_delete)} images...")
            try:
                deletion_result = delete_files_from_r2(images_to_delete)
                r2_deleted = deletion_result.get("deleted", 0)
                r2_failed = deletion_result.get("failed", 0)
                r2_failed_urls = deletion_result.get("failed_urls", [])

                if r2_failed > 0:
                    # Log failed deletions for manual cleanup
                    logging.error(f"⚠️ R2 CLEANUP FAILED: {r2_failed} images NOT deleted from R2!")
                    logging.error(f"💰 COST WARNING: {r2_failed} orphaned images in R2 storage for order {existing['order_number']}")
                    logging.error(f"🔧 Manual cleanup URLs logged in audit trail")
                else:
                    logging.info(f"✅ R2 cleanup complete: {r2_deleted}/{len(images_to_delete)} images deleted successfully")

            except Exception as e:
                logging.error(f"❌ R2 deletion exception: {e}")
                logging.error(f"💰 URGENT: {len(images_to_delete)} images may be orphaned in R2!")
                r2_failed_urls = images_to_delete  # Assume all failed
                # Don't raise - database is already clean, R2 cleanup can be done manually

        # STEP 4: Create audit log with detailed R2 cleanup info
        await create_audit_log(
            action="force_delete",
            resource_type="order",
            resource_id=order_id,
            user=current_user,
            details={
                "order_number": existing["order_number"],
                "warning": "PERMANENTLY DELETED",
                "images_deleted_from_r2": r2_deleted,
                "images_failed_r2": r2_failed,
                "payments_deleted": payments_result.deleted_count,
                "orphaned_r2_urls": r2_failed_urls,  # For manual cleanup
                "r2_cleanup_status": "complete" if r2_failed == 0 else "FAILED - MANUAL CLEANUP NEEDED"
            }
        )

        return {
            "message": f"Order '{existing['order_number']}' PERMANENTLY deleted (force=true)",
            "order_number": existing["order_number"],
            "images_deleted": r2_deleted,
            "images_failed": r2_failed,
            "payments_deleted": payments_result.deleted_count
        }

    # SOFT DELETE: Mark as cancelled
    if not reason:
        raise HTTPException(status_code=400, detail="Cancellation reason is required for soft delete")

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "status": OrderStatus.CANCELLED,
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user["id"],
            "cancellation_reason": reason,
            "status_history": existing.get("status_history", []) + [{
                "status": "cancelled",
                "timestamp": get_ist_now_isoformat(),
                "by": current_user.get("username"),
                "notes": reason
            }]
        }}
    )

    await create_audit_log(
        action="cancel",
        resource_type="order",
        resource_id=order_id,
        user=current_user,
        details={"reason": reason, "order_number": existing["order_number"]}
    )

    return {"message": "Order cancelled", "order_number": existing["order_number"]}


# ============== ORDER ITEMS ==============

@router.post("/orders/{order_id}/items", response_model=Order)
async def add_order_item(
    order_id: str,
    item_data: OrderItemCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Add a new item to an existing order"""
    existing = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing["status"] in ["delivered", "cancelled"]:
        raise HTTPException(status_code=400, detail="Cannot modify delivered/cancelled orders")

    # Get rate for purity
    if not item_data.locked_gold_rate:
        locked_rate = await get_rate_for_purity(item_data.purity)
    else:
        locked_rate = item_data.locked_gold_rate

    new_item = OrderItem(
        item_type=item_data.item_type,
        item_type_custom=item_data.item_type_custom,
        description=item_data.description,
        description_english=item_data.description_english,
        purity=item_data.purity,
        estimated_weight_grams=item_data.estimated_weight_grams,
        size=item_data.size,
        quantity=item_data.quantity,
        has_stones=item_data.has_stones,
        stone_type=item_data.stone_type,
        stone_color=item_data.stone_color,
        stone_details=item_data.stone_details,
        locked_gold_rate=locked_rate,
        making_charge_type=item_data.making_charge_type,
        making_rate_per_gram=item_data.making_rate_per_gram,
        making_charges_fixed=item_data.making_charges_fixed,
        stone_charges=item_data.stone_charges,
        hallmark_charges=item_data.hallmark_charges,
        other_charges=item_data.other_charges,
        other_charges_description=item_data.other_charges_description,
        design_images=item_data.design_images,
        design_notes=item_data.design_notes
    )

    # Add item to order
    items = [OrderItem(**i) for i in existing["items"]]
    items.append(new_item)

    # Recalculate totals
    order = Order(**{**existing, "items": items})

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "items": [i.dict() for i in items],
            "total_items_count": order.total_items_count,
            "total_weight_grams": order.total_weight_grams,
            "total_gold_value": order.total_gold_value,
            "total_making_charges": order.total_making_charges,
            "total_stone_charges": order.total_stone_charges,
            "total_hallmark_charges": order.total_hallmark_charges,
            "total_other_charges": order.total_other_charges,
            "subtotal": order.subtotal,
            "grand_total": order.grand_total,
            "balance_remaining": order.balance_remaining,
            "updated_at": get_ist_now_isoformat(),
            "updated_by": current_user["id"]
        }}
    )

    # Log change
    change = OrderChange(
        order_id=order_id,
        order_number=existing["order_number"],
        change_type=ChangeType.ITEM_ADDED,
        field_name="items",
        old_value=str(len(existing["items"])),
        new_value=str(len(items)),
        reason=f"Added: {new_item.description}",
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )
    await database.db.order_changes.insert_one(change.dict())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.put("/orders/{order_id}/items/{item_id}", response_model=Order)
async def update_order_item(
    order_id: str,
    item_id: str,
    item_data: OrderItemUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update a specific item in an order"""
    existing = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing["status"] in ["delivered", "cancelled"]:
        raise HTTPException(status_code=400, detail="Cannot modify delivered/cancelled orders")

    # Find and update item
    items = existing["items"]
    item_found = False
    for i, item in enumerate(items):
        if item["id"] == item_id:
            item_found = True
            update_dict = {k: v for k, v in item_data.dict().items() if v is not None}
            items[i] = {**item, **update_dict}
            break

    if not item_found:
        raise HTTPException(status_code=404, detail="Item not found in order")

    # Convert to OrderItem objects and recalculate
    item_objects = [OrderItem(**i) for i in items]
    order = Order(**{**existing, "items": item_objects})

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "items": [i.dict() for i in item_objects],
            "total_items_count": order.total_items_count,
            "total_weight_grams": order.total_weight_grams,
            "total_gold_value": order.total_gold_value,
            "total_making_charges": order.total_making_charges,
            "total_stone_charges": order.total_stone_charges,
            "total_hallmark_charges": order.total_hallmark_charges,
            "total_other_charges": order.total_other_charges,
            "subtotal": order.subtotal,
            "grand_total": order.grand_total,
            "balance_remaining": order.balance_remaining,
            "updated_at": get_ist_now_isoformat(),
            "updated_by": current_user["id"]
        }}
    )

    # Log change
    change = OrderChange(
        order_id=order_id,
        order_number=existing["order_number"],
        change_type=ChangeType.ITEM_MODIFIED,
        item_id=item_id,
        field_name="item",
        old_value="modified",
        new_value=str(update_dict),
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )
    await database.db.order_changes.insert_one(change.dict())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.delete("/orders/{order_id}/items/{item_id}", response_model=Order)
async def remove_order_item(
    order_id: str,
    item_id: str,
    reason: str = Query(..., min_length=5),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Remove an item from an order"""
    existing = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing["status"] in ["delivered", "cancelled"]:
        raise HTTPException(status_code=400, detail="Cannot modify delivered/cancelled orders")

    if len(existing["items"]) <= 1:
        raise HTTPException(status_code=400, detail="Cannot remove last item. Cancel the order instead.")

    # Find and remove item
    items = [i for i in existing["items"] if i["id"] != item_id]
    if len(items) == len(existing["items"]):
        raise HTTPException(status_code=404, detail="Item not found in order")

    removed_item = next(i for i in existing["items"] if i["id"] == item_id)

    # Recalculate
    item_objects = [OrderItem(**i) for i in items]
    order = Order(**{**existing, "items": item_objects})

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "items": items,
            "total_items_count": order.total_items_count,
            "total_weight_grams": order.total_weight_grams,
            "total_gold_value": order.total_gold_value,
            "total_making_charges": order.total_making_charges,
            "total_stone_charges": order.total_stone_charges,
            "total_hallmark_charges": order.total_hallmark_charges,
            "total_other_charges": order.total_other_charges,
            "subtotal": order.subtotal,
            "grand_total": order.grand_total,
            "balance_remaining": order.balance_remaining,
            "updated_at": get_ist_now_isoformat(),
            "updated_by": current_user["id"]
        }}
    )

    # Log change
    change = OrderChange(
        order_id=order_id,
        order_number=existing["order_number"],
        change_type=ChangeType.ITEM_REMOVED,
        item_id=item_id,
        field_name="items",
        old_value=removed_item["description"],
        new_value="removed",
        reason=reason,
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )
    await database.db.order_changes.insert_one(change.dict())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


# ============== PAYMENTS (JAMA CHITTI) ==============

@router.post("/orders/{order_id}/payments", response_model=OrderPayment)
async def record_payment(
    order_id: str,
    payment_data: OrderPaymentCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Record a payment against an order (Jama Chitti).

    Creates:
    - Payment record
    - Updates order balance
    - Generates PDF receipt (Phase 2)
    """
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if order["status"] == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot pay for cancelled orders")

    # Calculate gold value if gold payment
    gold_value = None
    if payment_data.is_gold_payment and payment_data.gold_weight_grams:
        rate = payment_data.gold_rate_used or await get_rate_for_purity(
            payment_data.gold_purity or "22K"
        )
        gold_value = round(payment_data.gold_weight_grams * rate, 2)
        # Use gold value as payment amount if not specified
        if not payment_data.amount or payment_data.amount == gold_value:
            payment_data.amount = gold_value

    # Check payment doesn't exceed balance
    current_balance = order["balance_remaining"]
    if payment_data.amount > current_balance + 1:  # Small tolerance for rounding
        raise HTTPException(
            status_code=400,
            detail=f"Payment ₹{payment_data.amount} exceeds balance ₹{current_balance}"
        )

    receipt_number = await generate_receipt_number()

    payment = OrderPayment(
        order_id=order_id,
        order_number=order["order_number"],
        customer_name=order["customer_name"],
        customer_phone=order["customer_phone"],
        payment_date=payment_data.payment_date,
        amount=payment_data.amount,
        payment_method=payment_data.payment_method,
        receipt_number=receipt_number,
        order_total=order["grand_total"],
        previous_paid=order["total_paid"],
        total_paid_after=order["total_paid"] + payment_data.amount,
        balance_after=order["balance_remaining"] - payment_data.amount,
        notes=payment_data.notes,
        is_gold_payment=payment_data.is_gold_payment,
        gold_weight_grams=payment_data.gold_weight_grams,
        gold_purity=payment_data.gold_purity,
        gold_rate_used=payment_data.gold_rate_used,
        gold_value=gold_value,
        received_by=current_user["id"],
        received_by_name=current_user.get("username")
    )

    await database.db.order_payments.insert_one(payment.dict())

    # Update order
    new_total_paid = order["total_paid"] + payment_data.amount
    new_balance = order["grand_total"] - new_total_paid
    new_percentage = round((new_total_paid / order["grand_total"]) * 100, 2)

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "total_paid": new_total_paid,
            "balance_remaining": new_balance,
            "payment_percentage": new_percentage,
            "payment_count": order.get("payment_count", 0) + 1,
            "updated_at": get_ist_now_isoformat()
        }}
    )

    await create_audit_log(
        action="payment",
        resource_type="order",
        resource_id=order_id,
        user=current_user,
        details={
            "receipt_number": receipt_number,
            "amount": payment_data.amount,
            "method": payment_data.payment_method,
            "order_number": order["order_number"]
        }
    )

    logging.info(f"Payment ₹{payment_data.amount} recorded for order {order['order_number']} - Receipt: {receipt_number}")

    # 📱 Send WhatsApp payment confirmation
    try:
        from app.services.whatsapp_service import (
            send_whatsapp_message,
            format_payment_confirmation_message,
            NotificationType
        )

        # Prepare payment data for message formatting
        payment_info = {
            "order_number": order["order_number"],
            "customer_name": order["customer_name"],
            "payment_amount": payment_data.amount,
            "payment_method": payment_data.payment_method,
            "receipt_number": receipt_number,
            "total_paid": new_total_paid,
            "balance_remaining": new_balance,
            "order_total": order["grand_total"]
        }

        message = format_payment_confirmation_message(payment_info)
        whatsapp_result = await send_whatsapp_message(
            phone=order["customer_phone"],
            message=message,
            notification_type=NotificationType.PAYMENT_CONFIRMATION
        )

        if whatsapp_result.get("success"):
            logging.info(f"✅ WhatsApp payment confirmation sent to {order['customer_phone']}")
        else:
            logging.warning(f"⚠️ WhatsApp failed: {whatsapp_result.get('error')}")

    except Exception as e:
        logging.error(f"❌ WhatsApp payment notification error: {e}")
        # Don't fail payment recording if WhatsApp fails

    return payment


@router.get("/orders/{order_id}/payments")
async def get_order_payments(
    order_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get all payments for an order"""
    payments = await database.db.order_payments.find({
        "order_id": order_id
    }).sort("created_at", 1).to_list(None)

    # Return as object with "payments" key for frontend compatibility
    return {"payments": [OrderPayment(**p).dict() for p in payments]}


@router.patch("/orders/{order_id}/status")
async def update_order_status(
    order_id: str,
    new_status: OrderStatus,
    karigar_id: Optional[str] = None,
    karigar_name: Optional[str] = None,
    notes: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Update order status with workflow validation.

    Valid transitions:
    - booked → in_progress (requires karigar assignment)
    - in_progress → ready
    - ready → delivered
    - any → on_hold
    - any → cancelled
    - any → dispute
    """
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    old_status = order["status"]

    # Validate status transition
    valid_transitions = {
        "booked": ["in_progress", "on_hold", "cancelled", "dispute"],
        "in_progress": ["ready", "on_hold", "cancelled", "dispute"],
        "ready": ["delivered", "in_progress", "on_hold", "cancelled", "dispute"],
        "delivered": [],  # Final state
        "on_hold": ["booked", "in_progress", "cancelled"],
        "cancelled": [],  # Final state
        "dispute": ["booked", "in_progress", "ready", "cancelled"]
    }

    if new_status.value == old_status:
        raise HTTPException(status_code=400, detail="Order is already in this status")

    if new_status.value not in valid_transitions.get(old_status, []):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status transition from {old_status} to {new_status.value}"
        )

    # Validate karigar assignment for in_progress
    if new_status == OrderStatus.IN_PROGRESS and not karigar_name:
        raise HTTPException(
            status_code=400,
            detail="Karigar assignment is required when moving to 'in_progress' status"
        )

    # Update order status
    update_data = {
        "status": new_status.value,
        "updated_at": get_ist_now_isoformat(),
        "updated_by": current_user["id"]
    }

    # Add timestamp fields based on status
    if new_status == OrderStatus.IN_PROGRESS:
        update_data["production_started_at"] = get_ist_now_isoformat()
        update_data["assigned_karigar_id"] = karigar_id
        update_data["assigned_karigar_name"] = karigar_name
    elif new_status == OrderStatus.READY:
        update_data["production_completed_at"] = get_ist_now_isoformat()
    elif new_status == OrderStatus.DELIVERED:
        update_data["delivered_at"] = get_ist_now_isoformat()
        update_data["delivered_by"] = current_user["id"]
    elif new_status == OrderStatus.CANCELLED:
        update_data["cancelled_at"] = get_ist_now_isoformat()
        update_data["cancelled_by"] = current_user["id"]
        update_data["cancellation_reason"] = notes

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": update_data}
    )

    # Create audit log
    await create_audit_log(
        action="status_change",
        resource_type="order",
        resource_id=order_id,
        user=current_user,
        details={
            "old_status": old_status,
            "new_status": new_status.value,
            "karigar_name": karigar_name,
            "notes": notes,
            "order_number": order["order_number"]
        }
    )

    logging.info(f"Order {order['order_number']} status changed: {old_status} → {new_status.value}")

    # 📱 Send WhatsApp status update notification for key statuses
    if new_status.value in ["ready", "delivered"]:
        try:
            from app.services.whatsapp_service import (
                send_whatsapp_message,
                format_order_ready_message,
                format_status_update_message,
                NotificationType
            )

            # Use specific message template based on status
            if new_status.value == "ready":
                message_data = {
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "delivery_date": order.get("delivery_date", "Soon")
                }
                message = format_order_ready_message(message_data)
                notification_type = NotificationType.ORDER_READY
            else:  # delivered
                status_data = {
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "new_status": new_status.value,
                    "status_message": "Your order has been delivered! Thank you for choosing us."
                }
                message = format_status_update_message(status_data)
                notification_type = NotificationType.STATUS_UPDATE

            whatsapp_result = await send_whatsapp_message(
                phone=order["customer_phone"],
                message=message,
                notification_type=notification_type
            )

            if whatsapp_result.get("success"):
                logging.info(f"✅ WhatsApp status update ({new_status.value}) sent to {order['customer_phone']}")
            else:
                logging.warning(f"⚠️ WhatsApp failed: {whatsapp_result.get('error')}")

        except Exception as e:
            logging.error(f"❌ WhatsApp status notification error: {e}")
            # Don't fail status update if WhatsApp fails

    # Fetch updated order
    updated_order = await database.db.orders.find_one({"id": order_id})
    return Order(**updated_order).dict()


@router.get("/orders/{order_id}/pdf")
async def generate_order_pdf(
    order_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Generate Order Receipt PDF.

    Returns PDF as downloadable file with order details, items, and financials.
    """
    from fastapi.responses import Response
    from app.services.pdf_generator import generate_order_receipt_pdf

    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    try:
        pdf_bytes = generate_order_receipt_pdf(order)

        order_number = order.get("order_number", "order")
        filename = f"Order_{order_number}.pdf"

        logging.info(f"Generated order PDF for {order_number}")

        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Content-Type": "application/pdf"
            }
        )
    except Exception as e:
        logging.error(f"Error generating order PDF: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {str(e)}")


@router.post("/orders/{order_id}/delivery/confirm")
async def confirm_delivery(
    order_id: str,
    delivery_notes: Optional[str] = None,
    customer_feedback: Optional[str] = None,
    customer_rating: Optional[int] = None,
    delivery_signature_image: Optional[str] = None,
    delivery_photos: List[str] = [],
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Confirm order delivery with photos, signature, and feedback.

    Automatically updates order status to 'delivered'.
    """
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if order["status"] == "delivered":
        raise HTTPException(status_code=400, detail="Order already delivered")

    if order["status"] not in ["ready", "in_progress"]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot deliver order with status: {order['status']}"
        )

    # Update order with delivery details
    update_data = {
        "status": OrderStatus.DELIVERED.value,
        "actual_delivery_date": get_ist_now_isoformat(),
        "delivery_confirmed_at": get_ist_now_isoformat(),
        "delivery_confirmed_by": current_user["id"],
        "delivery_notes": delivery_notes,
        "customer_feedback": customer_feedback,
        "customer_rating": customer_rating,
        "delivery_signature_image": delivery_signature_image,
        "delivery_photos": delivery_photos,
        "updated_at": get_ist_now_isoformat(),
        "updated_by": current_user["id"]
    }

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": update_data}
    )

    # Create audit log
    await create_audit_log(
        action="delivery_confirmed",
        resource_type="order",
        resource_id=order_id,
        user=current_user,
        details={
            "order_number": order["order_number"],
            "delivery_notes": delivery_notes,
            "customer_rating": customer_rating,
            "photo_count": len(delivery_photos),
            "has_signature": bool(delivery_signature_image)
        }
    )

    logging.info(f"Order {order['order_number']} delivery confirmed by {current_user.get('name')}")

    # 📱 Send WhatsApp delivery confirmation
    try:
        from app.services.whatsapp_service import (
            send_whatsapp_message,
            format_status_update_message,
            NotificationType
        )

        delivery_data = {
            "order_number": order["order_number"],
            "customer_name": order["customer_name"],
            "new_status": "delivered",
            "status_message": "✅ Your order has been delivered! Thank you for choosing us. We hope you love your jewelry!"
        }

        if customer_rating:
            delivery_data["status_message"] += f"\n\nThank you for rating us {customer_rating}/5 ⭐"

        message = format_status_update_message(delivery_data)
        whatsapp_result = await send_whatsapp_message(
            phone=order["customer_phone"],
            message=message,
            notification_type=NotificationType.STATUS_UPDATE
        )

        if whatsapp_result.get("success"):
            logging.info(f"✅ WhatsApp delivery confirmation sent to {order['customer_phone']}")
        else:
            logging.warning(f"⚠️ WhatsApp failed: {whatsapp_result.get('error')}")

    except Exception as e:
        logging.error(f"❌ WhatsApp delivery notification error: {e}")
        # Don't fail delivery confirmation if WhatsApp fails

    # Fetch updated order
    updated_order = await database.db.orders.find_one({"id": order_id})
    return Order(**updated_order).dict()


@router.get("/orders/analytics/sales-report")
async def get_sales_analytics(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get sales analytics for a date range.

    Returns:
    - Total sales
    - Order count
    - Sales by item type
    - Sales by purity
    - Payment collection stats
    - Top customers
    """
    from datetime import datetime, timedelta

    # Default to last 30 days if no dates provided
    if not end_date:
        end_date = datetime.now().isoformat()
    if not start_date:
        start_date = (datetime.now() - timedelta(days=30)).isoformat()

    query = {
        "deleted_at": None,
        "order_date": {"$gte": start_date, "$lte": end_date}
    }

    orders = await database.db.orders.find(query).to_list(length=10000)

    # Calculate metrics
    total_orders = len(orders)
    total_sales = sum(order.get("grand_total", 0) for order in orders)
    total_collected = sum(order.get("total_paid", 0) for order in orders)
    total_pending = sum(order.get("balance_remaining", 0) for order in orders)

    # Sales by status
    status_breakdown = {}
    for order in orders:
        status = order.get("status", "unknown")
        if status not in status_breakdown:
            status_breakdown[status] = {"count": 0, "total_value": 0}
        status_breakdown[status]["count"] += 1
        status_breakdown[status]["total_value"] += order.get("grand_total", 0)

    # Sales by item type
    item_type_sales = {}
    for order in orders:
        items = order.get("items", [])
        for item in items:
            item_type = item.get("item_type", "unknown")
            if item_type not in item_type_sales:
                item_type_sales[item_type] = {"count": 0, "total_value": 0, "total_weight": 0}
            item_type_sales[item_type]["count"] += item.get("quantity", 1)
            item_type_sales[item_type]["total_value"] += item.get("item_total", 0)
            item_type_sales[item_type]["total_weight"] += item.get("estimated_weight_grams", 0) * item.get("quantity", 1)

    # Sales by purity
    purity_sales = {}
    for order in orders:
        items = order.get("items", [])
        for item in items:
            purity = item.get("purity", "unknown")
            if purity not in purity_sales:
                purity_sales[purity] = {"count": 0, "total_value": 0, "total_weight": 0}
            purity_sales[purity]["count"] += item.get("quantity", 1)
            purity_sales[purity]["total_value"] += item.get("item_total", 0)
            purity_sales[purity]["total_weight"] += item.get("estimated_weight_grams", 0) * item.get("quantity", 1)

    # Top customers
    customer_sales = {}
    for order in orders:
        customer_name = order.get("customer_name", "Unknown")
        if customer_name not in customer_sales:
            customer_sales[customer_name] = {
                "customer_phone": order.get("customer_phone"),
                "order_count": 0,
                "total_value": 0,
                "total_paid": 0
            }
        customer_sales[customer_name]["order_count"] += 1
        customer_sales[customer_name]["total_value"] += order.get("grand_total", 0)
        customer_sales[customer_name]["total_paid"] += order.get("total_paid", 0)

    # Sort top customers by total value
    top_customers = sorted(
        [{"name": k, **v} for k, v in customer_sales.items()],
        key=lambda x: x["total_value"],
        reverse=True
    )[:10]

    return {
        "period": {
            "start_date": start_date,
            "end_date": end_date
        },
        "summary": {
            "total_orders": total_orders,
            "total_sales": round(total_sales, 2),
            "total_collected": round(total_collected, 2),
            "total_pending": round(total_pending, 2),
            "collection_percentage": round((total_collected / total_sales * 100) if total_sales > 0 else 0, 2),
            "average_order_value": round(total_sales / total_orders, 2) if total_orders > 0 else 0
        },
        "by_status": status_breakdown,
        "by_item_type": item_type_sales,
        "by_purity": purity_sales,
        "top_customers": top_customers
    }


@router.get("/orders/analytics/pending-collections")
async def get_pending_collections(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get list of orders with pending payments.

    Sorted by balance amount (highest first).
    """
    query = {
        "deleted_at": None,
        "status": {"$nin": ["cancelled", "delivered"]},
        "balance_remaining": {"$gt": 0}
    }

    orders = await database.db.orders.find(query).to_list(length=1000)

    # Sort by balance remaining (highest first)
    orders_sorted = sorted(
        orders,
        key=lambda x: x.get("balance_remaining", 0),
        reverse=True
    )

    pending_orders = []
    for order in orders_sorted:
        pending_orders.append({
            "id": order["id"],
            "order_number": order["order_number"],
            "customer_name": order["customer_name"],
            "customer_phone": order["customer_phone"],
            "order_date": order["order_date"],
            "expected_delivery_date": order.get("expected_delivery_date"),
            "status": order["status"],
            "grand_total": order["grand_total"],
            "total_paid": order["total_paid"],
            "balance_remaining": order["balance_remaining"],
            "payment_percentage": order.get("payment_percentage", 0)
        })

    total_pending = sum(o["balance_remaining"] for o in pending_orders)

    return {
        "total_pending_amount": round(total_pending, 2),
        "pending_orders_count": len(pending_orders),
        "orders": pending_orders
    }


@router.get("/order-payments/{payment_id}/pdf")
async def generate_payment_pdf(
    payment_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Generate Jama Chitti PDF for a payment.

    Returns PDF as downloadable file.
    """
    from fastapi.responses import Response
    from app.services.pdf_generator import generate_jama_chitti_pdf

    payment = await database.db.order_payments.find_one({"id": payment_id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")

    order = await database.db.orders.find_one({"id": payment["order_id"]})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    try:
        pdf_bytes = generate_jama_chitti_pdf(payment, order)

        # Update payment record with PDF generation info
        await database.db.order_payments.update_one(
            {"id": payment_id},
            {"$set": {
                "pdf_generated": True,
                "pdf_generated_at": get_ist_now_isoformat()
            }}
        )

        receipt_number = payment.get("receipt_number", "receipt")
        filename = f"JamaChitti_{receipt_number}.pdf"

        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"attachment; filename={filename}"
            }
        )
    except Exception as e:
        logging.error(f"Failed to generate Jama Chitti PDF: {str(e)}")
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {str(e)}")


@router.get("/order-payments/by-receipt/{receipt_number}", response_model=OrderPayment)
async def get_payment_by_receipt(
    receipt_number: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment by receipt number (JC-2025-0001)"""
    payment = await database.db.order_payments.find_one({
        "receipt_number": receipt_number.upper()
    })
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    return OrderPayment(**payment)


@router.get("/order-payments")
async def list_all_payments(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    customer_phone: Optional[str] = None,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List all order payments with filtering and pagination.

    For accounts and reporting purposes.
    """
    query = {}

    if from_date:
        query["payment_date"] = {"$gte": from_date}
    if to_date:
        if "payment_date" in query:
            query["payment_date"]["$lte"] = to_date
        else:
            query["payment_date"] = {"$lte": to_date}
    if customer_phone:
        query["customer_phone"] = {"$regex": customer_phone}

    result = await paginate_results(
        collection=database.db.order_payments,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )

    # Add totals
    total_amount = 0
    for p in result["items"]:
        total_amount += p.get("amount", 0)

    result["items"] = [OrderPayment(**p).dict() for p in result["items"]]
    result["page_total_amount"] = total_amount

    return result


@router.get("/order-payments/today-summary")
async def get_today_payment_summary(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get summary of today's payments for dashboard"""
    today = date.today().isoformat()

    pipeline = [
        {"$match": {"payment_date": today}},
        {"$group": {
            "_id": "$payment_method",
            "count": {"$sum": 1},
            "total": {"$sum": "$amount"}
        }}
    ]

    results = await database.db.order_payments.aggregate(pipeline).to_list(None)

    summary = {
        "date": today,
        "total_payments": 0,
        "total_amount": 0,
        "by_method": {}
    }

    for r in results:
        summary["total_payments"] += r["count"]
        summary["total_amount"] += r["total"]
        summary["by_method"][r["_id"]] = {
            "count": r["count"],
            "amount": r["total"]
        }

    return summary


# ============== CHANGE LOG ==============

@router.post("/orders/{order_id}/changes", response_model=OrderChange)
async def log_order_change(
    order_id: str,
    change_data: OrderChangeCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Log a change/modification to an order"""
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    change = OrderChange(
        order_id=order_id,
        order_number=order["order_number"],
        change_type=change_data.change_type,
        item_id=change_data.item_id,
        field_name=change_data.field_name,
        old_value=change_data.old_value,
        new_value=change_data.new_value,
        reason=change_data.reason,
        requested_by=change_data.requested_by,
        images=change_data.images,
        voice_note=change_data.voice_note,
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )

    await database.db.order_changes.insert_one(change.dict())
    return change


@router.get("/orders/{order_id}/changes", response_model=List[OrderChange])
async def get_order_changes(
    order_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get all changes/modifications for an order"""
    changes = await database.db.order_changes.find({
        "order_id": order_id
    }).sort("change_date", -1).to_list(None)

    return [OrderChange(**c) for c in changes]


# ============== KARIGAR ASSIGNMENT ==============

@router.put("/orders/{order_id}/items/{item_id}/assign-karigar")
async def assign_karigar_to_item(
    order_id: str,
    item_id: str,
    karigar_id: str = Query(...),
    notes: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Assign a karigar to a specific order item"""
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Verify karigar exists
    karigar = await database.db.users.find_one({"id": karigar_id, "role": "karigar"})
    if not karigar:
        raise HTTPException(status_code=404, detail="Karigar not found")

    # Find and update item
    items = order["items"]
    item_found = False
    for i, item in enumerate(items):
        if item["id"] == item_id:
            item_found = True
            items[i]["assigned_karigar_id"] = karigar_id
            items[i]["assigned_karigar_name"] = karigar.get("username")
            items[i]["karigar_notes"] = notes
            if item["item_status"] == "pending":
                items[i]["item_status"] = "in_progress"
                items[i]["production_started_at"] = get_ist_now_isoformat()
            break

    if not item_found:
        raise HTTPException(status_code=404, detail="Item not found in order")

    # Check if order status should change
    any_in_progress = any(i["item_status"] == "in_progress" for i in items)
    new_order_status = order["status"]
    if any_in_progress and order["status"] == "booked":
        new_order_status = "in_progress"

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "items": items,
            "status": new_order_status,
            "production_started_at": get_ist_now_isoformat() if new_order_status == "in_progress" else order.get("production_started_at"),
            "updated_at": get_ist_now_isoformat(),
            "updated_by": current_user["id"]
        }}
    )

    return {
        "message": f"Karigar {karigar.get('username')} assigned to item",
        "item_id": item_id,
        "karigar_id": karigar_id
    }


@router.put("/orders/{order_id}/items/{item_id}/complete")
async def mark_item_complete(
    order_id: str,
    item_id: str,
    actual_weight: Optional[float] = None,
    notes: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """Mark an order item as completed by karigar"""
    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    items = order["items"]
    for i, item in enumerate(items):
        if item["id"] == item_id:
            items[i]["item_status"] = "completed"
            items[i]["production_completed_at"] = get_ist_now_isoformat()
            if actual_weight:
                items[i]["actual_weight_grams"] = actual_weight
            if notes:
                items[i]["karigar_notes"] = (items[i].get("karigar_notes") or "") + f"\n{notes}"
            break

    # Check if all items are complete
    all_complete = all(i["item_status"] in ["completed", "ready"] for i in items)
    new_order_status = "ready" if all_complete else order["status"]

    await database.db.orders.update_one(
        {"id": order_id},
        {"$set": {
            "items": items,
            "status": new_order_status,
            "all_items_ready": all_complete,
            "production_completed_at": get_ist_now_isoformat() if all_complete else None,
            "updated_at": get_ist_now_isoformat()
        }}
    )

    return {
        "message": "Item marked as completed",
        "all_items_ready": all_complete,
        "order_status": new_order_status
    }


# ============== DASHBOARD & ANALYTICS ==============

@router.get("/orders/dashboard/summary", response_model=OrderSummary)
async def get_order_summary(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get order dashboard summary"""
    today = date.today()
    week_end = today + timedelta(days=7)
    month_end = today + timedelta(days=30)

    # Status counts
    pipeline = [
        {"$match": {"deleted_at": None}},
        {"$group": {
            "_id": "$status",
            "count": {"$sum": 1},
            "total_value": {"$sum": "$grand_total"},
            "total_collected": {"$sum": "$total_paid"},
            "total_pending": {"$sum": "$balance_remaining"}
        }}
    ]

    results = await database.db.orders.aggregate(pipeline).to_list(None)

    summary = OrderSummary()
    active_statuses = ["booked", "in_progress", "ready"]

    for r in results:
        status = r["_id"]
        count = r["count"]

        if status == "booked":
            summary.booked = count
        elif status == "in_progress":
            summary.in_progress = count
        elif status == "ready":
            summary.ready = count
        elif status == "delivered":
            summary.delivered = count
        elif status == "on_hold":
            summary.on_hold = count
        elif status == "cancelled":
            summary.cancelled = count

        # Track active orders (not delivered/cancelled)
        if status in active_statuses:
            summary.active_orders_count += count
            summary.active_orders_value += r["total_value"]

        summary.total_order_value += r["total_value"]
        summary.total_collected += r["total_collected"]
        summary.total_pending += r["total_pending"]

    summary.total_orders = sum([
        summary.booked, summary.in_progress, summary.ready,
        summary.delivered, summary.on_hold, summary.cancelled
    ])

    # Pending collections (same as total_pending)
    summary.pending_collections = summary.total_pending

    # Due counts
    summary.due_this_week = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {
            "$gte": today.isoformat(),
            "$lte": week_end.isoformat()
        }
    })

    summary.due_this_month = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {
            "$gte": today.isoformat(),
            "$lte": month_end.isoformat()
        }
    })

    # Overdue
    summary.overdue = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {"$lt": today.isoformat()}
    })
    summary.overdue_count = summary.overdue  # Duplicate for frontend compatibility

    # Low advance (less than 30% paid)
    summary.low_advance_orders = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "payment_percentage": {"$lt": 30}
    })

    # Calculate inventory weight by purity from active orders
    inventory_pipeline = [
        {"$match": {
            "deleted_at": None,
            "status": {"$in": ["booked", "in_progress"]}
        }},
        {"$unwind": "$items"},
        {"$group": {
            "_id": "$items.purity",
            "total_weight": {"$sum": "$items.estimated_weight_grams"}
        }}
    ]

    inventory_results = await database.db.orders.aggregate(inventory_pipeline).to_list(None)

    for inv in inventory_results:
        purity = inv["_id"]
        weight = inv["total_weight"] or 0
        summary.inventory_weight += weight

        if purity in ["22K", "22 KT", "916"]:
            summary.inventory_22k += weight
        elif purity in ["18K", "18 KT", "750"]:
            summary.inventory_18k += weight
        elif purity in ["24K", "24 KT", "999"]:
            summary.inventory_24k += weight
        elif purity in ["20K", "20 KT"]:
            summary.inventory_20k += weight

    # Production percentage (orders on schedule)
    total_active = summary.active_orders_count
    if total_active > 0:
        on_schedule = total_active - summary.overdue
        summary.production_percentage = round((on_schedule / total_active) * 100, 1)
    else:
        summary.production_percentage = 100.0

    return summary


@router.get("/orders/dashboard/due-soon")
async def get_orders_due_soon(
    days: int = Query(7, ge=1, le=30),
    limit: int = Query(20, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get orders due within the next N days"""
    today = date.today()
    end_date = today + timedelta(days=days)

    orders = await database.db.orders.find({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {
            "$gte": (today - timedelta(days=7)).isoformat(),  # Include week overdue
            "$lte": end_date.isoformat()
        }
    }).sort("expected_delivery_date", 1).limit(limit).to_list(None)

    result = []
    for o in orders:
        delivery_date = date.fromisoformat(o["expected_delivery_date"].split("T")[0])
        days_until = (delivery_date - today).days
        is_overdue = days_until < 0

        # Determine urgency
        if is_overdue:
            urgent = "critical"
        elif days_until <= 2:
            urgent = "warning"
        else:
            urgent = "normal"

        # Items summary
        items = o.get("items", [])
        if len(items) <= 2:
            items_summary = ", ".join([i.get("description", i.get("item_type", "Item"))[:30] for i in items])
        else:
            items_summary = f"{len(items)} items: {items[0].get('description', 'Item')[:20]}..."

        result.append(OrderDueItem(
            id=o["id"],
            order_number=o["order_number"],
            customer_name=o["customer_name"],
            customer_phone=o["customer_phone"],
            items_summary=items_summary,
            total_weight=o.get("total_weight_grams", 0),
            grand_total=o.get("grand_total", 0),
            balance_remaining=o.get("balance_remaining", 0),
            payment_percentage=o.get("payment_percentage", 0),
            expected_delivery_date=o["expected_delivery_date"],
            days_until_delivery=days_until,
            status=o["status"],
            is_overdue=is_overdue,
            is_low_advance=o.get("payment_percentage", 0) < 30,
            urgent_level=urgent
        ))

    # Return as object with "orders" key for frontend compatibility
    return {"orders": [item.dict() for item in result]}


@router.get("/orders/dashboard/by-karigar")
async def get_orders_by_karigar(
    karigar_id: Optional[str] = None,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get order items grouped by karigar assignment"""
    match_stage = {
        "deleted_at": None,
        "status": {"$in": ["booked", "in_progress"]}
    }

    pipeline = [
        {"$match": match_stage},
        {"$unwind": "$items"},
        {"$match": {"items.item_status": {"$ne": "completed"}}}
    ]

    if karigar_id:
        pipeline.append({"$match": {"items.assigned_karigar_id": karigar_id}})

    pipeline.extend([
        {"$group": {
            "_id": "$items.assigned_karigar_id",
            "karigar_name": {"$first": "$items.assigned_karigar_name"},
            "items_count": {"$sum": 1},
            "total_weight": {"$sum": "$items.estimated_weight_grams"},
            "items": {"$push": {
                "order_number": "$order_number",
                "customer_name": "$customer_name",
                "item_id": "$items.id",
                "description": "$items.description",
                "weight": "$items.estimated_weight_grams",
                "purity": "$items.purity",
                "status": "$items.item_status",
                "delivery_date": "$expected_delivery_date"
            }}
        }},
        {"$sort": {"items_count": -1}}
    ])

    results = await database.db.orders.aggregate(pipeline).to_list(None)

    return results


# ============== SCAN/OCR ORDER (Phase 5) ==============

@router.post("/orders/scan/upload")
async def upload_order_scan(
    file: bytes = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Upload scanned order book page for OCR processing.

    PHASE 5 IMPLEMENTATION NOTES:
    1. Accept image upload (JPEG/PNG)
    2. Upload to R2 storage
    3. Return image URL for OCR processing

    Next agent: Add actual file upload handling using UploadFile
    """
    # TODO: Implement file upload to R2
    # Reference: backend/app/routers/files.py for R2 upload pattern

    return {
        "message": "Scan upload endpoint ready for implementation",
        "status": "scaffold",
        "next_steps": [
            "1. Accept UploadFile parameter",
            "2. Upload to R2 using r2_service",
            "3. Return image_url for OCR processing"
        ]
    }


@router.post("/orders/scan/extract")
async def extract_order_from_scan(
    image_url: str = Query(..., description="R2 URL of scanned image"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Extract order details from scanned image using OCR.

    PHASE 5 IMPLEMENTATION NOTES:

    OCR Options:
    1. Tesseract (local, free) - pip install pytesseract
    2. Google Cloud Vision (paid, better for Gujarati)
    3. Azure Computer Vision (paid)

    Expected output:
    {
        "raw_text": "Full OCR text",
        "extracted": {
            "customer_name": "Detected name",
            "customer_phone": "Detected phone",
            "items": [
                {"description": "...", "weight": 0, "purity": "22K"}
            ],
            "total_amount": 0,
            "delivery_date": "YYYY-MM-DD"
        },
        "confidence": 0.85,
        "needs_review": true
    }
    """
    # TODO: Implement OCR extraction
    # 1. Download image from R2
    # 2. Run OCR (Tesseract or Cloud Vision)
    # 3. Parse text to extract structured data
    # 4. Use Claude/GPT for intelligent extraction if needed

    return {
        "message": "OCR extraction endpoint ready for implementation",
        "status": "scaffold",
        "image_url": image_url,
        "extracted": {
            "customer_name": None,
            "customer_phone": None,
            "items": [],
            "delivery_date": None,
            "confidence": 0,
            "raw_text": ""
        },
        "next_steps": [
            "1. Install pytesseract or configure Cloud Vision",
            "2. Download image from R2",
            "3. Run OCR and extract text",
            "4. Parse text using regex or AI",
            "5. Return structured data for user review"
        ]
    }


@router.post("/orders/scan/confirm")
async def confirm_scanned_order(
    extracted_data: dict,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Confirm and save order from scanned/extracted data.

    User reviews extracted data, makes corrections, then confirms.
    This endpoint creates the actual order from the reviewed data.
    """
    # This would call the regular create_order function with source="scan"
    # extracted_data should match OrderCreate schema

    return {
        "message": "Ready to create order from scanned data",
        "status": "scaffold",
        "next_steps": [
            "1. Validate extracted_data against OrderCreate schema",
            "2. Call create_order with source='scan'",
            "3. Store reference to original scanned image"
        ]
    }


# ============== VOICE ORDER (Phase 7) ==============

@router.post("/orders/voice/upload")
async def upload_voice_recording(
    file: bytes = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Upload voice recording for order creation.

    PHASE 7 IMPLEMENTATION NOTES:
    1. Accept audio file (MP3, WAV, M4A, WebM)
    2. Upload to R2 storage
    3. Return audio URL for transcription

    Father uses Google Voice typing in Gujarati on phone.
    Audio recordings are a backup/alternative input method.
    """
    # TODO: Implement audio upload to R2
    # Reference: backend/app/routers/files.py for upload pattern

    return {
        "message": "Voice upload endpoint ready for implementation",
        "status": "scaffold",
        "next_steps": [
            "1. Accept UploadFile for audio",
            "2. Upload to R2",
            "3. Return audio_url for transcription"
        ]
    }


@router.post("/orders/voice/transcribe")
async def transcribe_voice_recording(
    audio_url: str = Query(..., description="R2 URL of audio file"),
    language: str = Query("gu", description="Language code: gu (Gujarati), hi (Hindi), en (English)"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Transcribe voice recording to text.

    PHASE 7 IMPLEMENTATION NOTES:

    Transcription Options:
    1. OpenAI Whisper (best for multilingual)
       - pip install openai
       - client.audio.transcriptions.create(file, model="whisper-1")

    2. Google Speech-to-Text (good for Gujarati)
       - pip install google-cloud-speech

    3. Azure Speech Services
       - pip install azure-cognitiveservices-speech
    """
    # TODO: Implement transcription
    # 1. Download audio from R2
    # 2. Send to Whisper/Google/Azure
    # 3. Return transcribed text

    return {
        "message": "Voice transcription endpoint ready for implementation",
        "status": "scaffold",
        "audio_url": audio_url,
        "language": language,
        "transcription": {
            "text": "",
            "confidence": 0,
            "language_detected": ""
        },
        "next_steps": [
            "1. Install openai or google-cloud-speech",
            "2. Download audio from R2",
            "3. Send to transcription API",
            "4. Return text for extraction"
        ]
    }


@router.post("/orders/voice/extract")
async def extract_order_from_voice(
    transcription: str = Query(..., description="Transcribed text from voice"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Extract structured order data from voice transcription using AI.

    PHASE 7 IMPLEMENTATION NOTES:

    Uses Claude or GPT to parse natural language into structured order.

    Example input (Gujarati transliterated):
    "Rameshbhai Patel no order che, phone 9876543210,
     chalis gram vees karat no half set, making panso per gram,
     das gram bavis karat ni ring with ruby,
     delivery June pandras"

    Expected output:
    {
        "customer_name": "Rameshbhai Patel",
        "customer_phone": "9876543210",
        "items": [
            {
                "description": "40 gram 20K Half Set",
                "weight": 40,
                "purity": "20K",
                "making_rate": 500
            },
            {
                "description": "10 gram 22K Ring with Ruby",
                "weight": 10,
                "purity": "22K",
                "has_stones": true,
                "stone_type": "Ruby"
            }
        ],
        "delivery_date": "2025-06-15"
    }
    """
    # TODO: Implement AI extraction
    # 1. Send transcription to Claude/GPT with extraction prompt
    # 2. Parse JSON response
    # 3. Validate and normalize data
    # 4. Return for user review

    ai_prompt = '''
You are extracting jewellery order details from a Gujarati/Hindi/English transcript.

Extract the following:
- Customer name (look for names like "Rameshbhai", "Patel", etc.)
- Phone number (10-digit Indian mobile)
- Items with:
  - Description
  - Weight in grams
  - Purity (22K, 18K, 20K, 24K, 14K)
  - Making charges (per gram or fixed)
  - Stone details if mentioned
- Expected delivery date

Return valid JSON only.

Transcript:
{transcription}
'''

    return {
        "message": "AI extraction endpoint ready for implementation",
        "status": "scaffold",
        "transcription": transcription,
        "extracted": {
            "customer_name": None,
            "customer_phone": None,
            "items": [],
            "delivery_date": None,
            "confidence": 0
        },
        "ai_prompt_template": ai_prompt,
        "next_steps": [
            "1. Install anthropic or openai SDK",
            "2. Send transcription with extraction prompt",
            "3. Parse JSON response",
            "4. Return structured data for user review"
        ]
    }


@router.post("/orders/voice/confirm")
async def confirm_voice_order(
    extracted_data: dict,
    audio_url: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Confirm and save order from voice-extracted data.

    User reviews extracted data, makes corrections, then confirms.
    Stores reference to original audio for audit.
    """
    # This would call create_order with source="voice"
    # and store audio_url in voice_recordings array

    return {
        "message": "Ready to create order from voice data",
        "status": "scaffold",
        "next_steps": [
            "1. Validate extracted_data against OrderCreate schema",
            "2. Call create_order with source='voice'",
            "3. Store audio_url in voice_recordings array"
        ]
    }
