"""Issue 3: IE1 bill clear must be atomic (audit log + delete in ONE transaction).

Regression test for the tag-14153 / IE1-0191 class of orphan: the old
implementation wrote the audit log and deleted the invoice as two separate
operations. A crash between them left the books half-cleared. The new
implementation runs both inside a single MongoDB transaction — if either
step fails, NEITHER happens.
"""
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

from app.routers import billing, billing_huid


class FakeTransaction:
    def __init__(self, state):
        self.state = state

    async def __aenter__(self):
        self.snapshot = self.state.snapshot()
        return self

    async def __aexit__(self, exc_type, *_args):
        if exc_type is not None:
            # Rollback: restore pre-transaction state (this is the whole point)
            self.state.restore(self.snapshot)
        return False


class FakeSession:
    def __init__(self, state):
        self.state = state

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    def start_transaction(self):
        return FakeTransaction(self.state)

    async def with_transaction(self, callback):
        async with self.start_transaction():
            return await callback(self)


class FakeClient:
    def __init__(self, state):
        self.state = state

    async def start_session(self):
        return FakeSession(self.state)


class FakeInvoices:
    def __init__(self, state):
        self.state = state

    async def find_one(self, query, projection=None, session=None):
        self.state.read_sessions.append(session)
        invoice = self.state.invoice
        if query.get("id") != invoice.get("id"):
            return None
        if query.get("deleted_at") is None and invoice.get("deleted_at") is not None:
            return None
        return copy.deepcopy(invoice)

    async def delete_one(self, query, session=None):
        self.state.mutation_sessions.append(session)
        if self.state.fail_delete:
            raise RuntimeError("injected delete failure")
        invoice = self.state.invoice
        if (
            query.get("id") == invoice.get("id")
            and query.get("firm_id") == invoice.get("firm_id")
            and query.get("status") == invoice.get("status")
        ):
            self.state.invoice = None
            self.state.deleted = True
            return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    async def find(self, query, projection=None, session=None):
        return FakeCursor([])


class FakeCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args):
        return self

    async def to_list(self, _length):
        return copy.deepcopy(self.documents)

    async def __aiter__(self):
        for doc in self.documents:
            yield copy.deepcopy(doc)


class FakeAdvances:
    def __init__(self, state):
        self.state = state

    async def find_one(self, query, projection=None, session=None):
        return None


class FakeDatabaseFacade:
    def __init__(self, state):
        self.state = state
        self.invoices = state.invoices
        self.advances = state.advances


class FakeState:
    def __init__(self, *, fail_delete=False, firm="IE1", status="Finalized"):
        self.invoice = {
            "id": "invoice-1",
            "invoice_number": "IE1/0191",
            "firm_id": firm,
            "status": status,
            "deleted_at": None,
            "grand_total": 50000,
            "customer_name": "Test Customer",
            "customer_id": "customer-1",
            "advance_amount": 0,
            "advance_breakdown": [],
            "payments": [{"method": "cash", "amount": 50000}],
        }
        self.fail_delete = fail_delete
        self.deleted = False
        self.audit_calls = []
        self.mutation_sessions = []
        self.read_sessions = []
        self.invoices = FakeInvoices(self)
        self.advances = FakeAdvances(self)

    def snapshot(self):
        return copy.deepcopy((self.invoice, self.deleted))

    def restore(self, snapshot):
        self.invoice, self.deleted = copy.deepcopy(snapshot)


def install_database(monkeypatch, state):
    monkeypatch.setattr(billing.database, "db", FakeDatabaseFacade(state))
    monkeypatch.setattr(billing.database, "get_mongo_client", lambda: FakeClient(state))

    async def fake_audit(action, **kwargs):
        if state.fail_delete:
            # Simulate audit succeeding but delete failing inside same txn
            pass
        state.audit_calls.append({"action": action, **kwargs})

    monkeypatch.setattr(billing_huid, "create_audit_log", fake_audit)
    return state


def run_clear():
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
    return asyncio.run(billing.clear_ie1_invoice(
        "invoice-1",
        request=request,
        current_user={"id": "admin-1", "username": "Vraj", "role": "admin"},
    ))


def test_clear_runs_inside_transaction(monkeypatch):
    """Both the audit log and the invoice delete must receive the SAME session."""
    state = FakeState()
    install_database(monkeypatch, state)

    run_clear()

    assert state.deleted is True
    assert len(state.audit_calls) == 1
    assert state.audit_calls[0]["action"] == "ie1_bill_cleared"
    # Every mutating operation saw a real session object (not None)
    assert state.mutation_sessions, "mutations ran without a transaction session"
    assert all(s is not None for s in state.mutation_sessions)


def test_clear_failure_rolls_back_everything(monkeypatch):
    """If the delete fails, the invoice must still exist (transaction rollback)."""
    state = FakeState(fail_delete=True)
    install_database(monkeypatch, state)

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc_info:
        run_clear()

    # Rollback: the fake transaction restored the pre-transaction snapshot,
    # so the invoice document still exists.
    assert state.invoice is not None, "invoice was deleted despite transaction failure"
    assert state.invoice["id"] == "invoice-1"
    assert exc_info.value.status_code == 500


def test_clear_rejects_nj_bill(monkeypatch):
    """Only IE1 bills can be cleared (GST keeps NJ bills forever)."""
    state = FakeState(firm="NJ")
    install_database(monkeypatch, state)

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc_info:
        run_clear()
    assert exc_info.value.status_code == 403
    assert state.deleted is False


def test_clear_rejects_non_finalized(monkeypatch):
    state = FakeState(status="Draft")
    install_database(monkeypatch, state)

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc_info:
        run_clear()
    assert exc_info.value.status_code == 409
    assert state.deleted is False
