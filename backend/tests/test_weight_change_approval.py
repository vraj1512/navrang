"""Tests for the approved weight-change flow (v2.6.0).

Scenario this protects: a tagged piece is altered after it was weighed
(gold hook cut off, chain shortened, pech/fitting removed). The bill is
physically lighter than the stock record, so finalization is refused with
"Stock tag N net weight does not match inventory". Staff cannot edit an
inventory weight, so they raise a reason-coded request; an admin approves it;
the stock item keeps BOTH weights (original + approved/billed) and the bill is
finalized in the same approval.

Uses the FakeCollection/FakeSession pattern from test_approval_transaction.py.
"""
import asyncio
import copy
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from starlette.requests import Request

import os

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

from app.routers import approvals, billing


def request(path):
    return Request({
        "type": "http",
        "method": "POST",
        "path": path,
        "headers": [],
        "client": ("127.0.0.1", 12345),
    })


def admin_user(username="vraj"):
    return {"id": "admin-1", "username": username, "role": "admin", "full_name": "Vraj"}


def staff_user(username="vivek"):
    return {"id": "staff-1", "username": username, "role": "staff", "full_name": "Vivek"}


def _get_path(doc, path):
    value = doc
    for part in path.split("."):
        if not isinstance(value, dict):
            return None
        value = value.get(part)
    return value


class NotFound(Exception):
    pass


class FakeCollection:
    """Minimal motor-shaped collection: find_one / insert_one / update_one."""

    def __init__(self, docs=None):
        self.docs = [copy.deepcopy(d) for d in (docs or [])]
        self.inserted = []

    def _matches(self, doc, query):
        for key, expected in query.items():
            actual = _get_path(doc, key)
            if isinstance(expected, dict):
                continue
            if actual != expected:
                return False
        return True

    async def find_one(self, query, projection=None, session=None, **kwargs):
        for doc in self.docs:
            if self._matches(doc, query):
                return copy.deepcopy(doc)
        return None

    async def insert_one(self, doc, session=None, **kwargs):
        self.docs.append(copy.deepcopy(doc))
        self.inserted.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id="fake")

    async def update_one(self, query, update, session=None, **kwargs):
        for index, doc in enumerate(self.docs):
            if not self._matches(doc, query):
                continue
            merged = copy.deepcopy(doc)
            merged.update(copy.deepcopy(update.get("$set") or {}))
            for key, value in (update.get("$push") or {}).items():
                merged.setdefault(key, [])
                merged[key].append(copy.deepcopy(value))
            self.docs[index] = merged
            return SimpleNamespace(modified_count=1, matched_count=1)
        return SimpleNamespace(modified_count=0, matched_count=0)

    async def find_one_and_update(self, query, update, session=None, return_document=False, **kwargs):
        for index, doc in enumerate(self.docs):
            if not self._matches(doc, query):
                continue
            merged = copy.deepcopy(doc)
            merged.update(copy.deepcopy(update.get("$set") or {}))
            for key, value in (update.get("$push") or {}).items():
                merged.setdefault(key, [])
                merged[key].append(copy.deepcopy(value))
            self.docs[index] = merged
            return copy.deepcopy(merged) if return_document else copy.deepcopy(doc)
        return None


class EmptyCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return list(self._docs)


class FakeFind:
    def __init__(self, docs):
        self._docs = docs


class FakeUsers:
    def __init__(self, docs=None):
        self._docs = docs or [{"id": "admin-1", "role": "admin"}]

    def find(self, query=None, projection=None, **kwargs):
        return FakeFind(self._docs)


class FakeSession:
    def __init__(self, db):
        self.db = db

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    async def with_transaction(self, callback):
        snapshots = {
            name: copy.deepcopy(getattr(self.db, name).__dict__)
            for name in ("pending_approvals", "invoices", "stock_items")
            if hasattr(self.db, name)
        }
        try:
            return await callback(self)
        except Exception:
            for name, snapshot in snapshots.items():
                getattr(self.db, name).__dict__.update(copy.deepcopy(snapshot))
            raise


class FakeClient:
    def __init__(self, db):
        self.db = db

    async def start_session(self):
        return FakeSession(self.db)


def stock_doc(**overrides):
    doc = {
        "id": "15138",
        "tag_number": 15138,
        "item_name": "FANCY MS DOKIYU",
        "status": "in_stock",
        "invoice_id": None,
        "deleted_at": None,
        "purity": "22K",
        "huid": "CQHWQX",
        "gross_weight_grams": 12.83,
        "less_weight_grams": 0.99,
        "net_weight_grams": 11.84,
    }
    doc.update(overrides)
    return doc


def invoice_doc(**overrides):
    doc = {
        "id": "inv-1",
        "invoice_number": None,
        "status": "Estimate",
        "firm_id": "NJ",
        "deleted_at": None,
        "customer_id": "cust-1",
        "customer_name": "Kishankumar Thesiya",
        "grand_total": 169510,
        "advance_amount": 0,
        "discount_percent": 0,
        "discount_amount": 0,
        "round_off": 0,
        "payments": [],
        "subtotal": 169510,
        "tax_details": [],
        "balance_due": 169510,
        "items": [{
            "description": "FANCY MS DOKIYU",
            "barcode": "15138",
            "is_unstock": False,
            "purity": "22K",
            "gross_weight": 12.15,
            "less_weight": 0.97,
            "net_weight": 11.18,
            "metal_rate": 12785,
        }],
    }
    doc.update(overrides)
    return doc


def install_request_env(monkeypatch, invoice=None, stock=None, pending=None):
    db = SimpleNamespace(
        invoices=FakeCollection([invoice or invoice_doc()]),
        stock_items=FakeCollection([stock or stock_doc()]),
        pending_approvals=FakeCollection(pending or []),
        users=FakeUsers(),
    )
    monkeypatch.setattr(billing.database, "db", db)
    monkeypatch.setattr(billing, "create_audit_log", AsyncMock())
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm, _request: firm)
    from app.utils import notify as _notify
    monkeypatch.setattr(_notify, "notify_user", AsyncMock())
    return db


async def call_request(db, payload=None, staff=None):
    return await billing.request_weight_change_approval(
        "inv-1",
        request("/invoices/inv-1/weight-change-approval"),
        firm_id="NJ",
        payload=payload or {"reason": "gold_hook_removed", "note": "Customer asked to cut the hook"},
        current_user=staff or staff_user(),
    )


def test_request_lists_only_the_lines_that_differ(monkeypatch):
    invoice = invoice_doc(items=[
        # Matches stock exactly: never included.
        {"description": "MATCHING", "barcode": "9001", "is_unstock": False, "purity": "22K",
         "gross_weight": 5.0, "less_weight": 0.0, "net_weight": 5.0},
        # Altered piece: the hook is gone, 0.66 g lighter.
        {"description": "FANCY MS DOKIYU", "barcode": "15138", "is_unstock": False, "purity": "22K",
         "gross_weight": 12.15, "less_weight": 0.97, "net_weight": 11.18},
        # Off-book line: no stock record to compare against.
        {"description": "LOOSE STONE", "barcode": None, "is_unstock": True, "purity": "22K",
         "gross_weight": 0.2, "less_weight": 0.0, "net_weight": 0.2},
    ])
    db = install_request_env(
        monkeypatch,
        invoice=invoice,
        stock=stock_doc(),
        pending=[],
    )
    db.stock_items.docs.append(stock_doc(id="9001", tag_number=9001, gross_weight_grams=5.0,
                                         less_weight_grams=0.0, net_weight_grams=5.0))

    result = asyncio.run(call_request(db))

    assert result["status"] == "pending"
    changes = result["weight_changes"]
    assert len(changes) == 1
    assert changes[0]["tag_number"] == "15138"
    assert changes[0]["stock_net_weight"] == pytest.approx(11.84)
    assert changes[0]["billed_net_weight"] == pytest.approx(11.18)
    assert changes[0]["difference_grams"] == pytest.approx(-0.66)

    inserted = db.pending_approvals.inserted[0]
    assert inserted["type"] == billing._WEIGHT_CHANGE_APPROVAL_TYPE
    assert inserted["data"]["reason_label"] == "Gold hook removed"
    assert inserted["data"]["note"] == "Customer asked to cut the hook"
    assert inserted["data"]["invoice_fingerprint"] == billing._weight_change_fingerprint(invoice)
    assert inserted["status"] == "pending"
    assert inserted["submitted_by"] == "vivek"


def test_request_rejects_unknown_reason(monkeypatch):
    db = install_request_env(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(call_request(db, payload={"reason": "because"}))
    assert exc.value.status_code == 422
    assert "gold hook removed" in exc.value.detail.lower()
    assert db.pending_approvals.inserted == []


def test_request_rejects_when_the_bill_already_matches_stock(monkeypatch):
    invoice = invoice_doc(items=[{
        "description": "FANCY MS DOKIYU", "barcode": "15138", "is_unstock": False,
        "purity": "22K", "gross_weight": 12.83, "less_weight": 0.99, "net_weight": 11.84,
    }])
    db = install_request_env(monkeypatch, invoice=invoice)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(call_request(db))
    assert exc.value.status_code == 409
    assert "already matches" in exc.value.detail


def test_request_is_deduped_while_identical_request_is_pending(monkeypatch):
    invoice = invoice_doc()
    fingerprint = billing._weight_change_fingerprint(invoice)
    existing = {
        "id": "approval-existing",
        "type": billing._WEIGHT_CHANGE_APPROVAL_TYPE,
        "status": "pending",
        "data": {"invoice_id": "inv-1", "invoice_fingerprint": fingerprint},
    }
    db = install_request_env(monkeypatch, invoice=invoice, pending=[existing])

    result = asyncio.run(call_request(db))

    assert result["approval_id"] == "approval-existing"
    assert db.pending_approvals.inserted == []


def test_request_refuses_a_tag_that_is_no_longer_sellable(monkeypatch):
    db = install_request_env(monkeypatch, stock=stock_doc(status="sold", invoice_id="NJ/1/INV/0182"))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(call_request(db))
    assert exc.value.status_code == 409
    assert "no longer available" in exc.value.detail


def weight_change_approval(**data_overrides):
    invoice = invoice_doc()
    data = {
        "invoice_id": "inv-1",
        "invoice_fingerprint": billing._weight_change_fingerprint(invoice),
        "reason": "gold_hook_removed",
        "reason_label": "Gold hook removed",
        "note": "Customer asked to cut the hook",
        "weight_changes": [{
            "item_index": 0,
            "barcode": "15138",
            "tag_number": "15138",
            "description": "FANCY MS DOKIYU",
            "purity": "22K",
            "billed_gross_weight": 12.15,
            "billed_less_weight": 0.97,
            "billed_net_weight": 11.18,
            "stock_gross_weight": 12.83,
            "stock_less_weight": 0.99,
            "stock_net_weight": 11.84,
            "difference_grams": -0.66,
        }],
    }
    data.update(data_overrides)
    return {
        "id": "approval-w1",
        "firm_id": "NJ",
        "type": approvals._WEIGHT_CHANGE_APPROVAL_TYPE,
        "status": "pending",
        "submitted_by": "vivek",
        "submitted_by_name": "Vivek",
        "submitted_at": "2026-11-17T10:00:00+05:30",
        "data": data,
    }


def install_approve_env(monkeypatch, invoice=None, stock=None, approval=None):
    approval = approval or weight_change_approval()
    db = SimpleNamespace(
        invoices=FakeCollection([invoice or invoice_doc()]),
        stock_items=FakeCollection([stock or stock_doc()]),
        pending_approvals=FakeCollection([approval]),
        users=FakeUsers(),
    )
    monkeypatch.setattr(approvals.database, "db", db)
    monkeypatch.setattr(approvals.database, "get_mongo_client", lambda: FakeClient(db))
    monkeypatch.setattr(approvals, "create_audit_log", AsyncMock())
    from app.utils import notify as _notify
    monkeypatch.setattr(_notify, "notify_username", AsyncMock())
    monkeypatch.setattr(_notify, "notify_user", AsyncMock())

    async def _transaction(callback, *args, **kwargs):
        return await callback(FakeSession(db))

    monkeypatch.setattr(approvals, "run_in_transaction", _transaction)
    return db


def test_validate_rejects_a_bill_that_changed_after_the_request(monkeypatch):
    changed = invoice_doc(discount_amount=500)
    install_approve_env(monkeypatch, invoice=changed)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals._validate_weight_change_approval(weight_change_approval()))
    assert exc.value.status_code == 409
    assert "changed" in exc.value.detail.lower()


def test_validate_rejects_billed_weights_that_moved(monkeypatch):
    invoice = invoice_doc(items=[{
        "description": "FANCY MS DOKIYU", "barcode": "15138", "is_unstock": False,
        "purity": "22K", "gross_weight": 12.10, "less_weight": 0.97, "net_weight": 11.13,
    }])
    install_approve_env(monkeypatch, invoice=invoice)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals._validate_weight_change_approval(weight_change_approval()))
    assert exc.value.status_code == 409


def test_validate_rejects_a_finalized_bill(monkeypatch):
    install_approve_env(monkeypatch, invoice=invoice_doc(status="Finalized"))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals._validate_weight_change_approval(weight_change_approval()))
    assert exc.value.status_code == 409
    assert "unfinalized" in exc.value.detail.lower()


def test_apply_moves_stock_to_the_approved_weight_and_keeps_the_original(monkeypatch):
    db = install_approve_env(monkeypatch)

    result = asyncio.run(approvals._apply_weight_change_approval(
        weight_change_approval(), FakeSession(db), admin_user()
    ))

    assert result["applied"][0]["from_net_weight"] == pytest.approx(11.84)
    assert result["applied"][0]["to_net_weight"] == pytest.approx(11.18)
    stock = db.stock_items.docs[0]
    assert stock["gross_weight_grams"] == pytest.approx(12.15)
    assert stock["less_weight_grams"] == pytest.approx(0.97)
    assert stock["net_weight_grams"] == pytest.approx(11.18)
    assert stock["original_gross_weight_grams"] == pytest.approx(12.83)
    assert stock["original_net_weight_grams"] == pytest.approx(11.84)
    assert stock["billed_net_weight_grams"] == pytest.approx(11.18)
    assert "Gold hook removed" in stock["weight_link_reason"]
    assert "approved by vra" in stock["weight_link_reason"]
    assert stock["weight_linked_by"] == "vraj"
    assert len(stock["weight_change_history"]) == 1
    history = stock["weight_change_history"][0]
    assert history["from_net_weight"] == pytest.approx(11.84)
    assert history["to_net_weight"] == pytest.approx(11.18)
    assert history["approval_id"] == "approval-w1"
    assert history["by"] == "vraj"


def test_apply_keeps_the_first_original_weight_on_a_later_change(monkeypatch):
    stock = stock_doc(
        gross_weight_grams=12.15,
        less_weight_grams=0.97,
        net_weight_grams=11.18,
        original_gross_weight_grams=12.83,
        original_net_weight_grams=11.84,
    )
    approval = weight_change_approval()
    approval["data"]["weight_changes"][0].update({
        "stock_net_weight": 11.18,
        "stock_gross_weight": 12.15,
        "billed_net_weight": 10.50,
        "billed_gross_weight": 11.47,
    })
    db = install_approve_env(
        monkeypatch,
        invoice=invoice_doc(items=[{
            "description": "FANCY MS DOKIYU", "barcode": "15138", "is_unstock": False,
            "purity": "22K", "gross_weight": 11.47, "less_weight": 0.97, "net_weight": 10.50,
        }]),
        stock=stock,
        approval=approval,
    )

    asyncio.run(approvals._apply_weight_change_approval(approval, FakeSession(db), admin_user()))

    saved = db.stock_items.docs[0]
    assert saved["net_weight_grams"] == pytest.approx(10.50)
    assert saved["original_net_weight_grams"] == pytest.approx(11.84)
    assert len(saved["weight_change_history"]) == 1


def test_apply_refuses_when_the_tag_was_sold_in_the_meantime(monkeypatch):
    db = install_approve_env(monkeypatch, stock=stock_doc(status="sold", invoice_id="NJ/1/INV/0182"))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals._apply_weight_change_approval(
            weight_change_approval(), FakeSession(db), admin_user()
        ))
    assert exc.value.status_code == 409
    assert "no longer available" in exc.value.detail


def test_apply_refuses_when_the_stock_weight_moved_after_the_request(monkeypatch):
    db = install_approve_env(monkeypatch, stock=stock_doc(net_weight_grams=11.90))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals._apply_weight_change_approval(
            weight_change_approval(), FakeSession(db), admin_user()
        ))
    assert exc.value.status_code == 409
    assert "changed after this request" in exc.value.detail


def test_staff_cannot_approve_their_own_weight_change(monkeypatch):
    install_approve_env(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-w1/approve"),
            "approval-w1",
            current_user=staff_user("vivek"),
        ))
    assert exc.value.status_code == 403
    assert "own request" in exc.value.detail


def test_approve_finalizes_the_bill_and_reports_its_number(monkeypatch):
    db = install_approve_env(monkeypatch)
    finalize = AsyncMock(return_value={"finalized": True, "invoice_number": "NJ/1/INV/0183", "grand_total": 169510})
    monkeypatch.setattr(approvals, "_finalize_weight_change_bill", finalize)

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-w1/approve"),
        "approval-w1",
        current_user=admin_user(),
    ))

    assert result["finalized"] is True
    assert "NJ/1/INV/0183" in result["message"]
    finalize.assert_awaited_once()
    assert finalize.await_args.args[0] == "inv-1"
    assert db.pending_approvals.docs[0]["status"] == "approved"
    assert db.pending_approvals.docs[0]["reviewed_by"] == "vraj"
    assert db.stock_items.docs[0]["net_weight_grams"] == pytest.approx(11.18)


def test_approve_finalizes_with_the_bill_own_firm_when_the_approval_has_none(monkeypatch):
    # A weight-change approval written before firms were stamped carries no
    # firm_id. It used to fall back to NJ, so an IE1 bill never matched inside
    # billing._finalize_invoice_in_transaction: weights approved, bill stuck.
    approval = weight_change_approval()
    approval["firm_id"] = None
    ie1_invoice = invoice_doc(firm_id="IE1")
    # The fingerprint binds the bill's own firm, so it must come from this bill.
    approval["data"]["invoice_fingerprint"] = billing._weight_change_fingerprint(ie1_invoice)
    db = install_approve_env(
        monkeypatch,
        invoice=ie1_invoice,
        approval=approval,
    )
    finalize = AsyncMock(return_value={
        "finalized": True, "invoice_number": "IE1/0460", "grand_total": 169510,
    })
    monkeypatch.setattr(approvals, "_finalize_weight_change_bill", finalize)

    asyncio.run(approvals.approve_entry(
        request("/approvals/approval-w1/approve"),
        "approval-w1",
        current_user=admin_user(),
    ))

    assert finalize.await_args.args[1] == "IE1"
    assert db.pending_approvals.docs[0]["status"] == "approved"


def test_approve_keeps_the_approval_when_the_bill_cannot_finalize(monkeypatch):
    db = install_approve_env(monkeypatch)
    finalize = AsyncMock(return_value={
        "finalized": False,
        "warning": "Weight approved, but the bill still needs attention: Payments exceed payable amount",
    })
    monkeypatch.setattr(approvals, "_finalize_weight_change_bill", finalize)

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-w1/approve"),
        "approval-w1",
        current_user=admin_user(),
    ))

    assert result["finalized"] is False
    assert "needs attention" in result["warning"]
    assert db.pending_approvals.docs[0]["status"] == "approved"
    assert db.stock_items.docs[0]["net_weight_grams"] == pytest.approx(11.18)


def test_bulk_approve_refuses_weight_changes(monkeypatch):
    db = install_approve_env(monkeypatch)
    result = asyncio.run(approvals.bulk_approve_entries(
        request("/approvals/bulk-approve"),
        ["approval-w1"],
        current_user=admin_user(),
    ))
    assert result["successful_count"] == 0
    assert result["failed_count"] == 1
    assert result["details"]["failed"][0]["reason"].startswith("Weight changes finalize a bill")
    assert db.pending_approvals.docs[0]["status"] == "pending"


def test_every_stored_approval_type_serializes_in_the_queue():
    """The approvals list runs PendingApproval(**row) over stored rows.

    A type the model does not know turns the WHOLE queue into a 500 (the browser
    shows "Network Error"). Production really carries all of these, including
    rejected payment deletions and a pending weight change, so every one of them
    must pass the model.
    """
    from app.models.approval import PendingApproval

    stored_types = [
        "jewellery_entry",
        "settlement",
        "supplier_return",
        "ie1_huid_sale",
        "stock_weight_change",
        "payment_deletion",
    ]
    for approval_type in stored_types:
        approval = PendingApproval(
            **{
                "id": f"approval-{approval_type}",
                "type": approval_type,
                "status": "pending",
                "submitted_by": "vivek",
                "submitted_by_name": "Vivek",
                "submitted_at": "2026-11-17T13:43:45.131443+05:30",
                "data": {"invoice_id": "inv-1"},
            }
        )
        assert approval.model_dump()["type"] == approval_type


def test_weight_change_row_from_production_serializes():
    """The exact row that broke the live queue on 2026-11-17."""
    from app.models.approval import PendingApproval

    row = {
        "id": "6eefad11-51dd-40fe-9873-1381bce120d4",
        "firm_id": "NJ",
        "type": "stock_weight_change",
        "status": "pending",
        "submitted_by": "vrajanandpara",
        "submitted_by_name": "Vraj Anandpara",
        "submitted_at": "2026-11-17T13:43:45.131443+05:30",
        "data": {
            "invoice_id": "95053110-30bb-4efc-8225-028ccc616ec3",
            "customer_name": "Kishankumar Thesiya",
            "reason": "gold_hook_removed",
            "reason_label": "Gold hook removed",
            "weight_changes": [{
                "barcode": "15138", "tag_number": "15138",
                "stock_net_weight": 11.84, "billed_net_weight": 11.18,
            }],
        },
    }
    approval = PendingApproval(**row).model_dump()
    assert approval["type"] == "stock_weight_change"
    assert approval["data"]["weight_changes"][0]["billed_net_weight"] == pytest.approx(11.18)


def test_admin_alerts_include_admins_with_is_active_null(monkeypatch):
    """Production admin rows store is_active = null, not true.

    notify_admins filtered on is_active: True, so a new approval request
    notified nobody at all. Only an explicit False may be treated as inactive.
    """
    from app.utils import notify as notify_mod

    sent = []
    captured = {}

    class Users:
        def find(self, query, projection=None, **kwargs):
            captured["query"] = query

            class Cursor:
                async def to_list(self, length=None):
                    return [{"id": "admin-1"}, {"id": "admin-2"}]

            return Cursor()

    monkeypatch.setattr(notify_mod.database, "db", SimpleNamespace(users=Users()))

    async def fake_notify_user(user_id, title, body, url="/", ntype="general", tag=""):
        sent.append(user_id)
        # notify_user now reports its delivery counts; notify_admins reads them.
        return {"in_app": 1, "push_accepted": 0}

    monkeypatch.setattr(notify_mod, "notify_user", fake_notify_user)

    result = asyncio.run(notify_mod.notify_admins("New approval pending", "Weight change"))

    assert captured["query"]["is_active"] == {"$ne": False}
    assert sent == ["admin-1", "admin-2"]
    assert result["admins"] == 2
    assert result["in_app"] == 2


def test_owner_can_approve_his_own_request(monkeypatch):
    """The owner is the business's final signature, so his own request is not a
    dead end: no second admin needed (his self-approval is audited)."""
    from app.config import Config

    monkeypatch.setattr(Config, "OWNER_USERNAME", "vrajanandpara", raising=False)
    db = install_approve_env(monkeypatch, approval=weight_change_approval())
    db.pending_approvals.docs[0]["submitted_by"] = "vrajanandpara"
    finalize = AsyncMock(return_value={"finalized": True, "invoice_number": "NJ/1/INV/0184", "grand_total": 169510})
    monkeypatch.setattr(approvals, "_finalize_weight_change_bill", finalize)

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-w1/approve"),
        "approval-w1",
        current_user=admin_user("vrajanandpara"),
    ))

    assert result["finalized"] is True
    assert db.pending_approvals.docs[0]["status"] == "approved"
    audit_details = approvals.create_audit_log.await_args.kwargs["details"]
    assert audit_details["self_approval"] is True


def test_a_normal_admin_still_cannot_approve_his_own_request(monkeypatch):
    from app.config import Config

    monkeypatch.setattr(Config, "OWNER_USERNAME", "vrajanandpara", raising=False)
    db = install_approve_env(monkeypatch)
    db.pending_approvals.docs[0]["submitted_by"] = "nikesh"

    with pytest.raises(HTTPException) as exc:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-w1/approve"),
            "approval-w1",
            current_user=admin_user("nikesh"),
        ))

    assert exc.value.status_code == 403
    assert db.pending_approvals.docs[0]["status"] == "pending"


def test_owner_exemption_tracks_the_configured_owner_username(monkeypatch):
    from app.config import Config

    monkeypatch.setattr(Config, "OWNER_USERNAME", "someone_else", raising=False)
    assert approvals._may_self_approve({"username": "vrajanandpara"}) is False
    assert approvals._may_self_approve({"username": "someone_else"}) is True
    assert approvals._may_self_approve(None) is False
