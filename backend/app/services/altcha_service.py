"""
ALTCHA proof-of-work CAPTCHA service (self-hosted, zero external calls).

Why proof-of-work instead of image/text puzzles: modern AI solves visual
CAPTCHAs cheaply, so puzzles no longer separate humans from bots. ALTCHA
instead makes every request pay a CPU cost (PBKDF2 key derivation) that
scales linearly for an attacker, while a human pays it once, silently, in
a browser worker. Combined with the existing per-IP rate limit this is the
practical bot defense for the public customer portal.

Config-gated, mirroring turnstile_service:
- ALTCHA_HMAC_SECRET set -> /api/customer-portal/track requires a valid
  altcha_payload (fail closed on missing/invalid/expired/replayed payloads).
- unset -> callers fall back to the strict per-IP rate limit only.

Replay protection: a solved challenge signature can be claimed exactly once
(Redis SET NX EX, shared by all gunicorn workers; a bounded per-process TTL
map is the fallback when Redis is unavailable). Challenges also expire after
ALTCHA_TTL_SECONDS, enforced inside the signed parameters.

Protocol/docs: https://altcha.org
Library: https://github.com/altcha-org/altcha-lib-py (MIT, zero deps)
"""

import logging
import threading
import time
from typing import Optional

import altcha

from app.config import Config
from app.services import cache_service

# PBKDF2 is bundled in the ALTCHA widget by default (no extra worker imports)
# and is a good CPU-cost default; memory-hard ARGON2ID/SCRYPT are a future
# upgrade if GPU farms ever become a real problem here.
ALGORITHM = "PBKDF2/SHA-256"

_REPLAY_KEY_PREFIX = "navrang:altcha:used:"

# Per-process fallback replay store (Redis down / not configured). Bounded so
# a flood cannot grow it without limit; when full of live entries we fail
# closed rather than accept a possible replay.
_memory_used: dict = {}
_memory_lock = threading.Lock()
_MEMORY_MAX_ENTRIES = 10000


def is_enabled() -> bool:
    """True when an ALTCHA HMAC secret is configured (CAPTCHA enforced)."""
    return bool(Config.ALTCHA_HMAC_SECRET)


def create_challenge() -> dict:
    """
    Create a signed, expiring proof-of-work challenge for the widget.

    Returns the wire dict {"parameters": {...}, "signature": "..."} that
    <altcha-widget challenge="..."> consumes directly. Creation is cheap
    (RNG + HMAC); only the client pays the PBKDF2 search cost.
    """
    challenge = altcha.create_challenge(
        algorithm=ALGORITHM,
        cost=Config.ALTCHA_COST,
        expires_at=int(time.time()) + Config.ALTCHA_TTL_SECONDS,
        hmac_secret=Config.ALTCHA_HMAC_SECRET,
    )
    return challenge.to_dict()


async def verify_payload(payload: Optional[str]) -> bool:
    """
    Verify a base64 ALTCHA payload from the widget. Never raises.

    Fails closed on: unset secret, missing/empty/malformed payload, wrong
    HMAC signature, expired challenge, wrong solution, or a replayed
    challenge signature.
    """
    secret = Config.ALTCHA_HMAC_SECRET
    if not secret:
        # Not configured: callers should use the rate-limit fallback instead.
        return False
    if not payload or not payload.strip():
        return False

    try:
        parsed = altcha.Payload.from_base64(payload)
        result = altcha.verify_solution(parsed, secret)
    except Exception as exc:
        logging.info("ALTCHA payload rejected (malformed): %s", type(exc).__name__)
        return False

    if not result.verified:
        logging.info(
            "ALTCHA verification rejected: expired=%s invalid_signature=%s "
            "invalid_solution=%s error=%s",
            result.expired, result.invalid_signature,
            result.invalid_solution, result.error,
        )
        return False

    # Single-use: claim the challenge signature for the rest of its lifetime.
    signature = parsed.challenge.signature
    expires_at = parsed.challenge.parameters.expires_at
    if isinstance(expires_at, (int, float)) and expires_at:
        ttl = max(1, int(expires_at - time.time()) + 1)
    else:
        ttl = Config.ALTCHA_TTL_SECONDS
    if not await _claim_signature(signature, ttl):
        logging.info("ALTCHA replay rejected (challenge already used)")
        return False
    return True


async def _claim_signature(signature: str, ttl: int) -> bool:
    """Atomically mark a challenge signature as used. True = first use."""
    # Read redis_client as a module attribute at call time: connect_redis()
    # reassigns it during startup (same pattern as routers/core.py).
    redis = cache_service.redis_client
    if redis is not None:
        try:
            claimed = await redis.set(
                _REPLAY_KEY_PREFIX + signature, "1", nx=True, ex=ttl
            )
            return bool(claimed)
        except Exception as exc:
            logging.warning(
                "ALTCHA replay store Redis error (%s); using per-process fallback",
                type(exc).__name__,
            )

    now = time.time()
    with _memory_lock:
        # Opportunistic purge of expired entries.
        if len(_memory_used) >= _MEMORY_MAX_ENTRIES:
            for key in [k for k, exp in _memory_used.items() if exp <= now]:
                del _memory_used[key]
        if _memory_used.get(signature, 0) > now:
            return False
        if len(_memory_used) >= _MEMORY_MAX_ENTRIES:
            # Still full of live entries: fail closed.
            return False
        _memory_used[signature] = now + ttl
        return True
