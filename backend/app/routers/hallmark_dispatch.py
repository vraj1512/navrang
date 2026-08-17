"""Operational workflow for hallmark-centre dispatches and HUID returns."""

import re
import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app import database
from app.dependencies import require_stock_edit, require_stock_view
from app.models.hallmark_dispatch import (
    HallmarkCandidateRequest,
    HallmarkDispatchCreate,
    HallmarkReturnRequest,
)
from app.services.hallmark_dispatch_export import (
    generate_hallmark_dispatch_excel,
    generate_hallmark_dispatch_pdf,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now, get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.huid_categories import register_huid_categories


router = APIRouter(prefix="/hallmark-dispatches", tags=["Hallmark Dispatch"])
HUID_PATTERN = re.compile(r"^[A-Z0-9]{6}$")
DISPATCHABLE_STATUSES = {"pending_hallmark", "in_stock"}
OPEN_DISPATCH_STATUSES = {"dispatched", "partially_returned"}
DEFAULT_CENTRES = [
    {"code": "VAB", "name": "VAB Hallmarking Centre", "phone": "917016348099", "address": ""},
    {"code": "SHREEJI", "name": "Shreeji Hallmarking Centre", "phone": "917435019019", "address": ""},
    {"code": "OTHER", "name": "Other hallmarking centre", "phone": "", "address": ""},
]


def _has_filled_huid(item: dict) -> bool:
    if str(item.get("huid") or "").strip():
        return True
    return any(str(entry.get("huid") or "").strip() for entry in (item.get("huids") or []))


def _candidate_reason(item: dict) -> Optional[str]:
    if item.get("deleted_at") is not None:
        return "deleted"
    if item.get("status") not in DISPATCHABLE_STATUSES:
        return f"status_{item.get('status') or 'unknown'}"
    if item.get("active_hallmark_dispatch_id"):
        return "already_dispatched"
    if _has_filled_huid(item) or item.get("hallmark_state") == "huid_done":
        return "huid_complete"
    if item.get("hallmark_state") not in {"not_hallmarked", "stamped_no_huid"}:
        return "not_marked_for_hallmarking"
    return None


def _candidate_snapshot(item: dict) -> dict:
    images = item.get("image_urls") or []
    image_url = item.get("thumbnail_url") or (images[0] if images else None) or item.get("jewellery_image")
    tag_verified = (
        item.get("tag_workflow_required") is not True
        or item.get("tag_workflow_state") == "attached_tallied"
    )
    return {
        "id": str(item.get("id") or item.get("tag_number")),
        "tag_number": int(item.get("tag_number")),
        "batch_id": item.get("batch_id"),
        "item_name": item.get("item_name") or "",
        "category": item.get("category") or "",
        "purity": item.get("purity") or "",
        "touch": item.get("touch") or "",
        "piece_count": max(1, int(item.get("piece_count") or 1)),
        "gross_weight_grams": round(float(item.get("gross_weight_grams") or 0), 3),
        "net_weight_grams": round(float(item.get("net_weight_grams") or 0), 3),
        "supplier_name": item.get("supplier_name"),
        "hallmark_state": item.get("hallmark_state"),
        "tag_workflow_state": item.get("tag_workflow_state"),
        "tag_verified": tag_verified,
        "image_url": image_url,
    }


def _candidate_response(items: list[dict], batch_ids: list[str]) -> dict:
    ready = []
    stamped = []
    excluded = []
    for item in items:
        reason = _candidate_reason(item)
        if reason:
            excluded.append({"tag_number": item.get("tag_number"), "reason": reason})
            continue
        snapshot = _candidate_snapshot(item)
        if snapshot["hallmark_state"] == "stamped_no_huid":
            stamped.append(snapshot)
        else:
            ready.append(snapshot)
    selected = ready + stamped
    return {
        "batch_ids": batch_ids,
        "ready_items": ready,
        "stamped_no_huid_items": stamped,
        "excluded_items": excluded,
        "totals": {
            "products": len(selected),
            "pieces": sum(item["piece_count"] for item in selected),
            "gross_weight_grams": round(sum(item["gross_weight_grams"] for item in selected), 3),
            "net_weight_grams": round(sum(item["net_weight_grams"] for item in selected), 3),
        },
    }


def _validate_return_rows(payload: HallmarkReturnRequest, piece_counts: dict[int, int]) -> list[str]:
    today = get_ist_now().date()
    all_codes = []
    for returned_item in payload.items:
        expected = piece_counts.get(returned_item.tag_number)
        if expected is None:
            raise HTTPException(status_code=404, detail=f"Tag {returned_item.tag_number} is not pending in this dispatch")
        if len(returned_item.pieces) != expected:
            raise HTTPException(
                status_code=422,
                detail=f"Tag {returned_item.tag_number} requires exactly {expected} complete HUID rows",
            )
        for piece in returned_item.pieces:
            if not HUID_PATTERN.fullmatch(piece.huid):
                raise HTTPException(status_code=422, detail=f"HUID {piece.huid} must be exactly 6 uppercase letters or digits")
            if piece.issue_date > today:
                raise HTTPException(status_code=422, detail=f"HUID {piece.huid} has a future BIS issue date")
            all_codes.append(piece.huid)
    if len(all_codes) != len(set(all_codes)):
        raise HTTPException(status_code=409, detail="The same HUID is repeated in this return")
    return all_codes


async def _next_dispatch_number(session, dispatch_date: date) -> str:
    date_key = dispatch_date.strftime("%y%m%d")
    counter = await database.db.counters.find_one_and_update(
        {"_id": f"hallmark_dispatch:{date_key}"},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    return f"HD-{date_key}-{int(counter.get('sequence_value') or 1):02d}"


async def _load_dispatch(dispatch_id: str, session=None) -> dict:
    dispatch = await database.db.hallmark_dispatches.find_one(
        {"$or": [{"id": dispatch_id}, {"dispatch_number": dispatch_id}]},
        session=session,
    )
    if not dispatch:
        raise HTTPException(status_code=404, detail="Hallmark dispatch not found")
    return dispatch


@router.get("/centres")
async def list_hallmark_centres(_: dict = Depends(require_stock_view)):
    return {"centres": DEFAULT_CENTRES}


@router.post("/candidates")
async def get_hallmark_candidates(
    payload: HallmarkCandidateRequest,
    _: dict = Depends(require_stock_view),
):
    items = await database.db.stock_items.find({
        "batch_id": {"$in": payload.batch_ids},
        "deleted_at": None,
    }).sort("tag_number", 1).to_list(501)
    if len(items) > 500:
        raise HTTPException(status_code=422, detail="Select fewer batches; one dispatch can contain at most 500 products")
    return _candidate_response(items, payload.batch_ids)


@router.get("")
async def list_hallmark_dispatches(
    status: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    _: dict = Depends(require_stock_view),
):
    query = {"status": status} if status else {}
    rows = await database.db.hallmark_dispatches.find(query).sort("created_at", -1).limit(limit).to_list(limit)
    return {"dispatches": sanitize_doc(rows)}


@router.post("", status_code=201)
async def create_hallmark_dispatch(
    payload: HallmarkDispatchCreate,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    if payload.dispatch_date > get_ist_now().date():
        raise HTTPException(status_code=422, detail="Dispatch date cannot be in the future")
    selected_tags = set(payload.tag_numbers)
    stamped_tags = set(payload.include_stamped_tag_numbers)

    async def create_transaction(session):
        items = []
        for tag_number in payload.tag_numbers:
            item = await database.db.stock_items.find_one({"tag_number": tag_number}, session=session)
            if not item:
                raise HTTPException(status_code=404, detail=f"Stock tag {tag_number} was not found")
            if item.get("batch_id") not in payload.batch_ids:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is no longer in the selected batches")
            reason = _candidate_reason(item)
            if reason:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} cannot be dispatched ({reason.replace('_', ' ')})")
            if item.get("hallmark_state") == "stamped_no_huid" and tag_number not in stamped_tags:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is stamped without HUID and requires explicit inclusion")
            snapshot = _candidate_snapshot(item)
            if not snapshot["tag_verified"] and not payload.allow_unverified_tags:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is not attached and RFID-tallied. Confirm the warning to continue.")
            items.append((item, snapshot))

        if selected_tags != {snapshot["tag_number"] for _, snapshot in items}:
            raise HTTPException(status_code=409, detail="Selected dispatch tags changed. Reload the candidate list.")

        dispatch_id = str(uuid.uuid4())
        dispatch_number = await _next_dispatch_number(session, payload.dispatch_date)
        now = get_ist_now_isoformat()
        snapshots = [{**snapshot, "return_status": "pending", "returned_huids": []} for _, snapshot in items]
        document = {
            "id": dispatch_id,
            "dispatch_number": dispatch_number,
            "dispatch_date": payload.dispatch_date.isoformat(),
            "status": "dispatched",
            "centre": payload.centre.model_dump(),
            "batch_ids": payload.batch_ids,
            "reference": payload.reference,
            "notes": payload.notes,
            "items": snapshots,
            "returns": [],
            "created_at": now,
            "created_by": current_user.get("username"),
            "created_by_id": current_user.get("id"),
            "updated_at": now,
        }
        await database.db.hallmark_dispatches.insert_one(document, session=session)
        for item, snapshot in items:
            result = await database.db.stock_items.update_one(
                {
                    "tag_number": snapshot["tag_number"],
                    "status": item.get("status"),
                    "deleted_at": None,
                    "$or": [
                        {"active_hallmark_dispatch_id": {"$exists": False}},
                        {"active_hallmark_dispatch_id": None},
                    ],
                },
                {
                    "$set": {
                        "status": "sent_for_hallmarking",
                        "active_hallmark_dispatch_id": dispatch_id,
                        "last_hallmark_dispatch_id": dispatch_id,
                        "hallmark_dispatched_at": now,
                        "last_modified": now,
                        "modified_by": current_user.get("username"),
                    },
                    "$push": {"hallmark_dispatch_history": {
                        "dispatch_id": dispatch_id,
                        "dispatch_number": dispatch_number,
                        "centre": payload.centre.model_dump(),
                        "dispatched_at": now,
                        "status": "dispatched",
                    }},
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(status_code=409, detail=f"Tag {snapshot['tag_number']} was changed by another operation. Reload and try again.")
        return document

    try:
        async with await database.client.start_session() as session:
            document = await session.with_transaction(create_transaction)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="This dispatch conflicts with an existing dispatch. Reload and try again.") from exc

    await create_audit_log(
        action="hallmark_dispatch_create",
        resource_type="hallmark_dispatch",
        resource_id=document["id"],
        user=current_user,
        details={"dispatch_number": document["dispatch_number"], "tag_numbers": payload.tag_numbers, "batch_ids": payload.batch_ids},
        ip_address=request.client.host if request.client else "unknown",
    )
    return sanitize_doc(document)


@router.get("/{dispatch_id}")
async def get_hallmark_dispatch(dispatch_id: str, _: dict = Depends(require_stock_view)):
    return sanitize_doc(await _load_dispatch(dispatch_id))


@router.post("/{dispatch_id}/returns")
async def return_hallmark_items(
    dispatch_id: str,
    payload: HallmarkReturnRequest,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    returned_categories = []

    async def return_transaction(session):
        dispatch = await _load_dispatch(dispatch_id, session=session)
        if dispatch.get("status") not in OPEN_DISPATCH_STATUSES:
            raise HTTPException(status_code=409, detail="This hallmark dispatch is already completed")
        pending = {
            int(item["tag_number"]): item
            for item in (dispatch.get("items") or [])
            if item.get("return_status") != "returned"
        }
        codes = _validate_return_rows(payload, {
            tag: max(1, int(item.get("piece_count") or 1)) for tag, item in pending.items()
        })

        legacy_huid_pattern = rf"(^|,\s*)({'|'.join(re.escape(code) for code in codes)})(\s*,|$)"
        existing_stock = await database.db.stock_items.find_one({
            "$or": [
                {"huids.huid": {"$in": codes}},
                {"huid": {"$regex": legacy_huid_pattern, "$options": "i"}},
            ],
        }, session=session)
        if existing_stock:
            raise HTTPException(status_code=409, detail=f"HUID already exists on stock tag {existing_stock.get('tag_number')}")
        existing_manager = await database.db.huid_entries.find_one({
            "huid": {"$in": codes},
            "deleted_at": None,
        }, session=session)
        if existing_manager:
            raise HTTPException(status_code=409, detail=f"HUID {existing_manager.get('huid')} already exists in HUID Manager")

        now = get_ist_now_isoformat()
        claims = []
        returned_by_tag = {}
        for returned_item in payload.items:
            dispatch_item = pending[returned_item.tag_number]
            stock = await database.db.stock_items.find_one({
                "tag_number": returned_item.tag_number,
                "active_hallmark_dispatch_id": dispatch["id"],
                "status": "sent_for_hallmarking",
                "deleted_at": None,
            }, session=session)
            if not stock:
                raise HTTPException(status_code=409, detail=f"Tag {returned_item.tag_number} is no longer active in this dispatch")
            normalized = []
            for piece in returned_item.pieces:
                centre_code = piece.centre or (dispatch.get("centre") or {}).get("code") or "OTHER"
                row = {
                    "huid": piece.huid,
                    "weight_grams": round(float(piece.weight_grams), 3),
                    "issue_date": piece.issue_date.isoformat(),
                    "centre": centre_code,
                    "category": piece.category,
                    "bis_july2026": piece.issue_date >= date(2026, 7, 1),
                }
                normalized.append(row)
                returned_categories.append(piece.category)
                claims.append({
                    "id": str(uuid.uuid4()),
                    "huid": piece.huid,
                    "dispatch_id": dispatch["id"],
                    "dispatch_number": dispatch["dispatch_number"],
                    "tag_number": returned_item.tag_number,
                    "claimed_at": now,
                })
            result = await database.db.stock_items.update_one(
                {
                    "tag_number": returned_item.tag_number,
                    "active_hallmark_dispatch_id": dispatch["id"],
                    "status": "sent_for_hallmarking",
                    "deleted_at": None,
                },
                {
                    "$set": {
                        "huids": normalized,
                        "huid": ", ".join(piece["huid"] for piece in normalized),
                        "hallmark_state": "huid_done",
                        "has_bis_hallmark": True,
                        "status": "in_stock",
                        "last_hallmark_dispatch_id": dispatch["id"],
                        "hallmark_returned_at": now,
                        "last_modified": now,
                        "modified_by": current_user.get("username"),
                    },
                    "$unset": {"active_hallmark_dispatch_id": ""},
                    "$push": {"hallmark_dispatch_history": {
                        "dispatch_id": dispatch["id"],
                        "dispatch_number": dispatch["dispatch_number"],
                        "returned_at": now,
                        "status": "returned",
                        "huids": [piece["huid"] for piece in normalized],
                    }},
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(status_code=409, detail=f"Tag {returned_item.tag_number} was changed by another operation")
            returned_by_tag[returned_item.tag_number] = normalized

        if claims:
            await database.db.hallmark_huid_claims.insert_many(claims, session=session)

        next_items = []
        for item in dispatch.get("items") or []:
            tag = int(item["tag_number"])
            if tag in returned_by_tag:
                next_items.append({
                    **item,
                    "return_status": "returned",
                    "returned_huids": returned_by_tag[tag],
                    "returned_at": now,
                    "returned_by": current_user.get("username"),
                })
            else:
                next_items.append(item)
        completed = all(item.get("return_status") == "returned" for item in next_items)
        next_status = "completed" if completed else "partially_returned"
        return_event = {
            "id": str(uuid.uuid4()),
            "returned_at": now,
            "returned_by": current_user.get("username"),
            "tag_numbers": [item.tag_number for item in payload.items],
            "notes": payload.notes,
        }
        update = {
            "$set": {
                "items": next_items,
                "status": next_status,
                "updated_at": now,
                **({"completed_at": now} if completed else {}),
            },
            "$push": {"returns": return_event},
        }
        result = await database.db.hallmark_dispatches.update_one(
            {"id": dispatch["id"], "updated_at": dispatch.get("updated_at")},
            update,
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail="This dispatch changed while the return was being saved. Reload and try again.")
        return {**dispatch, "items": next_items, "returns": [*(dispatch.get("returns") or []), return_event], "status": next_status, "updated_at": now, **({"completed_at": now} if completed else {})}

    try:
        async with await database.client.start_session() as session:
            updated = await session.with_transaction(return_transaction)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="One of these HUIDs was recorded by another return. Reload and check the codes.") from exc

    if returned_categories:
        await register_huid_categories(database.db.huid_categories, returned_categories, current_user)
    await create_audit_log(
        action="hallmark_dispatch_return",
        resource_type="hallmark_dispatch",
        resource_id=updated["id"],
        user=current_user,
        details={"dispatch_number": updated["dispatch_number"], "tag_numbers": [item.tag_number for item in payload.items], "status": updated["status"]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return sanitize_doc(updated)


@router.get("/{dispatch_id}/pdf")
async def download_hallmark_dispatch_pdf(dispatch_id: str, _: dict = Depends(require_stock_view)):
    dispatch = await _load_dispatch(dispatch_id)
    content = await run_in_threadpool(generate_hallmark_dispatch_pdf, dispatch)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={dispatch['dispatch_number']}.pdf"},
    )


@router.get("/{dispatch_id}/excel")
async def download_hallmark_dispatch_excel(dispatch_id: str, _: dict = Depends(require_stock_view)):
    dispatch = await _load_dispatch(dispatch_id)
    content = await run_in_threadpool(generate_hallmark_dispatch_excel, dispatch)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={dispatch['dispatch_number']}.xlsx"},
    )
