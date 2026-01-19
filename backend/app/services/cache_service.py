"""
Redis Cache Service

Provides caching layer for expensive database queries.
Dramatically improves performance for ledger calculations and aggregations.
"""

import json
import logging
import redis.asyncio as redis

from ..config import Config


# Global Redis client
redis_client = None


async def connect_redis():
    """
    Connect to Redis
    Called during application startup
    """
    global redis_client

    # Skip Redis if not configured
    if not Config.REDIS_URL:
        logging.warning("⚠️ REDIS_URL not configured. Caching disabled.")
        redis_client = None
        return None

    try:
        logging.info("🔄 Connecting to Redis...")

        redis_client = await redis.from_url(
            Config.REDIS_URL,
            encoding="utf-8",
            decode_responses=True
        )

        # Test connection
        await redis_client.ping()

        logging.info("✅ Connected to Redis successfully")
        return redis_client

    except Exception as e:
        logging.warning(f"⚠️ Could not connect to Redis: {e}. Caching disabled.")
        redis_client = None
        # Don't raise - caching is optional
        return None


async def close_redis():
    """
    Close Redis connection
    Called during application shutdown
    """
    global redis_client

    if redis_client:
        logging.info("🔄 Closing Redis connection...")
        await redis_client.close()
        logging.info("✅ Redis connection closed")
        redis_client = None


async def get_cached(key: str):
    """
    Get value from Redis cache

    Args:
        key: Cache key

    Returns:
        dict or None: Cached value if found, None otherwise

    Example:
        ledger = await get_cached(f"ledger:{supplier_id}")
    """
    if not redis_client:
        return None

    try:
        value = await redis_client.get(key)
        if value:
            # 🚨 P1 FIX: Catch JSON decode errors to prevent app crash from corrupted cache
            try:
                return json.loads(value)
            except json.JSONDecodeError as json_err:
                logging.error(f"Cache JSON decode error for key '{key}': {json_err}. Invalidating corrupted cache.")
                # Delete corrupted cache entry
                try:
                    await redis_client.delete(key)
                except Exception as e:
                    logging.warning(f"Cache delete failed: {e}")
                return None
        return None
    except Exception as e:
        logging.error(f"Redis get error: {e}")
        return None


async def set_cached(key: str, value: dict, ttl: int = 300):
    """
    Set value in Redis cache with TTL

    Args:
        key: Cache key
        value: Value to cache (must be JSON-serializable)
        ttl: Time to live in seconds (default 5 minutes)

    Returns:
        bool: True if successful, False otherwise

    Example:
        await set_cached(f"ledger:{supplier_id}", ledger_data, ttl=300)
    """
    if not redis_client:
        return False

    try:
        await redis_client.setex(key, ttl, json.dumps(value, default=str))
        return True
    except Exception as e:
        logging.error(f"Redis set error: {e}")
        return False


async def invalidate_cache(pattern: str):
    """
    Invalidate cache keys matching pattern

    Args:
        pattern: Redis key pattern (supports wildcards *)

    Example:
        await invalidate_cache("ledger:*")  # Clear all ledger caches
        await invalidate_cache(f"ledger:{supplier_id}")  # Clear specific supplier
    """
    if not redis_client:
        return

    try:
        # Get all keys matching pattern
        keys = []
        async for key in redis_client.scan_iter(match=pattern):
            keys.append(key)

        if keys:
            await redis_client.delete(*keys)
            logging.info(f"Invalidated {len(keys)} cache keys matching: {pattern}")

    except Exception as e:
        logging.error(f"Redis invalidate error: {e}")
