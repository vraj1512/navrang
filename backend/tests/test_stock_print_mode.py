import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import stock


def test_print_mode_update_accepts_json_payload(monkeypatch):
    settings = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(settings=settings))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)
    monkeypatch.setattr(stock, "get_ist_now_isoformat", lambda: "2026-08-29T18:00:00+05:30")
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))

    result = asyncio.run(
        stock.update_print_mode_setting(
            stock.PrintModeUpdate(enabled=False),
            request,
            current_user={"id": "admin-1", "username": "vraj"},
        )
    )

    assert result["print_mode_enabled"] is False
    settings.update_one.assert_awaited_once_with(
        {"key": "print_mode_enabled"},
        {"$set": {"value": False, "updated_by": "vraj", "updated_at": "2026-08-29T18:00:00+05:30"}},
        upsert=True,
    )
    audit.assert_awaited_once()


def test_print_mode_update_signature_uses_typed_payload():
    import inspect

    parameter = inspect.signature(stock.update_print_mode_setting).parameters["payload"]

    assert parameter.annotation is stock.PrintModeUpdate


def test_bulk_print_and_counter_reset_use_typed_json_payloads():
    import inspect

    bulk = inspect.signature(stock.queue_rfid_print_jobs_bulk_from_existing).parameters["payload"]
    reset = inspect.signature(stock.reset_tag_counter).parameters["payload"]

    assert bulk.annotation is stock.BulkPrintRequest
    assert reset.annotation is stock.TagCounterResetRequest
    assert stock.BulkPrintRequest(tag_numbers=[14000]).tag_numbers == [14000]
    assert stock.TagCounterResetRequest(new_value=14000).new_value == 14000


def test_existing_tag_intent_skips_print_workflow(monkeypatch):
    monkeypatch.setattr(stock, "get_ist_now_isoformat", lambda: "2026-08-31T18:00:00+05:30")
    data = {"gross_weight_grams": 2.5, "huids": []}

    stock._apply_tag_print_decision(data, "existing_tag", "vraj")

    assert data["tag_print_intent"] == "existing_tag"
    assert data["tag_print_reason"] == "existing_tag"
    assert data["tag_workflow_required"] is True
    assert data["tag_workflow_state"] == "tag_printed"


def test_bulk_print_job_has_bridge_fields_and_syncs_stock(monkeypatch):
    settings = SimpleNamespace(find_one=AsyncMock(return_value=None))
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={"id": "14000", "tag_number": 14000, "rfid_epc": None}))
    print_jobs = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(settings=settings, stock_items=stock_items, print_jobs=print_jobs))
    monkeypatch.setattr(stock, "_stock_item_unavailable_reason", lambda item: None)
    monkeypatch.setattr(stock, "build_rfid_tspl", lambda item, **kwargs: ("TSPL", "unused"))
    sync = AsyncMock()
    audit = AsyncMock()
    monkeypatch.setattr(stock, "_sync_print_job_to_stock", sync)
    monkeypatch.setattr(stock, "create_audit_log", audit)
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))

    result = asyncio.run(stock.queue_rfid_print_jobs_bulk_from_existing(
        stock.BulkPrintRequest(tag_numbers=[14000]), request,
        current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    job = print_jobs.insert_one.await_args.args[0]
    assert result["queued"] == 1
    assert job["type"] == "stock_rfid_tag"
    assert job["printer"] == stock.RFID_PRINTER_NAME
    assert job["rfid_epc"] == stock.tag_number_to_epc(14000)
    sync.assert_awaited_once()


def test_counter_reset_writes_allocator_sequence_value(monkeypatch):
    counters = SimpleNamespace(
        find_one=AsyncMock(return_value={"sequence_value": 100}),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={"tag_number": 14100}))
    audit = AsyncMock()
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(counters=counters, stock_items=stock_items))
    monkeypatch.setattr(stock, "create_audit_log", audit)
    monkeypatch.setattr(stock, "get_ist_now_isoformat", lambda: "2026-08-29T18:00:00+05:30")
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))

    result = asyncio.run(stock.reset_tag_counter(
        stock.TagCounterResetRequest(new_value=14101), request,
        current_user={"id": "admin-1", "username": "vraj"},
    ))

    assert result["old_value"] == 14100
    update = counters.update_one.await_args.args[1]
    assert update["$set"]["sequence_value"] == 101
    assert "value" not in update["$set"]
