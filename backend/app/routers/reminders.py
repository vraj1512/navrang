"""
Payment Reminders API Routes
Customer payment reminder scheduling and tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging

from app import database
from app.models.notification import PaymentReminder, PaymentReminderCreate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import require_role

from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)

router = APIRouter()


@router.post("/payment-reminders", response_model=PaymentReminder)
@limiter.limit("10/minute")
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
        retry_count=0
    )

    await database.db.payment_reminders.insert_one(reminder_obj.dict())
    return reminder_obj

@router.get("/payment-reminders")
async def get_pending_reminders(
    page: int = 1,
    page_size: int = 50,
    status: str = "pending",
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders with pagination and status filter"""
    query = {"status": status} if status else {}

    result = await paginate_results(
        collection=database.db.payment_reminders,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="due_date",
        sort_order=1  # Ascending - earliest due dates first
    )

    # Transform to PaymentReminder models
    result["items"] = [PaymentReminder(**reminder).dict() for reminder in result["items"]]
    return result

@router.get("/payment-reminders/due-today")
async def get_due_today_reminders(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get payment reminders due today (including those pending retry)"""
    today = get_ist_now().date().isoformat()
    
    # Query for items due today or earlier that are pending/failed and not max retried
    reminders = await database.db.payment_reminders.find({
        "due_date": {"$lte": today},
        "status": {"$in": ["pending", "failed"]}, 
        "$or": [
            {"retry_count": {"$exists": False}},  # Never tried
            {"retry_count": {"$lt": 3}}  # Still have retries left
        ]
    }).sort("due_date", 1).limit(100).to_list(length=100)
    
    return [PaymentReminder(**reminder) for reminder in reminders]

@router.put("/payment-reminders/{reminder_id}/mark-sent")
async def mark_reminder_sent(
    reminder_id: str,
    notification_type: str,  # "whatsapp" or "push"
    success: bool = True,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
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
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Mark reminder as paid"""
    result = await database.db.payment_reminders.update_one(
        {"id": reminder_id},
        {"$set": {"status": "paid"}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Reminder not found")
    return {"message": "Reminder marked as paid"}
