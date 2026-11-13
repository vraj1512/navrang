import asyncio
import base64
import hashlib
import hmac
import json
import os
import time
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest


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

from app.config import Config
from app.middleware.auth_middleware import _is_public_path
from app.routers import billing, cashfree_payments
from app.services.cashfree_service import (
    CashfreeClient,
    decrypt_public_token,
    encrypt_public_token,
    issue_public_token,
    verify_webhook_signature,
    webhook_event_hash,
)


def test_cashfree_webhook_signature_uses_raw_timestamp_plus_body(monkeypatch):
    secret = "cashfree-test-secret"
    timestamp = str(int(time.time()))
    raw = b'{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"amount":100.00}}'
    signature = base64.b64encode(
        hmac.new(secret.encode(), timestamp.encode() + raw, hashlib.sha256).digest()
    ).decode()
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_SECRET", secret)
    monkeypatch.setattr(Config, "CASHFREE_WEBHOOK_TOLERANCE_SECONDS", 300)

    assert verify_webhook_signature(raw, timestamp, signature)
    assert not verify_webhook_signature(json.dumps(json.loads(raw)).encode(), timestamp, signature)


def test_cashfree_webhook_rejects_stale_timestamp(monkeypatch):
    secret = "cashfree-test-secret"
    timestamp = str(int(time.time()) - 301)
    raw = b"{}"
    signature = base64.b64encode(
        hmac.new(secret.encode(), timestamp.encode() + raw, hashlib.sha256).digest()
    ).decode()
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_SECRET", secret)
    monkeypatch.setattr(Config, "CASHFREE_WEBHOOK_TOLERANCE_SECONDS", 300)

    assert not verify_webhook_signature(raw, timestamp, signature)


def test_cashfree_webhook_idempotency_key_survives_delivery_timestamp_changes():
    raw = b'{"type":"PAYMENT_SUCCESS_WEBHOOK"}'

    assert webhook_event_hash(raw, "1000", "event-key-1") == webhook_event_hash(
        raw, "2000", "event-key-1",
    )
    assert webhook_event_hash(raw, "1000", "event-key-1") != webhook_event_hash(
        raw, "1000", "event-key-2",
    )


def test_cashfree_public_tokens_are_recoverable_without_storing_plaintext():
    token = issue_public_token()
    ciphertext = encrypt_public_token(token)

    assert token not in ciphertext
    assert decrypt_public_token(ciphertext) == token


def test_cashfree_client_pins_current_api_version_and_credentials(monkeypatch):
    captured = {}

    def handler(request):
        captured["headers"] = dict(request.headers)
        captured["json"] = json.loads(request.content)
        return httpx.Response(200, json={"order_id": "NJ-ORDER-1", "payment_session_id": "session"})

    monkeypatch.setattr(Config, "CASHFREE_ENABLED", True)
    monkeypatch.setattr(Config, "CASHFREE_ENV", "sandbox")
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_ID", "client-id")
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(Config, "CASHFREE_API_VERSION", "2026-01-01")

    result = asyncio.run(CashfreeClient(transport=httpx.MockTransport(handler)).create_order(
        {"order_id": "NJ-ORDER-1", "order_amount": 100, "order_currency": "INR"},
        idempotency_key="attempt-1",
    ))

    assert result["payment_session_id"] == "session"
    assert captured["headers"]["x-api-version"] == "2026-01-01"
    assert captured["headers"]["x-client-id"] == "client-id"
    assert captured["headers"]["x-client-secret"] == "client-secret"
    assert captured["headers"]["x-idempotency-key"] == "attempt-1"


def test_cashfree_public_and_webhook_paths_are_auth_allowlisted():
    assert _is_public_path("/api/cashfree/public/opaque-token")
    assert _is_public_path("/api/cashfree/public/opaque-token/session")
    assert _is_public_path("/api/cashfree/webhooks")
    assert not _is_public_path("/api/cashfree/invoices/invoice-1/requests")


@pytest.mark.parametrize(
    ("group", "method"),
    [
        ("upi", "UPI"),
        ("upi_credit_card", "UPI"),
        ("credit_card", "Card"),
        ("debit_card", "Card"),
        ("net_banking", "Net Banking"),
        ("bank_transfer", "Bank Transfer"),
        ("wallet", "Wallet"),
    ],
)
def test_cashfree_payment_group_maps_to_invoice_method(group, method):
    assert cashfree_payments._payment_method(group) == method


def test_campaign_tracker_separates_published_upi_rule_from_rm_card_review():
    now = datetime.fromisoformat("2026-07-28T12:00:00+05:30")
    tracker = cashfree_payments._cashfree_campaign_tracker([
        {
            "cf_payment_id": "cf-upi-1",
            "gateway_verified_amount": 200000,
            "payment_group": "upi",
            "payment_time": "2026-07-20T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-card-1",
            "gateway_verified_amount": 300000,
            "payment_group": "credit_card",
            "payment_time": "2026-07-21T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-card-1",
            "gateway_verified_amount": 999999,
            "payment_group": "credit_card",
            "payment_time": "2026-07-21T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-old-month",
            "gateway_verified_amount": 100000,
            "payment_group": "upi",
            "payment_time": "2026-06-30T10:00:00+05:30",
        },
    ], now=now)

    assert tracker["total_gtv"] == 500000
    assert tracker["transaction_count"] == 2
    assert tracker["upi_share"] == 40
    assert tracker["credit_card_share"] == 60
    assert tracker["official_upi_minimum_met"] is True
    assert tracker["checkpoint_reached"] is True
    assert tracker["rm_credit_card_review_required"] is True
    assert tracker["remaining_free_gtv"] == 1500000


def test_campaign_tracker_flags_below_40_percent_upi_and_classifies_upi_card():
    now = datetime.fromisoformat("2026-07-28T12:00:00+05:30")
    tracker = cashfree_payments._cashfree_campaign_tracker([
        {
            "cf_payment_id": "cf-upi-1",
            "gateway_verified_amount": 100000,
            "payment_group": "upi",
            "payment_time": "2026-07-20T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-upi-card-1",
            "gateway_verified_amount": 300000,
            "payment_group": "upi",
            "upi_instrument": "UPI_CREDIT_CARD",
            "payment_time": "2026-07-21T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-nb-1",
            "gateway_verified_amount": 100000,
            "payment_group": "net_banking",
            "payment_time": "2026-07-22T10:00:00+05:30",
        },
    ], now=now)

    assert tracker["upi_share"] == 20
    assert tracker["credit_card_share"] == 60
    assert tracker["non_upi_share"] == 80
    assert tracker["official_upi_minimum_met"] is False
    assert tracker["rm_credit_card_review_required"] is True
    assert cashfree_payments._campaign_channel({"payment_group": "debit_card"}) == "other"


def test_campaign_tracker_does_not_round_up_to_published_upi_threshold():
    now = datetime.fromisoformat("2026-07-28T12:00:00+05:30")
    tracker = cashfree_payments._cashfree_campaign_tracker([
        {
            "cf_payment_id": "cf-upi-near-threshold",
            "gateway_verified_amount": 199999.99,
            "payment_group": "upi",
            "payment_time": "2026-07-20T10:00:00+05:30",
        },
        {
            "cf_payment_id": "cf-card-near-threshold",
            "gateway_verified_amount": 300000.01,
            "payment_group": "credit_card",
            "payment_time": "2026-07-21T10:00:00+05:30",
        },
    ], now=now)

    assert tracker["upi_share"] == 39.99
    assert tracker["official_upi_minimum_met"] is False


def test_verified_cashfree_rows_cannot_be_removed_or_changed():
    verified = {
        "method": "UPI", "amount": 1000, "reference_number": "bank-ref",
        "source": "cashfree", "verified": True, "cf_payment_id": "cf-1",
        "cashfree_order_id": "order-1", "bank_reference": "bank-ref",
        "refunded_amount": 0,
    }
    billing._assert_verified_cashfree_payments_preserved([verified], [dict(verified)])

    with pytest.raises(billing.HTTPException, match="cannot be edited"):
        billing._assert_verified_cashfree_payments_preserved([verified], [])
    with pytest.raises(billing.HTTPException, match="cannot be edited"):
        billing._assert_verified_cashfree_payments_preserved(
            [verified], [{**verified, "amount": 999}]
        )
    with pytest.raises(billing.HTTPException, match="cannot be edited"):
        billing._assert_verified_cashfree_payments_preserved(
            [verified], [{**verified, "settlement_utr": "forged-utr"}]
        )


@pytest.mark.parametrize("payment", [
    {"method": "Cashfree", "amount": 1000},
    {"method": "UPI", "amount": 1000, "source": "cashfree"},
    {"method": "UPI", "amount": 1000, "provider": "cashfree"},
    {"method": "UPI", "amount": 1000, "verified": True},
    {"method": "UPI", "amount": 1000, "cf_payment_id": "cf-forged"},
    {"method": "UPI", "amount": 1000, "settlement_utr": "utr-forged"},
    {"method": "UPI", "amount": 1000, "refunded_amount": 1},
])
def test_generic_billing_cannot_create_cashfree_payment_markers(payment):
    with pytest.raises(billing.HTTPException, match="owner posting workflow"):
        billing._assert_no_forged_cashfree_payments([], [payment])


def test_generic_billing_can_preserve_existing_cashfree_row_unchanged():
    verified = {
        "method": "UPI", "amount": 1000, "reference_number": "bank-ref",
        "notes": "Cashfree verified; posted by owner", "source": "cashfree",
        "provider": "cashfree", "verified": True, "cf_payment_id": "cf-1",
        "cashfree_order_id": "order-1", "payment_group": "upi",
        "bank_reference": "bank-ref", "payment_time": "2026-07-28T10:00:00+05:30",
        "settlement_utr": "settlement-utr", "settlement_confirmed_at": "2026-07-28T11:00:00+05:30",
        "refunded_amount": 0,
    }

    billing._assert_no_forged_cashfree_payments(
        [verified],
        [dict(verified), {"method": "Cash", "amount": 500}],
    )


def test_cashfree_invoice_lookup_never_allows_ie1(monkeypatch):
    invoices = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "invoice-1", "firm_id": "IE1", "status": "Finalized", "deleted_at": None,
    }))
    monkeypatch.setattr(cashfree_payments.database, "db", SimpleNamespace(invoices=invoices))

    with pytest.raises(cashfree_payments.HTTPException) as error:
        asyncio.run(cashfree_payments._nj_finalized_invoice("invoice-1"))

    assert error.value.status_code == 404


def test_gateway_verification_is_staged_without_touching_invoice(monkeypatch):
    class EmptyCursor:
        async def to_list(self, _):
            return []

    attempts = SimpleNamespace(update_one=AsyncMock())
    requests = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "request-1", "invoice_id": "invoice-1", "firm_id": "NJ", "status": "ACTIVE",
        }),
        find=lambda *_args, **_kwargs: EmptyCursor(),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    fake_db = SimpleNamespace(
        cashfree_payment_attempts=attempts,
        cashfree_payment_requests=requests,
    )
    monkeypatch.setattr(cashfree_payments.database, "db", fake_db)

    result = asyncio.run(cashfree_payments._stage_verified_payment(
        {
            "id": "attempt-1",
            "request_id": "request-1",
            "order_id": "NJ-order-1",
            "amount": 850000.00,
        },
        {
            "order_id": "NJ-order-1",
            "order_amount": 850000.00,
            "order_currency": "INR",
            "order_status": "PAID",
        },
        {
            "cf_payment_id": "cf-850000",
            "payment_status": "SUCCESS",
            "payment_amount": 850000.00,
            "payment_currency": "INR",
            "payment_group": "upi",
            "bank_reference": "bank-ref-1",
        },
    ))

    assert result["status"] == "VERIFIED_PENDING_POST"
    requests.update_one.assert_awaited_once()
    request_update = requests.update_one.await_args.args[1]
    assert request_update["$set"]["status"] == "VERIFIED_PENDING_POST"
    assert request_update["$set"]["active_invoice_slot"] == "invoice-1"
    assert "$unset" not in request_update
    assert not hasattr(fake_db, "invoices")


def test_late_success_after_cancellation_is_forced_to_owner_review(monkeypatch):
    class EmptyCursor:
        async def to_list(self, _):
            return []

    requests = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "request-1", "invoice_id": "invoice-1", "firm_id": "NJ", "status": "CANCELLED",
        }),
        find=lambda *_args, **_kwargs: EmptyCursor(),
        update_one=AsyncMock(),
        update_many=AsyncMock(),
    )
    monkeypatch.setattr(cashfree_payments.database, "db", SimpleNamespace(
        cashfree_payment_attempts=SimpleNamespace(update_one=AsyncMock()),
        cashfree_payment_requests=requests,
    ))

    result = asyncio.run(cashfree_payments._stage_verified_payment(
        {"id": "attempt-1", "request_id": "request-1", "order_id": "NJ-order-1", "amount": 100000},
        {"order_id": "NJ-order-1", "order_amount": 100000, "order_currency": "INR"},
        {
            "cf_payment_id": "cf-late-1", "payment_status": "SUCCESS",
            "payment_amount": 100000, "payment_currency": "INR", "payment_group": "upi",
        },
    ))

    assert result["status"] == "REVIEW_REQUIRED"
    assert requests.update_one.await_args.args[1]["$set"]["status"] == "REVIEW_REQUIRED"


def test_late_success_cancels_competing_replacement_request(monkeypatch):
    class Cursor:
        async def to_list(self, _):
            return [{"id": "request-2", "invoice_id": "invoice-1", "status": "ACTIVE"}]

    requests = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "request-1", "invoice_id": "invoice-1", "firm_id": "NJ", "status": "CANCELLED",
        }),
        find=lambda *_args, **_kwargs: Cursor(),
        update_one=AsyncMock(return_value=SimpleNamespace(matched_count=1)),
        update_many=AsyncMock(),
    )
    terminate = AsyncMock()
    monkeypatch.setattr(cashfree_payments, "_terminate_request_attempts", terminate)
    monkeypatch.setattr(cashfree_payments.database, "db", SimpleNamespace(
        cashfree_payment_attempts=SimpleNamespace(update_one=AsyncMock()),
        cashfree_payment_requests=requests,
    ))

    result = asyncio.run(cashfree_payments._stage_verified_payment(
        {"id": "attempt-1", "request_id": "request-1", "order_id": "NJ-order-1", "amount": 100000},
        {"order_id": "NJ-order-1", "order_amount": 100000, "order_currency": "INR"},
        {
            "cf_payment_id": "cf-late-1", "payment_status": "SUCCESS",
            "payment_amount": 100000, "payment_currency": "INR", "payment_group": "upi",
        },
    ))

    assert result["status"] == "REVIEW_REQUIRED"
    requests.update_many.assert_awaited_once()
    assert requests.update_many.await_args.args[1]["$set"]["status"] == "CANCELLED"
    terminate.assert_awaited_once_with("request-2")
    assert requests.update_one.await_args.args[1]["$set"]["active_invoice_slot"] == "invoice-1"


def test_multiple_successful_cashfree_payments_require_owner_review(monkeypatch):
    attempts = SimpleNamespace(update_one=AsyncMock())
    requests = SimpleNamespace(
        find_one=AsyncMock(return_value={
            "id": "request-1", "invoice_id": "invoice-1", "firm_id": "NJ", "status": "ACTIVE",
        }),
        update_one=AsyncMock(),
    )
    invoices = SimpleNamespace(update_one=AsyncMock())
    client = SimpleNamespace(
        get_order=AsyncMock(return_value={
            "order_id": "NJ-order-1",
            "order_status": "PAID",
            "order_currency": "INR",
            "order_amount": 100000,
        }),
        get_order_payments=AsyncMock(return_value=[
            {"cf_payment_id": "cf-1", "payment_status": "SUCCESS", "payment_amount": 100000},
            {"cf_payment_id": "cf-2", "payment_status": "SUCCESS", "payment_amount": 100000},
        ]),
    )
    monkeypatch.setattr(cashfree_payments, "CashfreeClient", lambda: client)
    monkeypatch.setattr(cashfree_payments.database, "db", SimpleNamespace(
        cashfree_payment_attempts=attempts,
        cashfree_payment_requests=requests,
        invoices=invoices,
    ))
    monkeypatch.setattr(cashfree_payments, "create_audit_log", AsyncMock())

    with pytest.raises(cashfree_payments.HTTPException, match="owner review"):
        asyncio.run(cashfree_payments._fetch_successful_payment({
            "id": "attempt-1", "request_id": "request-1",
            "order_id": "NJ-order-1", "amount": 100000,
        }))

    assert requests.update_one.await_args.args[1]["$set"]["status"] == "REVIEW_REQUIRED"
    assert invoices.update_one.await_args.args[1]["$set"]["cashfree_review_required"] is True


def test_invoice_posting_is_locked_by_default(monkeypatch):
    monkeypatch.setattr(Config, "CASHFREE_PAYMENT_POSTING_ENABLED", False)

    with pytest.raises(cashfree_payments.HTTPException) as error:
        asyncio.run(cashfree_payments.post_verified_payment(
            "request-1",
            cashfree_payments.PostPaymentBody(confirm_invoice_number="NJ/1/INV/1"),
            {"id": "admin-1", "username": "owner", "role": "admin"},
        ))

    assert error.value.status_code == 503


def test_large_payment_amounts_use_decimal_rounding():
    assert cashfree_payments._money("9999999.995") == 10000000.00


def test_card_payment_cannot_be_posted_under_bank_rail_policy(monkeypatch):
    monkeypatch.setattr(Config, "CASHFREE_POSTABLE_PAYMENT_GROUPS", {"upi", "net_banking", "bank_transfer"})

    with pytest.raises(cashfree_payments.HTTPException, match="not approved for gold release"):
        asyncio.run(cashfree_payments._apply_verified_payment(
            {"id": "attempt-1", "request_id": "request-1", "order_id": "NJ-order-1", "amount": 500000},
            {"order_id": "NJ-order-1", "order_status": "PAID", "order_amount": 500000, "order_currency": "INR"},
            {
                "cf_payment_id": "cf-card-1",
                "payment_status": "SUCCESS",
                "payment_amount": 500000,
                "payment_currency": "INR",
                "payment_group": "credit_card",
            },
            {"id": "admin-1", "username": "owner", "role": "admin"},
        ))


def test_upi_credit_card_instrument_cannot_be_posted(monkeypatch):
    monkeypatch.setattr(Config, "CASHFREE_POSTABLE_PAYMENT_GROUPS", {"upi"})

    with pytest.raises(cashfree_payments.HTTPException, match="credit or prepaid instrument"):
        cashfree_payments._assert_postable_payment_method({
            "payment_group": "upi",
            "payment_method": {"upi": {"upi_instrument": "UPI_CREDIT_CARD"}},
        })


def test_settlement_release_requires_success_and_bank_utr():
    assert cashfree_payments._settlement_proof({
        "settlement_details": {"status": "SUCCESS", "settlement_utr": "UTR-123"},
    }) == {"status": "SUCCESS", "utr": "UTR-123"}
    assert cashfree_payments._settlement_proof({
        "settlement_details": {"status": "PENDING_WITH_BANK", "settlement_utr": ""},
    }) == {"status": "PENDING_WITH_BANK", "utr": None}


def test_settlement_release_validates_order_payment_amount_and_currency():
    attempt = {"order_id": "NJ-order-1", "amount": 250000}
    payment = {"cf_payment_id": "cf-upi-1", "payment_amount": 250000}
    response = {
        "order_details": {
            "order_id": "NJ-order-1", "order_amount": 250000, "order_currency": "INR",
        },
        "payment_details": {
            "cf_payment_id": "cf-upi-1", "payment_amount": 250000, "payment_currency": "INR",
        },
        "settlement_details": {
            "status": "SUCCESS", "settlement_utr": "SETTLEMENT-UTR-1",
            "settlement_currency": "INR",
        },
    }

    assert cashfree_payments._settlement_proof(
        response, attempt=attempt, payment=payment,
    ) == {"status": "SUCCESS", "utr": "SETTLEMENT-UTR-1"}
    assert cashfree_payments._settlement_proof(
        {**response, "payment_details": {**response["payment_details"], "cf_payment_id": "cf-other"}},
        attempt=attempt,
        payment=payment,
    ) == {"status": "MISMATCH", "utr": None}


def test_production_cannot_post_sandbox_cashfree_payments(monkeypatch):
    monkeypatch.setattr(Config, "ENVIRONMENT", "production")
    monkeypatch.setattr(Config, "CASHFREE_ENABLED", True)
    monkeypatch.setattr(Config, "CASHFREE_ENV", "sandbox")
    monkeypatch.setattr(Config, "CASHFREE_PAYMENT_POSTING_ENABLED", True)
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_ID", "client-id")
    monkeypatch.setattr(Config, "CASHFREE_CLIENT_SECRET", "client-secret")

    with pytest.raises(ValueError, match="cannot be true in production"):
        Config.validate()


def test_production_posting_accepts_verified_policy(monkeypatch, caplog):
    # Owner decision 2026-11-08: 'verified' posts on Cashfree PAID without
    # waiting for settlement, so the counter customer gets the invoice the
    # same day. Validation must pass and warn, not raise.
    monkeypatch.setattr(Config, "ENVIRONMENT", "production")
    monkeypatch.setattr(Config, "CASHFREE_PAYMENT_POSTING_ENABLED", True)
    monkeypatch.setattr(Config, "CASHFREE_RELEASE_POLICY", "verified")

    with caplog.at_level("WARNING"):
        Config.validate()

    assert any("verified" in rec.message for rec in caplog.records)


def test_production_posting_rejects_unknown_policy(monkeypatch):
    monkeypatch.setattr(Config, "ENVIRONMENT", "production")
    monkeypatch.setattr(Config, "CASHFREE_PAYMENT_POSTING_ENABLED", True)
    monkeypatch.setattr(Config, "CASHFREE_RELEASE_POLICY", "whenever")

    with pytest.raises(ValueError, match="CASHFREE_RELEASE_POLICY"):
        Config.validate()


def test_production_refunds_remain_locked(monkeypatch):
    monkeypatch.setattr(Config, "ENVIRONMENT", "production")
    monkeypatch.setattr(Config, "CASHFREE_PAYMENT_POSTING_ENABLED", False)
    monkeypatch.setattr(Config, "CASHFREE_REFUNDS_ENABLED", True)

    with pytest.raises(ValueError, match="must remain false in production"):
        Config.validate()


def test_refund_application_preserves_optimistic_lock_snapshot(monkeypatch):
    original_payment = {
        "method": "UPI", "amount": 1000, "source": "cashfree", "verified": True,
        "cf_payment_id": "cf-1", "refunded_amount": 0,
    }
    invoice = {
        "id": "invoice-1", "firm_id": "NJ", "deleted_at": None,
        "grand_total": 1000, "advance_amount": 0, "payments": [original_payment],
    }
    invoice_update = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    fake_db = SimpleNamespace(
        cashfree_refunds=SimpleNamespace(
            find_one=AsyncMock(return_value={
                "id": "refund-doc-1", "refund_id": "refund-1", "attempt_id": "attempt-1",
                "request_id": "request-1", "invoice_id": "invoice-1", "amount": 250,
            }),
            update_one=AsyncMock(),
        ),
        cashfree_payment_attempts=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "attempt-1", "status": "POSTED", "cf_payment_id": "cf-1", "payment_amount": 1000,
        })),
        invoices=SimpleNamespace(find_one=AsyncMock(return_value=invoice), update_one=invoice_update),
        cashfree_payment_requests=SimpleNamespace(
            find_one=AsyncMock(return_value={"id": "request-1", "refunded_amount": 0}),
            update_one=AsyncMock(),
        ),
    )

    class FakeSession:
        async def __aenter__(self): return self
        async def __aexit__(self, *_args): return False
        async def with_transaction(self, callback): return await callback(self)

    class FakeClient:
        async def start_session(self): return FakeSession()

    monkeypatch.setattr(cashfree_payments.database, "db", fake_db)
    monkeypatch.setattr(cashfree_payments.database, "get_mongo_client", lambda: FakeClient())
    monkeypatch.setattr(cashfree_payments, "create_audit_log", AsyncMock())

    result = asyncio.run(cashfree_payments._apply_successful_refund(
        {"refund_id": "refund-1", "amount": 250},
        {"refund_id": "refund-1", "refund_amount": 250, "refund_status": "SUCCESS"},
    ))

    query = invoice_update.await_args.args[0]
    update = invoice_update.await_args.args[1]
    assert query["payments"][0]["refunded_amount"] == 0
    assert update["$set"]["payments"][0]["refunded_amount"] == 250
    assert invoice["payments"][0]["refunded_amount"] == 0
    assert result["balance_due"] == 250


def test_invoice_net_paid_subtracts_confirmed_refunds():
    assert billing._net_invoice_payment_total([
        {"amount": 1000, "refunded_amount": 250},
        {"amount": 500},
    ]) == 1250


def test_admin_posting_appends_once_and_reduces_balance_in_transaction(monkeypatch):
    attempt = {
        "id": "attempt-1", "request_id": "request-1", "order_id": "NJ-order-1",
        "amount": 250000, "status": "VERIFIED",
    }
    request_doc = {
        "id": "request-1", "invoice_id": "invoice-1", "invoice_number": "NJ/1/INV/1",
        "firm_id": "NJ", "status": "VERIFIED_PENDING_POST",
    }
    invoice = {
        "id": "invoice-1", "invoice_number": "NJ/1/INV/1", "firm_id": "NJ",
        "status": "Finalized", "deleted_at": None, "balance_due": 400000, "payments": [],
    }
    invoice_update = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    fake_db = SimpleNamespace(
        cashfree_payment_attempts=SimpleNamespace(
            find_one=AsyncMock(return_value=attempt), update_one=AsyncMock(),
        ),
        cashfree_payment_requests=SimpleNamespace(
            find_one=AsyncMock(return_value=request_doc), update_one=AsyncMock(), update_many=AsyncMock(),
        ),
        invoices=SimpleNamespace(find_one=AsyncMock(return_value=invoice), update_one=invoice_update),
    )

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def with_transaction(self, callback):
            return await callback(self)

    class FakeClient:
        async def start_session(self):
            return FakeSession()

    monkeypatch.setattr(Config, "CASHFREE_POSTABLE_PAYMENT_GROUPS", {"upi"})
    monkeypatch.setattr(Config, "CASHFREE_RELEASE_POLICY", "settled")
    monkeypatch.setattr(cashfree_payments.database, "db", fake_db)
    monkeypatch.setattr(cashfree_payments.database, "get_mongo_client", lambda: FakeClient())
    monkeypatch.setattr(cashfree_payments, "create_audit_log", AsyncMock())

    result = asyncio.run(cashfree_payments._apply_verified_payment(
        attempt,
        {"order_id": "NJ-order-1", "order_status": "PAID", "order_amount": 250000, "order_currency": "INR"},
        {
            "cf_payment_id": "cf-upi-1", "payment_status": "SUCCESS",
            "payment_amount": 250000, "payment_currency": "INR",
            "payment_group": "upi", "bank_reference": "upi-bank-ref",
        },
        {"id": "admin-1", "username": "owner", "role": "admin"},
        settlement={"status": "SUCCESS", "utr": "SETTLEMENT-UTR-1"},
    ))

    invoice_set = invoice_update.await_args.args[1]["$set"]
    assert result["invoice"]["balance_due"] == 150000
    assert invoice_set["balance_due"] == 150000
    assert len(invoice_set["payments"]) == 1
    assert invoice_set["payments"][0]["cf_payment_id"] == "cf-upi-1"
    assert invoice_set["payments"][0]["settlement_utr"] == "SETTLEMENT-UTR-1"
    request_update = fake_db.cashfree_payment_requests.update_one.await_args_list[0].args[1]
    assert request_update["$set"]["status"] == "PAID"
    assert request_update["$unset"] == {"active_invoice_slot": ""}
