"""
Payment Reminders API Routes
Customer payment reminder scheduling and tracking
"""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timezone
import logging

# Import dependencies from app/
from app import database
from app.models.notification import PaymentReminder, PaymentReminderCreate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import require_role

router = APIRouter()


@router.post("/payment-reminders", response_model=PaymentReminder)
async def create_payment_reminder(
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
        reminder_type=reminder.reminder_type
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
    """Get payment reminders due today"""
    today = datetime.now(timezone.utc).date().isoformat()
    reminders = await database.db.payment_reminders.find({
        "due_date": {"$lte": today},
        "status": "pending"
    }).sort("due_date", 1).to_list(length=None)
    return [PaymentReminder(**reminder) for reminder in reminders]

@router.put("/payment-reminders/{reminder_id}/mark-sent")
async def mark_reminder_sent(
    reminder_id: str,
    notification_type: str,  # "whatsapp" or "push"
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Mark reminder as sent"""
    # BUG FIX: Add sent_at timestamp when marking as sent
    update_data = {
        "status": "sent",
        "sent_at": datetime.now(timezone.utc).isoformat()
    }
    if notification_type == "whatsapp":
        update_data["whatsapp_sent"] = True
    elif notification_type == "push":
        update_data["push_sent"] = True

    result = await database.db.payment_reminders.update_one(
        {"id": reminder_id},
        {"$set": update_data}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Reminder not found")
    return {"message": "Reminder marked as sent"}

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
