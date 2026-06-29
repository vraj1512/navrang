"""Scheduler job definitions reused by server and worker."""

import logging
import uuid
from datetime import datetime, timedelta, date
from functools import wraps

import pytz

from app.database import db
from app.services.cache_service import redis_client
from app.utils.datetime_utils import get_ist_now_isoformat
from app.config import Config


# ============== DISTRIBUTED JOB LOCKING ==============
# 🔒 MEDIUM FIX: Prevent duplicate notifications in clustered deployments
# Each job acquires a Redis lock before executing. If lock exists, job skips.

JOB_LOCK_TTL_SECONDS = 300  # 5 minutes - jobs should complete within this time


async def acquire_job_lock(job_name: str, ttl: int = JOB_LOCK_TTL_SECONDS) -> bool:
    """
    🚨 CRITICAL FIX #7: Acquire a distributed lock for a specific job.
    Returns True if lock acquired, False if job is already running elsewhere.

    Uses Redis SET NX (only if not exists) for atomic lock acquisition.

    SECURITY FIX: Changed from fail-open to fail-closed to prevent duplicate job execution.
    """
    if not redis_client:
        # No Redis = single instance mode, always proceed
        logging.debug(f"Redis not available, proceeding with job {job_name} (single instance mode)")
        return True

    lock_key = f"job_lock:{job_name}"
    try:
        # SET NX with TTL - atomic operation
        result = await redis_client.set(
            lock_key,
            f"locked_at:{get_ist_now_isoformat()}",
            ex=ttl,
            nx=True  # Only set if not exists
        )
        if result:
            logging.info(f"🔒 Acquired lock for job: {job_name}")
            return True
        else:
            logging.info(f"⏭️ Job {job_name} already running on another instance, skipping")
            return False
    except Exception as e:
        # 🚨 CRITICAL FIX: Fail-closed instead of fail-open
        # If Redis fails, skip job execution to prevent duplicates
        logging.error(f"Failed to acquire lock for {job_name}: {e}, skipping job execution (fail-closed)")
        return False  # Fail-closed: skip job if Redis unavailable


async def release_job_lock(job_name: str) -> None:
    """Release the distributed lock for a job."""
    if not redis_client:
        return

    lock_key = f"job_lock:{job_name}"
    try:
        await redis_client.delete(lock_key)
        logging.debug(f"🔓 Released lock for job: {job_name}")
    except Exception as e:
        logging.warning(f"Failed to release lock for {job_name}: {e}")


def with_job_lock(job_name: str, ttl: int = JOB_LOCK_TTL_SECONDS):
    """
    Decorator to wrap scheduler jobs with distributed locking.

    Usage:
        @with_job_lock("my_job_name")
        async def my_job():
            ...
    """
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            if not await acquire_job_lock(job_name, ttl):
                return  # Skip if another instance is running this job
            try:
                return await func(*args, **kwargs)
            finally:
                await release_job_lock(job_name)
        return wrapper
    return decorator


# ============== ATOMIC REMINDER CREATION ==============
# 🔒 MEDIUM FIX: Use MongoDB findOneAndUpdate for atomic duplicate check + insert

async def create_reminder_atomic(
    collection_name: str,
    duplicate_check_query: dict,
    reminder_data: dict
) -> bool:
    """
    Atomically create a reminder only if it doesn't exist.
    Uses MongoDB's findOneAndUpdate with upsert for atomic check-and-insert.

    Returns True if reminder was created, False if duplicate existed.
    """
    collection = db[collection_name]

    try:
        # Use findOneAndUpdate with upsert=True and setOnInsert
        # This is atomic - either finds existing or creates new in one operation
        result = await collection.find_one_and_update(
            duplicate_check_query,
            {
                "$setOnInsert": reminder_data  # Only set these fields if inserting
            },
            upsert=True,
            return_document=False  # Return None if inserted (no pre-existing doc)
        )

        if result is None:
            # No existing document found, so we inserted
            return True
        else:
            # Existing document found, no insert happened
            return False
    except Exception as e:
        logging.error(f"Error in atomic reminder creation: {e}")
        return False


@with_job_lock("update_overdue_statuses", ttl=120)
async def update_overdue_statuses():
    """Check and update overdue installments and debits daily."""
    job_name = "update_overdue_statuses"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        today = date.today().isoformat()
        result = await db.installment_plans.update_many(
            {
                "status": {"$ne": "completed"},
                "end_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        installment_count = result.modified_count
        logging.info("Updated %s overdue installment plans", installment_count)

        # CustomerDebit model uses `status` (pending/partial/paid/overdue), not
        # `payment_status`/`fully_paid` — the old field names never matched, so
        # debits never auto-marked overdue. Exclude already-paid/overdue.
        result = await db.customer_debits.update_many(
            {
                "status": {"$nin": ["paid", "overdue"]},
                "due_date": {"$lt": today}
            },
            {"$set": {"status": "overdue"}}
        )
        debit_count = result.modified_count
        logging.info("Updated %s overdue customer debits", debit_count)

        logging.info(
            "[AUDIT:END] Job=%s modified installment_plans=%s customer_debits=%s",
            job_name, installment_count, debit_count
        )

    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("cleanup_delivered_entries", ttl=120)
async def cleanup_delivered_entries():
    """
    Delete delivery tracking entries that were delivered more than 72 hours ago.
    Only deletes manual delivery records (is_manual_delivery=True) to avoid
    touching core settlement/supplier_return business records.
    Runs every hour via scheduler.
    """
    job_name = "cleanup_delivered_entries"
    logging.info("[AUDIT:START] Job=%s", job_name)
    try:
        from datetime import timezone
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=72)).isoformat()

        # SAFETY: Only delete lightweight delivery stubs (is_manual_delivery=True).
        # Real settlement/return records also carry a delivery_token after PDF download —
        # removing this filter would permanently destroy live financial records.
        deleted_s = await db.settlements.delete_many({
            "delivery_status": "delivered",
            "delivered_at": {"$lte": cutoff},
            "delivery_token": {"$ne": None},
            "is_manual_delivery": True,
        })
        deleted_r = await db.supplier_returns.delete_many({
            "delivery_status": "delivered",
            "delivered_at": {"$lte": cutoff},
            "delivery_token": {"$ne": None},
            "is_manual_delivery": True,
        })
        total = deleted_s.deleted_count + deleted_r.deleted_count
        logging.info(
            "[AUDIT:END] Job=%s deleted settlements=%s returns=%s total=%s",
            job_name, deleted_s.deleted_count, deleted_r.deleted_count, total
        )
    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("create_payment_reminders", ttl=300)
async def create_payment_reminders():
    """Create payment reminders for upcoming dues."""
    job_name = "create_payment_reminders"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        today = date.today()
        target_date = (today + timedelta(days=3)).isoformat()

        plans = await db.installment_plans.find({
            "status": "active",
            "next_payment_date": {"$lte": target_date}
        }).to_list(None)

        created_count = 0
        skipped_count = 0

        for plan in plans:
            # 🔒 MEDIUM FIX: Use atomic creation to prevent duplicates
            reminder_id = str(uuid.uuid4())
            duplicate_check = {
                "customer_id": plan["customer_id"],
                "plan_id": plan["id"],
                "due_date": plan["next_payment_date"],
                "status": "pending"
            }

            reminder_data = {
                "id": reminder_id,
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

            was_created = await create_reminder_atomic(
                "payment_reminders",
                duplicate_check,
                reminder_data
            )

            if was_created:
                created_count += 1
                logging.info("Created reminder for customer %s", plan.get("customer_name"))
            else:
                skipped_count += 1

        logging.info(
            "[AUDIT:END] Job=%s collection=payment_reminders created=%d skipped=%d",
            job_name, created_count, skipped_count
        )

    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("process_order_reminders", ttl=300)
async def process_order_reminders():
    """Process order reminders for upcoming deliveries and production tracking."""
    job_name = "process_order_reminders"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        today = date.today()
        stats = {"production": 0, "delivery": 0, "low_advance": 0, "skipped": 0}

        # ========== PRODUCTION START REMINDERS ==========
        production_start_date = today + timedelta(days=30)
        orders_needing_production = await db.orders.find({
            "deleted_at": None,
            "status": "booked",
            "expected_delivery_date": {"$lte": production_start_date.isoformat()}
        }).to_list(None)

        for order in orders_needing_production:
            reminder_id = str(uuid.uuid4())
            duplicate_check = {
                "order_id": order["id"],
                "reminder_type": "start_production",
                "status": {"$in": ["pending", "sent"]}
            }

            reminder_data = {
                "id": reminder_id,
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

            if await create_reminder_atomic("order_reminders", duplicate_check, reminder_data):
                stats["production"] += 1
                logging.info("Created production start reminder for %s", order["order_number"])
            else:
                stats["skipped"] += 1

        # ========== DELIVERY TOMORROW REMINDERS ==========
        tomorrow = (today + timedelta(days=1)).isoformat()
        orders_due_tomorrow = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "expected_delivery_date": tomorrow
        }).to_list(None)

        for order in orders_due_tomorrow:
            reminder_id = str(uuid.uuid4())
            duplicate_check = {
                "order_id": order["id"],
                "reminder_type": "delivery_tomorrow",
                "reminder_date": today.isoformat()
            }

            reminder_data = {
                "id": reminder_id,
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

            if await create_reminder_atomic("order_reminders", duplicate_check, reminder_data):
                stats["delivery"] += 1
                logging.info("Created delivery tomorrow reminder for %s", order["order_number"])
            else:
                stats["skipped"] += 1

        # ========== LOW ADVANCE WARNINGS ==========
        week_ago = (today - timedelta(days=7)).isoformat()
        low_advance_orders = await db.orders.find({
            "deleted_at": None,
            "status": {"$nin": ["delivered", "cancelled"]},
            "payment_percentage": {"$lt": 30}
        }).to_list(None)

        for order in low_advance_orders:
            reminder_id = str(uuid.uuid4())
            # Check for any reminder created in the last 7 days
            duplicate_check = {
                "order_id": order["id"],
                "reminder_type": "low_advance_warning",
                "created_at": {"$gte": week_ago}
            }

            reminder_data = {
                "id": reminder_id,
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

            if await create_reminder_atomic("order_reminders", duplicate_check, reminder_data):
                stats["low_advance"] += 1
                logging.info("Created low advance reminder for %s", order["order_number"])
            else:
                stats["skipped"] += 1

        logging.info(
            "[AUDIT:END] Job=%s collection=order_reminders production=%d delivery=%d low_advance=%d skipped=%d",
            job_name, stats["production"], stats["delivery"], stats["low_advance"], stats["skipped"]
        )

    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("send_pending_notifications", ttl=180)
async def send_pending_notifications():
    """Send pending payment reminder notifications via OneSignal."""
    from app.services.notification_service import send_onesignal_notification

    job_name = "send_pending_notifications"
    ist = pytz.timezone('Asia/Kolkata')
    current_hour = datetime.now(ist).hour

    if current_hour < 11 or current_hour > 21:
        logging.debug("Outside notification window (11 AM - 9 PM IST)")
        return

    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        reminders = await db.payment_reminders.find({
            "status": "pending",
            "sent_at": {"$exists": False}
        }).limit(50).to_list(None)

        if not Config.ONESIGNAL_ENABLED:
            logging.warning("OneSignal not configured, skipping notifications")
            return

        sent_count = 0
        failed_count = 0
        skipped_count = 0

        for reminder in reminders:
            try:
                retry_count = reminder.get("retry_count", 0)
                if retry_count >= 3:
                    await db.payment_reminders.update_one(
                        {"id": reminder["id"]},
                        {"$set": {"status": "failed"}}
                    )
                    failed_count += 1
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
                    sent_count += 1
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
                    if status == "failed":
                        failed_count += 1
                    else:
                        skipped_count += 1
                    logging.warning(
                        "Failed to send reminder %s. Attempt %s/3",
                        reminder["id"],
                        new_retry_count
                    )

            except Exception as exc:
                logging.error(
                    "[AUDIT:ERROR] Job=%s reminder_id=%s error=%s",
                    job_name,
                    reminder.get("id"),
                    exc
                )

        logging.info(
            "[AUDIT:END] Job=%s collection=payment_reminders sent=%d failed=%d skipped=%d",
            job_name, sent_count, failed_count, skipped_count
        )

    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("cleanup_old_cache", ttl=60)
async def cleanup_old_cache():
    """Maintenance job: log cache stats and optionally cleanup."""
    job_name = "cleanup_old_cache"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        if redis_client:
            info = await redis_client.info('stats')
            total_commands = info.get('total_commands_processed', 0)

            keyspace_info = await redis_client.info('keyspace')
            db_keys = keyspace_info.get('db0', {})

            logging.info("[AUDIT:END] Job=%s commands_processed=%s keys=%s",
                        job_name, total_commands, db_keys)
        else:
            logging.debug("Redis not configured, skipping cache cleanup")

    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("cleanup_old_vouchers", ttl=300)
async def cleanup_old_vouchers():
    """Maintenance job: Delete old voucher PDFs from R2 storage."""
    from app.tasks.voucher_cleanup import cleanup_old_vouchers, get_voucher_cleanup_stats
    from app.config import Config

    job_name = "cleanup_old_vouchers"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        # Get stats before cleanup
        stats = await get_voucher_cleanup_stats()
        logging.info(f"[AUDIT:Voucher Cleanup Stats] total=%s old=%s size_mb=%s",
                    stats['total_vouchers'], stats['old_vouchers'], stats['total_size_estimate_mb'])

        # Run cleanup
        result = await cleanup_old_vouchers(dry_run=False)

        logging.info("[AUDIT:END] Job=%s deleted=%d errors=%d",
                    job_name, result['deleted_count'], len(result.get('errors', [])))
    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)