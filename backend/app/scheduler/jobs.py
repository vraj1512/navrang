"""Scheduler job definitions reused by server and worker."""

import logging
import uuid
from datetime import datetime, timedelta, date

import pytz

from app.database import db
from app.services.cache_service import redis_client
from app.utils.datetime_utils import get_ist_now_isoformat
from app.config import Config


async def update_overdue_statuses():
    """Check and update overdue installments and debits daily."""
    logging.info("Running scheduled job: update_overdue_statuses")

    try:
        today = date.today().isoformat()
        result = await db.installment_plans.update_many(
            {
                "status": {"$ne": "completed"},
                "end_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        logging.info("Updated %s overdue installment plans", result.modified_count)

        result = await db.customer_debits.update_many(
            {
                "payment_status": {"$ne": "fully_paid"},
                "due_date": {"$lt": today}
            },
            {"$set": {"payment_status": "overdue"}}
        )
        logging.info("Updated %s overdue customer debits", result.modified_count)

    except Exception as exc:
        logging.error("Error updating overdue statuses: %s", exc, exc_info=True)


async def create_payment_reminders():
    """Create payment reminders for upcoming dues."""
    logging.info("Running scheduled job: create_payment_reminders")

    try:
        today = date.today()
        target_date = (today + timedelta(days=3)).isoformat()

        plans = await db.installment_plans.find({
            "status": "active",
            "next_payment_date": {"$lte": target_date}
        }).to_list(None)

        for plan in plans:
            existing = await db.payment_reminders.find_one({
                "customer_id": plan["customer_id"],
                "plan_id": plan["id"],
                "due_date": plan["next_payment_date"],
                "status": "pending"
            })

            if existing:
                continue

            reminder = {
                "id": str(uuid.uuid4()),
                "customer_id": plan["customer_id"],
                "customer_name": plan["customer_name"],
                "plan_id": plan["id"],
                "amount_due": plan["installment_amount"],
                "due_date": plan["next_payment_date"],
                "reminder_type": "installment",
                "status": "pending",
                "retry_count": 0,
                "created_at": get_ist_now_isoformat()
            }
            await db.payment_reminders.insert_one(reminder)
            logging.info("Created reminder for customer %s", plan.get("customer_name"))

    except Exception as exc:
        logging.error("Error creating payment reminders: %s", exc, exc_info=True)


async def process_order_reminders():
    """Process order reminders for upcoming deliveries and production tracking."""
    logging.info("Running scheduled job: process_order_reminders")

    try:
        today = date.today()

        production_start_date = today + timedelta(days=30)
        orders_needing_production = await db.orders.find({
            "deleted_at": None,
            "status": "booked",
            "expected_delivery_date": {"$lte": production_start_date.isoformat()}
        }).to_list(None)

        for order in orders_needing_production:
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "start_production",
                "status": {"$in": ["pending", "sent"]}
            })

            if existing:
                continue

            reminder = {
                "id": str(uuid.uuid4()),
                "order_id": order["id"],
                "order_number": order["order_number"],
                "customer_name": order["customer_name"],
                "customer_phone": order.get("customer_phone"),
                "reminder_type": "start_production",
                "reminder_date": today.isoformat(),
                "target": "shop",
                "message": (
                    f"Start production for {order['order_number']} - {order['customer_name']}. "
                    f"Delivery: {order['expected_delivery_date']}"
                ),
                "status": "pending",
                "channel": "push",
                "created_at": get_ist_now_isoformat()
            }
            await db.order_reminders.insert_one(reminder)
            logging.info("Created production start reminder for %s", order["order_number"])

        tomorrow = (today + timedelta(days=1)).isoformat()
        orders_due_tomorrow = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "expected_delivery_date": tomorrow
        }).to_list(None)

        for order in orders_due_tomorrow:
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "delivery_tomorrow",
                "reminder_date": today.isoformat()
            })

            if existing:
                continue

            reminder = {
                "id": str(uuid.uuid4()),
                "order_id": order["id"],
                "order_number": order["order_number"],
                "customer_name": order["customer_name"],
                "customer_phone": order.get("customer_phone"),
                "reminder_type": "delivery_tomorrow",
                "reminder_date": today.isoformat(),
                "target": "shop",
                "message": (
                    f"DELIVERY TOMORROW: {order['order_number']} - {order['customer_name']}. "
                    f"Balance: Rs.{order.get('balance_remaining', 0):,.0f}"
                ),
                "status": "pending",
                "channel": "push",
                "created_at": get_ist_now_isoformat()
            }
            await db.order_reminders.insert_one(reminder)
            logging.info("Created delivery tomorrow reminder for %s", order["order_number"])

        week_ago = (today - timedelta(days=7)).isoformat()
        low_advance_orders = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "payment_percentage": {"$lt": 30}
        }).to_list(None)

        for order in low_advance_orders:
            existing = await db.order_reminders.find_one({
                "order_id": order["id"],
                "reminder_type": "low_advance_warning",
                "created_at": {"$gte": week_ago}
            })

            if existing:
                continue

            reminder = {
                "id": str(uuid.uuid4()),
                "order_id": order["id"],
                "order_number": order["order_number"],
                "customer_name": order["customer_name"],
                "customer_phone": order.get("customer_phone"),
                "reminder_type": "low_advance_warning",
                "reminder_date": today.isoformat(),
                "target": "shop",
                "message": (
                    f"LOW ADVANCE: {order['order_number']} - Only {order.get('payment_percentage', 0):.0f}% paid. "
                    f"Contact {order['customer_name']}"
                ),
                "status": "pending",
                "channel": "push",
                "created_at": get_ist_now_isoformat()
            }
            await db.order_reminders.insert_one(reminder)
            logging.info("Created low advance reminder for %s", order["order_number"])

        logging.info("Order reminder processing complete")

    except Exception as exc:
        logging.error("Error in process_order_reminders: %s", exc, exc_info=True)


async def send_pending_notifications():
    """Send pending payment reminder notifications via OneSignal."""
    from app.services.notification_service import send_onesignal_notification

    ist = pytz.timezone('Asia/Kolkata')
    current_hour = datetime.now(ist).hour

    if current_hour < 11 or current_hour > 21:
        logging.debug("Outside notification window (11 AM - 9 PM IST)")
        return

    logging.info("Running scheduled job: send_pending_notifications")

    try:
        reminders = await db.payment_reminders.find({
            "status": "pending",
            "sent_at": {"$exists": False}
        }).limit(50).to_list(None)

        if not Config.ONESIGNAL_ENABLED:
            logging.warning("OneSignal not configured, skipping notifications")
            return

        for reminder in reminders:
            try:
                retry_count = reminder.get("retry_count", 0)
                if retry_count >= 3:
                    await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {"status": "failed"}}
                    )
                    continue

                message = (
                    f"Payment reminder: ₹{reminder['amount_due']} due on {reminder['due_date']} "
                    f"for {reminder['customer_name']}"
                )

                success = await send_onesignal_notification(
                    message=message,
                    title="Payment Reminder",
                    data={
                        "type": "payment_reminder",
                        "reminder_id": reminder["id"],
                        "customer_id": reminder["customer_id"]
                    }
                )

                if success:
                    await db.payment_reminders.update_one(
                        {"id": reminder["id"], "status": "pending"},
                        {"$set": {
                            "status": "sent",
                            "sent_at": get_ist_now_isoformat(),
                            "retry_count": retry_count
                        }}
                    )
                    logging.info("Sent notification for reminder %s", reminder["id"])
                else:
                    new_retry_count = retry_count + 1
                    status = "failed" if new_retry_count >= 3 else "pending"

                    await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {
                            "status": status,
                            "retry_count": new_retry_count,
                            "last_retry_at": get_ist_now_isoformat()
                        }}
                    )
                    logging.warning(
                        "Failed to send reminder %s. Attempt %s/3",
                        reminder["id"],
                        new_retry_count
                    )

            except Exception as exc:
                logging.error(
                    "Error sending notification for reminder %s: %s",
                    reminder.get("id"),
                    exc
                )

    except Exception as exc:
        logging.error("Error in send_pending_notifications: %s", exc, exc_info=True)


async def cleanup_old_cache():
    """Maintenance job: log cache stats and optionally cleanup."""
    logging.info("Running scheduled job: cleanup_old_cache")

    try:
        if redis_client:
            info = await redis_client.info('stats')
            total_commands = info.get('total_commands_processed', 0)

            keyspace_info = await redis_client.info('keyspace')
            db_keys = keyspace_info.get('db0', {})

            logging.info("✅ Cache Stats: %s commands processed", total_commands)
            if db_keys:
                logging.info("   Cache Keys: %s", db_keys)
        else:
            logging.debug("Redis not configured, skipping cache cleanup")

    except Exception as exc:
        logging.error("Error in cleanup_old_cache: %s", exc, exc_info=True)