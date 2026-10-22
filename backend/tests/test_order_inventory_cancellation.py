import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


class _FirmRequest:
    """Minimal Request stand-in: verify_firm_access only reads headers and
    query params, and returns immediately for the NJ firm."""
    headers: dict = {}
    query_params: dict = {}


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

from app.routers import inventory as inventory_router
from app.routers import orders


def current_user():
    return {"id": "admin-1", "username": "Vraj", "role": "admin"}


def active_order():
    return {
        "id": "order-1",
        "order_number": "NJ-2026-0001",
        "status": "booked",
        "deleted_at": None,
        "items": [],
        "status_history": [],
    }


def release_result(*, released=True):
    releases = []
    if released:
        releases.append({
            "id": "return-1",
            "transaction_type": "order_return",
            "purity": "22K",
            "quantity_grams": 6,
            "rate_per_gram": 6400,
            "transaction_value": 38400,
            "reversal_of_transaction_id": "allocation-1",
        })
    return {
        "success": True,
        "message": (
            "Inventory released successfully"
            if released
            else "Order allocations already released"
        ),
        "releases": releases,
    }


def install_order_database(monkeypatch, *, update_side_effect=None):
    order_collection = SimpleNamespace(
        find_one=AsyncMock(return_value=active_order()),
        update_one=AsyncMock(side_effect=update_side_effect),
    )
    monkeypatch.setattr(
        orders.database,
        "db",
        SimpleNamespace(orders=order_collection),
    )
    monkeypatch.setattr(orders, "create_audit_log", AsyncMock())
    return order_collection


def test_order_release_adapter_uses_canonical_lifecycle_and_preserves_rate(monkeypatch):
    canonical_release = AsyncMock(return_value=release_result())
    monkeypatch.setattr(inventory_router, "release_order", canonical_release)

    result = asyncio.run(orders.release_inventory_for_order(
        "order-1",
        current_user(),
    ))

    canonical_release.assert_awaited_once()
    called_order_id, actor = canonical_release.await_args.args
    assert called_order_id == "order-1"
    assert actor["full_name"] == "Vraj"
    assert result == {
        "released": 1,
        "details": [{
            "purity": "22K",
            "weight": 6,
            "transaction_id": "return-1",
            "reversal_of_transaction_id": "allocation-1",
        }],
        "message": "Inventory released successfully",
    }


def test_order_release_adapter_reuses_canonical_callback_with_external_session(monkeypatch):
    session = object()
    release_in_transaction = AsyncMock(return_value=release_result())
    monkeypatch.setattr(
        inventory_router,
        "_release_order_in_transaction",
        release_in_transaction,
    )

    result = asyncio.run(orders.release_inventory_for_order(
        "order-1",
        current_user(),
        session=session,
    ))

    assert result["released"] == 1
    assert release_in_transaction.await_args.args[0] == "order-1"
    assert release_in_transaction.await_args.args[2] is session


def test_soft_cancel_does_not_mutate_order_when_inventory_rate_is_invalid(monkeypatch):
    order_collection = install_order_database(monkeypatch)
    no_rate = orders.HTTPException(
        status_code=400,
        detail="No valid gold rate found for 22K. Please sync gold rates first.",
    )
    monkeypatch.setattr(
        inventory_router,
        "release_order",
        AsyncMock(side_effect=no_rate),
    )

    with pytest.raises(orders.HTTPException) as error:
        asyncio.run(orders.cancel_order(
            "order-1",
            request=_FirmRequest(),
            firm_id="NJ",
            force=False,
            reason="Customer cancelled this order",
            current_user=current_user(),
        ))

    assert error.value.status_code == 400
    assert "No valid gold rate" in error.value.detail
    order_collection.update_one.assert_not_awaited()
    orders.create_audit_log.assert_not_awaited()


def test_soft_cancel_retry_does_not_replay_inventory_release(monkeypatch):
    order_collection = install_order_database(
        monkeypatch,
        update_side_effect=[RuntimeError("injected order update failure"), SimpleNamespace()],
    )
    canonical_release = AsyncMock(side_effect=[
        release_result(released=True),
        release_result(released=False),
    ])
    monkeypatch.setattr(inventory_router, "release_order", canonical_release)

    with pytest.raises(RuntimeError, match="injected order update failure"):
        asyncio.run(orders.cancel_order(
            "order-1",
            request=_FirmRequest(),
            firm_id="NJ",
            force=False,
            reason="Customer cancelled this order",
            current_user=current_user(),
        ))

    result = asyncio.run(orders.cancel_order(
        "order-1",
        request=_FirmRequest(),
        firm_id="NJ",
        force=False,
        reason="Customer cancelled this order",
        current_user=current_user(),
    ))

    assert result["message"] == "Order cancelled"
    assert canonical_release.await_count == 2
    assert order_collection.update_one.await_count == 2
    orders.create_audit_log.assert_awaited_once()
