"""
Navrang Jewellers API Server - Phase 2 (Modular Architecture)

This is the main FastAPI application that integrates all modular routers.
Routers are registered in `app/routers/__init__.py` and wired in this file.
"""
from fastapi import FastAPI, Request, Depends
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.cors import CORSMiddleware
from slowapi import Limiter
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import os
import asyncio
import logging
import time

# Import configuration and core modules
from app.config import Config
from app.database import connect_to_mongodb, close_mongodb_connection, db
from app.services.cache_service import connect_redis, close_redis
from app.middleware.request_id import RequestIDMiddleware
from app.middleware.real_ip import RealIPMiddleware
from app.middleware.latency_metrics import LatencyMetricsMiddleware
from app.middleware.auth_middleware import AuthenticationMiddleware
from app.dependencies import require_role
from app.routers.family_rollups import router as family_rollups_router
from app.routers.perf_latency import router as perf_latency_router
from app.models.user import UserRole
from app.utils.security import decode_token

# Import all routers
from app.routers import (
    core_router,
    auth_router,
    users_router,
    approvals_router,
    modules_router,
    system_ops_router,
    customers_router,
    customer_crm_router,
    ai_safety_router,
    installments_router,
    debits_router,
    reminders_router,
    notifications_router,
    push_router,
    suppliers_router,
    files_router,
    jewellery_router,
    settlements_router,
    supplier_returns_router,  # Supplier returns (faulty items)
    ledger_router,
    analytics_router,
    health_router,
    exports_router,
    reports_router,
    purge_router,
    supplier_purge_router,
    # 📦 ORDER MANAGEMENT SYSTEM
    gold_rates_router,
    radhika_market_router,
    orders_router,
    order_templates_router,  # Phase 16
    inventory_router,  # Phase 17
    customer_portal_router,  # Phase 18
    # 🤖 AI SERVICES
    ai_router,
    # 🔐 WEBAUTHN
    webauthn_router,
    # 📦 DELIVERY TRACKING (QR Code)
    delivery_router,
    # 🔒 SESSION MANAGEMENT
    sessions_router,
    # 📦 KARAT ERP - STOCK MODULE
    stock_router,
    stock_report_router,
    stock_gallery_router,
    hallmark_dispatch_router,
    # 💰 CASH FLOW MODULE
    cash_flow_router,
    # 🛒 BILLING & POS
    billing_router,
    cashfree_payments_router,
    # 🤖 AI AGENT (OpenClaw)
    ai_agent_router,
    # 💵 ADVANCE PAYMENTS
    advance_router,
    # 🟡 GOLD PURCHASE / RECONCILIATION
    gold_purchase_router,
    # 🧾 E-INVOICE (NIC GST IRP)
    einvoice_router,
    # 📦 DIGITAL DELIVERY CHALLAN
    challan_router,
    bring_back_challan_router,
    # ⚙️ APP SETTINGS
    settings_router,
    insights_router,
    # 🤖 WACRM MEDIA (WhatsApp bot vision + voice)
    wacrm_media_router,
    # 🖼️ R2 IMAGE GALLERY
    r2_images_router,
    # 🏅 HUID MANAGER
    huid_router,
    # 💳 API CREDITS
    api_credits_router,
    # 📈 ANGEL ONE MULTI-ACCOUNT MONITOR
    angel_one_router,
    angel_trade_router,
)
from app.routers.stock_tally import router as stock_tally_router
from app.routers.stock_import import router as stock_import_router
from app.routers.jewellery_cards import router as jewellery_cards_router
from app.routers.zb_catalog import router as zb_catalog_router  # ZB mirror (read-only)
from app.routers.aisensy_webhook import router as aisensy_webhook_router
from app.routers.whatsapp_meta import router as whatsapp_meta_router
from app.routers.whatsapp_templates import router as whatsapp_templates_router
from app.routers.whatsapp_campaigns import router as whatsapp_campaigns_router
from app.routers.whatsapp_inbox import router as whatsapp_inbox_router
from app.routers.whatsapp_inbox import conversations_router as whatsapp_conversations_router
from app.routers.whatsapp_insights import router as whatsapp_insights_router
from app.routers.customer_segments import router as customer_segments_router
from app.routers.customer_household import router as customer_household_router
from app.routers.customer_bulk import router as customer_bulk_router
from app.routers.customer_merge_history import router as customer_merge_history_router
from app.routers.customer_address_queue import router as customer_address_queue_router
from app.routers.customer_mailing import router as customer_mailing_router
from app.routers.whatsapp_segments import router as whatsapp_segments_router
from app.routers.whatsapp_automations import router as whatsapp_automations_router
from app.routers.whatsapp_contacts import router as whatsapp_contacts_router
from app.routers.whatsapp_flows import router as whatsapp_flows_router
from app.routers.whatsapp_pipelines import router as whatsapp_pipelines_router
from app.routers.whatsapp_dashboard import router as whatsapp_dashboard_router
from app.routers.whatsapp_alerts import router as whatsapp_alerts_router
from app.routers.public_api import router as public_api_admin_router, public_router as public_api_v1_router

# Import RAG router separately — optional, won't crash if AI deps missing
try:
    from app.routers import rag_router as _rag_router
    _RAG_AVAILABLE = True
except ImportError:
    _rag_router = None
    _RAG_AVAILABLE = False
    logging.warning("⚠️  RAG router not loaded (OpenAI dependency missing)")

# Validate configuration on startup
Config.validate()

# Global variables
ENVIRONMENT = Config.ENVIRONMENT
redis_client = None

# ============ FASTAPI APP INITIALIZATION ============

app = FastAPI(
    title="Navrang Jewellers API",
    description="Business Management System for Jewellery Operations - Phase 2 Modular Architecture",
    version="2.0.0",
    docs_url=None if ENVIRONMENT == "production" else "/api/docs",
    redoc_url=None if ENVIRONMENT == "production" else "/api/redoc",
    openapi_url=None if ENVIRONMENT == "production" else "/api/openapi.json",
)

cors_origins = Config.CORS_ORIGINS

if not cors_origins:
    raise ValueError("❌ CRITICAL: CORS_ORIGINS must be configured")

ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
ALLOWED_HEADERS = [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
    "Access-Control-Request-Method",
    "Access-Control-Request-Headers",
    "X-Request-ID",
    "X-Firm-Token",
    "X-Stock-Report-Token",
    "Idempotency-Key",
    "X-API-Key",
]

# ============ IE1 FIRM ACCESS MIDDLEWARE ============

class IE1FirmAccessMiddleware(BaseHTTPMiddleware):
    """
    Backend gate for IE1 (second firm) data access.

    Any request that carries ?firm_id=IE1 (in the query string) must include a
    short-lived server-issued X-Firm-Token. The IE1 passcode hash is never a
    bearer credential and never reaches the browser bundle.

    NJ requests (or requests with no firm_id param) are unaffected.
    Public / delivery paths are exempt because they have no firm_id concept.
    """
    EXEMPT_PREFIXES = ("/api/delivery/", "/api/auth/", "/health")

    async def dispatch(self, request, call_next):
        # Always pass OPTIONS preflight requests through so CORS middleware
        # can respond with the correct headers before the browser retries.
        if request.method == "OPTIONS":
            return await call_next(request)
        # Only inspect requests that explicitly ask for IE1 data. BOTH (the
        # combined NJ+IE1 view) reads IE1 data too, so it needs the same token.
        # Strip first: several routes normalise firm_id with str.strip(), and a
        # padded value (?firm_id=%20IE1) would otherwise reach the handler
        # without ever clearing this gate.
        firm_id = (request.query_params.get("firm_id", "NJ") or "NJ").strip()
        if firm_id in ("IE1", "BOTH"):
            path = request.url.path
            if not any(path.startswith(p) for p in self.EXEMPT_PREFIXES):
                # The header is used by API calls; query parameters preserve the
                # print/window.open flow where custom headers are unavailable.
                token = (request.headers.get("X-Firm-Token", "") or request.query_params.get("firm_token", "")).strip()
                if not token:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "IE1 access denied: missing firm token."},
                    )
                try:
                    payload = decode_token(token)
                    access_payload = decode_token(request.cookies.get("access_token", ""))
                    if (
                        payload.get("type") != "firm_access"
                        or payload.get("firm_id") != "IE1"
                        or payload.get("firm_username") != access_payload.get("sub")
                    ):
                        raise ValueError("wrong firm token")
                except Exception:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "IE1 access denied: invalid or expired firm token."},
                    )
        return await call_next(request)


# ============ CSRF MIDDLEWARE ============

class CSRFMiddleware(BaseHTTPMiddleware):
    """
    CSRF protection via custom header check.
    Only enforces for authenticated (cookie-bearing) mutating requests.
    Public endpoints (no auth cookie) are unaffected.
    """
    MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
    # Login/WebAuthn bootstrap before an authenticated session exists. Public
    # token endpoints need no exemption because CSRF checks only run when the
    # access_token cookie is present.
    EXEMPT_PATHS = {"/api/auth/login", "/api/auth/webauthn"}

    async def dispatch(self, request, call_next):
        if request.method in self.MUTATING_METHODS:
            # Only check if request has an auth cookie (i.e., it's an authenticated request)
            if request.cookies.get("access_token"):
                path = request.url.path
                # Skip exempt paths (public endpoints called with cookies)
                is_exempt = any(path.startswith(p) for p in self.EXEMPT_PATHS)
                if not is_exempt:
                    if request.headers.get("X-Requested-With") != "XMLHttpRequest":
                        return JSONResponse(
                            status_code=403,
                            content={"detail": "CSRF validation failed. Missing X-Requested-With header."}
                        )
        return await call_next(request)

# ============ SIMPLE RATE LIMIT MIDDLEWARE ============

class SimpleRateLimitMiddleware(BaseHTTPMiddleware):
    """Lightweight in-memory IP rate limiter to prevent abuse."""

    def __init__(self, app, limit: int = 600, window_seconds: int = 60):
        super().__init__(app)
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, list[float]] = {}
        self._last_sweep = 0.0

    def _sweep_stale(self, now: float) -> None:
        """Evict IP keys whose hit windows have fully expired.

        Without this, _hits grows forever (one key per visitor IP ever seen),
        because dispatch only prunes timestamps for the IP being requested.
        Runs at most once per window so the O(n) scan stays amortized O(1)
        per request.
        """
        if now - self._last_sweep < self.window:
            return
        self._last_sweep = now
        stale = [
            ip for ip, hits in self._hits.items()
            if not hits or now - hits[-1] >= self.window
        ]
        for ip in stale:
            del self._hits[ip]

    async def dispatch(self, request, call_next):
        client_ip = request.client.host if request.client else "unknown"
        now = time.time()
        self._sweep_stale(now)
        hits = self._hits.get(client_ip, [])
        hits = [t for t in hits if now - t < self.window]
        if len(hits) >= self.limit:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Try again later."},
            )
        hits.append(now)
        self._hits[client_ip] = hits
        return await call_next(request)


# Middleware stack — Starlette adds these inside-out, so the LAST add_middleware
# call becomes the outermost layer (first to see requests, last to see responses).
# CORS must be outermost so it adds headers to ALL responses, including early-return
# 403s from IE1FirmAccessMiddleware and CSRFMiddleware.
# GZipMiddleware is added FIRST (innermost, closest to the route) so it compresses
# the large JSON list payloads (invoices/customers/orders/ledger) before the outer
# layers pass them through — major mobile speed win on the shared VPS. minimum_size
# avoids wasting CPU compressing tiny responses.
from fastapi.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=512)
app.add_middleware(SimpleRateLimitMiddleware, limit=600, window_seconds=60)
app.add_middleware(RequestIDMiddleware)
app.add_middleware(AuthenticationMiddleware)
app.add_middleware(IE1FirmAccessMiddleware)
app.add_middleware(CSRFMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=ALLOWED_METHODS,
    allow_headers=ALLOWED_HEADERS,
    expose_headers=["X-Request-ID", "Content-Disposition"]
)
logging.info(f"✅ CORS enabled for origins: {cors_origins}")

# ============ GLOBAL EXCEPTION HANDLER ============

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """
    Sanitize Pydantic validation errors to prevent information disclosure.
    In production: returns generic field error messages without Pydantic version URLs or raw input values.
    In development: returns full error details for debugging.
    """
    if ENVIRONMENT == 'production':
        # Log the actual error so we can see it in docker logs
        logging.error(f"422 ValidationError on {request.method} {request.url.path}: {exc.errors()}")
        # Sanitize: only show which fields failed, not raw values or Pydantic internals
        safe_errors = []
        for error in exc.errors():
            safe_errors.append({
                "loc": error.get("loc", []),
                "msg": error.get("msg", "Invalid input"),
                "type": error.get("type", "value_error"),
            })
        return JSONResponse(
            status_code=422,
            content={"detail": safe_errors},
        )
    else:
        # Development: return full Pydantic errors for debugging
        return JSONResponse(
            status_code=422,
            content={"detail": exc.errors()},
        )

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """
    Global exception handler to catch unhandled exceptions and return a generic error message.
    Logs the full stack trace for debugging purposes.
    """
    logging.error(f"Unhandled exception: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error"},
    )

# ============ RATE LIMITING SETUP ============

# 🔒 RATE LIMITING: Prevents DoS and brute force attacks
# Global rate limit: 1000 requests per minute per IP
# Individual endpoints can have stricter limits

# Redis is recommended for production (supports multiple server instances)
# Falls back to in-memory for single-server deployments (acceptable for low traffic)

# 🔒 RATE LIMITING: prevents DoS and brute force attacks.
# Sep 21 review #2: the limiter previously had NO endpoint decorators, so
# docstring-claimed limits (login 5/min, verify-firm 3/min) were never enforced.
# Sensitive endpoints import this same shared instance and decorate themselves;
# SlowAPIMiddleware enforces per-endpoint limits on decorated routes.
from app.utils.rate_limiter import limiter as shared_limiter, rate_limit_exceeded_handler

redis_url = Config.REDIS_URL
if redis_url:
    logging.info(f"✅ Rate limiter: Using Redis storage ({redis_url[:20]}...)")
else:
    if Config.ENVIRONMENT.lower() == 'production':
        logging.info("⚠️ Rate limiter: Using in-memory storage (acceptable for single-server deployment)")
        logging.info("💡 Tip: Add REDIS_URL for distributed rate limiting across multiple instances")
    else:
        logging.info("Rate limiter: Using in-memory storage (development mode)")

limiter = shared_limiter
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)
logging.info("✅ Rate limiter active: login 5/min, verify-firm 3/min, webauthn 5-10/min, default 600/min (Redis-backed when REDIS_URL set)")

# ============ INCLUDE ALL ROUTERS ============

# Core routes (root, health check) - no prefix
app.include_router(core_router)

# All API routes with /api prefix
app.include_router(auth_router, prefix="/api")
app.include_router(users_router, prefix="/api")
app.include_router(approvals_router, prefix="/api")
app.include_router(modules_router, prefix="/api")
app.include_router(family_rollups_router, prefix="/api")
app.include_router(customer_bulk_router, prefix="/api")
app.include_router(customer_merge_history_router, prefix="/api")
app.include_router(customer_address_queue_router, prefix="/api")
app.include_router(customer_mailing_router, prefix="/api")
app.include_router(customers_router, prefix="/api")
# Include after customers_router so /customers/families/suggestions and the
# other exact family routes win before the /{family_id} detail route.
app.include_router(customer_household_router, prefix="/api")
app.include_router(customer_segments_router, prefix="/api")
app.include_router(customer_crm_router, prefix="/api")
app.include_router(ai_safety_router, prefix="/api")
app.include_router(installments_router, prefix="/api")
app.include_router(debits_router, prefix="/api")
app.include_router(reminders_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(push_router, prefix="/api")
app.include_router(suppliers_router, prefix="/api")
app.include_router(files_router, prefix="/api")
app.include_router(jewellery_router, prefix="/api")
app.include_router(settlements_router, prefix="/api")
app.include_router(supplier_returns_router, prefix="/api")  # Supplier returns
app.include_router(ledger_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
# 🎯 NEW PHASE IMPLEMENTATIONS
app.include_router(health_router, prefix="/api")
app.include_router(perf_latency_router, prefix="/api")
app.include_router(exports_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
app.include_router(purge_router, prefix="/api")
app.include_router(supplier_purge_router, prefix="/api")

# 📦 ORDER MANAGEMENT SYSTEM
app.include_router(gold_rates_router, prefix="/api")
app.include_router(radhika_market_router, prefix="/api")  # Radhika market data
app.include_router(orders_router, prefix="/api")
app.include_router(order_templates_router, prefix="/api")  # Phase 16: Order Templates
app.include_router(inventory_router, prefix="/api")  # Phase 17: Inventory Integration
app.include_router(customer_portal_router, prefix="/api")  # Phase 18: Customer Portal

# 🤖 AI SERVICES (Phase 13 & 14)
app.include_router(ai_router, prefix="/api")

# 🔐 WEBAUTHN (Biometric Login)
app.include_router(webauthn_router, prefix="/api")

# 📦 DELIVERY TRACKING (QR Code) - All routes start with /api/delivery/
app.include_router(delivery_router)

# 🔒 SESSION MANAGEMENT
app.include_router(sessions_router, prefix="/api")

# 📦 KARAT ERP - STOCK MODULE
app.include_router(stock_router, prefix="/api")
app.include_router(stock_report_router, prefix="/api")
app.include_router(stock_gallery_router, prefix="/api")
app.include_router(hallmark_dispatch_router, prefix="/api")
app.include_router(stock_tally_router, prefix="/api")
app.include_router(stock_import_router, prefix="/api")

# 💰 CASH FLOW MODULE
app.include_router(cash_flow_router, prefix="/api")

# 🛒 BILLING & POS
app.include_router(billing_router, prefix="/api")
app.include_router(cashfree_payments_router, prefix="/api")

# 🤖 AI AGENT (OpenClaw)
app.include_router(ai_agent_router, prefix="/api/ai-agent")

# 💵 ADVANCE PAYMENTS
app.include_router(advance_router, prefix="/api")
app.include_router(gold_purchase_router, prefix="/api")
app.include_router(einvoice_router, prefix="/api")
app.include_router(jewellery_cards_router, prefix="/api")
app.include_router(aisensy_webhook_router, prefix="/api")
app.include_router(whatsapp_meta_router, prefix="/api")
app.include_router(whatsapp_templates_router, prefix="/api")
app.include_router(whatsapp_campaigns_router, prefix="/api")
app.include_router(whatsapp_inbox_router, prefix="/api")
app.include_router(whatsapp_insights_router, prefix="/api")
app.include_router(whatsapp_segments_router, prefix="/api")
app.include_router(whatsapp_automations_router, prefix="/api")
app.include_router(whatsapp_contacts_router, prefix="/api")
app.include_router(whatsapp_flows_router, prefix="/api")
app.include_router(whatsapp_conversations_router, prefix="/api")
app.include_router(whatsapp_pipelines_router, prefix="/api")
app.include_router(whatsapp_dashboard_router, prefix="/api")
app.include_router(whatsapp_alerts_router, prefix="/api")
app.include_router(public_api_admin_router, prefix="/api")
app.include_router(public_api_v1_router)

# 📦 DIGITAL DELIVERY CHALLAN (CGST Rule 55)
app.include_router(challan_router, prefix="/api")

# 📦 BRING BACK CHALLAN (Jewelry from Supplier to Navrang)
app.include_router(bring_back_challan_router, prefix="/api")

# ⚙️ APP SETTINGS
app.include_router(settings_router, prefix="/api")
app.include_router(insights_router, prefix="/api")

# 🤖 WACRM MEDIA — vision + voice for the WhatsApp bot. Shared-secret auth
# is checked inside each route (see routers/wacrm_media.py).
app.include_router(wacrm_media_router, prefix="/api")

# 🛰️ ZAVERI BAZAAR MIRROR — read-only views over the isolated mirror DB
app.include_router(zb_catalog_router, prefix="/api", tags=["Zaveri Bazaar Mirror"])

# 🖼️ R2 IMAGE GALLERY (read-only, presigned URLs, firm-scoped)
app.include_router(r2_images_router, prefix="/api/r2", tags=["R2 Images"])

# 🏅 HUID MANAGER
app.include_router(huid_router, prefix="/api/huid-entries", tags=["HUID"])

# 💳 API credits — admin-only, read-only, no background polling
app.include_router(api_credits_router, prefix="/api")

# 📈 Angel One — multi-account SmartAPI monitor (admin-only, read-only)
app.include_router(angel_one_router, prefix="/api", tags=["Angel One Monitor"])
app.include_router(angel_trade_router, prefix="/api", tags=["Family Trade Portal"])

# 🖥️ System Ops Portal — real server/backup telemetry for admins (Issue 1+6 fix)
app.include_router(system_ops_router, prefix="/api/system-ops", tags=["System Ops"])

# 🔍 RAG — AI natural-language search (admin-only, read-only)
if _RAG_AVAILABLE and _rag_router is not None:
    app.include_router(_rag_router, prefix="/api")
    logging.info("✅ RAG search router loaded")

logging.info("✅ All API endpoints loaded across 36 routers (Billing, Advances, AI, WebAuthn, Delivery, Sessions, Challan)")

# P1 FIX: Add security headers middleware
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Add security headers to all responses without masking app failures."""
    try:
        response = await call_next(request)
    except RuntimeError as exc:
        # Starlette can raise this when a browser disconnects before a response
        # exists. It is not an application failure and cannot be delivered back.
        if str(exc) != "No response returned.":
            raise
        logging.info("Client disconnected before response was available")
        return JSONResponse(status_code=499, content={"detail": "Client closed request"})

    # HSTS (HTTP Strict Transport Security) - Enforce HTTPS in production
    if ENVIRONMENT == 'production':
        # max-age=31536000 = 1 year, includeSubDomains applies to all subdomains
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"

    # Other security headers
    response.headers["X-Content-Type-Options"] = "nosniff"  # Prevent MIME type sniffing
    response.headers["X-Frame-Options"] = "DENY"  # Prevent clickjacking
    response.headers["X-XSS-Protection"] = "1; mode=block"  # XSS protection (legacy browsers)
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"  # Control referrer info
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"  # Disable sensitive APIs

    # Content Security Policy — connect-src is env-driven via Config.CSP_CONNECT_DOMAINS
    # 🔒 SECURITY FIX: Removed 'unsafe-eval' - prevents arbitrary code execution via eval()
    # Modern React doesn't require unsafe-eval. This closes an XSS attack vector.
    # To add domains: set CSP_CONNECT_DOMAINS="https://nj.zexus.co https://api.nj.zexus.co" in .env
    from app.config import Config as _Cfg
    _csp_connect = _Cfg.CSP_CONNECT_DOMAINS
    response.headers["Content-Security-Policy"] = (
        f"default-src 'self'; "
        f"img-src 'self' data: blob: https:; "
        f"script-src 'self' 'unsafe-inline'; "
        f"style-src 'self' 'unsafe-inline'; "
        f"connect-src 'self' {_csp_connect};"
    )

    return response


# ============ REAL CLIENT IP (audit #1) ============
# Registered LAST so it is the OUTERMOST middleware (Starlette prepends each
# add_middleware, and SlowAPIMiddleware + add_security_headers above are added
# after CORS). Port 8000 is only reachable via host nginx, which connects from
# a private docker-bridge peer and sets X-Real-IP to the true visitor. The
# middleware rewrites scope['client'] before ANY inner layer runs, so slowapi
# get_remote_address, SimpleRateLimitMiddleware, and session/audit logging all
# see the real visitor IP with zero per-router edits. Headers from public
# peers are never trusted. See app/middleware/real_ip.py.

# ============ PER-ROUTE LATENCY METRICS (Step 4) ============
# Registered just inside RealIPMiddleware (which must stay outermost per
# test_real_ip_middleware_is_outermost), so it measures every layer below
# RealIP: rate limit, CORS, CSRF, auth, gzip and the route itself. Labels use
# route templates (never raw URLs), so memory is bounded. Drained every 5 min
# to Mongo by _latency_rollup_loop below. Read at GET /api/perf/latency.
app.add_middleware(LatencyMetricsMiddleware)
app.add_middleware(RealIPMiddleware)

# ============ BACKGROUND JOBS ============

_latency_rollup_task = None


async def _latency_rollup_loop(interval_seconds: int = 300):
    """Flush the in-memory latency histogram to Mongo every 5 minutes."""
    from app import database as _database
    from app.services.latency_rollups import flush_latency_rollups

    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await flush_latency_rollups(_database.db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logging.warning("Latency rollup flush failed: %s", exc)




# ============ STARTUP/SHUTDOWN EVENTS ============

async def _verify_mongodb_replica_set():
    """
    Verify MongoDB is configured as a replica set.
    MongoDB transactions require replica set configuration.
    This check runs on startup to warn early if transactions won't work.
    """
    from app.database import client

    try:
        # Run rs.status() to check if this is a replica set
        result = await client.admin.command('replSetGetStatus', check=False)

        # If we got here, it's a replica set
        replica_set_name = result.get('set', 'unknown')
        logging.info(f"✅ MongoDB is configured as replica set: '{replica_set_name}'")
        logging.info("✅ MongoDB transactions are enabled and will work correctly")

        return True

    except Exception as e:
        error_msg = str(e).lower()

        # Check if error indicates "not running with --replSet"
        if any(code in error_msg for code in ['not running with --replset', 'no replset', 'not a replica set', 'not master']):
            logging.critical("=" * 80)
            logging.critical("⚠️  MongoDB is NOT configured as a replica set!")
            logging.critical("⚠️  MongoDB transactions will FAIL silently!")
            logging.critical("⚠️  To enable transactions, configure MongoDB as a replica set:")
            logging.critical("      1. For development: mongod --replSet rs0 --port 27017")
            logging.critical("      2. Then run: rs.initiate()")
            logging.critical("      3. For production: Use MongoDB Atlas (automatic replica set)")
            logging.critical("=" * 80)
            return False
        else:
            # Some other error - log but don't crash
            logging.warning(f"⚠️  Could not verify replica set status: {e}")
            logging.warning("⚠️  Continuing startup, but transactions may not work properly")
            return False


@app.on_event("startup")
async def startup_event():
    """Initialize database, Redis, scheduler, and default users"""
    global redis_client

    logging.info("=" * 80)
    logging.info("🚀 Starting Navrang Jewellers API - Phase 2 Modular Architecture")
    logging.info("=" * 80)

    # Connect to MongoDB
    await connect_to_mongodb()

    # ZB mirror (isolated DB; fail-soft when disabled/unavailable)
    from app import zb_mirror
    await zb_mirror.connect_to_zb_mirror()

    # 🚨 CRITICAL: Verify replica set configuration for transactions
    await _verify_mongodb_replica_set()

    # Create database indexes for performance
    from app.database import create_database_indexes, init_default_users
    await create_database_indexes()

    # Initialize default users
    await init_default_users()

    # Connect to Redis
    redis_client = await connect_redis()

    # Scheduler intentionally disabled in API process. Run standalone worker.

    # 🔍 RAG: Trigger initial embedding index in background (no-op if already indexed)
    if _RAG_AVAILABLE and Config.RAG_ENABLED and Config.OPENAI_API_KEY:
        import asyncio as _asyncio
        from app.services.rag_service import run_initial_index
        _asyncio.create_task(run_initial_index())
        logging.info("✅ RAG initial index task queued")
    else:
        logging.info("ℹ️  RAG: skipped (RAG_ENABLED=false or OPENAI_API_KEY not set)")

    # Per-route latency rollups: flush every 5 minutes (Step 4)
    global _latency_rollup_task
    if _latency_rollup_task is None or _latency_rollup_task.done():
        _latency_rollup_task = asyncio.create_task(_latency_rollup_loop())
        logging.info("✅ Latency rollup task started (flush every 300s)")

    logging.info("=" * 80)
    logging.info("✅ Server startup complete - Ready to accept requests")
    logging.info("=" * 80)

@app.on_event("shutdown")
async def shutdown_event():
    """Clean up resources on shutdown"""
    logging.info("🛑 Shutting down Navrang Jewellers API...")

    # Stop the latency rollup loop
    global _latency_rollup_task
    if _latency_rollup_task is not None and not _latency_rollup_task.done():
        _latency_rollup_task.cancel()
        try:
            await _latency_rollup_task
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logging.warning("Latency rollup task ended with error: %s", exc)

    # Close Redis connection
    await close_redis()

    # Close MongoDB connection
    await close_mongodb_connection()

    # Close ZB mirror connection
    from app import zb_mirror
    await zb_mirror.close_zb_mirror()

    logging.info("✅ Server shutdown complete")

# ============ SERVER INFO ============

@app.get("/api/server-info", dependencies=[Depends(require_role([UserRole.ADMIN]))])
async def server_info():
    """Get server information (Admin only)"""
    return {
        "name": "Navrang Jewellers API",
        "version": "2.0.0",
        "architecture": "Phase 2 - Modular",
        "routers": 15,
        "endpoints": 74,
        "environment": ENVIRONMENT,
        "features": {
            "authentication": "JWT with httpOnly cookies",
            "rate_limiting": "SlowAPI (1000/min global)",
            "caching": "Redis",
            "file_storage": "Cloudflare R2",
            "notifications": "OneSignal",
            "error_monitoring": "Sentry" if Config.SENTRY_DSN else None,
            "audit_logging": "Enabled",
            "database_indexes": "Automatic on startup"
        }
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "server:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8000)),
        reload=True if ENVIRONMENT == "development" else False,
        log_level="info"
    )
