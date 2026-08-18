import asyncio
import inspect
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder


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

from app.routers import inventory
from app.models.inventory import CreateInventoryTransactionRequest, TransactionType


class FakeCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args, **_kwargs):
        return self

    def limit(self, *_args, **_kwargs):
        return self

    async def to_list(self, _length):
        return self.documents


class FakeSession:
    def __init__(self):
        self.abort_transaction = AsyncMock()
        self.commit_transaction = AsyncMock()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    def start_transaction(self):
        return self

    async def with_transaction(self, callback):
        result = await callback(self)
        await self.commit_transaction()
        return result


class FakeMotorClient:
    """Match Motor's await client.start_session() contract."""

    def __init__(self, session_or_factory):
        self.session_or_factory = session_or_factory
        self.start_session_calls = 0

    async def start_session(self):
        self.start_session_calls += 1
        if callable(self.session_or_factory):
            return self.session_or_factory()
        return self.session_or_factory


class MutatingInsertCollection:
    def __init__(self, *, existing=None, allocations=None, returns=None):
        self.existing = existing
        self.allocations = allocations or []
        self.returns = returns or []
        self.inserted = []

    async def find_one(self, *_args, **_kwargs):
        return self.existing

    def find(self, query, **_kwargs):
        documents = (
            self.returns
            if query.get("transaction_type") == "order_return"
            else self.allocations
        )
        return FakeCursor(documents)

    async def update_one(self, query, update, **_kwargs):
        for allocation in self.allocations:
            if allocation.get("id") != query.get("id"):
                continue
            if allocation.get("reversed_by_transaction_id") is not None:
                return SimpleNamespace(modified_count=0)
            allocation.update(update.get("$set", {}))
            return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)

    async def insert_one(self, document, **_kwargs):
        mongo_id = ObjectId()
        document["_id"] = mongo_id
        self.inserted.append(document)
        return SimpleNamespace(inserted_id=mongo_id)

    async def insert_many(self, documents, **_kwargs):
        ids = []
        for document in documents:
            mongo_id = ObjectId()
            document["_id"] = mongo_id
            ids.append(mongo_id)
        self.inserted.extend(documents)
        return SimpleNamespace(inserted_ids=ids)


def test_inventory_reads_live_database_handle_and_serializes_mongo_ids(monkeypatch):
    mongo_id = ObjectId()
    balances = MagicMock()
    balances.find.return_value = FakeCursor([{
        "_id": mongo_id,
        "purity": "24K",
        "current_stock_grams": 10,
        "available_stock_grams": 10,
        "allocated_stock_grams": 0,
        "total_value": 100,
    }])
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_balances=balances),
    )

    result = asyncio.run(inventory.get_inventory_balance(purity=None, _={}))

    assert result["success"] is True
    assert result["balances"][0]["_id"] == str(mongo_id)
    assert result["totals"]["total_stock_grams"] == 10
    balances.find.assert_called_once_with({})


def test_inventory_transactions_use_live_database_handle(monkeypatch):
    transactions = MagicMock()
    transactions.find.return_value = FakeCursor([{
        "_id": ObjectId(),
        "transaction_type": "purchase",
        "purity": "24K",
    }])
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_transactions=transactions),
    )

    result = asyncio.run(inventory.list_transactions(limit=50, _={}))

    assert result["success"] is True
    assert isinstance(result["transactions"][0]["_id"], str)
    transactions.find.assert_called_once_with({})


def test_inventory_read_endpoints_use_inventory_read_permission():
    balance_dependency = next(
        parameter.default.dependency
        for parameter in inspect.signature(inventory.get_inventory_balance).parameters.values()
        if hasattr(parameter.default, "dependency")
    )
    transaction_dependency = next(
        parameter.default.dependency
        for parameter in inspect.signature(inventory.list_transactions).parameters.values()
        if hasattr(parameter.default, "dependency")
    )

    assert balance_dependency is inventory.require_inventory_read
    assert transaction_dependency is inventory.require_inventory_read


def test_create_transaction_sanitizes_mutated_insert_and_balance(monkeypatch):
    transactions = MutatingInsertCollection()
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(inventory_transactions=transactions),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "update_balance",
        AsyncMock(return_value={
            "_id": ObjectId(),
            "current_stock_grams": 12,
        }),
    )
    monkeypatch.setattr(inventory, "create_audit_log", AsyncMock())
    request = CreateInventoryTransactionRequest(
        transaction_type=TransactionType.PURCHASE,
        purity="22K",
        quantity_grams=2,
        rate_per_gram=6500,
    )

    result = asyncio.run(inventory.create_transaction(
        request,
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    assert isinstance(result["transaction"]["_id"], str)
    assert isinstance(result["updated_balance"]["_id"], str)
    inventory.update_balance.assert_awaited_once_with("22K", 2.0, session=session)
    session.commit_transaction.assert_awaited_once()


def test_allocate_order_sanitizes_idempotent_mongo_document(monkeypatch):
    existing_id = ObjectId()
    transactions = MutatingInsertCollection(existing={
        "_id": existing_id,
        "transaction_type": "order_allocation",
        "order_id": "order-1",
    })
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "items": [{"purity": "22K", "estimated_weight_grams": 2}],
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(orders=orders, inventory_transactions=transactions),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={"current_rate_per_gram": 6500}),
    )

    result = asyncio.run(inventory.allocate_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    assert result["allocation"]["_id"] == str(existing_id)


def test_allocate_order_uses_real_rate_and_sanitizes_bulk_insert(monkeypatch):
    transactions = MutatingInsertCollection()
    orders = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "order-1",
        "order_number": "ORD-1",
        "items": [{"purity": "22K", "estimated_weight_grams": 2, "quantity": 3}],
    }))
    balances = SimpleNamespace(find_one_and_update=AsyncMock(return_value={
        "current_stock_grams": 10,
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            orders=orders,
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={"current_rate_per_gram": 6500}),
    )

    result = asyncio.run(inventory.allocate_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    allocation = result["allocations"][0]
    assert allocation["quantity_grams"] == -6
    assert allocation["rate_per_gram"] == 6500
    assert allocation["transaction_value"] == 39000
    assert isinstance(allocation["_id"], str)
    balance_query = balances.find_one_and_update.await_args.args[0]
    assert balance_query["available_stock_grams"]["$gte"] == pytest.approx(6)


def test_release_order_sanitizes_insert_and_preserves_allocation_rate(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[{
        "_id": ObjectId(),
        "id": "allocation-1",
        "transaction_type": "order_allocation",
        "order_id": "order-1",
        "order_number": "ORD-1",
        "purity": "22K",
        "quantity_grams": -2,
        "rate_per_gram": 6400,
    }])
    balances = SimpleNamespace(find_one_and_update=AsyncMock(return_value={
        "current_stock_grams": 10,
    }))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={
            "current_stock_grams": 10,
            "current_rate_per_gram": 6500,
        }),
    )

    result = asyncio.run(inventory.release_order(
        "order-1",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    jsonable_encoder(result)
    release = result["releases"][0]
    assert release["rate_per_gram"] == 6400
    assert release["transaction_value"] == 12800
    assert release["reversal_of_transaction_id"] == "allocation-1"
    assert isinstance(release["_id"], str)
    session.commit_transaction.assert_awaited_once()


def test_release_order_rejects_missing_rate_before_balance_update(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[{
        "id": "allocation-1",
        "transaction_type": "order_allocation",
        "order_id": "order-1",
        "purity": "22K",
        "quantity_grams": -2,
        "rate_per_gram": 0,
    }])
    balances = SimpleNamespace(find_one_and_update=AsyncMock())
    gold_rates = SimpleNamespace(find_one=AsyncMock(return_value=None))
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
            gold_rates=gold_rates,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={
            "current_stock_grams": 10,
            "current_rate_per_gram": 0,
        }),
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(inventory.release_order(
            "order-1",
            current_user={"id": "user-1", "full_name": "Test User"},
        ))

    assert error.value.status_code == 400
    balances.find_one_and_update.assert_not_awaited()


class StatefulBalanceCollection:
    def __init__(self, *, allocated, available, current):
        self.document = {
            "purity": "22K",
            "allocated_stock_grams": allocated,
            "available_stock_grams": available,
            "current_stock_grams": current,
            "current_rate_per_gram": 6400,
        }

    async def find_one_and_update(self, query, update, **_kwargs):
        minimum = query.get("allocated_stock_grams", {}).get("$gte", 0)
        if self.document["allocated_stock_grams"] < minimum:
            return None
        for field, change in update.get("$inc", {}).items():
            self.document[field] += change
        self.document.update(update.get("$set", {}))
        return dict(self.document)


def test_releasing_order_twice_does_not_release_another_orders_allocation(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[
        {
            "id": "allocation-a",
            "transaction_type": "order_allocation",
            "order_id": "order-a",
            "purity": "22K",
            "quantity_grams": -10,
            "rate_per_gram": 6400,
        },
        {
            "id": "allocation-b",
            "transaction_type": "order_allocation",
            "order_id": "order-b",
            "purity": "22K",
            "quantity_grams": -10,
            "rate_per_gram": 6400,
        },
    ])
    original_find = transactions.find

    def find_for_order(query, **kwargs):
        cursor = original_find(query, **kwargs)
        cursor.documents = [
            document
            for document in cursor.documents
            if document.get("order_id") == query.get("order_id")
        ]
        return cursor

    transactions.find = find_for_order
    balances = StatefulBalanceCollection(allocated=20, available=80, current=100)

    def start_session():
        return FakeSession()

    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(start_session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(side_effect=lambda *_args, **_kwargs: dict(balances.document)),
    )

    first = asyncio.run(inventory.release_order(
        "order-a",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))
    replay = asyncio.run(inventory.release_order(
        "order-a",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    assert len(first["releases"]) == 1
    assert replay["releases"] == []
    assert balances.document["allocated_stock_grams"] == 10
    assert balances.document["available_stock_grams"] == 90
    assert transactions.allocations[1].get("reversed_by_transaction_id") is None


def test_concurrent_release_loser_does_not_touch_shared_balance(monkeypatch):
    transactions = MutatingInsertCollection(allocations=[{
        "id": "allocation-a",
        "transaction_type": "order_allocation",
        "order_id": "order-a",
        "purity": "22K",
        "quantity_grams": -10,
        "rate_per_gram": 6400,
    }])
    transactions.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=0))
    balances = SimpleNamespace(find_one_and_update=AsyncMock())
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )
    monkeypatch.setattr(
        inventory,
        "get_or_create_balance",
        AsyncMock(return_value={
            "current_stock_grams": 100,
            "current_rate_per_gram": 6400,
        }),
    )

    result = asyncio.run(inventory.release_order(
        "order-a",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    assert result["releases"] == []
    balances.find_one_and_update.assert_not_awaited()
    assert transactions.inserted == []


def test_legacy_order_return_prevents_releasing_allocation_again(monkeypatch):
    allocation = {
        "id": "allocation-legacy",
        "transaction_type": "order_allocation",
        "order_id": "order-legacy",
        "purity": "22K",
        "quantity_grams": -5,
        "rate_per_gram": 6200,
    }
    legacy_return = {
        "id": "return-legacy",
        "transaction_type": "order_return",
        "order_id": "order-legacy",
        "purity": "22K",
        "quantity_grams": 5,
        "rate_per_gram": 6200,
    }
    transactions = MutatingInsertCollection(
        allocations=[allocation],
        returns=[legacy_return],
    )
    balances = SimpleNamespace(find_one_and_update=AsyncMock())
    session = FakeSession()
    monkeypatch.setattr(
        inventory.database,
        "db",
        SimpleNamespace(
            inventory_transactions=transactions,
            inventory_balances=balances,
        ),
    )
    monkeypatch.setattr(
        inventory.database,
        "client",
        FakeMotorClient(session),
    )

    result = asyncio.run(inventory.release_order(
        "order-legacy",
        current_user={"id": "user-1", "full_name": "Test User"},
    ))

    assert result["releases"] == []
    balances.find_one_and_update.assert_not_awaited()


@pytest.mark.parametrize(
    ("transaction_type", "quantity"),
    [
        (TransactionType.PURCHASE, -1),
        (TransactionType.ORDER_RETURN, -1),
        (TransactionType.ORDER_ALLOCATION, 1),
        (TransactionType.WASTAGE, 1),
        (TransactionType.SALE, 1),
    ],
)
def test_inventory_transaction_types_reject_wrong_quantity_sign(
    transaction_type,
    quantity,
):
    with pytest.raises(HTTPException) as error:
        inventory.validate_transaction_quantity_sign(transaction_type, quantity)

    assert error.value.status_code == 400


@pytest.mark.parametrize(
    ("transaction_type", "quantity"),
    [
        (TransactionType.PURCHASE, 1),
        (TransactionType.ORDER_RETURN, 1),
        (TransactionType.ORDER_ALLOCATION, -1),
        (TransactionType.WASTAGE, -1),
        (TransactionType.SALE, -1),
        (TransactionType.ADJUSTMENT, 1),
        (TransactionType.ADJUSTMENT, -1),
    ],
)
def test_inventory_transaction_types_accept_correct_quantity_sign(
    transaction_type,
    quantity,
):
    inventory.validate_transaction_quantity_sign(transaction_type, quantity)


def test_create_transaction_rejects_wrong_sign_before_database_write():
    request = CreateInventoryTransactionRequest(
        transaction_type=TransactionType.SALE,
        purity="22K",
        quantity_grams=1,
        rate_per_gram=6500,
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(inventory.create_transaction(
            request,
            current_user={"id": "user-1", "full_name": "Test User"},
        ))

    assert error.value.status_code == 400
    assert "must be negative" in error.value.detail


@pytest.mark.parametrize(
    ("transaction_type", "quantity"),
    [
        (TransactionType.ORDER_ALLOCATION, -1),
        (TransactionType.ORDER_RETURN, 1),
    ],
)
def test_create_transaction_rejects_dedicated_order_lifecycle_types(
    transaction_type,
    quantity,
):
    request = CreateInventoryTransactionRequest(
        transaction_type=transaction_type,
        purity="22K",
        quantity_grams=quantity,
        rate_per_gram=6500,
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(inventory.create_transaction(
            request,
            current_user={"id": "user-1", "full_name": "Test User"},
        ))

    assert error.value.status_code == 400
    assert "dedicated order inventory lifecycle endpoint" in error.value.detail


def test_allocate_and_release_use_inventory_write_permission():
    for endpoint in (inventory.allocate_order, inventory.release_order):
        parameter = inspect.signature(endpoint).parameters["current_user"]
        assert parameter.default.dependency is inventory.require_inventory_write

    admin = {"role": "admin", "allowed_modules": []}
    staff_writer = {"role": "staff", "allowed_modules": ["inventory_write"]}
    staff_reader = {"role": "staff", "allowed_modules": ["inventory_read"]}
    assert asyncio.run(inventory.require_inventory_write(current_user=admin)) == admin
    assert asyncio.run(inventory.require_inventory_write(current_user=staff_writer)) == staff_writer
    with pytest.raises(HTTPException) as denied:
        asyncio.run(inventory.require_inventory_write(current_user=staff_reader))
    assert denied.value.status_code == 403
