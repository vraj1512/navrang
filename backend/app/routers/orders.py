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
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from datetime import date, timedelta, datetime
from decimal import Decimal
from typing import Optional, List
import hashlib
import json
import logging
import re
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

# Import rate limiter
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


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
from app.dependencies import (
    get_current_user, require_role, require_order_access, verify_firm_access,
    firm_scope_filter, require_document_firm, session_firm,
)
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from app.utils.audit import create_audit_log
from app.utils.gold_rates import GOLD_21K_FACTOR
from app.utils.money_utils import money_round, to_decimal
from app.utils.doc_utils import sanitize_doc
from app.utils.pagination import paginate_results
from app.services.r2_service import delete_files_from_r2
from app.utils.security import validate_field_name, sanitize_mongodb_input

# SECURITY: Whitelist of allowed sort fields for orders endpoint
ALLOWED_ORDER_SORT_FIELDS = [
    "created_at", "updated_at", "order_date", "expected_delivery_date",
    "grand_total", "balance_remaining", "total_paid", "payment_percentage",
    "total_weight_grams", "customer_name", "order_number", "status",
    "actual_delivery_date", "delivery_date"
]

router = APIRouter(tags=["Orders"])


def _order_firm_filter(firm_id: str) -> dict:
    return firm_scope_filter(firm_id)


async def _scoped_order_or_404(
    order_id: str,
    firm_id: Optional[str],
    request: Request,
    *,
    include_deleted: bool = False,
) -> dict:
    """Fetch an order only if it is inside the caller's firm scope.

    Every order mutation used to look an order up by id alone, so a user of one
    firm could cancel or pay the other firm's order given its id (and invoice
    ids are reachable through global search). Raises 404, never 403, so a
    cross-firm id is not even confirmed to exist.
    """
    resolved_firm_id = verify_firm_access(firm_id or "NJ", request)
    query = {"id": order_id, **_order_firm_filter(resolved_firm_id)}
    if not include_deleted:
        query["deleted_at"] = None
    order = await database.db.orders.find_one(query)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    # IE1 is the owner-wide view, so reads may see NJ orders; a write may not.
    if getattr(request, "method", "GET") not in ("GET", "HEAD"):
        require_document_firm(order, request)
    return order


# ============== HELPER FUNCTIONS ==============

async def _notify_customer_whatsapp(
    *,
    notification_type,
    phone: str,
    customer_name: str,
    order_number: str,
    status_text: str,
    legacy_message: str,
    payment_template_params: list[str] | None = None,
) -> dict:
    """AiSensy template when configured, otherwise the legacy provider."""
    from app.config import Config
    from app.services.whatsapp_service import NotificationType

    if (
        notification_type == NotificationType.PAYMENT_CONFIRMATION
        and Config.PAYMENT_NOTIFY_SENDER == "wacrm"
        and payment_template_params
    ):
        from app.services.wacrm_service import WacrmError, send_payment_template

        try:
            return await send_payment_template(
                destination=phone,
                customer_name=customer_name,
                item_description=payment_template_params[0],
                total_bill=payment_template_params[1],
                amount_paid_today=payment_template_params[2],
                balance_remaining=payment_template_params[3],
            )
        except WacrmError as exc:
            logging.warning("WACRM payment update failed: %s", exc)
            return {"success": False, "error": str(exc)}

    from app.services.aisensy_service import AiSensyError, aisensy_order_configured, send_order_update

    if aisensy_order_configured():
        try:
            return await send_order_update(
                destination=phone,
                user_name=customer_name,
                order_number=order_number,
                status_text=status_text,
            )
        except AiSensyError as exc:
            logging.warning("AiSensy order update failed: %s", exc)
            return {"success": False, "error": str(exc)}

    from app.services.whatsapp_service import send_whatsapp_message
    return await send_whatsapp_message(
        phone=phone, message=legacy_message, notification_type=notification_type
    )

async def release_inventory_for_order(order_id: str, current_user: dict, session=None) -> dict:
    """Release order allocations through the canonical replay-safe lifecycle."""
    from app.routers.inventory import _release_order_in_transaction, release_order

    actor = {
        **current_user,
        "full_name": current_user.get("full_name") or current_user.get("username") or "Unknown",
    }
    if session is None:
        result = await release_order(order_id, actor)
    else:
        result = await _release_order_in_transaction(order_id, actor, session)

    releases = result.get("releases") or []
    details = [
        {
            "purity": release.get("purity"),
            "weight": abs(release.get("quantity_grams", 0)),
            "transaction_id": release.get("id"),
            "reversal_of_transaction_id": release.get("reversal_of_transaction_id"),
        }
        for release in releases
    ]
    logging.info(
        "Inventory release checked for cancelled order %s: %s new reversals",
        order_id,
        len(releases),
    )
    return {
        "released": len(releases),
        "details": details,
        "message": result.get("message"),
    }


async def generate_order_number(firm_id: str = "NJ") -> str:
    """
    🔒 P0 FIX: Generate unique order number using atomic counter

    THREAD-SAFE: Uses MongoDB's atomic find_one_and_update to prevent race conditions
    Example: Two simultaneous orders will get NJ-2026-0100 and NJ-2026-0101 (never duplicates)
    Firm-scoped: NJ and IE1 each have their own independent counter sequence.
    """
    from pymongo import ReturnDocument

    year = date.today().year
    counter_id = f"order_number_{year}_{firm_id}"

    # ✅ ATOMIC INCREMENT - guaranteed unique across concurrent requests
    counter_doc = await database.db.counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"sequence": 1}},
        upsert=True,  # Create if doesn't exist
        return_document=ReturnDocument.AFTER
    )

    sequence_number = counter_doc["sequence"]
    if firm_id == "IE1":
        return f"IE1-{year}-{sequence_number:04d}"
    else:
        return f"NJ-{year}-{sequence_number:04d}"


async def generate_receipt_number(firm_id: str = "NJ", session=None) -> str:
    """
    🔒 P0 FIX: Generate unique receipt number using atomic counter

    THREAD-SAFE: Uses MongoDB's atomic find_one_and_update to prevent race conditions
    Firm-scoped: NJ and IE1 each have their own independent receipt counter sequence.
    """
    from pymongo import ReturnDocument

    year = date.today().year
    counter_id = f"receipt_number_{year}_{firm_id}"

    # ✅ ATOMIC INCREMENT - guaranteed unique
    counter_doc = await database.db.counters.find_one_and_update(
        {"_id": counter_id},
        {"$inc": {"sequence": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
        session=session,
    )

    sequence_number = counter_doc["sequence"]
    if firm_id == "IE1":
        return f"IE1-RC-{year}-{sequence_number:04d}"
    else:
        return f"JC-{year}-{sequence_number:04d}"


async def get_rate_for_purity(purity: str, rate_date: Optional[str] = None) -> float:
    """Get gold rate for a specific purity"""
    purity = purity.upper().replace(' ', '').replace('KT', 'K')
    purity_map = {
        '24': '24K', '24K': '24K', '999': '24K',
        '22': '22K', '22K': '22K', '916': '22K',
        '18': '18K', '18K': '18K', '750': '18K',
        '14': '14K', '14K': '14K', '585': '14K',
        '20': '20K', '20K': '20K', '833': '20K',
        '21': '21K', '21K': '21K',
    }
    normalized = purity_map.get(purity, '22K')

    # Get rate
    if rate_date:
        rate = await database.db.gold_rates.find_one({
            "rate_date": rate_date,
            "deleted_at": None,
        })
    else:
        rate = await database.db.gold_rates.find_one(
            {"deleted_at": None},
            sort=[("rate_date", -1)],
        )

    if not rate:
        raise HTTPException(
            status_code=400,
            detail="No gold rate found. Please enter today's rate first."
        )

    rate_24k = rate.get("rate_24k") or rate.get("rate24k") or 0
    if rate_24k <= 0:
        rate_24k = 1  # fallback to prevent division by zero; rate will be 0 anyway

    if normalized == '20K':
        saved_rate_20k = rate.get("rate_20k")
        if saved_rate_20k and saved_rate_20k > 0:
            return float(money_round(saved_rate_20k))
        # Audit F3: Decimal HALF-UP, not banker's round() (14200.5×0.89 tie).
        return float(money_round(to_decimal(rate_24k) * Decimal("0.89")))

    multipliers = {
        '24K': Decimal('1'),
        '22K': (
            to_decimal(rate["rate_22k"]) / to_decimal(rate_24k)
            if rate["rate_22k"] else Decimal("0.916")
        ),
        '18K': Decimal("0.75"),
        '14K': Decimal("0.585"),
        # Exact 21/24 factor from the shared helper (rounded-rate-derived
        # factor would distort the result by up to half a paisa).
        '21K': GOLD_21K_FACTOR,
    }

    return float(money_round(to_decimal(rate_24k) * multipliers.get(normalized, Decimal("0.916"))))


async def validate_gold_rate(client_rate: float, purity: str = "22K") -> float:
    """
    SECURITY: Validate client-provided gold rate against server-side rate.

    Prevents gold rate manipulation where a malicious client could send
    artificially low rates to underpay for orders.

    Args:
        client_rate: The rate provided by the client
        purity: Gold purity (e.g., "22K", "24K")

    Returns:
        The validated rate (server rate if within tolerance, client rate if None provided)

    Raises:
        HTTPException 400: If client rate differs from server rate by more than 0.1%
    """
    if client_rate is None:
        # No rate provided, will fetch server rate
        return None

    # Get current server rate
    server_rate = await get_rate_for_purity(purity)

    # Calculate variance percentage
    # SECURITY FIX: 0.1% tolerance allows for minor timing differences
    # but prevents manipulation attempts
    TOLERANCE_PERCENT = 0.1
    variance_percent = abs((client_rate - server_rate) / server_rate) * 100

    if variance_percent > TOLERANCE_PERCENT:
        logging.warning(
            f"Gold rate validation failed: client_rate={client_rate}, "
            f"server_rate={server_rate}, variance={variance_percent:.2f}%"
        )
        raise HTTPException(
            status_code=400,
            detail=f"Invalid gold rate. Current rate for {purity} is {server_rate}. "
                   f"Provided rate {client_rate} differs by {variance_percent:.2f}% "
                   f"(maximum tolerance: {TOLERANCE_PERCENT}%). "
                   f"Please refresh and use the current rate."
        )

    # Rate is within tolerance, use server rate for consistency
    return server_rate


# ============== ORDER CRUD ==============

@router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate,
    request: Request,
    current_user: dict = Depends(require_order_access)
):
    """
    🔒 P0 FIX: Create order with MongoDB Transaction for data integrity
    
    ALL-OR-NOTHING: Either complete order is saved (Order + Customer + Payment)
    or NOTHING is saved if any step fails (server crash, validation error, etc.)
    
    This prevents "ghost data" where payment exists but order is missing.
    """
    # 🔒 P0 FIX: Wrap ALL database operations in a transaction
    async with await database.client.start_session() as session:
        async with session.start_transaction():
            try:
                # Generate order number (atomic counter - already thread-safe)
                # The IE1 middleware only guards the QUERY string, so a body
                # firm_id of "IE1" skipped the firm token entirely. Verify it
                # here; the client already sends X-Firm-Token on every call.
                order_firm_id = verify_firm_access(order_data.firm_id or "NJ", request)
                order_number = await generate_order_number(firm_id=order_firm_id)

                # Process items and lock rates
                order_items = []
                for item_data in order_data.items:
                    # 🔒 P0 FIX: Use provided rate, fetch from DB only if missing
                    if item_data.locked_gold_rate and item_data.locked_gold_rate > 0:
                        locked_rate = item_data.locked_gold_rate
                    else:
                        # ✅ P0 FIX: NEVER use fallback rates - force manual intervention
                        locked_rate = await get_rate_for_purity(item_data.purity)
                        # If get_rate_for_purity raises HTTPException(400), order creation stops
                        # Staff MUST enter gold rate at /gold-rates before creating orders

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

                # Create customer record if requested (INSIDE TRANSACTION)
                customer_id = order_data.customer_id
                if order_data.create_customer_record and not customer_id:
                    from app.models.customer import Customer
                    import uuid

                    # Check if customer with phone already exists
                    existing_customer = await database.db.customers.find_one(
                        {"phone": order_data.customer_phone},
                        session=session  # ✅ Use transaction session
                    )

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
                        await database.db.customers.insert_one(new_customer, session=session)
                        customer_id = new_customer["id"]
                        logging.info(f"Created customer record for {order_data.customer_name}")

                # Create order (INSIDE TRANSACTION)
                order = Order(
                    order_number=order_number,
                    firm_id=order_firm_id,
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
                    discount_amount=order_data.discount_amount or 0,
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

                # Save order (INSIDE TRANSACTION)
                # SECURITY FIX: Prevent zero-value orders without authorization
                if order.grand_total <= 0:
                    raise HTTPException(
                        status_code=400,
                        detail="Order total must be greater than zero. If this is a gift/promo order, please use the appropriate workflow."
                    )

                await database.db.orders.insert_one(order.model_dump(), session=session)

                # Record advance payment if provided (INSIDE TRANSACTION)
                if order_data.advance_amount and order_data.advance_amount > 0:
                    receipt_number = await generate_receipt_number(
                        firm_id=order_firm_id,
                        session=session,
                    )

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

                    await database.db.order_payments.insert_one(payment.model_dump(), session=session)

                    # Update order payment tracking (INSIDE TRANSACTION)
                    await database.db.orders.update_one(
                        {"id": order.id},
                        {"$set": {
                            "total_paid": order_data.advance_amount,
                            "balance_remaining": order.grand_total - order_data.advance_amount,
                            "payment_count": 1,
                            "payment_percentage": round((order_data.advance_amount / order.grand_total) * 100, 2)
                        }},
                        session=session  # ✅ Use transaction session
                    )

                    # Re-fetch order with updated payment info (INSIDE TRANSACTION)
                    order_dict = await database.db.orders.find_one({"id": order.id}, session=session)
                    order = Order(**order_dict)

                # ✅ COMMIT TRANSACTION - All operations succeed together
                await session.commit_transaction()
                
                logging.info(f"✅ Order {order_number} created successfully with transaction")

            except Exception as e:
                # ❌ ROLLBACK — let Motor's context manager abort automatically when exception propagates.
                # Do NOT manually call abort_transaction() here — the async-with block's __aexit__
                # already aborts on exception, and calling it twice raises InvalidOperation which
                # swallows the original error and kills the HTTP response (causes "Network Error").
                logging.error(f"❌ Order creation failed, will rollback: {type(e).__name__}: {e}")
                raise

    # Audit log (AFTER transaction commits successfully)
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

    # Notify admins of the new order (in-app + push). Post-commit, best-effort.
    try:
        from app.utils.notify import notify_admins
        await notify_admins(
            title="New order created",
            body=f"Order {order.order_number} for {order.customer_name} — ₹{order.grand_total:,.0f}",
            url="/orders", ntype="order", tag="order",
        )
    except Exception as e:
        logging.warning(f"order create notify failed: {e}")

    # 📱 Send WhatsApp order confirmation (AFTER transaction commits)
    try:
        from app.services.whatsapp_service import (
            send_whatsapp_message,
            format_order_confirmation_message,
            NotificationType
        )

        message = format_order_confirmation_message(order.model_dump())
        whatsapp_result = await _notify_customer_whatsapp(
            notification_type=NotificationType.ORDER_CONFIRMATION,
            phone=order.customer_phone,
            customer_name=order.customer_name,
            order_number=order.order_number,
            status_text="order confirmed",
            legacy_message=message,
        )

        if whatsapp_result.get("success"):
            logging.info(f"✅ WhatsApp order confirmation sent to {order.customer_phone}")

    except Exception as e:
        logging.error(f"❌ WhatsApp notification error: {e}")
        # Don't fail order creation if WhatsApp fails

    logging.info(f"Order {order_number} created for {order.customer_name} - {len(order_items)} items, Total: ₹{order.grand_total}")

    return order


@router.get("/orders/{order_id}", response_model=Order)
async def get_order(
    request: Request,
    order_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """
    🚨 CRITICAL FIX #4: Get order details by ID with access control.

    SECURITY FIX: Added ownership/assignment verification to prevent IDOR.
    - Admin: Can access all orders
    - Staff: Can access all orders (for business operations)
    - Karigar: Can only access orders assigned to them

    FIRM SEPARATION: firm_id filter prevents NJ user from fetching IE1 order by UUID.
    """
    # Build firm filter — NJ includes legacy records with no firm_id
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter: dict = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    order = await database.db.orders.find_one({"id": order_id, "deleted_at": None, **firm_filter})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # 🚨 CRITICAL FIX #4: Karigar access control
    if current_user.get("role") == UserRole.KARIGAR:
        # Karigar can only view orders assigned to them
        karigar_id = current_user.get("id")
        is_assigned = False

        # Check if karigar is assigned to any item in this order
        for item in order.get("items", []):
            if item.get("assigned_karigar_id") == karigar_id:
                is_assigned = True
                break

        if not is_assigned:
            # Log unauthorized access attempt
            await create_audit_log(
                action="unauthorized_access_attempt",
                resource_type="order",
                resource_id=order_id,
                user=current_user,
                details={
                    "order_number": order.get("order_number"),
                    "warning": "Karigar attempted to access unassigned order"
                }
            )
            raise HTTPException(
                status_code=403,
                detail="You can only view orders assigned to you."
            )

    return Order(**order)


@router.get("/orders/by-number/{order_number}", response_model=Order)
async def get_order_by_number(
    order_number: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """
    Get order details by order number (NJ-2025-0001).

    SECURITY FIX: Added ownership/assignment verification to prevent IDOR.
    - Admin: Can access all orders
    - Staff: Can access all orders (for business operations)
    - Karigar: Can only access orders assigned to them

    FIRM SEPARATION: firm_id filter prevents cross-firm order number lookup.
    Note: order_number prefix (NJ- vs IE1-) already scopes this naturally,
    but we enforce firm_id at DB level for defence-in-depth.
    """
    # Build firm filter — NJ includes legacy records with no firm_id
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter: dict = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    order = await database.db.orders.find_one({
        "order_number": order_number.upper(),
        "deleted_at": None,
        **firm_filter
    })
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # SECURITY FIX: Karigar access control to prevent IDOR
    if current_user.get("role") == UserRole.KARIGAR:
        # Karigar can only view orders assigned to them
        karigar_id = current_user.get("id")
        is_assigned = False

        # Check if karigar is assigned to any item in this order
        for item in order.get("items", []):
            if item.get("assigned_karigar_id") == karigar_id:
                is_assigned = True
                break

        if not is_assigned:
            raise HTTPException(
                status_code=403,
                detail="You can only view orders assigned to you."
            )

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
    firm_id: Optional[str] = Query("NJ"),
    request: Request = None,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List orders with filtering and pagination.

    Filters:
    - status: booked, in_progress, ready, delivered, on_hold, cancelled
    - customer_phone: Phone number filter
    - customer_name: Name search (partial match)
    - from_date/to_date: Date range filter
    - firm_id: NJ (default) or IE1
    """
    # SECURITY: Validate sort_by field against whitelist
    validate_field_name(sort_by, ALLOWED_ORDER_SORT_FIELDS)

    query = {"deleted_at": None}

    # Firm filter: NJ is the default and includes legacy records without firm_id.
    # IE1 requires a valid firm token, so a plain firm_id query param can't unlock it.
    resolved_firm_id = verify_firm_access(firm_id or "NJ", request) if request else (firm_id or "NJ")
    if resolved_firm_id == "NJ":
        query["$or"] = [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]
    else:
        query.update(_order_firm_filter(resolved_firm_id))

    if status:
        query["status"] = status
    if customer_phone:
        # SECURITY: Sanitize phone input to prevent NoSQL injection
        sanitized_phone = sanitize_mongodb_input(customer_phone)
        query["customer_phone"] = {"$regex": f"^{re.escape(str(sanitized_phone).strip())}$"}
    if customer_name:
        # SECURITY: Sanitize name input to prevent NoSQL injection
        sanitized_name = sanitize_mongodb_input(customer_name)
        query["customer_name"] = {"$regex": re.escape(str(sanitized_name)), "$options": "i"}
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
    # Use dict() directly instead of Order validation to avoid schema mismatch errors
    result["orders"] = result["items"]
    del result["items"]
    return result


@router.put("/orders/{order_id}", response_model=Order)
async def update_order(
    order_id: str,
    order_data: OrderUpdate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    🚨 CRITICAL FIX #3: Update order details (not items).

    SECURITY FIX: Pricing fields (discount_percent, discount_amount) restricted to ADMIN only.
    Staff can only modify customer info, delivery dates, notes - NOT pricing.
    """
    existing = await _scoped_order_or_404(order_id, firm_id, request)
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    update_dict = {k: v for k, v in order_data.model_dump().items() if v is not None}

    # 🚨 CRITICAL FIX #3: Prevent staff from modifying pricing fields
    is_staff = current_user.get("role") in {UserRole.STAFF.value, UserRole.MANAGER.value}
    pricing_fields = ["discount_percent", "discount_amount"]

    if is_staff:
        for field in pricing_fields:
            if field in update_dict and update_dict[field] != existing.get(field):
                # Log attempted unauthorized price modification
                await create_audit_log(
                    action="unauthorized_access_attempt",
                    resource_type="order",
                    resource_id=order_id,
                    user=current_user,
                    details={
                        "attempted_field": field,
                        "attempted_value": update_dict[field],
                        "warning": "Staff attempted to modify pricing field - blocked"
                    }
                )
                raise HTTPException(
                    status_code=403,
                    detail=f"Only administrators can modify {field}. Contact admin for price changes."
                )

    update_dict["updated_at"] = get_ist_now_isoformat()
    update_dict["updated_by"] = current_user["id"]

    # 🔒 LOW FIX: Optimistic locking - increment version
    current_version = existing.get("version", 1)
    update_dict["version"] = current_version + 1

    # Remove version from update_dict if client sent it (used for matching only)
    client_version = update_dict.pop("version", None) if "version" in update_dict else None
    update_dict["version"] = current_version + 1  # Always increment

    # Handle status change
    if order_data.status and order_data.status != existing["status"]:
        # SECURITY FIX #12: Validate status transitions strictly
        valid_transitions = {
            "booked": ["in_progress", "on_hold", "cancelled", "dispute"],
            "in_progress": ["ready", "on_hold", "cancelled", "dispute"],
            "ready": ["delivered", "in_progress", "on_hold", "cancelled", "dispute"],
            "delivered": [],
            "on_hold": ["booked", "in_progress", "cancelled"],
            "cancelled": [],
            "dispute": ["booked", "in_progress", "ready", "cancelled"]
        }
        old_status = existing["status"]
        new_status = order_data.status

        if new_status not in valid_transitions.get(old_status, []):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status transition from '{old_status}' to '{new_status}'. Use the dedicated status update endpoint for complex transitions."
            )

        # FIX 4: Release inventory when transitioning to cancelled
        if new_status == "cancelled":
            await release_inventory_for_order(order_id, current_user)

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
        await database.db.order_changes.insert_one(change.model_dump())

    # SECURITY FIX #10: Enforce optimistic locking - always check version
    query = {"id": order_id, "deleted_at": None}
    db_version = existing.get("version", 1)
    
    if order_data.version is not None:
        if order_data.version != db_version:
            raise HTTPException(
                status_code=409,
                detail=f"Order was modified by another user. Please refresh and try again. "
                       f"(Your version: {order_data.version}, Current version: {db_version})"
            )
        query["version"] = order_data.version
    else:
        query["version"] = db_version

    result = await database.db.orders.update_one(
        query,
        {"$set": update_dict}
    )

    if result.modified_count == 0:
        check = await database.db.orders.find_one({"id": order_id, "deleted_at": None})
        if check:
            raise HTTPException(
                status_code=409,
                detail=f"Order was modified by another user. Please refresh and try again. "
                       f"(Current version: {check.get('version', 1)})"
            )
        raise HTTPException(status_code=404, detail="Order not found or already deleted")

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.delete("/orders/{order_id}")
async def cancel_order(
    order_id: str,
    request: Request,
    force: bool = Query(False, description="Permanently delete order (cannot be undone)"),
    reason: str = Query(None, min_length=10, description="Cancellation reason"),
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Cancel/soft-delete an order, or permanently delete with force=true.

    Admin only. Requires reason for soft delete.
    """
    # Firm-scoped: an admin of one firm must not be able to force-delete the
    # other firm's order by id. include_deleted keeps force delete working.
    existing = await _scoped_order_or_404(
        order_id, firm_id, request, include_deleted=bool(force)
    )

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

        # STEP 1.5: Release allocated inventory back to available stock
        await release_inventory_for_order(order_id, current_user)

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

    # Release allocated inventory back to available stock
    await release_inventory_for_order(order_id, current_user)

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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Add a new item to an existing order"""
    existing = await _scoped_order_or_404(order_id, firm_id, request)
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
    timestamp_push = get_ist_now_isoformat()

    # Atomic push with concurrency safeguard
    updated_order = await database.db.orders.find_one_and_update(
        {
            "id": order_id,
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]}
        },
        {
            "$push": {"items": new_item.model_dump()},
            "$set": {
                "updated_at": timestamp_push,
                "updated_by": current_user["id"]
            }
        },
        return_document=ReturnDocument.AFTER
    )

    if not updated_order:
        raise HTTPException(status_code=409, detail="Order could not be updated. Please refresh and try again.")

    # Recalculate totals after atomic update
    order = Order(**updated_order)

    totals_timestamp = get_ist_now_isoformat()
    update_result = await database.db.orders.update_one(
        {"id": order_id, "updated_at": timestamp_push},
        {
            "$set": {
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
                "payment_percentage": order.payment_percentage,
                "updated_at": totals_timestamp,
                "updated_by": current_user["id"]
            }
        }
    )

    if update_result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Order totals changed concurrently. Please refresh and retry.")

    # Log change
    change = OrderChange(
        order_id=order_id,
        order_number=existing["order_number"],
        change_type=ChangeType.ITEM_ADDED,
        field_name="items",
        old_value=str(len(existing["items"])),
        new_value=str(len(updated_order["items"])),
        reason=f"Added: {new_item.description}",
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )
    await database.db.order_changes.insert_one(change.model_dump())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.put("/orders/{order_id}/items/{item_id}", response_model=Order)
async def update_order_item(
    order_id: str,
    item_id: str,
    item_data: OrderItemUpdate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update a specific item in an order"""
    existing = await _scoped_order_or_404(order_id, firm_id, request)
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing["status"] in ["delivered", "cancelled"]:
        raise HTTPException(status_code=400, detail="Cannot modify delivered/cancelled orders")

    update_dict = {k: v for k, v in item_data.model_dump().items() if v is not None}

    if not update_dict:
        return Order(**existing)

    mutable_fields = update_dict.copy()
    # Ensure nested structures like design_images replace entire list safely
    field_updates = {f"items.$.{key}": value for key, value in mutable_fields.items()}
    timestamp_item_update = get_ist_now_isoformat()

    update_result = await database.db.orders.update_one(
        {
            "id": order_id,
            "deleted_at": None,
            "items.id": item_id
        },
        {
            "$set": {
                **field_updates,
                "updated_at": timestamp_item_update,
                "updated_by": current_user["id"]
            }
        }
    )

    if update_result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Order item could not be updated. Please refresh and retry.")

    updated = await database.db.orders.find_one({"id": order_id})
    order = Order(**updated)

    totals_timestamp = get_ist_now_isoformat()
    totals_update = await database.db.orders.update_one(
        {"id": order_id, "updated_at": timestamp_item_update},
        {
            "$set": {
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
                "payment_percentage": order.payment_percentage,
                "updated_at": totals_timestamp,
                "updated_by": current_user["id"]
            }
        }
    )

    if totals_update.modified_count == 0:
        raise HTTPException(status_code=409, detail="Order totals changed concurrently. Please refresh and retry.")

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
    await database.db.order_changes.insert_one(change.model_dump())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


@router.delete("/orders/{order_id}/items/{item_id}", response_model=Order)
async def remove_order_item(
    order_id: str,
    item_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    reason: str = Query(..., min_length=5),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Remove an item from an order"""
    existing = await _scoped_order_or_404(order_id, firm_id, request)
    if not existing:
        raise HTTPException(status_code=404, detail="Order not found")

    if existing["status"] in ["delivered", "cancelled"]:
        raise HTTPException(status_code=400, detail="Cannot modify delivered/cancelled orders")

    if len(existing["items"]) <= 1:
        raise HTTPException(status_code=400, detail="Cannot remove last item. Cancel the order instead.")

    # Remove item atomically
    removed_item = next((i for i in existing["items"] if i["id"] == item_id), None)
    if not removed_item:
        raise HTTPException(status_code=404, detail="Item not found in order")

    timestamp_remove = get_ist_now_isoformat()
    update_result = await database.db.orders.update_one(
        {
            "id": order_id,
            "deleted_at": None,
            "items.id": item_id
        },
        {
            "$pull": {"items": {"id": item_id}},
            "$set": {
                "updated_at": timestamp_remove,
                "updated_by": current_user["id"]
            }
        }
    )

    if update_result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Order item could not be removed. Please refresh and try again.")

    updated = await database.db.orders.find_one({"id": order_id})
    order = Order(**updated)

    totals_timestamp = get_ist_now_isoformat()
    totals_update = await database.db.orders.update_one(
        {"id": order_id, "updated_at": timestamp_remove},
        {
            "$set": {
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
                "payment_percentage": order.payment_percentage,
                "updated_at": totals_timestamp,
                "updated_by": current_user["id"]
            }
        }
    )

    if totals_update.modified_count == 0:
        raise HTTPException(status_code=409, detail="Order totals changed concurrently. Please refresh and retry.")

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
    await database.db.order_changes.insert_one(change.model_dump())

    updated = await database.db.orders.find_one({"id": order_id})
    return Order(**updated)


# ============== PAYMENTS (JAMA CHITTI) ==============

PAYMENT_TOLERANCE = 0.005


def _payment_request_fingerprint(payment_data: OrderPaymentCreate) -> str:
    """Bind an idempotency key to the normalized payment request semantics."""
    payment_method = payment_data.payment_method
    if hasattr(payment_method, "value"):
        payment_method = payment_method.value
    canonical = {
        "amount": float(money_round(payment_data.amount or 0)),
        "payment_date": payment_data.payment_date,
        "payment_method": str(payment_method),
        "notes": payment_data.notes,
        "is_gold_payment": bool(payment_data.is_gold_payment),
        "gold_weight_grams": payment_data.gold_weight_grams,
        "gold_purity": payment_data.gold_purity,
        "gold_rate_used": payment_data.gold_rate_used,
    }
    encoded = json.dumps(
        canonical,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _stored_payment_fingerprint(payment: dict) -> str:
    stored = payment.get("idempotency_fingerprint")
    if stored:
        return str(stored)
    return _payment_request_fingerprint(OrderPaymentCreate(
        amount=payment.get("amount"),
        payment_date=payment.get("payment_date"),
        payment_method=payment.get("payment_method"),
        notes=payment.get("notes"),
        is_gold_payment=payment.get("is_gold_payment", False),
        gold_weight_grams=payment.get("gold_weight_grams"),
        gold_purity=payment.get("gold_purity"),
        gold_rate_used=payment.get("gold_rate_used"),
        idempotency_key=payment.get("idempotency_key"),
    ))


def _idempotent_payment_replay(payment: dict, expected_fingerprint: str) -> OrderPayment:
    if _stored_payment_fingerprint(payment) != expected_fingerprint:
        raise HTTPException(
            status_code=409,
            detail="Idempotency key was reused with different payment details",
        )
    return OrderPayment(**payment)


def _payment_balance_projection(order: dict, payment_amount: float) -> tuple[bool, float, float]:
    current_total_paid = float(order.get("total_paid", 0) or 0)
    stored_balance = float(
        order.get("balance_remaining", order["grand_total"] - current_total_paid)
    )
    # Audit F3: every rupee amount below goes through Decimal HALF-UP, not
    # banker's round(), so exact half-paise ties never lose a paisa.
    current_balance = max(float(money_round(stored_balance)), 0.0)
    grand_total = float(order.get("grand_total", 0) or 0)
    existing_overpayment = max(
        float(money_round(order.get("overpayment_amount", 0) or 0)),
        float(money_round(to_decimal(current_total_paid) - to_decimal(grand_total))),
        float(money_round(-stored_balance)),
        0.0,
    )
    new_excess = max(float(money_round(to_decimal(payment_amount) - to_decimal(current_balance))), 0.0)
    overpayment_after = float(money_round(to_decimal(existing_overpayment) + to_decimal(new_excess)))
    if overpayment_after > 1.0 + PAYMENT_TOLERANCE:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Payment amount ₹{payment_amount} would make total overpayment "
                f"₹{overpayment_after:.2f}. Maximum overpayment allowed is ₹1.00"
            ),
        )
    balance_after = max(float(money_round(to_decimal(current_balance) - to_decimal(payment_amount))), 0.0)
    return new_excess > PAYMENT_TOLERANCE, balance_after, overpayment_after


async def _record_payment_atomic(
    order_id: str,
    payment_data: OrderPaymentCreate,
    payment_amount: float,
    gold_value: Optional[float],
    current_user: dict,
    idempotency_fingerprint: Optional[str] = None,
) -> tuple[OrderPayment, Optional[dict], Optional[dict], bool, bool]:
    """Commit the payment row, receipt counter and order totals together."""
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Payment safety check is unavailable. No payment was recorded.",
        )

    caller_key = payment_data.idempotency_key
    request_fingerprint = (
        idempotency_fingerprint or _payment_request_fingerprint(payment_data)
    )

    try:
        async with await client.start_session() as session:
            async def payment_transaction(active_session):
                if caller_key:
                    existing_payment = await database.db.order_payments.find_one(
                        {"order_id": order_id, "idempotency_key": caller_key},
                        session=active_session,
                    )
                    if existing_payment:
                        payment = _idempotent_payment_replay(
                            existing_payment,
                            request_fingerprint,
                        )
                        return payment, None, None, False, True

                order = await database.db.orders.find_one(
                    {"id": order_id, "deleted_at": None},
                    session=active_session,
                )
                if not order:
                    raise HTTPException(status_code=404, detail="Order not found")
                if order.get("status") == "cancelled":
                    raise HTTPException(status_code=400, detail="Cannot pay for cancelled orders")

                is_overpayment, balance_after, overpayment_after = (
                    _payment_balance_projection(order, payment_amount)
                )
                current_total_paid = float(order.get("total_paid", 0) or 0)
                total_paid_after = float(money_round(to_decimal(current_total_paid) + to_decimal(payment_amount)))
                payment_count = int(order.get("payment_count", 0) or 0) + 1
                payment_percentage = min(
                    round((total_paid_after / float(order["grand_total"])) * 100, 2),
                    100,
                ) if float(order["grand_total"]) > 0 else 0

                receipt_number = await generate_receipt_number(
                    firm_id=order.get("firm_id") or "NJ",
                    session=active_session,
                )
                payment = OrderPayment(
                    order_id=order_id,
                    order_number=order["order_number"],
                    customer_name=order["customer_name"],
                    customer_phone=order["customer_phone"],
                    payment_date=payment_data.payment_date,
                    amount=payment_amount,
                    payment_method=payment_data.payment_method,
                    receipt_number=receipt_number,
                    order_total=order["grand_total"],
                    previous_paid=current_total_paid,
                    total_paid_after=total_paid_after,
                    balance_after=balance_after,
                    notes=payment_data.notes,
                    is_gold_payment=payment_data.is_gold_payment,
                    gold_weight_grams=payment_data.gold_weight_grams,
                    gold_purity=payment_data.gold_purity,
                    gold_rate_used=payment_data.gold_rate_used,
                    gold_value=gold_value,
                    received_by=current_user["id"],
                    received_by_name=current_user.get("username"),
                    idempotency_key=caller_key,
                )
                payment_document = payment.model_dump()
                if caller_key:
                    payment_document["idempotency_fingerprint"] = request_fingerprint
                await database.db.order_payments.insert_one(
                    payment_document,
                    session=active_session,
                )

                order_match = {
                    "id": order_id,
                    "deleted_at": None,
                    "status": {"$ne": "cancelled"},
                }
                if "total_paid" in order:
                    order_match["total_paid"] = order.get("total_paid")
                else:
                    order_match["total_paid"] = {"$exists": False}

                updated_order = await database.db.orders.find_one_and_update(
                    order_match,
                    {"$set": {
                        "total_paid": total_paid_after,
                        "balance_remaining": balance_after,
                        "payment_count": payment_count,
                        "payment_percentage": payment_percentage,
                        "overpayment_amount": overpayment_after,
                        "updated_at": get_ist_now_isoformat(),
                        "updated_by": current_user["id"],
                    }},
                    return_document=ReturnDocument.AFTER,
                    session=active_session,
                )
                if not updated_order:
                    raise HTTPException(
                        status_code=409,
                        detail="Payment could not be recorded. Order balance changed. Please refresh and try again.",
                    )

                return payment, order, updated_order, is_overpayment, False
            return await session.with_transaction(payment_transaction)
    except DuplicateKeyError:
        if caller_key:
            existing_payment = await database.db.order_payments.find_one({
                "order_id": order_id,
                "idempotency_key": caller_key,
            })
            if existing_payment:
                payment = _idempotent_payment_replay(
                    existing_payment,
                    request_fingerprint,
                )
                return payment, None, None, False, True
        raise


@router.post("/orders/{order_id}/payments", response_model=OrderPayment)
async def record_payment(
    order_id: str,
    payment_data: OrderPaymentCreate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Record a payment against an order (Jama Chitti).

    Creates:
    - Payment record
    - Updates order balance
    - Generates PDF receipt (Phase 2)
    """
    idempotency_fingerprint = _payment_request_fingerprint(payment_data)
    if payment_data.idempotency_key:
        existing_payment = await database.db.order_payments.find_one({
            "order_id": order_id,
            "idempotency_key": payment_data.idempotency_key,
        })
        if existing_payment:
            return _idempotent_payment_replay(
                existing_payment,
                idempotency_fingerprint,
            )

    order = await _scoped_order_or_404(order_id, firm_id, request)
    if order.get("status") == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot pay for cancelled orders")

    # Calculate gold value if gold payment
    gold_value = None
    if payment_data.is_gold_payment and payment_data.gold_weight_grams:
        # SECURITY FIX: Validate client-provided gold rate against server rate
        # Prevents manipulation where client could send artificially low rates
        purity = payment_data.gold_purity or "22K"
        validated_rate = await validate_gold_rate(payment_data.gold_rate_used, purity)
        rate = validated_rate or await get_rate_for_purity(purity)
        # Audit F3: Decimal HALF-UP — round(1.01×7202.5, 2) gave 7274.52
        # instead of 7274.53. Gold tender value must follow shop rule §1.1.
        gold_value = float(money_round(
            to_decimal(payment_data.gold_weight_grams) * to_decimal(rate)
        ))
        # Use gold value as payment amount if not specified
        if not payment_data.amount or payment_data.amount == gold_value:
            payment_data.amount = gold_value

    # Normalize payment amount (Decimal HALF-UP to 2 decimals)
    payment_amount = float(money_round(payment_data.amount or 0))
    payment_data.amount = payment_amount

    if payment_amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than zero")

    payment, order, updated_order, is_overpayment, replayed = await _record_payment_atomic(
        order_id,
        payment_data,
        payment_amount,
        gold_value,
        current_user,
        idempotency_fingerprint,
    )
    if replayed:
        return payment

    receipt_number = payment.receipt_number
    balance_after = payment.balance_after

    try:
        await create_audit_log(
            action="payment",
            resource_type="order",
            resource_id=order_id,
            user=current_user,
            details={
                "receipt_number": receipt_number,
                "amount": payment_amount,
                "method": payment_data.payment_method,
                "order_number": order["order_number"],
                "is_overpayment": is_overpayment,
                "overpayment_amount": updated_order.get("overpayment_amount", 0),
            },
        )
    except Exception as exc:
        logging.warning("Payment audit failed for order %s: %s", order_id, exc)

    # Notify admins of the order payment (in-app + push). Best-effort.
    try:
        from app.utils.notify import notify_admins
        await notify_admins(
            title="Order payment received",
            body=f"Order {order['order_number']}: ₹{payment_amount:,.0f} received (receipt {receipt_number}).",
            url="/orders", ntype="order_payment", tag="order_payment",
        )
    except Exception as e:
        logging.warning(f"order payment notify failed: {e}")

    logging.info(
        "Payment ₹%s recorded for order %s - Receipt: %s",
        payment_amount,
        order["order_number"],
        receipt_number
    )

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
            "payment_amount": payment_amount,
            "payment_method": payment_data.payment_method,
            "receipt_number": receipt_number,
            "total_paid": updated_order["total_paid"],
            "balance_remaining": balance_after,
            "order_total": order["grand_total"]
        }

        message = format_payment_confirmation_message(payment_info)
        item_description = ", ".join(
            str(item.get("description") or "").strip()
            for item in order.get("items", [])
            if str(item.get("description") or "").strip()
        )[:120] or "Jewellery order"
        whatsapp_result = await _notify_customer_whatsapp(
            notification_type=NotificationType.PAYMENT_CONFIRMATION,
            phone=order["customer_phone"],
            customer_name=order["customer_name"],
            order_number=order["order_number"],
            status_text="payment received",
            legacy_message=message,
            payment_template_params=[
                item_description,
                f"{float(order['grand_total'] or 0):,.0f}",
                f"{float(payment_amount or 0):,.0f}",
                f"{float(balance_after or 0):,.0f}",
            ],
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
    return {"payments": [OrderPayment(**p).model_dump() for p in payments]}


@router.patch("/orders/{order_id}/status")
async def update_order_status(
    request: Request,
    order_id: str,
    new_status: OrderStatus,
    firm_id: Optional[str] = Query("NJ"),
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
    order = await _scoped_order_or_404(order_id, firm_id, request)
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

    # 🚨 MEDIUM FIX #1: Idempotency check - skip if already in target status
    if new_status.value == old_status:
        return {
            "message": "Order is already in this status",
            "order_id": order_id,
            "status": old_status
        }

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
        # Release allocated inventory back to available stock
        await release_inventory_for_order(order_id, current_user)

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

    # Notify admins when an order becomes ready or delivered (in-app + push).
    if new_status.value in ["ready", "delivered"]:
        try:
            from app.utils.notify import notify_admins
            _verb = "ready for pickup" if new_status.value == "ready" else "delivered"
            await notify_admins(
                title=f"Order {_verb}",
                body=f"Order {order['order_number']} for {order['customer_name']} is {_verb}.",
                url="/orders", ntype="order", tag="order",
            )
        except Exception as e:
            logging.warning(f"order status notify failed: {e}")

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

            whatsapp_result = await _notify_customer_whatsapp(
                notification_type=notification_type,
                phone=order["customer_phone"],
                customer_name=order["customer_name"],
                order_number=order["order_number"],
                status_text=str(new_status.value),
                legacy_message=message,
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
    return Order(**updated_order).model_dump()


@router.get("/orders/{order_id}/pdf")
async def generate_order_pdf(
    order_id: str,
    request: Request,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Generate Order Receipt PDF.

    Returns PDF as downloadable file with order details, items, and financials.
    Uses thread pool to avoid blocking the event loop during CPU-intensive PDF generation.
    """
    from fastapi.responses import Response
    from fastapi.concurrency import run_in_threadpool
    from app.services.pdf_generator import generate_order_receipt_pdf

    resolved_firm_id = verify_firm_access(firm_id or "NJ", request)
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)
    order = await database.db.orders.find_one({
        "id": order_id,
        "deleted_at": None,
        **firm_filter,
    })
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    try:
        pdf_bytes = await run_in_threadpool(generate_order_receipt_pdf, order)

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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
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
    order = await _scoped_order_or_404(order_id, firm_id, request)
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
        whatsapp_result = await _notify_customer_whatsapp(
            notification_type=NotificationType.STATUS_UPDATE,
            phone=order["customer_phone"],
            customer_name=order["customer_name"],
            order_number=order["order_number"],
            status_text="delivered",
            legacy_message=message,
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
    return Order(**updated_order).model_dump()


@router.get("/orders/analytics/sales-report")
async def get_sales_analytics(
    request: Request,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    firm_id: Optional[str] = Query("NJ"),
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

    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    query = {
        "deleted_at": None,
        "order_date": {"$gte": start_date, "$lte": end_date},
        **firm_filter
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
            "total_sales": float(money_round(total_sales)),
            "total_collected": float(money_round(total_collected)),
            "total_pending": float(money_round(total_pending)),
            "collection_percentage": round((total_collected / total_sales * 100) if total_sales > 0 else 0, 2),
            "average_order_value": float(money_round(to_decimal(total_sales) / total_orders)) if total_orders > 0 else 0
        },
        "by_status": status_breakdown,
        "by_item_type": item_type_sales,
        "by_purity": purity_sales,
        "top_customers": top_customers
    }


@router.get("/orders/analytics/pending-collections")
async def get_pending_collections(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get list of orders with pending payments.

    Sorted by balance amount (highest first).
    FIRM SEPARATION: scoped to firm_id so NJ and IE1 totals never mix.
    """
    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter: dict = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    query = {
        "deleted_at": None,
        "status": {"$nin": ["cancelled", "delivered"]},
        "balance_remaining": {"$gt": 0},
        **firm_filter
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
        "total_pending_amount": float(money_round(total_pending)),
        "pending_orders_count": len(pending_orders),
        "orders": pending_orders
    }


@router.get("/order-payments/{payment_id}/pdf")
async def generate_payment_pdf(
    payment_id: str,
    request: Request,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Generate Jama Chitti PDF for a payment.

    Returns PDF as downloadable file.
    Uses thread pool to avoid blocking the event loop during CPU-intensive PDF generation.
    """
    from fastapi.responses import Response
    from fastapi.concurrency import run_in_threadpool
    from app.services.pdf_generator import generate_jama_chitti_pdf

    payment = await database.db.order_payments.find_one({"id": payment_id})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")

    resolved_firm_id = verify_firm_access(firm_id or "NJ", request)
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)
    order = await database.db.orders.find_one({
        "id": payment["order_id"],
        "deleted_at": None,
        **firm_filter,
    })
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    try:
        pdf_bytes = await run_in_threadpool(generate_jama_chitti_pdf, payment, order)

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
    request: Request,
    firm_id: str = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment by receipt number (JC-2025-0001)"""
    payment = await database.db.order_payments.find_one({
        "receipt_number": receipt_number.upper()
    })
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    # Receipt numbers are sequential, so an unscoped lookup let one firm read the
    # other firm's payment amounts and customer names. Raises 404, not 403.
    await _scoped_order_or_404(payment.get("order_id"), session_firm(firm_id, request), request)
    return OrderPayment(**payment)


@router.get("/order-payments")
async def list_all_payments(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    customer_phone: Optional[str] = None,
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List all order payments with filtering and pagination.

    For accounts and reporting purposes.
    FIRM SEPARATION: scoped to firm_id so NJ and IE1 payment totals never mix.
    """
    # FIRM SEPARATION: order_payments does not store firm_id directly.
    # Scope by order_number prefix: NJ-* for NJ (plus legacy bare numbers), IE1-* for IE1.
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        # NJ orders have order_number like "NJ-2026-0001" or legacy "JC-2025-xxxx" / bare numbers
        firm_filter: dict = {"$or": [
            {"order_number": {"$regex": "^NJ-"}},
            {"order_number": {"$not": {"$regex": "^IE1-"}}}  # covers legacy records
        ]}
    else:
        firm_filter = {"order_number": {"$regex": f"^{resolved_firm_id}-"}}

    query: dict = {**firm_filter}

    if from_date:
        query["payment_date"] = {"$gte": from_date}
    if to_date:
        if "payment_date" in query:
            query["payment_date"]["$lte"] = to_date
        else:
            query["payment_date"] = {"$lte": to_date}
    if customer_phone:
        # 🔒 SECURITY FIX CVE-NJ-004: Sanitize input to prevent NoSQL injection
        sanitized_phone = sanitize_mongodb_input(customer_phone)
        query["customer_phone"] = {"$regex": f"^{re.escape(str(sanitized_phone).strip())}$"}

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

    result["items"] = [OrderPayment(**p).model_dump() for p in result["items"]]
    result["page_total_amount"] = total_amount

    return result


@router.get("/order-payments/today-summary")
async def get_today_payment_summary(
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get summary of today's payments for dashboard.
    FIRM SEPARATION: scoped to firm_id so NJ/IE1 daily totals never mix.
    """
    today = date.today().isoformat()

    # FIRM SEPARATION: order_payments does not store firm_id directly.
    # Scope by order_number prefix: NJ-* for NJ (plus legacy records), IE1-* for IE1.
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter: dict = {"$or": [
            {"order_number": {"$regex": "^NJ-"}},
            {"order_number": {"$not": {"$regex": "^IE1-"}}}  # covers legacy records
        ]}
    else:
        firm_filter = {"order_number": {"$regex": f"^{resolved_firm_id}-"}}

    pipeline = [
        {"$match": {"payment_date": today, **firm_filter}},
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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Log a change/modification to an order"""
    order = await _scoped_order_or_404(order_id, firm_id, request)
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

    await database.db.order_changes.insert_one(change.model_dump())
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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    karigar_id: str = Query(...),
    notes: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Assign a karigar to a specific order item"""
    order = await _scoped_order_or_404(order_id, firm_id, request)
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
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    actual_weight: Optional[float] = None,
    notes: Optional[str] = None,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """Mark an order item as completed by karigar"""
    order = await _scoped_order_or_404(order_id, firm_id, request)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # FIX 2: Karigar ownership check — karigars can only complete their own assigned items
    if current_user.get("role") == UserRole.KARIGAR:
        target_item = next((item for item in order.get("items", []) if item["id"] == item_id), None)
        if target_item is None:
            raise HTTPException(status_code=404, detail="Item not found in order")
        karigar_id = current_user.get("id")
        if target_item.get("assigned_karigar_id") != karigar_id:
            raise HTTPException(
                status_code=403,
                detail="You can only mark your own assigned items as complete."
            )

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
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get order dashboard summary"""
    today = date.today()
    week_end = today + timedelta(days=7)
    month_end = today + timedelta(days=30)

    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_match = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_match = _order_firm_filter(resolved_firm_id)

    # Status counts
    pipeline = [
        {"$match": {"deleted_at": None, **firm_match}},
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
        },
        **firm_match
    })

    summary.due_this_month = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {
            "$gte": today.isoformat(),
            "$lte": month_end.isoformat()
        },
        **firm_match
    })

    # Overdue
    summary.overdue = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {"$lt": today.isoformat()},
        **firm_match
    })
    summary.overdue_count = summary.overdue  # Duplicate for frontend compatibility

    # Low advance (less than 30% paid)
    summary.low_advance_orders = await database.db.orders.count_documents({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "payment_percentage": {"$lt": 30},
        **firm_match
    })

    # Calculate inventory weight by purity from active orders
    inventory_pipeline = [
        {"$match": {
            "deleted_at": None,
            "status": {"$in": ["booked", "in_progress"]},
            **firm_match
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
        elif purity in ["20K", "20 KT", "20", "833"]:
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
    firm_id: Optional[str] = Query("NJ"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get orders due within the next N days"""
    today = date.today()
    end_date = today + timedelta(days=days)

    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    orders = await database.db.orders.find({
        "deleted_at": None,
        "status": {"$nin": ["delivered", "cancelled"]},
        "expected_delivery_date": {
            "$gte": (today - timedelta(days=7)).isoformat(),  # Include week overdue
            "$lte": end_date.isoformat()
        },
        **firm_filter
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
    return {"orders": [item.model_dump() for item in result]}


@router.get("/orders/dashboard/by-karigar")
async def get_orders_by_karigar(
    karigar_id: Optional[str] = None,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """Get order items grouped by karigar assignment"""
    # Karigar role can only see their own work
    if current_user.get("role") == UserRole.KARIGAR:
        karigar_id = current_user["id"]

    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    match_stage = {
        "deleted_at": None,
        "status": {"$in": ["booked", "in_progress"]},
        **firm_filter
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
        {"$sort": {"items_count": -1}},
        # 🔒 FIX: Exclude MongoDB _id and rename to karigar_id
        {"$project": {
            "_id": 0,
            "karigar_id": "$_id",
            "karigar_name": 1,
            "items_count": 1,
            "total_weight": 1,
            "items": 1
        }}
    ])

    results = await database.db.orders.aggregate(pipeline).to_list(None)

    return results




# ============== TODAY STATS ==============

@router.get("/orders/today-stats")
async def get_order_today_stats(
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(get_current_user)
):
    """
    Today's order stats for dashboard pipeline bar.

    Returns:
    - today_booked: Orders created today
    - today_value: Total value of today's orders
    - in_progress_count: All orders currently in progress (all time)
    - ready_count: All orders ready for pickup (all time)
    - delivered_today: Orders delivered today
    """
    today_start = get_ist_now().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

    # Build firm filter
    resolved_firm_id = firm_id or "NJ"
    if resolved_firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = _order_firm_filter(resolved_firm_id)

    # Today's booked orders + total value (single aggregation)
    today_pipeline = await database.db.orders.aggregate([
        {"$match": {
            "created_at": {"$gte": today_start},
            "deleted_at": None,
            **firm_filter
        }},
        {"$group": {
            "_id": None,
            "count": {"$sum": 1},
            "total_value": {"$sum": "$grand_total"}
        }}
    ]).to_list(1)

    today_stats = today_pipeline[0] if today_pipeline else {"count": 0, "total_value": 0}

    # All-time in_progress and ready counts (efficient countDocuments)
    in_progress_count = await database.db.orders.count_documents(
        {"status": "in_progress", "deleted_at": None, **firm_filter}
    )
    ready_count = await database.db.orders.count_documents(
        {"status": "ready", "deleted_at": None, **firm_filter}
    )

    # Delivered today (status set to delivered + delivered_at >= today_start)
    delivered_today = await database.db.orders.count_documents({
        "status": "delivered",
        "delivered_at": {"$gte": today_start},
        "deleted_at": None,
        **firm_filter
    })

    return {
        "today_booked": today_stats.get("count", 0),
        "today_value": float(money_round(today_stats.get("total_value", 0))),
        "in_progress_count": in_progress_count,
        "ready_count": ready_count,
        "delivered_today": delivered_today
    }


# ============== ORDER CLONE ==============

@router.post("/orders/{order_id}/clone", status_code=201)
async def clone_order(
    order_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Clone an existing order into a new one.

    Creates a fresh order with:
    - Same customer details
    - Same items, but each item's status reset to 'booked', karigar cleared
    - New UUID, new order number, status = 'booked'
    - All payments cleared (advance_paid=0, amount_paid=0)
    - created_at = now, created_by = current user

    Returns 404 if original order not found.
    """
    import uuid

    original = await _scoped_order_or_404(order_id, firm_id, request)
    if not original:
        raise HTTPException(status_code=404, detail="Order not found")

    # Generate a fresh order number (same firm as original)
    clone_firm_id = original.get("firm_id") or "NJ"
    new_order_number = await generate_order_number(firm_id=clone_firm_id)

    now_iso = get_ist_now_isoformat()
    new_id = str(uuid.uuid4())

    # Reset each item: clear karigar, clear completion, reset status to booked
    cloned_items = []
    for item in original.get("items", []):
        new_item = dict(item)
        new_item["id"] = str(uuid.uuid4())
        new_item["item_status"] = "booked"
        new_item["assigned_karigar_id"] = None
        new_item["assigned_karigar_name"] = None
        new_item["karigar_notes"] = None
        new_item["production_started_at"] = None
        new_item["production_completed_at"] = None
        new_item["actual_weight_grams"] = None
        cloned_items.append(new_item)

    # Build the new order document, preserving customer + item details
    new_order = {
        # Identity
        "id": new_id,
        "order_number": new_order_number,
        "firm_id": clone_firm_id,
        # Customer fields
        "customer_id": original.get("customer_id"),
        "customer_name": original.get("customer_name"),
        "customer_phone": original.get("customer_phone"),
        "customer_address": original.get("customer_address"),
        "customer_whatsapp": original.get("customer_whatsapp"),
        # Order metadata
        "occasion": original.get("occasion"),
        "order_notes": original.get("order_notes"),
        "special_instructions": original.get("special_instructions"),
        "reference_images": original.get("reference_images", []),
        "source": original.get("source", "cloned"),
        # Items (reset statuses)
        "items": cloned_items,
        # Pricing (preserved from original so rates/charges match)
        "discount_percent": original.get("discount_percent", 0),
        "discount_amount": original.get("discount_amount", 0),
        "discount_reason": original.get("discount_reason"),
        "subtotal": original.get("subtotal", 0),
        "grand_total": original.get("grand_total", 0),
        "total_gold_value": original.get("total_gold_value", 0),
        "total_making_charges": original.get("total_making_charges", 0),
        "total_stone_charges": original.get("total_stone_charges", 0),
        "total_hallmark_charges": original.get("total_hallmark_charges", 0),
        "total_other_charges": original.get("total_other_charges", 0),
        "total_weight_grams": original.get("total_weight_grams", 0),
        "total_items_count": original.get("total_items_count", len(cloned_items)),
        # Payment fields — reset to zero
        "advance_paid": 0,
        "amount_paid": 0,
        "total_paid": 0,
        "balance_remaining": original.get("grand_total", 0),
        "payment_count": 0,
        "payment_percentage": 0,
        "overpayment_amount": 0,
        # Delivery
        "expected_delivery_date": original.get("expected_delivery_date"),
        # Status
        "status": "booked",
        "status_history": [{
            "status": "booked",
            "timestamp": now_iso,
            "by": current_user.get("username"),
            "notes": f"Cloned from order {original['order_number']}"
        }],
        # Timestamps
        "created_at": now_iso,
        "created_by": current_user["id"],
        "created_by_name": current_user.get("username"),
        "updated_at": now_iso,
        "updated_by": current_user["id"],
        "order_date": now_iso[:10],
        # Ensure soft-delete field is clear
        "deleted_at": None,
        # Track clone lineage
        "cloned_from_order_id": order_id,
        "cloned_from_order_number": original["order_number"],
        # Version for optimistic locking
        "version": 1,
    }

    await database.db.orders.insert_one(new_order)

    await create_audit_log(
        action="clone",
        resource_type="order",
        resource_id=new_id,
        user=current_user,
        details={
            "new_order_number": new_order_number,
            "cloned_from_order_id": order_id,
            "cloned_from_order_number": original["order_number"],
            "customer": original.get("customer_name"),
            "items_count": len(cloned_items)
        }
    )

    logging.info(
        f"Order {original['order_number']} cloned → {new_order_number} by {current_user.get('username')}"
    )

    return {"id": new_id, "order_number": new_order_number}


# ============== ORDER TEMPLATES ==============

@router.get("/orders/templates")
async def list_order_templates(
    current_user: dict = Depends(get_current_user)
):
    """
    List order templates created by the current user.

    Templates are stored in the `order_templates` collection.
    Each user only sees their own templates.
    """
    cursor = database.db.order_templates.find(
        {"created_by": current_user["id"]},
        sort=[("created_at", -1)]
    )
    docs = await cursor.to_list(None)
    return {"templates": [sanitize_doc(d) for d in docs]}


@router.post("/orders/templates", status_code=201)
async def create_order_template(
    template_data: dict,
    current_user: dict = Depends(get_current_user)
):
    """
    Create a new order template.

    Template document stores reusable item lists + default notes so staff
    can quickly populate a new order without re-entering common details.

    Body fields:
    - name (str, required)
    - items (list of item dicts: type, purity, approx_weight, notes)
    - default_notes (str, optional)
    """
    import uuid

    name = str(template_data.get("name", "")).strip()
    if not name:
        raise HTTPException(status_code=400, detail="Template name is required")

    now_iso = get_ist_now_isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "name": name,
        "items": template_data.get("items", []),
        "default_notes": template_data.get("default_notes", ""),
        "created_by": current_user["id"],
        "created_by_name": current_user.get("username"),
        "created_at": now_iso,
        "updated_at": now_iso
    }

    await database.db.order_templates.insert_one(doc)

    logging.info(f"Order template '{name}' created by {current_user.get('username')}")
    return sanitize_doc(doc)


@router.put("/orders/templates/{template_id}")
async def update_order_template(
    template_id: str,
    template_data: dict,
    current_user: dict = Depends(get_current_user)
):
    """
    Update an order template.

    Only the user who created the template can update it.
    """
    existing = await database.db.order_templates.find_one({
        "id": template_id,
        "created_by": current_user["id"]
    })
    if not existing:
        raise HTTPException(status_code=404, detail="Template not found")

    update_fields = {"updated_at": get_ist_now_isoformat()}

    if "name" in template_data:
        name = str(template_data["name"]).strip()
        if not name:
            raise HTTPException(status_code=400, detail="Template name cannot be empty")
        update_fields["name"] = name

    if "items" in template_data:
        update_fields["items"] = template_data["items"]

    if "default_notes" in template_data:
        update_fields["default_notes"] = template_data["default_notes"]

    await database.db.order_templates.update_one(
        {"id": template_id},
        {"$set": update_fields}
    )

    updated = await database.db.order_templates.find_one({"id": template_id})
    return sanitize_doc(updated)


@router.delete("/orders/templates/{template_id}", status_code=204)
async def delete_order_template(
    template_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Delete an order template.

    Only the user who created the template can delete it.
    Returns 204 No Content on success.
    """
    existing = await database.db.order_templates.find_one({
        "id": template_id,
        "created_by": current_user["id"]
    })
    if not existing:
        raise HTTPException(status_code=404, detail="Template not found")

    await database.db.order_templates.delete_one({"id": template_id})
    logging.info(f"Order template '{existing.get('name')}' deleted by {current_user.get('username')}")
    return None


# ============== DEPRECATED SCAFFOLDING ==============
# The following endpoints were scaffolded in Phase 5 but not fully implemented.
# Use the AI router (/api/ai/*) for vision and voice features instead.
# - OCR/Scan: Use /api/ai/vision/scan-order-form
# - Voice: Use /api/ai/voice/extract-order
