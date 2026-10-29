"""Settlement mutations must resolve ids that still live in an approval."""

import asyncio
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi import HTTPException  # noqa: E402

from app.models.settlement import SettlementCreate  # noqa: E402
from app.routers import settlements  # noqa: E402


class _Database(SimpleNamespace):
    def __getitem__(self, name):
        return getattr(self, name)


def _db(approval=None, supplier=None):
    pending = SimpleNamespace(
        find_one=AsyncMock(return_value=approval),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    return _Database(
        settlements=SimpleNamespace(
            find_one=AsyncMock(return_value=None),
            find_one_and_update=AsyncMock(return_value=None),
            update_one=AsyncMock(),
            delete_one=AsyncMock(),
        ),
        pending_approvals=pending,
        suppliers=SimpleNamespace(find_one=AsyncMock(return_value=supplier or {"id": "s1", "name": "Supplier"})),
    )


def _approval():
    return {
        "id": "approval-1",
        "type": "settlement",
        "status": "pending",
        "data": {
            "id": "settlement-1",
            "supplier_id": "s1",
            "supplier_name": "Supplier",
            "settlement_type": "fine_metal",
            "amount": 42.35,
            "settlement_date": "2026-10-27T19:43:17.691971+05:30",
            "voucher_number": "NJ/271026/001",
            "voucher_images": [],
        },
    }


def _create():
    return SettlementCreate(
        supplier_id="s1",
        supplier_name="Supplier",
        settlement_type="fine_metal",
        amount=45.5,
        notes="corrected",
    )


def test_pending_approval_is_found_by_the_settlement_id(monkeypatch):
    db = _db(approval=_approval())
    monkeypatch.setattr(settlements.database, "db", db)

    found = asyncio.run(settlements._pending_settlement_approval("settlement-1"))

    assert found["id"] == "approval-1"
    query = db.pending_approvals.find_one.await_args.args[0]
    assert {"data.id": "settlement-1"} in query["$or"]


def test_deleting_a_pending_settlement_withdraws_its_approval(monkeypatch):
    db = _db(approval=_approval())
    monkeypatch.setattr(settlements.database, "db", db)
    monkeypatch.setattr(settlements, "create_audit_log", AsyncMock())

    result = asyncio.run(settlements.delete_settlement(
        settlement_id="settlement-1",
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        request=None,
        _=None,
    ))

    assert result["message"] == "Pending settlement withdrawn"
    update = db.pending_approvals.update_one.await_args.args
    assert update[0] == {"id": "approval-1", "status": "pending"}
    assert update[1]["$set"]["status"] == "rejected"
    assert update[1]["$set"]["rejection_reason"] == "Withdrawn before approval"
    db.settlements.delete_one.assert_not_awaited()


def test_editing_a_pending_settlement_updates_the_approval_data(monkeypatch):
    db = _db(approval=_approval())
    monkeypatch.setattr(settlements.database, "db", db)
    monkeypatch.setattr(settlements, "create_audit_log", AsyncMock())

    result = asyncio.run(settlements.update_settlement(
        settlement_id="settlement-1",
        settlement=_create(),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        _=None,
    ))

    assert result.id == "settlement-1"
    assert result.amount == 45.5
    update = db.pending_approvals.update_one.await_args.args
    assert update[1]["$set"]["data"]["amount"] == 45.5
    assert update[1]["$set"]["data"]["voucher_number"] == "NJ/271026/001"


def test_unknown_settlement_still_404s(monkeypatch):
    db = _db(approval=None)
    monkeypatch.setattr(settlements.database, "db", db)

    with pytest.raises(HTTPException) as error:
        asyncio.run(settlements.delete_settlement(
            settlement_id="missing",
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
            request=None,
            _=None,
        ))

    assert error.value.status_code == 404