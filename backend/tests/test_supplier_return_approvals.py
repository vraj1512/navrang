import asyncio
import copy
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pymongo.errors import DuplicateKeyError
from starlette.requests import Request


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

from app.routers import approvals
from app.models.approval import PendingApproval


def request(path):
    return Request({
        "type": "http",
        "method": "POST",
        "path": path,
        "headers": [],
        "client": ("127.0.0.1", 12345),
    })


def approval_document():
    return {
        "id": "approval-1",
        "type": "supplier_return",
        "status": "pending",
        "submitted_by": "vivek",
        "submitted_by_name": "Vivek",
        "submitted_at": "2026-07-22T12:00:00+05:30",
        "data": {
            "id": "return-1",
            "supplier_id": "supplier-1",
            "supplier_name": "Supplier One",
            "entry_id": "entry-1",
            "entry_date": "2026-07-20",
            "item_index": 0,
            "item_description": "Ring",
            "purity": 91.6,
            "gross_weight": 5,
            "net_weight": 5,
            "fine_metal_returned": 4.58,
            "return_reason": "faulty",
            "insurance_value": 10000,
            "courier": "Hand delivery",
        },
    }


def install_database(monkeypatch, *, existing=None, insert_error=None):
    approval = approval_document()
    approved = {**copy.deepcopy(approval), "status": "approved"}
    pending = SimpleNamespace(
        find_one=AsyncMock(return_value=approval),
        find_one_and_update=AsyncMock(return_value=approved),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    if insert_error:
        find_one = AsyncMock(side_effect=[None, existing])
    else:
        find_one = AsyncMock(return_value=existing)
    supplier_returns = SimpleNamespace(
        find_one=find_one,
        insert_one=AsyncMock(side_effect=insert_error),
    )
    monkeypatch.setattr(approvals.database, "db", SimpleNamespace(
        pending_approvals=pending,
        suppliers=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "supplier-1", "name": "Supplier One", "deleted_at": None,
        })),
        jewellery_entries=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "entry-1", "items": [{"supplier_id": "supplier-1"}],
        })),
        supplier_returns=supplier_returns,
    ))
    monkeypatch.setattr(approvals, "invalidate_cache", AsyncMock())
    monkeypatch.setattr(approvals, "create_audit_log", AsyncMock())
    return pending, supplier_returns


def admin_user():
    return {"id": "admin-1", "username": "vraj", "role": "admin"}


def test_supplier_return_is_a_valid_pending_approval_type():
    approval = PendingApproval(
        type="supplier_return",
        data={"entry_id": "entry-1", "item_index": 0},
        submitted_by="vivek",
        submitted_by_name="Vivek",
    )

    assert approval.type == "supplier_return"


def test_ie1_huid_sale_is_a_valid_pending_approval_type():
    approval = PendingApproval(
        type="ie1_huid_sale",
        data={"invoice_id": "invoice-1", "invoice_fingerprint": "fingerprint"},
        submitted_by="vivek",
        submitted_by_name="Vivek",
    )

    assert approval.type == "ie1_huid_sale"


def test_restricted_huid_sale_requires_admin_review(monkeypatch):
    approval = {
        "id": "approval-1",
        "type": "ie1_huid_sale",
        "status": "pending",
        "submitted_by": "vivek",
        "submitted_by_name": "Vivek",
        "data": {"invoice_id": "invoice-1", "invoice_fingerprint": "fingerprint"},
    }
    pending = SimpleNamespace(
        find_one=AsyncMock(return_value=approval),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(approvals.database, "db", SimpleNamespace(pending_approvals=pending))

    with pytest.raises(approvals.HTTPException) as exc_info:
        asyncio.run(approvals.approve_entry(
            request("/approvals/approval-1/approve"),
            "approval-1",
            current_user={"id": "manager-1", "username": "owner-reviewer", "role": "manager"},
        ))

    assert exc_info.value.status_code == 403
    assert "Only an admin" in exc_info.value.detail
    pending.find_one_and_update.assert_not_awaited()


def test_admin_rechecks_restricted_huid_sale_before_approval(monkeypatch):
    approval = {
        "id": "approval-1",
        "type": "ie1_huid_sale",
        "status": "pending",
        "submitted_by": "vivek",
        "submitted_by_name": "Vivek",
        "data": {"invoice_id": "invoice-1", "invoice_fingerprint": "fingerprint"},
    }
    approved = {**approval, "status": "approved"}
    pending = SimpleNamespace(
        find_one=AsyncMock(return_value=approval),
        find_one_and_update=AsyncMock(return_value=approved),
    )
    validate = AsyncMock()
    monkeypatch.setattr(approvals.database, "db", SimpleNamespace(pending_approvals=pending))
    monkeypatch.setattr(approvals, "_validate_ie1_huid_sale_approval", validate)
    monkeypatch.setattr(approvals, "create_audit_log", AsyncMock())

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-1/approve"),
        "approval-1",
        current_user=admin_user(),
    ))

    assert result == {"message": "Entry approved and processed"}
    validate.assert_awaited_once_with(approval)
    pending.find_one_and_update.assert_awaited_once()


def test_regular_approval_creates_real_supplier_return(monkeypatch):
    pending, supplier_returns = install_database(monkeypatch)

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-1/approve"),
        "approval-1",
        current_user=admin_user(),
    ))

    assert result == {"message": "Entry approved and processed"}
    supplier_returns.insert_one.assert_awaited_once()
    inserted = supplier_returns.insert_one.await_args.args[0]
    assert inserted["entry_id"] == "entry-1"
    assert inserted["item_index"] == 0
    assert inserted["created_by"] == "vivek"
    pending.find_one_and_update.assert_awaited_once()


def test_duplicate_key_during_approval_is_an_idempotent_success(monkeypatch):
    existing = {"id": "return-existing", "entry_id": "entry-1", "item_index": 0}
    pending, supplier_returns = install_database(
        monkeypatch,
        existing=existing,
        insert_error=DuplicateKeyError("duplicate live item"),
    )

    result = asyncio.run(approvals.approve_entry(
        request("/approvals/approval-1/approve"),
        "approval-1",
        current_user=admin_user(),
    ))

    assert result == {"message": "Entry approved and processed"}
    supplier_returns.insert_one.assert_awaited_once()
    assert supplier_returns.find_one.await_count == 2
    pending.update_one.assert_not_awaited()


def test_bulk_approval_materializes_supplier_return(monkeypatch):
    _pending, supplier_returns = install_database(monkeypatch)

    result = asyncio.run(approvals.bulk_approve_entries(
        request("/approvals/bulk-approve"),
        ["approval-1"],
        current_user=admin_user(),
    ))

    assert result["successful_count"] == 1
    assert result["failed_count"] == 0
    assert result["details"]["successful"] == [{
        "id": "approval-1",
        "type": "supplier_return",
    }]
    supplier_returns.insert_one.assert_awaited_once()
