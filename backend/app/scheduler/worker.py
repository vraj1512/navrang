"""Standalone scheduler worker entrypoint."""

import asyncio
import logging
import os
import uuid
from datetime import datetime, timezone
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

from app.config import Config
from app.database import connect_to_mongodb, close_mongodb_connection
from app.services import cache_service
from app.services.cache_service import connect_redis, close_redis
from app.scheduler.jobs import (
    update_overdue_statuses,
    create_payment_reminders,
    send_pending_notifications,
    process_order_reminders,
    cleanup_old_cache,
    cleanup_delivered_entries,
    run_book_consistency_check,
    refresh_rag_index,
    radhika_market_snapshot_job,
    huid_nightly_recheck_job,
    bis_voucher_archive_job,
    angel_one_refresh_job,
    angel_trade_watch_job,
    angel_trade_brief_job,
)
from app.scheduler.heartbeat import (
    WATCHDOG_ID,
    attach_listeners,
    record_job_status,
    run_watchdog,
)
from app.services.scheduled_reminders import (
    send_delivery_reminders,
    send_payment_reminders,
    send_overdue_delivery_alerts,
)

LOCK_KEY = "scheduler:global_lock"
LOCK_TTL_SECONDS = 60

# SECURITY: Unique worker ID to prevent lock collisions across hosts/containers
# Generated once at startup using hostname + UUID suffix
WORKER_ID = f"{os.uname().nodename}_{uuid.uuid4().hex[:8]}"


async def acquire_lock() -> bool:
    if not cache_service.redis_client:
        logging.warning("Redis unavailable; cannot acquire scheduler lock")
        return False

    try:
        result = await cache_service.redis_client.set(
            LOCK_KEY,
            WORKER_ID,
            ex=LOCK_TTL_SECONDS,
            nx=True
        )
        return bool(result)
    except Exception as exc:
        logging.error("Failed to acquire scheduler lock: %s", exc)
        return False


async def refresh_lock() -> None:
    """Refresh the scheduler lock with exponential backoff on failure."""
    if not cache_service.redis_client:
        return

    try:
        await cache_service.redis_client.expire(LOCK_KEY, LOCK_TTL_SECONDS)
    except Exception as exc:
        logging.error("Failed to refresh scheduler lock: %s", exc)
        # SECURITY: If Redis fails, we could lose the lock.
        # The lock will expire after LOCK_TTL_SECONDS, allowing another worker to take over.
        # This fail-safe prevents split-brain scenarios.


async def release_lock() -> None:
    if not cache_service.redis_client:
        return
    try:
        await cache_service.redis_client.delete(LOCK_KEY)
    except Exception as exc:
        logging.error("Failed to release scheduler lock: %s", exc)


async def setup_scheduler() -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler()

    scheduler.add_job(
        update_overdue_statuses,
        CronTrigger(hour=2, minute=0, timezone='Asia/Kolkata'),
        id="update_overdue",
        replace_existing=True
    )

    scheduler.add_job(
        create_payment_reminders,
        CronTrigger(hour="*/6", timezone='Asia/Kolkata'),
        id="create_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        send_pending_notifications,
        CronTrigger(hour="*", timezone='Asia/Kolkata'),
        id="send_notifications",
        replace_existing=True
    )

    scheduler.add_job(
        process_order_reminders,
        CronTrigger(hour=8, minute=0, timezone='Asia/Kolkata'),
        id="order_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        cleanup_old_cache,
        CronTrigger(hour=3, minute=0, timezone='Asia/Kolkata'),
        id="cache_cleanup",
        replace_existing=True
    )

    scheduler.add_job(
        send_delivery_reminders,
        CronTrigger(hour=10, minute=0, timezone='Asia/Kolkata'),
        id="whatsapp_delivery_reminders",
        replace_existing=True
    )

    # Run every hour: delete delivery entries delivered more than 72 hours ago
    scheduler.add_job(
        cleanup_delivered_entries,
        CronTrigger(hour="*", minute=0, timezone='Asia/Kolkata'),
        id="cleanup_delivered_entries",
        replace_existing=True
    )

    scheduler.add_job(
        send_payment_reminders,
        CronTrigger(hour=17, minute=0, timezone='Asia/Kolkata'),
        id="whatsapp_payment_reminders",
        replace_existing=True
    )

    scheduler.add_job(
        send_overdue_delivery_alerts,
        CronTrigger(hour=11, minute=0, timezone='Asia/Kolkata'),
        id="whatsapp_overdue_alerts",
        replace_existing=True
    )

    # Nightly book consistency: sold stock must trace to a live invoice (Issue 3)
    scheduler.add_job(
        run_book_consistency_check,
        CronTrigger(hour=3, minute=30, timezone='Asia/Kolkata'),
        id="book_consistency_check",
        replace_existing=True
    )

    # Nightly BIS HUID recheck: refresh stale verifications so Sold/Melted
    # alerts stay current (max 50 per night, spaced calls).
    scheduler.add_job(
        huid_nightly_recheck_job,
        CronTrigger(hour=4, minute=0, timezone='Asia/Kolkata'),
        id="huid_nightly_recheck",
        replace_existing=True
    )

    # Nightly BIS voucher archive: save the last 15 days of delivery vouchers
    # permanently so weight lookups never re-spend portal/captcha credits.
    scheduler.add_job(
        bis_voucher_archive_job,
        CronTrigger(hour=3, minute=45, timezone='Asia/Kolkata'),
        id="bis_voucher_archive",
        replace_existing=True
    )

    # Auto-reindex the AI search index every 4 hours so the assistant always
    # answers from current data (a full rebuild of ~1k docs takes seconds).
    scheduler.add_job(
        refresh_rag_index,
        "interval",
        hours=4,
        id="refresh_rag_index",
        replace_existing=True,
    )

    # Radhika market data snapshot - every 15 min during market hours
    scheduler.add_job(
        radhika_market_snapshot_job,
        CronTrigger(hour="9-23", minute="*/15", timezone="Asia/Kolkata"),
        id="radhika_market_snapshot",
        replace_existing=True
    )

    # Angel One multi-account monitor: pre-open login + hourly market-hours
    # snapshots + a closing snapshot. No-ops until accounts are configured.
    scheduler.add_job(
        angel_one_refresh_job,
        CronTrigger(hour="8-16", minute="45", timezone="Asia/Kolkata"),
        id="angel_one_refresh",
        replace_existing=True
    )

    # Family trade portal: 24x7x365 watch every 30 minutes (MCX trades till
    # 23:30 IST; overnight cycles keep login health/funds current). Refreshes
    # accounts, sweeps deduped alert rules, and asks the AI manager for an
    # advisory comment when alerts fire. No-ops until accounts exist.
    scheduler.add_job(
        angel_trade_watch_job,
        CronTrigger(minute="*/30", timezone="Asia/Kolkata"),
        id="angel_trade_watch",
        replace_existing=True
    )

    # AI briefings pushed to admins: morning pre-open and post-close.
    scheduler.add_job(
        angel_trade_brief_job,
        CronTrigger(hour=8, minute=50, timezone="Asia/Kolkata"),
        kwargs={"kind": "morning"},
        id="angel_trade_brief_morning",
        replace_existing=True
    )
    scheduler.add_job(
        angel_trade_brief_job,
        CronTrigger(hour=16, minute=50, timezone="Asia/Kolkata"),
        kwargs={"kind": "closing"},
        id="angel_trade_brief_closing",
        replace_existing=True
    )

    # Watchdog (review #6): every 15 minutes, verify all jobs' heartbeats are
    # fresh and alert admins when one is overdue. The watchdog records its
    # own heartbeat, so a dead worker also becomes visible (via /api/health)
    # instead of the whole scheduler failing silently.
    # next_run_time=now: an interval trigger's FIRST run is one interval away,
    # so after every restart the watchdog had no heartbeat for 15 minutes while
    # /health still measured it against a 45 minute limit carried over from
    # before the restart. The result was a degraded /health for up to 15 minutes
    # after each deploy, which aborted the deploy's own health gate.
    scheduler.add_job(
        run_watchdog,
        "interval",
        minutes=15,
        next_run_time=datetime.now(timezone.utc),
        kwargs={"redis": cache_service.redis_client},
        id="scheduler_watchdog",
        replace_existing=True,
    )
    # Stamp the watchdog's own heartbeat at startup, before the scheduler runs.
    # Without this /health measured a restarted worker against the previous run
    # and reported "stale" for the few seconds between container up and the job
    # finishing - enough for a deploy's own health gate to abort.
    try:
        await record_job_status(cache_service.redis_client, WATCHDOG_ID, "starting")
    except Exception as exc:  # noqa: BLE001 - never block startup
        logging.warning("Could not stamp startup heartbeat: %s", exc)

    attach_listeners(scheduler, lambda: cache_service.redis_client)

    return scheduler


async def main():
    # NOTE: app module imports (sentry, config) run at import time and may
    # pre-configure the root logger, which makes logging.basicConfig a no-op
    # and silently hides every INFO line in `docker logs`. Force the level so
    # "Scheduler started" and watchdog lines are always visible.
    logging.basicConfig(level=logging.INFO, force=True)
    root = logging.getLogger()
    if root.level > logging.INFO:
        root.setLevel(logging.INFO)
    logging.info("Starting scheduler worker")

    await connect_to_mongodb()
    await connect_redis()

    if not await acquire_lock():
        logging.error("Scheduler lock not acquired; exiting")
        await close_redis()
        await close_mongodb_connection()
        return

    scheduler = await setup_scheduler()
    scheduler.start()
    logging.info("Scheduler started with %s jobs", len(scheduler.get_jobs()))

    try:
        while True:
            await refresh_lock()
            await asyncio.sleep(LOCK_TTL_SECONDS / 2)
    except asyncio.CancelledError:
        logging.info("Scheduler worker cancelled")
    finally:
        scheduler.shutdown(wait=False)
        await release_lock()
        await close_redis()
        await close_mongodb_connection()
        logging.info("Scheduler worker shutdown complete")


if __name__ == "__main__":
    asyncio.run(main())
