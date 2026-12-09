"""Scheduler job definitions reused by server and worker."""

import logging
import uuid
from datetime import datetime, timedelta
from functools import wraps

from app import database
from app.services.cache_service import redis_client
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat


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
    collection = database.db[collection_name]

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
        today = get_ist_now().date().isoformat()
        result = await database.db.installment_plans.update_many(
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
        result = await database.db.customer_debits.update_many(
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
        deleted_s = await database.db.settlements.delete_many({
            "delivery_status": "delivered",
            "delivered_at": {"$lte": cutoff},
            "delivery_token": {"$ne": None},
            "is_manual_delivery": True,
        })
        deleted_r = await database.db.supplier_returns.delete_many({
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
        today = get_ist_now().date()
        # Query the per-installment SCHEDULE rows (the real due-data). The plan
        # header has no `status`/`next_payment_date` fields — the old query matched
        # nothing, so reminders never got created. Bound the window on BOTH sides
        # so the first run doesn't create a flood of reminders for ancient overdue
        # installments (only recently-due + upcoming).
        window_start = (today - timedelta(days=2)).isoformat()
        window_end = (today + timedelta(days=3)).isoformat()

        schedules = await database.db.installment_schedules.find({
            "status": {"$in": ["pending", "overdue", "partial"]},
            "due_date": {"$gte": window_start, "$lte": window_end},
            "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
        }).to_list(500)

        created_count = 0
        skipped_count = 0

        for sch in schedules:
            plan = await database.db.installment_plans.find_one({"id": sch.get("plan_id")})
            if not plan or not plan.get("is_active", True):
                skipped_count += 1
                continue

            # Dedupe per SCHEDULE — each installment is a distinct due event.
            duplicate_check = {
                "schedule_id": sch["id"],
                "status": {"$in": ["pending", "sent"]},
            }

            reminder_data = {
                "id": str(uuid.uuid4()),
                "schedule_id": sch["id"],
                "customer_id": sch.get("customer_id") or plan.get("customer_id"),
                "customer_name": plan.get("customer_name", ""),
                "plan_id": sch.get("plan_id"),
                "installment_plan_id": sch.get("plan_id"),  # used by plan-delete guard
                "amount_due": sch.get("due_amount", 0),
                "due_date": sch.get("due_date"),
                "reminder_type": "installment",
                "status": "pending",
                "retry_count": 0,
                # Firm context from the plan so IE1 reminders show in the IE1
                # dues list (missing/None is treated as NJ by the firm filter).
                "firm_id": plan.get("firm_id") or "NJ",
                "created_at": get_ist_now_isoformat()
            }

            was_created = await create_reminder_atomic(
                "payment_reminders",
                duplicate_check,
                reminder_data
            )

            if was_created:
                created_count += 1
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
        today = get_ist_now().date()
        stats = {"production": 0, "delivery": 0, "low_advance": 0, "skipped": 0}

        # ========== PRODUCTION START REMINDERS ==========
        production_start_date = today + timedelta(days=30)
        orders_needing_production = await database.db.orders.find({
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
        orders_due_tomorrow = await database.db.orders.find({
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
        low_advance_orders = await database.db.orders.find({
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
    """Send pending installment payment reminders to shop admins (in-app + push).

    Customers are not app users, so the reminder goes to the SHOP (admins) — one
    summary notification per run — so staff can follow up. (OneSignal removed.)
    """
    job_name = "send_pending_notifications"
    current_hour = get_ist_now().hour

    if current_hour < 11 or current_hour > 21:
        logging.debug("Outside notification window (11 AM - 9 PM IST)")
        return

    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        reminders = await database.db.payment_reminders.find({
            "status": "pending",
            "sent_at": {"$exists": False}
        }).limit(50).to_list(None)

        if not reminders:
            logging.info("[AUDIT:END] Job=%s no pending reminders", job_name)
            return

        # Notify the SHOP (admins) — one summary push per run, not one-per-reminder,
        # to avoid notification spam. Best-effort; never raises.
        if len(reminders) == 1:
            r = reminders[0]
            body = (f"{r.get('customer_name','')}: ₹{r.get('amount_due',0)} "
                    f"installment due {r.get('due_date','')}")
        else:
            body = f"{len(reminders)} installment payments due — tap to review."

        try:
            from app.utils.notify import notify_admins
            await notify_admins(
                title="Installment payments due",
                body=body,
                url="/customer-installments",
                ntype="payment_reminder",
                tag="payment_reminder",
            )
        except Exception as e:
            logging.warning("notify_admins (payment reminders) failed: %s", e)

        # Mark these reminders sent so they aren't re-notified next run.
        ids = [r["id"] for r in reminders if r.get("id")]
        if ids:
            await database.db.payment_reminders.update_many(
                {"id": {"$in": ids}, "status": "pending"},
                {"$set": {"status": "sent", "sent_at": get_ist_now_isoformat()}}
            )

        logging.info(
            "[AUDIT:END] Job=%s collection=payment_reminders summary_sent_for=%d",
            job_name, len(ids)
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


# ============== BOOK CONSISTENCY CHECK (Issue 3) ==============
# Detects financial-book orphans: stock items marked sold with an
# invoice_id that no longer exists (e.g. tag 14153 -> IE1/0191, created
# by a non-atomic clear in the old IE1 flow). The count should ALWAYS
# be zero; any non-zero result is written to a status collection the
# System Ops portal can read, and logged loudly.

async def find_sold_stock_orphans() -> dict:
    """Return {'count': N, 'orphans': [...]} for sold stock with missing invoices."""
    sold_items_cursor = database.db.stock_items.find(
        {
            "status": "sold",
            "deleted_at": None,
            "invoice_id": {"$nin": [None, ""]},
            "invoice_id": {"$exists": True},
        },
        {"tag_number": 1, "invoice_id": 1, "sold_at": 1, "category": 1, "item_name": 1},
    )

    orphans = []
    # Invoice references come in two dialects: the finalize flow stores the
    # internal id on stock_items, the admin link-invoice feature stores the
    # human-readable number. Build both lookup sets once (Issue 3 checker fix).
    valid_invoice_ids = set()
    valid_invoice_numbers = set()
    async for inv in database.db.invoices.find(
        {"deleted_at": None}, {"id": 1, "invoice_number": 1}
    ):
        if inv.get("id"):
            valid_invoice_ids.add(str(inv["id"]))
        if inv.get("invoice_number"):
            valid_invoice_numbers.add(str(inv["invoice_number"]))

    async for item in sold_items_cursor:
        inv_num = item.get("invoice_id")
        if not inv_num:
            continue
        ref = str(inv_num)
        if ref in valid_invoice_ids or ref in valid_invoice_numbers:
            continue
        # IE1-cleared bills are legitimately deleted; those stock items keep
        # pointing at a gone invoice BY DESIGN (stock stays sold). Skip them
        # only if an audit trail confirms the clear.
        cleared = await database.db.audit_logs.find_one(
            {
                "action": "ie1_bill_cleared",
                "details.invoice_number": ref,
            },
            {"_id": 1},
        )
        if cleared:
            continue
        orphans.append({
            "tag_number": item.get("tag_number"),
            "invoice_id": inv_num,
            "sold_at": item.get("sold_at"),
            "category": item.get("category"),
            "item_name": item.get("item_name"),
        })

    return {"count": len(orphans), "orphans": orphans}


@with_job_lock("book_consistency_check", ttl=300)
async def run_book_consistency_check():
    """Nightly: sold-stock-with-no-invoice must be zero. Results go to system_consistency_checks."""
    job_name = "book_consistency_check"
    logging.info("[AUDIT:START] Job=%s", job_name)

    try:
        result = await find_sold_stock_orphans()

        status_doc = {
            "id": str(uuid.uuid4()),
            "checked_at": get_ist_now_isoformat(),
            "check": "sold_stock_orphans",
            "healthy": result["count"] == 0,
            "orphan_count": result["count"],
            "orphans": result["orphans"][:100],  # cap stored detail
            "message": (
                "All sold stock items trace to a live invoice."
                if result["count"] == 0
                else f"{result['count']} sold stock item(s) point at invoices that do not exist."
            ),
        }
        await database.db.system_consistency_checks.insert_one(status_doc)

        if result["count"] > 0:
            logging.error(
                "[CONSISTENCY] %s orphans found: %s",
                result["count"],
                [o["tag_number"] for o in result["orphans"][:10]],
            )

        logging.info(
            "[AUDIT:END] Job=%s orphan_count=%s",
            job_name, result["count"],
        )
    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)


@with_job_lock("refresh_rag_index", ttl=600)
async def refresh_rag_index():
    """Rebuild the AI-search (RAG) index so the assistant always sees current data.

    Without this the index drifts: the assistant answers 'how many customers'
    from a stale snapshot (e.g. 154 of 285). A full rebuild of ~1k docs takes a
    few seconds, so running it several times a day is cheap and keeps every
    answer grounded in live records.
    """
    job_name = "refresh_rag_index"
    logging.info("[AUDIT:START] Job=%s", job_name)
    try:
        from app.services import rag_service

        result = await rag_service.run_initial_index(force=True)
        total = sum(int(v) for v in (result or {}).values() if isinstance(v, (int, float)))
        logging.info("[RAG] index refreshed: %s (total=%s)", result, total)
        await database.db.system_consistency_checks.insert_one({
            "id": str(uuid.uuid4()),
            "checked_at": get_ist_now_isoformat(),
            "check": "rag_index_refresh",
            "healthy": True,
            "indexed": result or {},
            "message": f"AI search index rebuilt ({total} records).",
        })
        logging.info("[AUDIT:END] Job=%s indexed=%s", job_name, total)
        return result
    except Exception as exc:
        logging.error("[AUDIT:ERROR] Job=%s error=%s", job_name, exc, exc_info=True)
        return {}



@with_job_lock("radhika_market_snapshot", ttl=180)
async def radhika_market_snapshot_job():
    """Snapshot Radhika's full market table into `radhika_snapshots` (one doc per day).

    Never raises: a Radhika outage must not disturb the scheduler.
    """
    job_name = "radhika_market_snapshot"
    try:
        from app.services.radhika_market_service import snapshot_radhika

        snapshot = await snapshot_radhika(database.db) or {}
        items = snapshot.get("items") or {}
        logging.info(
            "[AUDIT:END] Job=%s date=%s items=%s fetch_count=%s",
            job_name, snapshot.get("date"), len(items), snapshot.get("fetch_count"),
        )
        return {"date": snapshot.get("date"), "item_count": len(items)}
    except Exception as exc:
        logging.warning("[AUDIT:ERROR] Job=%s error=%s", job_name, exc)
        return {}


def _carry_forward_voucher_weight(stored_doc: dict, fresh_bis: dict) -> bool:
    """Keep a voucher-recovered weight when BIS Care still says NA.

    Old pieces are stored in BIS without a weight, so the ERP pulls the exact
    weight from our own delivery voucher. A nightly re-replace of the whole
    `bis` subdocument would blank that weight again, and the sweep will not
    refill it for 7 days (status=ok backoff). Mutates fresh_bis in place and
    returns True when a weight was carried forward.
    """
    old_bis = stored_doc.get("bis") or {}
    old_weight = old_bis.get("weight_grams")
    if old_weight is None or old_bis.get("weight_source") != "delivery_voucher":
        return False
    if fresh_bis.get("weight_grams") is not None:
        return False  # BIS now carries a real weight; trust it
    fresh_bis["weight_grams"] = old_weight
    fresh_bis["weight_source"] = "delivery_voucher"
    return True


@with_job_lock("huid_nightly_recheck", ttl=600)
async def huid_nightly_recheck_job():
    """F6: re-verify stale BIS HUID checks nightly (max 50, oldest first).

    Keeps Sold/Melted/Damaged alerts fresh without hammering BIS. Never
    raises: a BIS outage must not disturb the scheduler.
    """
    job_name = "huid_nightly_recheck"
    try:
        import asyncio
        from datetime import timezone

        from app.services.bis_huid_service import (
            BULK_SPACING_SECONDS,
            NIGHTLY_MAX,
            STALE_RECHECK_SECONDS,
            BisHuidError,
            bis_huid_service,
            compare_with_local,
        )

        cutoff = datetime.now(timezone.utc).timestamp() - STALE_RECHECK_SECONDS
        stale = await database.db.huid_verifications.find(
            {"$or": [
                {"checked_at_epoch": {"$lt": cutoff}},
                {"checked_at_epoch": {"$exists": False}},
            ]},
            {"huid": 1, "bis.weight_grams": 1, "bis.weight_source": 1},
        ).sort("checked_at_epoch", 1).to_list(length=NIGHTLY_MAX)

        checked = failed = alerts = weights_carried = 0
        for index, doc in enumerate(stale):
            if index:
                await asyncio.sleep(BULK_SPACING_SECONDS)
            huid = doc.get("huid")
            try:
                result = await bis_huid_service.verify(huid)
            except (BisHuidError, ValueError) as exc:
                logging.warning("[HUID] nightly recheck %s failed: %s", huid, exc)
                failed += 1
                continue
            bis = result.get("bis") or {}
            # BIS Care keeps returning weight=NA for old pieces. If we already
            # recovered the exact weight from our own delivery voucher, carry it
            # forward: dropping it would blank the weight again and the sweep
            # cannot refill it for 7 days (status=ok backoff).
            carried_weight = _carry_forward_voucher_weight(doc, bis)
            local = await database.db.huid_entries.find_one({"huid": huid, "deleted_at": None})
            mismatches = compare_with_local(bis, local) if (result.get("found") and local) else []
            await database.db.huid_verifications.update_one(
                {"huid": huid},
                {"$set": {
                    "found": bool(result.get("found")),
                    "bis": bis or None,
                    "raw": result.get("raw"),
                    "mismatches": mismatches,
                    "bis_status": bis.get("bis_status") or "",
                    "has_images": bool(bis.get("has_images")),
                    "checked_at": get_ist_now_isoformat(),
                    "checked_at_epoch": datetime.now(timezone.utc).timestamp(),
                    "checked_by": "scheduler",
                }},
                upsert=True,
            )
            checked += 1
            if carried_weight:
                weights_carried += 1
            if str(bis.get("bis_status") or "").lower() in {"sold", "melted", "damaged", "melted/damaged"}:
                alerts += 1

        # Voucher weight sweep: fill weights BIS Care returns as NA for old
        # pieces from our own portal delivery vouchers (warn-only fallback).
        weights_recovered = weight_jobs = 0
        try:
            from app.routers.huid import sweep_voucher_weights

            sweep = await sweep_voucher_weights(limit=30)
            weights_recovered = int(sweep.get("recovered") or 0)
            weight_jobs = int(sweep.get("weight_jobs") or 0)
        except ImportError:
            pass  # portal service not deployed yet
        except Exception as exc:
            logging.warning("[HUID] voucher weight sweep failed: %s", exc)

        logging.info(
            "[AUDIT:END] Job=%s checked=%s failed=%s alerts=%s weights_recovered=%s weights_carried=%s weight_jobs=%s",
            job_name, checked, failed, alerts, weights_recovered, weights_carried, weight_jobs,
        )
        return {
            "checked": checked,
            "failed": failed,
            "alerts": alerts,
            "weights_recovered": weights_recovered,
            "weights_carried": weights_carried,
            "weight_jobs": weight_jobs,
        }
    except Exception as exc:
        logging.warning("[AUDIT:ERROR] Job=%s error=%s", job_name, exc)
        return {}


@with_job_lock("bis_voucher_archive", ttl=600)
async def bis_voucher_archive_job():
    """Nightly: archive the last 15 days of completed-job vouchers into Mongo
    permanently (bis_vouchers). Jobs already archived cost nothing; only new
    deliveries hit the portal. After this, weight lookups for those pieces are
    Mongo-first forever: no portal login, no captcha AI credits. Never raises."""
    job_name = "bis_voucher_archive"
    try:
        from app.services.bis_portal_service import bis_portal_service, load_voucher_archive

        status = await bis_portal_service.status()
        if not status.get("configured") or not status.get("enabled", True):
            return {"skipped": True}

        today = get_ist_now().date()
        start = today - timedelta(days=14)
        jobs = await bis_portal_service.list_completed_jobs(
            start.strftime("%Y-%m-%d"), today.strftime("%Y-%m-%d")
        )
        seen: set = set()
        new_jobs: list = []
        for job in jobs or []:
            job_no = str(job.get("jobNo") or job.get("job_no") or "").strip()
            request_no = str(job.get("requestNo") or job.get("request_no") or "").strip()
            material = job.get("materialCategory") or job.get("material") or "Gold"
            key = (job_no, request_no, material)
            if not job_no or key in seen:
                continue
            seen.add(key)
            if await load_voucher_archive(job_no, request_no, material) is None:
                new_jobs.append({"job_no": job_no, "request_no": request_no, "material": material})

        batch = new_jobs[:50]  # nightly budget; leftovers picked up tomorrow
        fetched = await bis_portal_service.fetch_jobs_weights(batch)
        archived = len(fetched.get("weights") or {})
        errors = len(fetched.get("errors") or [])
        logging.info(
            "[AUDIT:END] Job=%s window_jobs=%s new=%s archived=%s errors=%s",
            job_name, len(seen), len(new_jobs), archived, errors,
        )
        return {"window_jobs": len(seen), "new": len(new_jobs),
                "archived": archived, "errors": errors}
    except Exception as exc:
        logging.warning("[AUDIT:ERROR] Job=%s error=%s", job_name, exc)
        return {}


@with_job_lock("angel_one_refresh", ttl=600)
async def angel_one_refresh_job():
    """Refresh every enabled Angel One account (login via PIN+TOTP when the
    stored session is stale) and store funds/holdings/positions/orders
    snapshots for the admin dashboard.

    Runs at 08:45 IST (pre-open), hourly 10:00-15:00 during market hours and
    once at 16:00 for closing figures. Never raises: a broker outage must
    not disturb the scheduler, and per-account failures stay per-account.
    """
    job_name = "angel_one_refresh"
    try:
        from app.services.angel_one_service import angel_one_monitor

        if database.db is None:
            return {}
        count = await database.db.angel_one_accounts.count_documents({"enabled": True})
        if not count:
            return {"accounts": 0}
        result = await angel_one_monitor.refresh_all()
        ok = sum(1 for r in result.get("accounts", []) if r.get("ok"))
        failed = len(result.get("accounts", [])) - ok
        logging.info("[AngelOne] refresh ok=%s failed=%s", ok, failed)
        return {"ok": ok, "failed": failed}
    except Exception as exc:
        logging.warning("[AUDIT:ERROR] Job=%s error=%s", job_name, exc)
        return {}


async def angel_trade_watch_cycle():
    """One 24x7 watch cycle for the family trade portal.

    Refresh accounts, evaluate rules, refresh macro context and independently
    review the portfolio with AI on each enabled cycle. Advisory only.
    """
    from app.services.angel_one_service import angel_one_monitor
    from app.services import angel_trade_alerts
    from app.services import angel_trade_ai_watch
    from app.services import angel_trade_macro

    result = {"refreshed": 0, "alerts": {}, "ai_comment": None, "macro": None}
    try:
        if database.db is None:
            return result
        count = await database.db.angel_one_accounts.count_documents({"enabled": True})
        if not count:
            return result
    except Exception as exc:
        logging.warning("[AngelTrade] watch setup failed: %s", exc)
        return result

    try:
        refresh = await angel_one_monitor.refresh_all()
        result["refreshed"] = len(refresh.get("accounts", []))
    except Exception as exc:
        logging.warning("[AngelTrade] refresh failed: %s", exc)
    try:
        result["alerts"] = await angel_trade_alerts.run_alert_sweep()
    except Exception as exc:
        logging.warning("[AngelTrade] rule sweep failed: %s", exc)
    try:
        result["macro"] = await angel_trade_macro.run_macro_bridge()
    except Exception as exc:
        logging.warning("[AngelTrade] macro refresh failed: %s", exc)
    try:
        rules = (await angel_trade_alerts.get_settings())["rules"]
        if rules.get("ai_watch"):
            decisions = await angel_trade_ai_watch.review_portfolio()
            result["ai_watch"] = await angel_trade_ai_watch.deliver_decisions(decisions)
    except Exception as exc:
        logging.warning("[AngelTrade] AI watch review failed: %s", exc)
        result["ai_watch"] = {"error": "review failed"}
    return result


@with_job_lock("angel_trade_watch", ttl=900)
async def angel_trade_watch_job():
    """24x7x365 watch: every 30 minutes around the clock. MCX trades till
    23:30 IST, equity 09:15-15:30; overnight cycles keep login health and
    funds honest and cost only one SmartAPI read per account."""
    return await angel_trade_watch_cycle()


@with_job_lock("angel_trade_brief", ttl=600)
async def angel_trade_brief_job(kind: str = "morning"):
    """Scheduled AI briefing (morning pre-open, closing post-equity-close).
    Pushed to admins and persisted for the portal. Never raises."""
    from app.services import angel_trade_ai
    from app.utils.notify import notify_admins

    try:
        if database.db is None:
            return {}
        count = await database.db.angel_one_accounts.count_documents({"enabled": True})
        if not count:
            return {"accounts": 0}
        doc = await angel_trade_ai.daily_brief(kind=kind)
        if not doc.get("skipped_ai"):
            title = ("🌅 Family portfolio morning brief" if kind == "morning"
                     else "🌇 Family portfolio closing brief")
            await notify_admins(title, doc["brief"], url="/trade",
                                ntype="angel_trade_brief", tag=f"angel-brief-{kind}")
        return {"kind": kind, "generated": True}
    except Exception as exc:
        logging.warning("[AUDIT:ERROR] Job=angel_trade_brief error=%s", exc)
        return {}
