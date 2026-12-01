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

from app.routers import advance


def _nested_values(document, path):
    values = [document]
    for part in path.split("."):
        next_values = []
        for value in values:
            if isinstance(value, list):
                next_values.extend(item.get(part) for item in value if isinstance(item, dict))
            elif isinstance(value, dict) and part in value:
                next_values.append(value[part])
        values = next_values
    return values


def _matches(document, query):
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches(document, option) for option in expected):
                return False
            continue
        values = _nested_values(document, key)
        actual = values[0] if values else None
        if isinstance(expected, dict) and "$gte" in expected:
            if actual is None or actual < expected["$gte"]:
                return False
        elif isinstance(expected, dict) and "$lte" in expected:
            if actual is None or actual > expected["$lte"]:
                return False
        elif isinstance(expected, dict) and "$ne" in expected:
            if expected["$ne"] in values:
                return False
        elif isinstance(expected, dict) and "$exists" in expected:
            if bool(values) != expected["$exists"]:
                return False
        elif actual != expected:
            return False
    return True


class FakeCollection:
    def __init__(self, document, fail_update=False):
        self.document = document
        self.fail_update = fail_update
        self.sessions = []

    async def find_one(self, query, projection=None, session=None):
        self.sessions.append(session)
        return copy.deepcopy(self.document) if _matches(self.document, query) else None

    async def find_one_and_update(self, query, update, return_document=None, session=None):
        self.sessions.append(session)
        if self.fail_update or not _matches(self.document, query):
            return None
        for key, amount in update.get("$inc", {}).items():
            self.document[key] = self.document.get(key, 0) + amount
        for key, value in update.get("$set", {}).items():
            self.document[key] = value
        for key, value in update.get("$addToSet", {}).items():
            target = self.document.setdefault(key, [])
            if value not in target:
                target.append(copy.deepcopy(value))
        for key, value in update.get("$push", {}).items():
            self.document.setdefault(key, []).append(copy.deepcopy(value))
        return copy.deepcopy(self.document)

    async def update_one(self, query, update, session=None):
        self.sessions.append(session)
        if not _matches(self.document, query):
            return SimpleNamespace(modified_count=0)
        for key, value in update.get("$set", {}).items():
            self.document[key] = value
        return SimpleNamespace(modified_count=1)


class FakeSession:
    def __init__(self, db):
        self.db = db

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    async def with_transaction(self, callback):
        while True:
            before_invoice = copy.deepcopy(self.db.invoices.document)
            before_advance = copy.deepcopy(self.db.advances.document)
            self.db.transaction_attempts += 1
            try:
                result = await callback(self)
            except Exception:
                self.db.invoices.document = before_invoice
                self.db.advances.document = before_advance
                raise
            if self.db.transient_commit_failures > 0:
                self.db.transient_commit_failures -= 1
                self.db.invoices.document = before_invoice
                self.db.advances.document = before_advance
                continue
            return result


class FakeClient:
    def __init__(self, db):
        self.db = db

    async def start_session(self):
        return FakeSession(self.db)


def invoice(*, customer_id="customer-1", balance_due=300, status="Finalized", firm_id="NJ"):
    return {
        "id": "invoice-1",
        "customer_id": customer_id,
        "firm_id": firm_id,
        "status": status,
        "deleted_at": None,
        "balance_due": balance_due,
        "advance_amount": 0,
        "advance_breakdown": [],
    }


def advance_doc(*, customer_id="customer-1", remaining=500, firm_id="NJ"):
    document = {
        "id": "advance-1",
        "customer_id": customer_id,
        "firm_id": firm_id,
        "status": "Active",
        "amount": 500,
        "remaining_amount": remaining,
        "used_amount": 0,
        "used_in_invoices": [],
        "usage_records": [],
    }
    if remaining is None:
        document.pop("remaining_amount")
    return document


def body(*, amount=100, key="advance-use-0001"):
    return advance.UseAdvanceRequest(
        invoice_id="invoice-1",
        amount_used=amount,
        idempotency_key=key,
    )


def install(
    monkeypatch,
    invoice_document=None,
    advance_document=None,
    fail_invoice_update=False,
    transient_commit_failures=0,
    request_firm="NJ",
):
    db = SimpleNamespace(
        invoices=FakeCollection(invoice_document or invoice(), fail_update=fail_invoice_update),
        advances=FakeCollection(advance_document or advance_doc()),
    )
    db.transient_commit_failures = transient_commit_failures
    db.transaction_attempts = 0
    monkeypatch.setattr(advance.database, "db", db)
    monkeypatch.setattr(advance.database, "get_mongo_client", lambda: FakeClient(db))
    monkeypatch.setattr(advance, "create_audit_log", AsyncMock())
    monkeypatch.setattr(advance, "verify_firm_access", lambda firm_id, _request: firm_id)
    request = SimpleNamespace(query_params={"firm_id": request_firm}, headers={})
    user = {"id": "admin-1", "username": "VRJA"}
    return db, request, user


def test_advance_and_invoice_change_together(monkeypatch):
    db, request, user = install(monkeypatch)

    result = asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert result["remaining_amount"] == 400
    assert db.advances.document["used_amount"] == 100
    assert db.invoices.document["balance_due"] == 200
    assert db.invoices.document["advance_amount"] == 100
    assert db.invoices.document["advance_breakdown"] == [{
        "advance_id": "advance-1",
        "amount": 100,
        "idempotency_key": "advance-use-0001",
        # The advance's own firm must be snapshotted so a cancellation restores
        # the money to the firm it came from, even when the use is cross-firm.
        "firm_id": "NJ",
    }]
    assert all(session is not None for session in db.advances.sessions)
    assert all(session is not None for session in db.invoices.sessions)


def test_exact_retry_is_a_noop_but_changed_payload_conflicts(monkeypatch):
    db, request, user = install(monkeypatch)

    asyncio.run(advance.use_advance("advance-1", body(), request, user))
    replay = asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert replay["remaining_amount"] == 400
    assert db.invoices.document["balance_due"] == 200
    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(amount=50), request, user))
    assert exc_info.value.status_code == 409
    assert db.advances.document["remaining_amount"] == 400


def test_invoice_write_failure_rolls_back_advance(monkeypatch):
    db, request, user = install(monkeypatch, fail_invoice_update=True)

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert exc_info.value.status_code == 409
    assert db.advances.document["remaining_amount"] == 500
    assert db.advances.document["usage_records"] == []
    assert db.invoices.document["balance_due"] == 300


@pytest.mark.parametrize(
    "invoice_document,advance_document,detail",
    [
        (invoice(status="Draft"), advance_doc(), "finalized invoice"),
        (invoice(customer_id="customer-2"), advance_doc(), "different customers"),
        (invoice(balance_due=50), advance_doc(), "invoice balance"),
    ],
)
def test_invalid_target_never_changes_money(
    monkeypatch, invoice_document, advance_document, detail
):
    db, request, user = install(monkeypatch, invoice_document, advance_document)

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert detail in exc_info.value.detail
    assert db.advances.document["remaining_amount"] == 500
    assert db.invoices.document["advance_amount"] == 0


def test_audit_failure_does_not_turn_committed_usage_into_retry(monkeypatch):
    db, request, user = install(monkeypatch)
    advance.create_audit_log.side_effect = RuntimeError("audit unavailable")

    result = asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert result["remaining_amount"] == 400
    assert db.invoices.document["balance_due"] == 200


def test_transient_commit_retry_does_not_double_apply_advance(monkeypatch):
    db, request, user = install(monkeypatch, transient_commit_failures=1)

    result = asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert result["remaining_amount"] == 400
    assert db.transaction_attempts == 2
    assert db.advances.document["used_amount"] == 100
    assert len(db.advances.document["usage_records"]) == 1
    assert db.invoices.document["balance_due"] == 200
    assert len(db.invoices.document["advance_breakdown"]) == 1


def test_legacy_advance_balance_is_normalized_inside_transaction(monkeypatch):
    legacy = advance_doc(remaining=None)
    legacy["used_amount"] = 125
    db, request, user = install(monkeypatch, advance_document=legacy)

    result = asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert result["remaining_amount"] == 275
    assert db.advances.document["remaining_amount"] == 275
    assert db.advances.document["used_amount"] == 225
    assert db.invoices.document["balance_due"] == 200
    assert all(session is not None for session in db.advances.sessions)


def test_requested_firm_must_match_invoice_and_advance(monkeypatch):
    """The caller must be operating in the INVOICE's own firm.

    Note (owner decision 2026-09-29): this now guards the firm-CONTEXT check only.
    The old rule that the ADVANCE's firm also had to match was overruled; advances
    are usable across firms. See the cross-firm tests at the end of this file.
    """
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1"),
        advance_document=advance_doc(firm_id="IE1"),
        request_firm="NJ",
    )

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert exc_info.value.status_code == 400
    assert "Invoice belongs to firm" in exc_info.value.detail
    assert db.advances.document["remaining_amount"] == 500
    assert db.invoices.document["balance_due"] == 300


def test_sub_cent_use_is_rejected_without_a_transaction(monkeypatch):
    db, request, user = install(monkeypatch)

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance(
            "advance-1", body(amount=0.001), request, user,
        ))

    assert exc_info.value.status_code == 400
    assert db.transaction_attempts == 0
    assert db.advances.document["remaining_amount"] == 500


class FakeCreateAdvances:
    def __init__(self):
        self.documents = []

    async def find_one(self, query):
        return next((
            copy.deepcopy(document)
            for document in self.documents
            if all(document.get(key) == value for key, value in query.items())
        ), None)

    async def insert_one(self, document):
        self.documents.append(copy.deepcopy(document))
        return SimpleNamespace(inserted_id=document["id"])


def create_data(
    *,
    key="advance-create-0001",
    amount=500,
    firm_id="NJ",
    customer_id="customer-1",
    **changes,
):
    values = {
        "customer_id": customer_id,
        "customer_name": "Vraj",
        "customer_phone": "9999999999",
        "amount": amount,
        "payment_date": "2026-11-30",
        "payment_method": "Cash",
        "reference_number": "REF-1",
        "notes": "Ring deposit",
        "idempotency_key": key,
        "firm_id": firm_id,
    }
    values.update(changes)
    return advance.AdvanceCreate(**values)


def install_create(monkeypatch, *, request_firm="NJ"):
    advances = FakeCreateAdvances()
    monkeypatch.setattr(advance.database, "db", SimpleNamespace(advances=advances))
    monkeypatch.setattr(advance, "create_audit_log", AsyncMock())
    monkeypatch.setattr(advance, "verify_firm_access", lambda firm_id, _request: firm_id)
    request = SimpleNamespace(query_params={"firm_id": request_firm}, headers={})
    user = {"id": "admin-1", "username": "VRJA"}
    return advances, request, user


def test_create_exact_retry_returns_original(monkeypatch):
    advances, request, user = install_create(monkeypatch)
    original = create_data()

    first = asyncio.run(advance.create_advance(original, request, user))
    replay = asyncio.run(advance.create_advance(original, request, user))

    assert replay["id"] == first["id"]
    assert len(advances.documents) == 1
    assert advances.documents[0]["idempotency_fingerprint"]


@pytest.mark.parametrize(
    "changed_fields",
    [
        {"customer_id": "customer-2"},
        {"customer_name": "Vraj Changed"},
        {"amount": 600},
        {"payment_date": "2026-11-29"},
        {"payment_method": "UPI"},
        {"reference_number": "REF-2"},
        {"notes": "Different purpose"},
    ],
)
def test_create_retry_key_rejects_changed_payload(monkeypatch, changed_fields):
    advances, request, user = install_create(monkeypatch)
    asyncio.run(advance.create_advance(create_data(), request, user))

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.create_advance(
            create_data(**changed_fields), request, user,
        ))

    assert exc_info.value.status_code == 409
    assert "different advance details" in exc_info.value.detail
    assert len(advances.documents) == 1


def test_create_audit_failure_does_not_fail_committed_advance(monkeypatch):
    advances, request, user = install_create(monkeypatch)
    advance.create_audit_log.side_effect = RuntimeError("audit unavailable")

    result = asyncio.run(advance.create_advance(create_data(), request, user))

    assert result["amount"] == 500
    assert result["payment_date"] == "2026-11-30"
    assert len(advances.documents) == 1


def test_create_requires_selected_customer_and_matching_firm(monkeypatch):
    advances, request, user = install_create(monkeypatch)

    # Walk-in advances (2473c4aa) resolve-or-create the customer from
    # customer_name when customer_id is omitted; only a blank name is an error.
    with pytest.raises(advance.HTTPException) as customer_error:
        asyncio.run(advance.create_advance(
            create_data(customer_id=None, customer_name=""), request, user,
        ))
    assert customer_error.value.status_code == 400
    assert "Customer name is required" in customer_error.value.detail

    with pytest.raises(advance.HTTPException) as firm_error:
        asyncio.run(advance.create_advance(
            create_data(firm_id="IE1"), request, user,
        ))
    assert firm_error.value.status_code == 400
    assert "does not match" in firm_error.value.detail
    assert advances.documents == []


def test_create_rejects_amount_that_rounds_to_zero(monkeypatch):
    advances, request, user = install_create(monkeypatch)

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.create_advance(
            create_data(amount=0.001), request, user,
        ))

    assert exc_info.value.status_code == 400
    assert advances.documents == []


# ── Cross-firm advance use (owner decision 2026-09-29) ───────────────────────
#
# An advance created under one firm may settle an invoice of the other firm.
# Only the advance-vs-invoice firm comparison was removed. Everything else on
# this money path still holds: the caller must be in the invoice's firm, the
# advance must belong to the same customer, and the advance must be Active.


def test_an_nj_advance_may_settle_an_ie1_invoice(monkeypatch):
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1"),
        advance_document=advance_doc(firm_id="NJ"),
        request_firm="IE1",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.advances.document["remaining_amount"] == 400
    assert db.advances.document["used_amount"] == 100
    assert db.invoices.document["balance_due"] == 200
    assert db.advances.document["used_in_invoices"] == ["invoice-1"]


def test_an_ie1_advance_may_settle_an_nj_invoice(monkeypatch):
    """The other direction must work too."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="NJ"),
        advance_document=advance_doc(firm_id="IE1"),
        request_firm="NJ",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.advances.document["remaining_amount"] == 400
    assert db.invoices.document["balance_due"] == 200


def test_cross_firm_use_never_rewrites_the_advance_own_firm(monkeypatch):
    """The money moves across firms; the advance's firm_id must not."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1"),
        advance_document=advance_doc(firm_id="NJ"),
        request_firm="IE1",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.advances.document["firm_id"] == "NJ"


def test_cross_firm_use_still_requires_the_same_customer(monkeypatch):
    """Customer ownership is the guard that must never be relaxed."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1", customer_id="customer-1"),
        advance_document=advance_doc(firm_id="NJ", customer_id="customer-2"),
        request_firm="IE1",
    )

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert exc_info.value.status_code == 400
    assert "different customers" in exc_info.value.detail
    assert db.advances.document["remaining_amount"] == 500
    assert db.invoices.document["balance_due"] == 300


def test_cross_firm_use_rejects_an_inactive_advance(monkeypatch):
    """Status is still enforced across firms."""
    inactive = advance_doc(firm_id="NJ")
    inactive["status"] = "Archived"
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1"),
        advance_document=inactive,
        request_firm="IE1",
    )

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert exc_info.value.status_code == 400
    assert "not active" in exc_info.value.detail


# ── The third advance_breakdown writer ───────────────────────────────────────
#
# There are three places that append to an invoice's `advance_breakdown`: the
# finalize path and the correction allocator (both in billing.py), and this
# settle endpoint. All three must record the advance's OWN firm, because a fully
# consumed advance is purged and the restore recreates it in that firm.
#
# Missing it here meant a cross-firm advance applied from the Advance Money
# screen was snapshotted without its firm, so cancelling the bill would have
# restored the customer's money into the invoice's firm instead of the firm it
# actually came from. Caught by adversarial review, not by the original tests.


def test_settle_records_the_advance_own_firm_when_cross_firm(monkeypatch):
    """An NJ advance settling an IE1 bill must be snapshotted as NJ."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="IE1"),
        advance_document=advance_doc(firm_id="NJ"),
        request_firm="IE1",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    entry = db.invoices.document["advance_breakdown"][0]
    assert entry["advance_id"] == "advance-1"
    assert entry["firm_id"] == "NJ", (
        "the advance's own firm must be snapshotted, or a cancellation restores "
        "the money into the wrong firm"
    )


def test_settle_records_the_advance_own_firm_for_the_other_direction(monkeypatch):
    """And an IE1 advance settling an NJ bill must be snapshotted as IE1."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="NJ"),
        advance_document=advance_doc(firm_id="IE1"),
        request_firm="NJ",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.invoices.document["advance_breakdown"][0]["firm_id"] == "IE1"


def test_settle_records_a_firm_for_a_same_firm_use_too(monkeypatch):
    """The same-firm path must also snapshot, so the record is uniform."""
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="NJ"),
        advance_document=advance_doc(firm_id="NJ"),
        request_firm="NJ",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.invoices.document["advance_breakdown"][0]["firm_id"] == "NJ"


def test_settle_defaults_a_legacy_advance_without_a_firm_to_nj(monkeypatch):
    """Legacy advance documents carry no firm_id; they must not write None."""
    legacy = advance_doc()
    legacy.pop("firm_id")
    db, request, user = install(
        monkeypatch,
        invoice_document=invoice(firm_id="NJ"),
        advance_document=legacy,
        request_firm="NJ",
    )

    asyncio.run(advance.use_advance("advance-1", body(), request, user))

    assert db.invoices.document["advance_breakdown"][0]["firm_id"] == "NJ"


# ── Adding more money to an existing advance (top-up) ────────────────────────
#
# The owner keeps ONE advance per customer and adds new deposits as they
# arrive. The combined total grows, money already used stays accounted for,
# and every deposit keeps its own date so receipts stay truthful.


def topup_body(*, amount=250, key="advance-topup-0001", payment_date="2026-12-01", method="Cash", firm_id=None):
    return advance.AdvanceTopUpRequest(
        amount=amount,
        payment_date=payment_date,
        payment_method=method,
        reference_number="UPI-2",
        notes="More advance",
        idempotency_key=key,
        firm_id=firm_id,
    )


def install_topup(monkeypatch, advance_document=None, request_firm="NJ"):
    advances = FakeCollection(advance_document or advance_doc())
    monkeypatch.setattr(advance.database, "db", SimpleNamespace(advances=advances))
    monkeypatch.setattr(advance, "create_audit_log", AsyncMock())
    monkeypatch.setattr(advance, "verify_firm_access", lambda firm_id, _request: firm_id)
    request = SimpleNamespace(query_params={"firm_id": request_firm}, headers={})
    user = {"id": "admin-1", "username": "VRJA"}
    return advances, request, user


def test_topup_adds_to_total_and_keeps_used_money(monkeypatch):
    document = advance_doc(remaining=400)
    document["used_amount"] = 100
    advances, request, user = install_topup(monkeypatch, document)

    result = asyncio.run(advance.top_up_advance("advance-1", topup_body(amount=250), request, user))

    assert result["amount"] == 750          # 500 original + 250 added
    assert result["remaining_amount"] == 650  # money already used stays used
    assert result["used_amount"] == 100
    assert result["status"] == "Active"
    assert len(result["topup_records"]) == 1
    record = result["topup_records"][0]
    assert record["amount"] == 250
    assert record["payment_date"] == "2026-12-01"
    assert record["payment_method"] == "Cash"
    assert record["idempotency_key"] == "advance-topup-0001"
    assert advances.document["amount"] == 750


def test_topup_retry_reports_the_money_as_already_added(monkeypatch):
    advances, request, user = install_topup(monkeypatch)

    first = asyncio.run(advance.top_up_advance("advance-1", topup_body(amount=250), request, user))
    replay = asyncio.run(advance.top_up_advance("advance-1", topup_body(amount=250), request, user))

    assert replay["amount"] == first["amount"] == 750
    assert len(replay["topup_records"]) == 1
    assert len(advances.document["topup_records"]) == 1


def test_topup_retry_key_rejects_a_different_amount(monkeypatch):
    advances, request, user = install_topup(monkeypatch)
    asyncio.run(advance.top_up_advance("advance-1", topup_body(amount=250), request, user))

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.top_up_advance("advance-1", topup_body(amount=300), request, user))

    assert exc_info.value.status_code == 409
    assert advances.document["amount"] == 750


def test_topup_rejects_a_non_active_advance(monkeypatch):
    document = advance_doc()
    document["status"] = "Used"
    advances, request, user = install_topup(monkeypatch, document)

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.top_up_advance("advance-1", topup_body(), request, user))

    assert exc_info.value.status_code == 400
    assert "Only an active advance" in exc_info.value.detail
    assert advances.document["amount"] == 500


def test_topup_cannot_reach_another_firms_advance(monkeypatch):
    advances, request, user = install_topup(monkeypatch, advance_doc(firm_id="NJ"), request_firm="IE1")

    with pytest.raises(advance.HTTPException) as exc_info:
        asyncio.run(advance.top_up_advance("advance-1", topup_body(firm_id="IE1"), request, user))

    assert exc_info.value.status_code == 404
    assert advances.document["amount"] == 500
