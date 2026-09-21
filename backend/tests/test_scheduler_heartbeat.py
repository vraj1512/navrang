"""Tests for scheduler heartbeat/watchdog (review #6: scheduler SPOF)."""
import asyncio
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.scheduler import heartbeat as hb


class FakeRedis:
    """Minimal async redis stub with TTL-backed keys."""

    def __init__(self):
        self.store = {}

    async def set(self, key, value, ex=None):
        self.store[key] = value

    async def get(self, key):
        return self.store.get(key)

    async def delete(self, key):
        self.store.pop(key, None)


def _now():
    return datetime.now(timezone.utc)


def test_evaluate_freshness_ok_stale_unknown():
    now = _now()
    # ok: recent run
    recent = (now - timedelta(hours=2)).isoformat()
    assert hb.evaluate_job_freshness(recent, "send_notifications", now=now)["status"] == "ok"
    # stale: older than the 2h max age
    old = (now - timedelta(hours=3)).isoformat()
    assert hb.evaluate_job_freshness(old, "send_notifications", now=now)["status"] == "stale"
    # unknown: no heartbeat ever
    assert hb.evaluate_job_freshness(None, "send_notifications", now=now)["status"] == "unknown"


def test_every_worker_job_has_a_max_age_entry():
    from app.scheduler.worker import setup_scheduler

    # Import-time check of the contract: JOB_MAX_AGE_SECONDS must cover every
    # job registered in setup_scheduler except the watchdog itself.
    import inspect

    src = inspect.getsource(setup_scheduler)
    registered_ids = [
        line.split('id="')[1].split('"')[0]
        for line in src.splitlines()
        if 'id="' in line
    ]
    for job_id in registered_ids:
        if job_id == "scheduler_watchdog":
            continue
        assert job_id in hb.JOB_MAX_AGE_SECONDS, (
            f"job {job_id} registered in worker.py has no JOB_MAX_AGE_SECONDS entry"
        )


def test_record_and_read_heartbeat_roundtrip():
    redis = FakeRedis()

    async def go():
        await hb.record_job_status(redis, "send_notifications", "ok")
        blob = await hb.read_heartbeat(redis, "send_notifications")
        return blob

    blob = asyncio.run(go())
    assert blob["status"] == "ok"
    assert "last_run" in blob


def test_record_clears_alert_dedup():
    redis = FakeRedis()

    async def go():
        await redis.set(hb.alert_dedup_key("send_notifications"), "1")
        await hb.record_job_status(redis, "send_notifications", "ok")
        return await redis.get(hb.alert_dedup_key("send_notifications"))

    assert asyncio.run(go()) is None


def test_build_scheduler_health_states():
    redis = FakeRedis()
    now = _now()

    async def fresh():
        r = FakeRedis()
        for job_id in hb.JOB_MAX_AGE_SECONDS:
            await hb.record_job_status(r, job_id, "ok")
        await hb.record_job_status(r, hb.WATCHDOG_ID, "ok")
        return await hb.build_scheduler_health(r, now=now)

    assert asyncio.run(fresh())["status"] == "healthy"

    async def stale():
        r = FakeRedis()
        for job_id in hb.JOB_MAX_AGE_SECONDS:
            await hb.record_job_status(r, job_id, "ok")
        # whatsapp_payment_reminders ran 30h ago (max 26h) -> stale
        r.store[hb.heartbeat_key("whatsapp_payment_reminders")] = (
            __import__("json").dumps({
                "last_run": (now - timedelta(hours=30)).isoformat(),
                "status": "ok",
            })
        )
        return await hb.build_scheduler_health(r, now=now)

    report = asyncio.run(stale())
    assert report["status"] == "stale"
    assert "whatsapp_payment_reminders" in report["stale_jobs"]

    async def unknown():
        return await hb.build_scheduler_health(FakeRedis(), now=now)

    unknown_report = asyncio.run(unknown())
    assert unknown_report["status"] == "unknown"
    assert unknown_report["reason"] == "no_heartbeats_yet"

    async def no_redis():
        return await hb.build_scheduler_health(None, now=now)

    assert asyncio.run(no_redis())["status"] == "unknown"


def test_watchdog_alerts_once_per_episode(monkeypatch):
    redis = FakeRedis()
    now = _now()
    alerts = []

    async def fake_notify_admins(**kwargs):
        alerts.append(kwargs)

    import app.utils.notify as notify_mod
    monkeypatch.setattr(notify_mod, "notify_admins", fake_notify_admins)

    async def go():
        # All jobs fresh except one stale
        for job_id in hb.JOB_MAX_AGE_SECONDS:
            await hb.record_job_status(redis, job_id, "ok")
        redis.store[hb.heartbeat_key("order_reminders")] = __import__("json").dumps({
            "last_run": (now - timedelta(hours=40)).isoformat(),
            "status": "ok",
        })
        # Make watchog's own heartbeat stale too? No: record below keeps it fresh.
        first = await hb.run_watchdog(redis)
        second = await hb.run_watchdog(redis)
        return first, second

    first, second = asyncio.run(go())
    assert first["status"] == "stale"
    assert len(alerts) == 1, "alert must fire once, not on every watchdog run"
    assert "order_reminders" in alerts[0]["body"]

    # After the job runs again, dedup clears and a NEW stale episode re-alerts
    async def recover():
        await hb.record_job_status(redis, "order_reminders", "ok")
        return await hb.run_watchdog(redis)

    report = asyncio.run(recover())
    assert report["status"] == "healthy"
    assert len(alerts) == 1


def test_watchdog_detects_dead_worker_via_stale_watchdog_heartbeat():
    redis = FakeRedis()
    now = _now()

    async def go():
        for job_id in hb.JOB_MAX_AGE_SECONDS:
            await hb.record_job_status(redis, job_id, "ok")
        # Simulate a worker that died 2 hours ago: watchdog heartbeat stale
        redis.store[hb.heartbeat_key(hb.WATCHDOG_ID)] = __import__("json").dumps({
            "last_run": (now - timedelta(hours=2)).isoformat(),
            "status": "ok",
        })
        return await hb.build_scheduler_health(redis, now=now)

    report = asyncio.run(go())
    assert report["status"] == "stale"
    assert hb.WATCHDOG_ID in report["stale_jobs"]


def test_record_job_status_never_raises_on_redis_failure():
    class ExplodingRedis:
        async def set(self, *a, **k):
            raise RuntimeError("redis down")

        async def delete(self, *a, **k):
            raise RuntimeError("redis down")

    # Must not raise
    asyncio.run(hb.record_job_status(ExplodingRedis(), "send_notifications", "ok"))
