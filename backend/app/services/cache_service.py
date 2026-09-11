from __future__ import annotations
"""
Redis Cache Service

Provides caching layer for expensive database queries.
Dramatically improves performance for ledger calculations and aggregations.
"""

import hashlib
import json
import logging
import re
import redis.asyncio as redis

from ..config import Config


# Global Redis client
redis_client = None

# Cache key prefix constants to prevent key collisions
CACHE_PREFIXES = {
    'ledger': 'navrang:ledger:',
    'supplier': 'navrang:supplier:',
    'customer': 'navrang:customer:',
    'settlement': 'navrang:settlement:',
    'order': 'navrang:order:',
    'payment': 'navrang:payment:',
    'default': 'navrang:cache:',
}

# Maximum cache key length to prevent DoS
MAX_CACHE_KEY_LENGTH = 250

# Allowed characters for cache keys (after hashing)
SAFE_KEY_PATTERN = re.compile(r'^[a-zA-Z0-9:_-]+$')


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

        # SECURITY FIX: If REDIS_PASSWORD is set independently and the URL has no
        # credentials yet (no "@" separator), inject the password into the URL.
        redis_url = Config.REDIS_URL
        if Config.REDIS_PASSWORD and "@" not in redis_url:
            if redis_url.startswith("redis://"):
                redis_url = redis_url.replace("redis://", f"redis://:{Config.REDIS_PASSWORD}@", 1)
            elif redis_url.startswith("rediss://"):
                redis_url = redis_url.replace("rediss://", f"rediss://:{Config.REDIS_PASSWORD}@", 1)

        redis_client = await redis.from_url(
            redis_url,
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


def _validate_and_sanitize_key(key: str) -> str:
    """
    Validate and sanitize cache key to prevent injection attacks.

    Args:
        key: Raw cache key that may contain user input

    Returns:
        Sanitized, safe cache key

    Raises:
        ValueError: If key contains invalid characters or is too long
    """
    if not key or not isinstance(key, str):
        raise ValueError("Cache key must be a non-empty string")

    # Check for dangerous characters that could lead to Redis injection
    dangerous_patterns = ['\n', '\r', '\t', '\x00', '\\', "'", '"']
    for pattern in dangerous_patterns:
        if pattern in key:
            logging.warning(f"Dangerous character in cache key: {repr(pattern)}")
            # Hash the entire key to make it safe
            return _hash_cache_key(key)

    # Limit key length to prevent DoS
    if len(key) > MAX_CACHE_KEY_LENGTH:
        logging.warning(f"Cache key too long ({len(key)} chars), hashing for safety")
        return _hash_cache_key(key)

    return key


def _hash_cache_key(key: str) -> str:
    """
    Hash a cache key using SHA-256 to prevent injection and collision attacks.
    Use this for keys that contain user-controlled input.

    Args:
        key: Raw cache key

    Returns:
        Hex digest of SHA-256 hash
    """
    return hashlib.sha256(key.encode('utf-8')).hexdigest()


def make_cache_key(prefix_type: str, *identifier_parts: str) -> str:
    """
    Construct a safe cache key with proper prefix and hashed user input.

    This function should be used whenever creating cache keys that may include
    user-controlled data (IDs, names, etc.).

    Args:
        prefix_type: Type of cache key from CACHE_PREFIXES
        *identifier_parts: Parts that make up the key (will be hashed if user-controlled)

    Returns:
        Safe cache key string

    Example:
        # Safe - uses hash for user input
        key = make_cache_key('supplier', user_id)
        # Returns: 'navrang:supplier:a591a6d40bf420404a011733cfb7b190d62c65bf0bcda32b57b277d9ad9f146e'

        # Multiple parts
        key = make_cache_key('ledger', supplier_id, start_date, end_date)
        # Returns: 'navrang:ledger:hash_of_combined_parts'
    """
    # Get the appropriate prefix
    prefix = CACHE_PREFIXES.get(prefix_type, CACHE_PREFIXES['default'])

    # Combine all parts
    combined = ':'.join(str(part) for part in identifier_parts if part is not None)

    # Hash the combined parts to prevent injection and ensure fixed length
    hashed_part = _hash_cache_key(combined)

    return f"{prefix}{hashed_part}"


def strip_sensitive_data(data: dict, sensitive_fields: list = None) -> dict:
    """
    Remove sensitive PII data before caching.

    Args:
        data: Original data dictionary
        sensitive_fields: List of field names to strip (default fields if None)

    Returns:
        Data with sensitive fields removed or masked
    """
    if sensitive_fields is None:
        sensitive_fields = [
            'password', 'pin', 'secret', 'token', 'api_key', 'aadhar',
            'pan_card', 'bank_account', 'ifsc_code', 'credit_card',
            'ssn', 'dob', 'mothers_maiden_name'
        ]

    # Create a shallow copy to avoid modifying original
    safe_data = data.copy() if data else {}

    for field in sensitive_fields:
        if field in safe_data:
            # Mask sensitive data - keep first 2 and last 2 chars
            original_value = str(safe_data[field])
            if len(original_value) > 4:
                safe_data[field] = original_value[:2] + '*' * (len(original_value) - 4) + original_value[-2:]
            else:
                safe_data[field] = '****'

    return safe_data


async def get_cached(key: str, validate: bool = True) -> dict | None:
    """
    Get value from Redis cache

    Args:
        key: Cache key (will be validated if validate=True)
        validate: Whether to validate the cache key (default True)

    Returns:
        dict or None: Cached value if found, None otherwise

    Example:
        ledger = await get_cached(f"ledger:{supplier_id}")
        # Or use the safer method:
        key = make_cache_key('ledger', supplier_id)
        ledger = await get_cached(key, validate=False)
    """
    if not redis_client:
        return None

    # Validate and sanitize the key
    if validate:
        try:
            key = _validate_and_sanitize_key(key)
        except ValueError as e:
            logging.error(f"Invalid cache key: {e}")
            return None

    try:
        value = await redis_client.get(key)
        if value:
            # Catch JSON decode errors to prevent app crash from corrupted cache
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


async def set_cached(key: str, value: dict, ttl: int = 300, strip_sensitive: bool = True, validate: bool = True) -> bool:
    """
    Set value in Redis cache with TTL

    Args:
        key: Cache key (will be validated if validate=True)
        value: Value to cache (must be JSON-serializable)
        ttl: Time to live in seconds (default 5 minutes)
        strip_sensitive: Whether to strip sensitive fields before caching (default True)
        validate: Whether to validate the cache key (default True)

    Returns:
        bool: True if successful, False otherwise

    Example:
        await set_cached(f"ledger:{supplier_id}", ledger_data, ttl=300)
        # Or use the safer method:
        key = make_cache_key('ledger', supplier_id)
        await set_cached(key, ledger_data, validate=False)
    """
    if not redis_client:
        return False

    # Validate and sanitize the key
    if validate:
        try:
            key = _validate_and_sanitize_key(key)
        except ValueError as e:
            logging.error(f"Invalid cache key: {e}")
            return False

    # Strip sensitive data before caching
    cache_value = strip_sensitive_data(value) if strip_sensitive else value

    try:
        await redis_client.setex(key, ttl, json.dumps(cache_value, default=str))
        return True
    except Exception as e:
        logging.error(f"Redis set error: {e}")
        return False


async def invalidate_cache(pattern: str, validate: bool = True) -> int:
    """
    Invalidate cache keys matching pattern

    Args:
        pattern: Redis key pattern (supports wildcards *)
        validate: Whether to validate the pattern (default True)

    Returns:
        int: Number of keys invalidated

    Example:
        await invalidate_cache("ledger:*")  # Clear all ledger caches
        await invalidate_cache(f"ledger:{supplier_id}")  # Clear specific supplier
    """
    if not redis_client:
        return 0

    # Validate and sanitize the pattern
    if validate:
        try:
            pattern = _validate_and_sanitize_key(pattern)
        except ValueError as e:
            logging.error(f"Invalid cache pattern: {e}")
            return 0

    try:
        # Older writers use logical patterns while newer keys are namespaced.
        # Scan both forms so mutations cannot leave stale financial reads.
        patterns = [pattern]
        for logical, namespaced in CACHE_PREFIXES.items():
            if pattern.startswith(f"{logical}:"):
                patterns.append(f"{namespaced}{pattern[len(logical) + 1:]}")
                break
        keys = set()
        for candidate in patterns:
            async for key in redis_client.scan_iter(match=candidate):
                keys.add(key)

        if keys:
            await redis_client.delete(*keys)
            logging.info(f"Invalidated {len(keys)} cache keys matching: {patterns}")
            return len(keys)

        return 0

    except Exception as e:
        logging.error(f"Redis invalidate error: {e}")
        return 0
