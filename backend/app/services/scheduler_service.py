"""
Background Job Scheduler Service

Manages automated background jobs:
- Update overdue statuses (daily at 2 AM)
- Create payment reminders (every 6 hours)
- Send pending notifications (hourly, 11 AM - 9 PM IST)
"""

import logging
import uuid
from datetime import datetime, timezone, timedelta, date
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from ..database import get_database
from .cache_service import invalidate_cache
from .notification_service import send_onesignal_notification


# Global scheduler instance
scheduler = AsyncIOScheduler()


async def update_overdue_statuses():
    """
    Background job: Update overdue installments and debits
    Runs daily at 2 AM to mark pending/partial payments as overdue
    """
    try:
        logging.info("🔄 Running overdue status update job...")
        db = get_database()

        today = datetime.now(timezone.utc).date().isoformat()

        # Update overdue installment schedules
        result = await db.installment_schedules.update_many(
            {
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info(f"✓ Updated {result.modified_count} overdue installment schedules")

        # Update overdue customer debits
        result = await db.customer_debits.update_many(
            {
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info(f"✓ Updated {result.modified_count} overdue customer debits")

        # Invalidate related caches
        await invalidate_cache("ledger:*")
        await invalidate_cache("balance:*")

        logging.info("✅ Overdue status update job completed")

    except Exception as e:
        logging.error(f"❌ Overdue status update job failed: {e}")


async def create_payment_reminders():
    """
    Background job: Auto-create payment reminders for due installments and debits
    Runs every 6 hours to create reminders for payments due today or tomorrow
    """
    try:
        logging.info("🔔 Creating payment reminders for due payments...")
        db = get_database()

        today = datetime.now(timezone.utc).date().isoformat()
        tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()

        # Process in batches to prevent memory exhaustion
        reminders_created = 0
        batch_size = 1000
        skip = 0
        max_iterations = 100  # 🚨 P0 FIX: Prevent infinite loop (max 100k schedules)

        # Process installment schedules in batches
        iterations = 0
        while True:
            iterations += 1
            if iterations > max_iterations:
                logging.warning(f"⚠️ Reached max iterations ({max_iterations}) processing installments. Stopping.")
                break

            installments = await db.installment_schedules.find({
                "status": {"$in": ["pending", "partial", "overdue"]},
                "due_date": {"$lte": tomorrow}
            }).skip(skip).limit(batch_size).to_list(length=batch_size)

            if not installments:
                break  # No more records

            for inst in installments:
                # Check if reminder already exists for this installment
                existing = await db.payment_reminders.find_one({
                    "installment_plan_id": inst.get("plan_id"),
                    "due_date": inst.get("due_date"),
                    "customer_id": inst.get("customer_id"),
                    "status": {"$in": ["pending", "sent"]}
                })

                if not existing:
                    # Get customer info
                    customer = await db.customers.find_one({"id": inst.get("customer_id")})
                    if customer:
                        reminder = {
                            "id": str(uuid.uuid4()),
                            "customer_id": inst.get("customer_id"),
                            "customer_name": customer.get("name"),
                            "installment_plan_id": inst.get("plan_id"),
                            "due_date": inst.get("due_date"),
                            "amount": inst.get("due_amount", 0),
                            "reminder_type": "overdue" if inst.get("status") == "overdue" else "installment",
                            "status": "pending",
                            "whatsapp_sent": False,
                            "push_sent": False,
                            "created_at": datetime.now(timezone.utc).isoformat()
                        }
                        await db.payment_reminders.insert_one(reminder)
                        reminders_created += 1

            skip += batch_size  # Move to next batch

        # Create reminders for customer debits due today or overdue (also batched)
        skip = 0  # Reset skip for debits batch
        iterations = 0  # Reset iteration counter for debits

        while True:
            iterations += 1
            if iterations > max_iterations:
                logging.warning(f"⚠️ Reached max iterations ({max_iterations}) processing debits. Stopping.")
                break

            debits = await db.customer_debits.find({
                "status": {"$in": ["pending", "partial"]},
                "due_date": {"$ne": None},
                "$expr": {
                    "$lte": [
                        {"$dateFromString": {"dateString": "$due_date"}},
                        {"$dateFromString": {"dateString": tomorrow}}
                    ]
                }
            }).skip(skip).limit(batch_size).to_list(length=batch_size)

            if not debits:
                break  # No more records

            for debit in debits:
                # Check if reminder already exists
                due_date_str = debit.get("due_date")
                if isinstance(due_date_str, date):
                    due_date_str = due_date_str.isoformat()

                existing = await db.payment_reminders.find_one({
                    "customer_id": debit.get("customer_id"),
                    "due_date": due_date_str,
                    "reminder_type": "overdue",
                    "status": {"$in": ["pending", "sent"]}
                })

                if not existing:
                    reminder = {
                        "id": str(uuid.uuid4()),
                        "customer_id": debit.get("customer_id"),
                        "customer_name": debit.get("customer_name"),
                        "installment_plan_id": None,
                        "due_date": due_date_str,
                        "amount": debit.get("remaining_amount", debit.get("debit_amount", 0)),
                        "reminder_type": "overdue",
                        "status": "pending",
                        "whatsapp_sent": False,
                        "push_sent": False,
                        "created_at": datetime.now(timezone.utc).isoformat()
                    }
                    await db.payment_reminders.insert_one(reminder)
                    reminders_created += 1

            skip += batch_size  # Move to next batch

        logging.info(f"✅ Created {reminders_created} new payment reminders")

    except Exception as e:
        logging.error(f"❌ Create payment reminders job failed: {e}")


async def send_pending_notifications():
    """
    Background job: Send pending payment notifications
    Runs hourly but only sends notifications between 11 AM - 9 PM IST
    """
    try:
        # Get current time in IST (UTC + 5:30)
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        current_hour = ist_now.hour

        # Only run between 11 AM and 9 PM IST
        if current_hour < 11 or current_hour >= 21:
            logging.info(f"⏰ Outside notification hours (current: {current_hour}:00 IST). Skipping...")
            return

        logging.info(f"📲 Processing pending notifications at {current_hour}:00 IST...")
        db = get_database()

        today = datetime.now(timezone.utc).date().isoformat()

        # Find pending reminders for today or overdue
        reminders_cursor = db.payment_reminders.find({
            "status": "pending",
            "due_date": {"$lte": today}
        }).limit(50)  # Process max 50 per run to avoid overload

        reminders = await reminders_cursor.to_list(length=50)
        notifications_sent = 0

        for reminder in reminders:
            # Send OneSignal push notification to admin/staff
            customer_name = reminder.get("customer_name", "Customer")
            amount = reminder.get("amount", 0)
            reminder_type = reminder.get("reminder_type", "due")

            title = "🚨 Overdue Payment" if reminder_type == "overdue" else "💰 Payment Due Today"
            message = f"{customer_name} - ₹{amount:,.0f} {reminder_type}"

            # Send to admin and staff (they manage payment collections)
            notification_sent = await send_onesignal_notification(
                title=title,
                message=message,
                user_tags=None,  # Send to all subscribed users (admin/staff)
                data={
                    "type": "payment_reminder",
                    "customer_id": reminder.get("customer_id"),
                    "customer_name": customer_name,
                    "amount": amount,
                    "due_date": reminder.get("due_date"),
                    "reminder_type": reminder_type,
                    "url": "/notifications"
                }
            )

            # Mark as sent
            await db.payment_reminders.update_one(
                {"id": reminder.get("id")},
                {"$set": {
                    "status": "sent",
                    "push_sent": notification_sent,
                    "sent_at": datetime.now(timezone.utc).isoformat()
                }}
            )
            notifications_sent += 1

        logging.info(f"✅ Sent {notifications_sent} payment notifications")

    except Exception as e:
        logging.error(f"❌ Send notifications job failed: {e}")


def start_scheduler():
    """
    Start the background job scheduler
    Called during application startup
    """
    try:
        logging.info("🔄 Starting background job scheduler...")

        # Job 1: Update overdue statuses - Daily at 2 AM
        scheduler.add_job(
            update_overdue_statuses,
            trigger=CronTrigger(hour=2, minute=0),
            id="update_overdue_statuses",
            name="Update overdue payment statuses",
            replace_existing=True
        )

        # Job 2: Create payment reminders - Every 6 hours
        scheduler.add_job(
            create_payment_reminders,
            trigger=CronTrigger(hour="*/6"),
            id="create_payment_reminders",
            name="Create payment reminders",
            replace_existing=True
        )

        # Job 3: Send pending notifications - Every hour
        scheduler.add_job(
            send_pending_notifications,
            trigger=CronTrigger(minute=0),  # Every hour on the hour
            id="send_pending_notifications",
            name="Send pending payment notifications",
            replace_existing=True
        )

        scheduler.start()
        logging.info("✅ Background job scheduler started")

    except Exception as e:
        logging.error(f"❌ Failed to start scheduler: {e}")


def stop_scheduler():
    """
    Stop the background job scheduler
    Called during application shutdown
    """
    try:
        logging.info("🔄 Stopping background job scheduler...")
        if scheduler.running:
            scheduler.shutdown()
            logging.info("✅ Background job scheduler stopped")
    except Exception as e:
        logging.error(f"❌ Failed to stop scheduler: {e}")
