"""
HUID Entry Management API Routes
CRUD operations for BIS hallmark HUID tracking + live BIS verification
"""
import asyncio
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app import database
from app.models.huid import HUIDEntry, HUIDEntryCreate, HUIDEntryUpdate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import (
    require_billing_create,
    require_huid_access,
    require_huid_or_stock_create,
    require_role,
    require_stock_create,
    require_stock_view,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.huid_categories import (
    merge_huid_categories,
    normalize_huid_category,
    register_huid_categories,
)
from app.services.bis_huid_service import (
    ALERT_STATUSES,
    BULK_MAX,
    BULK_SPACING_SECONDS,
    VERIFY_CACHE_SECONDS,
    BisHuidError,
    bis_huid_service,
    compare_with_local,
    is_valid_huid,
    normalize_huid,
    parse_bis_centre,
)

from slowapi import Limiter
from slowapi.util import get_remote_address

def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter()


def _build_huid_query(
    *,
    purity: Optional[str] = None,
    category: Optional[str] = None,
    centre: Optional[str] = None,
    search: Optional[str] = None,
    weight_grams: Optional[float] = None,
    weight_operator: Optional[str] = None,
) -> dict:
    """Build the shared HUID Manager query used by flat and grouped results."""
    query: dict = {"deleted_at": None}

    if purity:
        query["purity"] = purity

    normalized_category = normalize_huid_category(category)
    if normalized_category:
        words = [re.escape(word) for word in normalized_category.split(" ")]
        category_pattern = r"\s+".join(words)
        query["category"] = {
            "$regex": rf"^\s*{category_pattern}\s*$",
            "$options": "i",
        }

    if centre:
        query["centre"] = centre

    if search:
        escaped = re.escape(search.upper())
        query["huid"] = {"$regex": escaped, "$options": "i"}

    if weight_grams is not None and weight_operator:
        if weight_operator == "lt":
            query["weight_grams"] = {"$lt": weight_grams}
        elif weight_operator == "gt":
            query["weight_grams"] = {"$gt": weight_grams}
        else:
            query["weight_grams"] = {
                "$gt": weight_grams - 0.001,
                "$lt": weight_grams + 0.001,
            }

    return query


def _normalized_category_key_expression() -> dict:
    """Mongo expression matching the category catalog's case/space semantics."""
    words = {
        "$filter": {
            "input": {
                "$split": [
                    {"$trim": {"input": {"$ifNull": ["$category", ""]}}},
                    " ",
                ]
            },
            "as": "word",
            "cond": {"$ne": ["$$word", ""]},
        }
    }
    collapsed = {
        "$reduce": {
            "input": words,
            "initialValue": "",
            "in": {
                "$concat": [
                    "$$value",
                    {"$cond": [{"$eq": ["$$value", ""]}, "", " "]},
                    "$$this",
                ]
            },
        }
    }
    return {"$toLower": collapsed}


@router.get("")
async def list_huid_entries(
    request: Request,
    page: int = 1,
    page_size: int = 20,
    purity: Optional[str] = None,
    category: Optional[str] = None,
    centre: Optional[str] = None,
    search: Optional[str] = None,
    weight_grams: Optional[float] = Query(None, ge=0),
    weight_operator: Optional[str] = Query(None, pattern="^(lt|eq|gt)$"),
    sort_by: str = Query("issue_date", pattern="^(issue_date|created_at|huid|purity|category|weight_grams)$"),
    sort_order: int = Query(-1, ge=-1, le=1),
    current_user: dict = Depends(require_huid_access),
):
    """List HUID entries with pagination and optional filters."""
    query = _build_huid_query(
        purity=purity,
        category=category,
        centre=centre,
        search=search,
        weight_grams=weight_grams,
        weight_operator=weight_operator,
    )

    result = await paginate_results(
        collection=database.db.huid_entries,
        query=query,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        sort_order=1 if sort_order == 1 else -1,
        allowed_sort_fields=["issue_date", "created_at", "huid", "purity", "category", "weight_grams"],
    )

    entries = [sanitize_doc(e) for e in result["items"]]
    await _attach_verifications(entries)

    return {
        "entries": entries,
        "total": result["total"],
        "page": result["page"],
        "page_size": result["page_size"],
        "total_pages": result["total_pages"],
    }


@router.get("/groups")
async def list_huid_entry_groups(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(8, ge=1, le=20),
    purity: Optional[str] = None,
    category: Optional[str] = None,
    centre: Optional[str] = None,
    search: Optional[str] = None,
    weight_grams: Optional[float] = Query(None, ge=0),
    weight_operator: Optional[str] = Query(None, pattern="^(lt|eq|gt)$"),
    sort_by: str = Query("weight_grams", pattern="^(issue_date|weight_grams)$"),
    sort_order: int = Query(1, ge=-1, le=1),
    current_user: dict = Depends(require_huid_access),
):
    """Return whole filtered HUID groups without splitting a group across pages."""
    query = _build_huid_query(
        purity=purity,
        category=category,
        centre=centre,
        search=search,
        weight_grams=weight_grams,
        weight_operator=weight_operator,
    )
    direction = 1 if sort_order == 1 else -1
    member_sort = {sort_by: direction, "huid": 1}
    if sort_by == "weight_grams" and direction == 1:
        group_sort = {"min_weight": 1, "_id.category": 1, "_id.purity": 1, "_id.centre": 1}
    elif sort_by == "weight_grams":
        group_sort = {"max_weight": -1, "_id.category": 1, "_id.purity": 1, "_id.centre": 1}
    else:
        group_sort = {"newest_issue_date": direction, "_id.category": 1, "_id.purity": 1, "_id.centre": 1}

    pipeline = [
        {"$match": query},
        {"$set": {"_group_category_key": _normalized_category_key_expression()}},
        {"$sort": member_sort},
        {
            "$group": {
                "_id": {
                    "category": "$_group_category_key",
                    "purity": {"$ifNull": ["$purity", ""]},
                    "centre": {"$ifNull": ["$centre", ""]},
                },
                "category": {"$first": "$category"},
                "count": {"$sum": 1},
                "min_weight": {"$min": "$weight_grams"},
                "max_weight": {"$max": "$weight_grams"},
                "oldest_issue_date": {"$min": "$issue_date"},
                "newest_issue_date": {"$max": "$issue_date"},
                "entries": {
                    "$push": {
                        "id": "$id",
                        "huid": "$huid",
                        "weight_grams": "$weight_grams",
                        "purity": "$purity",
                        "category": "$category",
                        "centre": "$centre",
                        "issue_date": "$issue_date",
                        "notes": "$notes",
                        "created_at": "$created_at",
                    }
                },
            }
        },
        {"$sort": group_sort},
        {
            "$facet": {
                "metadata": [
                    {
                        "$group": {
                            "_id": None,
                            "total": {"$sum": "$count"},
                            "total_groups": {"$sum": 1},
                        }
                    }
                ],
                "groups": [
                    {"$skip": (page - 1) * page_size},
                    {"$limit": page_size},
                ],
            }
        },
    ]

    aggregated = await database.db.huid_entries.aggregate(pipeline).to_list(length=1)
    payload = aggregated[0] if aggregated else {"metadata": [], "groups": []}
    metadata = payload.get("metadata") or []
    total = int(metadata[0].get("total", 0)) if metadata else 0
    total_groups = int(metadata[0].get("total_groups", 0)) if metadata else 0
    total_pages = (total_groups + page_size - 1) // page_size

    groups = []
    for raw_group in payload.get("groups") or []:
        group_id = raw_group.get("_id") or {}
        category_name = normalize_huid_category(raw_group.get("category")) or "Uncategorised"
        purity_value = str(group_id.get("purity") or "")
        centre_value = str(group_id.get("centre") or "") or None
        groups.append({
            "key": json.dumps(
                [group_id.get("category") or "", purity_value, centre_value or ""],
                separators=(",", ":"),
            ),
            "category": category_name,
            "purity": purity_value,
            "centre": centre_value,
            "count": int(raw_group.get("count") or 0),
            "min_weight": raw_group.get("min_weight"),
            "max_weight": raw_group.get("max_weight"),
            "oldest_issue_date": raw_group.get("oldest_issue_date"),
            "newest_issue_date": raw_group.get("newest_issue_date"),
            "entries": [sanitize_doc(entry) for entry in raw_group.get("entries") or []],
        })

    return {
        "groups": groups,
        "total": total,
        "total_groups": total_groups,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.get("/categories")
async def list_categories(
    current_user: dict = Depends(require_huid_access),
):
    """Return shared HUID category suggestions, including older HUID records."""
    catalog_categories, legacy_categories = await asyncio.gather(
        database.db.huid_categories.distinct("category"),
        database.db.huid_entries.distinct("category", {"deleted_at": None}),
    )
    return merge_huid_categories(catalog_categories, legacy_categories)


@router.get("/check/{huid}")
async def check_huid_exists(
    huid: str,
    current_user: dict = Depends(require_huid_access),
):
    """Check if a HUID already exists among non-deleted entries. Used for real-time duplicate detection."""
    normalized = huid.upper()
    existing = await database.db.huid_entries.find_one(
        {"huid": normalized, "deleted_at": None},
        {"_id": 0, "id": 1},
    )
    return {"exists": existing is not None, "huid": normalized}


@router.post("", status_code=201)
async def create_huid_entry(
    request: Request,
    entry: HUIDEntryCreate,
    current_user: dict = Depends(require_huid_access),
):
    """Create a new HUID entry. Returns 409 if HUID already exists among non-deleted entries."""
    existing = await database.db.huid_entries.find_one(
        {"huid": entry.huid, "deleted_at": None}
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"HUID {entry.huid} already exists")

    doc = {
        "id": str(uuid.uuid4()),
        **entry.dict(),
        "created_by": current_user.get("username"),
        "created_by_name": current_user.get("full_name"),
        "created_at": get_ist_now_isoformat(),
        "updated_at": None,
        "updated_by": None,
        "deleted_at": None,
        "deleted_by": None,
    }

    await database.db.huid_entries.insert_one(doc)
    await register_huid_categories(
        database.db.huid_categories,
        [entry.category],
        current_user,
    )

    await create_audit_log(
        action="create",
        resource_type="huid_entry",
        resource_id=doc["id"],
        user=current_user,
        details={
            "huid": entry.huid,
            "purity": entry.purity,
            "weight_grams": entry.weight_grams,
        },
    )

    return sanitize_doc(doc)


@router.put("/{entry_id}")
async def update_huid_entry(
    entry_id: str,
    updates: HUIDEntryUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Update a HUID entry (admin only). HUID field is immutable."""
    existing = await database.db.huid_entries.find_one(
        {"id": entry_id, "deleted_at": None}
    )
    if not existing:
        raise HTTPException(status_code=404, detail="HUID entry not found")

    set_fields = updates.dict(exclude_none=True)
    set_fields["updated_at"] = get_ist_now_isoformat()
    set_fields["updated_by"] = current_user.get("username")

    updated = await database.db.huid_entries.find_one_and_update(
        {"id": entry_id, "deleted_at": None},
        {"$set": set_fields},
        return_document=True,
    )
    if "category" in set_fields:
        await register_huid_categories(
            database.db.huid_categories,
            [set_fields["category"]],
            current_user,
        )

    await create_audit_log(
        action="update",
        resource_type="huid_entry",
        resource_id=entry_id,
        user=current_user,
        details=set_fields,
    )

    return sanitize_doc(updated)


@router.delete("/{entry_id}")
async def delete_huid_entry(
    entry_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Soft-delete a HUID entry (admin only)."""
    existing = await database.db.huid_entries.find_one(
        {"id": entry_id, "deleted_at": None}
    )
    if not existing:
        raise HTTPException(status_code=404, detail="HUID entry not found")

    await database.db.huid_entries.update_one(
        {"id": entry_id},
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username"),
        }},
    )

    await create_audit_log(
        action="delete",
        resource_type="huid_entry",
        resource_id=entry_id,
        user=current_user,
        details={"huid": existing.get("huid")},
    )

    return {"message": "HUID entry deleted"}


# ═══════════════════════ Live BIS verification (F2/F4-F9) ═══════════════════════


class HuidBulkVerifyRequest(BaseModel):
    huids: Optional[List[str]] = Field(None, max_length=100)


def _verification_summary(doc: Optional[dict]) -> Optional[dict]:
    """Compact per-row badge payload; never leaks the raw BIS blob or paths."""
    if not doc:
        return None
    return {
        "found": bool(doc.get("found")),
        "checked_at": doc.get("checked_at"),
        "mismatches": doc.get("mismatches") or [],
        "bis_status": doc.get("bis_status") or "",
        "has_images": bool(doc.get("has_images")),
        "alert": str(doc.get("bis_status") or "").strip().lower() in ALERT_STATUSES,
    }


async def _attach_verifications(entries: list) -> None:
    """Join the latest BIS verification onto HUID ledger rows (read-only)."""
    codes = [e.get("huid") for e in entries if e.get("huid")]
    if not codes:
        return
    docs = await database.db.huid_verifications.find(
        {"huid": {"$in": codes}}
    ).to_list(length=len(codes))
    by_huid = {d.get("huid"): d for d in docs}
    for entry in entries:
        entry["verification"] = _verification_summary(by_huid.get(entry.get("huid")))


async def _store_verification(huid: str, result: dict, local: Optional[dict], user: dict) -> dict:
    """Upsert one verification doc per HUID. New collection only; existing
    collections are never mutated by verification."""
    bis = result.get("bis") or {}
    mismatches = compare_with_local(bis, local) if (result.get("found") and local) else []
    doc = {
        "huid": huid,
        "found": bool(result.get("found")),
        "bis": bis or None,
        "raw": result.get("raw"),
        "mismatches": mismatches,
        "bis_status": bis.get("bis_status") or "",
        "has_images": bool(bis.get("has_images")),
        "checked_at": get_ist_now_isoformat(),
        "checked_at_epoch": datetime.now(timezone.utc).timestamp(),
        "checked_by": user.get("username"),
    }
    await database.db.huid_verifications.update_one(
        {"huid": huid}, {"$set": doc}, upsert=True
    )
    return doc


async def _cached_verification(huid: str) -> Optional[dict]:
    doc = await database.db.huid_verifications.find_one({"huid": huid})
    if not doc:
        return None
    age = datetime.now(timezone.utc).timestamp() - float(doc.get("checked_at_epoch") or 0)
    return doc if age < VERIFY_CACHE_SECONDS else None


async def _verify_and_store(huid: str, user: dict, *, force: bool = False, local: Optional[dict] = None) -> dict:
    """Shared verify path: cache -> BIS -> store -> audit. Returns the doc."""
    if not force:
        cached = await _cached_verification(huid)
        if cached is not None:
            # Re-derive the centre alias so docs cached before an alias-mapping
            # change (e.g. PADMANI -> VAB) serve the current rule, no BIS call.
            cached_bis = cached.get("bis") or {}
            if cached.get("found") and cached_bis.get("ahc_name"):
                mapped_centre = parse_bis_centre(cached_bis["ahc_name"])
                if mapped_centre and mapped_centre != cached_bis.get("centre"):
                    cached_bis["centre"] = mapped_centre
                    await database.db.huid_verifications.update_one(
                        {"huid": huid}, {"$set": {"bis.centre": mapped_centre}}
                    )
            # Re-evaluate mismatches against the current local row for free.
            if cached.get("found") and local:
                fresh_mismatches = compare_with_local(cached.get("bis") or {}, local)
                if fresh_mismatches != (cached.get("mismatches") or []):
                    await database.db.huid_verifications.update_one(
                        {"huid": huid}, {"$set": {"mismatches": fresh_mismatches}}
                    )
                    cached["mismatches"] = fresh_mismatches
            cached["cached"] = True
            return cached

    if local is None:
        local = await database.db.huid_entries.find_one({"huid": huid, "deleted_at": None})
    try:
        result = await bis_huid_service.verify(huid)
    except BisHuidError as exc:
        raise HTTPException(status_code=502, detail=f"BIS verification failed: {exc}")

    doc = await _store_verification(huid, result, local, user)
    await create_audit_log(
        action="verify",
        resource_type="huid_entry",
        resource_id=huid,
        user=user,
        details={
            "huid": huid,
            "found": doc["found"],
            "bis_status": doc["bis_status"],
            "mismatch_fields": [m["field"] for m in doc["mismatches"]],
        },
    )
    doc["cached"] = False
    return doc


@router.post("/verify-bulk")
async def verify_huid_bulk(
    request: Request,
    payload: HuidBulkVerifyRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """F6: verify up to 25 HUIDs per call, spaced to respect BIS rate limits.
    With no explicit list, picks the oldest-unverified ledger entries."""
    codes = [normalize_huid(c) for c in (payload.huids or [])]
    codes = [c for c in codes if is_valid_huid(c)]
    if not codes:
        entries = await database.db.huid_entries.find(
            {"deleted_at": None}, {"huid": 1}
        ).to_list(length=2000)
        verified = await database.db.huid_verifications.distinct(
            "huid", {"checked_at_epoch": {"$gt": datetime.now(timezone.utc).timestamp() - VERIFY_CACHE_SECONDS}}
        )
        verified_set = set(verified)
        codes = [e["huid"] for e in entries if e.get("huid") not in verified_set]
    codes = list(dict.fromkeys(codes))[:BULK_MAX]

    results = []
    for index, code in enumerate(codes):
        if index:
            await asyncio.sleep(BULK_SPACING_SECONDS)
        try:
            doc = await _verify_and_store(code, current_user)
            results.append({"huid": code, "ok": True, **_verification_summary(doc)})
        except HTTPException as exc:
            results.append({"huid": code, "ok": False, "error": str(exc.detail)})
    return {"results": results, "requested": len(codes)}


@router.get("/alerts")
async def list_huid_alerts(
    current_user: dict = Depends(require_huid_access),
):
    """F8: HUIDs whose BIS status says Sold/Melted/Damaged. Cross-references
    live stock so buy-back of an already-sold/melted piece gets flagged."""
    docs = await database.db.huid_verifications.find(
        {"found": True, "bis_status": {"$regex": "^(Sold|Melted|Damaged|Melted/Damaged)$", "$options": "i"}}
    ).to_list(length=500)
    alerts = []
    for doc in docs:
        huid = doc.get("huid")
        stock = await database.db.stock_items.find_one(
            {"huids.huid": huid},
            {"_id": 0, "tag_number": 1, "item_name": 1, "status": 1},
        )
        entry = await database.db.huid_entries.find_one(
            {"huid": huid, "deleted_at": None}, {"_id": 0, "id": 1, "category": 1}
        )
        alerts.append({
            "huid": huid,
            "bis_status": doc.get("bis_status"),
            "checked_at": doc.get("checked_at"),
            "product": (doc.get("bis") or {}).get("product"),
            "stock": sanitize_doc(stock) if stock else None,
            "entry": sanitize_doc(entry) if entry else None,
        })
    return {"alerts": alerts, "count": len(alerts)}


@router.get("/verifications")
async def list_verifications(
    huids: str = Query(..., description="Comma-separated HUID codes, max 100"),
    current_user: dict = Depends(require_huid_access),
):
    """F4/F7: batch-read verification badges for ledger/stock views."""
    codes = [normalize_huid(c) for c in huids.split(",") if is_valid_huid(c)][:100]
    if not codes:
        return {"verifications": {}}
    docs = await database.db.huid_verifications.find({"huid": {"$in": codes}}).to_list(length=len(codes))
    return {"verifications": {d["huid"]: _verification_summary(d) for d in docs}}


@router.post("/verify-stock/{tag_number}")
async def verify_stock_huids(
    tag_number: int,
    request: Request,
    force: bool = Query(False),
    current_user: dict = Depends(require_stock_view),
):
    """F7: verify every per-piece HUID on a stock tag against BIS.
    Read-only for stock_items; results land in huid_verifications."""
    item = await database.db.stock_items.find_one({"tag_number": tag_number})
    if not item:
        raise HTTPException(status_code=404, detail=f"Stock item not found: tag {tag_number}")
    pieces = [p for p in (item.get("huids") or []) if str(p.get("huid") or "").strip()]
    if not pieces:
        raise HTTPException(status_code=422, detail="This stock item has no recorded HUIDs")

    results = []
    for index, piece in enumerate(pieces):
        code = normalize_huid(piece.get("huid"))
        if index:
            await asyncio.sleep(BULK_SPACING_SECONDS)
        try:
            doc = await _verify_and_store(code, current_user, force=force, local=piece)
            results.append({
                "huid": code,
                "ok": True,
                "piece_weight_grams": piece.get("weight_grams"),
                **_verification_summary(doc),
                "bis": doc.get("bis"),
            })
        except HTTPException as exc:
            results.append({"huid": code, "ok": False, "error": str(exc.detail)})
    return {
        "tag_number": tag_number,
        "item_name": item.get("item_name"),
        "stock_status": item.get("status"),
        "pieces": results,
    }


@router.get("/image/{huid}")
async def get_huid_image(
    huid: str,
    kind: str = Query("huid", pattern="^(huid|article|article2)$"),
    current_user: dict = Depends(require_huid_or_stock_create),
):
    """F9: stream a BIS article image using the server-side bearer token.
    The path comes only from the stored BIS record (no user-supplied URLs)."""
    code = normalize_huid(huid)
    doc = await database.db.huid_verifications.find_one({"huid": code, "found": True})
    if not doc:
        raise HTTPException(status_code=404, detail="Verify this HUID first")
    key = "huidurl" if kind == "huid" else kind
    path = ((doc.get("bis") or {}).get("image_paths") or {}).get(key)
    if not path or not path.startswith("/"):
        raise HTTPException(status_code=404, detail="BIS has no image for this article")
    try:
        content, content_type = await bis_huid_service.fetch_image(path)
    except BisHuidError as exc:
        raise HTTPException(status_code=502, detail=f"BIS image fetch failed: {exc}")
    return Response(
        content=content,
        media_type=content_type,
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.get("/stock-entry/verifications")
async def stock_entry_list_verifications(
    huids: str = Query(..., description="Comma-separated HUID codes, max 20"),
    current_user: dict = Depends(require_stock_create),
):
    """Stored BIS details for stock-entry staff (single add, batch, import).
    Read-only: returns the full stored verification doc (BIS record included),
    never triggers a BIS call. Powers the details info icon."""
    codes = [normalize_huid(c) for c in huids.split(",") if is_valid_huid(c)][:20]
    if not codes:
        return {"verifications": {}}
    docs = await database.db.huid_verifications.find({"huid": {"$in": codes}}).to_list(length=len(codes))
    verifications = {}
    for doc in docs:
        verifications[doc["huid"]] = {
            **_verification_summary(doc),
            "bis": doc.get("bis"),
            "cached": True,
        }
    return {"verifications": verifications}


@router.get("/pos/verifications")
async def pos_list_verifications(
    huids: str = Query(..., description="Comma-separated HUID codes, max 100"),
    current_user: dict = Depends(require_billing_create),
):
    """POS badge read for billing staff (no HUID module needed). Read-only;
    returns stored summaries only, never triggers a BIS call."""
    codes = [normalize_huid(c) for c in huids.split(",") if is_valid_huid(c)][:100]
    if not codes:
        return {"verifications": {}}
    docs = await database.db.huid_verifications.find({"huid": {"$in": codes}}).to_list(length=len(codes))
    return {"verifications": {d["huid"]: _verification_summary(d) for d in docs}}


class PosHuidCheckRequest(BaseModel):
    huids: List[str] = Field(..., min_length=1, max_length=10)


@router.post("/pos/check")
async def pos_check_huids(
    payload: PosHuidCheckRequest,
    current_user: dict = Depends(require_billing_create),
):
    """POS BIS check for billing staff: up to 10 codes per call, 24h cache,
    spaced live lookups. Warn-only by design; the bill is never blocked here.
    Mismatches are evaluated against the stock piece when one carries the code."""
    codes = []
    for raw in payload.huids:
        code = normalize_huid(raw)
        if not is_valid_huid(code):
            raise HTTPException(status_code=422, detail=f"Invalid HUID: {raw}")
        if code not in codes:
            codes.append(code)
    results = {}
    for index, code in enumerate(codes):
        local = None
        item = await database.db.stock_items.find_one({"huids.huid": code})
        if not item:
            # Legacy stock keeps codes only in the comma-joined summary field
            # (e.g. a pendant set stored as "AB12CD,EF34GH" without huids[]).
            item = await database.db.stock_items.find_one(
                {"huid": {"$regex": re.escape(code), "$options": "i"}}
            )
        if item:
            local = next((p for p in (item.get("huids") or [])
                          if normalize_huid(p.get("huid")) == code), None)
        if index:
            await asyncio.sleep(BULK_SPACING_SECONDS)
        try:
            doc = await _verify_and_store(code, current_user, local=local)
            results[code] = {
                "ok": True,
                **_verification_summary(doc),
                "bis": doc.get("bis"),
                "cached": bool(doc.get("cached")),
            }
        except HTTPException as exc:
            results[code] = {"ok": False, "error": str(exc.detail)}
        except BisHuidError as exc:
            results[code] = {"ok": False, "error": f"BIS verification failed: {exc}"}
    return {"results": results}


class StockEntryPiece(BaseModel):
    """One piece as typed in stock entry (single add, batch, import review).
    Everything except the code is optional; used only for mismatch comparison."""
    huid: str
    weight_grams: Optional[float] = None
    purity: Optional[str] = None
    issue_date: Optional[str] = None
    centre: Optional[str] = None


class StockEntryHuidCheckRequest(BaseModel):
    pieces: List[StockEntryPiece] = Field(..., min_length=1, max_length=20)


@router.post("/stock-entry/check")
async def stock_entry_check_huids(
    payload: StockEntryHuidCheckRequest,
    force: bool = Query(False, description="Bypass the 24h fresh-cache"),
    current_user: dict = Depends(require_stock_create),
):
    """BIS check for stock-entry staff: single add, batch entry and old-stock
    import review. Up to 20 pieces per call, 24h cache, spaced live lookups.
    Results auto-save into huid_verifications (with audit) via _verify_and_store;
    stock_items and huid_entries are never touched. Warn-only: entry is never
    blocked here. Mismatches are evaluated against the typed piece fields."""
    codes: list = []
    locals_by_code: dict = {}
    for piece in payload.pieces:
        code = normalize_huid(piece.huid)
        if not is_valid_huid(code):
            raise HTTPException(status_code=422, detail=f"Invalid HUID: {piece.huid}")
        if code not in locals_by_code:
            codes.append(code)
            locals_by_code[code] = piece.model_dump()
    results = {}
    for index, code in enumerate(codes):
        if index:
            await asyncio.sleep(BULK_SPACING_SECONDS)
        try:
            doc = await _verify_and_store(code, current_user, force=force, local=locals_by_code[code])
            results[code] = {
                "ok": True,
                **_verification_summary(doc),
                "bis": doc.get("bis"),
                "cached": bool(doc.get("cached")),
            }
        except HTTPException as exc:
            results[code] = {"ok": False, "error": str(exc.detail)}
        except BisHuidError as exc:
            results[code] = {"ok": False, "error": f"BIS verification failed: {exc}"}
    return {"results": results}


@router.post("/verify/{huid}")
async def verify_huid(
    huid: str,
    request: Request,
    force: bool = Query(False, description="Bypass the 24h fresh-cache"),
    current_user: dict = Depends(require_huid_access),
):
    """F2: live BIS verification of one HUID. Cached for 24h unless forced."""
    code = normalize_huid(huid)
    if not is_valid_huid(code):
        raise HTTPException(status_code=422, detail="HUID must be 6 alphanumeric characters")
    doc = await _verify_and_store(code, current_user, force=force)
    return {
        "huid": code,
        **_verification_summary(doc),
        "bis": doc.get("bis"),
        "cached": bool(doc.get("cached")),
    }
