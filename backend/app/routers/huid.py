"""
HUID Entry Management API Routes
CRUD operations for BIS hallmark HUID tracking
"""
import asyncio
import json
import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.models.huid import HUIDEntry, HUIDEntryCreate, HUIDEntryUpdate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import require_huid_access, require_role
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.huid_categories import (
    merge_huid_categories,
    normalize_huid_category,
    register_huid_categories,
)

from slowapi import Limiter
from slowapi.util import get_remote_address

def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)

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
@limiter.limit("120/minute")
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

    return {
        "entries": [sanitize_doc(e) for e in result["items"]],
        "total": result["total"],
        "page": result["page"],
        "page_size": result["page_size"],
        "total_pages": result["total_pages"],
    }


@router.get("/groups")
@limiter.limit("120/minute")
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
@limiter.limit("30/minute")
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
