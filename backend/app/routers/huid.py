"""
HUID Entry Management API Routes
CRUD operations for BIS hallmark HUID tracking
"""
import asyncio
import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.models.huid import HUIDEntry, HUIDEntryCreate, HUIDEntryUpdate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import get_current_user, require_role
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.huid_categories import merge_huid_categories, register_huid_categories

from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)

router = APIRouter()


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
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """List HUID entries with pagination and optional filters."""
    query: dict = {"deleted_at": None}

    if purity:
        query["purity"] = purity

    if category:
        query["category"] = category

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


@router.get("/categories")
async def list_categories(
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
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
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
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
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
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
