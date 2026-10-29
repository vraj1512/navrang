"""Permanent delete: impact preview and the records a force delete touches."""

import asyncio
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.routers import customers  # noqa: E402


class _Database(SimpleNamespace):
    def __getitem__(self, name):
        return getattr(self, name)


class _Aggregate:
    def __init__(self, rows=None):
        self.rows = rows or []

    async def to_list(self, length=1):  # noqa: ARG002
        return self.rows


def _database(counts=None, customer=None):
    counts = counts or {}
    collections = {
        name: SimpleNamespace(
            count_documents=AsyncMock(return_value=counts.get(name, 0)),
            aggregate=Mock(return_value=_Aggregate()),
            delete_many=AsyncMock(),
        )
        for name in customers.PROFILE_ERASED_COLLECTIONS + customers.PROFILE_KEPT_COLLECTIONS
    }
    collections["customers"] = SimpleNamespace(
        find_one=AsyncMock(return_value=customer),
        delete_one=AsyncMock(),
        update_one=AsyncMock(),
    )
    collections["users"] = SimpleNamespace(
        find_one=AsyncMock(return_value={"id": "admin-1", "password_hash": "hash"}),
    )
    return _Database(**collections)


def test_delete_impact_reports_what_is_erased_and_what_stays(monkeypatch):
    customer = {"id": "c1", "name": "Asha Mehta", "contact": "9000000000", "deleted_at": None}
    db = _database(
        counts={"customer_debits": 2, "installment_plans": 1, "invoices": 12, "advances": 1},
        customer=customer,
    )
    monkeypatch.setattr(customers.database, "db", db)

    result = asyncio.run(customers.customer_delete_impact("c1", _={"role": "admin"}))

    assert result["customer"]["name"] == "Asha Mehta"
    assert result["erased"]["customer_debits"] == 2
    assert result["erased"]["installment_plans"] == 1
    assert result["erased"]["sales_entries"] == 0
    assert result["kept"]["invoices"] == 12
    assert result["kept"]["advances"] == 1
    assert result["erased_total"] == 3
    assert result["kept_total"] == 13

    # Every listed collection is counted, so the dialog can show zeros too.
    for name in customers.PROFILE_ERASED_COLLECTIONS + customers.PROFILE_KEPT_COLLECTIONS:
        assert name in result["erased"] or name in result["kept"]


def test_delete_impact_404s_for_a_missing_customer(monkeypatch):
    db = _database(customer=None)
    monkeypatch.setattr(customers.database, "db", db)

    with pytest.raises(HTTPException) as error:
        asyncio.run(customers.customer_delete_impact("missing", _={"role": "admin"}))

    assert error.value.status_code == 404
    for name in customers.PROFILE_ERASED_COLLECTIONS:
        db.__dict__[name].count_documents.assert_not_awaited()


def test_force_delete_erases_profile_records_and_keeps_the_books(monkeypatch):
    customer = {"id": "c1", "name": "Asha Mehta", "contact": "9000000000", "deleted_at": None}
    db = _database(customer=customer)
    monkeypatch.setattr(customers.database, "db", db)
    monkeypatch.setattr(customers, "create_audit_log", AsyncMock())
    monkeypatch.setattr("app.utils.security.verify_password", lambda password, hashed: password == "secret")

    result = asyncio.run(customers.delete_customer(
        customer_id="c1",
        force=True,
        admin_password="secret",
        current_user={"id": "admin-1", "username": "admin", "role": "admin"},
    ))

    assert "PERMANENTLY" in result["message"]
    for name in customers.PROFILE_ERASED_COLLECTIONS:
        db.__dict__[name].delete_many.assert_awaited_once_with({"customer_id": "c1"})
    for name in customers.PROFILE_KEPT_COLLECTIONS:
        db.__dict__[name].delete_many.assert_not_awaited()
    db.customers.delete_one.assert_awaited_once_with({"id": "c1"})


def test_force_delete_refuses_without_the_admin_password(monkeypatch):
    customer = {"id": "c1", "name": "Asha Mehta", "contact": "9000000000", "deleted_at": None}
    db = _database(customer=customer)
    monkeypatch.setattr(customers.database, "db", db)

    with pytest.raises(HTTPException) as error:
        asyncio.run(customers.delete_customer(
            customer_id="c1",
            force=True,
            admin_password=None,
            current_user={"id": "admin-1", "username": "admin", "role": "admin"},
        ))

    assert error.value.status_code == 400
    db.customers.delete_one.assert_not_awaited()