import asyncio
import importlib.util
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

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

from app.models.stock import (
    BulkLocationAssignRequest,
    BulkPrintQueueRequest,
    BulkRfidVerifyItem,
    BulkRfidVerifyRequest,
    PrintJobStatusUpdate,
    RfidScanRequest,
    RfidVerifyRequest,
    StockBatchUpdate,
    StockItem,
    StockItemCreate,
    StockItemUpdate,
)


ROUTER_PATH = Path(__file__).resolve().parents[1] / "app" / "routers" / "stock.py"
SPEC = importlib.util.spec_from_file_location("rfid_stock_router_under_test", ROUTER_PATH)
stock = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(stock)


class AsyncCursor:
    def __init__(self, documents):
        self._documents = documents

    def __aiter__(self):
        self._iterator = iter(self._documents)
        return self

    async def __anext__(self):
        try:
            return next(self._iterator)
        except StopIteration as exc:
            raise StopAsyncIteration from exc


class FluentAsyncCursor(AsyncCursor):
    def sort(self, *args, **kwargs):
        return self

    def skip(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self


class ToListCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    async def to_list(self, *args, **kwargs):
        return list(self.documents)


def stock_item(tag_number=14001, **overrides):
    values = {
        "id": str(tag_number),
        "tag_number": tag_number,
        "item_name": "Test Ring",
        "category": "Ring",
        "purity": "22K",
        "touch": "916",
        "gross_weight_grams": 5.125,
        "net_weight_grams": 5.125,
        "making_code": "AJ9.5",
        "entered_by": "tester",
    }
    values.update(overrides)
    return StockItem(**values).model_dump()


def stock_create(**overrides):
    values = {
        "item_name": "Test Ring",
        "category": "Ring",
        "purity": "22K",
        "touch": "916",
        "gross_weight_grams": 5.125,
        "making_code": "AJ9.5",
    }
    values.update(overrides)
    return StockItemCreate(**values)


def test_stock_create_calculates_net_weight_and_rejects_nonpositive_net():
    calculated = stock_create(
        gross_weight_grams=10,
        less_weight_grams=1,
        packaging_weight_grams=0.5,
        melting_ghat_grams=0.25,
        net_weight_grams=999,
    )
    assert calculated.net_weight_grams == 8.25

    with pytest.raises(ValueError, match="Net weight must be greater than zero"):
        stock_create(gross_weight_grams=5, less_weight_grams=5)


@pytest.mark.parametrize(
    ("gross_weight", "huids", "intent", "required", "recommended", "reason"),
    [
        (1.999, [], "print_later", True, True, "under_2g"),
        (2.000, [], "no_tag", False, False, "not_required"),
        (8.500, [{"huid": "AB12CD"}], "print_now", True, True, "has_huid"),
        (8.500, [], "print_now", True, False, "manual"),
    ],
)
def test_stock_create_applies_explicit_tag_print_decision(
    monkeypatch, gross_weight, huids, intent, required, recommended, reason,
):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(
            gross_weight_grams=gross_weight,
            huids=huids,
            tag_print_intent=intent,
        ),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert prepared["tag_workflow_required"] is required
    assert prepared["tag_workflow_state"] == ("product_added" if required else None)
    assert prepared["tag_print_recommended"] is recommended
    assert prepared["tag_print_reason"] == reason


def test_stock_create_does_not_allow_recommended_item_to_waive_tag(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            stock_create(gross_weight_grams=1.999, tag_print_intent="no_tag"),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert exc_info.value.status_code == 422
    assert "cannot waive" in exc_info.value.detail


def test_stock_update_rejects_invalid_weights_before_write(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=stock_item(14001, gross_weight_grams=5)),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.update_stock_item(
            14001,
            StockItemUpdate(less_weight_grams=6),
            request=SimpleNamespace(client=None),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert exc_info.value.status_code == 422
    collection.update_one.assert_not_awaited()


def test_stock_update_keeps_no_huid_hallmark_choices_mutually_exclusive(monkeypatch):
    item = stock_item(
        14001,
        status="in_stock",
        hallmark_state="stamped_no_huid",
        has_bis_hallmark=True,
        huids=[],
    )

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(hallmark_state="not_hallmarked"),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    assert item["hallmark_state"] == "not_hallmarked"
    assert item["has_bis_hallmark"] is False

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(has_bis_hallmark=True),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    assert item["hallmark_state"] == "stamped_no_huid"
    assert item["has_bis_hallmark"] is True

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(hallmark_state="stamped_no_huid", has_bis_hallmark=False),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    assert item["hallmark_state"] == "stamped_no_huid"
    assert item["has_bis_hallmark"] is False


def test_stock_update_removing_the_last_huid_returns_to_bis_huid_pending(monkeypatch):
    item = stock_item(
        14001,
        status="in_stock",
        huid="AB12CD",
        huids=[{"huid": "AB12CD", "weight_grams": 5.125}],
        hallmark_state="huid_done",
        has_bis_hallmark=True,
    )

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(huids=[]),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert item["huid"] is None
    assert item["huids"] == []
    assert item["hallmark_state"] == "stamped_no_huid"
    assert item["has_bis_hallmark"] is True


def test_stock_update_registers_each_piece_category_for_later_huid_selection(monkeypatch):
    item = stock_item(14001, status="in_stock", huids=[])

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    stock_items = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    huid_categories = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        huid_categories=huid_categories,
    ))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(huids=[
            {"huid": "AB12CD", "category": " Ring "},
            {"huid": "EF34GH", "category": "RING"},
            {"huid": "IJ56KL", "category": "Pendant Set"},
        ]),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert huid_categories.update_one.await_count == 2
    assert [call.args[0] for call in huid_categories.update_one.await_args_list] == [
        {"category_key": "pendant set"},
        {"category_key": "ring"},
    ]


def test_stock_addons_roll_up_legacy_charge_totals_for_create(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(
            diamond_charges=999,
            other_charges=999,
            other_charges_desc="Client supplied text",
            addons=[
                {"addon_type": "Diamond", "label": "Diamond", "quantity": 2, "weight": 0.2, "rate": 500, "amount": 1000},
                {"addon_type": "Rhodium", "label": "Rhodium", "quantity": 1, "weight": 0, "rate": 0, "amount": 250},
                {"addon_type": "Hallmark", "label": "BIS hallmark", "quantity": 1, "weight": 0, "rate": 75, "amount": 75},
                {"addon_type": "Kundan", "label": "Kundan work", "quantity": 1, "weight": 0, "rate": 0, "amount": 300},
                {"addon_type": "Special Labour", "label": "Jali setting", "quantity": 1, "weight": 0, "rate": 0, "amount": 125},
            ],
        ),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert prepared["diamond_charges"] == 1000.0
    assert prepared["rhodium_charges"] == 250.0
    assert prepared["hallmark_charges"] == 75.0
    assert prepared["other_charges"] == 425.0
    assert prepared["other_charges_desc"] == "Kundan work:300, Jali setting:125"
    assert len(prepared["addons"]) == 5


def test_stock_addon_update_refreshes_totals_and_legacy_patch_preserves_them(monkeypatch):
    item = stock_item(
        14001,
        status="in_stock",
        diamond_charges=100,
        rhodium_charges=20,
        hallmark_charges=75,
        other_charges=80,
        other_charges_desc="Polish:80",
    )

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(addons=[
            {"addon_type": "Diamond", "label": "Diamond", "quantity": 1, "weight": 0.1, "rate": 600, "amount": 600},
            {"addon_type": "Other", "label": "Enamel", "quantity": 1, "weight": 0, "rate": 0, "amount": 200},
        ]),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert item["diamond_charges"] == 600.0
    assert item["rhodium_charges"] == 0.0
    assert item["hallmark_charges"] == 0.0
    assert item["other_charges"] == 200.0
    assert item["other_charges_desc"] == "Enamel:200"

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(notes="Checked after import"),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert item["diamond_charges"] == 600.0
    assert item["other_charges_desc"] == "Enamel:200"


def test_stock_addon_update_can_clear_all_derived_charge_totals(monkeypatch):
    item = stock_item(
        14001,
        status="in_stock",
        diamond_charges=600,
        other_charges=200,
        other_charges_desc="Enamel:200",
    )

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(addons=[]),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert item["addons"] == []
    assert item["diamond_charges"] == 0.0
    assert item["rhodium_charges"] == 0.0
    assert item["hallmark_charges"] == 0.0
    assert item["other_charges"] == 0.0
    assert item["other_charges_desc"] is None


def test_stock_delete_rejects_item_claimed_after_initial_read(monkeypatch):
    item = stock_item(14001, status="in_stock", invoice_id=None)

    async def claim_before_delete(*_args, **_kwargs):
        item.update({"status": "sold", "invoice_id": "invoice-1"})
        return SimpleNamespace(modified_count=0)

    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        update_one=AsyncMock(side_effect=claim_before_delete),
    )
    audit = AsyncMock()
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", audit)

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.delete_stock_item(
            14001,
            request=SimpleNamespace(client=None),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert exc_info.value.status_code == 409
    assert "changed" in exc_info.value.detail.lower()
    delete_filter = collection.update_one.await_args.args[0]
    assert delete_filter["deleted_at"] is None
    assert delete_filter["invoice_id"] is None
    assert set(delete_filter["status"]["$nin"]) == {"sold", "finalizing", "Finalizing"}
    audit.assert_not_awaited()


def request_with_idempotency(key):
    return SimpleNamespace(headers={"Idempotency-Key": key}, client=None)


def test_stock_create_requires_idempotency_key(monkeypatch):
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=SimpleNamespace(find_one=AsyncMock())),
    )

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.create_stock_item(
            SimpleNamespace(headers={}, client=None),
            stock_create(),
            current_user={"id": "user-1", "username": "tester"},
        ))

    assert exc_info.value.status_code == 400
    assert "Idempotency-Key" in exc_info.value.detail


def test_stock_create_replays_exact_idempotent_result_without_allocating_tag(monkeypatch):
    payload = stock_create()
    existing = stock_item(14001)
    existing.update({
        "entered_by_id": "user-1",
        "creation_idempotency_key": "stock-create-0001",
        "creation_payload_hash": stock._stock_create_payload_hash(payload),
    })
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=existing),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=stock_items))
    allocate_tag = AsyncMock()
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", allocate_tag)
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    result = asyncio.run(stock.create_stock_item(
        request_with_idempotency("stock-create-0001"),
        payload,
        current_user={"id": "user-1", "username": "tester", "role": "admin"},
    ))

    assert result.tag_number == 14001
    stock_items.find_one.assert_awaited_once_with({
        "entered_by_id": "user-1",
        "creation_idempotency_key": "stock-create-0001",
    })
    allocate_tag.assert_not_awaited()
    stock_items.insert_one.assert_not_awaited()


def test_stock_create_rejects_reused_key_with_different_payload(monkeypatch):
    payload = stock_create(item_name="Replacement Ring")
    original_payload = stock_create(item_name="Original Ring")
    existing = stock_item(14001, item_name="Original Ring")
    existing.update({
        "entered_by_id": "user-1",
        "creation_idempotency_key": "stock-create-0002",
        "creation_payload_hash": stock._stock_create_payload_hash(original_payload),
    })
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value=existing))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=stock_items))
    allocate_tag = AsyncMock()
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", allocate_tag)

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.create_stock_item(
            request_with_idempotency("stock-create-0002"),
            payload,
            current_user={"id": "user-1", "username": "tester"},
        ))

    assert exc_info.value.status_code == 409
    allocate_tag.assert_not_awaited()


def test_stock_create_recovers_winner_after_idempotency_index_race(monkeypatch):
    payload = stock_create()
    winner = stock_item(14001)
    winner.update({
        "entered_by_id": "user-1",
        "creation_idempotency_key": "stock-create-0003",
        "creation_payload_hash": stock._stock_create_payload_hash(payload),
    })
    stock_items = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, winner]),
        insert_one=AsyncMock(side_effect=stock.DuplicateKeyError("duplicate operation")),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=stock_items))
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", AsyncMock(return_value=14002))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    result = asyncio.run(stock.create_stock_item(
        request_with_idempotency("stock-create-0003"),
        payload,
        current_user={"id": "user-1", "username": "tester", "role": "admin"},
    ))

    assert result.tag_number == 14001
    assert stock_items.find_one.await_count == 2
    audit.assert_not_awaited()


def test_stock_create_registers_huid_categories_after_saving(monkeypatch):
    payload = stock_create(huids=[
        {"huid": "AB12CD", "category": " Ring "},
        {"huid": "EF34GH", "category": "Pendant Set"},
    ])
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    huid_categories = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        huid_categories=huid_categories,
        stock_category_defaults=SimpleNamespace(replace_one=AsyncMock()),
    ))
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", AsyncMock(return_value=14002))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    result = asyncio.run(stock.create_stock_item(
        request_with_idempotency("stock-create-categories-0001"),
        payload,
        current_user={"id": "user-1", "username": "tester", "role": "admin"},
    ))

    assert result.tag_number == 14002
    stock_items.insert_one.assert_awaited_once()
    assert huid_categories.update_one.await_count == 2
    assert [call.args[0] for call in huid_categories.update_one.await_args_list] == [
        {"category_key": "pendant set"},
        {"category_key": "ring"},
    ]


def test_stock_create_hard_deletes_selected_huid_manager_entry_after_insert(monkeypatch):
    payload = stock_create(
        touch="916",
        huids=[{
            "huid": "AB12CD",
            "weight_grams": 5.125,
            "issue_date": "2026-06-30",
            "centre": "VAB",
            "category": "Ring",
        }],
        huid_manager_entry_ids=["manager-1"],
    )
    manager_entry = {
        "id": "manager-1",
        "huid": "AB12CD",
        "weight_grams": 5.125,
        "purity": "916",
        "category": "Ring",
        "centre": "VAB",
        "issue_date": "2026-06-30",
        "deleted_at": None,
    }
    events = []

    async def insert_stock(_document, session=None):
        assert session is transaction_session
        events.append("stock_insert")

    async def delete_huids(query, session=None):
        assert session is transaction_session
        events.append("huid_hard_delete")
        assert query == {"id": {"$in": ["manager-1"]}, "deleted_at": None}
        return SimpleNamespace(deleted_count=1)

    class TransactionSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def with_transaction(self, callback):
            return await callback(self)

    transaction_session = TransactionSession()
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=insert_stock,
    )
    huid_entries = SimpleNamespace(
        find_one=AsyncMock(return_value=manager_entry),
        delete_many=delete_huids,
    )
    huid_categories = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        huid_entries=huid_entries,
        huid_categories=huid_categories,
        stock_category_defaults=SimpleNamespace(replace_one=AsyncMock()),
    ))
    monkeypatch.setattr(stock.database, "client", SimpleNamespace(
        start_session=AsyncMock(return_value=transaction_session),
    ))
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", AsyncMock(return_value=14003))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    result = asyncio.run(stock.create_stock_item(
        request_with_idempotency("stock-create-huid-manager-0001"),
        payload,
        current_user={"id": "user-1", "username": "tester", "role": "admin"},
    ))

    assert result.tag_number == 14003
    assert events == ["stock_insert", "huid_hard_delete"]
    assert audit.await_args.kwargs["details"]["huid_manager_claims"] == ["AB12CD"]


def test_stock_create_keeps_huid_manager_entry_when_stock_insert_fails(monkeypatch):
    payload = stock_create(
        touch="916",
        huids=[{
            "huid": "AB12CD",
            "weight_grams": 5.125,
            "issue_date": "2026-06-30",
            "centre": "VAB",
            "category": "Ring",
        }],
        huid_manager_entry_ids=["manager-1"],
    )
    manager_entry = {
        "id": "manager-1",
        "huid": "AB12CD",
        "weight_grams": 5.125,
        "purity": "916",
        "category": "Ring",
        "centre": "VAB",
        "issue_date": "2026-06-30",
        "deleted_at": None,
    }

    class TransactionSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def with_transaction(self, callback):
            return await callback(self)

    transaction_session = TransactionSession()
    delete_huids = AsyncMock()
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(side_effect=RuntimeError("stock insert failed")),
    )
    huid_entries = SimpleNamespace(
        find_one=AsyncMock(return_value=manager_entry),
        delete_many=delete_huids,
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        huid_entries=huid_entries,
    ))
    monkeypatch.setattr(stock.database, "client", SimpleNamespace(
        start_session=AsyncMock(return_value=transaction_session),
    ))
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", AsyncMock(return_value=14004))

    with pytest.raises(RuntimeError, match="stock insert failed"):
        asyncio.run(stock.create_stock_item(
            request_with_idempotency("stock-create-huid-manager-0002"),
            payload,
            current_user={"id": "user-1", "username": "tester", "role": "admin"},
        ))

    delete_huids.assert_not_awaited()


def test_stock_create_rejects_stale_huid_manager_selection_before_insert(monkeypatch):
    payload = stock_create(
        touch="916",
        huids=[{"huid": "AB12CD", "weight_grams": 5.125, "category": "Ring"}],
        huid_manager_entry_ids=["manager-missing"],
    )

    class TransactionSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def with_transaction(self, callback):
            return await callback(self)

    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    huid_entries = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        delete_many=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        huid_entries=huid_entries,
    ))
    monkeypatch.setattr(stock.database, "client", SimpleNamespace(
        start_session=AsyncMock(return_value=TransactionSession()),
    ))
    monkeypatch.setattr(stock, "get_next_tag_number_from_counter", AsyncMock(return_value=14005))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.create_stock_item(
            request_with_idempotency("stock-create-huid-manager-0003"),
            payload,
            current_user={"id": "user-1", "username": "tester", "role": "admin"},
        ))

    assert exc_info.value.status_code == 409
    assert "no longer available" in exc_info.value.detail
    stock_items.insert_one.assert_not_awaited()
    huid_entries.delete_many.assert_not_awaited()


def test_staff_stock_create_requires_only_jewellery_photo(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            stock_create(),
            current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
        ))

    assert exc_info.value.status_code == 422
    assert exc_info.value.detail == "Staff stock entry requires: jewellery image"


def test_staff_stock_create_allows_missing_supplier_tag_photo(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(image_urls=[" https://img.example/ring.jpg "]),
        current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
    ))

    assert prepared["image_urls"] == ["https://img.example/ring.jpg"]
    assert prepared["supplier_tag_image_url"] is None
    assert prepared["supplier_tag_image_urls"] == []
    assert prepared["supplier_tag_image_rotations"] == []


def test_staff_stock_create_keeps_optional_front_and_back_supplier_tag_photos(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(
            image_urls=["https://img.example/ring.jpg"],
            supplier_tag_image_url=" https://img.example/tag-front.jpg ",
            supplier_tag_image_urls=[" https://img.example/tag-back.jpg ", "https://img.example/tag-front.jpg"],
            supplier_tag_image_rotations=[90, 180],
        ),
        current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
    ))

    assert prepared["supplier_tag_image_url"] == "https://img.example/tag-front.jpg"
    assert prepared["supplier_tag_image_urls"] == ["https://img.example/tag-back.jpg"]
    assert prepared["supplier_tag_image_rotations"] == [90, 180]


def test_staff_gold_stock_normalizes_legacy_making_to_per_gram(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(
            making_charges=1550,
            image_urls=["https://img.example/ring.jpg"],
        ),
        current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
    ))

    assert prepared["making_charge_type"] == "/g"
    assert prepared["making_charge_rate"] == 1550
    assert prepared["making_charges"] == 1550


def test_admin_can_keep_fixed_or_percentage_gold_making(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    defaulted = asyncio.run(stock._prepare_stock_create_data(
        stock_create(making_charges=1550),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    fixed = asyncio.run(stock._prepare_stock_create_data(
        stock_create(making_charge_type="Fixed", making_charges=1550),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    percentage = asyncio.run(stock._prepare_stock_create_data(
        stock_create(making_charge_type="%", making_charge_rate=12),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert defaulted["making_charge_type"] == "/g"
    assert fixed["making_charge_type"] == "Fixed"
    assert fixed["making_charge_rate"] == 1550
    assert percentage["making_charge_type"] == "%"
    assert percentage["making_charge_rate"] == 12


def test_staff_gold_stock_rejects_percentage_making(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock._prepare_stock_create_data(
            stock_create(
                making_charge_type="%",
                making_charge_rate=12,
                image_urls=["https://img.example/ring.jpg"],
            ),
            current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
        ))

    assert exc_info.value.status_code == 422
    assert "Only an admin" in exc_info.value.detail


def test_stock_update_preserves_existing_making_method_when_only_rate_changes(monkeypatch):
    item = stock_item(
        14001,
        metal="Gold",
        making_charge_type="Fixed",
        making_charge_rate=2500,
        making_charges=2500,
    )

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(making_charge_rate=3000, making_charges=3000),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert item["making_charge_type"] == "Fixed"
    assert item["making_charge_rate"] == 3000
    assert item["making_charges"] == 3000


def test_staff_stock_create_reuses_database_supplier_name(monkeypatch):
    suppliers = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "sup-1",
        "name": "Rajkot Gold Works",
        "deleted_at": None,
    }))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(suppliers=suppliers))
    payload = stock_create(
        supplier_id="sup-1",
        supplier_name="Spoofed Name",
        supplier_purity=92,
        wastage_percent=4,
        image_urls=[" https://img.example/ring.jpg "],
        supplier_tag_image_url=" https://img.example/tag.jpg ",
        batch_id=" JUL-21-RINGS ",
    )

    prepared = asyncio.run(stock._prepare_stock_create_data(
        payload,
        current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
    ))

    assert prepared["supplier_name"] == "Rajkot Gold Works"
    assert prepared["supplier_purity"] == 92
    assert prepared["wastage_percent"] == 4
    assert prepared["batch_id"] == "JUL-21-RINGS"
    assert prepared["image_urls"] == ["https://img.example/ring.jpg"]
    suppliers.find_one.assert_awaited_once_with({"id": "sup-1", "deleted_at": None})


def test_staff_stock_create_validates_matching_touch_when_supplier_purity_is_set(monkeypatch):
    suppliers = SimpleNamespace(find_one=AsyncMock(return_value={
        "id": "sup-1",
        "name": "Rajkot Gold Works",
        "deleted_at": None,
    }))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(suppliers=suppliers))
    base = {
        "supplier_id": "sup-1",
        "supplier_purity": 92,
        "image_urls": ["https://img.example/ring.jpg"],
    }

    prepared = asyncio.run(stock._prepare_stock_create_data(
        stock_create(**base),
        current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
    ))
    assert prepared["wastage_percent"] == 0
    assert prepared["supplier_tag_image_url"] is None

    with pytest.raises(stock.HTTPException) as wrong_touch:
        asyncio.run(stock._prepare_stock_create_data(
            stock_create(**base, wastage_percent=4, touch="833"),
            current_user={"id": "staff-1", "username": "vivek", "role": "staff"},
        ))
    assert wrong_touch.value.status_code == 422
    assert "touch 916" in wrong_touch.value.detail


def test_pos_lookup_rejects_unavailable_or_unverified_stock(monkeypatch):
    collection = SimpleNamespace(find_one=AsyncMock(return_value=stock_item(
        14001,
        status="in_stock",
        tag_workflow_required=True,
        tag_workflow_state="tag_printed",
    )))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as not_verified:
        asyncio.run(stock.get_pos_ready_stock_item(14001, current_user={"username": "vivek"}))
    assert not_verified.value.status_code == 409
    assert "verify" in not_verified.value.detail.lower()

    collection.find_one.return_value = {
        **stock_item(
            14001,
            status="in_stock",
            tag_workflow_required=True,
            tag_workflow_state="attached_tallied",
        ),
        "deleted_at": "2026-07-21T12:00:00+05:30",
    }
    with pytest.raises(stock.HTTPException) as deleted:
        asyncio.run(stock.get_pos_ready_stock_item(14001, current_user={"username": "vivek"}))
    assert deleted.value.status_code == 409

    collection.find_one.return_value = stock_item(
        14001,
        status="in_stock",
        tag_workflow_required=True,
        tag_workflow_state="attached_tallied",
    )
    ready = asyncio.run(stock.get_pos_ready_stock_item(14001, current_user={"username": "vivek"}))
    assert ready.tag_number == 14001


def test_pos_lookup_keeps_legacy_imported_stock_compatible(monkeypatch):
    legacy = stock_item(
        12999,
        status="in_stock",
        tag_workflow_required=False,
        tag_workflow_state=None,
        rfid_epc=None,
        rfid_tid=None,
    )
    collection = SimpleNamespace(find_one=AsyncMock(return_value=legacy))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    ready = asyncio.run(stock.get_pos_ready_stock_item(
        12999,
        current_user={"username": "vivek"},
    ))

    assert ready.tag_number == 12999
    assert ready.tag_workflow_required is False


def test_pos_lookup_accepts_intentionally_untagged_stock(monkeypatch):
    item = stock_item(
        14005,
        status="in_stock",
        tag_workflow_required=False,
        tag_workflow_state=None,
        tag_print_intent="no_tag",
        tag_print_recommended=False,
        tag_print_reason="not_required",
    )
    collection = SimpleNamespace(find_one=AsyncMock(return_value=item))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    ready = asyncio.run(stock.get_pos_ready_stock_item(14005, current_user={"username": "vivek"}))

    assert ready.tag_number == 14005
    assert ready.tag_print_intent == "no_tag"


def test_pos_search_only_queries_intentionally_untagged_ready_stock(monkeypatch):
    ready_item = stock_item(
        14005,
        status="in_stock",
        tag_workflow_required=False,
        tag_print_intent="no_tag",
        tag_print_reason="not_required",
    )
    stock_items = SimpleNamespace(
        find=Mock(return_value=FluentAsyncCursor([ready_item])),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=stock_items))

    result = asyncio.run(stock.search_pos_ready_untagged_stock(
        q="Rajkot",
        limit=12,
        current_user={"username": "vivek"},
    ))

    assert [item.tag_number for item in result] == [14005]
    query = stock_items.find.call_args.args[0]
    assert query["status"] == "in_stock"
    assert query["invoice_id"] is None
    assert query["tag_workflow_required"] == {"$ne": True}
    assert query["tag_print_intent"] == "no_tag"


def test_batch_reconciliation_persists_counts_and_requires_mismatch_reason(monkeypatch):
    items = [
        stock_item(14001, batch_id="NJ-260814-01", gross_weight_grams=1.999, tag_print_intent="print_now", tag_print_recommended=True),
        stock_item(14002, batch_id="NJ-260814-01", gross_weight_grams=2.001, tag_print_intent="no_tag", tag_print_recommended=False),
    ]
    stock_items = SimpleNamespace(find=Mock(return_value=ToListCursor(items)))
    stock_batches = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(
        stock_items=stock_items,
        stock_batches=stock_batches,
    ))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    result = asyncio.run(stock.update_stock_batch_receiving(
        "NJ-260814-01",
        StockBatchUpdate(
            declared_gross_weight_grams=4,
            expected_item_count=2,
        ),
        request=SimpleNamespace(client=None),
        current_user={"username": "vraj"},
    ))

    assert result["entered_gross_weight_grams"] == 4
    assert result["gross_difference_grams"] == 0
    assert result["print_recommended_count"] == 1
    assert result["no_tag_count"] == 1
    assert result["print_threshold_grams"] == 2
    stock_batches.update_one.assert_awaited_once()

    with pytest.raises(stock.HTTPException) as mismatch:
        asyncio.run(stock.update_stock_batch_receiving(
            "NJ-260814-01",
            StockBatchUpdate(
                declared_gross_weight_grams=4.5,
                expected_item_count=3,
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "vraj"},
        ))
    assert mismatch.value.status_code == 422
    assert "discrepancy reason" in mismatch.value.detail


def test_staff_cannot_mark_or_restore_melted_stock(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=stock_item(14001, status="in_stock")),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as mark_melted:
        asyncio.run(stock.update_stock_status(
            14001,
            stock.StockStatus.MELTED,
            request=SimpleNamespace(client=None),
            current_user={"username": "vivek", "role": "staff"},
        ))
    assert mark_melted.value.status_code == 403
    collection.update_one.assert_not_awaited()

    collection.find_one.return_value = stock_item(14001, status="melted")
    with pytest.raises(stock.HTTPException) as restore_melted:
        asyncio.run(stock.update_stock_status(
            14001,
            stock.StockStatus.IN_STOCK,
            request=SimpleNamespace(client=None),
            current_user={"username": "vivek", "role": "staff"},
        ))
    assert restore_melted.value.status_code == 403

    collection.find_one.return_value = stock_item(14001, status="in_stock")
    with pytest.raises(stock.HTTPException) as generic_patch:
        asyncio.run(stock.update_stock_item(
            14001,
            StockItemUpdate(status="melted"),
            request=SimpleNamespace(client=None),
            current_user={"username": "vivek", "role": "staff"},
        ))
    assert generic_patch.value.status_code == 403
    collection.update_one.assert_not_awaited()


def test_melt_is_owner_only(monkeypatch):
    monkeypatch.setattr(stock.database, "db", SimpleNamespace())

    with pytest.raises(stock.HTTPException) as denied:
        asyncio.run(stock.melt_stock_item(
            14888,
            request=SimpleNamespace(client=None),
            current_user={"username": "vivek", "role": "staff"},
        ))

    assert denied.value.status_code == 403


def test_melt_moves_huid_to_manager_and_unmelt_restores_it(monkeypatch):
    item = stock_item(14888, status="in_stock", huids=[{"huid": "AB12CD", "weight_grams": 5.0}])
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    huid_entries = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
        delete_one=AsyncMock(),
    )
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=stock_items, huid_entries=huid_entries),
    )
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    melted = asyncio.run(stock.melt_stock_item(
        14888,
        request=SimpleNamespace(client=None),
        current_user={"username": "vraj", "role": "admin"},
    ))

    assert melted["huid_moved"] == ["AB12CD"]
    inserted = huid_entries.insert_one.await_args.args[0]
    assert inserted["huid"] == "AB12CD"
    assert inserted["notes"].startswith("Auto-added from IE1 melt")
    status_update, clear_update = stock_items.update_one.await_args_list
    assert status_update.args[1]["$set"]["status"] == "melted"
    assert clear_update.args[1]["$set"]["huids"][0]["huid"] == ""
    melt_call_count = len(stock_items.update_one.await_args_list)

    stock_items.find_one.return_value = {
        **item,
        "status": "melted",
        "huids": [{"huid": ""}],
        "released_huids": ["AB12CD"],
    }
    huid_entries.find_one.return_value = {"id": "entry-1"}

    undone = asyncio.run(stock.unmelt_stock_item(
        14888,
        request=SimpleNamespace(client=None),
        current_user={"username": "vraj", "role": "admin"},
    ))

    assert undone["huid_restored"] == ["AB12CD"]
    assert huid_entries.delete_one.await_args.args[0] == {"id": "entry-1"}
    unmelt_status = stock_items.update_one.await_args_list[melt_call_count].args[1]["$set"]
    assert unmelt_status["status"] == "in_stock"


def test_stock_list_filters_inventory_fields_and_search(monkeypatch):
    collection = SimpleNamespace(
        count_documents=AsyncMock(return_value=0),
        find=Mock(return_value=FluentAsyncCursor([])),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    result = asyncio.run(stock.list_stock_items(
        request=SimpleNamespace(client=None),
        page=1,
        page_size=20,
        status=None,
        product="Classic Ring",
        category=None,
        subcategory="Wedding",
        purity="22K",
        metal="Gold",
        location=None,
        batch_id="JUL-21-RINGS",
        storage_location_name="Display Tray 1",
        supplier_id="sup-1",
        tag_workflow=None,
        has_images=True,
        has_huid=False,
        date_from="2026-07-01",
        date_to="2026-07-31",
        min_net_weight=1.5,
        max_net_weight=8,
        search="Rajkot",
        current_user={"username": "vraj"},
    ))

    assert result.total == 0
    query = collection.count_documents.await_args.args[0]
    assert query["batch_id"]["$options"] == "i"
    assert query["storage_location_name"]["$options"] == "i"
    assert query["supplier_id"]["$options"] == "i"
    assert query["item_name"]["$regex"] == "^Classic\\ Ring$"
    assert query["subcategory"]["$regex"] == "^Wedding$"
    assert query["purity"]["$regex"] == "^22K$"
    assert query["net_weight_grams"] == {"$gte": 1.5, "$lte": 8}
    assert query["entry_date"]["$gte"] == "2026-07-01T00:00:00"
    assert query["entry_date"]["$lte"] == "2026-07-31T23:59:59.999999"
    and_conditions = query["$and"]
    assert any("$or" in condition and any("item_name" in term for term in condition["$or"]) for condition in and_conditions)
    assert any("image_urls.0" in term for condition in and_conditions if "$or" in condition for term in condition["$or"])
    assert any(
        "$or" in condition
        and any(term.get("huid") == {"$exists": False} for term in condition["$or"])
        for condition in and_conditions
    )


def test_stock_create_recovery_is_scoped_to_current_creator(monkeypatch):
    existing = stock_item(14001)
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value=existing))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=stock_items))

    result = asyncio.run(stock.get_stock_by_idempotency_key(
        "stock-create-0004",
        current_user={"id": "user-2", "username": "other-user"},
    ))

    assert result.tag_number == 14001
    stock_items.find_one.assert_awaited_once_with({
        "entered_by_id": "user-2",
        "creation_idempotency_key": "stock-create-0004",
    })


def test_new_stock_epcs_use_nj_prefix_and_eight_decimal_tag_digits():
    expected_epcs = {
        14001: "4E4A00014001",
        14004: "4E4A00014004",
        14999: "4E4A00014999",
        99999: "4E4A00099999",
        999999: "4E4A00999999",
        99_999_999: "4E4A99999999",
    }

    for tag_number, epc in expected_epcs.items():
        assert stock.tag_number_to_epc(tag_number) == epc
        assert stock.normalize_epc(f"  {epc.lower()}  ") == epc
        assert stock.epc_to_tag_number(epc) == tag_number

    assert stock.normalize_epc("4E4A00014001" + "0" * 12) == "4E4A00014001"
    assert stock.normalize_epc("0" * 12 + "4E4A00014001") == "4E4A00014001"

    with pytest.raises(ValueError, match="99,999,999"):
        stock.tag_number_to_epc(100_000_000)

    # Existing tags remain readable while newly printed tags use the NJ scheme.
    assert stock.epc_to_tag_number("0000000036B1") == 14001
    assert stock.epc_to_tag_number("0000000000000000000036B1") == 14001

    for invalid in ("", "XYZ", "4E4A1234ABCD", "0" * 11, "0" * 13):
        with pytest.raises(ValueError):
            stock.normalize_epc(invalid)


def test_tid_normalization_is_canonical_and_rejects_zero_or_partial_bytes():
    assert stock.normalize_tid(" e280 a1 ") == "E280A1"
    assert stock.normalize_tid(None) is None
    for invalid in ("000000", "E28", "E2-80"):
        with pytest.raises(ValueError):
            stock.normalize_tid(invalid)


def test_tspl_sanitizes_database_text_and_writes_expected_epc():
    item = stock_item(
        item_name='Ring"\nPRINT 99,99',
        huid='ABC"\rCLS',
        size='12"\n',
    )

    tspl, epc = stock.build_rfid_tspl(item)

    assert epc == "4E4A00014001"
    assert tspl.startswith("SIZE 103.0 mm,36.0 mm\n")
    assert "GAP 0.18 inch,0 inch\n" in tspl
    assert "DIRECTION 1\n" in tspl
    rfid_line = next(line for line in tspl.splitlines() if line.startswith("RFID WRITE"))
    assert rfid_line == f'RFID WRITE,0,H,0,{len(epc)},EPC,"{epc}"'
    assert int(rfid_line.split(",")[4]) == len(epc)
    assert tspl.count("PRINT 1,1") == 1
    assert "PRINT 99,99\n" not in tspl
    # front flap: item name upright (rotation 0), on its own line
    assert '"3",0,1,1,"Ring\' PRINT 99,99"' in tspl
    # back flap prints upright too (calendar fold, not flipped)
    assert '"3",0,1,1,"ABC\' CLS"' in tspl
    assert '"3",0,1,1,"S:12\'"' in tspl
    # single upright barcode carrying the tag number
    assert '"128",34,0,0,2,2,"14001"' in tspl
    assert ",180," not in tspl
    assert tspl.count("RFID WRITE") == 1


def test_tspl_calendar_fold_all_upright_single_barcode():
    item = stock_item(14001)
    tspl, _ = stock.build_rfid_tspl(item)
    assert tspl.count("BARCODE ") == 1
    assert '"3",0,1,1,"Test Ring"' in tspl
    assert '"3",0,1,1,"GW:5.125g"' in tspl
    assert '"3",0,1,1,"NW:5.125g"' in tspl
    # "NJ " prefix dropped — the logo bitmap sits in that freed space instead;
    # touch is still pulled from the item (22K/916)
    assert '"3",0,1,1,"22K916 14001"' in tspl
    assert '"3",0,1,1,"NJ 22K916 14001"' not in tspl
    assert ",180," not in tspl


def test_tspl_embeds_nj_logo_bitmap_on_top_flap():
    item = stock_item(14001)
    tspl, _ = stock.build_rfid_tspl(item)
    if stock.Image is None:
        pytest.skip("Pillow is not installed in this environment")
    assert "BITMAP " in tspl
    # exactly one bitmap command, placed at the configured logo position
    bx = stock._rfid_d(stock.RFID_LOGO_X_MM)
    by = stock._rfid_d(stock.RFID_LOGO_Y_MM)
    assert f"BITMAP {bx},{by}," in tspl
    assert tspl.count("BITMAP ") == 1


def test_tspl_charge_boxes_are_dynamic_and_skip_zero_slots():
    # a plain gold ring with no extra charges prints no charge boxes at all
    plain = stock_item(14001)
    plain_tspl, _ = stock.build_rfid_tspl(plain)
    assert "Rs:" not in plain_tspl

    # The four largest saved addon amounts print; zero values are skipped.
    charged = stock_item(
        14001,
        addons=[
            {"addon_type": "Diamond", "label": "Diamond", "amount": 200},
            {"addon_type": "Hallmark", "label": "Hallmark", "amount": 4000},
            {"addon_type": "Kundan", "label": "Kundan Work", "amount": 5598.5},
            {"addon_type": "Other", "label": "Ignored", "amount": 0},
        ],
    )
    charged_tspl, _ = stock.build_rfid_tspl(charged)
    assert '"2",0,1,1,"Rs:200"' in charged_tspl
    assert '"2",0,1,1,"Rs:4000"' in charged_tspl
    assert '"2",0,1,1,"Rs:5598.50"' in charged_tspl
    assert "Rs:0" not in charged_tspl
    assert charged_tspl.count("Rs:") == 3


def test_tspl_skips_rfid_encode_when_disabled():
    item = stock_item(14001)
    tspl, _ = stock.build_rfid_tspl(item, encode_rfid=False)
    assert "RFID WRITE" not in tspl
    assert tspl.count("PRINT 1,1") == 1
    assert tspl.count("BARCODE ") == 1


def test_scan_classifies_exact_duplicate_unexpected_and_invalid(monkeypatch):
    expected = stock_item(14001)
    unexpected = stock_item(14002)
    collection = SimpleNamespace(
        find=lambda query: AsyncCursor([expected, unexpected]),
    )
    proof_collection = SimpleNamespace(insert_many=AsyncMock())
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=proof_collection),
    )
    expected_epc = stock.tag_number_to_epc(14001)
    unexpected_epc = stock.tag_number_to_epc(14002)

    result = asyncio.run(
        stock.scan_rfid_tags(
            RfidScanRequest(
                epcs=[expected_epc, expected_epc.lower(), unexpected_epc, "bad"],
                expected_tag_numbers=[14001],
                tid_by_epc={expected_epc: "E280A1"},
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        )
    )

    assert [item.tag_number for item in result["present"]] == [14001]
    assert result["missing"] == []
    assert result["duplicate_epcs"] == [expected_epc]
    assert result["unexpected"][0]["decoded_tag_number"] == 14002
    assert result["invalid"][0]["epc"] == "bad"
    assert result["verification_tokens"]["14001"]
    proof_collection.insert_many.assert_awaited_once()
    assert proof_collection.insert_many.await_args.args[0][0]["rfid_tid"] == "E280A1"


def test_scan_without_tid_classifies_epc_but_does_not_mint_attachment_proof(monkeypatch):
    expected = stock_item(14001)
    collection = SimpleNamespace(find=lambda query: AsyncCursor([expected]))
    proof_collection = SimpleNamespace(insert_many=AsyncMock())
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=proof_collection),
    )
    expected_epc = stock.tag_number_to_epc(14001)

    result = asyncio.run(
        stock.scan_rfid_tags(
            RfidScanRequest(
                epcs=[expected_epc],
                expected_tag_numbers=[14001],
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        )
    )

    assert [item.tag_number for item in result["present"]] == [14001]
    assert result["verification_tokens"] == {}
    proof_collection.insert_many.assert_not_awaited()


def test_scan_accepts_zero_padded_nj_epc_from_reader(monkeypatch):
    expected = stock_item(14001)
    collection = SimpleNamespace(find=lambda query: AsyncCursor([expected]))
    proof_collection = SimpleNamespace(insert_many=AsyncMock())
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=proof_collection),
    )
    epc = stock.tag_number_to_epc(14001)
    padded_epc = epc + "0" * 12

    result = asyncio.run(
        stock.scan_rfid_tags(
            RfidScanRequest(
                epcs=[padded_epc],
                expected_tag_numbers=[14001],
                tid_by_epc={padded_epc: "E280A1"},
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        )
    )

    assert [item.tag_number for item in result["present"]] == [14001]
    assert result["verification_tokens"]["14001"]
    assert proof_collection.insert_many.await_args.args[0][0]["rfid_epc"] == epc


def test_scan_classifies_96_bit_epc_without_querying_out_of_range_mongo_int(monkeypatch):
    huge_epc = "F" * 24
    collection = SimpleNamespace(find=Mock(return_value=AsyncCursor([])))
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=SimpleNamespace()),
    )

    result = asyncio.run(stock.scan_rfid_tags(
        RfidScanRequest(epcs=[huge_epc]),
        request=SimpleNamespace(client=None),
        current_user={"username": "tester"},
    ))

    assert collection.find.call_args.args[0] == {"tag_number": {"$in": []}}
    assert result["unexpected"] == [{
        "epc": huge_epc,
        "decoded_tag_number": None,
        "reason": "Decoded tag number is outside the ERP database range",
    }]


def test_verify_uses_atomic_eligibility_filter_and_exact_epc(monkeypatch):
    item = stock_item(14001)
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        find_one_and_update=AsyncMock(return_value={**item, "rfid_epc": stock.tag_number_to_epc(14001)}),
    )
    proofs = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value={"id": "proof"}),
        update_one=AsyncMock(),
        delete_one=AsyncMock(),
    )
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=proofs),
    )
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    asyncio.run(
        stock.verify_and_save_rfid(
            14001,
            RfidVerifyRequest(
                rfid_epc=stock.tag_number_to_epc(14001),
                verification_token="x" * 32,
                rfid_tid="E280A1",
                source="utouch2",
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        )
    )

    atomic_filter = collection.find_one_and_update.await_args.args[0]
    update = collection.find_one_and_update.await_args.args[1]
    assert atomic_filter["deleted_at"] is None
    assert atomic_filter["invoice_id"] is None
    assert set(atomic_filter["status"]["$nin"]) == {"sold", "melted"}
    assert set(update["$set"]) == {
        "rfid_epc",
        "rfid_encoded_at",
        "tag_workflow_state",
        "tag_verified_at",
        "last_modified",
        "modified_by",
        "rfid_tid",
        "tag_no_tag_sale_allowed_at",
        "tag_no_tag_sale_allowed_by",
    }
    audit.assert_awaited_once()
    proof_filter = proofs.find_one_and_update.await_args.args[0]
    assert proof_filter["id"] == "x" * 32
    assert proof_filter["tag_number"] == 14001
    assert proof_filter["rfid_epc"] == stock.tag_number_to_epc(14001)
    assert proof_filter["rfid_tid"] == "E280A1"
    assert proof_filter["username"] == "tester"
    assert proof_filter["consumed_at"] is None
    assert "$gt" in proof_filter["expires_at"]
    proofs.delete_one.assert_awaited_once()


def test_verify_exact_retry_returns_already_attached_item_without_mutation(monkeypatch):
    epc = stock.tag_number_to_epc(14001)
    item = stock_item(
        14001,
        rfid_epc=epc,
        rfid_tid="E280A1",
        tag_workflow_required=True,
        tag_workflow_state="attached_tallied",
        tag_verified_at="2026-07-25T20:23:30+05:30",
    )
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        find_one_and_update=AsyncMock(),
    )
    proofs = SimpleNamespace(find_one_and_update=AsyncMock())
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(stock_items=collection, rfid_scan_proofs=proofs),
    )
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    result = asyncio.run(
        stock.verify_and_save_rfid(
            14001,
            RfidVerifyRequest(
                rfid_epc=epc,
                verification_token="x" * 32,
                rfid_tid="E280A1",
                source="utouch2",
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        )
    )

    assert result.tag_workflow_state == "attached_tallied"
    assert result.rfid_epc == epc
    assert result.rfid_tid == "E280A1"
    collection.find_one_and_update.assert_not_awaited()
    proofs.find_one_and_update.assert_not_awaited()
    audit.assert_not_awaited()


def test_verify_retry_with_different_tid_still_conflicts(monkeypatch):
    epc = stock.tag_number_to_epc(14001)
    item = stock_item(
        14001,
        rfid_epc=epc,
        rfid_tid="E280A1",
        tag_workflow_required=True,
        tag_workflow_state="attached_tallied",
        tag_verified_at="2026-07-25T20:23:30+05:30",
    )
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(
            stock.verify_and_save_rfid(
                14001,
                RfidVerifyRequest(
                    rfid_epc=epc,
                    verification_token="x" * 32,
                    rfid_tid="E280A2",
                    source="utouch2",
                ),
                request=SimpleNamespace(client=None),
                current_user={"username": "tester"},
            )
        )

    assert exc_info.value.status_code == 409
    collection.find_one_and_update.assert_not_awaited()


def test_verify_rejects_wrong_epc_before_mutation(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=stock_item(14001)),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(
            stock.verify_and_save_rfid(
                14001,
                RfidVerifyRequest(
                    rfid_epc=stock.tag_number_to_epc(14002),
                    verification_token="x" * 32,
                ),
                request=SimpleNamespace(client=None),
                current_user={"username": "tester"},
            )
        )

    assert exc_info.value.status_code == 400
    collection.find_one_and_update.assert_not_awaited()


def test_generic_stock_update_cannot_bypass_rfid_verification(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=stock_item(14001)),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(
            stock.update_stock_item(
                14001,
                StockItemUpdate(rfid_epc=stock.tag_number_to_epc(14001)),
                request=SimpleNamespace(client=None),
                current_user={"username": "tester"},
            )
        )

    assert exc_info.value.status_code == 400
    collection.update_one.assert_not_awaited()


def test_print_status_retry_is_idempotent_and_keeps_stock_workflow_in_sync(monkeypatch):
    printed_job = {"id": "job-1", "tag_number": 14001, "status": "printed", "active": False}
    print_jobs = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=None),
        find_one=AsyncMock(return_value=printed_job),
    )
    stock_items = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(print_jobs=print_jobs, stock_items=stock_items),
    )

    result = asyncio.run(
        stock.update_rfid_print_job_status(
            "job-1",
            PrintJobStatusUpdate(status="printed"),
            request=SimpleNamespace(client=None),
            current_user={"username": "bridge"},
        )
    )

    assert result["job"]["status"] == "printed"
    stock_items.update_one.assert_awaited_once()
    workflow_update = stock_items.update_one.await_args.args[1]
    assert workflow_update["$set"]["tag_workflow_state"] == "tag_printed"
    assert workflow_update["$set"]["tag_workflow_required"] is True
    assert workflow_update["$unset"] == {"tag_verified_at": ""}


def test_verify_requires_tid_for_legacy_and_workflow_items(monkeypatch):
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=stock_item(
            14001,
            tag_workflow_required=True,
            tag_workflow_state="print_queued",
        )),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    collection.find_one.return_value = stock_item(14001)
    with pytest.raises(stock.HTTPException) as legacy_no_tid:
        asyncio.run(stock.verify_and_save_rfid(
            14001,
            RfidVerifyRequest(
                rfid_epc=stock.tag_number_to_epc(14001),
                verification_token="x" * 32,
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        ))
    assert legacy_no_tid.value.status_code == 400
    collection.find_one_and_update.assert_not_awaited()

    collection.find_one.return_value = stock_item(
        14001,
        tag_workflow_required=True,
        tag_workflow_state="print_queued",
    )

    with pytest.raises(stock.HTTPException) as not_printed:
        asyncio.run(stock.verify_and_save_rfid(
            14001,
            RfidVerifyRequest(
                rfid_epc=stock.tag_number_to_epc(14001),
                verification_token="x" * 32,
                rfid_tid="E280A1",
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        ))
    assert not_printed.value.status_code == 409

    collection.find_one.return_value = stock_item(
        14001,
        tag_workflow_required=True,
        tag_workflow_state="tag_printed",
    )
    with pytest.raises(stock.HTTPException) as no_tid:
        asyncio.run(stock.verify_and_save_rfid(
            14001,
            RfidVerifyRequest(
                rfid_epc=stock.tag_number_to_epc(14001),
                verification_token="x" * 32,
            ),
            request=SimpleNamespace(client=None),
            current_user={"username": "tester"},
        ))
    assert no_tid.value.status_code == 400
    collection.find_one_and_update.assert_not_awaited()


def test_claim_cancels_job_if_stock_became_ineligible(monkeypatch):
    queued_job = {
        "id": "job-1",
        "tag_number": 14001,
        "status": "printing",
        "active": True,
    }
    print_jobs = SimpleNamespace(
        find=Mock(return_value=ToListCursor([])),
        find_one_and_update=AsyncMock(side_effect=[queued_job, None]),
        update_one=AsyncMock(),
    )
    stock_items = SimpleNamespace(
        find=Mock(return_value=AsyncCursor([])),
        find_one=AsyncMock(return_value=stock_item(14001, status="sold")),
    )
    monkeypatch.setattr(
        stock.database,
        "db",
        SimpleNamespace(print_jobs=print_jobs, stock_items=stock_items),
    )
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    result = asyncio.run(
        stock.claim_next_rfid_print_job(
            request=SimpleNamespace(client=None),
            printer="TSC_TH340R",
            bridge_id="shop-imac-1",
            current_user={"username": "bridge"},
        )
    )

    assert result == {"job": None}
    cancellation = print_jobs.update_one.await_args.args[1]["$set"]
    assert cancellation["status"] == "cancelled"
    assert cancellation["active"] is False


def test_bulk_verify_keeps_success_when_another_item_fails(monkeypatch):
    verified_item = StockItem(**stock_item(14001))
    verify = AsyncMock(side_effect=[
        verified_item,
        stock.HTTPException(status_code=409, detail="Wrong TID"),
    ])
    monkeypatch.setattr(stock, "verify_and_save_rfid", verify)

    result = asyncio.run(stock.bulk_verify_and_save_rfid(
        BulkRfidVerifyRequest(items=[
            BulkRfidVerifyItem(
                tag_number=14001,
                rfid_epc=stock.tag_number_to_epc(14001),
                verification_token="a" * 32,
                rfid_tid="E280A1",
            ),
            BulkRfidVerifyItem(
                tag_number=14002,
                rfid_epc=stock.tag_number_to_epc(14002),
                verification_token="b" * 32,
                rfid_tid="E280A2",
            ),
        ]),
        request=SimpleNamespace(client=None),
        current_user={"username": "vivek"},
    ))

    assert [item.tag_number for item in result["verified"]] == [14001]
    assert result["failed"] == [{"tag_number": 14002, "detail": "Wrong TID"}]
    assert verify.await_count == 2


def test_bulk_location_requires_exact_stored_epc_and_tid(monkeypatch):
    first_epc = stock.tag_number_to_epc(14001)
    second_epc = stock.tag_number_to_epc(14002)
    first = stock_item(
        14001,
        rfid_epc=first_epc,
        rfid_tid="E280A1",
        tag_workflow_state="attached_tallied",
    )
    second = stock_item(
        14002,
        rfid_epc=second_epc,
        rfid_tid="E280A2",
        tag_workflow_state="attached_tallied",
    )
    updated = {
        **first,
        "storage_location_name": "Display Tray 1",
        "storage_location_updated_at": "2026-07-21T12:00:00+05:30",
        "storage_location_updated_by": "vivek",
    }
    collection = SimpleNamespace(
        find=Mock(return_value=AsyncCursor([first, second])),
        find_one_and_update=AsyncMock(return_value=updated),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    result = asyncio.run(stock.assign_stock_storage_location_bulk(
        BulkLocationAssignRequest(
            location_name="Display Tray 1",
            epcs=[first_epc, second_epc],
            tid_by_epc={first_epc: "E280A1", second_epc: "E280FFFF"},
        ),
        request=SimpleNamespace(client=None),
        current_user={"username": "vivek"},
    ))

    assert [item.tag_number for item in result["assigned"]] == [14001]
    assert result["rejected"] == [{
        "epc": second_epc,
        "tag_number": 14002,
        "detail": "Scanned TID does not match this stock item",
    }]
    exact_filter = collection.find_one_and_update.await_args.args[0]
    assert exact_filter["rfid_epc"] == first_epc
    assert exact_filter["rfid_tid"] == "E280A1"
    history = collection.find_one_and_update.await_args.args[1]["$push"]["storage_location_history"]
    assert history["from"] is None
    assert history["to"] == "Display Tray 1"
    audit.assert_awaited_once()


def test_bulk_print_preserves_order_and_partial_results(monkeypatch):
    queue = AsyncMock(side_effect=[
        {"job": {"tag_number": 14001}, "already_queued": False},
        stock.HTTPException(status_code=404, detail="Stock item not found"),
    ])
    monkeypatch.setattr(stock, "queue_rfid_print_job", queue)

    result = asyncio.run(stock.queue_rfid_print_jobs_bulk(
        BulkPrintQueueRequest(tag_numbers=[14001, 14002]),
        request=SimpleNamespace(client=None),
        current_user={"username": "vivek"},
    ))

    assert result["queued"][0]["job"]["tag_number"] == 14001
    assert result["failed"] == [{
        "tag_number": 14002,
        "detail": "Stock item not found",
    }]
    assert [call.args[0].tag_number for call in queue.await_args_list] == [14001, 14002]


def test_bulk_print_assigns_one_stable_queue_group_in_sequence(monkeypatch):
    metadata = []

    async def capture_queue(payload, request, current_user):
        metadata.append(dict(stock._PRINT_QUEUE_META.get()))
        return {"job": {"tag_number": payload.tag_number}, "already_queued": False}

    monkeypatch.setattr(stock, "queue_rfid_print_job", capture_queue)
    result = asyncio.run(stock.queue_rfid_print_jobs_bulk(
        BulkPrintQueueRequest(tag_numbers=[14001, 14002, 14003]),
        request=SimpleNamespace(client=None),
        current_user={"username": "vivek"},
    ))

    assert len(result["queued"]) == 3
    assert len({entry["group_id"] for entry in metadata}) == 1
    assert len({entry["created_at"] for entry in metadata}) == 1
    assert [entry["sequence"] for entry in metadata] == [1, 2, 3]


# ---------------------------------------------------------------------------
# Admin no-tag-sale override (allow_no_tag_sale workflow state)
# ---------------------------------------------------------------------------

def test_allow_no_tag_sale_sets_state_and_audit_logs(monkeypatch):
    item = stock_item(14001, status="in_stock", tag_workflow_required=True, tag_workflow_state="tag_printed")
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        find_one_and_update=AsyncMock(return_value={**item, "tag_workflow_state": "allow_no_tag_sale"}),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)

    result = asyncio.run(stock.allow_no_tag_sale(
        14001,
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert result.tag_workflow_state == "allow_no_tag_sale"
    write = collection.find_one_and_update.await_args.args[1]["$set"]
    assert write["tag_workflow_state"] == "allow_no_tag_sale"
    assert write["tag_workflow_required"] is True
    assert write["tag_no_tag_sale_allowed_by"] == "vraj"
    assert audit.await_args.kwargs["action"] == "stock_allow_no_tag_sale"


def test_allow_no_tag_sale_rejects_non_admin(monkeypatch):
    item = stock_item(14001, status="in_stock", tag_workflow_required=True, tag_workflow_state="tag_printed")
    collection = SimpleNamespace(find_one=AsyncMock(return_value=item), find_one_and_update=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.allow_no_tag_sale(
            14001,
            request=SimpleNamespace(client=None),
            current_user={"id": "u1", "username": "staff", "role": "staff"},
        ))

    assert exc_info.value.status_code == 403
    collection.find_one_and_update.assert_not_awaited()


def test_allow_no_tag_sale_rejects_sold_item(monkeypatch):
    item = stock_item(14001, status="sold", invoice_id="INV-1")
    collection = SimpleNamespace(find_one=AsyncMock(return_value=item), find_one_and_update=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.allow_no_tag_sale(
            14001,
            request=SimpleNamespace(client=None),
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert exc_info.value.status_code == 409
    collection.find_one_and_update.assert_not_awaited()


def test_pos_unavailable_reason_allows_override_but_blocks_pending(monkeypatch):
    pending = stock_item(14001, status="in_stock", tag_workflow_required=True, tag_workflow_state="tag_printed")
    override = stock_item(14002, status="in_stock", tag_workflow_required=True, tag_workflow_state="allow_no_tag_sale")
    attached = stock_item(14003, status="in_stock", tag_workflow_required=True, tag_workflow_state="attached_tallied")

    assert stock._stock_item_pos_unavailable_reason(pending) is not None
    assert stock._stock_item_pos_unavailable_reason(override) is None
    assert stock._stock_item_pos_unavailable_reason(attached) is None


def test_stock_update_staff_cannot_set_no_tag_sale_flag(monkeypatch):
    item = stock_item(14001, status="in_stock", tag_workflow_required=True, tag_workflow_state="tag_printed")
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    with pytest.raises(stock.HTTPException) as exc_info:
        asyncio.run(stock.update_stock_item(
            14001,
            StockItemUpdate(tag_no_tag_sale_allowed=True),
            request=SimpleNamespace(client=None),
            current_user={"id": "u1", "username": "staff", "role": "staff"},
        ))

    assert exc_info.value.status_code == 403
    collection.find_one_and_update.assert_not_awaited()


def test_stock_update_admin_can_revoke_no_tag_sale(monkeypatch):
    item = stock_item(14001, status="in_stock", tag_workflow_required=True, tag_workflow_state="allow_no_tag_sale")

    async def apply_update(_filter, update):
        item.update(update["$set"])
        return SimpleNamespace(modified_count=1)

    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=lambda *_args, **_kwargs: item),
        update_one=AsyncMock(side_effect=apply_update),
    )
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(stock_items=collection))
    monkeypatch.setattr(stock, "create_audit_log", AsyncMock())

    asyncio.run(stock.update_stock_item(
        14001,
        StockItemUpdate(tag_no_tag_sale_allowed=False),
        request=SimpleNamespace(client=None),
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))
    assert item["tag_workflow_state"] == "tag_printed"
    assert item["tag_no_tag_sale_allowed_at"] is None
    assert item["tag_no_tag_sale_allowed_by"] is None


def test_print_queue_sync_clears_no_tag_sale_override():
    job = {"id": "job-1", "tag_number": 14001, "status": "queued", "tag_print_reason": "manual"}
    writes = {}

    class FakeCollection:
        async def update_one(self, _filter, update):
            writes.update(update)

    original = stock.database.db
    stock.database.db = SimpleNamespace(stock_items=FakeCollection())
    try:
        asyncio.run(stock._sync_print_job_to_stock(job, "vraj"))
    finally:
        stock.database.db = original

    assert writes["$set"]["tag_workflow_state"] == "print_queued"
    assert "tag_no_tag_sale_allowed_at" in writes["$set"]
    assert writes["$set"]["tag_no_tag_sale_allowed_at"] is None
