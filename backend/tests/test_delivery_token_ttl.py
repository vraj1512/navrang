"""Tests for delivery token TTL (review #9: portal tokens never expired)."""
import os
from datetime import datetime, timedelta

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

from app.routers.delivery import (
    DELIVERY_TOKEN_TTL_DAYS,
    _token_expired,
    delivery_token_expiry_iso,
)
from app.utils.datetime_utils import get_ist_now


def test_expiry_is_configured_days_out():
    expiry = datetime.fromisoformat(delivery_token_expiry_iso())
    expected = get_ist_now() + timedelta(days=DELIVERY_TOKEN_TTL_DAYS)
    assert abs((expiry - expected).total_seconds()) < 5
    assert DELIVERY_TOKEN_TTL_DAYS > 0


def test_legacy_token_without_expiry_never_expires():
    # Tokens already printed on paper vouchers have no token_expiry field
    voucher = {"id": "v-1", "delivery_token": "abc", "delivery_status": "pending"}
    assert _token_expired(voucher) is False
    assert _token_expired({"id": "v-2"}) is False


def test_expired_token_is_detected():
    voucher = {
        "id": "v-3",
        "token_expiry": (get_ist_now() - timedelta(days=1)).isoformat(),
    }
    assert _token_expired(voucher) is True


def test_future_expiry_is_not_expired():
    voucher = {
        "id": "v-4",
        "token_expiry": (get_ist_now() + timedelta(days=30)).isoformat(),
    }
    assert _token_expired(voucher) is False


def test_boundary_expiry_is_expired():
    # exactly-now counts as expired (<=)
    voucher = {"id": "v-5", "token_expiry": get_ist_now().isoformat()}
    assert _token_expired(voucher) is True


def test_garbled_expiry_is_treated_as_not_expired():
    # A malformed value must not lock a supplier out of delivery confirmation;
    # it fails open (and legacy behavior is preserved) rather than 404ing.
    voucher = {"id": "v-6", "token_expiry": "not-a-date"}
    assert _token_expired(voucher) is False


def test_naive_expiry_timestamp_is_handled():
    # A timestamp without tzinfo is interpreted in IST
    naive = (get_ist_now().replace(tzinfo=None) - timedelta(days=1)).isoformat()
    assert _token_expired({"id": "v-7", "token_expiry": naive}) is True
