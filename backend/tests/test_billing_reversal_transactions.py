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

from app.routers import billing


class Cursor:
    def __init__(self, documents):
        self.documents = documents

    async def to_list(self, _length):
        return copy.deepcopy(self.documents)


class Invoices:
    def __init__(self, state):
        self.state = state

    async def find_one(self, query, projection=None, session=None):
        invoice = self.state.invoice
        if query.get("id") != invoice.get("id"):
            return None
        if "status" in query and invoice.get("status") != query["status"]:
            return None
        if query.get("deleted_at") is None and invoice.get("deleted_at") is not None:
            return None
        return copy.deepcopy(invoice)

    async def update_one(self, query, update, session=None):
        self.state.sessions.append(session)
        if query.get("id") != self.state.invoice.get("id"):
            return SimpleNamespace(modified_count=0)
        if "status" in query and self.state.invoice.get("status") != query["status"]:
            return SimpleNamespace(modified_count=0)
        if self.state.fail_invoice_update and query.get("status") == "Finalized":
            raise RuntimeError("injected invoice transition failure")
        self.state.invoice.update(copy.deepcopy(update.get("$set", {})))
        for key in update.get("$unset", {}):
            self.state.invoice.pop(key, None)
        pull = update.get("$pull", {})
        if "connected_bills" in pull:
            self.state.invoice["connected_bills"] = [
                value for value in self.state.invoice.get("connected_bills", [])
                if value != pull["connected_bills"]
            ]
        return SimpleNamespace(modified_count=1)

    async def delete_one(self, *_args, **_kwargs):
        raise AssertionError("finalized invoice must not be hard-deleted")


class StockItems:
    def __init__(self, state):
        self.state = state

    async def update_one(self, query, update, session=None):
        self.state.sessions.append(session)
        stock = self.state.stock
        if stock["id"] != query["id"] or stock["status"] != query["status"]:
            return SimpleNamespace(modified_count=0)
        if stock.get("invoice_id") != query.get("invoice_id"):
            return SimpleNamespace(modified_count=0)
        stock.update(copy.deepcopy(update["$set"]))
        for key in update.get("$unset", {}):
            stock.pop(key, None)
        return SimpleNamespace(modified_count=1)


class Advances:
    def __init__(self, state):
        self.state = state

    def find(self, query, projection=None, session=None):
        documents = []
        if query.get("used_in_invoices") in self.state.advance.get("used_in_invoices", []):
            documents.append(self.state.advance)
        return Cursor(documents)

    async def find_one(self, query, projection=None, session=None):
        self.state.sessions.append(session)
        if self._matches(query):
            return copy.deepcopy(self.state.advance)
        return None

    def _matches(self, query):
        advance = self.state.advance
        for key, expected in query.items():
            if key == "$or":
                if not any(self._matches(option) for option in expected):
                    return False
                continue
            if key == "used_in_invoices":
                if expected not in advance.get(key, []):
                    return False
                continue
            if isinstance(expected, dict) and "$exists" in expected:
                if (key in advance) != expected["$exists"]:
                    return False
                continue
            if advance.get(key) != expected:
                return False
        return True

    async def update_one(self, query, update, session=None):
        self.state.sessions.append(session)
        advance = self.state.advance
        if not self._matches(query):
            return SimpleNamespace(modified_count=0)
        advance.update(copy.deepcopy(update["$set"]))
        advance["used_in_invoices"] = [
            value for value in advance.get("used_in_invoices", [])
            if value != update["$pull"]["used_in_invoices"]
        ]
        invoice_id = update["$pull"]["usage_records"]["invoice_id"]
        advance["usage_records"] = [
            usage for usage in advance.get("usage_records", [])
            if usage.get("invoice_id") != invoice_id
        ]
        return SimpleNamespace(modified_count=1)


class Counters:
    def __init__(self, state):
        self.state = state

    async def find_one_and_update(self, query, _update, session=None, **_kwargs):
        self.state.sessions.append(session)
        key = query["_id"]
        self.state.counters[key] = self.state.counters.get(key, 0) + 1
        return {"sequence_value": self.state.counters[key]}


class EmptyCashfreeRequests:
    async def find_one(self, _query, session=None):
        return None


class State:
    def __init__(self, fail_invoice_update=False):
        self.invoice = {
            "id": "invoice-1",
            "status": "Finalized",
            "firm_id": "NJ",
            "deleted_at": None,
            "invoice_number": "NJ/1/INV/0001",
            "quotation_number": "NJ/1/QUO/0001",
            "items": [{"barcode": "14001", "is_unstock": False}],
            "advance_amount": 40,
            "advance_breakdown": [
                {"advance_id": "advance-1", "amount": 15, "idempotency_key": "use-1"},
                {"advance_id": "advance-1", "amount": 25, "idempotency_key": "use-2"},
            ],
            "grand_total": 200,
            "customer_name": "Vraj",
            "connected_bills": [],
        }
        self.stock = {
            "id": "14001",
            "status": "sold",
            "invoice_id": "invoice-1",
            "sold_at": "2026-07-22T12:00:00+05:30",
        }
        self.advance = {
            "id": "advance-1",
            "status": "Used",
            "amount": 100,
            "remaining_amount": 60,
            "used_amount": 40,
            "used_in_invoices": ["invoice-1"],
            "usage_records": [
                {"invoice_id": "invoice-1", "amount": 15, "idempotency_key": "use-1"},
                {"invoice_id": "invoice-1", "amount": 25, "idempotency_key": "use-2"},
            ],
        }
        self.counters = {}
        self.fail_invoice_update = fail_invoice_update
        self.sessions = []
        self.invoices = Invoices(self)
        self.stock_items = StockItems(self)
        self.advances = Advances(self)
        self.counters_api = Counters(self)

    def snapshot(self):
        return copy.deepcopy((self.invoice, self.stock, self.advance, self.counters))

    def restore(self, snapshot):
        self.invoice, self.stock, self.advance, self.counters = copy.deepcopy(snapshot)


class Db:
    def __init__(self, state):
        self.invoices = state.invoices
        self.stock_items = state.stock_items
        self.advances = state.advances
        self.counters = state.counters_api
        self.cashfree_payment_requests = EmptyCashfreeRequests()


class Session:
    def __init__(self, state):
        self.state = state

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    async def with_transaction(self, callback):
        snapshot = self.state.snapshot()
        try:
            return await callback(self)
        except Exception:
            self.state.restore(snapshot)
            raise


class Client:
    def __init__(self, state):
        self.state = state

    async def start_session(self):
        return Session(self.state)


def install(monkeypatch, *, fail_invoice_update=False, audit_failure=False):
    state = State(fail_invoice_update=fail_invoice_update)
    monkeypatch.setattr(billing.database, "db", Db(state))
    monkeypatch.setattr(billing.database, "get_mongo_client", lambda: Client(state))
    audit = AsyncMock()
    if audit_failure:
        audit.side_effect = RuntimeError("audit unavailable")
    monkeypatch.setattr(billing, "create_audit_log", audit)
    return state


async def run_helper(operation, state):
    session = Session(state)
    if operation == "delete":
        return await session.with_transaction(
            lambda active: billing._delete_finalized_invoice_in_transaction(
                "invoice-1",
                "NJ",
                {"id": "admin-1", "username": "Vraj"},
                # DELETE /invoices/{id} defaults restore_stock=True and the test
                # asserts the tag lands back in_stock, so mirror the endpoint.
                True,
                session=active,
            )
        )
    return await session.with_transaction(
        lambda active: billing._convert_finalized_to_estimate_in_transaction(
            "invoice-1", "NJ", session=active,
        )
    )


@pytest.mark.parametrize("operation", ["delete", "estimate"])
def test_reversal_restores_exact_money_and_removes_retry_records_once(monkeypatch, operation):
    state = install(monkeypatch)

    asyncio.run(run_helper(operation, state))
    after_first = state.snapshot()

    assert state.stock["status"] == "in_stock"
    assert state.advance["remaining_amount"] == 100
    assert state.advance["used_amount"] == 0
    assert state.advance["used_in_invoices"] == []
    assert state.advance["usage_records"] == []
    assert state.invoice["status"] == ("Cancelled" if operation == "delete" else "Estimate")
    assert state.sessions and all(session is state.sessions[0] for session in state.sessions)

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(run_helper(operation, state))

    assert exc_info.value.status_code == 409
    assert state.snapshot() == after_first


@pytest.mark.parametrize("operation", ["delete", "estimate"])
def test_late_invoice_transition_failure_rolls_back_stock_money_and_counters(monkeypatch, operation):
    state = install(monkeypatch, fail_invoice_update=True)
    before = state.snapshot()

    with pytest.raises(RuntimeError, match="injected invoice transition failure"):
        asyncio.run(run_helper(operation, state))

    assert state.snapshot() == before


@pytest.mark.parametrize("operation", ["delete", "estimate"])
def test_post_commit_audit_failure_does_not_fail_reversal(monkeypatch, operation):
    state = install(monkeypatch, audit_failure=True)
    request = SimpleNamespace(headers={}, query_params={})
    user = {"id": "admin-1", "username": "Vraj", "role": "admin"}

    if operation == "delete":
        result = asyncio.run(billing.delete_invoice(
            "invoice-1", request=request, firm_id="NJ", current_user=user,
        ))
        assert result == {"message": "Invoice deleted"}
        assert state.invoice["status"] == "Cancelled"
    else:
        result = asyncio.run(billing.convert_finalized_to_estimate(
            "invoice-1", request=request, firm_id="NJ", current_user=user,
        ))
        assert result["status"] == "Estimate"


@pytest.mark.parametrize("operation", ["delete", "estimate"])
@pytest.mark.parametrize(
    "corrupt",
    [
        "nonfinite_breakdown",
        "insufficient_used",
        "inconsistent_original",
        "nonfinite_legacy",
    ],
)
def test_reversal_rejects_corrupt_advance_money(monkeypatch, operation, corrupt):
    state = install(monkeypatch)
    if corrupt == "nonfinite_breakdown":
        state.invoice["advance_breakdown"][0]["amount"] = float("inf")
    elif corrupt == "insufficient_used":
        state.advance["used_amount"] = 20
        state.advance["remaining_amount"] = 80
    elif corrupt == "inconsistent_original":
        state.advance["amount"] = 90
    else:
        state.invoice["advance_breakdown"] = []
        state.invoice["advance_amount"] = float("inf")
    before = state.snapshot()

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(run_helper(operation, state))

    assert exc_info.value.status_code == 409
    assert state.snapshot() == before


@pytest.mark.parametrize("operation", ["delete", "estimate"])
def test_reversal_rejects_unknown_firm_namespace(monkeypatch, operation):
    state = install(monkeypatch)
    request = SimpleNamespace(headers={}, query_params={})
    user = {"id": "admin-1", "username": "Vraj", "role": "admin"}
    before = state.snapshot()

    with pytest.raises(billing.HTTPException) as exc_info:
        if operation == "delete":
            asyncio.run(billing.delete_invoice(
                "invoice-1", request=request, firm_id="XYZ", current_user=user,
            ))
        else:
            asyncio.run(billing.convert_finalized_to_estimate(
                "invoice-1", request=request, firm_id="XYZ", current_user=user,
            ))

    assert exc_info.value.status_code == 400
    assert "Unsupported firm" in exc_info.value.detail
    assert state.snapshot() == before


@pytest.mark.parametrize("operation", ["delete", "estimate"])
def test_reversal_rejects_verified_cashfree_invoice(monkeypatch, operation):
    state = install(monkeypatch)
    state.invoice["payments"] = [{
        "method": "UPI",
        "amount": 200,
        "source": "cashfree",
        "verified": True,
        "cf_payment_id": "cf-1",
    }]
    before = state.snapshot()

    with pytest.raises(billing.HTTPException, match="verified Cashfree"):
        asyncio.run(run_helper(operation, state))

    assert state.snapshot() == before
