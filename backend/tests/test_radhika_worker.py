import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock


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

from app.scheduler import radhika_worker


def test_sync_once_is_locked_and_contains_success(monkeypatch):
    redis = SimpleNamespace(
        set=AsyncMock(return_value=True),
        eval=AsyncMock(return_value=1),
    )
    sync = AsyncMock(return_value=SimpleNamespace(
        rate_date="2026-07-22",
        rate_24k=14433,
        rate_22k=13278.36,
        rate_20k=12843.87,
    ))
    monkeypatch.setattr(radhika_worker.cache_service, "redis_client", redis)
    monkeypatch.setattr("app.routers.gold_rates.sync_radhika_rates", sync)

    result = asyncio.run(radhika_worker.sync_once())

    assert result is True
    redis.set.assert_awaited_once()
    sync.assert_awaited_once_with(radhika_worker.SYSTEM_USER)
    redis.eval.assert_awaited_once()


def test_sync_once_skips_when_lock_is_held(monkeypatch):
    redis = SimpleNamespace(
        set=AsyncMock(return_value=False),
        eval=AsyncMock(),
    )
    monkeypatch.setattr(radhika_worker.cache_service, "redis_client", redis)

    result = asyncio.run(radhika_worker.sync_once())

    assert result is False
    redis.eval.assert_not_awaited()


def test_sync_once_contains_fetch_failure_and_releases_lock(monkeypatch):
    redis = SimpleNamespace(
        set=AsyncMock(return_value=True),
        eval=AsyncMock(return_value=1),
    )
    sync = AsyncMock(side_effect=RuntimeError("Radhika is offline"))
    monkeypatch.setattr(radhika_worker.cache_service, "redis_client", redis)
    monkeypatch.setattr("app.routers.gold_rates.sync_radhika_rates", sync)

    result = asyncio.run(radhika_worker.sync_once())

    assert result is False
    redis.eval.assert_awaited_once()
