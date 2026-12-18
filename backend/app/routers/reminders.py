"""
Payment Reminders API Routes
Customer payment reminder scheduling and tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from typing import Optional
import logging

from app import database
from app.models.notification import PaymentReminder, PaymentReminderCreate, reminder_display_amount
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.utils.audit import create_audit_log
from app.dependencies import require_role, firm_document_guard

_reminder_guard = firm_document_guard("payment_reminders", "reminder_id")
from app.services.whatsapp_service import (
    send_whatsapp_message,
    NotificationType,
    validate_phone_number
)
from app.services.aisensy_service import (
    AiSensyError,
    aisensy_reminder_configured,
    send_payment_reminder,
)

from slowapi import Limiter
from slowapi.util import get_remote_address


def _resolve_firm(request: Request) -> str:
    """Resolve firm context exactly like advance.py: query param wins, NJ is
    the default, IE1 requires a valid short-lived X-Firm-Token (verified via
    verify_firm_access)."""
    from app.dependencies import verify_firm_access
    firm_id = request.query_params.get("firm_id", "NJ") or "NJ"
    if firm_id not in ("NJ", "IE1"):
        raise HTTPException(status_code=400, detail="Unsupported firm")
    return verify_firm_access(firm_id, request)
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter()


@router.post("/payment-reminders", response_model=PaymentReminder)
async def create_payment_reminder(
    request: Request,
    reminder: PaymentReminderCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Create payment reminder for customer"""
    # Get customer name
    customer = await database.db.customers.find_one({"id": reminder.customer_id})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    reminder_obj = PaymentReminder(
        customer_id=reminder.customer_id,
        customer_name=customer["name"],
        installment_plan_id=reminder.installment_plan_id,
        due_date=reminder.due_date,
        amount=reminder.amount,
        reminder_type=reminder.reminder_type,
        status="pending",
        retry_count=0,
        firm_id=_resolve_firm(request),
    )

    await database.db.payment_reminders.insert_one(reminder_obj.model_dump())
    return reminder_obj

@router.get("/payment-reminders")
async def get_pending_reminders(
    page: int = 1,
    page_size: int = 50,
    status: str = "pending",
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders with pagination and status filter"""
    query = {"status": status} if status else {}

    # Build firm filter
    if firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = {"firm_id": firm_id}

    query.update(firm_filter)

    result = await paginate_results(
        collection=database.db.payment_reminders,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="due_date",
        sort_order=1  # Ascending - earliest due dates first
    )

    # Transform to PaymentReminder models
    result["items"] = [PaymentReminder(**reminder).model_dump() for reminder in result["items"]]
    # Scheduler docs store the payable amount in `amount_due` (amount=None).
    # Fill `amount` from the fallback so every row renders a value client-side.
    for item in result["items"]:
        if item.get("amount") is None:
            item["amount"] = reminder_display_amount(item)
    return result

@router.get("/payment-reminders/due-today")
async def get_due_today_reminders(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders due today (including those pending retry)"""
    today = get_ist_now().date().isoformat()

    # Build firm filter
    if firm_id == "NJ":
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        firm_filter = {"firm_id": firm_id}

    # Query for items due today or earlier that are pending/failed and not max retried.
    # Use $and to combine the retry $or with the firm $or safely (avoids key collision).
    retry_clause = {"$or": [
        {"retry_count": {"$exists": False}},  # Never tried
        {"retry_count": {"$lt": 3}}           # Still have retries left
    ]}
    reminders = await database.db.payment_reminders.find({
        "$and": [
            {"due_date": {"$lte": today}},
            {"status": {"$in": ["pending", "failed"]}},
            retry_clause,
            firm_filter,
        ]
    }).sort("due_date", 1).limit(100).to_list(length=100)

    return [PaymentReminder(**reminder) for reminder in reminders]

@router.put("/payment-reminders/{reminder_id}/mark-sent")
async def mark_reminder_sent(
    reminder_id: str,
    notification_type: str,  # "whatsapp" or "push"
    success: bool = True,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    __: None = Depends(_reminder_guard)
):
    """
    Mark reminder as sent (or failed)
    
    Tracks retry attempts (max 3 retries).
    Only marks as "sent" after successful delivery.
    Marks as "failed" after max retries exceeded.
    """
    # Get current reminder state
    reminder = await database.db.payment_reminders.find_one({"id": reminder_id})
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    retry_count = reminder.get("retry_count", 0)
    max_retries = 3

    if success:
        # Notification sent successfully
        update_data = {
            "status": "sent",
            "sent_at": get_ist_now_isoformat(),
            "retry_count": retry_count
        }
        if notification_type == "whatsapp":
            update_data["whatsapp_sent"] = True
        elif notification_type == "push":
            update_data["push_sent"] = True

        await database.db.payment_reminders.update_one(
            {"id": reminder_id},
            {"$set": update_data}
        )
        return {"message": "Reminder marked as sent", "retry_count": retry_count}
    else:
        # Notification failed - increment retry count
        new_retry_count = retry_count + 1

        if new_retry_count >= max_retries:
            # Max retries exceeded - mark as failed
            await database.db.payment_reminders.update_one(
                {"id": reminder_id},
                {"$set": {
                    "status": "failed",
                    "retry_count": new_retry_count,
                    "failed_at": get_ist_now_isoformat()
                }}
            )
            logging.warning(f"Reminder {reminder_id} failed after {new_retry_count} attempts")
            return {"message": "Reminder marked as failed (max retries exceeded)", "retry_count": new_retry_count}
        else:
            # Still have retries left - keep as pending
            await database.db.payment_reminders.update_one(
                {"id": reminder_id},
                {"$set": {
                    "retry_count": new_retry_count,
                    "last_retry_at": get_ist_now_isoformat()
                }}
            )
            logging.info(f"Reminder {reminder_id} failed, will retry (attempt {new_retry_count}/{max_retries})")
            return {"message": f"Notification failed, will retry (attempt {new_retry_count}/{max_retries})", "retry_count": new_retry_count}

@router.put("/payment-reminders/{reminder_id}/mark-paid")
async def mark_reminder_paid(
    reminder_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    __: None = Depends(_reminder_guard)
):
    """Mark reminder as paid"""
    reminder = await database.db.payment_reminders.find_one({"id": reminder_id})
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")
    result = await database.db.payment_reminders.update_one(
        {"id": reminder_id},
        {"$set": {"status": "paid"}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Reminder not found")

    # If this reminder is tied to an installment schedule, mark the schedule
    # paid too — otherwise the plan still shows it pending and the scheduler
    # re-creates a fresh reminder for the same due amount tomorrow.
    schedule_id = reminder.get("schedule_id")
    if schedule_id:
        await database.db.installment_schedules.update_one(
            {"id": schedule_id, "status": {"$in": ["pending", "overdue", "partial"]}},
            {"$set": {"status": "paid", "paid_at": get_ist_now_isoformat()}},
        )

    return {"message": "Reminder marked as paid"}


@router.put("/payment-reminders/{reminder_id}/cancel")
async def cancel_reminder(
    reminder_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    __: None = Depends(_reminder_guard)
):
    """Cancel a reminder (no longer relevant — customer paid outside the app,
    plan deleted, entered by mistake, etc.). Cancelled reminders never send."""
    result = await database.db.payment_reminders.update_one(
        {"id": reminder_id, "status": {"$in": ["pending", "sent", "failed"]}},
        {"$set": {
            "status": "cancelled",
            "cancelled_at": get_ist_now_isoformat(),
        }}
    )
    if result.modified_count == 0:
        existing = await database.db.payment_reminders.find_one({"id": reminder_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Reminder not found")
        return {"message": "Reminder was already resolved", "status": existing.get("status")}
    return {"message": "Reminder cancelled"}


@router.post("/payment-reminders/{reminder_id}/send")
async def send_payment_reminder(
    request: Request,
    reminder_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
    __: None = Depends(_reminder_guard)
):
    """
    Send payment reminder via WhatsApp/SMS

    This endpoint:
    1. Retrieves the reminder and customer details
    2. Formats a payment reminder message
    3. Sends via WhatsApp service
    4. Updates reminder status based on delivery result
    """
    # Get reminder
    reminder = await database.db.payment_reminders.find_one({"id": reminder_id})
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if reminder.get("status") == "sent":
        return {"message": "Reminder already sent", "reminder": reminder}

    # Get customer to retrieve phone number
    customer = await database.db.customers.find_one({"id": reminder.get("customer_id")})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")

    # Customers store the number as `contact`; older records used `phone`.
    phone = customer.get("contact") or customer.get("phone") or customer.get("whatsapp")
    if not phone:
        raise HTTPException(status_code=400, detail="Customer phone number not found")

    # Validate phone number
    is_valid, result = validate_phone_number(phone)
    if not is_valid:
        raise HTTPException(status_code=400, detail=f"Invalid phone number: {result}")
    phone_cleaned = result

    # Format reminder message
    customer_name = reminder.get("customer_name", customer.get("name", "Valued Customer"))
    amount = reminder.get("amount", 0)
    due_date = reminder.get("due_date", "")
    reminder_type = reminder.get("reminder_type", "whatsapp")

    message = f"""💰 *Payment Reminder*

नमस्ते {customer_name},

Gentle reminder about your pending payment.

💵 *Amount:* ₹{amount:,.2f}
📅 *Due Date:* {due_date}

Please complete the payment at your earliest convenience.

Payment Methods:
• Cash
• Card
• UPI
• Bank Transfer

📞 Contact us for any queries.

Thank you!
Navrang Jewellers"""

    # Send reminder based on type
    send_result = {"success": False}

    if reminder_type in ["whatsapp", "both"]:
        if aisensy_reminder_configured():
            try:
                result = await send_payment_reminder(
                    destination=phone_cleaned,
                    user_name=customer_name,
                    amount=amount,
                    due_date=str(due_date or ""),
                )
                send_result = {"success": True, "provider": "aisensy", **result}
            except AiSensyError as exc:
                send_result = {"success": False, "provider": "aisensy", "error": str(exc)}
        else:
            send_result = await send_whatsapp_message(
                phone=phone_cleaned,
                message=message,
                notification_type=NotificationType.PAYMENT_REMINDER
            )
    elif reminder_type == "sms":
        # SMS service not implemented yet, log for now
        logging.warning(f"SMS not implemented, would send to {phone_cleaned}: {message[:50]}...")
        send_result = {"success": False, "error": "SMS service not implemented"}

    # Update reminder status based on send result
    if send_result.get("success"):
        update_data = {
            "status": "sent",
            "sent_at": get_ist_now_isoformat(),
            "whatsapp_sent": True if reminder_type in ["whatsapp", "both"] else False,
            "sms_sent": True if reminder_type == "sms" else False
        }
        await database.db.payment_reminders.update_one(
            {"id": reminder_id},
            {"$set": update_data}
        )

        # AUDIT LOG — track every customer-facing reminder we send
        await create_audit_log(
            action="payment_reminder_sent",
            resource_type="payment_reminder",
            resource_id=reminder_id,
            user=current_user,
            details={
                "customer_id": reminder.get("customer_id"),
                "customer_name": customer_name,
                "amount": amount,
                "due_date": due_date,
                "channel": reminder_type,
                "phone_last4": phone_cleaned[-4:] if phone_cleaned else None
            }
        )

        return {
            "message": "Reminder sent successfully",
            "result": send_result
        }
    else:
        # Increment retry count on failure
        retry_count = reminder.get("retry_count", 0) + 1
        if retry_count >= 3:
            await database.db.payment_reminders.update_one(
                {"id": reminder_id},
                {"$set": {
                    "status": "failed",
                    "retry_count": retry_count,
                    "failed_at": get_ist_now_isoformat()
                }}
            )
            raise HTTPException(
                status_code=500,
                detail=f"Failed to send reminder after {retry_count} attempts: {send_result.get('error', 'Unknown error')}"
            )
        else:
            await database.db.payment_reminders.update_one(
                {"id": reminder_id},
                {"$set": {"retry_count": retry_count}}
            )
            raise HTTPException(
                status_code=500,
                detail=f"Failed to send reminder (will retry): {send_result.get('error', 'Unknown error')}"
            )
