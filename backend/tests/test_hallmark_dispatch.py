import asyncio
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.models.hallmark_dispatch import (
    HallmarkDispatchCreate,
    HallmarkReturnItem,
    HallmarkReturnPiece,
    HallmarkReturnRequest,
)
from app import database
from app.routers import hallmark_dispatch
from app.routers.hallmark_dispatch import (
    _candidate_response,
    _validate_return_rows,
    create_hallmark_dispatch,
    return_hallmark_items,
)
from app.services.hallmark_dispatch_export import (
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


def test_candidates_keep_stamped_items_separate_and_flag_unverified_tags():
    ready = stock_item(14456, pieces=2)
    stamped = stock_item(14458, state="stamped_no_huid", pieces=2)
    unverified = stock_item(14468, workflow="tag_printed")
    complete = stock_item(14451, state="huid_done")
    complete["huid"] = "B5NZXC"

    result = _candidate_response([ready, stamped, unverified, complete], ["NJ-260816-01"])

    assert [item["tag_number"] for item in result["ready_items"]] == [14456, 14468]
    assert [item["tag_number"] for item in result["stamped_no_huid_items"]] == [14458]
    assert result["ready_items"][1]["tag_verified"] is False
    assert result["excluded_items"] == [{"tag_number": 14451, "reason": "huid_complete"}]
    assert result["totals"] == {
        "products": 3,
        "pieces": 5,
        "gross_weight_grams": 7.035,
        "net_weight_grams": 6.903,
    }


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
