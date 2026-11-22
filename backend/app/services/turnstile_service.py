"""
Cloudflare Turnstile verification service (audit #3).

Config-gated CAPTCHA for public customer-portal endpoints:
- When TURNSTILE_SECRET_KEY is set, verify_turnstile() must succeed for the
  request to proceed (fail closed on missing/invalid tokens or network errors).
- When the secret is NOT set, callers fall back to strict rate limiting
  instead (see app.utils.rate_limiter and the customer-portal router).

Siteverify docs: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
"""

import logging
from typing import Optional

import httpx

from app.config import Config

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
VERIFY_TIMEOUT_SECONDS = 5.0


def is_enabled() -> bool:
    """True when a Turnstile secret is configured (CAPTCHA enforced)."""
    return bool(Config.TURNSTILE_SECRET_KEY)


async def verify_turnstile(token: Optional[str], remote_ip: Optional[str] = None) -> bool:
    """
    Verify a Turnstile widget token against Cloudflare siteverify.

    Fails closed: missing secret, missing/empty token, network errors, or a
    non-success response all return False. Never raises.
    """
    secret = Config.TURNSTILE_SECRET_KEY
    if not secret:
        # Not configured: callers should use the rate-limit fallback instead.
        return False
    if not token or not token.strip():
        return False

    payload = {"secret": secret, "response": token}
    if remote_ip:
        payload["remoteip"] = remote_ip

    try:
        async with httpx.AsyncClient(timeout=VERIFY_TIMEOUT_SECONDS) as client:
            response = await client.post(SITEVERIFY_URL, data=payload)
            response.raise_for_status()
            result = response.json()
    except Exception as exc:
        # Fail closed on timeouts / network / malformed responses.
        logging.warning("Turnstile siteverify request failed: %s", type(exc).__name__)
        return False

    success = bool(result.get("success"))
    if not success:
        logging.info(
            "Turnstile verification rejected: error-codes=%s",
            result.get("error-codes", []),
        )
    return success