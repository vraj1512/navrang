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


class FakeInvoices:
    def __init__(self, db):
        self.db = db

    async def find_one(self, query, projection=None, session=None):
        invoice_number = query.get("invoice_number")
        if invoice_number is not None:
            if invoice_number in self.db.issued_invoice_numbers:
                return {"invoice_number": invoice_number, "status": "Finalized"}
            return None
        invoice = self.db.invoice
        if query.get("id") != invoice.get("id"):
            return None
        if query.get("deleted_at") is None and invoice.get("deleted_at") is not None:
            return None
        return copy.deepcopy(invoice)

    async def find_one_and_update(self, query, update, session=None, **_kwargs):
        self.db.mutation_sessions.append(session)
        allowed = query.get("status", {}).get("$in", [])
        if self.db.invoice.get("status") not in allowed:
            return None
        self.db.invoice.update(copy.deepcopy(update["$set"]))
        return copy.deepcopy(self.db.invoice)

    async def update_one(self, query, update, session=None):
        self.db.mutation_sessions.append(session)
        if self.db.fail_final_update:
            raise RuntimeError("injected final invoice update failure")
        if query.get("status") and self.db.invoice.get("status") != query["status"]:
            return SimpleNamespace(modified_count=0)
        self.db.invoice.update(copy.deepcopy(update["$set"]))
        return SimpleNamespace(modified_count=1)


class FakeStockItems:
    def __init__(self, db):
        self.db = db

    async def find_one(self, query, projection=None, session=None):
        self.db.read_sessions.append(session)
        stock = self.db.stock.get(query["id"])
        return copy.deepcopy(stock) if stock else None

    async def update_one(self, query, update, session=None):
        self.db.mutation_sessions.append(session)
        barcode = query["id"]
        stock = self.db.stock[barcode]
        if barcode == self.db.fail_stock_barcode:
            return SimpleNamespace(modified_count=0)
        if stock["status"] != "in_stock" or stock.get("invoice_id") is not None:
            return SimpleNamespace(modified_count=0)
        stock.update(copy.deepcopy(update["$set"]))
        return SimpleNamespace(modified_count=1)


class FakeCounters:
    def __init__(self, db):
        self.db = db

    async def find_one_and_update(self, _query, _update, session=None, **_kwargs):
        self.db.mutation_sessions.append(session)
        self.db.counter += 1
        return {"sequence_value": self.db.counter}


class FakeAdvanceCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args):
        return self

    async def to_list(self, _length):
        return copy.deepcopy(self.documents)


class FakeAdvances:
    def __init__(self, db):
        self.db = db

    async def delete_one(self, query, session=None):
        # Production purges fully consumed advances immediately (owner policy in
        # both the finalize sweep and the correction allocator), with a
        # remaining_amount {$lte: x} filter.
        for index, advance in enumerate(self.db.advances):
            matched = True
            for key, cond in query.items():
                if isinstance(cond, dict) and "$lte" in cond:
                    if not float(advance.get(key, 0) or 0) <= float(cond["$lte"]):
                        matched = False
                        break
                elif advance.get(key) != cond:
                    matched = False
                    break
            if matched:
                del self.db.advances[index]
                return SimpleNamespace(deleted_count=1, matched_count=1)
        return SimpleNamespace(deleted_count=0, matched_count=0)

    def find(self, query, projection=None, session=None):
        self.db.read_sessions.append(session)
        documents = [
            advance
            for advance in self.db.advances
            if advance.get("customer_id") == query.get("customer_id")
            and advance.get("status") == "Active"
        ]
        return FakeAdvanceCursor(documents)

    async def find_one(self, query, projection=None, session=None):
        return next((
            copy.deepcopy(advance)
            for advance in self.db.advances
            if all(advance.get(key) == value for key, value in query.items())
        ), None)

    async def insert_one(self, document, session=None):
        self.db.mutation_sessions.append(session)
        if self.db.fail_advance_insert:
            raise RuntimeError("injected advance insert failure")
        self.db.advances.append(copy.deepcopy(document))
        return SimpleNamespace(inserted_id=document["id"])

    async def find_one_and_update(self, query, update, session=None, **_kwargs):
        self.db.mutation_sessions.append(session)
        if self.db.fail_advance_deduction:
            raise RuntimeError("injected advance deduction failure")
        advance = next((item for item in self.db.advances if item["id"] == query["id"]), None)
        if not advance or advance.get("status") != "Active":
            return None
        if "$inc" not in update:
            if advance.get("remaining_amount") is not None:
                return None
            advance.update(copy.deepcopy(update.get("$set", {})))
            return copy.deepcopy(advance)
        deduct = -update["$inc"]["remaining_amount"]
        if advance.get("remaining_amount", 0) < deduct:
            return None
        if self.db.invoice["id"] in advance.get("used_in_invoices", []):
            return None
        advance["remaining_amount"] -= deduct
        advance["used_amount"] = advance.get("used_amount", 0) + deduct
        advance.setdefault("used_in_invoices", []).append(self.db.invoice["id"])
        advance.update(copy.deepcopy(update.get("$set", {})))
        return copy.deepcopy(advance)

    async def update_one(self, query, update, session=None):
        self.db.mutation_sessions.append(session)
        advance = next(item for item in self.db.advances if item["id"] == query["id"])
        advance.update(copy.deepcopy(update["$set"]))
        return SimpleNamespace(modified_count=1)


class FakeDatabase:
    def __init__(
        self,
        *,
        advance_amount=40,
        advance_payment_method=None,
        existing_advance=100,
        fail_stock_barcode=None,
        fail_advance_insert=False,
        fail_advance_deduction=False,
        fail_final_update=False,
        issued_invoice_numbers=None,
    ):
        self.invoice = {
            "id": "invoice-1",
            "status": "Draft",
            "firm_id": "NJ",
            "deleted_at": None,
            "customer_id": "customer-1",
            "customer_name": "Vraj",
            "customer_phone": "9999999999",
            "items": [
                {"barcode": "14001", "net_weight": 5, "metal_rate": 6000, "purity": "22K"},
                {"barcode": "14002", "net_weight": 4, "metal_rate": 6000, "purity": "22K"},
            ],
            "payments": [{"amount": 10}],
            "grand_total": 200,
            "advance_amount": advance_amount,
            "advance_payment_method": advance_payment_method,
            "balance_due": 150,
        }
        self.stock = {
            "14001": {
                "id": "14001", "status": "in_stock", "invoice_id": None,
                "net_weight_grams": 5, "purity": "22K", "deleted_at": None,
            },
            "14002": {
                "id": "14002", "status": "in_stock", "invoice_id": None,
                "net_weight_grams": 4, "purity": "22K", "deleted_at": None,
            },
        }
        self.advances = []
        if existing_advance:
            self.advances.append({
                "id": "advance-1",
                "customer_id": "customer-1",
                "firm_id": "NJ",
                "amount": existing_advance,
                "remaining_amount": existing_advance,
                "used_amount": 0,
                "used_in_invoices": [],
                "status": "Active",
                "created_at": "2026-01-01T00:00:00+05:30",
            })
        self.counter = 0
        self.issued_invoice_numbers = set(issued_invoice_numbers or [])
        self.fail_stock_barcode = fail_stock_barcode
        self.fail_advance_insert = fail_advance_insert
        self.fail_advance_deduction = fail_advance_deduction
        self.fail_final_update = fail_final_update
        self.mutation_sessions = []
        self.read_sessions = []
        self.invoices = FakeInvoices(self)
        self.stock_items = FakeStockItems(self)
        self.counters = FakeCounters(self)
        self.advances_collection = FakeAdvances(self)

    @property
    def advances_api(self):
        return self.advances_collection

    def snapshot(self):
        return copy.deepcopy((self.invoice, self.stock, self.advances, self.counter))

    def restore(self, snapshot):
        self.invoice, self.stock, self.advances, self.counter = copy.deepcopy(snapshot)


class FakeDatabaseFacade:
    def __init__(self, state):
        self.state = state
        self.invoices = state.invoices
        self.stock_items = state.stock_items
        self.counters = state.counters
        self.advances = state.advances_api


class FakeTransaction:
    def __init__(self, state):
        self.state = state

    async def __aenter__(self):
        self.snapshot = self.state.snapshot()
        return self

    async def __aexit__(self, exc_type, *_args):
        if exc_type is not None:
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


def install_database(monkeypatch, **kwargs):
    state = FakeDatabase(**kwargs)
    monkeypatch.setattr(billing.database, "db", FakeDatabaseFacade(state))
    monkeypatch.setattr(billing.database, "get_mongo_client", lambda: FakeClient(state))
    monkeypatch.setattr(billing, "create_audit_log", AsyncMock())
    return state


def finalize(state, key="checkout-1"):
    request = SimpleNamespace(headers={"Idempotency-Key": key}, query_params={})
    return asyncio.run(billing.finalize_invoice(
        "invoice-1",
        request=request,
        firm_id="NJ",
        current_user={"id": "admin-1", "username": "Vraj", "role": "admin"},
    ))


def business_state(state):
    return copy.deepcopy((state.invoice, state.stock, state.advances, state.counter))


def test_stock_claim_failure_rolls_back_invoice_counter_and_advance(monkeypatch):
    state = install_database(monkeypatch, fail_stock_barcode="14002")
    before = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state)

    assert exc_info.value.status_code == 409
    assert business_state(state) == before


def test_advance_insert_failure_rolls_back_stock_and_invoice_number(monkeypatch):
    state = install_database(
        monkeypatch,
        advance_amount=40,
        advance_payment_method="Cash",
        existing_advance=0,
        fail_advance_insert=True,
    )
    before = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state)

    assert exc_info.value.status_code == 500
    assert business_state(state) == before


@pytest.mark.parametrize("failure", ["deduction", "final_update"])
def test_late_failure_rolls_back_stock_counter_and_advance(monkeypatch, failure):
    state = install_database(
        monkeypatch,
        fail_advance_deduction=failure == "deduction",
        fail_final_update=failure == "final_update",
    )
    before = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state)

    assert exc_info.value.status_code == 500
    assert business_state(state) == before


def test_same_key_replay_returns_same_invoice_without_second_money_change(monkeypatch):
    state = install_database(monkeypatch)

    first = finalize(state, "stable-key")
    after_first = business_state(state)
    replay = finalize(state, "stable-key")

    assert replay["invoice_number"] == first["invoice_number"] == "NJ/1/INV/0001"
    assert business_state(state) == after_first
    assert state.counter == 1
    assert state.advances[0]["remaining_amount"] == 60
    assert state.advances[0]["used_in_invoices"] == ["invoice-1"]


def test_finalize_skips_issued_number_when_counter_is_stale(monkeypatch):
    state = install_database(
        monkeypatch,
        issued_invoice_numbers={"NJ/1/INV/0001"},
    )

    result = finalize(state)

    assert result["invoice_number"] == "NJ/1/INV/0002"
    assert state.counter == 2


def test_different_key_cannot_finalize_completed_invoice(monkeypatch):
    state = install_database(monkeypatch)
    finalize(state, "first-key")
    after_first = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state, "different-key")

    assert exc_info.value.status_code == 400
    assert business_state(state) == after_first


def test_audit_failure_after_commit_still_returns_finalized_invoice(monkeypatch):
    state = install_database(monkeypatch)
    billing.create_audit_log.side_effect = RuntimeError("audit unavailable")

    result = finalize(state)

    assert result["status"] == "Finalized"
    assert state.invoice["status"] == "Finalized"
    assert state.counter == 1


def test_every_transaction_mutation_uses_the_same_session(monkeypatch):
    state = install_database(monkeypatch)

    finalize(state)

    sessions = state.mutation_sessions + state.read_sessions
    assert sessions
    assert all(session is sessions[0] and session is not None for session in sessions)


@pytest.mark.parametrize(
    "field,value,detail",
    [
        ("grand_total", float("nan"), "finite"),
        ("advance_amount", float("inf"), "finite"),
        ("payments", [{"amount": -1}], "finite"),
        ("firm_id", "XYZ", "unsupported firm"),
    ],
)
def test_finalize_rejects_nonfinite_money_and_unknown_stored_firm(field, value, detail):
    invoice = {
        "id": "invoice-1",
        "status": "Draft",
        "firm_id": "NJ",
        "items": [{"description": "Manual", "is_unstock": True}],
        "payments": [],
        "grand_total": 100,
        "advance_amount": 0,
    }
    invoice[field] = value

    with pytest.raises(billing.HTTPException) as exc_info:
        billing._validate_invoice_for_finalization(invoice, "NJ", "key-1")

    assert exc_info.value.status_code in {400, 409}
    assert detail in exc_info.value.detail.lower()


def test_finalize_rejects_client_stock_identity_weight_or_purity_mismatch(monkeypatch):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14001",
        "net_weight_grams": 5,
        "purity": "22K",
        "deleted_at": None,
    }))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))

    for item, expected in [
        ({"barcode": "14001", "item_id": "wrong", "net_weight": 5, "purity": "22K"}, "identity"),
        ({"barcode": "14001", "item_id": "14001", "net_weight": 4, "purity": "22K"}, "weight"),
        ({"barcode": "14001", "item_id": "14001", "net_weight": 5, "purity": "18K"}, "purity"),
    ]:
        with pytest.raises(billing.HTTPException) as exc_info:
            asyncio.run(billing._validate_invoice_stock_records_in_session([item], session=object()))
        assert expected in exc_info.value.detail.lower()


def test_finalize_uses_all_customer_advances_beyond_first_hundred(monkeypatch):
    state = install_database(monkeypatch, advance_amount=101, existing_advance=1)
    for index in range(2, 102):
        state.advances.append({
            "id": f"advance-{index}",
            "customer_id": "customer-1",
            "firm_id": "NJ",
            "amount": 1,
            "remaining_amount": 1,
            "used_amount": 0,
            "used_in_invoices": [],
            "status": "Active",
            "created_at": f"2026-01-01T00:{index % 60:02d}:00+05:30",
        })

    result = finalize(state)

    assert result["advance_amount"] == 101
    assert len(result["advance_breakdown"]) == 101
    assert sum(advance["remaining_amount"] for advance in state.advances) == 0


@pytest.mark.parametrize(
    "changes",
    [
        {"remaining_amount": float("inf")},
        {"used_amount": float("nan")},
        {"amount": 100, "remaining_amount": 80, "used_amount": 30},
    ],
)
def test_finalize_rejects_corrupt_stored_advance_balances(monkeypatch, changes):
    state = install_database(monkeypatch)
    state.advances[0].update(changes)
    before = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state)

    assert exc_info.value.status_code == 409
    assert business_state(state) == before


def test_finalize_rejects_overflowing_total_active_advance_balance(monkeypatch):
    state = install_database(monkeypatch, existing_advance=0)
    state.advances = [
        {
            "id": f"advance-{index}",
            "customer_id": "customer-1",
            "firm_id": "NJ",
            "amount": 1e308,
            "remaining_amount": 1e308,
            "used_amount": 0,
            "used_in_invoices": [],
            "status": "Active",
            "created_at": f"2026-01-0{index}T00:00:00+05:30",
        }
        for index in (1, 2)
    ]
    before = business_state(state)

    with pytest.raises(billing.HTTPException) as exc_info:
        finalize(state)

    assert exc_info.value.status_code == 409
    assert "totaled" in exc_info.value.detail
    assert business_state(state) == before


def test_finalize_normalizes_legacy_advance_before_deducting(monkeypatch):
    state = install_database(monkeypatch)
    state.advances[0].pop("remaining_amount")
    state.advances[0]["used_amount"] = 25

    result = finalize(state)

    assert result["advance_amount"] == 40
    assert state.advances[0]["remaining_amount"] == 35
    assert state.advances[0]["used_amount"] == 65
    assert state.advances[0]["used_in_invoices"] == ["invoice-1"]
    assert all(session is not None for session in state.mutation_sessions)
