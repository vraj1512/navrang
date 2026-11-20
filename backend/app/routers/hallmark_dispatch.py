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
    HallmarkDispatchExclusionRequest,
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
from app.utils.stock_purity import huid_touch_for_stock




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


def _base_candidate_reason(item: dict) -> Optional[str]:
    if item.get("deleted_at") is not None:
        return "deleted"
    if item.get("metal") == "Silver":
        return "silver"
    if item.get("hallmark_dispatch_excluded") is True:
        return "completed_before_module"
    if item.get("status") not in DISPATCHABLE_STATUSES:
        return f"status_{item.get('status') or 'unknown'}"
    if item.get("active_hallmark_dispatch_id"):
        return "already_dispatched"
    return None


def _candidate_reason(item: dict) -> Optional[str]:
    base_reason = _base_candidate_reason(item)
    if base_reason:
        return base_reason
    if _has_filled_huid(item):
        return None
    if item.get("hallmark_state") == "huid_done":
        return "huid_complete_missing_code"
    if item.get("hallmark_state") not in {"not_hallmarked", "stamped_no_huid"}:
        return "not_marked_for_hallmarking"
    return None


def _existing_huid_rows(item: dict) -> list[dict]:
    rows = []
    for entry in item.get("huids") or []:
        code = str(entry.get("huid") or "").strip().upper()
        if not code:
            continue
        issue_date = entry.get("issue_date")
        if hasattr(issue_date, "isoformat"):
            issue_date = issue_date.isoformat()
        rows.append({
            "huid": code,
            "weight_grams": round(float(entry.get("weight_grams") or 0), 3),
            "issue_date": issue_date or None,
            "centre": entry.get("centre") or "OTHER",
            "category": entry.get("category") or item.get("category") or "",
            "bis_july2026": bool(entry.get("bis_july2026")),
        })
    if rows:
        return rows
    for code in str(item.get("huid") or "").split(","):
        cleaned = code.strip().upper()
        if cleaned:
            rows.append({
                "huid": cleaned,
                "weight_grams": 0,
                "issue_date": None,
                "centre": "OTHER",
                "category": item.get("category") or "",
                "bis_july2026": False,
            })
    return rows


def _candidate_snapshot(item: dict) -> dict:
    images = item.get("image_urls") or []
    image_url = item.get("thumbnail_url") or (images[0] if images else None) or item.get("jewellery_image")
    tag_verified = (
        item.get("tag_workflow_required") is not True
        or item.get("tag_workflow_state") == "attached_tallied"
    )
    existing_huids = _existing_huid_rows(item)
    stock_purity = str(item.get("purity") or "").strip()
    stock_touch = str(item.get("touch") or "").strip()
    huid_touch = huid_touch_for_stock(stock_touch)
    huid_purity = "20K" if huid_touch == "833" and stock_purity.upper() in {"21K", "21", "87.5", "875"} else stock_purity
    return {
        "id": str(item.get("id") or item.get("tag_number")),
        "tag_number": int(item.get("tag_number")),
        "batch_id": item.get("batch_id"),
        "item_name": item.get("item_name") or "",
        "category": item.get("category") or "",
        "purity": huid_purity,
        "touch": huid_touch,
        "stock_purity": stock_purity,
        "stock_touch": stock_touch,
        "piece_count": max(1, int(item.get("piece_count") or 1)),
        "gross_weight_grams": round(float(item.get("gross_weight_grams") or 0), 3),
        "net_weight_grams": round(float(item.get("net_weight_grams") or 0), 3),
        "supplier_name": item.get("supplier_name"),
        "hallmark_state": item.get("hallmark_state"),
        "tag_workflow_state": item.get("tag_workflow_state"),
        "tag_verified": tag_verified,
        "image_url": image_url,
        "existing_huids": existing_huids,
        "dispatch_purpose": "existing_huid_print" if existing_huids else "new_huid",
    }


def _candidate_response(items: list[dict], batch_ids: list[str]) -> dict:
    ready = []
    stamped = []
    huid_assigned = []
    excluded = []
    for item in items:
        reason = _candidate_reason(item)
        if reason:
            excluded.append({"tag_number": item.get("tag_number"), "reason": reason})
            continue
        snapshot = _candidate_snapshot(item)
        if snapshot["dispatch_purpose"] == "existing_huid_print":
            huid_assigned.append(snapshot)
        elif snapshot["hallmark_state"] == "stamped_no_huid":
            stamped.append(snapshot)
        else:
            ready.append(snapshot)
    selected = ready + stamped + huid_assigned
    return {
        "batch_ids": batch_ids,
        "ready_items": ready,
        "stamped_no_huid_items": stamped,
        "huid_assigned_items": huid_assigned,
        "excluded_items": excluded,
        "totals": {
            "products": len(selected),
            "pieces": sum(max(item["piece_count"], len(item.get("existing_huids") or [])) for item in selected),
            "gross_weight_grams": round(sum(item["gross_weight_grams"] for item in selected), 3),
            "net_weight_grams": round(sum(item["net_weight_grams"] for item in selected), 3),
        },
    }


def _validate_return_rows(
    payload: HallmarkReturnRequest,
    piece_counts: dict[int, int],
    existing_huid_tags: Optional[set[int]] = None,
) -> list[str]:
    today = get_ist_now().date()
    existing_huid_tags = existing_huid_tags or set()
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
            if piece.issue_date > today and returned_item.tag_number not in existing_huid_tags:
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
        {"deleted_at": None, "$or": [{"id": dispatch_id}, {"dispatch_number": dispatch_id}]},
        session=session,
    )
    if not dispatch:
        raise HTTPException(status_code=404, detail="Hallmark dispatch not found")
    return dispatch
@router.get("/centres")
async def list_hallmark_centres(_: dict = Depends(require_stock_view)):
    return {"centres": DEFAULT_CENTRES}


def _candidate_query(payload: HallmarkCandidateRequest) -> dict:
    selectors = []
    if payload.batch_ids:
        stored_batch_ids = [batch_id for batch_id in payload.batch_ids if batch_id != "UNBATCHED"]
        batch_selectors = []
        if stored_batch_ids:
            batch_selectors.append({"batch_id": {"$in": stored_batch_ids}})
        if "UNBATCHED" in payload.batch_ids:
            batch_selectors.extend([{"batch_id": None}, {"batch_id": ""}])
        selectors.append(batch_selectors[0] if len(batch_selectors) == 1 else {"$or": batch_selectors})
    if payload.tag_numbers:
        selectors.append({"tag_number": {"$in": payload.tag_numbers}})
    if payload.search:
        escaped = re.escape(payload.search)
        search_conditions = [
            {field: {"$regex": escaped, "$options": "i"}}
            for field in ("item_name", "category", "huid", "supplier_name", "batch_id")
        ]
        if payload.search.isdigit():
            search_conditions.append({"tag_number": int(payload.search)})
        selectors.append({"$or": search_conditions})
    return {"deleted_at": None, "$or": selectors}
@router.post("/batches/{batch_id}/exclusion")
async def set_batch_hallmark_dispatch_exclusion(
    batch_id: str,
    payload: HallmarkDispatchExclusionRequest,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    normalized_batch_id = str(batch_id or "").strip()
    if not normalized_batch_id or len(normalized_batch_id) > 80:
        raise HTTPException(status_code=400, detail="Invalid batch id")

    async def exclusion_transaction(session):
        query = {
            "batch_id": normalized_batch_id,
            "deleted_at": None,
            "hallmark_dispatch_excluded": True if not payload.excluded else {"$ne": True},
        }
        if not payload.whole_batch:
            query["tag_number"] = {"$in": payload.tag_numbers}
        items = await database.db.stock_items.find(query, session=session).sort("tag_number", 1).to_list(501)
        if not items:
            raise HTTPException(status_code=404, detail="No matching stock products were found in this batch")
        if len(items) > 500:
            raise HTTPException(status_code=422, detail="One batch can update at most 500 products")
        if not payload.whole_batch and {int(item["tag_number"]) for item in items} != set(payload.tag_numbers):
            raise HTTPException(status_code=409, detail="One or more selected products are no longer in this batch. Reload and try again.")
        if payload.excluded:
            active = next((item for item in items if item.get("active_hallmark_dispatch_id")), None)
            if active:
                raise HTTPException(status_code=409, detail=f"Tag {active['tag_number']} is already in an active hallmark dispatch")
        now = get_ist_now_isoformat()
        tag_numbers = [int(item["tag_number"]) for item in items]
        history = {
            "id": str(uuid.uuid4()),
            "excluded": payload.excluded,
            "reason": "completed_before_module",
            "changed_at": now,
            "changed_by": current_user.get("username"),
        }
        set_fields = {
            "hallmark_dispatch_excluded": payload.excluded,
            "hallmark_dispatch_excluded_reason": "completed_before_module" if payload.excluded else None,
            "hallmark_dispatch_excluded_at": now if payload.excluded else None,
            "hallmark_dispatch_excluded_by": current_user.get("username") if payload.excluded else None,
            "last_modified": now,
            "modified_by": current_user.get("username"),
        }
        update_filter = {"batch_id": normalized_batch_id, "tag_number": {"$in": tag_numbers}, "deleted_at": None}
        if payload.excluded:
            update_filter["$or"] = [
                {"active_hallmark_dispatch_id": {"$exists": False}},
                {"active_hallmark_dispatch_id": None},
            ]
        result = await database.db.stock_items.update_many(
            update_filter,
            {
                "$set": set_fields,
                "$push": {"hallmark_dispatch_exclusion_history": {"$each": [history], "$slice": -50}},
            },
            session=session,
        )
        if result.matched_count != len(tag_numbers):
            raise HTTPException(status_code=409, detail="The batch changed while saving. Reload and try again.")
        return tag_numbers

    async with await database.client.start_session() as session:
        updated_tags = await session.with_transaction(exclusion_transaction)
    await create_audit_log(
        action="hallmark_dispatch_exclude" if payload.excluded else "hallmark_dispatch_restore",
        resource_type="stock_batch",
        resource_id=normalized_batch_id,
        user=current_user,
        details={"tag_numbers": updated_tags, "whole_batch": payload.whole_batch, "reason": "completed_before_module"},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {
        "batch_id": normalized_batch_id,
        "excluded": payload.excluded,
        "tag_numbers": updated_tags,
        "updated_count": len(updated_tags),
    }
@router.post("/candidates")
async def get_hallmark_candidates(
    payload: HallmarkCandidateRequest,
    _: dict = Depends(require_stock_view),
):
    items = await database.db.stock_items.find(_candidate_query(payload)).sort("tag_number", 1).to_list(501)
    if len(items) > 500:
        raise HTTPException(status_code=422, detail="Narrow the selection; one dispatch can contain at most 500 products")
    return _candidate_response(items, payload.batch_ids)
@router.get("")
async def list_hallmark_dispatches(
    status: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    _: dict = Depends(require_stock_view),
):
    query = {"deleted_at": None}
    if status:
        query["status"] = status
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
    huid_assigned_tags = set(payload.include_huid_assigned_tag_numbers)
    assignments = payload.assignments or [{"centre": payload.centre, "tag_numbers": payload.tag_numbers}]
    centre_by_tag = {}
    centres = []
    for assignment in assignments:
        centre = assignment.centre if hasattr(assignment, "centre") else assignment["centre"]
        tag_numbers = assignment.tag_numbers if hasattr(assignment, "tag_numbers") else assignment["tag_numbers"]
        centre_data = centre.model_dump() if hasattr(centre, "model_dump") else dict(centre)
        if centre_data not in centres:
            centres.append(centre_data)
        centre_by_tag.update({int(tag): centre_data for tag in tag_numbers})

    async def create_transaction(session):
        items = []
        for tag_number in payload.tag_numbers:
            item = await database.db.stock_items.find_one({"tag_number": tag_number}, session=session)
            if not item:
                raise HTTPException(status_code=404, detail=f"Stock tag {tag_number} was not found")
            if (item.get("batch_id") or "UNBATCHED") not in payload.batch_ids:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is no longer in the selected batches")
            reason = _candidate_reason(item)
            if reason:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} cannot be dispatched ({reason.replace('_', ' ')})")
            if item.get("hallmark_state") == "stamped_no_huid" and tag_number not in stamped_tags:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is stamped without HUID and requires explicit inclusion")
            snapshot = _candidate_snapshot(item)
            if snapshot["dispatch_purpose"] == "existing_huid_print" and tag_number not in huid_assigned_tags:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} already has HUID and requires explicit inclusion")
            if not snapshot["tag_verified"] and not payload.allow_unverified_tags:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is not attached and RFID-tallied. Confirm the warning to continue.")
            items.append((item, {**snapshot, "centre": centre_by_tag[tag_number]}))

        if selected_tags != {snapshot["tag_number"] for _, snapshot in items}:
            raise HTTPException(status_code=409, detail="Selected dispatch tags changed. Reload the candidate list.")

        dispatch_id = str(uuid.uuid4())
        dispatch_number = await _next_dispatch_number(session, payload.dispatch_date)
        now = get_ist_now_isoformat()
        snapshots = [{
            **snapshot,
            "previous_status": item.get("status") or "in_stock",
            "return_status": "pending",
            "returned_huids": [],
        } for item, snapshot in items]
        document = {
            "id": dispatch_id,
            "dispatch_number": dispatch_number,
            "dispatch_date": payload.dispatch_date.isoformat(),
            "status": "dispatched" if payload.send_now else "draft",
            "centre": centres[0],
            "centres": centres,
            "batch_ids": payload.batch_ids,
            "reference": payload.reference,
            "notes": payload.notes,
            "allow_unverified_tags": payload.allow_unverified_tags,
            "items": snapshots,
            "returns": [],
            "created_at": now,
            "created_by": current_user.get("username"),
            "created_by_id": current_user.get("id"),
            "updated_at": now,
        }
        await database.db.hallmark_dispatches.insert_one(document, session=session)
        if not payload.send_now:
            return document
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
                        "centre": snapshot["centre"],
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
        action="hallmark_dispatch_create" if payload.send_now else "hallmark_dispatch_draft_create",
        resource_type="hallmark_dispatch",
        resource_id=document["id"],
        user=current_user,
        details={"dispatch_number": document["dispatch_number"], "tag_numbers": payload.tag_numbers, "batch_ids": payload.batch_ids, "centre_codes": [centre["code"] for centre in centres]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return sanitize_doc(document)


async def _draft_items_from_payload(payload: HallmarkDispatchCreate, session) -> tuple[list[dict], list[dict]]:
    centre_by_tag = {}
    centres = []
    assignments = payload.assignments or [{"centre": payload.centre, "tag_numbers": payload.tag_numbers}]
    for assignment in assignments:
        centre = assignment.centre if hasattr(assignment, "centre") else assignment["centre"]
        tags = assignment.tag_numbers if hasattr(assignment, "tag_numbers") else assignment["tag_numbers"]
        centre_data = centre.model_dump() if hasattr(centre, "model_dump") else dict(centre)
        if centre_data not in centres:
            centres.append(centre_data)
        centre_by_tag.update({int(tag): centre_data for tag in tags})

    stamped_tags = set(payload.include_stamped_tag_numbers)
    huid_tags = set(payload.include_huid_assigned_tag_numbers)
    snapshots = []
    for tag_number in payload.tag_numbers:
        item = await database.db.stock_items.find_one({"tag_number": tag_number}, session=session)
        if not item:
            raise HTTPException(status_code=404, detail=f"Stock tag {tag_number} was not found")
        if (item.get("batch_id") or "UNBATCHED") not in payload.batch_ids:
            raise HTTPException(status_code=409, detail=f"Tag {tag_number} is no longer in the selected batches")
        reason = _candidate_reason(item)
        if reason:
            raise HTTPException(status_code=409, detail=f"Tag {tag_number} cannot be added ({reason.replace('_', ' ')})")
        snapshot = _candidate_snapshot(item)
        if item.get("hallmark_state") == "stamped_no_huid" and tag_number not in stamped_tags:
            raise HTTPException(status_code=409, detail=f"Tag {tag_number} requires explicit inclusion")
        if snapshot["dispatch_purpose"] == "existing_huid_print" and tag_number not in huid_tags:
            raise HTTPException(status_code=409, detail=f"Tag {tag_number} already has HUID and requires explicit inclusion")
        if not snapshot["tag_verified"] and not payload.allow_unverified_tags:
            raise HTTPException(status_code=409, detail=f"Tag {tag_number} is not attached and RFID-tallied. Confirm the warning to continue.")
        snapshots.append({
            **snapshot,
            "centre": centre_by_tag[tag_number],
            "previous_status": item.get("status") or "in_stock",
            "return_status": "pending",
            "returned_huids": [],
        })
    return snapshots, centres
@router.put("/{dispatch_id}")
async def update_hallmark_dispatch_draft(
    dispatch_id: str,
    payload: HallmarkDispatchCreate,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    if payload.dispatch_date > get_ist_now().date():
        raise HTTPException(status_code=422, detail="Dispatch date cannot be in the future")

    async def update_transaction(session):
        dispatch = await _load_dispatch(dispatch_id, session=session)
        if dispatch.get("status") != "draft":
            raise HTTPException(status_code=409, detail="Only a draft dispatch can be edited")
        snapshots, centres = await _draft_items_from_payload(payload, session)
        now = get_ist_now_isoformat()
        changes = {
            "dispatch_date": payload.dispatch_date.isoformat(),
            "centre": centres[0],
            "centres": centres,
            "batch_ids": payload.batch_ids,
            "reference": payload.reference,
            "notes": payload.notes,
            "allow_unverified_tags": payload.allow_unverified_tags,
            "items": snapshots,
            "updated_at": now,
            "updated_by": current_user.get("username"),
        }
        result = await database.db.hallmark_dispatches.update_one(
            {"id": dispatch["id"], "status": "draft", "updated_at": dispatch.get("updated_at")},
            {"$set": changes},
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail="This draft changed while it was being saved. Reload and try again.")
        return {**dispatch, **changes}

    async with await database.client.start_session() as session:
        updated = await session.with_transaction(update_transaction)
    await create_audit_log(
        action="hallmark_dispatch_draft_update",
        resource_type="hallmark_dispatch",
        resource_id=updated["id"],
        user=current_user,
        details={"dispatch_number": updated["dispatch_number"], "tag_numbers": payload.tag_numbers},
        ip_address=request.client.host if request.client else "unknown",
    )
    return sanitize_doc(updated)
@router.post("/{dispatch_id}/send")
async def send_hallmark_dispatch(
    dispatch_id: str,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    async def send_transaction(session):
        dispatch = await _load_dispatch(dispatch_id, session=session)
        if dispatch.get("status") != "draft":
            raise HTTPException(status_code=409, detail="Only a draft dispatch can be sent")
        saved_items = dispatch.get("items") or []
        if not saved_items:
            raise HTTPException(status_code=409, detail="Add at least one product before sending")
        now = get_ist_now_isoformat()
        refreshed_items = []
        for saved in saved_items:
            tag_number = int(saved["tag_number"])
            stock = await database.db.stock_items.find_one({"tag_number": tag_number}, session=session)
            if not stock:
                raise HTTPException(status_code=404, detail=f"Stock tag {tag_number} was not found")
            reason = _candidate_reason(stock)
            if reason:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} cannot be sent ({reason.replace('_', ' ')})")
            snapshot = _candidate_snapshot(stock)
            if not snapshot["tag_verified"] and not dispatch.get("allow_unverified_tags"):
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} is not attached and RFID-tallied. Edit the draft to confirm the warning.")
            refreshed = {
                **snapshot,
                "centre": saved["centre"],
                "previous_status": stock.get("status") or "in_stock",
                "return_status": "pending",
                "returned_huids": [],
            }
            result = await database.db.stock_items.update_one(
                {
                    "tag_number": tag_number,
                    "status": stock.get("status"),
                    "deleted_at": None,
                    "$or": [
                        {"active_hallmark_dispatch_id": {"$exists": False}},
                        {"active_hallmark_dispatch_id": None},
                    ],
                },
                {
                    "$set": {
                        "status": "sent_for_hallmarking",
                        "active_hallmark_dispatch_id": dispatch["id"],
                        "last_hallmark_dispatch_id": dispatch["id"],
                        "hallmark_dispatched_at": now,
                        "last_modified": now,
                        "modified_by": current_user.get("username"),
                    },
                    "$push": {"hallmark_dispatch_history": {
                        "dispatch_id": dispatch["id"],
                        "dispatch_number": dispatch["dispatch_number"],
                        "centre": saved["centre"],
                        "dispatched_at": now,
                        "status": "dispatched",
                    }},
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} changed while sending. Reload and try again.")
            refreshed_items.append(refreshed)
        changes = {
            "items": refreshed_items,
            "status": "dispatched",
            "sent_at": now,
            "sent_by": current_user.get("username"),
            "updated_at": now,
        }
        result = await database.db.hallmark_dispatches.update_one(
            {"id": dispatch["id"], "status": "draft", "updated_at": dispatch.get("updated_at")},
            {"$set": changes},
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail="This draft changed while it was being sent. Reload and try again.")
        return {**dispatch, **changes}

    try:
        async with await database.client.start_session() as session:
            updated = await session.with_transaction(send_transaction)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A product was claimed by another dispatch. Reload and try again.") from exc
    await create_audit_log(
        action="hallmark_dispatch_send",
        resource_type="hallmark_dispatch",
        resource_id=updated["id"],
        user=current_user,
        details={"dispatch_number": updated["dispatch_number"], "tag_numbers": [item["tag_number"] for item in updated["items"]]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return sanitize_doc(updated)
@router.get("/{dispatch_id}")
async def get_hallmark_dispatch(dispatch_id: str, _: dict = Depends(require_stock_view)):
    return sanitize_doc(await _load_dispatch(dispatch_id))
@router.delete("/{dispatch_id}")
async def delete_hallmark_dispatch(
    dispatch_id: str,
    request: Request,
    current_user: dict = Depends(require_stock_edit),
):
    async def delete_transaction(session):
        dispatch = await _load_dispatch(dispatch_id, session=session)
        if dispatch.get("status") == "draft":
            result = await database.db.hallmark_dispatches.delete_one(
                {"id": dispatch["id"], "status": "draft", "updated_at": dispatch.get("updated_at")},
                session=session,
            )
            if result.deleted_count != 1:
                raise HTTPException(status_code=409, detail="This draft changed while deleting. Reload and try again.")
            return dispatch
        if dispatch.get("status") != "dispatched" or any(
            item.get("return_status") == "returned" for item in (dispatch.get("items") or [])
        ):
            raise HTTPException(status_code=409, detail="Only an untouched dispatch can be deleted")
        now = get_ist_now_isoformat()
        for item in dispatch.get("items") or []:
            tag_number = int(item["tag_number"])
            previous_status = item.get("previous_status") or "in_stock"
            result = await database.db.stock_items.update_one(
                {
                    "tag_number": tag_number,
                    "active_hallmark_dispatch_id": dispatch["id"],
                    "status": "sent_for_hallmarking",
                    "deleted_at": None,
                },
                {
                    "$set": {
                        "status": previous_status,
                        "last_modified": now,
                        "modified_by": current_user.get("username"),
                    },
                    "$unset": {"active_hallmark_dispatch_id": "", "hallmark_dispatched_at": ""},
                    "$push": {"hallmark_dispatch_history": {
                        "dispatch_id": dispatch["id"],
                        "dispatch_number": dispatch["dispatch_number"],
                        "deleted_at": now,
                        "deleted_by": current_user.get("username"),
                        "status": "dispatch_deleted",
                    }},
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(status_code=409, detail=f"Tag {tag_number} changed while deleting. Reload and try again.")
        result = await database.db.hallmark_dispatches.delete_one(
            {"id": dispatch["id"], "status": "dispatched", "updated_at": dispatch.get("updated_at")},
            session=session,
        )
        if result.deleted_count != 1:
            raise HTTPException(status_code=409, detail="This dispatch changed while deleting. Reload and try again.")
        return dispatch

    async with await database.client.start_session() as session:
        deleted = await session.with_transaction(delete_transaction)
    await create_audit_log(
        action="hallmark_dispatch_delete",
        resource_type="hallmark_dispatch",
        resource_id=deleted["id"],
        user=current_user,
        details={"dispatch_number": deleted["dispatch_number"], "tag_numbers": [item["tag_number"] for item in deleted.get("items") or []]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"message": f"Dispatch {deleted['dispatch_number']} deleted"}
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
        _validate_return_rows(payload, {
            tag: max(
                1,
                int(item.get("piece_count") or 1),
                len(item.get("existing_huids") or []),
            )
            for tag, item in pending.items()
        }, {
            tag for tag, item in pending.items()
            if item.get("dispatch_purpose") == "existing_huid_print"
        })

        fresh_codes = []
        for returned_item in payload.items:
            dispatch_item = pending.get(returned_item.tag_number) or {}
            if dispatch_item.get("dispatch_purpose") == "existing_huid_print":
                expected_codes = {
                    str(piece.get("huid") or "").strip().upper()
                    for piece in (dispatch_item.get("existing_huids") or [])
                    if str(piece.get("huid") or "").strip()
                }
                submitted_codes = {piece.huid for piece in returned_item.pieces}
                if submitted_codes != expected_codes:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Tag {returned_item.tag_number} must return with its imported HUID codes unchanged",
                    )
            else:
                fresh_codes.extend(piece.huid for piece in returned_item.pieces)

        if fresh_codes:
            legacy_huid_pattern = rf"(^|,\s*)({'|'.join(re.escape(code) for code in fresh_codes)})(\s*,|$)"
            existing_stock = await database.db.stock_items.find_one({
                "deleted_at": None,
                "$or": [
                    {"huids.huid": {"$in": fresh_codes}},
                    {"huid": {"$regex": legacy_huid_pattern, "$options": "i"}},
                ],
            }, session=session)
            if existing_stock:
                raise HTTPException(status_code=409, detail=f"HUID already exists on stock tag {existing_stock.get('tag_number')}")
            existing_manager = await database.db.huid_entries.find_one({
                "huid": {"$in": fresh_codes},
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
            is_existing_huid_return = dispatch_item.get("dispatch_purpose") == "existing_huid_print"
            original_huids_by_code = {
                str(piece.get("huid") or "").strip().upper(): piece
                for piece in (dispatch_item.get("existing_huids") or [])
                if str(piece.get("huid") or "").strip()
            }
            for piece in returned_item.pieces:
                original_piece = original_huids_by_code.get(piece.huid) if is_existing_huid_return else None
                original_weight = original_piece.get("weight_grams") if original_piece else None
                preserved_weight = (
                    original_weight
                    if original_weight not in (None, "") and float(original_weight) > 0
                    else piece.weight_grams
                )
                assigned_centre_code = (dispatch_item.get("centre") or {}).get("code")
                centre_code = (
                    assigned_centre_code
                    if is_existing_huid_return
                    else piece.centre or assigned_centre_code
                ) or (dispatch.get("centre") or {}).get("code") or "OTHER"
                row = {
                    "huid": piece.huid,
                    "weight_grams": round(float(preserved_weight), 3),
                    "issue_date": piece.issue_date.isoformat(),
                    "centre": centre_code,
                    "category": piece.category,
                    "bis_july2026": piece.issue_date >= date(2026, 7, 1),
                }
                normalized.append(row)
                returned_categories.append(piece.category)
                if not is_existing_huid_return:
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
                        "status": dispatch_item.get("previous_status") or "in_stock",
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


@router.post("/{dispatch_id}/returns/precheck")
async def precheck_hallmark_return(
    dispatch_id: str,
    payload: HallmarkReturnRequest,
    current_user: dict = Depends(require_stock_edit),
):
    """F10: warn-only BIS check of return HUIDs before accepting a dispatch
    return. Freshly hallmarked codes may not be in BIS yet, so not-found is
    a warning, never a blocker. Results are cached in huid_verifications."""
    import asyncio

    from app.services.bis_huid_service import (
        BULK_SPACING_SECONDS,
        BisHuidError,
        bis_huid_service,
        compare_with_local,
    )

    await _load_dispatch(dispatch_id)
    seen = set()
    checks = []
    for returned_item in payload.items:
        for piece in returned_item.pieces:
            code = piece.huid
            if code in seen:
                continue
            seen.add(code)
            if len(seen) > 25:
                break
            if len(checks):
                await asyncio.sleep(BULK_SPACING_SECONDS)
            local = piece.model_dump()
            local["issue_date"] = str(piece.issue_date)
            try:
                result = await bis_huid_service.verify(code)
            except (BisHuidError, ValueError) as exc:
                checks.append({"huid": code, "tag_number": returned_item.tag_number,
                               "ok": False, "error": str(exc)})
                continue
            bis = result.get("bis") or {}
            mismatches = compare_with_local(bis, local) if result.get("found") else []
            checks.append({
                "huid": code,
                "tag_number": returned_item.tag_number,
                "ok": True,
                "found": bool(result.get("found")),
                "bis_status": bis.get("bis_status") or "",
                "bis_weight_grams": bis.get("weight_grams"),
                "bis_touch": bis.get("touch"),
                "mismatches": mismatches,
                "warning": None if result.get("found") else "Not in BIS yet (fresh codes can lag; recheck later)",
            })
    return {"checks": checks, "checked": len(checks)}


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