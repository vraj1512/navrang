import asyncio
import importlib.util
import os
import re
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

from app.models.stock_tally import (
    StockTallyCreateRequest,
    StockTallyDetail,
    StockTallyScanBatchRequest,
)


ROUTER_PATH = Path(__file__).resolve().parents[1] / "app" / "routers" / "stock_tally.py"
SPEC = importlib.util.spec_from_file_location("stock_tally_router_under_test", ROUTER_PATH)
tally = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(tally)


class AsyncCursor:
    def __init__(self, documents):
        self.documents = list(documents)
        self.query = None

    def sort(self, *args):
        return self

    def limit(self, *args):
        return self

    async def to_list(self, length=None):
        return list(self.documents)

    def __aiter__(self):
        self.iterator = iter(self.documents)
        return self

    async def __anext__(self):
        try:
            return next(self.iterator)
        except StopIteration as exc:
            raise StopAsyncIteration from exc


def expected_item(
    tag_number,
    purity="22K",
    metal="Gold",
    category="Ring",
    location="showroom",
    status="in_stock",
    expected_tid=None,
):
    item = {
        "tag_number": tag_number,
        "expected_epc": tally._tag_number_to_epc(tag_number),
        "item_name": f"Item {tag_number}",
        "category": category,
        "metal": metal,
        "purity": purity,
        "location": location,
        "status": status,
        "shelf": None,
        "huid": None,
        "rfid_encoded": True,
    }
    if expected_tid is not None:
        item["expected_tid"] = expected_tid
    return item


def tally_document(**overrides):
    document = {
        "id": "tally-1",
        "name": "Opening tally",
        "location_scope": "showroom",
        "status": "active",
        "eligibility_rule": tally.ELIGIBILITY_RULE,
        "notes": None,
        "expected_snapshot": [expected_item(14001), expected_item(14002, purity="18K")],
        "scan_batch_ids": [],
        "scan_batches": [],
        "scan_batch_count": 0,
        "created_at": "2026-07-18T09:00:00+05:30",
        "created_by": "tester",
        "last_scanned_at": None,
        "completed_at": None,
        "completed_by": None,
    }
    document.update(overrides)
    return document


def test_tally_uses_nj_epcs_for_new_stock_and_preserves_saved_legacy_epcs():
    assert tally._tag_number_to_epc(14001) == "4E4A00014001"
    assert tally._decoded_tag_number_for_api("4E4A00014001") == 14001
    assert tally._normalize_epc("4E4A00014001" + "0" * 12) == "4E4A00014001"
    assert tally._normalize_epc("0" * 12 + "4E4A00014001") == "4E4A00014001"

    legacy_epc = "0000000000000000000036B1"
    snapshot = tally._snapshot_item({
        "tag_number": 14001,
        "rfid_epc": legacy_epc,
        "rfid_tid": "E280A1",
    })
    assert snapshot["expected_epc"] == legacy_epc
    assert tally._decoded_tag_number_for_api(legacy_epc) == 14001


def test_snapshot_carries_bounded_image_references_for_missing_item_ui():
    snapshot = tally._snapshot_item({
        "tag_number": 14001,
        "rfid_epc": tally._tag_number_to_epc(14001),
        "rfid_tid": "E280A1",
        "image_urls": [f"/api/images/item-{index}.jpg" for index in range(12)],
        "thumbnail_url": "/api/images/thumb.jpg",
    })

    assert snapshot["thumbnail_url"] == "/api/images/thumb.jpg"
    assert snapshot["image_urls"] == [
        f"/api/images/item-{index}.jpg" for index in range(10)
    ]


def test_snapshot_ignores_blank_or_malformed_image_references():
    malformed = tally._snapshot_item({
        "tag_number": 14001,
        "rfid_epc": tally._tag_number_to_epc(14001),
        "rfid_tid": "E280A1",
        "image_urls": "/api/images/not-a-list.jpg",
        "thumbnail_url": "   ",
    })
    blanks = tally._snapshot_item({
        "tag_number": 14002,
        "rfid_epc": tally._tag_number_to_epc(14002),
        "rfid_tid": "E280A2",
        "image_urls": ["", "  ", " /api/images/item.jpg "],
    })

    assert malformed["image_urls"] == []
    assert malformed["thumbnail_url"] is None
    assert blanks["image_urls"] == ["/api/images/item.jpg"]


def test_detail_response_accepts_legacy_snapshots_without_image_fields():
    detail = StockTallyDetail.model_validate(tally.build_tally_detail(tally_document()))

    assert detail.expected_snapshot[0].image_urls == []
    assert detail.expected_snapshot[0].thumbnail_url is None
    assert detail.missing_items[0].image_urls == []


def test_create_freezes_every_physically_present_stock_status(monkeypatch):
    cursor = AsyncCursor([
        {
            "tag_number": 14001,
            "item_name": "Ring",
            "category": "Ring",
            "purity": "22K",
            "location": "showroom",
            "status": "pending_hallmark",
            "rfid_epc": tally._tag_number_to_epc(14001),
            "rfid_tid": "E280A1",
        },
        {
            "tag_number": 14002,
            "item_name": "Returned chain",
            "category": "Chain",
            "purity": "22K",
            "location": "showroom",
            "status": "returned",
            "rfid_epc": tally._tag_number_to_epc(14002),
            "rfid_tid": "E280A2",
        },
        {
            "tag_number": 14003,
            "item_name": "Damaged bangle",
            "category": "Bangle",
            "purity": "22K",
            "location": "showroom",
            "status": "damaged",
            "rfid_epc": tally._tag_number_to_epc(14003),
            "rfid_tid": "E280A3",
        },
    ])
    stock_items = SimpleNamespace(find=Mock(return_value=cursor))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.create_stock_tally(
        StockTallyCreateRequest(idempotency_key="create-0001"),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    query = stock_items.find.call_args.args[0]
    assert query == {
        "deleted_at": None,
        "invoice_id": None,
        "status": {"$in": [
            "pending_hallmark",
            "in_stock",
            "reserved",
            "returned",
            "damaged",
        ]},
        "rfid_epc": {"$type": "string", "$ne": ""},
        "rfid_tid": {"$type": "string", "$ne": ""},
        "location": "showroom",
    }
    assert [
        row["tag_number"] for row in result["session"]["expected_snapshot"]
    ] == [14001, 14002, 14003]
    assert result["session"]["counts"] == {
        "expected": 3,
        "scanned": 0,
        "missing": 3,
        "unexpected": 0,
        "duplicate": 0,
        "invalid": 0,
    }


def test_create_whole_shop_has_no_location_filter_and_requires_completed_tag_workflow(monkeypatch):
    cursor = AsyncCursor([
        {
            "tag_number": 14003,
            "item_name": "Silver anklet",
            "category": "Anklet",
            "metal": "Silver",
            "purity": "925",
            # A non-enum historical location proves whole-shop scope does not silently
            # omit physically present stock because of a hard-coded location allow-list.
            "location": "repair_bench",
            "status": "in_stock",
            "rfid_epc": tally._tag_number_to_epc(14003),
            "rfid_tid": "E280A2",
            "tag_workflow_required": True,
            "tag_workflow_state": "attached_tallied",
            "tag_verified_at": "2026-07-20T10:00:00+05:30",
        }
    ])
    stock_items = SimpleNamespace(find=Mock(return_value=cursor))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.create_stock_tally(
        StockTallyCreateRequest(
            location_scope="all",
            idempotency_key="whole-shop-0001",
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    query = stock_items.find.call_args.args[0]
    assert "location" not in query
    assert query["$or"] == [
        {
            "tag_workflow_state": "attached_tallied",
            "tag_verified_at": {"$type": "string", "$ne": ""},
        },
        {"tag_workflow_required": {"$ne": True}},
    ]
    assert result["session"]["location_scope"] == "all"
    assert result["session"]["expected_snapshot"][0]["location"] == "repair_bench"
    assert result["session"]["expected_snapshot"][0]["metal"] == "Silver"


def test_snapshot_session_setup_failure_is_stable_503(monkeypatch):
    client = SimpleNamespace(
        start_session=AsyncMock(side_effect=tally.PyMongoError("sessions unavailable")),
    )
    monkeypatch.setattr(tally.database, "client", client)

    with pytest.raises(tally.HTTPException) as exc_info:
        asyncio.run(tally._load_snapshot_stock_items("showroom"))

    assert exc_info.value.status_code == 503
    assert "replica-set snapshot" in exc_info.value.detail


def test_report_is_frozen_and_counts_duplicate_missing_and_unexpected():
    epc_1 = tally._tag_number_to_epc(14001)
    unexpected = tally._tag_number_to_epc(99999)
    report = tally.build_tally_detail(tally_document(scan_batches=[{
        "batch_id": "batch-0001",
        "reads": [epc_1, epc_1, unexpected],
        "invalid": [{"epc": "bad", "reason": "invalid"}],
        "unexpected": [{
            "epc": unexpected,
            "decoded_tag_number": 99999,
            "reason": "stock_item_not_found",
        }],
    }]))

    assert report["counts"] == {
        "expected": 2,
        "scanned": 1,
        "missing": 1,
        "unexpected": 1,
        "duplicate": 1,
        "invalid": 1,
    }
    assert [item["tag_number"] for item in report["missing_items"]] == [14002]
    assert report["unexpected_reads"][0]["reason"] == "stock_item_not_found"
    assert report["breakdown"]["purity"] == [
        {"value": "18K", "expected": 1, "scanned": 0, "missing": 1},
        {"value": "22K", "expected": 1, "scanned": 1, "missing": 0},
    ]
    assert report["breakdown"]["metal"] == [
        {"value": "Gold", "expected": 2, "scanned": 1, "missing": 1},
    ]
    assert report["breakdown"]["category"] == [
        {"value": "Ring", "expected": 2, "scanned": 1, "missing": 1},
    ]
    assert report["missing_items"][0] == expected_item(14002, purity="18K")


def test_report_uses_latest_unexpected_reason_for_rescanned_epc():
    epc = tally._tag_number_to_epc(14097)
    report = tally.build_tally_detail(tally_document(
        expected_snapshot=[],
        scan_batches=[
            {
                "batch_id": "batch-old",
                "reads": [epc],
                "accepted_reads": [],
                "invalid": [],
                "unexpected": [{
                    "epc": epc,
                    "decoded_tag_number": 14097,
                    "reason": "not_in_frozen_snapshot",
                }],
            },
            {
                "batch_id": "batch-new",
                "reads": [epc],
                "accepted_reads": [],
                "invalid": [],
                "unexpected": [{
                    "epc": epc,
                    "decoded_tag_number": 14097,
                    "reason": "rfid_not_attached",
                }],
            },
        ],
    ))

    assert report["unexpected_reads"] == [{
        "epc": epc,
        "decoded_tag_number": 14097,
        "reason": "rfid_not_attached",
    }]
    assert report["counts"]["duplicate"] == 1


def test_report_clears_transient_tid_mismatch_after_correct_rescan():
    epc = tally._tag_number_to_epc(14001)
    report = tally.build_tally_detail(tally_document(
        expected_snapshot=[expected_item(14001, expected_tid="E2800000")],
        scan_batches=[
            {
                "batch_id": "batch-wrong-tid",
                "reads": [epc],
                "accepted_reads": [],
                "invalid": [],
                "unexpected": [{
                    "epc": epc,
                    "decoded_tag_number": 14001,
                    "reason": "tid_mismatch",
                }],
            },
            {
                "batch_id": "batch-correct-tid",
                "reads": [epc],
                "accepted_reads": [epc],
                "invalid": [],
                "unexpected": [],
            },
        ],
    ))

    assert report["counts"]["scanned"] == 1
    assert report["counts"]["unexpected"] == 0
    assert report["unexpected_reads"] == []


def test_report_keeps_snapshot_identity_change_after_later_accepted_read():
    epc = tally._tag_number_to_epc(14100)
    report = tally.build_tally_detail(tally_document(
        expected_snapshot=[expected_item(14100, expected_tid="E2800000")],
        scan_batches=[
            {
                "batch_id": "batch-changed-identity",
                "reads": [epc],
                "accepted_reads": [],
                "invalid": [],
                "unexpected": [{
                    "epc": epc,
                    "decoded_tag_number": 14100,
                    "reason": "rfid_changed_after_snapshot",
                }],
            },
            {
                "batch_id": "batch-later-accepted",
                "reads": [epc],
                "accepted_reads": [epc],
                "invalid": [],
                "unexpected": [],
            },
        ],
    ))

    assert report["counts"]["scanned"] == 1
    assert report["unexpected_reads"] == [{
        "epc": epc,
        "decoded_tag_number": 14100,
        "reason": "rfid_changed_after_snapshot",
    }]


def test_scan_classifies_wrong_location_and_status_with_one_stock_query(monkeypatch):
    wrong_location_epc = tally._tag_number_to_epc(15001)
    wrong_status_epc = tally._tag_number_to_epc(15002)
    before = tally_document(expected_snapshot=[])

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            expected_snapshot=[],
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_cursor = AsyncCursor([
        {"tag_number": 15001, "status": "in_stock", "location": "vault"},
        {"tag_number": 15002, "status": "on_approval", "location": "showroom"},
    ])
    stock_items = SimpleNamespace(find=Mock(return_value=stock_cursor))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-0001",
            epcs=[wrong_location_epc, wrong_status_epc],
            tid_by_epc={wrong_location_epc: " e280 01 "},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert stock_items.find.call_count == 1
    assert set(stock_items.find.call_args.args[0]["tag_number"]["$in"]) == {15001, 15002}
    pushed_batch = stock_tallies.find_one_and_update.call_args.args[1]["$push"]["scan_batches"]
    assert pushed_batch["tid_by_epc"][wrong_location_epc] == "E28001"
    pushed_wrong_status = next(
        row for row in pushed_batch["unexpected"]
        if row["reason"] == "wrong_status"
    )
    assert pushed_wrong_status["status"] == "on_approval"
    scan_filter = stock_tallies.find_one_and_update.call_args.args[0]
    assert scan_filter["scan_batch_count"] == {"$lt": tally.MAX_SCAN_BATCHES}
    assert {row["reason"] for row in result["session"]["unexpected_reads"]} == {
        "wrong_location", "wrong_status"
    }
    wrong_status = next(
        row for row in result["session"]["unexpected_reads"]
        if row["reason"] == "wrong_status"
    )
    assert wrong_status["status"] == "on_approval"
    assert not hasattr(stock_items, "update_one")


def test_scan_classifies_printed_but_unattached_tag(monkeypatch):
    epc = tally._tag_number_to_epc(14097)
    before = tally_document(expected_snapshot=[], location_scope="all")

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            expected_snapshot=[],
            location_scope="all",
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([{
        "tag_number": 14097,
        "status": "in_stock",
        "location": "showroom",
        "rfid_epc": None,
        "rfid_tid": None,
        "tag_workflow_required": True,
        "tag_workflow_state": "tag_printed",
        "tag_verified_at": None,
    }])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-unattached-14097",
            epcs=[epc],
            tid_by_epc={epc: "E28069152000502A5856150F"},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["session"]["unexpected_reads"] == [{
        "epc": epc,
        "decoded_tag_number": 14097,
        "reason": "rfid_not_attached",
    }]


def test_scan_classifies_rfid_changed_after_snapshot(monkeypatch):
    epc = tally._tag_number_to_epc(14100)
    old_tid = "E28069152000402A5856050F"
    replacement_tid = "E28069152000502A5855FD0F"
    before = tally_document(
        expected_snapshot=[expected_item(14100, expected_tid=old_tid)],
        location_scope="all",
    )

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            expected_snapshot=before["expected_snapshot"],
            location_scope="all",
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([{
        "tag_number": 14100,
        "status": "in_stock",
        "location": "showroom",
        "rfid_epc": epc,
        "rfid_tid": replacement_tid,
        "tag_workflow_required": True,
        "tag_workflow_state": "attached_tallied",
        "tag_verified_at": "2026-07-25T20:48:14.665462+05:30",
    }])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-replaced-14100",
            epcs=[epc],
            tid_by_epc={epc: replacement_tid},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["session"]["counts"]["scanned"] == 0
    assert result["session"]["unexpected_reads"] == [{
        "epc": epc,
        "decoded_tag_number": 14100,
        "reason": "rfid_changed_after_snapshot",
    }]


def test_scan_rejects_old_chip_after_rfid_changed_from_snapshot(monkeypatch):
    epc = tally._tag_number_to_epc(14100)
    old_tid = "E28069152000402A5856050F"
    replacement_tid = "E28069152000502A5855FD0F"
    before = tally_document(
        expected_snapshot=[expected_item(14100, expected_tid=old_tid)],
        location_scope="all",
    )

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            expected_snapshot=before["expected_snapshot"],
            location_scope="all",
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([{
        "tag_number": 14100,
        "status": "in_stock",
        "location": "showroom",
        "rfid_epc": epc,
        "rfid_tid": replacement_tid,
        "tag_workflow_required": True,
        "tag_workflow_state": "attached_tallied",
        "tag_verified_at": "2026-07-25T20:48:14.665462+05:30",
    }])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-retired-chip-14100",
            epcs=[epc],
            tid_by_epc={epc: old_tid},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["session"]["counts"]["scanned"] == 0
    assert result["session"]["unexpected_reads"] == [{
        "epc": epc,
        "decoded_tag_number": 14100,
        "reason": "rfid_changed_after_snapshot",
    }]


def test_scan_batch_retry_is_idempotent_across_single_tid_payload_upgrade(monkeypatch):
    epc = tally._tag_number_to_epc(14001)
    tid = "E280A1"
    existing = tally_document(scan_batch_ids=["batch-0001"], scan_batches=[{
        "batch_id": "batch-0001",
        "reads": [epc],
        "accepted_reads": [epc],
        "invalid": [],
        "unexpected": [],
        "tid_by_epc": {epc: tid},
        "payload_hash": tally._payload_hash({
            "reads": [epc],
            "invalid": [],
            "tid_by_epc": {epc: tid},
        }),
    }], expected_snapshot=[expected_item(14001, expected_tid=tid)])
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(side_effect=[existing, existing]),
        find_one_and_update=AsyncMock(return_value=None),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(
            stock_items=SimpleNamespace(find=Mock(return_value=AsyncCursor([{
                "tag_number": 14001,
                "status": "in_stock",
                "location": "showroom",
                "rfid_epc": epc,
                "rfid_tid": tid,
                "tag_workflow_required": True,
                "tag_workflow_state": "attached_tallied",
                "tag_verified_at": "2026-07-18T08:00:00+05:30",
            }]))),
            stock_tallies=stock_tallies,
        ),
    )

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-0001",
            epcs=[epc],
            tid_by_epc={epc: tid},
            tids_by_epc={epc: [tid]},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["idempotent_replay"] is True
    assert result["session"]["counts"]["scanned"] == 1
    stock_tallies.update_one.assert_awaited_once_with(
        {"id": "tally-1", "scan_batch_count": 1},
        {"$set": {"summary_counts": result["session"]["counts"]}},
    )


def test_scan_classifies_96_bit_epc_without_exposing_non_android_integer(monkeypatch):
    huge_epc = "F" * 24
    before = tally_document()

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(batch_id="batch-huge-0001", epcs=[huge_epc]),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    stock_items.find.assert_not_called()
    assert result["session"]["unexpected_reads"] == [{
        "epc": huge_epc,
        "decoded_tag_number": None,
        "reason": "outside_erp_tag_range",
    }]


def test_complete_is_atomic_idempotent_and_preserves_missing(monkeypatch):
    active = tally_document(scan_batch_count=1, scan_batches=[{
        "batch_id": "batch-0001",
        "reads": [tally._tag_number_to_epc(14001)],
        "invalid": [],
        "unexpected": [],
    }])
    completed = tally_document(
        status="completed",
        completed_at="2026-07-18T10:00:00+05:30",
        completed_by="tester",
        scan_batch_count=1,
        scan_batches=[{
            "batch_id": "batch-0001",
            "reads": [tally._tag_number_to_epc(14001)],
            "invalid": [],
            "unexpected": [],
        }],
    )
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=active),
        find_one_and_update=AsyncMock(return_value=completed),
    )
    monkeypatch.setattr(tally.database, "db", SimpleNamespace(stock_tallies=stock_tallies))
    audit = AsyncMock()
    monkeypatch.setattr(tally, "create_audit_log", audit)

    result = asyncio.run(tally.complete_stock_tally(
        "tally-1",
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert stock_tallies.find_one_and_update.call_args.args[0] == {
        "id": "tally-1", "status": "active", "scan_batch_count": 1
    }
    assert result["session"]["status"] == "completed"
    assert result["session"]["counts"]["missing"] == 1
    audit.assert_awaited_once()


def test_complete_rejects_tally_with_stale_rfid_identity(monkeypatch):
    epc = tally._tag_number_to_epc(14100)
    active = tally_document(
        expected_snapshot=[expected_item(14100, expected_tid="E2800000")],
        scan_batches=[{
            "batch_id": "batch-replacement",
            "reads": [epc],
            "accepted_reads": [],
            "invalid": [],
            "unexpected": [{
                "epc": epc,
                "decoded_tag_number": 14100,
                "reason": "rfid_changed_after_snapshot",
            }],
        }],
        scan_batch_count=1,
    )
    completed = dict(
        active,
        status="completed",
        completed_at="2026-07-26T13:30:00+05:30",
        completed_by="tester",
    )
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=active),
        find_one_and_update=AsyncMock(return_value=completed),
    )
    monkeypatch.setattr(tally.database, "db", SimpleNamespace(stock_tallies=stock_tallies))
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    with pytest.raises(tally.HTTPException) as exc_info:
        asyncio.run(tally.complete_stock_tally(
            "tally-1",
            request=SimpleNamespace(client=None),
            current_user={"id": "user-1", "username": "tester"},
        ))

    assert exc_info.value.status_code == 409
    assert "fresh tally" in exc_info.value.detail.lower()
    stock_tallies.find_one_and_update.assert_not_awaited()


def test_complete_allows_correct_rescan_after_transient_tid_mismatch(monkeypatch):
    epc = tally._tag_number_to_epc(14001)
    batches = [
        {
            "batch_id": "batch-wrong-tid",
            "reads": [epc],
            "accepted_reads": [],
            "invalid": [],
            "unexpected": [{
                "epc": epc,
                "decoded_tag_number": 14001,
                "reason": "tid_mismatch",
            }],
        },
        {
            "batch_id": "batch-correct-tid",
            "reads": [epc],
            "accepted_reads": [epc],
            "invalid": [],
            "unexpected": [],
        },
    ]
    active = tally_document(
        expected_snapshot=[expected_item(14001, expected_tid="E2800000")],
        scan_batches=batches,
        scan_batch_count=2,
    )
    completed = dict(
        active,
        status="completed",
        completed_at="2026-07-26T13:30:00+05:30",
        completed_by="tester",
    )
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=active),
        find_one_and_update=AsyncMock(return_value=completed),
    )
    monkeypatch.setattr(tally.database, "db", SimpleNamespace(stock_tallies=stock_tallies))
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.complete_stock_tally(
        "tally-1",
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["session"]["status"] == "completed"
    assert result["session"]["counts"]["unexpected"] == 0
    stock_tallies.find_one_and_update.assert_awaited_once()


def test_complete_rejects_when_scan_arrives_during_completion(monkeypatch):
    epc = tally._tag_number_to_epc(14001)
    active = tally_document(scan_batch_count=0)
    latest = tally_document(
        scan_batch_count=1,
        scan_batches=[{
            "batch_id": "batch-concurrent",
            "reads": [epc],
            "accepted_reads": [],
            "invalid": [],
            "unexpected": [{
                "epc": epc,
                "decoded_tag_number": 14001,
                "reason": "tid_missing",
            }],
        }],
    )
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(side_effect=[active, latest]),
        find_one_and_update=AsyncMock(return_value=None),
    )
    monkeypatch.setattr(tally.database, "db", SimpleNamespace(stock_tallies=stock_tallies))
    audit = AsyncMock()
    monkeypatch.setattr(tally, "create_audit_log", audit)

    with pytest.raises(tally.HTTPException) as exc_info:
        asyncio.run(tally.complete_stock_tally(
            "tally-1",
            request=SimpleNamespace(client=None),
            current_user={"id": "user-1", "username": "tester"},
        ))

    assert exc_info.value.status_code == 409
    assert "changed while completing" in exc_info.value.detail.lower()
    assert stock_tallies.find_one_and_update.call_args.args[0] == {
        "id": "tally-1", "status": "active", "scan_batch_count": 0
    }
    audit.assert_not_awaited()


def test_scan_requires_matching_tid_when_snapshot_has_factory_tid(monkeypatch):
    epc = tally._tag_number_to_epc(14001)

    async def run_scan(batch_id, tid_by_epc, tids_by_epc=None):
        before = tally_document(
            expected_snapshot=[expected_item(14001, expected_tid="E280A1")],
        )

        async def append_batch(_filter, update, **_kwargs):
            batch = update["$push"]["scan_batches"]
            return tally_document(
                expected_snapshot=before["expected_snapshot"],
                scan_batch_ids=[batch_id],
                scan_batches=[batch],
                scan_batch_count=1,
            )

        stock_tallies = SimpleNamespace(
            find_one=AsyncMock(return_value=before),
            find_one_and_update=AsyncMock(side_effect=append_batch),
            update_one=AsyncMock(),
        )
        monkeypatch.setattr(
            tally.database,
            "db",
            SimpleNamespace(
                stock_items=SimpleNamespace(find=Mock(return_value=AsyncCursor([{
                    "tag_number": 14001,
                    "status": "in_stock",
                    "location": "showroom",
                    "rfid_epc": epc,
                    "rfid_tid": "E280A1",
                    "tag_workflow_required": True,
                    "tag_workflow_state": "attached_tallied",
                    "tag_verified_at": "2026-07-18T08:00:00+05:30",
                }]))),
                stock_tallies=stock_tallies,
            ),
        )
        monkeypatch.setattr(tally, "create_audit_log", AsyncMock())
        return await tally.append_stock_tally_scan(
            "tally-1",
            StockTallyScanBatchRequest(
                batch_id=batch_id,
                epcs=[epc],
                tid_by_epc=tid_by_epc,
                tids_by_epc=tids_by_epc or {},
            ),
            request=SimpleNamespace(client=None),
            current_user={"id": "user-1", "username": "tester"},
        )

    matched = asyncio.run(run_scan("batch-match", {epc: " e280 a1 "}))
    assert matched["session"]["counts"]["scanned"] == 1
    assert matched["session"]["counts"]["unexpected"] == 0

    missing = asyncio.run(run_scan("batch-missing", {}))
    assert missing["session"]["counts"]["scanned"] == 0
    assert missing["session"]["unexpected_reads"][0]["reason"] == "tid_missing"

    mismatched = asyncio.run(run_scan("batch-mismatch", {epc: "E280FF"}))
    assert mismatched["session"]["counts"]["scanned"] == 0
    assert mismatched["session"]["unexpected_reads"][0]["reason"] == "tid_mismatch"

    cloned = asyncio.run(run_scan(
        "batch-cloned-epc",
        {epc: "E280A1"},
        {epc: ["E280FF", "E280A1"]},
    ))
    assert cloned["session"]["counts"]["scanned"] == 0
    assert cloned["session"]["unexpected_reads"][0]["reason"] == "tid_mismatch"


def raw_stock_item(tag_number, category="Ring", location="showroom", status="in_stock", **extra):
    item = {
        "tag_number": tag_number,
        "item_name": f"Item {tag_number}",
        "category": category,
        "metal": "Gold",
        "purity": "22K",
        "location": location,
        "status": status,
        "rfid_epc": tally._tag_number_to_epc(tag_number),
        "rfid_tid": f"E280{tag_number:04X}",
    }
    item.update(extra)
    return item


def test_create_request_normalizes_category_list():
    payload = StockTallyCreateRequest(
        idempotency_key="normalize-0001",
        categories=[" Chain ", "chain", "", "Ring", " ring "],
    )
    assert payload.categories == ["Chain", "Ring"]

    assert StockTallyCreateRequest(
        idempotency_key="normalize-0002", categories=[],
    ).categories is None
    assert StockTallyCreateRequest(
        idempotency_key="normalize-0003", categories=["  ", ""],
    ).categories is None
    assert StockTallyCreateRequest(
        idempotency_key="normalize-0004",
    ).categories is None

    with pytest.raises(ValueError):
        StockTallyCreateRequest(idempotency_key="normalize-0005", categories=["x" * 81])
    with pytest.raises(ValueError):
        StockTallyCreateRequest(
            idempotency_key="normalize-0006", categories=[f"Cat{i}" for i in range(31)],
        )


def test_stock_query_adds_case_insensitive_category_union_and_keeps_eligibility():
    plain = tally._stock_query("all")
    assert "category" not in plain

    scoped = tally._stock_query("all", ["Chain", "Ring"])
    assert scoped["category"] == {
        "$in": [
            re.compile(r"^Chain$", re.IGNORECASE),
            re.compile(r"^Ring$", re.IGNORECASE),
        ]
    }
    assert scoped["$or"] == plain["$or"]
    for key in ("deleted_at", "invoice_id", "status", "rfid_epc", "rfid_tid"):
        assert scoped[key] == plain[key]
    assert "location" not in scoped


def test_create_category_scoped_tally_snapshots_category_union(monkeypatch):
    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([
        raw_stock_item(14001, category="chain"),
        raw_stock_item(14002, category="RING"),
    ])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    audit = AsyncMock()
    monkeypatch.setattr(tally, "create_audit_log", audit)

    result = asyncio.run(tally.create_stock_tally(
        StockTallyCreateRequest(
            location_scope="all",
            idempotency_key="categories-0001",
            categories=[" Chain ", "chain", "Ring"],
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    query = stock_items.find.call_args.args[0]
    assert query["category"] == {
        "$in": [
            re.compile(r"^Chain$", re.IGNORECASE),
            re.compile(r"^Ring$", re.IGNORECASE),
        ]
    }
    assert query["$or"] == tally._stock_query("all")["$or"]
    assert result["session"]["categories"] == ["Chain", "Ring"]
    assert result["session"]["counts"]["expected"] == 2
    inserted = stock_tallies.insert_one.call_args.args[0]
    assert inserted["categories"] == ["Chain", "Ring"]
    assert inserted["idempotency_payload_hash"] == tally._payload_hash({
        "name": "Stock Tally",
        "location_scope": "all",
        "notes": None,
        "categories": ["Chain", "Ring"],
    })
    assert audit.call_args.kwargs["details"]["categories"] == ["Chain", "Ring"]


def test_create_category_scoped_tally_with_no_eligible_stock_is_409(monkeypatch):
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(
            stock_items=SimpleNamespace(find=Mock(return_value=AsyncCursor([]))),
            stock_tallies=stock_tallies,
        ),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    with pytest.raises(tally.HTTPException) as exc_info:
        asyncio.run(tally.create_stock_tally(
            StockTallyCreateRequest(
                location_scope="all",
                idempotency_key="empty-categories-0001",
                categories=["Chain"],
            ),
            request=SimpleNamespace(client=None),
            current_user={"id": "user-1", "username": "tester"},
        ))

    assert exc_info.value.status_code == 409
    assert "'Chain'" in exc_info.value.detail
    stock_tallies.insert_one.assert_not_awaited()


def test_create_replays_category_scoped_tally_with_same_idempotency_key(monkeypatch):
    stored_hash = tally._payload_hash({
        "name": "Stock Tally",
        "location_scope": "all",
        "notes": None,
        "categories": ["Chain", "Ring"],
    })
    existing = tally_document(
        location_scope="all",
        categories=["Chain", "Ring"],
        idempotency_payload_hash=stored_hash,
    )
    stock_items = SimpleNamespace(find=Mock())
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=existing),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )

    result = asyncio.run(tally.create_stock_tally(
        StockTallyCreateRequest(
            location_scope="all",
            idempotency_key="categories-0001",
            categories=[" Chain ", "Ring"],
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["idempotent_replay"] is True
    assert result["session"]["categories"] == ["Chain", "Ring"]
    stock_items.find.assert_not_called()
    stock_tallies.insert_one.assert_not_awaited()

    with pytest.raises(tally.HTTPException) as exc_info:
        asyncio.run(tally.create_stock_tally(
            StockTallyCreateRequest(
                location_scope="all",
                idempotency_key="categories-0001",
                categories=["Chain"],
            ),
            request=SimpleNamespace(client=None),
            current_user={"id": "user-1", "username": "tester"},
        ))
    assert exc_info.value.status_code == 409
    assert "different tally details" in exc_info.value.detail


def test_create_whole_shop_replays_legacy_hash_without_categories_key(monkeypatch):
    legacy_hash = tally._payload_hash({
        "name": "Stock Tally",
        "location_scope": "all",
        "notes": None,
    })
    existing = tally_document(location_scope="all", idempotency_payload_hash=legacy_hash)
    stock_items = SimpleNamespace(find=Mock())
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=existing),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )

    result = asyncio.run(tally.create_stock_tally(
        StockTallyCreateRequest(location_scope="all", idempotency_key="whole-shop-legacy-01"),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    assert result["idempotent_replay"] is True
    assert result["session"]["categories"] is None
    stock_tallies.insert_one.assert_not_awaited()


def test_scan_classifies_wrong_category_for_eligible_out_of_scope_item(monkeypatch):
    in_scope_epc = tally._tag_number_to_epc(15001)
    wrong_category_epc = tally._tag_number_to_epc(15002)
    categories = ["Chain", "Ring"]
    before = tally_document(
        expected_snapshot=[expected_item(15001, category="Chain", expected_tid="E280A1")],
        location_scope="all",
        categories=categories,
    )

    async def append_batch(_filter, update, **_kwargs):
        batch = update["$push"]["scan_batches"]
        return tally_document(
            expected_snapshot=before["expected_snapshot"],
            location_scope="all",
            categories=categories,
            scan_batch_ids=[batch["batch_id"]],
            scan_batches=[batch],
            scan_batch_count=1,
        )

    stock_items = SimpleNamespace(find=Mock(return_value=AsyncCursor([
        {
            "tag_number": 15001,
            "status": "in_stock",
            "location": "showroom",
            "category": "chain",
            "rfid_epc": in_scope_epc,
            "rfid_tid": "E280A1",
        },
        {
            "tag_number": 15002,
            "status": "in_stock",
            "location": "showroom",
            "category": "Bangle",
            "rfid_epc": wrong_category_epc,
            "rfid_tid": "E280B2",
        },
    ])))
    stock_tallies = SimpleNamespace(
        find_one=AsyncMock(return_value=before),
        find_one_and_update=AsyncMock(side_effect=append_batch),
        update_one=AsyncMock(),
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=stock_items, stock_tallies=stock_tallies),
    )
    monkeypatch.setattr(tally, "create_audit_log", AsyncMock())

    result = asyncio.run(tally.append_stock_tally_scan(
        "tally-1",
        StockTallyScanBatchRequest(
            batch_id="batch-category-0001",
            epcs=[in_scope_epc, wrong_category_epc],
            tid_by_epc={in_scope_epc: "E280A1", wrong_category_epc: "E280B2"},
        ),
        request=SimpleNamespace(client=None),
        current_user={"id": "user-1", "username": "tester"},
    ))

    projection = stock_items.find.call_args.args[1]
    assert projection["category"] == 1
    assert result["session"]["counts"]["scanned"] == 1
    assert result["session"]["unexpected_reads"] == [{
        "epc": wrong_category_epc,
        "decoded_tag_number": 15002,
        "reason": "wrong_category",
    }]


def test_categories_endpoint_counts_eligible_stock_sorted_case_insensitively(monkeypatch):
    aggregate = Mock(return_value=AsyncCursor([
        {"_id": "ring", "expected": 2},
        {"_id": "Bangle", "expected": 5},
        {"_id": "Chain", "expected": 3},
        {"_id": None, "expected": 1},
    ]))
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_items=SimpleNamespace(aggregate=aggregate)),
    )

    result = asyncio.run(tally.list_stock_tally_categories(
        current_user={"id": "user-1", "username": "tester"},
    ))

    pipeline = aggregate.call_args.args[0]
    assert pipeline == [
        {"$match": tally._stock_query("all")},
        {"$group": {"_id": "$category", "expected": {"$sum": 1}}},
    ]
    assert result == {"items": [
        {"category": "Bangle", "expected": 5},
        {"category": "Chain", "expected": 3},
        {"category": "ring", "expected": 2},
        {"category": "Unknown", "expected": 1},
    ]}


def test_categories_route_is_declared_before_tally_id_routes():
    paths = [route.path for route in tally.router.routes]
    assert paths.index("/stock-tallies/categories") < paths.index("/stock-tallies/{tally_id}")


def test_summary_and_detail_expose_categories_with_legacy_default_none():
    legacy = tally.build_tally_detail(tally_document())
    assert legacy["categories"] is None
    assert StockTallyDetail.model_validate(legacy).categories is None

    scoped = tally_document(location_scope="all", categories=["Chain", "Ring"])
    detail = StockTallyDetail.model_validate(tally.build_tally_detail(scoped))
    assert detail.categories == ["Chain", "Ring"]

    scoped["summary_counts"] = {
        "expected": 2, "scanned": 0, "missing": 2,
        "unexpected": 0, "duplicate": 0, "invalid": 0,
    }
    summary = tally._summary(scoped)
    assert summary["categories"] == ["Chain", "Ring"]
    assert tally._summary(tally_document())["categories"] is None


def test_list_filter_matches_category_case_insensitively_and_projects_categories(monkeypatch):
    listed = tally_document(location_scope="all", categories=["Chain", "Ring"])
    listed["summary_counts"] = {
        "expected": 2, "scanned": 0, "missing": 2,
        "unexpected": 0, "duplicate": 0, "invalid": 0,
    }
    find = Mock(return_value=AsyncCursor([listed]))
    stock_tallies = SimpleNamespace(
        count_documents=AsyncMock(return_value=1),
        find=find,
    )
    monkeypatch.setattr(
        tally.database,
        "db",
        SimpleNamespace(stock_tallies=stock_tallies),
    )

    result = asyncio.run(tally.list_stock_tallies(
        status=None,
        location_scope=None,
        category=" chain ",
        limit=100,
        current_user={"id": "user-1", "username": "tester"},
    ))

    expected_query = {
        "categories": {"$elemMatch": {"$regex": "^chain$", "$options": "i"}}
    }
    assert stock_tallies.count_documents.call_args.args[0] == expected_query
    assert find.call_args.args[0] == expected_query
    assert find.call_args.args[1]["categories"] == 1
    assert result["items"][0]["categories"] == ["Chain", "Ring"]
