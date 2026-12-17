"""Approvals must carry their firm into the rows they create.

Legacy pending_approvals have no firm_id, and the materializers used to copy
approval["data"] verbatim, so the created settlement / jewellery entry landed
with no firm at all (visible in both firm books). They now take the firm from
the approval itself.
"""

import asyncio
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

from app.routers import approvals


def install_db(monkeypatch, **collections):
    db = SimpleNamespace(**collections)
    monkeypatch.setattr(approvals.database, "db", db)
    monkeypatch.setattr(approvals, "invalidate_cache", AsyncMock())
    return db


def settlement_approval(**approval_overrides):
    approval = {
        "id": "approval-s1",
        "firm_id": "IE1",
        "type": "settlement",
        "status": "pending",
        "submitted_by": "staff-1",
        "submitted_by_name": "Staff One",
        "data": {
            "id": "settlement-1",
            "supplier_id": "supplier-1",
            "supplier_name": "Astmangal",
            "amount": 25000,
            "payment_mode": "cash",
        },
    }
    approval.update(approval_overrides)
    return approval


def jewellery_approval(**approval_overrides):
    approval = {
        "id": "approval-j1",
        "firm_id": "IE1",
        "type": "jewellery_entry",
        "status": "pending",
        "submitted_by": "staff-1",
        "submitted_by_name": "Staff One",
        "data": {
            "id": "entry-1",
            "entry_date": "2026-12-17",
            "items": [{
                "supplier_id": "supplier-1",
                "supplier_name": "Astmangal",
                "purity": 91.6,
                "gross_weight": 5.0,
                "net_weight": 5.0,
                "wastage_percent": 0,
                "ghat_weight": 0,
                "fine_payable": 4.58,
            }],
        },
    }
    approval.update(approval_overrides)
    return approval


def test_approval_firm_prefers_the_approval_itself():
    assert approvals._approval_firm({"firm_id": "IE1"}) == "IE1"
    assert approvals._approval_firm({"firm_id": None, "data": {"firm_id": "NJ"}}) == "NJ"
    assert approvals._approval_firm({"firm_id": None, "data": {}}) is None
    # Garbage is not a firm; never guess NJ from it.
    assert approvals._approval_firm({"firm_id": "IE", "data": {"firm_id": ""}}) is None


def test_invoice_firm_reads_the_bill_not_the_approval(monkeypatch):
    install_db(monkeypatch, invoices=SimpleNamespace(
        find_one=AsyncMock(return_value={"firm_id": "IE1"}),
    ))
    approval = {"id": "a1", "firm_id": None, "type": "stock_weight_change",
                "data": {"invoice_id": "inv-9"}}

    assert asyncio.run(approvals._invoice_firm(approval)) == "IE1"


def test_invoice_firm_falls_back_to_the_approval_then_nj(monkeypatch):
    install_db(monkeypatch, invoices=SimpleNamespace(
        find_one=AsyncMock(return_value=None),
    ))

    assert asyncio.run(approvals._invoice_firm(
        {"id": "a1", "firm_id": "IE1", "data": {"invoice_id": "gone"}}
    )) == "IE1"
    assert asyncio.run(approvals._invoice_firm(
        {"id": "a2", "firm_id": None, "data": {"invoice_id": "gone"}}
    )) == "NJ"


def test_settlement_from_a_legacy_approval_takes_the_approval_firm(monkeypatch):
    inserted = SimpleNamespace(insert_one=AsyncMock())
    install_db(monkeypatch, settlements=inserted)

    asyncio.run(approvals._insert_settlement_from_approval(settlement_approval(), "approval-s1", None))

    doc = inserted.insert_one.await_args.args[0]
    assert doc["firm_id"] == "IE1"
    assert doc["created_by"] == "staff-1"


def test_settlement_keeps_the_firm_its_submission_already_carries(monkeypatch):
    inserted = SimpleNamespace(insert_one=AsyncMock())
    install_db(monkeypatch, settlements=inserted)
    approval = settlement_approval(firm_id=None)
    approval["data"]["firm_id"] = "NJ"

    asyncio.run(approvals._insert_settlement_from_approval(approval, "approval-s1", None))

    assert inserted.insert_one.await_args.args[0]["firm_id"] == "NJ"


def test_jewellery_entry_from_a_legacy_approval_takes_the_approval_firm(monkeypatch):
    inserted = SimpleNamespace(insert_one=AsyncMock())
    install_db(monkeypatch, jewellery_entries=inserted)

    normalized = asyncio.run(approvals._insert_jewellery_entry_from_approval(jewellery_approval(), None))

    assert normalized["firm_id"] == "IE1"
    assert inserted.insert_one.await_args.args[0]["firm_id"] == "IE1"
    assert inserted.insert_one.await_args.args[0]["status"] == "approved"


@pytest.mark.parametrize("firm", [None, "", "nj", "IE 1"])
def test_jewellery_entry_leaves_the_firm_empty_when_no_approval_firm_exists(monkeypatch, firm):
    inserted = SimpleNamespace(insert_one=AsyncMock())
    install_db(monkeypatch, jewellery_entries=inserted)
    approval = jewellery_approval(firm_id=firm)
    approval["data"]["firm_id"] = firm

    normalized = asyncio.run(approvals._insert_jewellery_entry_from_approval(approval, None))

    # A junk firm is dropped rather than kept or guessed: an "nj" row would be
    # invisible in both firm books.
    assert normalized.get("firm_id") is None


def test_supplier_return_approval_takes_the_entry_firm(monkeypatch):
    inserted = SimpleNamespace(insert_one=AsyncMock())
    install_db(
        monkeypatch,
        suppliers=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "supplier-1", "name": "Astmangal", "deleted_at": None,
        })),
        jewellery_entries=SimpleNamespace(find_one=AsyncMock(return_value={
            "id": "entry-1",
            "firm_id": "NJ",
            "items": [{"supplier_id": "supplier-1"}],
        })),
        supplier_returns=SimpleNamespace(
            find_one=AsyncMock(return_value=None),
            insert_one=inserted.insert_one,
        ),
    )
    approval = {
        "id": "approval-r1",
        "firm_id": None,
        "type": "supplier_return",
        "status": "pending",
        "submitted_by": "staff-1",
        "submitted_by_name": "Staff One",
        "data": {
            "id": "return-1",
            "supplier_id": "supplier-1",
            "supplier_name": "Astmangal",
            "entry_id": "entry-1",
            "entry_date": "2026-12-17",
            "item_index": 0,
            "item_description": "Ring",
            "purity": 91.6,
            "gross_weight": 5.0,
            "net_weight": 5.0,
            "fine_metal_returned": 4.58,
            "return_reason": "faulty",
            "insurance_value": 10000,
            "courier": "Hand delivery",
        },
    }

    document, replayed = asyncio.run(
        approvals._materialize_supplier_return_approval(approval, session=None)
    )

    assert replayed is False
    assert document["firm_id"] == "NJ"
    assert inserted.insert_one.await_args.args[0]["firm_id"] == "NJ"
