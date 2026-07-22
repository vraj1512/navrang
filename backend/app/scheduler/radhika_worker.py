"""Isolated five-minute Radhika gold-rate synchronization worker."""

import asyncio
import logging
import time
import uuid

from app import database
from app.services import cache_service


POLL_INTERVAL_SECONDS = 300
RUN_TIMEOUT_SECONDS = 60
LOCK_TTL_SECONDS = 120
LOCK_KEY = "job_lock:radhika_gold_rates"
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

    lock_value = uuid.uuid4().hex
    try:
        acquired = await redis.set(
            LOCK_KEY,
            lock_value,
            ex=LOCK_TTL_SECONDS,
            nx=True,
        )
    except Exception as exc:
        logging.warning("Radhika sync lock failed; keeping the previous rate: %s", exc)
        return False
    if not acquired:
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
            await redis.eval(
                "if redis.call('get', KEYS[1]) == ARGV[1] then "
                "return redis.call('del', KEYS[1]) else return 0 end",
                1,
                LOCK_KEY,
                lock_value,
            )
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
