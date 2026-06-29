"""
📅 SCHEDULED REMINDERS SERVICE - Phase 15

Automated WhatsApp reminders for:
- Delivery reminders (1 day before delivery)
- Payment reminders (for pending balance)
- Overdue delivery alerts

Uses APScheduler for background task scheduling.
"""

import logging
from datetime import datetime, timedelta
from typing import List, Dict
from collections import defaultdict
from threading import Lock
from app import database
from app.services.whatsapp_service import (
    send_whatsapp_message,
    format_delivery_reminder_message,
    format_payment_reminder_message,
    NotificationType
)
from app.utils.datetime_utils import get_ist_now

# ============================================================================
# RATE LIMITING: Prevent notification spam per customer
# ============================================================================
# Track reminders sent per customer within a time window
# Structure: {customer_id: {"count": int, "window_start": datetime}}
_reminder_rate_tracker = defaultdict(lambda: {"count": 0, "window_start": None})
_tracker_lock = Lock()

# Rate limit configuration
MAX_REMINDERS_PER_HOUR_PER_CUSTOMER = 3
RATE_LIMIT_WINDOW_MINUTES = 60


def _check_rate_limit(customer_id: str) -> bool:
    """
    Check if customer has exceeded reminder rate limit.

    Args:
        customer_id: Unique customer identifier (phone or customer.id)

    Returns:
        True if within rate limit, False if limit exceeded
    """
    now = datetime.now()
    customer_data = _reminder_rate_tracker[customer_id]

    with _tracker_lock:
        # Reset window if expired
        if customer_data["window_start"] is None:
            customer_data["window_start"] = now
            customer_data["count"] = 0
        else:
            window_age = (now - customer_data["window_start"]).total_seconds() / 60
            if window_age >= RATE_LIMIT_WINDOW_MINUTES:
                # Window expired, reset
                customer_data["window_start"] = now
                customer_data["count"] = 0

        # Check limit
        if customer_data["count"] >= MAX_REMINDERS_PER_HOUR_PER_CUSTOMER:
            logging.warning(
                f"⚠️ Rate limit exceeded for customer {customer_id}: "
                f"{customer_data['count']}/{MAX_REMINDERS_PER_HOUR_PER_CUSTOMER} reminders"
            )
            return False

        # Increment counter
        customer_data["count"] += 1
        return True


def _get_rate_limit_status(customer_id: str) -> dict:
    """
    Get current rate limit status for a customer.

    Returns:
        Dict with count, max, window_start, remaining
    """
    customer_data = _reminder_rate_tracker[customer_id]
    return {
        "count": customer_data["count"],
        "max": MAX_REMINDERS_PER_HOUR_PER_CUSTOMER,
        "window_start": customer_data["window_start"],
        "remaining": max(0, MAX_REMINDERS_PER_HOUR_PER_CUSTOMER - customer_data["count"])
    }


async def send_delivery_reminders():
    """
    Send delivery reminders for orders due tomorrow.

    Runs daily at 10:00 AM IST.
    Sends WhatsApp reminder to customers whose orders are due tomorrow.
    """
    try:
        logging.info("🔔 Running delivery reminder job...")

        # Calculate tomorrow's date range
        now = get_ist_now()
        tomorrow_start = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        tomorrow_end = tomorrow_start + timedelta(days=1)

        # Find orders with delivery date = tomorrow and status = ready/in_progress
        query = {
            "deleted_at": None,
            "status": {"$in": ["ready", "in_progress"]},
            "expected_delivery_date": {
                "$gte": tomorrow_start.isoformat(),
                "$lt": tomorrow_end.isoformat()
            }
        }

        orders = await database.db.orders.find(query).to_list(None)

        logging.info(f"📦 Found {len(orders)} orders for delivery reminder")

        reminder_count = 0
        for order in orders:
            try:
                # RATE LIMIT CHECK: Prevent spam per customer
                customer_id = order.get("customer_phone", "")
                if not _check_rate_limit(customer_id):
                    status = _get_rate_limit_status(customer_id)
                    logging.info(
                        f"⏭️ Skipping delivery reminder for {order['order_number']}: "
                        f"Rate limit reached ({status['count']}/{status['max']} reminders)"
                    )
                    continue

                # Check if reminder already sent today
                last_reminder = order.get("last_delivery_reminder_sent")
                if last_reminder:
                    last_reminder_date = datetime.fromisoformat(last_reminder).date()
                    if last_reminder_date == now.date():
                        logging.info(f"⏭️ Skipping {order['order_number']} - reminder already sent today")
                        continue

                # Format and send reminder
                reminder_data = {
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "delivery_date": order.get("expected_delivery_date", "Tomorrow"),
                    "balance_amount": order.get("balance_remaining", 0)
                }

                message = format_delivery_reminder_message(reminder_data)
                result = await send_whatsapp_message(
                    phone=order["customer_phone"],
                    message=message,
                    notification_type=NotificationType.DELIVERY_REMINDER
                )

                if result.get("success"):
                    # Update order with reminder timestamp
                    update_result = await database.db.orders.update_one(
                        {
                            "id": order["id"],
                            "$or": [
                                {"last_delivery_reminder_sent": {"$exists": False}},
                                {"last_delivery_reminder_sent": {"$lt": now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()}}
                            ]
                        },
                        {"$set": {"last_delivery_reminder_sent": now.isoformat()}}
                    )
                    if update_result.modified_count == 0:
                        logging.info(f"🔁 Delivery reminder skipped due to concurrent update for {order['order_number']}")
                        continue
                    reminder_count += 1
                    logging.info(f"✅ Delivery reminder sent for {order['order_number']}")
                else:
                    logging.warning(f"⚠️ Failed to send reminder for {order['order_number']}: {result.get('error')}")

            except Exception as e:
                logging.error(f"❌ Error sending reminder for order {order.get('order_number')}: {e}")
                continue

        logging.info(f"✅ Delivery reminder job complete. Sent {reminder_count}/{len(orders)} reminders")

    except Exception as e:
        logging.error(f"❌ Delivery reminder job failed: {e}", exc_info=True)


async def send_payment_reminders():
    """
    Send payment reminders for orders with pending balance.

    Runs daily at 5:00 PM IST.
    Sends reminder to customers with:
    - Balance > 0
    - Order status = ready/in_progress
    - Last payment reminder > 3 days ago (to avoid spam)
    """
    try:
        logging.info("💰 Running payment reminder job...")

        now = get_ist_now()

        # Find orders with pending balance
        query = {
            "deleted_at": None,
            "status": {"$in": ["ready", "in_progress", "booked"]},
            "balance_remaining": {"$gt": 100}  # At least ₹100 pending
        }

        orders = await database.db.orders.find(query).to_list(None)

        logging.info(f"💵 Found {len(orders)} orders with pending payments")

        reminder_count = 0
        for order in orders:
            try:
                # RATE LIMIT CHECK: Prevent spam per customer
                customer_id = order.get("customer_phone", "")
                if not _check_rate_limit(customer_id):
                    status = _get_rate_limit_status(customer_id)
                    logging.info(
                        f"⏭️ Skipping payment reminder for {order['order_number']}: "
                        f"Rate limit reached ({status['count']}/{status['max']} reminders)"
                    )
                    continue

                # Check if reminder was sent recently (avoid spam - wait 3 days)
                last_reminder = order.get("last_payment_reminder_sent")
                if last_reminder:
                    last_reminder_dt = datetime.fromisoformat(last_reminder)
                    days_since_reminder = (now - last_reminder_dt).days
                    if days_since_reminder < 3:
                        logging.info(f"⏭️ Skipping {order['order_number']} - reminder sent {days_since_reminder} days ago")
                        continue

                # Format and send reminder
                reminder_data = {
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "balance_amount": order.get("balance_remaining", 0),
                    "delivery_date": order.get("expected_delivery_date", "Soon")
                }

                message = format_payment_reminder_message(reminder_data)
                result = await send_whatsapp_message(
                    phone=order["customer_phone"],
                    message=message,
                    notification_type=NotificationType.PAYMENT_REMINDER
                )

                if result.get("success"):
                    # Update order with reminder timestamp
                    update_result = await database.db.orders.update_one(
                        {
                            "id": order["id"]
                        },
                        {
                            "$set": {"last_payment_reminder_sent": now.isoformat()}
                        }
                    )
                    if update_result.modified_count == 0:
                        logging.info(f"🔁 Payment reminder concurrency conflict for {order['order_number']}")
                        continue
                    reminder_count += 1
                    logging.info(f"✅ Payment reminder sent for {order['order_number']}")
                else:
                    logging.warning(f"⚠️ Failed to send reminder for {order['order_number']}: {result.get('error')}")

            except Exception as e:
                logging.error(f"❌ Error sending payment reminder for {order.get('order_number')}: {e}")
                continue

        logging.info(f"✅ Payment reminder job complete. Sent {reminder_count}/{len(orders)} reminders")

    except Exception as e:
        logging.error(f"❌ Payment reminder job failed: {e}", exc_info=True)


async def send_overdue_delivery_alerts():
    """
    Send alerts for overdue deliveries.

    Runs daily at 11:00 AM IST.
    Sends alert for orders that are past delivery date and still not delivered.
    """
    try:
        logging.info("⚠️ Running overdue delivery alert job...")

        now = get_ist_now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

        # Find orders with delivery_date < today and status != delivered
        query = {
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "expected_delivery_date": {"$lt": today_start.isoformat()}
        }

        orders = await database.db.orders.find(query).to_list(None)

        logging.info(f"⏰ Found {len(orders)} overdue orders")

        alert_count = 0
        for order in orders:
            try:
                # RATE LIMIT CHECK: Prevent spam per customer
                customer_id = order.get("customer_phone", "")
                if not _check_rate_limit(customer_id):
                    status = _get_rate_limit_status(customer_id)
                    logging.info(
                        f"⏭️ Skipping overdue alert for {order['order_number']}: "
                        f"Rate limit reached ({status['count']}/{status['max']} reminders)"
                    )
                    continue

                # Calculate days overdue
                delivery_date = datetime.fromisoformat(order["expected_delivery_date"])
                days_overdue = (now - delivery_date).days

                # Send alert every 2 days
                last_alert = order.get("last_overdue_alert_sent")
                if last_alert:
                    last_alert_dt = datetime.fromisoformat(last_alert)
                    if (now - last_alert_dt).days < 2:
                        continue

                # Format message
                alert_data = {
                    "order_number": order["order_number"],
                    "customer_name": order["customer_name"],
                    "new_status": order["status"],
                    "status_message": f"⚠️ Your order is {days_overdue} days overdue. We apologize for the delay. Our team is working to complete it soon. Please contact us for updates."
                }

                from app.services.whatsapp_service import format_status_update_message
                message = format_status_update_message(alert_data)

                result = await send_whatsapp_message(
                    phone=order["customer_phone"],
                    message=message,
                    notification_type=NotificationType.STATUS_UPDATE
                )

                if result.get("success"):
                    update_result = await database.db.orders.update_one(
                        {
                            "id": order["id"]
                        },
                        {
                            "$set": {"last_overdue_alert_sent": now.isoformat()}
                        }
                    )
                    if update_result.modified_count == 0:
                        logging.info(f"🔁 Overdue alert concurrency conflict for {order['order_number']}")
                        continue
                    alert_count += 1
                    logging.info(f"✅ Overdue alert sent for {order['order_number']} ({days_overdue} days)")

            except Exception as e:
                logging.error(f"❌ Error sending overdue alert for {order.get('order_number')}: {e}")
                continue

        logging.info(f"✅ Overdue alert job complete. Sent {alert_count}/{len(orders)} alerts")

    except Exception as e:
        logging.error(f"❌ Overdue alert job failed: {e}", exc_info=True)


# Manual trigger endpoints (for testing)
async def test_reminders():
    """Test function to manually trigger all reminder jobs"""
    logging.info("🧪 Testing all reminder jobs...")
    await send_delivery_reminders()
    await send_payment_reminders()
    await send_overdue_delivery_alerts()
    logging.info("✅ All reminder jobs tested")
