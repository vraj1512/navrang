"""
Scheduler heartbeat and watchdog (review #6 / Sep 21 finding #6).

Problem: the scheduler worker (app/scheduler/worker.py) runs nightly and
hourly jobs behind a Redis lock, but if a job silently stops firing (worker
hang, Redis hiccup, missed-run with no retry) nobody finds out until a
supplier complains that a reminder never went out. Docker keeps the
container "healthy" because the process is alive even when jobs are not.

Mechanism:
- After every job execution (success OR error), the worker records a
  heartbeat in Redis: key `scheduler:heartbeat:<job_id>` holding a small
  JSON blob {last_run, status}. Keys carry a TTL slightly above the job's
  maximum allowed age, so a dead worker's heartbeats expire cleanly.
- A watchdog job inside the same scheduler runs every 15 minutes, compares
  each job's last_run against its expected interval + grace, and alerts
  admins (in-app notification via notify_admins) when a job is overdue.
  Alerts are de-duplicated per staleness episode in Redis.
- The public /api/health endpoint reports the same data, so an uptime
  monitor that pings /health sees scheduler staleness without auth.

Job max ages live in JOB_MAX_AGE_SECONDS below (interval + grace). Add an
entry whenever a job is added in worker.py.
"""
import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

HEARTBEAT_PREFIX = "scheduler:heartbeat:"
ALERT_DEDUP_PREFIX = "scheduler:alerted:"

# TTL must exceed the longest job max age (26h) so a stale key still exists
# (and can be reported as stale with its timestamp) rather than vanishing.
HEARTBEAT_TTL_SECONDS = 30 * 3600

# job_id -> max seconds since last_run before the watchdog alerts.
# Interval + grace (grace absorbs slow runs and short downtime).
JOB_MAX_AGE_SECONDS: Dict[str, int] = {
    "update_overdue": 26 * 3600,            # daily 02:00 IST
    "create_reminders": 7 * 3600,           # every 6h
    "send_notifications": 2 * 3600,         # hourly
    "order_reminders": 26 * 3600,           # daily 08:00
    "cache_cleanup": 26 * 3600,             # daily 03:00 (non-critical)
    "whatsapp_delivery_reminders": 26 * 3600,  # daily 10:00
    "cleanup_delivered_entries": 2 * 3600,  # hourly
    "whatsapp_payment_reminders": 26 * 3600,   # daily 17:00
    "whatsapp_overdue_alerts": 26 * 3600,      # daily 11:00
    "book_consistency_check": 26 * 3600,    # nightly 03:30
    "huid_nightly_recheck": 26 * 3600,      # daily 04:00 IST (BIS re-check)
    "bis_voucher_archive": 26 * 3600,       # daily 03:45 IST (voucher archive)
    # Interval jobs re-arm on every scheduler restart: the next run waits a
    # full 4h from restart, while the last heartbeat may already be up to 4h
    # old, so a healthy post-restart stretch legitimately reaches ~8h before
    # the healing run lands (observed live after three deploy-driven restarts).
    # A bound of 6h turned routine restarts into degraded health and aborted
    # deploys; 10h still catches a job that genuinely stopped running.
    "refresh_rag_index": 10 * 3600,          # every 4h (interval + restart grace)
    "radhika_market_snapshot": 11 * 3600,    # 15min in market hours (9-23 IST) + grace
    # Hourly :45 from 08:45 to 16:45 IST; overnight gap 16:45->08:45 is 16h.
    # 18h catches a genuinely dead job without flagging the normal night gap.
    "angel_one_refresh": 18 * 3600,
    # Family trade portal: watch runs every 30 min around the clock; briefs
    # twice daily (08:50 / 16:50 IST, overnight gap ~16h).
    "angel_trade_watch": 2 * 3600,
    "angel_trade_brief_morning": 26 * 3600,
    "angel_trade_brief_closing": 26 * 3600,
}
WATCHDOG_ID = "_watchdog"
WATCHDOG_MAX_AGE_SECONDS = 45 * 60  # watchdog itself runs every 15 min


def heartbeat_key(job_id: str) -> str:
    return f"{HEARTBEAT_PREFIX}{job_id}"


def alert_dedup_key(job_id: str) -> str:
    return f"{ALERT_DEDUP_PREFIX}{job_id}"


def _parse_iso(ts: str) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(ts)
    except (TypeError, ValueError):
        return None


def evaluate_job_freshness(
    last_run: Optional[str],
    job_id: str,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Classify one job's heartbeat. Pure function (unit-testable).

    Returns {job_id, status, last_run, age_seconds, max_age_seconds} where
    status is one of "ok", "stale", "unknown" (no heartbeat ever recorded).
    """
    max_age = JOB_MAX_AGE_SECONDS.get(job_id, 26 * 3600)
    result = {
        "job_id": job_id,
        "status": "unknown",
        "last_run": last_run,
        "age_seconds": None,
        "max_age_seconds": max_age,
    }
    if job_id == WATCHDOG_ID:
        result["max_age_seconds"] = WATCHDOG_MAX_AGE_SECONDS
        max_age = WATCHDOG_MAX_AGE_SECONDS
    parsed = _parse_iso(last_run) if last_run else None
    if parsed is None:
        return result
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    now = now or datetime.now(timezone.utc)
    age = (now - parsed).total_seconds()
    result["age_seconds"] = int(age)
    result["status"] = "ok" if age <= max_age else "stale"
    return result


async def record_job_status(redis, job_id: str, status: str) -> None:
    """Record a heartbeat. Safe no-op when Redis is unavailable."""
    if redis is None:
        return
    try:
        payload = json.dumps({
            "last_run": datetime.now(timezone.utc).isoformat(),
            "status": status,
        })
        await redis.set(heartbeat_key(job_id), payload, ex=HEARTBEAT_TTL_SECONDS)
        # A (re)run clears any active alert-dedup marker.
        await redis.delete(alert_dedup_key(job_id))
    except Exception as exc:  # noqa: BLE001 - heartbeat must never break jobs
        logging.warning("Failed to record scheduler heartbeat for %s: %s", job_id, exc)


async def read_heartbeat(redis, job_id: str) -> Optional[dict]:
    if redis is None:
        return None
    try:
        raw = await redis.get(heartbeat_key(job_id))
        return json.loads(raw) if raw else None
    except Exception:  # noqa: BLE001
        return None


async def build_scheduler_health(redis, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Assemble the scheduler section of /api/health.

    Returns {"status": healthy|stale|unknown, "jobs": {...}}. "unknown" when
    Redis is down or has no heartbeats at all (fresh deploy) - this must not
    mark the whole API degraded. "stale" when any known job is overdue OR
    the watchdog itself has gone quiet (worker down).
    """
    jobs: Dict[str, Any] = {}
    if redis is None:
        return {"status": "unknown", "reason": "redis_unavailable", "jobs": jobs}
    any_heartbeat = False
    try:
        for job_id in list(JOB_MAX_AGE_SECONDS) + [WATCHDOG_ID]:
            raw = await redis.get(heartbeat_key(job_id))
            blob = json.loads(raw) if raw else None
            last_run = blob.get("last_run") if blob else None
            status = blob.get("status") if blob else None
            report = evaluate_job_freshness(last_run, job_id, now=now)
            report["last_status"] = status
            jobs[job_id] = report
            if blob:
                any_heartbeat = True
    except Exception as exc:  # noqa: BLE001
        return {"status": "unknown", "reason": f"redis_error: {exc}", "jobs": jobs}

    if not any_heartbeat:
        return {"status": "unknown", "reason": "no_heartbeats_yet", "jobs": jobs}

    stale = [jid for jid, r in jobs.items() if r["status"] == "stale"]
    if stale:
        return {"status": "stale", "stale_jobs": stale, "jobs": jobs}
    return {"status": "healthy", "jobs": jobs}


async def _alert_once(redis, job_id: str, report: dict) -> None:
    """Notify admins about an overdue job, at most once per episode."""
    if redis is not None:
        try:
            if await redis.get(alert_dedup_key(job_id)):
                return
            await redis.set(alert_dedup_key(job_id), "1", ex=HEARTBEAT_TTL_SECONDS)
        except Exception:  # noqa: BLE001
            pass
    from app.utils.notify import notify_admins

    age_h = (
        f"{report['age_seconds'] / 3600:.1f}h" if report.get("age_seconds") is not None
        else "never run"
    )
    logging.error(
        "SCHEDULER STALE: job %s last ran %s (age %s, max %ss)",
        job_id, report.get("last_run"), age_h, report.get("max_age_seconds"),
    )
    try:
        await notify_admins(
            title="Scheduled job overdue",
            body=(
                f"Scheduler job '{job_id}' has not completed on time "
                f"(last run: {report.get('last_run') or 'never'}). "
                f"Reminders/cleanup may be delayed. Check the scheduler worker."
            ),
            url="/notifications",
            ntype="approval",
            tag="scheduler",
        )
    except Exception as exc:  # noqa: BLE001
        logging.error("Failed to notify admins about stale job %s: %s", job_id, exc)


async def run_watchdog(redis=None) -> Dict[str, Any]:
    """Watchdog job body: record own heartbeat, then evaluate + alert.

    Returns the health report (also logged for container logs).
    """
    await record_job_status(redis, WATCHDOG_ID, "ok")
    report = await build_scheduler_health(redis)
    status = report.get("status")
    if status == "stale":
        for job_id in report.get("stale_jobs", []):
            job_report = report["jobs"].get(job_id, {"job_id": job_id})
            await _alert_once(redis, job_id, job_report)
    elif status == "unknown":
        logging.warning("Scheduler watchdog: heartbeats unavailable (%s)", report.get("reason"))
    logging.info("Scheduler watchdog: %s", status)
    return report


def attach_listeners(scheduler, get_redis) -> None:
    """Wire APScheduler events to heartbeat recording. Call after add_job's."""
    from apscheduler.events import (
        EVENT_JOB_ERROR,
        EVENT_JOB_EXECUTED,
        EVENT_JOB_MISSED,
    )

    def _record(job_id: str, status: str):
        redis = get_redis()
        # Event listeners run sync; schedule the async write.
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return
        asyncio.create_task(record_job_status(redis, job_id, status))

    def on_executed(event):
        _record(event.job_id, "ok")

    def on_error(event):
        logging.error("Scheduler job %s raised: %s", event.job_id, event.exception)
        _record(event.job_id, "error")

    def on_missed(event):
        logging.error("Scheduler job %s MISSED its scheduled run", event.job_id)
        _record(event.job_id, "missed")

    scheduler.add_listener(on_executed, EVENT_JOB_EXECUTED)
    scheduler.add_listener(on_error, EVENT_JOB_ERROR)
    scheduler.add_listener(on_missed, EVENT_JOB_MISSED)
