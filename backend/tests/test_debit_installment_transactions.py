import asyncio
import copy
import os
from types import SimpleNamespace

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

from app.models.debit import CustomerDebitPaymentCreate
from app.models.installment import InstallmentPaymentCreate
from app.routers import debits, installments


class FakeDebitCollection:
    def __init__(self, document):
        self.document = copy.deepcopy(document)

    async def find_one(self, query, **_kwargs):
        if query.get("id") == self.document.get("id"):
            return copy.deepcopy(self.document)
        return None

    async def find_one_and_update(self, query, update, **_kwargs):
        if query.get("id") != self.document.get("id"):
            return None
        minimum = query.get("remaining_amount", {}).get("$gte")
        if minimum is not None and self.document["remaining_amount"] < minimum:
            return None
        for field, value in update.get("$inc", {}).items():
            self.document[field] = self.document.get(field, 0) + value
        self.document.update(copy.deepcopy(update.get("$set", {})))
        return copy.deepcopy(self.document)

    async def update_one(self, query, update, **_kwargs):
        if query.get("id") != self.document.get("id"):
            return SimpleNamespace(matched_count=0, modified_count=0)
        self.document.update(copy.deepcopy(update.get("$set", {})))
        return SimpleNamespace(matched_count=1, modified_count=1)


class FakePlanCollection:
    def __init__(self, document):
        self.document = copy.deepcopy(document)

    async def find_one(self, query, **_kwargs):
        if query.get("id") == self.document.get("id"):
            return copy.deepcopy(self.document)
        return None

    async def find_one_and_update(self, query, update, **_kwargs):
        if query.get("id") != self.document.get("id"):
            return None
        expected_paid = query.get("paid_amount")
        if isinstance(expected_paid, dict):
            if expected_paid.get("$exists") is False and "paid_amount" in self.document:
                return None
        elif expected_paid != self.document.get("paid_amount"):
            return None
        self.document.update(copy.deepcopy(update.get("$set", {})))
        return copy.deepcopy(self.document)


class FakeScheduleCollection:
    def __init__(self, document, fail_update=False):
        self.document = copy.deepcopy(document)
        self.fail_update = fail_update

    async def find_one(self, query, **_kwargs):
        if (
            query.get("id") == self.document.get("id")
            and query.get("plan_id") == self.document.get("plan_id")
        ):
            return copy.deepcopy(self.document)
        return None

    async def update_one(self, query, update, **_kwargs):
        if self.fail_update:
            raise RuntimeError("injected schedule update failure")
        if query.get("id") != self.document.get("id"):
            return SimpleNamespace(matched_count=0, modified_count=0)
        self.document.update(copy.deepcopy(update.get("$set", {})))
        return SimpleNamespace(matched_count=1, modified_count=1)


class FakePaymentCollection:
    def __init__(self, *, fail_insert=False):
        self.documents = []
        self.fail_insert = fail_insert

    async def find_one(self, query, **_kwargs):
        return next((
            copy.deepcopy(document)
            for document in self.documents
            if all(document.get(field) == value for field, value in query.items())
        ), None)

    async def insert_one(self, document, **_kwargs):
        if self.fail_insert:
            raise RuntimeError("injected payment insert failure")
        self.documents.append(copy.deepcopy(document))
        return SimpleNamespace(inserted_id=document["id"])

    async def update_one(self, query, update, **_kwargs):
        for document in self.documents:
            if document.get("id") == query.get("id"):
                document.update(copy.deepcopy(update.get("$set", {})))
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    async def delete_one(self, query, **_kwargs):
        for index, document in enumerate(self.documents):
            if document.get("id") == query.get("id"):
                self.documents.pop(index)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


class FakeFinancialDatabase:
    def __init__(self, *, fail_insert=False, fail_schedule_update=False):
        self.customer_debits = FakeDebitCollection({
            "id": "debit-1",
            "customer_id": "customer-1",
            "debit_amount": 100.0,
            "paid_amount": 0.0,
            "remaining_amount": 100.0,
            "status": "pending",
            "deleted_at": None,
        })
        self.customer_debit_payments = FakePaymentCollection(fail_insert=fail_insert)
        self.installment_plans = FakePlanCollection({
            "id": "plan-1",
            "customer_id": "customer-1",
            "total_amount": 100.0,
            "paid_amount": 0.0,
            "remaining_amount": 100.0,
            "is_active": True,
            "deleted_at": None,
        })
        self.installment_payments = FakePaymentCollection(fail_insert=fail_insert)
        self.installment_schedules = FakeScheduleCollection({
            "id": "schedule-1",
            "plan_id": "plan-1",
            "due_amount": 100.0,
            "paid_amount": 0.0,
            "status": "pending",
            "due_date": "2099-01-01",
            "paid_date": None,
        }, fail_update=fail_schedule_update)

    def snapshot(self):
        return copy.deepcopy(self.__dict__)

    def restore(self, snapshot):
        self.__dict__.clear()
        self.__dict__.update(snapshot)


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

    async def with_transaction(self, callback):
        async with FakeTransaction(self.db):
            return await callback(self)


class FakeClient:
    def __init__(self, db):
        self.db = db

    async def start_session(self):
        return FakeSession(self.db)


def install_database(monkeypatch, **kwargs):
    db = FakeFinancialDatabase(**kwargs)
    monkeypatch.setattr(debits.database, "db", db)
    monkeypatch.setattr(debits.database, "get_mongo_client", lambda: FakeClient(db))
    return db


def current_user():
    return {"id": "user-1", "username": "Vraj", "role": "admin"}


def test_debit_insert_failure_rolls_back_parent_balance(monkeypatch):
    db = install_database(monkeypatch, fail_insert=True)

    with pytest.raises(RuntimeError, match="injected payment insert failure"):
        asyncio.run(debits._record_debit_payment_atomic(
            "debit-1",
            CustomerDebitPaymentCreate(payment_amount=40, idempotency_key="debit-retry-1"),
            current_user(),
        ))

    assert db.customer_debits.document["paid_amount"] == 0
    assert db.customer_debits.document["remaining_amount"] == 100
    assert db.customer_debits.document["status"] == "pending"
    assert db.customer_debit_payments.documents == []


@pytest.mark.parametrize("failure_kwargs", [{"fail_insert": True}, {"fail_schedule_update": True}])
def test_installment_failure_rolls_back_plan_payment_and_schedule(monkeypatch, failure_kwargs):
    db = install_database(monkeypatch, **failure_kwargs)

    with pytest.raises(RuntimeError):
        asyncio.run(installments._record_installment_payment_atomic(
            InstallmentPaymentCreate(
                plan_id="plan-1",
                schedule_id="schedule-1",
                amount=40,
                payment_date="2026-08-11",
                idempotency_key="installment-retry-1",
            ),
            current_user(),
        ))

    assert db.installment_plans.document["paid_amount"] == 0
    assert db.installment_plans.document["remaining_amount"] == 100
    assert db.installment_payments.documents == []
    assert db.installment_schedules.document["paid_amount"] == 0
    assert db.installment_schedules.document["status"] == "pending"


def test_installment_edit_and_delete_keep_schedule_and_plan_in_sync(monkeypatch):
    db = install_database(monkeypatch)
    payment, _plan, replayed = asyncio.run(installments._record_installment_payment_atomic(
        InstallmentPaymentCreate(
            plan_id="plan-1",
            schedule_id="schedule-1",
            amount=40,
            payment_date="2026-08-11",
        ),
        current_user(),
    ))

    assert replayed is False
    assert db.installment_plans.document["paid_amount"] == 40
    assert db.installment_schedules.document["paid_amount"] == 40
    assert db.installment_schedules.document["status"] == "partial"

    asyncio.run(installments._update_installment_payment_atomic(
        payment.id,
        InstallmentPaymentCreate(
            plan_id="plan-1",
            schedule_id="schedule-1",
            amount=60,
            payment_date="2026-08-12",
        ),
        current_user(),
    ))
    assert db.installment_plans.document["paid_amount"] == 60
    assert db.installment_plans.document["remaining_amount"] == 40
    assert db.installment_schedules.document["paid_amount"] == 60

    asyncio.run(installments._delete_installment_payment_atomic(payment.id))
    assert db.installment_plans.document["paid_amount"] == 0
    assert db.installment_plans.document["remaining_amount"] == 100
    assert db.installment_payments.documents == []
    assert db.installment_schedules.document["paid_amount"] == 0
    assert db.installment_schedules.document["status"] == "pending"


def test_keyed_installment_payment_replay_does_not_deduct_twice(monkeypatch):
    db = install_database(monkeypatch)
    request = InstallmentPaymentCreate(
        plan_id="plan-1",
        amount=40,
        payment_date="2026-08-11",
        idempotency_key="installment-retry-1",
    )

    first, _plan, replayed = asyncio.run(
        installments._record_installment_payment_atomic(request, current_user())
    )
    replay, _plan, replayed_again = asyncio.run(
        installments._record_installment_payment_atomic(request, current_user())
    )

    assert replayed is False
    assert replayed_again is True
    assert replay.id == first.id
    assert len(db.installment_payments.documents) == 1
    assert db.installment_plans.document["paid_amount"] == 40

    with pytest.raises(installments.HTTPException, match="different payment details"):
        asyncio.run(installments._record_installment_payment_atomic(
            InstallmentPaymentCreate(
                plan_id="plan-1",
                amount=50,
                payment_date="2026-08-11",
                idempotency_key="installment-retry-1",
            ),
            current_user(),
        ))
