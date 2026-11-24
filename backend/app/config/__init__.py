"""
Configuration and Environment Variables

Centralizes all configuration management for the application.
Validates environment variables and provides typed configuration objects.
"""

import os
import logging
from pathlib import Path
from typing import Optional
import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration
from dotenv import load_dotenv

# Load environment variables
ROOT_DIR = Path(__file__).parent.parent.parent
load_dotenv(ROOT_DIR / '.env')


class Config:
    """Application configuration"""

    _loaded_env: Optional[dict] = None

    @classmethod
    def _env(cls) -> dict:
        if cls._loaded_env is None:
            cls._loaded_env = dict(os.environ)
        return cls._loaded_env

    @classmethod
    def reset_cache(cls) -> None:
        cls._loaded_env = None

    @classmethod
    def _get(cls, key: str, default: Optional[str] = None) -> Optional[str]:
        value = cls._env().get(key)
        if value is None or value == "":
            return default
        return value

    @classmethod
    def _get_bool(cls, key: str, default: bool = False) -> bool:
        raw = cls._get(key)
        if raw is None:
            return default
        return raw.lower() in {"true", "1", "yes"}

    @classmethod
    def _get_list(cls, key: str, default: Optional[list] = None) -> list:
        raw = cls._get(key)
        if raw is None:
            return default or []
        return [item.strip() for item in raw.split(',') if item.strip()]

    # ============ DATABASE ============
    MONGO_URL: str = os.getenv('MONGO_URL', 'mongodb://localhost:27017')
    DB_NAME: str = os.getenv('DB_NAME', 'navrang_db')

    # ============ ZAVERI BAZAAR MIRROR (isolated) ============
    # Zaveri Bazaar data lives only in this separate database. It never shares
    # storage with production collections (owner decision, 2026-11-21).
    ZB_MIRROR_ENABLED: bool = os.getenv('ZB_MIRROR_ENABLED', 'false').lower() in ('true', '1', 'yes')
    ZB_MIRROR_DB_NAME: str = os.getenv('ZB_MIRROR_DB_NAME', 'navrang_zb_mirror')
    # Optional separate MongoDB URL/credentials for the mirror DB. When empty,
    # the mirror reuses MONGO_URL on the same host with ZB_MIRROR_DB_NAME.
    ZB_MIRROR_MONGO_URL: Optional[str] = os.getenv('ZB_MIRROR_MONGO_URL') or None
    ZB_API_BASE_URL: str = os.getenv('ZB_API_BASE_URL', 'https://api.zaveribazaar.co.in/api')
    # Navrang's own Zaveri Bazaar account (retailer firm login).
    ZB_PHONE: str = os.getenv('ZB_PHONE', '')
    ZB_SYNC_INTERVAL_MINUTES: int = int(os.getenv('ZB_SYNC_INTERVAL_MINUTES', '15'))

    # ============ REDIS CACHING ============
    REDIS_URL: Optional[str] = os.getenv('REDIS_URL') or None  # Optional - caching disabled if not set
    REDIS_PASSWORD: Optional[str] = os.getenv('REDIS_PASSWORD') or None
    CACHE_TTL: int = int(os.getenv('CACHE_TTL', '300'))

    # ============ JWT AUTHENTICATION ============
    # P0 FIX: NO DEFAULT VALUE - must be explicitly set in environment
    JWT_SECRET_KEY: str = os.getenv('JWT_SECRET_KEY', '__REQUIRE_EXPLICIT_VALUE__')
    JWT_ALGORITHM: str = os.getenv('JWT_ALGORITHM', 'HS256')
    
    # SECURITY: JWT Algorithm Whitelist - only allow HMAC algorithms (not 'none' or asymmetric)
    ALLOWED_JWT_ALGORITHMS = ["HS256", "HS384", "HS512"]
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv('ACCESS_TOKEN_EXPIRE_MINUTES', '480'))

    # Separate Fernet key for stock-gallery share tokens. Must NOT be derived from JWT secret.
    GALLERY_ENCRYPTION_KEY: str = os.getenv('GALLERY_ENCRYPTION_KEY', '')

    # ============ BIS HUID LIVE VERIFICATION ============
    # Public BIS Care app credentials are the built-in defaults in
    # app/services/bis_huid_service.py; set these only if BIS issues
    # dedicated API credentials for the ERP.
    BIS_API_EMAIL: str = os.getenv('BIS_API_EMAIL', '')
    BIS_API_PASSWORD: str = os.getenv('BIS_API_PASSWORD', '')

    # ============ BIS MANAK JEWELLER PORTAL (delivery-voucher weights) ============
    # Portal login credentials are stored encrypted in Mongo (bis_portal_settings);
    # these env vars are only a fallback when no settings doc exists.
    # BIS_PORTAL_SECRET seeds the Fernet key for the stored portal password.
    # When empty, the key is derived from JWT_SECRET_KEY instead (documented
    # fallback in app/services/bis_portal_service.py). Never reuses the gallery key.
    BIS_PORTAL_SECRET: str = os.getenv('BIS_PORTAL_SECRET', '')
    BIS_PORTAL_USERNAME: str = os.getenv('BIS_PORTAL_USERNAME', '')
    BIS_PORTAL_PASSWORD: str = os.getenv('BIS_PORTAL_PASSWORD', '')
    BIS_PORTAL_CML_NO: str = os.getenv('BIS_PORTAL_CML_NO', '7817084')
    BIS_PORTAL_OUTLET_ID: str = os.getenv('BIS_PORTAL_OUTLET_ID', '9703')

    # ============ ANGEL ONE (SmartAPI) MULTI-ACCOUNT MONITOR ============
    # Accounts (client code, api_key, PIN, TOTP seed) are stored encrypted in
    # Mongo (angel_one_accounts). ANGEL_ONE_SECRET seeds that Fernet key; when
    # empty it derives from JWT_SECRET_KEY (documented fallback in
    # app/services/angel_one_service.py). Never reuses gallery or BIS keys.
    ANGEL_ONE_SECRET: str = os.getenv('ANGEL_ONE_SECRET', '')

    # ============ CLOUDFLARE R2 STORAGE ============
    R2_ACCOUNT_ID: str = os.getenv('R2_ACCOUNT_ID', '')
    R2_ACCESS_KEY_ID: str = os.getenv('R2_ACCESS_KEY_ID', '')
    R2_SECRET_ACCESS_KEY: str = os.getenv('R2_SECRET_ACCESS_KEY', '')
    R2_BUCKET_NAME: str = os.getenv('R2_BUCKET_NAME', '')
    R2_PUBLIC_URL: str = os.getenv('R2_PUBLIC_URL', '')

    # ============ VOUCHER AUTO-DELETION ============
    # Voucher PDFs are auto-deleted after this many hours (72-98 range recommended)
    # Default: 84 hours (3.5 days) - allows time for admin approval while keeping storage low
    VOUCHER_RETENTION_HOURS: int = int(os.getenv('VOUCHER_RETENTION_HOURS', '84'))

    # ============ VOUCHER POLICY (owner exemption) ============
    # This user may create jewellery entries WITHOUT uploading a voucher.
    # Everyone else must attach at least one voucher image. Change via env var.
    OWNER_USERNAME: str = os.getenv('OWNER_USERNAME', 'vrajanandpara')

    # ============ ONESIGNAL PUSH NOTIFICATIONS ============
    ONESIGNAL_APP_ID: Optional[str] = os.getenv('ONESIGNAL_APP_ID')
    ONESIGNAL_REST_API_KEY: Optional[str] = os.getenv('ONESIGNAL_REST_API_KEY')
    ONESIGNAL_ENABLED: bool = False  # Will be determined during validation

    # ============ WEB PUSH (VAPID) — self-hosted PWA push ============
    # If keys are unset, web push is simply disabled (all send calls no-op).
    VAPID_PUBLIC_KEY: Optional[str] = os.getenv('VAPID_PUBLIC_KEY')
    VAPID_PRIVATE_KEY: Optional[str] = os.getenv('VAPID_PRIVATE_KEY')
    VAPID_SUBJECT: str = os.getenv('VAPID_SUBJECT', 'mailto:vraj@strixlab.ai')

    # ============ ERROR MONITORING ============
    SENTRY_DSN: Optional[str] = os.getenv('SENTRY_DSN')
    ENVIRONMENT: str = os.getenv('ENVIRONMENT', 'production')
    SENTRY_RELEASE: Optional[str] = os.getenv('SENTRY_RELEASE')

    # ============ CORS & SECURITY ============
    CORS_ORIGINS: list = [item.strip() for item in os.getenv('CORS_ORIGINS', 'http://localhost:3000,https://nj.zexus.co,https://api.nj.zexus.co,https://trade.zexus.co,https://navrangjewellers.co.in,https://www.navrangjewellers.co.in').split(',') if item.strip()]
    COOKIE_DOMAIN: Optional[str] = os.getenv('COOKIE_DOMAIN')
    SCHEDULER_MODE: str = os.getenv('SCHEDULER_MODE', 'external')
    # CSP connect-src domains — space-separated list of API origins allowed in browser
    # Default covers both the main app and the API subdomain
    CSP_CONNECT_DOMAINS: str = os.getenv('CSP_CONNECT_DOMAINS', 'https://nj.zexus.co https://api.nj.zexus.co')

    # ============ WEBAUTHN (BIOMETRIC LOGIN) ============
    WEBAUTHN_RP_ID: str = os.getenv('WEBAUTHN_RP_ID', 'localhost')
    WEBAUTHN_RP_NAME: str = os.getenv('WEBAUTHN_RP_NAME', 'Navrang Jewellers')
    WEBAUTHN_ORIGIN: str = os.getenv('WEBAUTHN_ORIGIN', 'http://localhost:3000')

    # ============ DELIVERY TRACKING ============
    DELIVERY_BASE_URL: str = os.getenv('DELIVERY_BASE_URL', 'https://nj.zexus.co')

    # ============ CLOUDFLARE TURNSTILE (public portal CAPTCHA) ============
    # Optional. When TURNSTILE_SECRET_KEY is set, /api/customer-portal/track
    # requires a valid turnstile_token (fail closed). When unset, the endpoint
    # falls back to a strict per-IP rate limit instead. TURNSTILE_SITE_KEY is
    # public and served to the frontend via GET /api/customer-portal/config.
    TURNSTILE_SECRET_KEY: Optional[str] = os.getenv('TURNSTILE_SECRET_KEY') or None
    TURNSTILE_SITE_KEY: Optional[str] = os.getenv('TURNSTILE_SITE_KEY') or None

    # ============ ALTCHA (self-hosted proof-of-work CAPTCHA) ============
    # Preferred over Turnstile: no external service, MIT library, AI-resistant
    # (bots pay a CPU cost per request instead of solving a visual puzzle).
    # When ALTCHA_HMAC_SECRET is set, /api/customer-portal/track requires a
    # valid altcha_payload (fail closed). When unset, the strict per-IP rate
    # limit remains the only gate. Generate: openssl rand -hex 32
    ALTCHA_HMAC_SECRET: Optional[str] = os.getenv('ALTCHA_HMAC_SECRET') or None
    # PBKDF2 iterations the client must search through (~0.5-2s in a browser
    # worker at 50000). Raise to make bulk abuse more expensive.
    ALTCHA_COST: int = int(os.getenv('ALTCHA_COST', '50000'))
    # Challenge lifetime; solved payloads are also single-use (replay store).
    ALTCHA_TTL_SECONDS: int = int(os.getenv('ALTCHA_TTL_SECONDS', '300'))

    # ============ SECOND FIRM (IE1) ACCESS CONTROL ============
    # SHA-256 hash of the IE1 passcode. Backend compares X-Firm-Token header against this.
    # Set to empty string to disable IE1 access entirely.
    IE1_FIRM_HASH: str = os.getenv('IE1_FIRM_HASH', '')

    # ============ CASHFREE PAYMENTS (NJ FIRM ONLY) ============
    # Disabled by default so missing credentials never affect normal billing.
    CASHFREE_ENABLED: bool = os.getenv('CASHFREE_ENABLED', 'false').lower() in ('true', '1', 'yes')
    CASHFREE_ENV: str = os.getenv('CASHFREE_ENV', 'sandbox').lower()
    CASHFREE_CLIENT_ID: str = os.getenv('CASHFREE_CLIENT_ID', '')
    CASHFREE_CLIENT_SECRET: str = os.getenv('CASHFREE_CLIENT_SECRET', '')
    CASHFREE_API_VERSION: str = os.getenv('CASHFREE_API_VERSION', '2026-01-01')
    CASHFREE_PUBLIC_BASE_URL: str = os.getenv(
        'CASHFREE_PUBLIC_BASE_URL',
        'https://navrangjewellers.co.in',
    ).rstrip('/')
    CASHFREE_NOTIFY_URL: str = os.getenv(
        'CASHFREE_NOTIFY_URL',
        'https://api.nj.zexus.co/api/cashfree/webhooks',
    )
    CASHFREE_ALLOWED_PUBLIC_ORIGINS: list = [
        item.strip().rstrip('/')
        for item in os.getenv(
            'CASHFREE_ALLOWED_PUBLIC_ORIGINS',
            'https://navrangjewellers.co.in,https://www.navrangjewellers.co.in,http://localhost:3000',
        ).split(',')
        if item.strip()
    ]
    CASHFREE_WEBHOOK_TOLERANCE_SECONDS: int = int(
        os.getenv('CASHFREE_WEBHOOK_TOLERANCE_SECONDS', '300')
    )
    CASHFREE_ORDER_EXPIRY_MINUTES: int = int(
        os.getenv('CASHFREE_ORDER_EXPIRY_MINUTES', '30')
    )
    CASHFREE_PAYMENT_REQUEST_HOURS: int = int(
        os.getenv('CASHFREE_PAYMENT_REQUEST_HOURS', '168')
    )
    CASHFREE_PAYMENT_POSTING_ENABLED: bool = os.getenv(
        'CASHFREE_PAYMENT_POSTING_ENABLED', 'false'
    ).lower() in ('true', '1', 'yes')
    CASHFREE_REFUNDS_ENABLED: bool = os.getenv(
        'CASHFREE_REFUNDS_ENABLED', 'false'
    ).lower() in ('true', '1', 'yes')

    # ============ AISENSY WHATSAPP (payment link delivery) ============
    # All keys optional: without a key the send endpoint answers 503 with a
    # clear message and the UI falls back to the manual WhatsApp share sheet.
    AISENSY_ENABLED: bool = os.getenv('AISENSY_ENABLED', 'false').lower() in ('true', '1', 'yes')
    AISENSY_API_KEY: str = os.getenv('AISENSY_API_KEY', '')
    AISENSY_BASE_URL: str = os.getenv(
        'AISENSY_BASE_URL',
        'https://backend.aisensy.com/campaign/t1/api/v2',
    ).rstrip('/')
    # Name of the AiSensy API campaign backed by the approved utility template
    # for invoice payment links. Owner creates it during AiSensy onboarding.
    AISENSY_PAYMENT_LINK_CAMPAIGN: str = os.getenv(
        'AISENSY_PAYMENT_LINK_CAMPAIGN',
        'navrang_invoice_payment_link',
    )
    # API campaign backed by the approved reminder template:
    # params [customer name, amount, due date]. Empty = reminders keep using
    # the legacy WhatsApp provider.
    AISENSY_REMINDER_CAMPAIGN: str = os.getenv('AISENSY_REMINDER_CAMPAIGN', '')
    # API campaign for order updates: params [customer name, order number, short status].
    AISENSY_ORDER_CAMPAIGN: str = os.getenv('AISENSY_ORDER_CAMPAIGN', '')
    # Business name used in fallback in-app text and the log-safe audit trail.
    AISENSY_SENDER_NAME: str = os.getenv('AISENSY_SENDER_NAME', 'Navrang Jewellers')
    # Shared secret AiSensy must send with delivery webhooks. Empty = webhook off.
    AISENSY_WEBHOOK_SECRET: str = os.getenv('AISENSY_WEBHOOK_SECRET', '')
    # Google review request campaign: params [customer name]. Defaults are the two
    # live campaigns; override only if they are renamed in AiSensy.
    AISENSY_REVIEW_ENGLISH_CAMPAIGN: str = os.getenv(
        'AISENSY_REVIEW_ENGLISH_CAMPAIGN',
        'GOOGLE MAP REVIEWS ENGLISH',
    )
    AISENSY_REVIEW_GUJARATI_CAMPAIGN: str = os.getenv(
        'AISENSY_REVIEW_GUJARATI_CAMPAIGN',
        'GOOGLE MAP REVIEWS GUJARATI',
    )
    AISENSY_REVIEW_LINK: str = os.getenv(
        'AISENSY_REVIEW_LINK',
        'https://g.page/r/CchiW9Lj6uiqEAE/review',
    )

    # ============ WACRM REVIEW SENDER ============
    # The review button can move from AiSensy to WACRM without deleting the
    # old path. Keep REVIEW_SENDER=aisensy until the WACRM template test passes.
    REVIEW_SENDER: str = os.getenv('REVIEW_SENDER', 'aisensy').strip().lower()
    WACRM_API_URL: str = os.getenv('WACRM_API_URL', 'https://crm.strixlab.ai').rstrip('/')
    WACRM_API_KEY: str = os.getenv('WACRM_API_KEY', '')
    # Shared secret for the ERP -> WACRM invoice event endpoint. When unset,
    # finalisation simply skips the thank-you instead of failing.
    WACRM_EVENT_SECRET: str = os.getenv('WACRM_EVENT_SECRET', '')
    WACRM_REVIEW_TEMPLATE_GUJARATI: str = os.getenv(
        'WACRM_REVIEW_TEMPLATE_GUJARATI', 'googlereview_gujarati'
    )
    WACRM_REVIEW_LANGUAGE_GUJARATI: str = os.getenv(
        'WACRM_REVIEW_LANGUAGE_GUJARATI', 'gu'
    )
    WACRM_REVIEW_TEMPLATE_ENGLISH: str = os.getenv(
        'WACRM_REVIEW_TEMPLATE_ENGLISH', 'marketing_gujarati_21_10_2026_1671'
    )
    WACRM_REVIEW_LANGUAGE_ENGLISH: str = os.getenv(
        'WACRM_REVIEW_LANGUAGE_ENGLISH', 'gu'
    )

    # Payment received template. Utility, no document header.
    PAYMENT_NOTIFY_SENDER: str = os.getenv('PAYMENT_NOTIFY_SENDER', 'legacy').strip().lower()
    WACRM_PAYMENT_TEMPLATE: str = os.getenv(
        'WACRM_PAYMENT_TEMPLATE', 'money_credited_balance'
    )
    WACRM_PAYMENT_LANGUAGE: str = os.getenv('WACRM_PAYMENT_LANGUAGE', 'gu')

    # ============ META WHATSAPP CLOUD API (direct, optional) ============
    # AiSensy stays the sender for campaigns. This lane exists for what AiSensy
    # cannot do: webhooks (delivery truth), service messages inside the 24h
    # window, interactive buttons/lists, and account analytics. All inert until
    # META_ACCESS_TOKEN + META_PHONE_NUMBER_ID are both set.
    META_API_VERSION: str = os.getenv('META_API_VERSION', 'v26.0')
    META_ACCESS_TOKEN: str = os.getenv('META_ACCESS_TOKEN', '')
    META_PHONE_NUMBER_ID: str = os.getenv('META_PHONE_NUMBER_ID', '')
    META_BUSINESS_ACCOUNT_ID: str = os.getenv('META_BUSINESS_ACCOUNT_ID', '')
    META_APP_SECRET: str = os.getenv('META_APP_SECRET', '')
    META_GRAPH_URL: str = os.getenv('META_GRAPH_URL', 'https://graph.facebook.com')
    # Empty = the webhook runs without signature checks (dev only).
    META_WEBHOOK_VERIFY_TOKEN: str = os.getenv('META_WEBHOOK_VERIFY_TOKEN', '')
    # Days we may still free-form message a customer who already wrote to us.
    META_SERVICE_WINDOW_HOURS: int = int(os.getenv('META_SERVICE_WINDOW_HOURS', '24'))
    # Marketing templates must move to /marketing_messages before 13 Oct 2027.
    # OFF until the MM API terms are accepted in the App Dashboard, because
    # sending there first is rejected with error 131063.
    META_MM_API_ENABLED: bool = os.getenv('META_MM_API_ENABLED', 'false').lower() in ('true', '1', 'yes')
    CASHFREE_RELEASE_POLICY: str = os.getenv(
        'CASHFREE_RELEASE_POLICY', 'settled'
    ).strip().lower()
    CASHFREE_PAYMENT_METHODS: str = os.getenv(
        'CASHFREE_PAYMENT_METHODS', 'upi,nb,banktransfer'
    ).strip()
    CASHFREE_POSTABLE_PAYMENT_GROUPS: set = {
        item.strip().lower()
        for item in os.getenv(
            'CASHFREE_POSTABLE_PAYMENT_GROUPS',
            'upi,net_banking,bank_transfer',
        ).split(',')
        if item.strip()
    }

    # ============ RADHIKA LIVE GOLD RATES ============
    RADHIKA_RATE_URL: str = os.getenv(
        'RADHIKA_RATE_URL',
        'http://www.radhikalive.com/radhikasms/M1/Ajax/ViewInfo.aspx?username=94291598&Theme=WhiteBlue'
    )
    RADHIKA_RATE_TIMEOUT_SECONDS: float = float(os.getenv('RADHIKA_RATE_TIMEOUT_SECONDS', '15'))

    # ============ AI / RAG ============
    # OpenAI API key — used for RAG search answers and voice/vision AI.
    OPENAI_API_KEY: Optional[str] = os.getenv('OPENAI_API_KEY')
    # Custom OpenAI-compatible endpoints are disabled by default. This prevents a
    # stale proxy URL from silently receiving the production OpenAI API key.
    OPENAI_BASE_URL: Optional[str] = os.getenv('OPENAI_BASE_URL')
    OPENAI_COMPATIBLE_BASE_URL_ENABLED: bool = os.getenv(
        'OPENAI_COMPATIBLE_BASE_URL_ENABLED', 'false'
    ).lower() in ('true', '1', 'yes')
    OPENAI_RAG_FAST_MODEL: str = os.getenv('OPENAI_RAG_FAST_MODEL', 'gpt-5.5')
    OPENAI_RAG_MODEL: str = os.getenv('OPENAI_RAG_MODEL', 'gpt-5.5')
    # Set to false to disable RAG indexing/search even if keys are present.
    RAG_ENABLED: bool = os.getenv('RAG_ENABLED', 'true').lower() in ('true', '1', 'yes')
    # Cost controls: the deterministic retrieval path is the production default.
    # Helper model calls are opt-in because a single question can otherwise fan out.
    RAG_AUXILIARY_MODEL_CALLS_ENABLED: bool = os.getenv(
        'RAG_AUXILIARY_MODEL_CALLS_ENABLED', 'false'
    ).lower() in ('true', '1', 'yes')
    RAG_DYNAMIC_SUGGESTIONS_ENABLED: bool = os.getenv(
        'RAG_DYNAMIC_SUGGESTIONS_ENABLED', 'false'
    ).lower() in ('true', '1', 'yes')

    # ============ API CREDIT VIEWER ============
    # Read-only admin dashboard. This must never run a background poller and must
    # never call model/completion endpoints; it only proxies provider billing/list
    # endpoints on explicit admin refresh.
    API_CREDITS_ENABLED: bool = os.getenv(
        'API_CREDITS_ENABLED', 'true'
    ).lower() in ('true', '1', 'yes')
    API_CREDITS_API_KEY: Optional[str] = os.getenv('API_CREDITS_API_KEY') or OPENAI_API_KEY
    API_CREDITS_BASE_URL: Optional[str] = os.getenv('API_CREDITS_BASE_URL')
    API_CREDITS_USAGE_PATH: str = os.getenv('API_CREDITS_USAGE_PATH', '/dashboard/billing/usage')
    API_CREDITS_MODELS_PATH: str = os.getenv('API_CREDITS_MODELS_PATH', '/v1/models')
    API_CREDITS_TIMEOUT_SECONDS: float = float(os.getenv('API_CREDITS_TIMEOUT_SECONDS', '15'))
    # OpenAI.fans reports cents as provider units. These defaults reflect the
    # current $2,250 API-credit bundle bought for $127 cash. Override via env
    # if the provider changes this package or its accounting unit.
    API_CREDITS_PROVIDER_UNIT_USD: float = float(os.getenv('API_CREDITS_PROVIDER_UNIT_USD', '0.01'))
    API_CREDITS_PACKAGE_CREDIT_USD: float = float(os.getenv('API_CREDITS_PACKAGE_CREDIT_USD', '2250'))
    API_CREDITS_PACKAGE_CASH_USD: float = float(os.getenv('API_CREDITS_PACKAGE_CASH_USD', '127'))

    @classmethod
    def validate(cls):
        """Validate configuration and initialize external services"""

        # Validate JWT Secret
        if not cls.JWT_SECRET_KEY or cls.JWT_SECRET_KEY in ('', '__REQUIRE_EXPLICIT_VALUE__', 'fallback-secret-key'):
            raise ValueError(
                "❌ CRITICAL: JWT_SECRET_KEY must be set in environment variables. "
                "Generate with: openssl rand -hex 32"
            )

        if len(cls.JWT_SECRET_KEY) < 64:
            raise ValueError(
                f"❌ CRITICAL: JWT_SECRET_KEY is too weak ({len(cls.JWT_SECRET_KEY)} bytes). "
                f"Must be at least 64 characters (256 bits) for security. Generate with: openssl rand -hex 32"
            )

        # Validate JWT secret is hex-encoded (only 0-9, a-f allowed)
        if not all(c.lower() in '0123456789abcdef' for c in cls.JWT_SECRET_KEY):
            raise ValueError(
                "❌ CRITICAL: JWT_SECRET_KEY must be hex-encoded (only 0-9, a-f characters). "
                "Generate with: openssl rand -hex 32"
            )

        # Validate JWT secret entropy
        cls._validate_jwt_secret_entropy(cls.JWT_SECRET_KEY)
        
        # SECURITY: Validate JWT algorithm is whitelisted
        jwt_alg = cls.JWT_ALGORITHM
        if jwt_alg not in cls.ALLOWED_JWT_ALGORITHMS:
            raise ValueError(
                f"❌ CRITICAL: JWT_ALGORITHM '{jwt_alg}' is not allowed. "
                f"Must be one of: {', '.join(cls.ALLOWED_JWT_ALGORITHMS)}"
            )
        
        # Validate R2 credentials
        if not cls.R2_ACCOUNT_ID or not cls.R2_ACCESS_KEY_ID or not cls.R2_SECRET_ACCESS_KEY:
            raise ValueError(
                "❌ CRITICAL: R2 credentials not configured! Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, "
                "and R2_SECRET_ACCESS_KEY in environment variables."
            )

        # 🚨 P0 FIX: Validate R2_BUCKET_NAME is set (prevent None crashes)
        # Only check if it's empty or None, don't check specific values
        if not cls.R2_BUCKET_NAME:
            raise ValueError(
                "❌ CRITICAL: R2_BUCKET_NAME not configured! Set R2_BUCKET_NAME in environment variables."
            )

        # Check OneSignal configuration
        cls.ONESIGNAL_ENABLED = bool(
            cls.ONESIGNAL_APP_ID and
            cls.ONESIGNAL_REST_API_KEY and
            cls.ONESIGNAL_APP_ID != 'your-onesignal-app-id-here' and
            cls.ONESIGNAL_REST_API_KEY != 'your-onesignal-rest-api-key-here'
        )

        if cls.ONESIGNAL_ENABLED:
            logging.info("✅ OneSignal push notifications enabled")
        else:
            logging.warning("⚠️ OneSignal not configured - push notifications disabled")

        if cls.CASHFREE_ENV not in {"sandbox", "production"}:
            raise ValueError("CASHFREE_ENV must be either 'sandbox' or 'production'.")
        if cls.CASHFREE_RELEASE_POLICY not in {"settled", "verified"}:
            raise ValueError("CASHFREE_RELEASE_POLICY must be either 'settled' or 'verified'.")
        if cls.ENVIRONMENT.lower() == "production" and cls.CASHFREE_PAYMENT_POSTING_ENABLED:
            # Owner decision 2026-11-08: `verified` is now allowed in
            # production, not just `settled`. Both values are validated above,
            # so anything reaching here is one of the two.
            #
            # `settled` holds an invoice frozen until Cashfree transfers the
            # money with a UTR, which for T+1 cards means the invoice cannot be
            # edited, collected against, split or reverted for a day, and the
            # payment cannot be posted, so a customer standing at the counter
            # cannot get an invoice showing what they just paid.
            #
            # With `verified`, posting trusts Cashfree's PAID status instead of
            # waiting for the transfer. That is the owner's risk call, and it is
            # recorded in the payment audit entry (`release_policy`). Counter
            # risk: a chargeback after goods are released.
            if cls.CASHFREE_RELEASE_POLICY == "verified":
                logging.warning(
                    "Cashfree release policy is 'verified' in production: "
                    "payments post on Cashfree PAID without waiting for settlement."
                )
        if cls.ENVIRONMENT.lower() == "production" and cls.CASHFREE_REFUNDS_ENABLED:
            raise ValueError(
                "CASHFREE_REFUNDS_ENABLED must remain false in production until the refund workflow is separately approved."
            )
        if cls.CASHFREE_ENABLED:
            if not cls.CASHFREE_CLIENT_ID or not cls.CASHFREE_CLIENT_SECRET:
                raise ValueError(
                    "CASHFREE_ENABLED=true requires CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET."
                )
            if cls.ENVIRONMENT.lower() == "production" and not cls.CASHFREE_PUBLIC_BASE_URL.startswith("https://"):
                raise ValueError("CASHFREE_PUBLIC_BASE_URL must use HTTPS in production.")
            if cls.CASHFREE_ENV != "production" and cls.CASHFREE_PAYMENT_POSTING_ENABLED:
                if cls.ENVIRONMENT.lower() == "production":
                    raise ValueError(
                        "CASHFREE_PAYMENT_POSTING_ENABLED cannot be true in production "
                        "while CASHFREE_ENV is sandbox."
                    )
                logging.warning("Cashfree invoice posting is enabled while using sandbox credentials")
            logging.info("✅ Cashfree Payments enabled for NJ firm (%s)", cls.CASHFREE_ENV)
        else:
            logging.info("Cashfree Payments disabled")

        # Validate CORS configuration
        if not cls.CORS_ORIGINS:
            raise ValueError("❌ CRITICAL: CORS_ORIGINS must be configured (comma-separated list).")

        if any(origin == '*' for origin in cls.CORS_ORIGINS):
            logging.warning("⚠️ CORS origin wildcard detected")
            if cls.ENVIRONMENT.lower() == 'production':
                raise ValueError(
                    "❌ CRITICAL: Wildcard CORS origin (*) is forbidden in production. Set explicit origins."
                )

        # Validate scheduler mode
        if cls.SCHEDULER_MODE not in {"internal", "external"}:
            raise ValueError(
                "❌ CRITICAL: Invalid SCHEDULER_MODE. Use 'internal' or 'external'."
            )

        # Warn if cookie domain missing in production
        if cls.ENVIRONMENT.lower() == 'production' and not cls.COOKIE_DOMAIN:
            logging.warning("⚠️ COOKIE_DOMAIN not configured. HttpOnly cookies will be limited to current host.")

        # Redis is optional - warn if not configured but don't fail
        # In-memory rate limiting is acceptable for low-traffic deployments
        if not cls.REDIS_URL:
            if cls.ENVIRONMENT.lower() == 'production':
                logging.warning("⚠️ REDIS_URL not configured - rate limiting will use in-memory storage")
                logging.warning("⚠️ In-memory rate limits reset on server restart (acceptable for low-traffic deployments)")
                logging.warning("⚠️ For high-traffic sites, add Redis: set REDIS_URL environment variable")
            else:
                logging.warning("⚠️ REDIS_URL not configured - rate limiting will use in-memory storage")
                logging.warning("⚠️ In-memory rate limits reset on server restart (OK for development)")

        # Initialize Sentry if configured
        if cls.SENTRY_DSN:
            sentry_sdk.init(
                dsn=cls.SENTRY_DSN,
                environment=cls.ENVIRONMENT,
                integrations=[
                    FastApiIntegration(transaction_style="endpoint"),
                    StarletteIntegration(transaction_style="endpoint"),
                ],
                traces_sample_rate=0.1,  # 10% of requests for performance monitoring
                send_default_pii=False,
                max_breadcrumbs=50,
                attach_stacktrace=True,
                release=cls.SENTRY_RELEASE,
            )
            logging.info("✅ Sentry error monitoring initialized")
        else:
            logging.warning("⚠️ SENTRY_DSN not set - error monitoring disabled")

    @staticmethod
    def _validate_jwt_secret_entropy(secret: str) -> bool:
        """
        Validate that JWT secret has sufficient entropy
        Prevents weak secrets like "aaaa..." or "12345..."
        """
        from collections import Counter
        import math

        # Check character diversity (must have at least 10 unique characters)
        unique_chars = len(set(secret))
        if unique_chars < 10:
            raise ValueError(
                f"❌ CRITICAL: JWT_SECRET_KEY has insufficient entropy ({unique_chars} unique chars). "
                f"Secret appears to be repetitive. Generate with: openssl rand -hex 32"
            )

        # Check for character type diversity
        if secret.isdigit():
            raise ValueError(
                "❌ CRITICAL: JWT_SECRET_KEY is all digits. "
                "Use a cryptographically random secret: openssl rand -hex 32"
            )
        if secret.isalpha():
            raise ValueError(
                "❌ CRITICAL: JWT_SECRET_KEY is all letters (no digits/special chars). "
                "Use a cryptographically random secret: openssl rand -hex 32"
            )

        # Check Shannon entropy
        counter = Counter(secret)
        length = len(secret)
        entropy = -sum((count/length) * math.log2(count/length) for count in counter.values())

        if entropy < 3.0:
            raise ValueError(
                f"❌ CRITICAL: JWT_SECRET_KEY has low entropy ({entropy:.2f} bits/char). "
                f"Expected 3.0+. Generate with: openssl rand -hex 32"
            )

        return True


# Validate configuration on import
Config.validate()
