import asyncio
import copy
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError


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

from app.models.billing import (
    FinalizedInvoiceCorrection,
    FinalizedInvoicePaymentAppend,
    FinalizedInvoiceSplit,
)
from app.routers import billing


def _matches(document, query):
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches(document, option) for option in expected):
                return False
            continue
        actual = document
        for part in key.split("."):
            if not isinstance(actual, dict) or part not in actual:
                actual = None
                break
            actual = actual[part]
        if isinstance(expected, dict):
            if "$in" in expected and actual not in expected["$in"]:
                return False
            if "$gte" in expected and (actual is None or actual < expected["$gte"]):
                return False
            if "$ne" in expected:
                if isinstance(actual, list) and expected["$ne"] in actual:
                    return False
                if not isinstance(actual, list) and actual == expected["$ne"]:
                    return False
            if "$exists" in expected and ((key in document) != expected["$exists"]):
                return False
            continue
        if isinstance(actual, list):
            if expected not in actual:
                return False
        elif actual != expected:
            return False
    return True


def _apply_update(document, update):
    document.update(copy.deepcopy(update.get("$set", {})))
    for key in update.get("$unset", {}):
        document.pop(key, None)
    for key, amount in update.get("$inc", {}).items():
        document[key] = document.get(key, 0) + amount
    for key, value in update.get("$addToSet", {}).items():
        values = document.setdefault(key, [])
        if value not in values:
            values.append(copy.deepcopy(value))
    for key, value in update.get("$pull", {}).items():
        values = document.get(key, [])
        if isinstance(value, dict):
            document[key] = [item for item in values if not _matches(item, value)]
        else:
            document[key] = [item for item in values if item != value]


class Cursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args):
        return self

    async def to_list(self, _length):
        return copy.deepcopy(self.documents)


class Collection:
    def __init__(self, state, name):
        self.state = state
        self.name = name

    @property
    def documents(self):
        return getattr(self.state, self.name)

    async def find_one(self, query, projection=None, session=None):
        self.state.sessions.append(session)
        return next((copy.deepcopy(doc) for doc in self.documents if _matches(doc, query)), None)

    def find(self, query, projection=None, session=None):
        self.state.sessions.append(session)
        return Cursor([doc for doc in self.documents if _matches(doc, query)])

    async def insert_one(self, document, session=None):
        self.state.sessions.append(session)
        if self.name == "invoices" and self.state.fail_new_invoice_insert:
            raise RuntimeError("injected new invoice insert failure")
        if self.name == "invoices" and document.get("status") == "Finalized":
            duplicate = next((
                invoice
                for invoice in self.documents
                if invoice.get("status") == "Finalized"
                and invoice.get("invoice_number") == document.get("invoice_number")
            ), None)
            if duplicate:
                raise DuplicateKeyError("duplicate finalized invoice number")
        self.documents.append(copy.deepcopy(document))
        return SimpleNamespace(inserted_id=document.get("id"))

    async def update_one(self, query, update, session=None):
        self.state.sessions.append(session)
        document = next((doc for doc in self.documents if _matches(doc, query)), None)
        if not document:
            return SimpleNamespace(modified_count=0)
        _apply_update(document, update)
        return SimpleNamespace(modified_count=1)

    async def delete_one(self, query, session=None):
        # Production prunes consumed advance rows during allocation
        # (_allocate_invoice_advances_in_session).
        self.state.sessions.append(session)
        for index, document in enumerate(self.documents):
            if _matches(document, query):
                del self.documents[index]
                return SimpleNamespace(deleted_count=1, matched_count=1)
        return SimpleNamespace(deleted_count=0, matched_count=0)

    async def find_one_and_update(self, query, update, session=None, **_kwargs):
        self.state.sessions.append(session)
        document = next((doc for doc in self.documents if _matches(doc, query)), None)
        if not document:
            return None
        if self.name == "invoices" and self.state.fail_source_invoice_update:
            raise RuntimeError("injected source invoice update failure")
        _apply_update(document, update)
        return copy.deepcopy(document)


class Counters:
    def __init__(self, state):
        self.state = state

    async def find_one_and_update(self, query, update, session=None, **_kwargs):
        self.state.sessions.append(session)
        key = query["_id"]
        self.state.counters[key] = self.state.counters.get(key, 0) + update["$inc"]["sequence_value"]
        return {"sequence_value": self.state.counters[key]}


class State:
    def __init__(self):
        self.invoices = [_invoice()]
        self.stock_items = [
            _stock("A", 1, "invoice-1"),
            _stock("B", 2, "invoice-1"),
            _stock("C", 3, "invoice-1"),
            _stock("D", 3, None),
        ]
        self.advances = [{
            "id": "advance-old",
            "customer_id": "customer-1",
            "firm_id": "NJ",
            "amount": 1000,
            "remaining_amount": 400,
            "used_amount": 600,
            "status": "Active",
            "used_in_invoices": ["invoice-1"],
            "usage_records": [{"invoice_id": "invoice-1", "invoice_number": "NJ/1/INV/0082", "amount": 600}],
            "created_at": "2026-01-01T00:00:00+05:30",
        }]
        self.invoice_revisions = []
        self.audit_logs = []
        self.customers = []
        self.cashfree_payment_requests = []
        self.counters = {"invoice_number_NJ": 82}
        self.fail_source_invoice_update = False
        self.fail_new_invoice_insert = False
        self.sessions = []

    def snapshot(self):
        return copy.deepcopy((
            self.invoices,
            self.stock_items,
            self.advances,
            self.invoice_revisions,
            self.audit_logs,
            self.customers,
            self.cashfree_payment_requests,
            self.counters,
        ))

    def restore(self, snapshot):
        (
            self.invoices,
            self.stock_items,
            self.advances,
            self.invoice_revisions,
            self.audit_logs,
            self.customers,
            self.cashfree_payment_requests,
            self.counters,
        ) = copy.deepcopy(snapshot)


class Database:
    def __init__(self, state):
        self.invoices = Collection(state, "invoices")
        self.stock_items = Collection(state, "stock_items")
        self.advances = Collection(state, "advances")
        self.invoice_revisions = Collection(state, "invoice_revisions")
        self.audit_logs = Collection(state, "audit_logs")
        self.customers = Collection(state, "customers")
        self.cashfree_payment_requests = Collection(state, "cashfree_payment_requests")
        self.counters = Counters(state)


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


def _item(barcode, weight, making, *, other=0, ghat=0, addon=0):
    return {
        "item_id": barcode,
        "barcode": barcode,
        "description": f"Item {barcode}",
        "qty": 1,
        "hsn": "7113",
        "purity": "22K",
        "gross_weight": weight,
        "less_weight": 0,
        "net_weight": weight,
        "metal_rate": 1000,
        "making_charge_type": "Fixed",
        "making_charge_rate": making,
        "making_charge_amount": making,
        "ghat_type": "amount" if ghat else None,
        "ghat_value": ghat,
        "ghat_amount": ghat,
        "addons": [{"addon_type": "Other", "label": "Polish", "quantity": 1, "weight": 0, "rate": 0, "amount": addon}] if addon else [],
        "addons_total": addon,
        "stone_charge": addon,
        "other_charges": other,
        "is_unstock": False,
        "huid": f"HUID{barcode}",
        "huid_exempt": False,
        "item_images": [],
    }


def _invoice():
    items = [
        _item("A", 1, 100, other=30, ghat=50, addon=20),
        _item("B", 2, 200),
        _item("C", 3, 300),
    ]
    rebuilt = billing._recalculate_invoice_money(
        items,
        firm_id="NJ",
        tax_mode="none",
        discount_percent=None,
        discount_amount=100,
    )
    return {
        "id": "invoice-1",
        "invoice_number": "NJ/1/INV/0082",
        "status": "Finalized",
        "firm_id": "NJ",
        "deleted_at": None,
        "customer_id": "customer-1",
        "customer_name": "Rajabhai Muliyasiya",
        "customer_whatsapp": "9999999999",
        "customer_community": "Patel",
        "created_at": "2026-08-01T00:00:00+05:30",
        "updated_at": "2026-08-01T12:00:00+05:30",
        "items": rebuilt["items"],
        "subtotal": rebuilt["subtotal"],
        "discount_percent": None,
        "discount_amount": rebuilt["discount_amount"],
        "tax_details": rebuilt["tax_details"],
        "grand_total": rebuilt["grand_total"],
        "round_off": rebuilt["round_off"],
        "payments": [{"method": "Cash", "amount": 3000, "reference_number": "P-1"}],
        "advance_amount": 600,
        "advance_breakdown": [{"advance_id": "advance-old", "amount": 600}],
        "advance_payment_method": "Cash",
        "advance_reference": "ADV-1",
        "balance_due": rebuilt["grand_total"] - 3600,
        "connected_bills": [],
        "revision": 0,
    }


def _stock(barcode, weight, invoice_id):
    return {
        "id": barcode,
        "deleted_at": None,
        "status": "sold" if invoice_id else "in_stock",
        "invoice_id": invoice_id,
        "net_weight_grams": weight,
        "purity": "22K",
        "sold_at": "2026-08-01T12:00:00+05:30" if invoice_id else None,
    }


def _install(monkeypatch):
    state = State()
    monkeypatch.setattr(billing.database, "db", Database(state))
    return state


def _run_correction(state, **changes):
    request = FinalizedInvoiceCorrection(
        expected_updated_at=state.invoices[0]["updated_at"],
        **changes,
    )
    session = Session(state)
    return asyncio.run(session.with_transaction(
        lambda active: billing._correct_finalized_invoice_in_transaction(
            "invoice-1",
            "NJ",
            request,
            {"id": "admin-1", "username": "Vraj", "role": "admin"},
            session=active,
        )
    ))


def _run_split(state, key="split-1", **changes):
    defaults = {
        "expected_updated_at": state.invoices[0]["updated_at"],
        "item_indexes": [1, 2],
        "new_invoice_discount_amount": 0,
        "new_invoice_advance_amount": 500,
        "payment_allocations": [{"payment_index": 0, "amount": 2500}],
    }
    defaults.update(changes)
    request = FinalizedInvoiceSplit(
        **defaults,
    )
    session = Session(state)
    return asyncio.run(session.with_transaction(
        lambda active: billing._split_finalized_invoice_in_transaction(
            "invoice-1",
            "NJ",
            request,
            key,
            {"id": "admin-1", "username": "Vraj", "role": "admin"},
            session=active,
        )
    ))


def test_correction_recalculates_all_charges_payments_and_keeps_advance_breakdown(monkeypatch):
    state = _install(monkeypatch)
    items = copy.deepcopy(state.invoices[0]["items"])
    items[0]["other_charges"] = 80
    advances_before = copy.deepcopy(state.advances)

    updated = _run_correction(
        state,
        items=items,
        discount_amount=150,
        tax_mode="none",
        payments=[{"method": "Cash", "amount": 3100, "reference_number": "P-2"}],
        advance_amount=600,
        customer_community="Patidar",
    )

    assert updated["invoice_number"] == "NJ/1/INV/0082"
    assert updated["items"][0]["ghat_amount"] == 50
    assert updated["items"][0]["addons_total"] == 20
    assert updated["items"][0]["other_charges"] == 80
    assert updated["grand_total"] == 6600
    assert updated["balance_due"] == 2900
    assert updated["advance_breakdown"] == [{"advance_id": "advance-old", "amount": 600}]
    assert state.advances == advances_before
    assert state.invoice_revisions[0]["operation"] == "correction"
    assert state.invoice_revisions[0]["before"]["grand_total"] == 6600
    assert state.invoice_revisions[0]["after"]["payments"][0]["amount"] == 3100


def test_correction_releases_removed_stock_and_claims_replacement_atomically(monkeypatch):
    state = _install(monkeypatch)
    items = copy.deepcopy(state.invoices[0]["items"])
    items[2] = _item("D", 3, 300)

    _run_correction(state, items=items, tax_mode="none")

    stock = {item["id"]: item for item in state.stock_items}
    assert stock["C"]["status"] == "in_stock"
    assert stock["C"].get("invoice_id") is None
    assert stock["D"]["status"] == "sold"
    assert stock["D"]["invoice_id"] == "invoice-1"


def test_customer_change_restores_old_advance_and_uses_cross_firm_credit(monkeypatch):
    state = _install(monkeypatch)
    state.advances.append({
        "id": "advance-new",
        "customer_id": "customer-2",
        "firm_id": "IE1",
        "amount": 600,
        "remaining_amount": 600,
        "used_amount": 0,
        "status": "Active",
        "used_in_invoices": [],
        "usage_records": [],
        "created_at": "2026-01-02T00:00:00+05:30",
    })

    updated = _run_correction(
        state,
        customer_id="customer-2",
        customer_name="New Customer",
        advance_amount=600,
    )

    advances = {item["id"]: item for item in state.advances}
    assert advances["advance-old"]["remaining_amount"] == 1000
    assert advances["advance-old"]["used_amount"] == 0
    # The new advance is consumed to zero and the allocator purges it on the
    # spot (owner policy), so it must be GONE; the breakdown below keeps its
    # provenance.
    assert "advance-new" not in advances
    # The breakdown records the SOURCE firm so a cancellation recreates the
    # advance in IE1 rather than NJ.
    assert updated["advance_breakdown"] == [
        {"advance_id": "advance-new", "amount": 600, "firm_id": "IE1"}
    ]


@pytest.mark.parametrize("lock", ["stale", "irn", "cashfree", "cashfree_request"])
def test_correction_rejects_stale_or_externally_locked_invoice(monkeypatch, lock):
    state = _install(monkeypatch)
    expected = state.invoices[0]["updated_at"]
    if lock == "stale":
        expected = "2026-07-01T00:00:00+05:30"
    elif lock == "irn":
        state.invoices[0]["irn"] = "X" * 64
    elif lock == "cashfree":
        state.invoices[0]["payments"] = [{
            "method": "UPI", "amount": 3000, "source": "cashfree", "provider": "cashfree",
            "verified": True, "cf_payment_id": "cf-1",
        }]
    else:
        state.cashfree_payment_requests.append({
            "invoice_id": "invoice-1", "firm_id": "NJ", "status": "ACTIVE",
        })
    before = state.snapshot()
    request = FinalizedInvoiceCorrection(expected_updated_at=expected, notes="blocked")

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing._correct_finalized_invoice_in_transaction(
            "invoice-1", "NJ", request, {"id": "admin-1"}, session=Session(state),
        ))

    assert exc_info.value.status_code == 409
    assert state.snapshot() == before


def test_late_correction_failure_rolls_back_stock_invoice_and_revision(monkeypatch):
    state = _install(monkeypatch)
    items = copy.deepcopy(state.invoices[0]["items"])
    items[2] = _item("D", 3, 300)
    state.fail_source_invoice_update = True
    before = state.snapshot()

    with pytest.raises(RuntimeError, match="source invoice update"):
        _run_correction(state, items=items, tax_mode="none")

    assert state.snapshot() == before


def test_corrected_finalized_invoice_retries_huid_manager_handoff(monkeypatch):
    state = _install(monkeypatch)
    state.invoices[0]["firm_id"] = "IE1"
    push_huids = AsyncMock()
    monkeypatch.setattr(billing, "user_has_permission", lambda *_args: True)
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, _request: firm_id)
    monkeypatch.setattr(billing, "create_audit_log", AsyncMock())
    monkeypatch.setattr(billing, "_upsert_customer_from_invoice", AsyncMock(return_value=None))
    monkeypatch.setattr(billing, "_push_sold_huids_to_manager", push_huids)
    monkeypatch.setattr(
        billing.database,
        "get_mongo_client",
        lambda: SimpleNamespace(start_session=AsyncMock(return_value=Session(state))),
    )

    request = FinalizedInvoiceCorrection(
        expected_updated_at=state.invoices[0]["updated_at"],
    )
    updated = asyncio.run(billing.correct_finalized_invoice(
        "invoice-1",
        request,
        SimpleNamespace(),
        "IE1",
        {"id": "admin-1", "username": "Vraj", "role": "admin"},
    ))

    assert updated["firm_id"] == "IE1"
    push_huids.assert_awaited_once_with(
        updated,
        {"id": "admin-1", "username": "Vraj", "role": "admin"},
    )


def test_three_item_split_keeps_first_item_and_moves_last_two_to_next_number(monkeypatch):
    state = _install(monkeypatch)
    state.invoices[0]["quotation_number"] = "NJ/1/QUO/0042"
    state.invoices[0]["queue_order"] = 7

    source, created, replayed = _run_split(state)

    assert replayed is False
    assert source["invoice_number"] == "NJ/1/INV/0082"
    assert [item["barcode"] for item in source["items"]] == ["A"]
    assert created["invoice_number"] == "NJ/1/INV/0083"
    assert [item["barcode"] for item in created["items"]] == ["B", "C"]
    assert source["grand_total"] + created["grand_total"] == 6600
    assert source["discount_amount"] + created["discount_amount"] == 100
    assert source["payments"][0]["amount"] + created["payments"][0]["amount"] == 3000
    assert source["advance_amount"] + created["advance_amount"] == 600
    stock = {item["id"]: item for item in state.stock_items}
    assert stock["A"]["invoice_id"] == "invoice-1"
    assert stock["B"]["invoice_id"] == created["id"]
    assert stock["C"]["invoice_id"] == created["id"]
    assert created["id"] in source["connected_bills"]
    assert state.invoice_revisions[0]["related_invoice_id"] == created["id"]
    assert "quotation_number" not in created
    assert "queue_order" not in created


def test_split_skips_finalized_number_when_counter_is_stale(monkeypatch):
    state = _install(monkeypatch)
    state.counters["invoice_number_NJ"] = 100
    occupied = copy.deepcopy(state.invoices[0])
    occupied.update({
        "id": "invoice-101",
        "invoice_number": "NJ/1/INV/0101",
        "customer_name": "Existing Customer",
    })
    state.invoices.append(occupied)

    source, created, replayed = _run_split(state)

    assert replayed is False
    assert source["invoice_number"] == "NJ/1/INV/0082"
    assert created["invoice_number"] == "NJ/1/INV/0102"
    assert state.counters["invoice_number_NJ"] == 102


def test_split_skips_number_consumed_by_finalized_to_estimate(monkeypatch):
    state = _install(monkeypatch)
    state.counters["invoice_number_NJ"] = 100
    state.audit_logs.append({
        "action": "finalized_to_estimate",
        "details": {"old_invoice_number": "NJ/1/INV/0101"},
    })

    _source, created, replayed = _run_split(state)

    assert replayed is False
    assert created["invoice_number"] == "NJ/1/INV/0102"
    assert state.counters["invoice_number_NJ"] == 102


def test_split_retry_is_idempotent_and_does_not_consume_another_number(monkeypatch):
    state = _install(monkeypatch)
    opened_at = state.invoices[0]["updated_at"]
    first_source, first_created, _ = _run_split(state, key="same-split", expected_updated_at=opened_at)
    counter_after_first = copy.deepcopy(state.counters)

    source, created, replayed = _run_split(state, key="same-split", expected_updated_at=opened_at)

    assert replayed is True
    assert source["id"] == first_source["id"]
    assert created["id"] == first_created["id"]
    assert state.counters == counter_after_first
    assert len(state.invoices) == 2


def test_split_retry_key_rejects_changed_item_selection(monkeypatch):
    state = _install(monkeypatch)
    opened_at = state.invoices[0]["updated_at"]
    _run_split(state, key="same-split", expected_updated_at=opened_at)

    with pytest.raises(billing.HTTPException) as exc_info:
        _run_split(
            state,
            key="same-split",
            expected_updated_at=opened_at,
            item_indexes=[0],
            new_invoice_advance_amount=0,
            payment_allocations=[{"payment_index": 0, "amount": 1000}],
        )

    assert exc_info.value.status_code == 409
    assert "different invoice details" in exc_info.value.detail


@pytest.mark.parametrize("failure", ["insert", "source_update"])
def test_late_split_failure_rolls_back_invoice_counter_stock_and_advance(monkeypatch, failure):
    state = _install(monkeypatch)
    state.fail_new_invoice_insert = failure == "insert"
    state.fail_source_invoice_update = failure == "source_update"
    before = state.snapshot()

    with pytest.raises(RuntimeError):
        _run_split(state)

    assert state.snapshot() == before


def test_manual_payment_append_is_idempotent_and_recalculates_balance(monkeypatch):
    state = _install(monkeypatch)
    request = FinalizedInvoicePaymentAppend(
        expected_updated_at=state.invoices[0]["updated_at"],
        payment={"method": "UPI", "amount": 500, "reference_number": "UTR-1"},
    )
    session = Session(state)

    first, replayed = asyncio.run(session.with_transaction(
        lambda active: billing._append_finalized_invoice_payment_in_transaction(
            "invoice-1", "NJ", request, "payment-1", {"id": "admin-1"}, session=active,
        )
    ))
    second, second_replayed = asyncio.run(session.with_transaction(
        lambda active: billing._append_finalized_invoice_payment_in_transaction(
            "invoice-1", "NJ", request, "payment-1", {"id": "admin-1"}, session=active,
        )
    ))

    assert replayed is False
    assert second_replayed is True
    assert len(second["payments"]) == 2
    assert first["balance_due"] == second["balance_due"] == 2500
    assert len(state.invoice_revisions) == 1
    assert state.invoice_revisions[0]["operation"] == "manual_payment_append"


def test_manual_payment_retry_key_rejects_changed_amount(monkeypatch):
    state = _install(monkeypatch)
    opened_at = state.invoices[0]["updated_at"]
    first = FinalizedInvoicePaymentAppend(
        expected_updated_at=opened_at,
        payment={"method": "UPI", "amount": 500, "reference_number": "UTR-1"},
    )
    changed = FinalizedInvoicePaymentAppend(
        expected_updated_at=opened_at,
        payment={"method": "UPI", "amount": 900, "reference_number": "UTR-1"},
    )
    session = Session(state)
    asyncio.run(session.with_transaction(
        lambda active: billing._append_finalized_invoice_payment_in_transaction(
            "invoice-1", "NJ", first, "payment-1", {"id": "admin-1"}, session=active,
        )
    ))

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(session.with_transaction(
            lambda active: billing._append_finalized_invoice_payment_in_transaction(
                "invoice-1", "NJ", changed, "payment-1", {"id": "admin-1"}, session=active,
            )
        ))

    assert exc_info.value.status_code == 409
    assert "different invoice details" in exc_info.value.detail


def test_stale_tokens_are_required_by_all_finalized_mutation_models():
    with pytest.raises(ValidationError):
        FinalizedInvoiceCorrection(notes="missing token")
    with pytest.raises(ValidationError):
        FinalizedInvoicePaymentAppend(payment={"method": "Cash", "amount": 100})
    with pytest.raises(ValidationError):
        FinalizedInvoiceSplit(item_indexes=[1])


def test_manual_payment_rejects_even_one_paisa_overpayment(monkeypatch):
    state = _install(monkeypatch)
    request = FinalizedInvoicePaymentAppend(
        expected_updated_at=state.invoices[0]["updated_at"],
        payment={"method": "Cash", "amount": 3000.01},
    )

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(Session(state).with_transaction(
            lambda active: billing._append_finalized_invoice_payment_in_transaction(
                "invoice-1", "NJ", request, "overpay", {"id": "admin-1"}, session=active,
            )
        ))

    assert exc_info.value.status_code == 422


def test_tax_summary_equals_sum_of_stored_line_taxes():
    items = [
        _item(f"T{index}", 1, 0) | {"metal_rate": 1000.01}
        for index in range(17)
    ]

    rebuilt = billing._recalculate_invoice_money(
        items,
        firm_id="NJ",
        tax_mode="cgst_sgst",
        discount_percent=None,
        discount_amount=0,
    )

    stored_tax = sum(
        item["cgst_amount"] + item["sgst_amount"] + item["igst_amount"]
        for item in rebuilt["items"]
    )
    assert rebuilt["tax_details"]["total_tax"] == round(stored_tax, 2)


def test_old_gold_exchange_cannot_exceed_invoice_value():
    with pytest.raises(billing.HTTPException) as exc_info:
        billing._recalculate_invoice_money(
            [_item("A", 1, 0)],
            firm_id="NJ",
            tax_mode="none",
            discount_percent=None,
            discount_amount=0,
            old_gold_exchange={"exchange_value": 1000.01},
        )

    assert exc_info.value.status_code == 422


def test_selected_customer_id_wins_when_phone_is_shared(monkeypatch):
    state = _install(monkeypatch)
    state.customers.extend([
        {"_id": "mongo-a", "id": "customer-a", "name": "A", "contact": "9999999999", "deleted_at": None},
        {"_id": "mongo-b", "id": "customer-b", "name": "B", "contact": "9999999999", "deleted_at": None},
    ])

    customer_id = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "customer-b",
        "customer_name": "B",
        "customer_whatsapp": "9999999999",
        "customer_address": "Selected customer address",
    }))

    assert customer_id == "customer-b"
    customers = {customer["id"]: customer for customer in state.customers}
    assert customers["customer-b"]["address"] == "Selected customer address"
    assert "address" not in customers["customer-a"]


def test_existing_customer_receives_all_pos_profile_fields(monkeypatch):
    state = _install(monkeypatch)
    state.customers.append({
        "_id": "mongo-customer",
        "id": "customer-1",
        "name": "Meera Shah",
        "contact": "9999999999",
        "deleted_at": None,
    })

    customer_id = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "customer-1",
        "customer_name": "Meera Shah",
        "customer_prefix": "Mrs.",
        "customer_father_name": "Ramesh Shah",
        "customer_whatsapp": "9999999999",
        "customer_address": "MG Road",
        "customer_city": "Junagadh",
        "customer_state": "Gujarat",
        "customer_village": "Junagadh",
        "customer_pincode": "362001",
        "customer_aadhar": "123412341234",
        "customer_pan": "ABCDE1234F",
        "customer_community": "Jain",
    }))

    assert customer_id == "customer-1"
    customer = state.customers[0]
    assert customer["prefix"] == "Mrs."
    assert customer["father_name"] == "Ramesh Shah"
    assert customer["address"] == "MG Road"
    assert customer["city"] == "Junagadh"
    assert customer["state"] == "Gujarat"
    assert customer["village"] == "Junagadh"
    assert customer["pincode"] == "362001"
    assert customer["aadhar"] == "123412341234"
    assert customer["pan"] == "ABCDE1234F"
    assert customer["community"] == "Jain"


def test_existing_customer_contact_can_be_corrected_without_clearing_profile(monkeypatch):
    state = _install(monkeypatch)
    state.customers.append({
        "_id": "mongo-customer",
        "id": "customer-1",
        "name": "Meera Shah",
        "contact": "9000000000",
        "prefix": "Ms.",
        "community": "Old value",
        "gstin": "24AAAAA0000A1Z5",
        "deleted_at": None,
    })

    asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "customer-1",
        "customer_name": "Meera Shah",
        "customer_whatsapp": "9111111111",
        "customer_prefix": None,
        "customer_community": None,
        "customer_gstin": None,
    }))

    customer = state.customers[0]
    assert customer["contact"] == "9111111111"
    assert customer["prefix"] == "Ms."
    assert customer["community"] == "Old value"
    assert customer["gstin"] == "24AAAAA0000A1Z5"


def test_resumed_draft_reselection_updates_new_customer_not_old_customer(monkeypatch):
    state = _install(monkeypatch)
    state.customers.extend([
        {"_id": "mongo-a", "id": "customer-a", "name": "Customer A", "contact": "9000000001", "deleted_at": None},
        {"_id": "mongo-b", "id": "customer-b", "name": "Customer B", "contact": "9000000002", "deleted_at": None},
    ])
    state.invoices.append({
        "_id": "invoice-mongo", "id": "draft-1", "firm_id": "NJ", "status": "Draft",
        "customer_id": "customer-a", "customer_name": "Customer A", "deleted_at": None,
    })
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, _request: firm_id)
    monkeypatch.setattr(billing, "user_has_permission", lambda _user, _permission: True)

    updated = asyncio.run(billing.update_draft_invoice(
        "draft-1",
        {
            "customer_id": "customer-b",
            "customer_name": "Customer B",
            "customer_prefix": "Mrs.",
            "customer_whatsapp": "9000000002",
            "customer_community": "Jain",
        },
        SimpleNamespace(),
        firm_id="NJ",
        current_user={"id": "admin-1", "role": "admin"},
    ))

    assert updated["customer_id"] == "customer-b"
    customers = {customer["id"]: customer for customer in state.customers}
    assert "prefix" not in customers["customer-a"]
    assert customers["customer-b"]["prefix"] == "Mrs."
    assert customers["customer-b"]["community"] == "Jain"


def test_resumed_draft_null_customer_id_preserves_existing_link(monkeypatch):
    state = _install(monkeypatch)
    state.customers.append({
        "_id": "mongo-a", "id": "customer-a", "name": "Customer A",
        "contact": "9000000001", "deleted_at": None,
    })
    state.invoices.append({
        "_id": "invoice-mongo", "id": "draft-1", "firm_id": "NJ", "status": "Draft",
        "customer_id": "customer-a", "customer_name": "Customer A", "deleted_at": None,
    })
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, _request: firm_id)
    monkeypatch.setattr(billing, "user_has_permission", lambda _user, _permission: True)

    updated = asyncio.run(billing.update_draft_invoice(
        "draft-1",
        {"customer_id": None, "customer_name": "Customer A", "customer_whatsapp": "9000000001"},
        SimpleNamespace(),
        firm_id="NJ",
        current_user={"id": "admin-1", "role": "admin"},
    ))

    assert updated["customer_id"] == "customer-a"
    assert len(state.customers) == 1


def test_missing_selected_customer_id_is_not_replaced_by_new_identity(monkeypatch):
    state = _install(monkeypatch)

    customer_id = asyncio.run(billing._upsert_customer_from_invoice({
        "customer_id": "deleted-customer",
        "customer_name": "Historical Customer",
        "customer_whatsapp": "8888888888",
    }))

    assert customer_id == "deleted-customer"
    assert state.customers == []


# ── Legacy invoice readability (Jul-2026 stock-hardening regression) ─────────
#
# Invoices finalized before the stock hardening legitimately store items with
# is_unstock=False and no barcode. The stock-line validator must only ever run
# on NEW user-supplied items; stored data must always stay readable, or
# corrections and HUID pushes of every pre-July invoice 422 forever.


def _legacy_unstocked_item():
    item = _item("A", 1, 100)
    item["barcode"] = None
    item["item_id"] = None
    item["is_unstock"] = False
    return item


def test_barcode_reader_does_not_validate_stored_items():
    assert billing._invoice_stock_barcodes([_legacy_unstocked_item()]) == []


def test_correction_of_legacy_invoice_with_untagged_stored_items(monkeypatch):
    state = _install(monkeypatch)
    state.invoices[0]["items"] = [_legacy_unstocked_item()]
    # One cheap legacy item shrinks the total below the fixture's 3000 payment
    # and 600 advance, which the Aug-11 validator rightly rejects. The test is
    # about stored stock tags surviving a correction, not balances, so clear
    # the money side too instead of defeating the guard.
    state.invoices[0]["payments"] = []
    state.invoices[0]["advance_amount"] = 0
    state.invoices[0]["advance_breakdown"] = []

    updated = _run_correction(state, notes="corrected after the fact")

    assert updated["notes"] == "corrected after the fact"
    assert [item["is_unstock"] for item in updated["items"]] == [False]


def test_correction_still_rejects_new_untagged_items_from_request(monkeypatch):
    state = _install(monkeypatch)
    bad = _legacy_unstocked_item()
    bad["description"] = "New user-typed line"

    with pytest.raises(HTTPException) as excinfo:
        _run_correction(state, items=[bad])
    assert "must be explicitly marked off-book" in str(excinfo.value.detail)


def test_huid_push_skips_legacy_untagged_items_without_422(monkeypatch):
    state = _install(monkeypatch)
    called = {"stock_lookups": 0}

    async def fake_find_one(query, *_args, **_kwargs):
        called["stock_lookups"] += 1
        return None

    monkeypatch.setattr(billing.database.db, "stock_items", SimpleNamespace(find_one=fake_find_one))
    invoice = {"firm_id": "IE1", "items": [_legacy_unstocked_item()]}

    asyncio.run(billing._push_sold_huids_to_manager(invoice, {"id": "admin-1", "role": "admin"}))

    assert called["stock_lookups"] == 0
