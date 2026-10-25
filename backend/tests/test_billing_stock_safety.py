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

from app.routers import billing


def test_invoice_rejects_duplicate_stock_tag_before_claiming():
    with pytest.raises(billing.HTTPException) as exc_info:
        billing._invoice_stock_barcodes([
            {"barcode": "14001", "net_weight": 5, "metal_rate": 6000},
            {"barcode": 14001, "net_weight": 5, "metal_rate": 6000},
        ])

    assert exc_info.value.status_code == 409
    assert "more than once" in exc_info.value.detail


def test_invoice_allows_multiple_explicit_manual_items_without_barcodes():
    assert billing._invoice_stock_barcodes([
        {"description": "Pendant", "is_unstock": True},
        {"description": "Tops", "is_unstock": True},
    ]) == []


@pytest.mark.parametrize(
    "item, detail",
    [
        ({"description": "Unidentified item", "is_unstock": False}, "explicitly marked off-book"),
        ({"item_id": "14001", "net_weight": 5, "metal_rate": 6000}, "no claimable barcode"),
        ({"barcode": "14001", "net_weight": 0, "metal_rate": 6000}, "positive net weight"),
        ({"barcode": "14001", "net_weight": 5, "metal_rate": 0}, "positive gold rate"),
    ],
)
def test_invoice_rejects_unclaimable_or_unpriced_stock(item, detail):
    # Validation used to hide inside _invoice_stock_barcodes as a side effect and
    # was moved out on purpose: it bricked corrections and splits of invoices
    # finalized before the Jul-2026 hardening, whose stored items legitimately
    # carry is_unstock=False with no barcode. The rules now live in
    # _validate_invoice_stock_lines, called explicitly by draft create, update,
    # correction and finalization (billing.py:1043/2705/2965/4483), so this
    # asserts against that validator and the other tests here keep the pure
    # lookup honest.
    with pytest.raises(billing.HTTPException) as exc_info:
        billing._validate_invoice_stock_lines([item])

    assert exc_info.value.status_code == 422
    assert detail in exc_info.value.detail


def test_finalize_never_loads_deleted_invoice(monkeypatch):
    invoices = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing.finalize_invoice(
            "invoice-1",
            request=SimpleNamespace(headers={}),
            firm_id="NJ",
            current_user={"id": "admin-1", "role": "admin"},
        ))

    assert exc_info.value.status_code == 404
    invoices.find_one.assert_awaited_once_with({"id": "invoice-1", "deleted_at": None})
    invoices.find_one_and_update.assert_not_awaited()


@pytest.mark.parametrize(
    "advance_amount, customer_id, detail",
    [
        (101, "customer-1", "cannot exceed"),
        (10, None, "Select a customer"),
    ],
)
def test_finalize_rejects_invalid_advance_before_lock(
    monkeypatch, advance_amount, customer_id, detail
):
    invoice = {
        "id": "invoice-1",
        "status": "Draft",
        "firm_id": "NJ",
        "deleted_at": None,
        "items": [{"description": "Manual item", "is_unstock": True}],
        "grand_total": 100,
        "advance_amount": advance_amount,
        "customer_id": customer_id,
    }
    invoices = SimpleNamespace(
        find_one=AsyncMock(return_value=invoice),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing.finalize_invoice(
            "invoice-1",
            request=SimpleNamespace(headers={}),
            firm_id="NJ",
            current_user={"id": "admin-1", "role": "admin"},
        ))

    assert exc_info.value.status_code == 400
    assert detail in exc_info.value.detail
    invoices.find_one_and_update.assert_not_awaited()


def test_invoice_stock_claim_requires_ready_verified_tag(monkeypatch):
    stock_items = SimpleNamespace(update_one=AsyncMock(return_value=SimpleNamespace(modified_count=0)))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))
    session = object()

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing._claim_invoice_stock_items_in_session(
            "invoice-1",
            ["14001"],
            session=session,
        ))

    assert exc_info.value.status_code == 409
    query = stock_items.update_one.await_args.args[0]
    assert query["deleted_at"] is None
    assert query["status"] == "in_stock"
    assert query["invoice_id"] is None
    assert {condition.get("tag_workflow_state") for condition in query["$or"]} == {None, "attached_tallied", "allow_no_tag_sale"}
    assert stock_items.update_one.await_args.kwargs["session"] is session


def test_invoice_stock_claims_all_tags_with_invoice_identity(monkeypatch):
    # The claim path also reads each tag for stock-set dissolving (9b634234);
    # None means "no set", so the set logic stays skipped and only the two
    # status updates are asserted.
    stock_items = SimpleNamespace(
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
        find_one=AsyncMock(return_value=None),
    )
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(stock_items=stock_items))

    claimed = asyncio.run(billing._claim_invoice_stock_items_in_session(
        "invoice-1",
        ["14001", "14002"],
        session=object(),
    ))

    assert claimed == ["14001", "14002"]
    assert stock_items.update_one.await_count == 2
    for call in stock_items.update_one.await_args_list:
        assert call.args[1]["$set"]["status"] == "sold"
        assert call.args[1]["$set"]["invoice_id"] == "invoice-1"


def test_ie1_huid_restriction_starts_on_july_1_2026():
    assert billing._is_ie1_restricted_huid({"issue_date": "2026-06-30"}) is False
    assert billing._is_ie1_restricted_huid({"huid": "AB12CD", "issue_date": "2026-07-01"}) is True
    assert billing._is_ie1_restricted_huid({"huid": "AB12CD", "bis_july2026": True}) is True
    assert billing._is_ie1_restricted_huid({"huid": "", "issue_date": "2026-07-01"}) is False
    assert billing._is_ie1_restricted_huid({"huid": "", "bis_july2026": True}) is False


def test_ie1_restricted_huid_sale_requires_matching_admin_approval(monkeypatch):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14052",
        "tag_number": 14052,
        "item_name": "Gents Ring",
        "huids": [{"huid": "AB12CD", "issue_date": "2026-07-01", "bis_july2026": True}],
    }))
    pending = SimpleNamespace(find_one_and_update=AsyncMock(return_value=None))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(
        stock_items=stock_items,
        pending_approvals=pending,
    ))
    invoice = {
        "id": "invoice-1", "firm_id": "IE1", "customer_name": "Vraj",
        "items": [{"barcode": "14052", "net_weight": 4.57, "metal_rate": 6000, "purity": "22K"}],
    }

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing._consume_ie1_huid_sale_approval_in_session(
            invoice, {"username": "vivek"}, session=object(),
        ))

    assert exc_info.value.status_code == 409
    assert "Admin approval is required" in exc_info.value.detail
    query = pending.find_one_and_update.await_args.args[0]
    assert query["data.invoice_id"] == "invoice-1"
    assert query["status"] == "approved"
    assert query["used_at"] is None


def test_ie1_restricted_huid_sale_consumes_one_matching_approval(monkeypatch):
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "14052", "tag_number": 14052, "item_name": "Gents Ring",
        "huids": [{"huid": "AB12CD", "issue_date": "2026-07-01"}],
    }))
    pending = SimpleNamespace(find_one_and_update=AsyncMock(return_value={"id": "approval-1"}))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(
        stock_items=stock_items,
        pending_approvals=pending,
    ))
    invoice = {
        "id": "invoice-1", "firm_id": "IE1", "customer_name": "Vraj",
        "items": [{"barcode": "14052", "net_weight": 4.57, "metal_rate": 6000, "purity": "22K"}],
    }

    asyncio.run(billing._consume_ie1_huid_sale_approval_in_session(
        invoice, {"username": "vivek"}, session=object(),
    ))

    update = pending.find_one_and_update.await_args.args[1]
    assert update["$set"]["used_by"] == "vivek"
