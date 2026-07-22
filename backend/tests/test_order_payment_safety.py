import asyncio
import copy
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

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

from app.models.order import OrderPaymentCreate
from app.routers import orders


class FakeOrders:
    def __init__(self, document):
        self.document = copy.deepcopy(document)

    async def find_one(self, query, **_kwargs):
        if query.get("id") != self.document.get("id"):
            return None
        return copy.deepcopy(self.document)

    async def find_one_and_update(self, query, update, **_kwargs):
        if query.get("id") != self.document.get("id"):
            return None
        expected_paid = query.get("total_paid")
        if isinstance(expected_paid, dict):
            if expected_paid.get("$exists") is False and "total_paid" in self.document:
                return None
        elif self.document.get("total_paid") != expected_paid:
            return None
        self.document.update(copy.deepcopy(update["$set"]))
        return copy.deepcopy(self.document)


class FakePayments:
    def __init__(self, fail_insert=False):
        self.documents = []
        self.fail_insert = fail_insert

    async def find_one(self, query, **_kwargs):
        return next((
            copy.deepcopy(document)
            for document in self.documents
            if all(document.get(key) == value for key, value in query.items())
        ), None)

    async def insert_one(self, document, **_kwargs):
        if self.fail_insert:
            raise RuntimeError("injected payment insert failure")
        identity = (document["order_id"], document.get("idempotency_key"))
        if isinstance(identity[1], str) and any(
            (existing["order_id"], existing.get("idempotency_key")) == identity
            for existing in self.documents
        ):
            raise AssertionError("duplicate payment identity")
        self.documents.append(copy.deepcopy(document))
        return SimpleNamespace(inserted_id=document["id"])


class FakeCounters:
    def __init__(self):
        self.sequence = 0

    async def find_one_and_update(self, *_args, **_kwargs):
        self.sequence += 1
        return {"sequence": self.sequence}


class FakeDatabase:
    def __init__(self, fail_payment_insert=False, transient_commit_failures=0):
        self.orders = FakeOrders({
            "id": "order-1",
            "order_number": "NJ-2026-0001",
            "customer_id": "customer-1",
            "customer_name": "Vraj",
            "customer_phone": "9999999999",
            "status": "booked",
            "firm_id": "NJ",
            "grand_total": 1000.0,
            "total_paid": 0.0,
            "balance_remaining": 1000.0,
            "payment_count": 0,
            "deleted_at": None,
        })
        self.order_payments = FakePayments(fail_payment_insert)
        self.counters = FakeCounters()
        self.transient_commit_failures = transient_commit_failures
        self.transaction_attempts = 0

    def snapshot(self):
        return (
            copy.deepcopy(self.orders.document),
            copy.deepcopy(self.order_payments.documents),
            self.counters.sequence,
        )

    def restore(self, snapshot):
        order, payments, sequence = snapshot
        self.orders.document = order
        self.order_payments.documents = payments
        self.counters.sequence = sequence


class FakeTransaction:
    def __init__(self, db):
        self.db = db
        self.snapshot = None

    async def __aenter__(self):
        self.snapshot = self.db.snapshot()
        return self

    async def __aexit__(self, exc_type, *_args):
        if exc_type is not None:
            self.db.restore(self.snapshot)
        return False


class FakeSession:
    def __init__(self, db):
        self.db = db

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    def start_transaction(self):
        return FakeTransaction(self.db)

    async def with_transaction(self, callback):
        while True:
            snapshot = self.db.snapshot()
            self.db.transaction_attempts += 1
            try:
                result = await callback(self)
            except Exception:
                self.db.restore(snapshot)
                raise
            if self.db.transient_commit_failures > 0:
                self.db.transient_commit_failures -= 1
                self.db.restore(snapshot)
                continue
            return result


class FakeClient:
    def __init__(self, db):
        self.db = db

    async def start_session(self):
        return FakeSession(self.db)


def payment_request(key=None, amount=100):
    return OrderPaymentCreate(amount=amount, idempotency_key=key)


def current_user():
    return {"id": "user-1", "username": "Vraj"}


def install_database(
    monkeypatch,
    *,
    fail_payment_insert=False,
    transient_commit_failures=0,
):
    db = FakeDatabase(fail_payment_insert, transient_commit_failures)
    monkeypatch.setattr(orders.database, "db", db)
    monkeypatch.setattr(orders.database, "get_mongo_client", lambda: FakeClient(db))
    return db


def test_payment_insert_failure_rolls_back_order_and_receipt_counter(monkeypatch):
    db = install_database(monkeypatch, fail_payment_insert=True)

    with pytest.raises(RuntimeError, match="injected payment insert failure"):
        asyncio.run(orders._record_payment_atomic(
            "order-1", payment_request(), 100.0, None, current_user(),
        ))

    assert db.orders.document["total_paid"] == 0
    assert db.orders.document["balance_remaining"] == 1000
    assert db.order_payments.documents == []
    assert db.counters.sequence == 0


def test_two_keyless_payments_are_separate_atomic_payments(monkeypatch):
    db = install_database(monkeypatch)

    first = asyncio.run(orders._record_payment_atomic(
        "order-1", payment_request(amount=100), 100.0, None, current_user(),
    ))
    second = asyncio.run(orders._record_payment_atomic(
        "order-1", payment_request(amount=200), 200.0, None, current_user(),
    ))

    assert first[4] is False
    assert second[4] is False
    assert len(db.order_payments.documents) == 2
    assert all(doc["idempotency_key"] is None for doc in db.order_payments.documents)
    assert db.orders.document["total_paid"] == 300
    assert db.orders.document["balance_remaining"] == 700


def test_keyed_payment_retry_returns_original_without_second_deduction(monkeypatch):
    db = install_database(monkeypatch)
    request = payment_request(key="checkout-1")

    first = asyncio.run(orders._record_payment_atomic(
        "order-1", request, 100.0, None, current_user(),
    ))
    replay = asyncio.run(orders._record_payment_atomic(
        "order-1", request, 100.0, None, current_user(),
    ))

    assert first[4] is False
    assert replay[4] is True
    assert replay[0].id == first[0].id
    assert len(db.order_payments.documents) == 1
    assert db.order_payments.documents[0]["idempotency_fingerprint"]
    assert db.orders.document["total_paid"] == 100
    assert db.counters.sequence == 1


def test_keyed_payment_rejects_changed_payload_without_second_deduction(monkeypatch):
    db = install_database(monkeypatch)

    asyncio.run(orders._record_payment_atomic(
        "order-1", payment_request(key="checkout-1", amount=100), 100.0, None,
        current_user(),
    ))
    with pytest.raises(orders.HTTPException) as error:
        asyncio.run(orders._record_payment_atomic(
            "order-1", payment_request(key="checkout-1", amount=200), 200.0,
            None, current_user(),
        ))

    assert error.value.status_code == 409
    assert "different payment details" in error.value.detail
    assert len(db.order_payments.documents) == 1
    assert db.orders.document["total_paid"] == 100
    assert db.orders.document["balance_remaining"] == 900
    assert db.counters.sequence == 1


@pytest.mark.parametrize(
    "changed_fields",
    [
        {"payment_method": "upi"},
        {"payment_date": "2026-07-21"},
        {"notes": "Different receipt note"},
        {
            "is_gold_payment": True,
            "gold_weight_grams": 1.5,
            "gold_purity": "22K",
            "gold_rate_used": 6500,
        },
    ],
)
def test_payment_fingerprint_covers_financial_request_fields(changed_fields):
    base = OrderPaymentCreate(
        amount=100,
        payment_date="2026-07-22",
        payment_method="cash",
        notes="Receipt note",
        idempotency_key="checkout-1",
    )
    changed = OrderPaymentCreate(**{
        **base.model_dump(),
        **changed_fields,
    })

    assert orders._payment_request_fingerprint(changed) != (
        orders._payment_request_fingerprint(base)
    )


def test_payment_transaction_retries_transient_commit_without_duplicate_money(monkeypatch):
    db = install_database(monkeypatch, transient_commit_failures=1)

    result = asyncio.run(orders._record_payment_atomic(
        "order-1", payment_request(key="checkout-1"), 100.0, None,
        current_user(),
    ))

    assert result[4] is False
    assert db.transaction_attempts == 2
    assert len(db.order_payments.documents) == 1
    assert db.orders.document["total_paid"] == 100
    assert db.orders.document["balance_remaining"] == 900
    assert db.counters.sequence == 1


def test_sub_rupee_overpayment_clamps_balance_and_tracks_excess(monkeypatch):
    db = install_database(monkeypatch)
    db.orders.document.update({
        "total_paid": 999.75,
        "balance_remaining": 0.25,
    })

    payment, _, updated, is_overpayment, replay = asyncio.run(
        orders._record_payment_atomic(
            "order-1",
            payment_request(amount=0.75),
            0.75,
            None,
            current_user(),
        )
    )

    assert is_overpayment is True
    assert replay is False
    assert payment.balance_after == 0
    assert updated["balance_remaining"] == 0
    assert updated["overpayment_amount"] == 0.5


def test_cumulative_overpayment_cannot_exceed_one_rupee(monkeypatch):
    db = install_database(monkeypatch)
    db.orders.document.update({
        "total_paid": 1000.75,
        "balance_remaining": 0,
        "overpayment_amount": 0.75,
    })

    with pytest.raises(orders.HTTPException) as exc_info:
        asyncio.run(
            orders._record_payment_atomic(
                "order-1",
                payment_request(amount=0.50),
                0.50,
                None,
                current_user(),
            )
        )

    assert exc_info.value.status_code == 400
    assert "Maximum overpayment allowed is" in exc_info.value.detail
    assert db.orders.document["total_paid"] == 1000.75
    assert db.orders.document["balance_remaining"] == 0
    assert db.order_payments.documents == []
