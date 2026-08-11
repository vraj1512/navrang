import asyncio
import os

import pytest
from fastapi import HTTPException


os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.middleware.auth_middleware import PUBLIC_PATHS
from app.routers import delivery, webauthn


def test_public_voucher_lookup_cannot_recover_delivery_bearer_token():
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(delivery.lookup_voucher_by_suffix("NJ/200226/001"))

    assert exc_info.value.status_code == 410
    assert "QR code" in exc_info.value.detail


def test_biometric_user_enumeration_route_is_not_registered_or_public():
    paths = {route.path for route in webauthn.router.routes}

    assert "/auth/webauthn/users" not in paths
    assert "/api/auth/webauthn/users" not in PUBLIC_PATHS
