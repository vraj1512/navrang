"""Global authentication middleware enforcing cookie-based auth."""

from typing import Iterable
import logging

from fastapi import HTTPException, Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.dependencies import validate_authenticated_token

PUBLIC_PATHS: Iterable[str] = {
    "/",
    "/health",
    "/api/health/version",  # 🔒 FIX: Public version endpoint (no sensitive data)
    "/api/ping",  # 🔒 FIX: Public connectivity check
    "/api/auth/login",
    "/api/auth/login-policy",  # Public boolean: does sign-in need a location?
    "/api/auth/logout",
    "/api/auth/webauthn/login/options",  # 🔐 WebAuthn login - user is logging in (not authenticated yet)
    "/api/auth/webauthn/login/complete",  # 🔐 WebAuthn login completion - user is logging in
    "/api/delivery",  # 📦 DELIVERY: Landing page for manual voucher entry
    "/api/cashfree/webhooks",  # Signed Cashfree server-to-server notifications
    "/api/whatsapp/webhook",  # Meta Cloud API: signature-verified delivery + inbound
}

# Public path prefixes (any path starting with these is public)
PUBLIC_PATH_PREFIXES: Iterable[str] = {
    "/api/customer-portal/",  # 🔒 FIX: Customer order tracking (no auth required)
    "/api/stock-gallery/public/",  # Expiring customer-safe stock galleries
    "/api/cashfree/public/",  # Opaque-token customer payment page APIs
    "/delivery",  # 📦 DELIVERY: QR code delivery confirmation (suppliers have no login)
    "/api/delivery/",  # 📦 DELIVERY: API endpoints for confirmation and lookup
    "/api/v1/",  # Public REST API: auth is the X-API-Key header, checked per route
    "/api/rate-profiles/",  # Public read-only rate percentages for WACRM and website
    "/api/wacrm-media/",  # WhatsApp bot vision/voice: x-erp-secret checked per route
}


def _is_public_path(path: str) -> bool:
    """Return True if the request path is allow-listed."""
    if not path:
        return False
    normalized = path.rstrip("/") or "/"
    
    # Check exact match
    if normalized in PUBLIC_PATHS:
        return True
    
    # Check prefix match
    for prefix in PUBLIC_PATH_PREFIXES:
        if path.startswith(prefix):
            return True
    
    return False


class AuthenticationMiddleware(BaseHTTPMiddleware):
    """Reject requests lacking valid session outside the allowlist."""

    async def dispatch(self, request: Request, call_next):
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.scope.get("path") or request.url.path

        if not _is_public_path(path):
            access_token = request.cookies.get("access_token")
            if not access_token:
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Not authenticated"}
                )

            try:
                user = await validate_authenticated_token(access_token)
                request.state.current_user = user
            except HTTPException as exc:
                return JSONResponse(
                    status_code=401,
                    content={"detail": exc.detail}
                )
            except Exception:
                # Auth storage outages are retryable service failures, not invalid credentials.
                logging.exception("Authentication dependency failed")
                return JSONResponse(
                    status_code=503,
                    content={"detail": "Authentication service temporarily unavailable. Please retry."}
                )

        response = await call_next(request)
        return response
