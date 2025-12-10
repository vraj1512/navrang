"""
Notifications API Routes
Unified notifications for approvals and payment reminders
"""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging

# Import dependencies from app/
from app import database
from app.models.user import UserRole
from app.dependencies import require_role

router = APIRouter()


@router.get("/notifications")
async def get_all_notifications(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get all notifications: pending approvals + payment reminders"""
    try:
        # Get pending approvals
        approvals_cursor = database.db.pending_approvals.find({"status": "pending"}).sort("submitted_at", -1)
        approvals = await approvals_cursor.to_list(length=100)

        # Get pending payment reminders (due today or overdue)
        today = get_ist_now().date().isoformat()
        reminders_cursor = database.db.payment_reminders.find({
            "status": {"$in": ["pending", "sent"]},
            "due_date": {"$lte": today}
        }).sort("due_date", 1)
        reminders = await reminders_cursor.to_list(length=100)

        # Format notifications
        notifications = {
            "approvals": [
                {
                    "id": approval.get("id"),
                    "type": approval.get("type"),  # "jewellery_entry" or "settlement"
                    "approval_type": approval.get("type"),  # Keep for compatibility
                    "submitted_by": approval.get("submitted_by"),
                    "submitted_by_name": approval.get("submitted_by_name"),
                    "submitted_at": approval.get("submitted_at"),
                    "data": approval.get("data", {}),
                    "priority": "high" if approval.get("type") == "settlement" else "medium"
                }
                for approval in approvals
            ],
            "payment_reminders": [
                {
                    "id": reminder.get("id"),
                    "type": "payment_reminder",
                    "customer_id": reminder.get("customer_id"),
                    "customer_name": reminder.get("customer_name"),
                    "due_date": reminder.get("due_date"),
                    "amount": reminder.get("amount"),
                    "reminder_type": reminder.get("reminder_type"),
                    "status": reminder.get("status"),
                    "priority": "urgent" if reminder.get("reminder_type") == "overdue" else "normal"
                }
                for reminder in reminders
            ],
            "total_count": len(approvals) + len(reminders),
            "approvals_count": len(approvals),
            "payment_reminders_count": len(reminders)
        }

        return notifications

    except Exception as e:
        logging.error(f"Error fetching notifications: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch notifications")
