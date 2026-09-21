"""
Shared slowapi rate limiter instance.

Sep 21 review #2: the Limiter in server.py was configured but NO endpoint had
@limiter.limit decorators, so endpoint-level limits (login, firm passcode,
webauthn login) were never enforced. This module holds the single shared
Limiter so routers can decorate sensitive endpoints and server.py registers
the same instance (app.state.limiter) plus the exception handler.

Usage in a router:
    from app.utils.rate_limiter import limiter

    @router.post("/auth/login")
    @limiter.limit("5/minute")
    async def login(request: Request, ...):
        ...

slowapi requires the endpoint to have a `request: Request` parameter and the
app to own this same limiter instance (done in server.py).
"""
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from fastapi.responses import JSONResponse
import logging

from app.config import Config


def _storage_uri() -> str:
    """Redis-backed storage when configured; in-memory otherwise."""
    try:
        redis_url = Config.REDIS_URL
        password = Config.REDIS_PASSWORD
        if redis_url and password and "@" not in redis_url.split("//", 1)[-1]:
            # Inject password into the redis URL for slowapi storage
            if redis_url.startswith("redis://"):
                parts = redis_url.split("//", 1)
                redis_url = f"{parts[0]}//:{password}@{parts[1]}"
        if redis_url:
            return redis_url
    except Exception:
        pass
    return "memory://"


limiter = Limiter(
    key_func=get_remote_address,
    # Endpoint-level @limiter.limit decorators set the real limits for
    # sensitive endpoints (login, verify-firm, webauthn). This default only
    # applies to decorated endpoints that don't specify their own.
    default_limits=["600/minute"],
    storage_uri=_storage_uri(),
)


def rate_limit_exceeded_handler(request, exc: RateLimitExceeded):
    """JSON 429 handler registered in server.py (same as slowapi's default)."""
    logging.warning(
        "Rate limit exceeded: ip=%s path=%s detail=%s",
        get_remote_address(request), request.url.path, exc.detail,
    )
    return JSONResponse(
        status_code=429,
        content={"detail": "Too many attempts. Please wait a minute and try again."},
    )
