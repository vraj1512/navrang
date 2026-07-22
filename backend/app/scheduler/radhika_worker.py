"""Isolated five-minute Radhika gold-rate synchronization worker."""

import asyncio
import logging
import time

from app import database
from app.services import cache_service
from app.services.radhika_rate_service import (
    acquire_radhika_sync_lock,
    release_radhika_sync_lock,
)


POLL_INTERVAL_SECONDS = 300
RUN_TIMEOUT_SECONDS = 60
SYSTEM_USER = {
    "id": "system:radhika-rates",
    "username": "radhika_rate_worker",
    "role": "system",
}


async def sync_once() -> bool:
    """Run one guarded sync. Errors are contained inside this worker."""
    redis = cache_service.redis_client
    if redis is None:
        logging.warning("Radhika sync skipped because Redis is unavailable")
        return False

    try:
        lock_value = await acquire_radhika_sync_lock(redis)
    except Exception as exc:
        logging.warning("Radhika sync lock failed; keeping the previous rate: %s", exc)
        return False
    if not lock_value:
        logging.info("Radhika sync already running; this cycle was skipped")
        return False

    try:
        from app.routers.gold_rates import sync_radhika_rates

        saved = await asyncio.wait_for(
            sync_radhika_rates(SYSTEM_USER),
            timeout=RUN_TIMEOUT_SECONDS,
        )
        logging.info(
            "Radhika rate checked successfully date=%s 24k=%s 22k=%s 20k=%s",
            saved.rate_date,
            saved.rate_24k,
            saved.rate_22k,
            saved.rate_20k,
        )
        return True
    except asyncio.TimeoutError:
        logging.warning("Radhika sync exceeded %s seconds; previous rates remain active", RUN_TIMEOUT_SECONDS)
        return False
    except Exception as exc:
        logging.warning("Radhika sync failed; previous rates remain active: %s", exc)
        return False
    finally:
        try:
            await release_radhika_sync_lock(redis, lock_value)
        except Exception as exc:
            logging.warning("Radhika sync lock cleanup failed: %s", exc)


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    logging.info("Starting isolated Radhika rate worker")
    await database.connect_to_mongodb()
    await cache_service.connect_redis()
    try:
        while True:
            started = time.monotonic()
            await sync_once()
            elapsed = time.monotonic() - started
            await asyncio.sleep(max(1, POLL_INTERVAL_SECONDS - elapsed))
    except asyncio.CancelledError:
        logging.info("Radhika rate worker cancelled")
    finally:
        await cache_service.close_redis()
        await database.close_mongodb_connection()
        logging.info("Radhika rate worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
