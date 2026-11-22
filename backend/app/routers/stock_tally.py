"""Persistent, append-only RFID stock tally API."""

import re
import uuid
import hashlib
import json
from collections import defaultdict
from typing import Optional

from bson import BSON
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError
from pymongo.read_concern import ReadConcern

from app import database
from app.dependencies import require_inventory_read, require_inventory_write
from app.models.stock_tally import (
    StockTallyCategoriesResponse,
    StockTallyCreateRequest,
    StockTallyDetail,
    StockTallyListResponse,
    StockTallyMutationResponse,
    StockTallyScanBatchRequest,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat




router = APIRouter(prefix="/stock-tallies", tags=["Stock Tallies"])

# Whole-shop tally is a physical presence check, not a sale-eligibility check.
# Pending-hallmark pieces are still in the shop until they are dispatched. States that
# are known to be off-site (hallmark dispatch, approval, sold, melted) remain excluded.
PHYSICALLY_EXPECTED_STATUSES = (
    "pending_hallmark",
    "in_stock",
    "reserved",
    "returned",
    "damaged",
)
ELIGIBILITY_RULE = (
    "Frozen at creation from non-deleted, non-invoiced, RFID-bound stock in statuses "
    "pending_hallmark, in_stock, reserved, returned, or damaged. Single-location "
    "tallies use the selected recorded location. "
    "Whole-shop tallies have no location filter and exclude workflow-required tags until "
    "they are physically attached and verified."
)
MAX_SCAN_BATCHES = 100
MAX_EXPECTED_ITEMS = 5000
MAX_ERP_TAG_NUMBER = 2**63 - 1
MAX_TALLY_DOCUMENT_BYTES = 12 * 1024 * 1024
BLOCKING_COMPLETION_REASONS = frozenset({
    "rfid_changed_after_snapshot",
    "rfid_not_attached",
    "rfid_not_bound",
})
RESOLVABLE_SCAN_REASONS = frozenset({"tid_mismatch", "tid_missing"})
NEW_STOCK_TAG_NUMBER_START = 14000
MAX_RFID_TAG_NUMBER = 99_999_999
RFID_EPC_PREFIX = "4E4A"
RFID_EPC_LENGTH = 12
LEGACY_EPC_LENGTHS = (12, 24)


def _decoded_tag_number_for_api(epc: str) -> Optional[int]:
    value = int(epc[4:]) if epc.startswith(RFID_EPC_PREFIX) else int(epc, 16)
    return value if value <= MAX_ERP_TAG_NUMBER else None


def _tag_number_to_epc(tag_number: int) -> str:
    if tag_number < 0 or tag_number > MAX_RFID_TAG_NUMBER:
        raise ValueError("Tag number must be between 0 and 99,999,999 for RFID")
    if tag_number >= NEW_STOCK_TAG_NUMBER_START:
        return f"{RFID_EPC_PREFIX}{tag_number:08d}"
    return format(tag_number, "012X")


def _normalize_epc(value: str) -> str:
    normalized = re.sub(r"\s+", "", str(value)).upper()
    if len(normalized) not in LEGACY_EPC_LENGTHS or not re.fullmatch(r"[0-9A-F]+", normalized):
        raise ValueError("EPC must contain 12 or 24 hexadecimal characters")
    if len(normalized) == 24:
        # Readers can return a 12-character EPC right- or left-padded to 24 characters.
        if normalized[12:] == "0" * 12 and normalized[:4] == RFID_EPC_PREFIX:
            normalized = normalized[:12]
        elif normalized[:12] == "0" * 12 and normalized[12:16] == RFID_EPC_PREFIX:
            normalized = normalized[12:]
    if normalized.startswith(RFID_EPC_PREFIX) and (
        len(normalized) != RFID_EPC_LENGTH or not normalized[4:].isdigit()
    ):
        raise ValueError("NJ EPC must contain an eight-digit decimal tag number")
    return normalized


def _normalize_tid(value: object) -> str:
    normalized = re.sub(r"\s+", "", str(value or "")).upper()
    if normalized and not re.fullmatch(r"[0-9A-F]+", normalized):
        raise ValueError("TID must contain hexadecimal characters only")
    if len(normalized) % 2:
        raise ValueError("TID must contain complete bytes")
    return normalized


def _payload_hash(value: dict) -> str:
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _bson_size(value: dict) -> int:
    return len(BSON.encode(value))


def _stock_query(location_scope: str, categories: Optional[list[str]] = None) -> dict:
    query = {
        "deleted_at": None,
        "invoice_id": None,
        "status": {"$in": list(PHYSICALLY_EXPECTED_STATUSES)},
        "rfid_epc": {"$type": "string", "$ne": ""},
        "rfid_tid": {"$type": "string", "$ne": ""},
    }
    if location_scope == "all":
        # Legacy stock predates the explicit attachment workflow. It remains eligible
        # when both RFID identifiers exist. New workflow-managed stock must have passed
        # the physical attach-and-verify step before entering a whole-shop tally.
        query["$or"] = [
            {
                "tag_workflow_state": "attached_tallied",
                "tag_verified_at": {"$type": "string", "$ne": ""},
            },
            {"tag_workflow_required": {"$ne": True}},
        ]
    else:
        # Preserve the original per-location eligibility contract.
        query["location"] = location_scope
    if categories:
        # Optional category scope narrows the snapshot without relaxing eligibility.
        query["category"] = {
            "$in": [
                re.compile(f"^{re.escape(category)}$", re.IGNORECASE)
                for category in categories
            ]
        }
    return query


async def _load_snapshot_stock_items(
    location_scope: str, categories: Optional[list[str]] = None
) -> list[dict]:
    query = _stock_query(location_scope, categories)
    projection = {
        "_id": 0,
        "tag_number": 1,
        "item_name": 1,
        "category": 1,
        "metal": 1,
        "purity": 1,
        "location": 1,
        "status": 1,
        "shelf": 1,
        "huid": 1,
        "image_urls": 1,
        "thumbnail_url": 1,
        "rfid_epc": 1,
        "rfid_tid": 1,
        "tag_workflow_required": 1,
        "tag_workflow_state": 1,
        "tag_verified_at": 1,
    }

    async def collect(*, session=None) -> list[dict]:
        cursor = database.db.stock_items.find(
            query,
            projection,
            session=session,
        ).limit(MAX_EXPECTED_ITEMS + 1)
        return [item async for item in cursor]

    if database.client is None:
        return await collect()

    try:
        async with await database.client.start_session() as session:
            async with session.start_transaction(read_concern=ReadConcern("snapshot")):
                return await collect(session=session)
    except PyMongoError as exc:
        raise HTTPException(
            status_code=503,
            detail="Stock tally requires MongoDB replica-set snapshot support",
        ) from exc


def _snapshot_item(item: dict) -> dict:
    tag_number = int(item["tag_number"])
    raw_image_urls = item.get("image_urls")
    image_urls = raw_image_urls if isinstance(raw_image_urls, (list, tuple)) else []
    thumbnail_url = str(item.get("thumbnail_url") or "").strip()
    return {
        "tag_number": tag_number,
        "expected_epc": _normalize_epc(item["rfid_epc"]),
        "item_name": str(item.get("item_name") or "")[:160],
        "category": str(item.get("category") or "")[:80],
        "metal": str(item.get("metal") or "Unknown")[:20],
        "purity": str(item.get("purity") or "Unknown")[:20],
        "location": str(item.get("location") or "other"),
        "status": str(item.get("status") or ""),
        "shelf": str(item["shelf"])[:100] if item.get("shelf") is not None else None,
        "huid": str(item["huid"])[:100] if item.get("huid") is not None else None,
        "image_urls": [
            normalized_url[:1000]
            for url in image_urls[:10]
            if (normalized_url := str(url).strip())
        ],
        "thumbnail_url": thumbnail_url[:1000] or None,
        "rfid_encoded": bool(item.get("rfid_epc")),
        # Kept in the frozen server-side snapshot for anti-clone tally checks.
        # The response model deliberately does not expose it to clients.
        "expected_tid": _normalize_tid(item.get("rfid_tid")) or None,
    }


def _normalize_batch(epcs: list[str]) -> tuple[list[str], list[dict]]:
    reads = []
    invalid = []
    for raw_epc in epcs:
        try:
            reads.append(_normalize_epc(raw_epc))
        except ValueError as exc:
            invalid.append({"epc": str(raw_epc)[:128], "reason": str(exc)})
    return reads, invalid


def _breakdown(expected_items: list[dict], scanned_epcs: set[str], field: str) -> list[dict]:
    grouped = defaultdict(lambda: {"expected": 0, "scanned": 0})
    for item in expected_items:
        value = str(item.get(field) or "Unknown")
        grouped[value]["expected"] += 1
        if item["expected_epc"] in scanned_epcs:
            grouped[value]["scanned"] += 1
    return [
        {
            "value": value,
            "expected": values["expected"],
            "scanned": values["scanned"],
            "missing": values["expected"] - values["scanned"],
        }
        for value, values in sorted(grouped.items())
    ]


def build_tally_detail(document: dict) -> dict:
    """Derive the complete report from the frozen snapshot and persisted raw batches."""
    expected_items = document.get("expected_snapshot", [])
    expected_by_epc = {item["expected_epc"]: item for item in expected_items}
    seen_epcs = set()
    scanned_epcs = set()
    unexpected_by_epc = {}
    duplicate_epcs = []
    invalid_reads = []
    duplicate_count = 0

    for batch in document.get("scan_batches", []):
        invalid_reads.extend(batch.get("invalid", []))
        accepted_epcs = set(batch.get("accepted_reads", batch.get("reads", [])))
        for unexpected in batch.get("unexpected", []):
            unexpected_by_epc[unexpected["epc"]] = unexpected
        for epc in batch.get("reads", []):
            if epc in seen_epcs:
                duplicate_count += 1
                if epc not in duplicate_epcs:
                    duplicate_epcs.append(epc)
            else:
                seen_epcs.add(epc)
            if epc in accepted_epcs and epc in expected_by_epc:
                scanned_epcs.add(epc)
                prior_unexpected = unexpected_by_epc.get(epc)
                if prior_unexpected and prior_unexpected.get("reason") in RESOLVABLE_SCAN_REASONS:
                    unexpected_by_epc.pop(epc, None)
            elif epc not in expected_by_epc:
                unexpected_by_epc.setdefault(epc, {
                    "epc": epc,
                    "decoded_tag_number": _decoded_tag_number_for_api(epc),
                    "reason": "not_in_frozen_snapshot",
                })

    scanned_items = [item for item in expected_items if item["expected_epc"] in scanned_epcs]
    missing_items = [item for item in expected_items if item["expected_epc"] not in scanned_epcs]
    counts = {
        "expected": len(expected_items),
        "scanned": len(scanned_items),
        "missing": len(missing_items),
        "unexpected": len(unexpected_by_epc),
        "duplicate": duplicate_count,
        "invalid": len(invalid_reads),
    }
    return {
        "id": document["id"],
        "name": document["name"],
        "location_scope": document["location_scope"],
        "categories": document.get("categories"),
        "status": document["status"],
        "eligibility_rule": document["eligibility_rule"],
        "notes": document.get("notes"),
        "expected_snapshot": expected_items,
        "scanned_items": scanned_items,
        "missing_items": missing_items,
        "unexpected_reads": list(unexpected_by_epc.values()),
        "invalid_reads": invalid_reads,
        "duplicate_epcs": duplicate_epcs,
        "counts": counts,
        "breakdown": {
            "metal": _breakdown(expected_items, scanned_epcs, "metal"),
            "category": _breakdown(expected_items, scanned_epcs, "category"),
            "purity": _breakdown(expected_items, scanned_epcs, "purity"),
            "location": _breakdown(expected_items, scanned_epcs, "location"),
        },
        "scan_batch_count": len(document.get("scan_batches", [])),
        "created_at": document["created_at"],
        "created_by": document["created_by"],
        "last_scanned_at": document.get("last_scanned_at"),
        "completed_at": document.get("completed_at"),
        "completed_by": document.get("completed_by"),
    }


def _summary(document: dict) -> dict:
    if document.get("summary_counts"):
        return {
            "id": document["id"],
            "name": document["name"],
            "location_scope": document["location_scope"],
            "categories": document.get("categories"),
            "status": document["status"],
            "counts": document["summary_counts"],
            "scan_batch_count": document.get("scan_batch_count", 0),
            "created_at": document["created_at"],
            "created_by": document["created_by"],
            "completed_at": document.get("completed_at"),
        }
    detail = build_tally_detail(document)
    return {key: detail[key] for key in (
        "id", "name", "location_scope", "categories", "status", "counts", "scan_batch_count",
        "created_at", "created_by", "completed_at",
    )}


def _blocking_completion_reasons(report: dict) -> list[str]:
    return sorted({
        read.get("reason")
        for read in report.get("unexpected_reads", [])
        if read.get("reason") in BLOCKING_COMPLETION_REASONS
    })
@router.post("", response_model=StockTallyMutationResponse, status_code=201)
async def create_stock_tally(
    payload: StockTallyCreateRequest,
    request: Request,
    current_user: dict = Depends(require_inventory_write),
):
    create_hash_payload = {
        "name": payload.name.strip(),
        "location_scope": payload.location_scope,
        "notes": payload.notes,
    }
    if payload.categories is not None:
        # Old idempotency keys hashed name/location_scope/notes only; adding the key
        # only for category-scoped tallies keeps whole-shop replays hash-identical.
        create_hash_payload["categories"] = payload.categories
    create_hash = _payload_hash(create_hash_payload)
    existing = await database.db.stock_tallies.find_one({
        "created_by_id": current_user["id"],
        "idempotency_key": payload.idempotency_key,
    })
    if existing:
        if existing.get("idempotency_payload_hash") != create_hash:
            raise HTTPException(
                status_code=409,
                detail="Idempotency key was reused with different tally details",
            )
        return {"session": build_tally_detail(existing), "idempotent_replay": True}

    stock_items = await _load_snapshot_stock_items(payload.location_scope, payload.categories)
    if len(stock_items) > MAX_EXPECTED_ITEMS:
        raise HTTPException(
            status_code=409,
            detail=f"Tally scope exceeds the {MAX_EXPECTED_ITEMS}-item safety limit",
        )
    try:
        snapshot = sorted((_snapshot_item(item) for item in stock_items), key=lambda item: item["tag_number"])
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=409, detail=f"Eligible stock contains an invalid tag number: {exc}") from exc
    if len({item["expected_epc"] for item in snapshot}) != len(snapshot):
        raise HTTPException(
            status_code=409,
            detail="Eligible stock contains duplicate tag numbers; tally was not created",
        )
    if not snapshot and payload.categories is not None:
        requested = ", ".join(f"'{category}'" for category in payload.categories)
        raise HTTPException(
            status_code=409,
            detail=f"No eligible RFID-tagged stock in categories {requested}",
        )

    now = get_ist_now_isoformat()
    document = {
        "id": str(uuid.uuid4()),
        "name": payload.name.strip(),
        "location_scope": payload.location_scope,
        "categories": payload.categories,
        "status": "active",
        "eligibility_rule": ELIGIBILITY_RULE,
        "notes": payload.notes,
        "idempotency_key": payload.idempotency_key,
        "idempotency_payload_hash": create_hash,
        "created_by_id": current_user["id"],
        "created_by": current_user["username"],
        "created_at": now,
        "expected_snapshot": snapshot,
        "scan_batch_ids": [],
        "scan_batches": [],
        "scan_batch_count": 0,
        "last_scanned_at": None,
        "completed_at": None,
        "completed_by": None,
        "summary_counts": {
            "expected": len(snapshot),
            "scanned": 0,
            "missing": len(snapshot),
            "unexpected": 0,
            "duplicate": 0,
            "invalid": 0,
        },
    }
    document["bson_bytes_estimate"] = _bson_size(document)
    if document["bson_bytes_estimate"] > MAX_TALLY_DOCUMENT_BYTES:
        raise HTTPException(
            status_code=409,
            detail="Tally snapshot exceeds the safe MongoDB document budget",
        )
    try:
        await database.db.stock_tallies.insert_one(dict(document))
    except DuplicateKeyError:
        existing = await database.db.stock_tallies.find_one({
            "created_by_id": current_user["id"],
            "idempotency_key": payload.idempotency_key,
        })
        if existing:
            if existing.get("idempotency_payload_hash") != create_hash:
                raise HTTPException(
                    status_code=409,
                    detail="Idempotency key was reused with different tally details",
                )
            return {"session": build_tally_detail(existing), "idempotent_replay": True}
        raise HTTPException(status_code=409, detail="Stock tally was created concurrently")

    await create_audit_log(
        action="stock_tally_create",
        resource_type="stock_tally",
        resource_id=document["id"],
        user=current_user,
        details={
            "location_scope": payload.location_scope,
            "categories": payload.categories,
            "expected_count": len(snapshot),
            "eligibility_rule": ELIGIBILITY_RULE,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"session": build_tally_detail(document), "idempotent_replay": False}
@router.get("", response_model=StockTallyListResponse)
async def list_stock_tallies(
    status: Optional[str] = Query(None, pattern="^(active|completed)$"),
    location_scope: Optional[str] = Query(
        None, pattern="^(showroom|vault|karigar|other|all)$"
    ),
    category: Optional[str] = Query(None, max_length=80),
    limit: int = Query(100, ge=1, le=200),
    current_user: dict = Depends(require_inventory_read),
):
    del current_user
    query = {}
    if status:
        query["status"] = status
    if location_scope:
        query["location_scope"] = location_scope
    if category is not None and category.strip():
        query["categories"] = {
            "$elemMatch": {
                "$regex": f"^{re.escape(category.strip())}$",
                "$options": "i",
            }
        }
    total = await database.db.stock_tallies.count_documents(query)
    cursor = database.db.stock_tallies.find(
        query,
        {
            "_id": 0,
            "id": 1,
            "name": 1,
            "location_scope": 1,
            "categories": 1,
            "status": 1,
            "summary_counts": 1,
            "scan_batch_count": 1,
            "created_at": 1,
            "created_by": 1,
            "completed_at": 1,
        },
    ).sort("created_at", -1).limit(limit)
    documents = [document async for document in cursor]
    return {"items": [_summary(document) for document in documents], "total": total}
@router.get("/categories", response_model=StockTallyCategoriesResponse)
async def list_stock_tally_categories(
    current_user: dict = Depends(require_inventory_read),
):
    """Tally-eligible stock counts per category, for the category picker.

    Declared before the /{tally_id} routes so FastAPI does not treat
    "categories" as a tally id.
    """
    del current_user
    pipeline = [
        {"$match": _stock_query("all")},
        {"$group": {"_id": "$category", "expected": {"$sum": 1}}},
    ]
    rows = [
        {"category": str(row.get("_id") or "Unknown"), "expected": int(row["expected"])}
        async for row in database.db.stock_items.aggregate(pipeline)
    ]
    rows.sort(key=lambda row: row["category"].casefold())
    return {"items": rows}
@router.get("/{tally_id}", response_model=StockTallyDetail)
async def get_stock_tally(
    tally_id: str,
    current_user: dict = Depends(require_inventory_read),
):
    del current_user
    document = await database.db.stock_tallies.find_one({"id": tally_id})
    if not document:
        raise HTTPException(status_code=404, detail="Stock tally not found")
    return build_tally_detail(document)
@router.post("/{tally_id}/resume", response_model=StockTallyDetail)
async def resume_stock_tally(
    tally_id: str,
    current_user: dict = Depends(require_inventory_read),
):
    """Return the persisted active session so a scanner can continue it."""
    del current_user
    document = await database.db.stock_tallies.find_one({"id": tally_id})
    if not document:
        raise HTTPException(status_code=404, detail="Stock tally not found")
    if document.get("status") != "active":
        raise HTTPException(status_code=409, detail="Completed stock tallies cannot be resumed")
    return build_tally_detail(document)
@router.post("/{tally_id}/scans", response_model=StockTallyMutationResponse)
async def append_stock_tally_scan(
    tally_id: str,
    payload: StockTallyScanBatchRequest,
    request: Request,
    current_user: dict = Depends(require_inventory_write),
):
    reads, invalid = _normalize_batch(payload.epcs)
    unique_reads = set(reads)
    document_before = await database.db.stock_tallies.find_one({"id": tally_id})
    if not document_before:
        raise HTTPException(status_code=404, detail="Stock tally not found")
    if document_before.get("status") != "active":
        raise HTTPException(status_code=409, detail="Completed stock tallies cannot accept scans")

    expected_epcs = {
        item["expected_epc"] for item in document_before.get("expected_snapshot", [])
    }
    expected_by_epc = {
        item["expected_epc"]: item for item in document_before.get("expected_snapshot", [])
    }
    normalized_tids_by_epc: dict[str, list[str]] = {}

    def record_tid(raw_epc: str, raw_tid: object) -> None:
        try:
            epc = _normalize_epc(raw_epc)
        except ValueError:
            return
        if epc not in unique_reads:
            return
        try:
            tid = _normalize_tid(raw_tid)[:256]
        except ValueError:
            tid = ""
        tids = normalized_tids_by_epc.setdefault(epc, [])
        if tid not in tids:
            tids.append(tid)

    for raw_epc, raw_tid in payload.tid_by_epc.items():
        record_tid(raw_epc, raw_tid)
    for raw_epc, raw_tids in payload.tids_by_epc.items():
        for raw_tid in raw_tids:
            record_tid(raw_epc, raw_tid)

    normalized_tids = {
        epc: next((tid for tid in tids if tid), "")
        for epc, tids in normalized_tids_by_epc.items()
    }

    unexpected_epcs = sorted(unique_reads - expected_epcs)
    decoded_tags = [
        tag_number
        for epc in unique_reads
        if (tag_number := _decoded_tag_number_for_api(epc)) is not None
    ]
    stock_by_tag = {}
    if decoded_tags:
        cursor = database.db.stock_items.find(
            {"tag_number": {"$in": decoded_tags}},
            {
                "_id": 0,
                "tag_number": 1,
                "status": 1,
                "location": 1,
                "category": 1,
                "deleted_at": 1,
                "invoice_id": 1,
                "rfid_epc": 1,
                "rfid_tid": 1,
                "tag_workflow_required": 1,
                "tag_workflow_state": 1,
                "tag_verified_at": 1,
            },
        )
        stock_by_tag = {item["tag_number"]: item async for item in cursor}

    unexpected = []
    for epc in unexpected_epcs:
        tag_number = _decoded_tag_number_for_api(epc)
        item = stock_by_tag.get(tag_number)
        reason = "not_in_frozen_snapshot"
        if not item:
            reason = (
                "outside_erp_tag_range"
                if tag_number is None
                else "stock_item_not_found"
            )
        elif item.get("deleted_at"):
            reason = "stock_item_deleted"
        elif item.get("invoice_id"):
            reason = "stock_item_invoiced"
        elif item.get("status") not in PHYSICALLY_EXPECTED_STATUSES:
            reason = "wrong_status"
        elif (
            document_before["location_scope"] != "all"
            and item.get("location") != document_before["location_scope"]
        ):
            reason = "wrong_location"
        elif (
            document_before.get("categories")
            and str(item.get("category") or "").strip().casefold()
            not in {
                str(category).strip().casefold()
                for category in document_before["categories"]
            }
        ):
            reason = "wrong_category"
        elif (
            item.get("tag_workflow_required") is True
            and (
                item.get("tag_workflow_state") != "attached_tallied"
                or not item.get("tag_verified_at")
            )
        ):
            reason = "rfid_not_attached"
        unexpected_row = {
            "epc": epc,
            "decoded_tag_number": tag_number,
            "reason": reason,
        }
        if reason == "wrong_status" and item:
            unexpected_row["status"] = str(item.get("status") or "")
        unexpected.append(unexpected_row)

    accepted_epcs = set()
    for epc in sorted(unique_reads & expected_epcs):
        tag_number = _decoded_tag_number_for_api(epc)
        expected_tid = _normalize_tid(expected_by_epc[epc].get("expected_tid"))
        scanned_tids = set(normalized_tids_by_epc.get(epc, []))
        current_item = stock_by_tag.get(tag_number)
        current_epc = ""
        if current_item and current_item.get("rfid_epc"):
            try:
                current_epc = _normalize_epc(current_item["rfid_epc"])
            except ValueError:
                current_epc = ""
        try:
            current_tid = _normalize_tid(
                current_item.get("rfid_tid") if current_item else None
            )
        except ValueError:
            current_tid = ""
        current_workflow_incomplete = bool(current_item) and (
            current_item.get("tag_workflow_required") is True
            and (
                current_item.get("tag_workflow_state") != "attached_tallied"
                or not current_item.get("tag_verified_at")
            )
        )
        current_attachment_valid = bool(
            current_item
            and current_epc
            and current_tid
            and not current_workflow_incomplete
        )
        current_identity_changed = current_attachment_valid and (
            current_epc != epc or current_tid != expected_tid
        )
        scan_matches_current = (
            current_attachment_valid
            and current_epc == epc
            and current_tid in scanned_tids
        )

        if not expected_tid:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "rfid_not_bound",
            })
        elif not scanned_tids or "" in scanned_tids:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "tid_missing",
            })
        elif current_workflow_incomplete:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "rfid_not_attached",
            })
        elif current_identity_changed and (
            expected_tid in scanned_tids or scan_matches_current
        ):
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "rfid_changed_after_snapshot",
            })
        elif scanned_tids != {expected_tid}:
            unexpected.append({
                "epc": epc,
                "decoded_tag_number": tag_number,
                "reason": "tid_mismatch",
            })
        else:
            accepted_epcs.add(epc)

    now = get_ist_now_isoformat()
    batch_hash_payload = {
        "reads": reads,
        "invalid": invalid,
        "tid_by_epc": normalized_tids,
    }
    if any(len(tids) > 1 for tids in normalized_tids_by_epc.values()):
        batch_hash_payload["tids_by_epc"] = normalized_tids_by_epc
    batch_hash = _payload_hash(batch_hash_payload)
    batch = {
        "batch_id": payload.batch_id,
        "payload_hash": batch_hash,
        "reads": reads,
        "accepted_reads": [epc for epc in reads if epc in accepted_epcs],
        "invalid": invalid,
        "unexpected": unexpected,
        "tid_by_epc": normalized_tids,
        "tids_by_epc": normalized_tids_by_epc,
        "scanned_at": now,
        "scanned_by_id": current_user["id"],
        "scanned_by": current_user["username"],
    }
    batch_bson_bytes = _bson_size({"batch": batch})
    document = await database.db.stock_tallies.find_one_and_update(
        {
            "id": tally_id,
            "status": "active",
            "scan_batch_ids": {"$ne": payload.batch_id},
            "scan_batch_count": {"$lt": MAX_SCAN_BATCHES},
            "bson_bytes_estimate": {
                "$lte": MAX_TALLY_DOCUMENT_BYTES - batch_bson_bytes,
            },
        },
        {
            "$push": {"scan_batches": batch},
            "$addToSet": {"scan_batch_ids": payload.batch_id},
            "$inc": {
                "scan_batch_count": 1,
                "bson_bytes_estimate": batch_bson_bytes,
            },
            "$set": {"last_scanned_at": now},
        },
        return_document=ReturnDocument.AFTER,
    )
    if not document:
        existing = await database.db.stock_tallies.find_one({"id": tally_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Stock tally not found")
        if payload.batch_id in existing.get("scan_batch_ids", []):
            prior = next(
                (
                    row
                    for row in existing.get("scan_batches", [])
                    if row.get("batch_id") == payload.batch_id
                ),
                None,
            )
            if not prior or prior.get("payload_hash") != batch_hash:
                raise HTTPException(
                    status_code=409,
                    detail="Batch ID was reused with different scan data",
                )
            replay_report = build_tally_detail(existing)
            await database.db.stock_tallies.update_one(
                {
                    "id": tally_id,
                    "scan_batch_count": replay_report["scan_batch_count"],
                },
                {"$set": {"summary_counts": replay_report["counts"]}},
            )
            return {"session": replay_report, "idempotent_replay": True}
        if existing.get("status") == "active" and existing.get("scan_batch_count", 0) >= MAX_SCAN_BATCHES:
            raise HTTPException(status_code=409, detail="Stock tally scan batch limit reached; complete this tally")
        if (
            existing.get("status") == "active"
            and existing.get("bson_bytes_estimate", 0) + batch_bson_bytes
            > MAX_TALLY_DOCUMENT_BYTES
        ):
            raise HTTPException(
                status_code=409,
                detail="Stock tally storage budget reached; complete this tally",
            )
        raise HTTPException(status_code=409, detail="Completed stock tallies cannot accept scans")

    report = build_tally_detail(document)
    await database.db.stock_tallies.update_one(
        {"id": tally_id, "scan_batch_count": report["scan_batch_count"]},
        {"$set": {"summary_counts": report["counts"]}},
    )
    await create_audit_log(
        action="stock_tally_scan",
        resource_type="stock_tally",
        resource_id=tally_id,
        user=current_user,
        details={
            "batch_id": payload.batch_id,
            "read_count": len(reads),
            "invalid_count": len(invalid),
            "counts": report["counts"],
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"session": report, "idempotent_replay": False}
@router.post("/{tally_id}/complete", response_model=StockTallyMutationResponse)
async def complete_stock_tally(
    tally_id: str,
    request: Request,
    current_user: dict = Depends(require_inventory_write),
):
    existing = await database.db.stock_tallies.find_one({"id": tally_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Stock tally not found")
    if existing.get("status") != "active":
        return {"session": build_tally_detail(existing), "idempotent_replay": True}

    report_before = build_tally_detail(existing)
    if _blocking_completion_reasons(report_before):
        raise HTTPException(
            status_code=409,
            detail=(
                "Tally has unresolved RFID exceptions. Resolve Attach & Verify "
                "issues or start a fresh tally before completion."
            ),
        )

    now = get_ist_now_isoformat()
    document = await database.db.stock_tallies.find_one_and_update(
        {
            "id": tally_id,
            "status": "active",
            "scan_batch_count": existing.get(
                "scan_batch_count", len(existing.get("scan_batches", []))
            ),
        },
        {"$set": {
            "status": "completed",
            "completed_at": now,
            "completed_by": current_user["username"],
            "completed_by_id": current_user["id"],
        }},
        return_document=ReturnDocument.AFTER,
    )
    if not document:
        latest = await database.db.stock_tallies.find_one({"id": tally_id})
        if not latest:
            raise HTTPException(status_code=404, detail="Stock tally not found")
        if latest.get("status") != "active":
            return {"session": build_tally_detail(latest), "idempotent_replay": True}
        raise HTTPException(
            status_code=409,
            detail="Tally changed while completing. Review the latest scan results and try again.",
        )

    report = build_tally_detail(document)
    await create_audit_log(
        action="stock_tally_complete",
        resource_type="stock_tally",
        resource_id=tally_id,
        user=current_user,
        details={"counts": report["counts"], "location_scope": document["location_scope"]},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"session": report, "idempotent_replay": False}
@router.get("/{tally_id}/report", response_model=StockTallyDetail)
async def get_stock_tally_report(
    tally_id: str,
    current_user: dict = Depends(require_inventory_read),
):
    """Return the persisted tally result, including missing and breakdown rows."""
    del current_user
    document = await database.db.stock_tallies.find_one({"id": tally_id})
    if not document:
        raise HTTPException(status_code=404, detail="Stock tally not found")
    return build_tally_detail(document)