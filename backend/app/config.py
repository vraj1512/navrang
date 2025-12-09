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
ROOT_DIR = Path(__file__).parent.parent
load_dotenv(ROOT_DIR / '.env')


class Config:
    """Application configuration"""

    # ============ DATABASE ============
    MONGO_URL: str = os.environ['MONGO_URL']
    DB_NAME: str = os.environ['DB_NAME']

    # ============ REDIS CACHING ============
    REDIS_URL: str = os.environ.get('REDIS_URL', 'redis://localhost:6379')
    CACHE_TTL: int = 300  # 5 minutes default

    # ============ JWT AUTHENTICATION ============
    JWT_SECRET_KEY: str = os.environ.get('JWT_SECRET_KEY', '')
    JWT_ALGORITHM: str = os.environ.get('JWT_ALGORITHM', 'HS256')
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.environ.get('ACCESS_TOKEN_EXPIRE_MINUTES', 30))

    # ============ CLOUDFLARE R2 STORAGE ============
    R2_ACCOUNT_ID: str = os.environ.get('R2_ACCOUNT_ID', 'YOUR_ACCOUNT_ID')
    R2_ACCESS_KEY_ID: str = os.environ.get('R2_ACCESS_KEY_ID', 'YOUR_ACCESS_KEY_ID')
    R2_SECRET_ACCESS_KEY: str = os.environ.get('R2_SECRET_ACCESS_KEY', 'YOUR_SECRET_ACCESS_KEY')
    R2_BUCKET_NAME: str = os.environ.get('R2_BUCKET_NAME', 'navratna-jewellers')
    R2_PUBLIC_URL: str = os.environ.get('R2_PUBLIC_URL', 'https://YOUR_BUCKET.YOUR_ACCOUNT.r2.dev')

    # ============ ONESIGNAL PUSH NOTIFICATIONS ============
    ONESIGNAL_APP_ID: Optional[str] = os.environ.get('ONESIGNAL_APP_ID')
    ONESIGNAL_REST_API_KEY: Optional[str] = os.environ.get('ONESIGNAL_REST_API_KEY')
    ONESIGNAL_ENABLED: bool = False  # Will be set in validation

    # ============ ERROR MONITORING ============
    SENTRY_DSN: Optional[str] = os.environ.get('SENTRY_DSN')
    ENVIRONMENT: str = os.environ.get('ENVIRONMENT', 'production')
    SENTRY_RELEASE: Optional[str] = os.environ.get('SENTRY_RELEASE')

    # ============ CORS & SECURITY ============
    CORS_ORIGINS: list = os.environ.get('CORS_ORIGINS', 'http://localhost:3000').split(',')

    @classmethod
    def validate(cls):
        """Validate configuration and initialize external services"""

        # Validate JWT Secret
        if not cls.JWT_SECRET_KEY or cls.JWT_SECRET_KEY == 'fallback-secret-key':
            raise ValueError(
                "❌ CRITICAL: JWT_SECRET_KEY must be set in environment variables. "
                "Generate with: openssl rand -hex 32"
            )

        if len(cls.JWT_SECRET_KEY) < 32:
            raise ValueError(
                f"❌ CRITICAL: JWT_SECRET_KEY is too weak ({len(cls.JWT_SECRET_KEY)} bytes). "
                f"Must be at least 32 bytes for security. Generate with: openssl rand -hex 32"
            )

        # Validate JWT secret entropy
        cls._validate_jwt_secret_entropy(cls.JWT_SECRET_KEY)

        # Validate R2 credentials
        if cls.R2_ACCOUNT_ID == 'YOUR_ACCOUNT_ID' or cls.R2_ACCESS_KEY_ID == 'YOUR_ACCESS_KEY_ID':
            raise ValueError(
                "❌ CRITICAL: R2 credentials not configured! Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, "
                "and R2_SECRET_ACCESS_KEY in environment variables."
            )

        # 🚨 P0 FIX: Validate R2_BUCKET_NAME is set (prevent None crashes)
        if not cls.R2_BUCKET_NAME or cls.R2_BUCKET_NAME == 'navratna-jewellers':
            raise ValueError(
                "❌ CRITICAL: R2_BUCKET_NAME not configured! Set R2_BUCKET_NAME in environment variables. "
                "The default placeholder value is not valid for production."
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
