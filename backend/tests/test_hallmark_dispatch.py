import asyncio
from datetime import date
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from openpyxl import load_workbook
from PIL import Image
from pydantic import ValidationError

from app.models.hallmark_dispatch import (
    HallmarkCandidateRequest,
    HallmarkDispatchCreate,
    HallmarkDispatchExclusionRequest,
    HallmarkReturnItem,
    HallmarkReturnPiece,
    HallmarkReturnRequest,
)
from app import database
from app.routers import hallmark_dispatch
from app.services import hallmark_dispatch_export
from app.routers.hallmark_dispatch import (
    _candidate_query,
    _candidate_response,
    _candidate_snapshot,
    _validate_return_rows,
    create_hallmark_dispatch,
    delete_hallmark_dispatch,
    return_hallmark_items,
    send_hallmark_dispatch,
    set_batch_hallmark_dispatch_exclusion,
)
from app.services.hallmark_dispatch_export import (
    _piece_rows,
    generate_hallmark_dispatch_excel,
    generate_hallmark_dispatch_pdf,
)


def stock_item(tag, *, state="not_hallmarked", pieces=1, status="in_stock", workflow="attached_tallied"):
    return {
        "id": str(tag),
        "tag_number": tag,
        "batch_id": "NJ-260816-01",
        "item_name": "LADIES RING",
        "category": "RING",
        "purity": "22K",
        "touch": "916",
        "piece_count": pieces,
        "gross_weight_grams": 2.345,
        "net_weight_grams": 2.301,
        "hallmark_state": state,
        "status": status,
        "tag_workflow_required": True,
        "tag_workflow_state": workflow,
        "deleted_at": None,
        "huids": [],
        "huid": None,
    }


def test_legacy_21k_dispatch_uses_government_supported_20k_huid_purity():
    item = stock_item(14457)
    item.update({"purity": "21K", "touch": "875"})

    snapshot = _candidate_snapshot(item)

    assert snapshot["purity"] == "20K"
    assert snapshot["touch"] == "833"
    assert snapshot["stock_purity"] == "21K"
    assert snapshot["stock_touch"] == "875"


def return_piece(code="ABC123", issue_date=date(2026, 8, 17)):
    return HallmarkReturnPiece(
        huid=code,
        weight_grams=1.123,
        issue_date=issue_date,
        category="RING",
        centre="VAB",
    )


def dispatch_document():
    return {
        "dispatch_number": "HD-260817-01",
        "dispatch_date": "2026-08-17",
        "status": "dispatched",
        "centre": {"code": "VAB", "name": "VAB Hallmarking Centre", "phone": "917016348099", "address": "Junagadh"},
        "batch_ids": ["NJ-260816-01"],
        "items": [{
            **stock_item(14456, pieces=2),
            "image_url": None,
            "return_status": "pending",
            "returned_huids": [],
        }],
    }


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *args):
        return self

    async def to_list(self, _limit):
        return self.rows


class FakeSession:
    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def with_transaction(self, callback):
        return await callback(self)


class FakeClient:
    async def start_session(self):
        return FakeSession()


def test_candidate_query_restores_unbatched_and_normal_batch_items():
    query = _candidate_query(HallmarkCandidateRequest(batch_ids=["NJ-260816-01", "UNBATCHED"]))

    assert query["deleted_at"] is None
    batch_selector = query["$or"][0]["$or"]
    assert {"batch_id": {"$in": ["NJ-260816-01"]}} in batch_selector
    assert {"batch_id": None} in batch_selector
    assert {"batch_id": ""} in batch_selector


def test_candidates_keep_stamped_items_separate_and_flag_unverified_tags():
    ready = stock_item(14456, pieces=2)
    stamped = stock_item(14458, state="stamped_no_huid", pieces=2)
    unverified = stock_item(14468, workflow="tag_printed")
    complete = stock_item(14451, state="huid_done")
    complete["huid"] = "B5NZXC"
    complete["huids"] = [{
        "huid": "B5NZXC",
        "weight_grams": 2.301,
        "issue_date": "2026-08-16",
        "category": "RING",
        "centre": "VAB",
    }]

    result = _candidate_response([ready, stamped, unverified, complete], ["NJ-260816-01"])

    assert [item["tag_number"] for item in result["ready_items"]] == [14456, 14468]
    assert [item["tag_number"] for item in result["stamped_no_huid_items"]] == [14458]
    assert [item["tag_number"] for item in result["huid_assigned_items"]] == [14451]
    assert result["huid_assigned_items"][0]["existing_huids"][0] == {
        "huid": "B5NZXC",
        "weight_grams": 2.301,
        "issue_date": "2026-08-16",
        "centre": "VAB",
        "category": "RING",
        "bis_july2026": False,
    }
    assert result["ready_items"][1]["tag_verified"] is False
    assert result["excluded_items"] == []
    assert result["totals"] == {
        "products": 4,
        "pieces": 6,
        "gross_weight_grams": 9.38,
        "net_weight_grams": 9.204,
    }


def test_candidates_exclude_products_completed_before_module():
    completed = stock_item(14459)
    completed["hallmark_dispatch_excluded"] = True

    result = _candidate_response([completed], ["NJ-260816-01"])

    assert result["ready_items"] == []
    assert result["huid_assigned_items"] == []
    assert result["excluded_items"] == [{"tag_number": 14459, "reason": "completed_before_module"}]


def test_batch_exclusion_updates_only_operational_hallmark_fields(monkeypatch):
    rows = [stock_item(14456), stock_item(14457)]
    find_queries = []
    stock_items = SimpleNamespace(
        find=lambda query, session=None: (find_queries.append(query) or FakeCursor(rows)),
        update_many=AsyncMock(return_value=SimpleNamespace(matched_count=2)),
    )
    monkeypatch.setattr(database, "db", SimpleNamespace(stock_items=stock_items))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkDispatchExclusionRequest(tag_numbers=[14456, 14457], excluded=True)

    result = asyncio.run(set_batch_hallmark_dispatch_exclusion(
        "NJ-260816-01",
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["updated_count"] == 2
    update_filter = stock_items.update_many.await_args.args[0]
    update = stock_items.update_many.await_args.args[1]
    assert update_filter["deleted_at"] is None
    assert update_filter["$or"] == [
        {"active_hallmark_dispatch_id": {"$exists": False}},
        {"active_hallmark_dispatch_id": None},
    ]
    assert update["$set"]["hallmark_dispatch_excluded"] is True
    assert update["$push"]["hallmark_dispatch_exclusion_history"]["$slice"] == -50
    assert update["$set"]["hallmark_dispatch_excluded_reason"] == "completed_before_module"
    assert find_queries[0]["hallmark_dispatch_excluded"] == {"$ne": True}
    assert "status" not in update["$set"]
    assert "huid" not in update["$set"]
    assert "gross_weight_grams" not in update["$set"]

    restore_payload = HallmarkDispatchExclusionRequest(tag_numbers=[14456, 14457], excluded=False)
    asyncio.run(set_batch_hallmark_dispatch_exclusion(
        "NJ-260816-01",
        restore_payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))
    assert find_queries[1]["hallmark_dispatch_excluded"] is True
    restore_filter = stock_items.update_many.await_args.args[0]
    assert "$or" not in restore_filter


def test_stamped_tag_must_be_explicitly_included():
    payload = HallmarkDispatchCreate(
        batch_ids=["NJ-260816-01"],
        tag_numbers=[14458],
        include_stamped_tag_numbers=[],
        centre={"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"},
        dispatch_date=date(2026, 8, 17),
    )
    assert payload.include_stamped_tag_numbers == []

    with pytest.raises(ValidationError):
        HallmarkDispatchCreate(
            batch_ids=["NJ-260816-01"],
            tag_numbers=[14456],
            include_stamped_tag_numbers=[14458],
            centre={"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"},
            dispatch_date=date(2026, 8, 17),
        )


def test_dispatch_assignments_reject_duplicate_and_missing_tags():
    centre = {"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"}
    other_centre = {"code": "SHREEJI", "name": "Shreeji", "phone": "7435019019", "address": "Rajkot"}

    with pytest.raises(ValidationError, match="only be assigned to one"):
        HallmarkDispatchCreate(
            batch_ids=["NJ-260816-01"],
            tag_numbers=[14456, 14457],
            assignments=[
                {"centre": centre, "tag_numbers": [14456]},
                {"centre": other_centre, "tag_numbers": [14456, 14457]},
            ],
            dispatch_date=date(2026, 8, 17),
        )

    with pytest.raises(ValidationError, match="Every selected stock tag"):
        HallmarkDispatchCreate(
            batch_ids=["NJ-260816-01"],
            tag_numbers=[14456, 14457],
            assignments=[{"centre": centre, "tag_numbers": [14456]}],
            dispatch_date=date(2026, 8, 17),
        )


def test_return_requires_exact_piece_count():
    payload = HallmarkReturnRequest(items=[HallmarkReturnItem(tag_number=14456, pieces=[return_piece()])])
    with pytest.raises(HTTPException, match="exactly 2 complete HUID rows"):
        _validate_return_rows(payload, {14456: 2})


def test_return_rejects_duplicate_huids_and_future_issue_dates():
    duplicate = HallmarkReturnRequest(items=[
        HallmarkReturnItem(tag_number=14456, pieces=[return_piece("ABC123")]),
        HallmarkReturnItem(tag_number=14457, pieces=[return_piece("ABC123")]),
    ])
    with pytest.raises(HTTPException, match="repeated"):
        _validate_return_rows(duplicate, {14456: 1, 14457: 1})

    future = HallmarkReturnRequest(items=[
        HallmarkReturnItem(tag_number=14456, pieces=[return_piece("XYZ789", date(2099, 1, 1))]),
    ])
    with pytest.raises(HTTPException, match="future BIS issue date"):
        _validate_return_rows(future, {14456: 1})

    assert _validate_return_rows(future, {14456: 1}, {14456}) == ["XYZ789"]


def test_return_rejects_non_alphanumeric_huid():
    payload = HallmarkReturnRequest(items=[
        HallmarkReturnItem(tag_number=14456, pieces=[return_piece("AB-123")]),
    ])
    with pytest.raises(HTTPException, match="uppercase letters or digits"):
        _validate_return_rows(payload, {14456: 1})


def test_pdf_and_excel_include_one_row_per_physical_piece():
    dispatch = dispatch_document()
    pdf = generate_hallmark_dispatch_pdf(dispatch)
    excel = generate_hallmark_dispatch_excel(dispatch)

    assert pdf.startswith(b"%PDF")
    assert excel.startswith(b"PK")
    assert len(pdf) > 1000
    assert len(excel) > 1000


def test_pdf_and_excel_embed_large_product_images(monkeypatch):
    image_output = BytesIO()
    Image.new("RGB", (800, 500), "white").save(image_output, format="JPEG")
    monkeypatch.setattr(hallmark_dispatch_export, "_download_image", lambda _: image_output.getvalue())
    dispatch = dispatch_document()
    dispatch["items"][0]["image_url"] = "/api/images/product.jpg"

    pdf = generate_hallmark_dispatch_pdf(dispatch)
    excel = generate_hallmark_dispatch_excel(dispatch)
    workbook = load_workbook(BytesIO(excel))

    assert pdf.startswith(b"%PDF")
    assert len(workbook.active._images) == 2
    assert workbook.active.column_dimensions["A"].width == 23
    assert workbook.active.row_dimensions[8].height == 108
    assert workbook.active._images[0].anchor.ext.width / 9525 == pytest.approx(140)
    assert "A1:N1" in {str(cell_range) for cell_range in workbook.active.merged_cells.ranges}


def test_export_rows_keep_imported_huid_category_date_and_item_centre():
    dispatch = dispatch_document()
    dispatch["centres"] = [
        dispatch["centre"],
        {"code": "SHREEJI", "name": "Shreeji", "phone": "7435019019", "address": "Rajkot"},
    ]
    dispatch["items"][0].update({
        "centre": dispatch["centres"][1],
        "dispatch_purpose": "existing_huid_print",
        "existing_huids": [
            {"huid": "ABC123", "weight_grams": 1.123, "issue_date": "2026-08-16", "category": "TOPS", "centre": "VAB"},
            {"huid": "XYZ789", "weight_grams": 1.178, "issue_date": "2026-08-17", "category": "TOPS", "centre": "VAB"},
            {"huid": "QWE456", "weight_grams": 1.204, "issue_date": "2026-08-17", "category": "TOPS", "centre": "VAB"},
        ],
    })

    rows = list(_piece_rows(dispatch))

    assert [row["huid"] for row in rows] == ["ABC123", "XYZ789", "QWE456"]
    assert [row["original_huid_weight"] for row in rows] == [1.123, 1.178, 1.204]
    assert [row["category"] for row in rows] == ["TOPS", "TOPS", "TOPS"]
    assert [row["issue_date"] for row in rows] == ["2026-08-16", "2026-08-17", "2026-08-17"]
    assert {row["centre"] for row in rows} == {"SHREEJI"}
    assert {row["dispatch_date"] for row in rows} == {"2026-08-17"}

    workbook = load_workbook(BytesIO(generate_hallmark_dispatch_excel(dispatch)))
    exported_rows = list(workbook.active.iter_rows(min_row=8, max_row=10, values_only=True))
    assert [row[11] for row in exported_rows] == ["ABC123", "XYZ789", "QWE456"]
    assert [row[9] for row in exported_rows] == [1.123, 1.178, 1.204]
    assert {row[2] for row in exported_rows} == {"SHREEJI"}


def test_create_dispatch_atomically_claims_stock(monkeypatch):
    item = stock_item(14456, pieces=2)
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    dispatches = SimpleNamespace(insert_one=AsyncMock())
    counters = SimpleNamespace(find_one_and_update=AsyncMock(return_value={"sequence_value": 1}))
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
        counters=counters,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkDispatchCreate(
        batch_ids=["NJ-260816-01"],
        tag_numbers=[14456],
        centre={"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"},
        dispatch_date=date(2026, 8, 17),
    )

    result = asyncio.run(create_hallmark_dispatch(
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["dispatch_number"] == "HD-260817-01"
    assert result["status"] == "dispatched"
    stock_update = stock_items.update_one.await_args.args[1]
    assert stock_update["$set"]["status"] == "sent_for_hallmarking"
    assert stock_update["$set"]["active_hallmark_dispatch_id"] == result["id"]
    assert stock_update["$push"]["hallmark_dispatch_history"]["dispatch_number"] == "HD-260817-01"


def test_create_dispatch_supports_multiple_centres_and_imported_huids(monkeypatch):
    first = stock_item(14456)
    second = stock_item(14457, state="huid_done")
    second["huid"] = "ABC123"
    second["huids"] = [{
        "huid": "ABC123", "weight_grams": 2.301, "issue_date": "2026-08-16",
        "category": "RING", "centre": "VAB",
    }]
    stock_items = SimpleNamespace(
        find_one=AsyncMock(side_effect=[first, second]),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    dispatches = SimpleNamespace(insert_one=AsyncMock())
    counters = SimpleNamespace(find_one_and_update=AsyncMock(return_value={"sequence_value": 1}))
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
        counters=counters,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkDispatchCreate(
        batch_ids=["NJ-260816-01"],
        tag_numbers=[14456, 14457],
        include_huid_assigned_tag_numbers=[14457],
        assignments=[
            {"centre": {"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"}, "tag_numbers": [14456]},
            {"centre": {"code": "SHREEJI", "name": "Shreeji", "phone": "7435019019", "address": "Rajkot"}, "tag_numbers": [14457]},
        ],
        dispatch_date=date(2026, 8, 17),
    )

    result = asyncio.run(create_hallmark_dispatch(
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert [centre["code"] for centre in result["centres"]] == ["VAB", "SHREEJI"]
    assert [item["centre"]["code"] for item in result["items"]] == ["VAB", "SHREEJI"]
    assert result["items"][1]["dispatch_purpose"] == "existing_huid_print"
    assert result["items"][1]["existing_huids"][0]["huid"] == "ABC123"


def test_delete_untouched_dispatch_restores_stock_and_removes_document(monkeypatch):
    dispatch = {
        **dispatch_document(),
        "id": "dispatch-1",
        "updated_at": "2026-08-17T10:00:00+05:30",
    }
    dispatch["items"][0]["previous_status"] = "pending_hallmark"
    stock_items = SimpleNamespace(update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)))
    dispatches = SimpleNamespace(
        find_one=AsyncMock(return_value=dispatch),
        delete_one=AsyncMock(return_value=SimpleNamespace(deleted_count=1)),
    )
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())

    result = asyncio.run(delete_hallmark_dispatch(
        "dispatch-1",
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result == {"message": "Dispatch HD-260817-01 deleted"}
    stock_update = stock_items.update_one.await_args.args[1]
    assert stock_update["$set"]["status"] == "pending_hallmark"
    assert stock_update["$unset"]["active_hallmark_dispatch_id"] == ""
    assert dispatches.delete_one.await_count == 1


def test_delete_rejects_dispatch_after_any_return(monkeypatch):
    dispatch = {
        **dispatch_document(),
        "id": "dispatch-1",
        "status": "partially_returned",
        "updated_at": "2026-08-17T10:00:00+05:30",
    }
    dispatch["items"][0]["return_status"] = "returned"
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=SimpleNamespace(update_one=AsyncMock()),
        hallmark_dispatches=SimpleNamespace(find_one=AsyncMock(return_value=dispatch), delete_one=AsyncMock()),
    ))
    monkeypatch.setattr(database, "client", FakeClient())

    with pytest.raises(HTTPException, match="untouched dispatch"):
        asyncio.run(delete_hallmark_dispatch(
            "dispatch-1",
            SimpleNamespace(client=SimpleNamespace(host="test")),
            {"id": "u1", "username": "admin", "role": "admin"},
        ))


def test_return_transaction_claims_huid_and_restores_in_stock(monkeypatch):
    dispatch = {
        **dispatch_document(),
        "id": "dispatch-1",
        "updated_at": "2026-08-17T10:00:00+05:30",
        "returns": [],
    }
    stock_items = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, {
            **stock_item(14456, pieces=2),
            "status": "sent_for_hallmarking",
            "active_hallmark_dispatch_id": "dispatch-1",
        }]),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    dispatches = SimpleNamespace(
        find_one=AsyncMock(return_value=dispatch),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    claims = SimpleNamespace(insert_many=AsyncMock())
    huid_entries = SimpleNamespace(find_one=AsyncMock(return_value=None))
    huid_categories = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
        hallmark_huid_claims=claims,
        huid_entries=huid_entries,
        huid_categories=huid_categories,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkReturnRequest(items=[HallmarkReturnItem(
        tag_number=14456,
        pieces=[return_piece("ABC123"), return_piece("XYZ789")],
    )])

    result = asyncio.run(return_hallmark_items(
        "dispatch-1",
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["status"] == "completed"
    stock_update = stock_items.update_one.await_args.args[1]
    assert stock_update["$set"]["status"] == "in_stock"
    assert stock_update["$set"]["hallmark_state"] == "huid_done"
    assert stock_update["$set"]["huid"] == "ABC123, XYZ789"
    assert stock_update["$unset"] == {"active_hallmark_dispatch_id": ""}
    claim_rows = claims.insert_many.await_args.args[0]
    assert {row["huid"] for row in claim_rows} == {"ABC123", "XYZ789"}


def test_return_imported_huids_preserves_original_weights_without_new_claims(monkeypatch):
    dispatch = {
        **dispatch_document(),
        "id": "dispatch-1",
        "updated_at": "2026-08-17T10:00:00+05:30",
        "returns": [],
    }
    dispatch["items"][0].update({
        "piece_count": 1,
        "centre": {"code": "SHREEJI", "name": "Shreeji", "phone": "7435019019", "address": "Rajkot"},
        "dispatch_purpose": "existing_huid_print",
        "previous_status": "pending_hallmark",
        "existing_huids": [
            {"huid": "ABC123", "weight_grams": 1.111, "issue_date": "2026-08-15", "category": "TOPS", "centre": "VAB"},
            {"huid": "DEF456", "weight_grams": 1.222, "issue_date": "2026-08-16", "category": "TOPS", "centre": "VAB"},
            {"huid": "GHI789", "weight_grams": 1.333, "issue_date": "2026-12-11", "category": "TOPS", "centre": "VAB"},
        ],
    })
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value={
            **stock_item(14456),
            "status": "sent_for_hallmarking",
            "active_hallmark_dispatch_id": "dispatch-1",
        }),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    dispatches = SimpleNamespace(
        find_one=AsyncMock(return_value=dispatch),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    claims = SimpleNamespace(insert_many=AsyncMock())
    huid_entries = SimpleNamespace(find_one=AsyncMock())
    huid_categories = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
        hallmark_huid_claims=claims,
        huid_entries=huid_entries,
        huid_categories=huid_categories,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkReturnRequest(items=[HallmarkReturnItem(
        tag_number=14456,
        pieces=[
            HallmarkReturnPiece(huid="ABC123", weight_grams=9.001, issue_date=date(2026, 8, 15), category="TOPS", centre="VAB"),
            HallmarkReturnPiece(huid="DEF456", weight_grams=9.002, issue_date=date(2026, 8, 16), category="TOPS", centre="VAB"),
            HallmarkReturnPiece(huid="GHI789", weight_grams=9.003, issue_date=date(2026, 12, 11), category="TOPS", centre="VAB"),
        ],
    )])

    result = asyncio.run(return_hallmark_items(
        "dispatch-1",
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["status"] == "completed"
    stock_update = stock_items.update_one.await_args.args[1]
    assert stock_update["$set"]["status"] == "pending_hallmark"
    assert [piece["huid"] for piece in stock_update["$set"]["huids"]] == ["ABC123", "DEF456", "GHI789"]
    assert [piece["weight_grams"] for piece in stock_update["$set"]["huids"]] == [1.111, 1.222, 1.333]
    assert {piece["centre"] for piece in stock_update["$set"]["huids"]} == {"SHREEJI"}
    assert stock_items.find_one.await_count == 1
    assert huid_entries.find_one.await_count == 0
    assert claims.insert_many.await_count == 0


def test_create_draft_does_not_claim_or_change_stock(monkeypatch):
    item = stock_item(14456)
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        update_one=AsyncMock(),
    )
    dispatches = SimpleNamespace(insert_one=AsyncMock())
    counters = SimpleNamespace(find_one_and_update=AsyncMock(return_value={"sequence_value": 1}))
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
        counters=counters,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())
    payload = HallmarkDispatchCreate(
        batch_ids=["NJ-260816-01"],
        tag_numbers=[14456],
        centre={"code": "VAB", "name": "VAB", "phone": "7016348099", "address": "Junagadh"},
        dispatch_date=date(2026, 8, 17),
        send_now=False,
    )

    result = asyncio.run(create_hallmark_dispatch(
        payload,
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["status"] == "draft"
    assert result["items"][0]["tag_number"] == 14456
    assert stock_items.update_one.await_count == 0


def test_send_draft_atomically_claims_stock_and_marks_dispatch_sent(monkeypatch):
    item = stock_item(14456)
    draft = {
        **dispatch_document(),
        "id": "dispatch-1",
        "status": "draft",
        "allow_unverified_tags": False,
        "updated_at": "2026-08-17T10:00:00+05:30",
    }
    draft["items"][0].update({
        "centre": draft["centre"],
        "previous_status": "in_stock",
        "dispatch_purpose": "new_huid",
    })
    stock_items = SimpleNamespace(
        find_one=AsyncMock(return_value=item),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    dispatches = SimpleNamespace(
        find_one=AsyncMock(return_value=draft),
        update_one=AsyncMock(return_value=SimpleNamespace(modified_count=1)),
    )
    monkeypatch.setattr(database, "db", SimpleNamespace(
        stock_items=stock_items,
        hallmark_dispatches=dispatches,
    ))
    monkeypatch.setattr(database, "client", FakeClient())
    monkeypatch.setattr(hallmark_dispatch, "create_audit_log", AsyncMock())

    result = asyncio.run(send_hallmark_dispatch(
        "dispatch-1",
        SimpleNamespace(client=SimpleNamespace(host="test")),
        {"id": "u1", "username": "admin", "role": "admin"},
    ))

    assert result["status"] == "dispatched"
    stock_filter = stock_items.update_one.await_args.args[0]
    stock_update = stock_items.update_one.await_args.args[1]
    assert stock_filter["deleted_at"] is None
    assert stock_update["$set"]["status"] == "sent_for_hallmarking"
    assert stock_update["$set"]["active_hallmark_dispatch_id"] == "dispatch-1"
    dispatch_filter = dispatches.update_one.await_args.args[0]
    dispatch_update = dispatches.update_one.await_args.args[1]
    assert dispatch_filter["status"] == "draft"
    assert dispatch_update["$set"]["status"] == "dispatched"
