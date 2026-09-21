"""Tests for transactional approvals (Sep 21 review fix #3).

approve_entry / bulk_approve_entries previously flipped the approval status
to `approved` BEFORE inserting the settlement/entry, then tried to manually
roll the status back if the insert failed. A crash between the two writes
left an approval marked approved with nothing in the ledger.

Now the insert and the status flip run in one MongoDB transaction. These
tests prove the atomicity contract using the FakeSession pattern from
test_advance_use_safety.py: any exception inside the callback restores the
pre-transaction snapshot of every collection.
"""
import asyncio
import copy
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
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

from fastapi import HTTPException

from app.routers import approvals


def request(path):
    return Request({
        "type": "http",
        "method": "POST",
        "path": path,
        "headers": [],
        "client": ("127.0.0.1", 12345),
    })


def admin_user():
    return {"id": "admin-1", "username": "vraj", "role": "admin"}


def settlement_approval(approval_id="approval-1"):
    return {
        "id": approval_id,
        "type": "settlement",
        "status": "pending",
        "submitted_by": "vivek",
        "submitted_by_name": "Vivek",
        "submitted_at": "2026-09-21T10:00:00+05:30",
        "data": {
            "id": f"settlement-{approval_id}",
            "supplier_id": "supplier-1",
            "supplier_name": "Supplier One",
            "settlement_type": "cash",
            "amount": 5000,
            "settlement_date": "2026-09-21",
        },
    }


class FakeCollection:
    """Session-aware collection standing in for a motor collection."""

    def __init__(self, document=None, docs=None, fail_insert=False, flip_wins=True):
        # document: single doc (pending_approvals); docs: list (settlements)
        self.document = copy.deepcopy(document) if document else None
        self.docs = [copy.deepcopy(d) for d in (docs or [])]
        self.fail_insert = fail_insert
        self.flip_wins = flip_wins
        self.insert_one = AsyncMock(side_effect=self._insert)
        self.find_one = AsyncMock(side_effect=self._find_one)
        self.find_one_and_update = AsyncMock(side_effect=self._find_one_and_update)
        self.update_one = AsyncMock(side_effect=self._update_one)

    def _insert(self, doc, session=None, **kwargs):
        if self.fail_insert:
            raise RuntimeError("simulated insert failure")
        self.docs.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id="fake")

    def _find_one(self, query, session=None, **kwargs):
        if self.document is not None:
            if query.get("id") == self.document.get("id"):
                return copy.deepcopy(self.document)
            return None
        for d in self.docs:
            if all(d.get(k) == v for k, v in query.items() if not isinstance(v, dict)):
                return copy.deepcopy(d)
        return None

    def _find_one_and_update(self, query, update, session=None, return_document=False, **kwargs):
        if self.document is None:
            return None
        if query.get("id") != self.document.get("id"):
            return None
        if not self.flip_wins:
            return None  # simulate another admin having processed it first
        if query.get("status") and self.document.get("status") != query["status"]:
            return None
        self.document = {**self.document, **update["$set"]}
        return copy.deepcopy(self.document)

    def _update_one(self, query, update, session=None, **kwargs):
        if self.document is not None and query.get("id") == self.document.get("id"):
            self.document = {**self.document, **update.get("$set", {})}
        return SimpleNamespace(modified_count=1)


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
            for name in ("pending_approvals", "settlements")
        }
        try:
            return await callback(self)
        except Exception:
            for name, snap in snapshots.items():
                getattr(self.db, name).__dict__.update(copy.deepcopy(snap))
            raise


class FakeClient:
    def __init__(self, db):
        self.db = db

    async def start_session(self):
        return FakeSession(self.db)


def install(monkeypatch, *, approval=None, fail_settlement_insert=False, flip_wins=True):
    approval = approval or settlement_approval()
    pending = FakeCollection(document=approval, flip_wins=flip_wins)
    settlements = FakeCollection(fail_insert=fail_settlement_insert)
    db = SimpleNamespace(pending_approvals=pending, settlements=settlements)
    monkeypatch.setattr(approvals.database, "db", db)
    monkeypatch.setattr(approvals.database, "get_mongo_client", lambda: FakeClient(db))
    monkeypatch.setattr(approvals, "create_audit_log", AsyncMock())
    from app.utils import notify as _notify
    monkeypatch.setattr(_notify, "notify_username", AsyncMock())
    monkeypatch.setattr(approvals, "invalidate_cache", AsyncMock())
    return pending, settlements


def test_happy_path_settlement_inserted_and_approved_together(monkeypatch):
    pending, settlements = install(monkeypatch)

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-1/approve"),
        "approval-1",
        current_user=admin_user(),
    ))

    assert result == {"message": "Entry approved and processed"}
    assert len(settlements.docs) == 1
    assert settlements.docs[0]["created_by"] == "vivek"
    assert pending.document["status"] == "approved"
    assert pending.document["reviewed_by"] == "vraj"


def test_settlement_insert_failure_leaves_approval_pending(monkeypatch):
    pending, settlements = install(monkeypatch, fail_settlement_insert=True)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-1/approve"),
            "approval-1",
            current_user=admin_user(),
        ))

    assert exc_info.value.status_code == 500
    # Nothing inserted and, crucially, status NOT flipped to approved.
    assert len(settlements.docs) == 0
    assert pending.document["status"] == "pending"
    assert "reviewed_by" not in pending.document or pending.document["reviewed_by"] is None


def test_status_race_rolls_back_settlement_insert(monkeypatch):
    # flip_wins=False: another admin processed this approval while we worked.
    pending, settlements = install(monkeypatch, flip_wins=False)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-1/approve"),
            "approval-1",
            current_user=admin_user(),
        ))

    assert exc_info.value.status_code == 409
    # The settlement insert was rolled back with the transaction - no orphan.
    assert len(settlements.docs) == 0
    assert pending.document["status"] == "pending"


def test_invalid_settlement_data_is_rejected_before_any_write(monkeypatch):
    approval = settlement_approval()
    del approval["data"]["supplier_id"]
    pending, settlements = install(monkeypatch, approval=approval)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-1/approve"),
            "approval-1",
            current_user=admin_user(),
        ))

    assert exc_info.value.status_code == 400
    assert len(settlements.docs) == 0
    assert pending.document["status"] == "pending"


def test_no_mongo_client_degrades_to_nonatomic_but_correct_flow(monkeypatch):
    # Standalone mongod / missing client: falls back to sequential execution.
    # Behavior stays correct; only atomicity is lost (documented tradeoff).
    approval = settlement_approval()
    pending = FakeCollection(document=approval)
    settlements = FakeCollection()
    db = SimpleNamespace(pending_approvals=pending, settlements=settlements)
    monkeypatch.setattr(approvals.database, "db", db)
    monkeypatch.setattr(approvals.database, "get_mongo_client", lambda: None)
    monkeypatch.setattr(approvals, "create_audit_log", AsyncMock())
    from app.utils import notify as _notify
    monkeypatch.setattr(_notify, "notify_username", AsyncMock())
    monkeypatch.setattr(approvals, "invalidate_cache", AsyncMock())

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-1/approve"),
        "approval-1",
        current_user=admin_user(),
    ))

    assert result == {"message": "Entry approved and processed"}
    assert len(settlements.docs) == 1
    assert pending.document["status"] == "approved"
