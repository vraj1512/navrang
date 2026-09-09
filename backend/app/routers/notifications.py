"""
Notifications API Routes
Unified notifications for approvals and payment reminders
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from app.utils.datetime_utils import get_ist_now
from typing import Optional
import logging

from app import database
from app.models.user import UserRole
from app.dependencies import require_approvals_access, require_role
from app.utils.audit import create_audit_log
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter()


@limiter.limit("60/minute")


@router.delete("/notifications/reset")
async def reset_notifications(
    firm_id: str = Query("NJ", description="Firm ID (NJ or IE1) — only reminders for this firm are deleted"),
    clear_approvals: bool = Query(False, description="Also clear processed approvals (approved/rejected)"),
    clear_reminders: bool = Query(True, description="Clear payment reminders for the specified firm"),
    clear_order_reminders: bool = Query(True, description="Clear order reminders for the specified firm"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Reset/clear old notifications from the system, scoped to the specified firm.

    This will:
    - Clear payment_reminders for the given firm (scheduler will regenerate fresh ones)
    - Clear order_reminders for the given firm (scheduler will regenerate fresh ones)
    - Optionally clear processed approvals (approved/rejected only, NOT pending; firm-agnostic)

    Use this when notifications are stale or you want a fresh start.
    """
    try:
        # Build firm-scoped filter — never wipe across all firms at once
        if firm_id == "NJ":
            firm_query = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_query = {"firm_id": firm_id}

        results = {
            "payment_reminders_deleted": 0,
            "order_reminders_deleted": 0,
            "approvals_deleted": 0
        }

        if clear_reminders:
            result = await database.db.payment_reminders.delete_many(firm_query)
            results["payment_reminders_deleted"] = result.deleted_count
            logging.info(f"Cleared {result.deleted_count} payment reminders for firm {firm_id}")

        if clear_order_reminders:
            result = await database.db.order_reminders.delete_many(firm_query)
            results["order_reminders_deleted"] = result.deleted_count
            logging.info(f"Cleared {result.deleted_count} order reminders for firm {firm_id}")

        if clear_approvals:
            result = await database.db.pending_approvals.delete_many({
                "status": {"$in": ["approved", "rejected"]}
            })
            results["approvals_deleted"] = result.deleted_count
            logging.info(f"Cleared {result.deleted_count} processed approvals")

        await create_audit_log(
            action="notifications_reset",
            resource_type="notifications",
            resource_id="bulk",
            user=current_user,
            details={
                "firm_id": firm_id,
                "payment_reminders_deleted": results["payment_reminders_deleted"],
                "order_reminders_deleted": results["order_reminders_deleted"],
                "approvals_deleted": results["approvals_deleted"],
            }
        )

        return {
            "success": True,
            "message": f"Notifications reset successfully for firm {firm_id}. Scheduler will regenerate fresh reminders.",
            "deleted": results
        }

    except Exception as e:
        logging.error(f"Error resetting notifications: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to reset notifications: {str(e)}")


@limiter.limit("60/minute")


@router.post("/notifications/trigger-refresh")
async def trigger_notification_refresh(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Manually trigger the scheduler jobs to regenerate notifications immediately.
    
    This runs:
    - create_payment_reminders: Creates reminders for upcoming dues
    - process_order_reminders: Creates order-related alerts
    """
    from app.scheduler.jobs import create_payment_reminders, process_order_reminders
    
    try:
        results = {}
        
        logging.info("Manually triggering create_payment_reminders...")
        await create_payment_reminders()
        results["payment_reminders"] = "triggered"
        
        logging.info("Manually triggering process_order_reminders...")
        await process_order_reminders()
        results["order_reminders"] = "triggered"
        
        return {
            "success": True,
            "message": "Notification jobs triggered successfully",
            "jobs": results
        }
        
    except Exception as e:
        logging.error(f"Error triggering notification refresh: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to trigger refresh: {str(e)}")


@limiter.limit("60/minute")


@router.get("/notifications")
async def get_all_notifications(
    firm_id: Optional[str] = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_approvals_access)
):
    """Get all notifications: pending approvals + payment reminders"""
    try:
        # Build firm filter for payment reminders
        if firm_id == "NJ":
            firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        else:
            firm_filter = {"firm_id": firm_id}

        # Get pending approvals (approvals are NJ-only/shared — no firm filter)
        approvals_cursor = database.db.pending_approvals.find({"status": "pending"}).sort("submitted_at", -1)
        approvals = await approvals_cursor.to_list(length=100)

        # Get pending payment reminders (due today or overdue), scoped to firm
        today = get_ist_now().date().isoformat()
        reminders_cursor = database.db.payment_reminders.find({
            "status": {"$in": ["pending", "sent"]},
            "due_date": {"$lte": today},
            **firm_filter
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