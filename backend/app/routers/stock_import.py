

import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_stock_import
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc

router = APIRouter(prefix="/stock-import", tags=["Stock Import"])

STATUS_PENDING = "pending"
STATUS_IMPORTED = "imported"
STATUS_SKIPPED = "skipped"


class SeedRow(BaseModel):
    munim_ref: str = Field(..., min_length=1, max_length=64)
    munim_barcode: Optional[str] = None
    munim_supplier: Optional[str] = None
    item_name: str = ""
    category: str = ""
    subcategory: Optional[str] = None
    metal: str = "Gold"
    purity: str = ""
    touch: str = ""
    supplier_purity: str = "92"
    gross_weight_grams: float = 0.0
    less_weight_grams: float = 0.0
    packaging_weight_grams: float = 0.0
    melting_ghat_grams: float = 0.0
    wastage_percent: float = 0.0
    making_code: str = ""
    making_charges: float = 0.0
    addons: List[dict] = Field(default_factory=list)
    huid: str = ""
    huids: List[dict] = Field(default_factory=list)
    piece_count: int = 1
    has_bis_hallmark: bool = False
    hallmark_state: str = "stamped_no_huid"
    size: Optional[str] = None
    status: str = "in_stock"
    location: str = "showroom"
    notes: Optional[str] = None


class SeedRequest(BaseModel):
    rows: List[SeedRow] = Field(..., min_length=1, max_length=5000)


class MarkImportedRequest(BaseModel):
    tag_number: int = Field(..., ge=1)


class SkipRequest(BaseModel):
    reason: Optional[str] = Field(None, max_length=300)


def _prefill(doc: dict) -> dict:
    keep = (
        "munim_ref", "munim_barcode", "munim_supplier", "item_name", "category",
        "subcategory", "metal", "purity", "touch", "supplier_purity",
        "gross_weight_grams", "less_weight_grams", "packaging_weight_grams",
        "melting_ghat_grams", "wastage_percent", "making_code", "making_charges",
        "addons", "huid", "huids", "piece_count", "has_bis_hallmark",
        "hallmark_state", "size", "status", "location", "notes",
    )
    return {k: doc.get(k) for k in keep}


@router.post("/seed")
async def seed_import_queue(
    request: Request,
    body: SeedRequest,
    current_user: dict = Depends(require_stock_import),
):
    now = get_ist_now_isoformat()
    inserted, skipped = 0, 0
    for row in body.rows:
        existing = await database.db.munim_import_staging.find_one({"munim_ref": row.munim_ref})
        if existing:
            skipped += 1
            continue
        doc = row.model_dump()
        doc["import_status"] = STATUS_PENDING
        doc["seeded_at"] = now
        doc["seeded_by"] = current_user.get("username")
        doc["new_tag_number"] = None
        doc["imported_at"] = None
        await database.db.munim_import_staging.insert_one(doc)
        inserted += 1

    await create_audit_log(
        action="stock_import_seed",
        resource_type="munim_import",
        resource_id="seed",
        user=current_user,
        details={"inserted": inserted, "already_present": skipped},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"inserted": inserted, "already_present": skipped}


@router.get("/stats")
async def import_stats(current_user: dict = Depends(require_stock_import)):
    del current_user
    coll = database.db.munim_import_staging
    pending = await coll.count_documents({"import_status": STATUS_PENDING})
    imported = await coll.count_documents({"import_status": STATUS_IMPORTED})
    skipped = await coll.count_documents({"import_status": STATUS_SKIPPED})
    return {
        "pending": pending,
        "imported": imported,
        "skipped": skipped,
        "total": pending + imported + skipped,
    }


@router.get("/queue")
async def import_queue(
    status: str = Query(STATUS_PENDING),
    search: str = Query(""),
    limit: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_stock_import),
):
    del current_user
    if status not in (STATUS_PENDING, STATUS_IMPORTED, STATUS_SKIPPED, "all"):
        raise HTTPException(status_code=400, detail="Invalid status filter")

    query: dict = {}
    if status != "all":
        query["import_status"] = status
    term = (search or "").strip()
    if term:
        safe = term.replace("\\", "\\\\").replace("$", "").replace("{", "").replace("}", "")
        query["$or"] = [
            {"munim_ref": {"$regex": safe, "$options": "i"}},
            {"munim_barcode": {"$regex": safe, "$options": "i"}},
            {"item_name": {"$regex": safe, "$options": "i"}},
            {"category": {"$regex": safe, "$options": "i"}},
        ]

    cursor = database.db.munim_import_staging.find(query).sort("munim_ref", 1).limit(limit)
    items = [sanitize_doc(doc) async for doc in cursor]
    return {"items": items, "count": len(items)}


@router.get("/{munim_ref}")
async def get_import_piece(
    munim_ref: str,
    current_user: dict = Depends(require_stock_import),
):
    del current_user
    doc = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
    if not doc:
        raise HTTPException(status_code=404, detail="Piece not found in import queue")
    out = sanitize_doc(doc)
    out["prefill"] = _prefill(doc)
    return out


@router.post("/{munim_ref}/imported")
async def mark_imported(
    munim_ref: str,
    body: MarkImportedRequest,
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    doc = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
    if not doc:
        raise HTTPException(status_code=404, detail="Piece not found in import queue")
    if doc.get("import_status") == STATUS_IMPORTED:
        return {"munim_ref": munim_ref, "already": True, "new_tag_number": doc.get("new_tag_number")}

    now = get_ist_now_isoformat()
    await database.db.munim_import_staging.update_one(
        {"munim_ref": munim_ref},
        {"$set": {
            "import_status": STATUS_IMPORTED,
            "new_tag_number": body.tag_number,
            "imported_at": now,
            "imported_by": current_user.get("username"),
        }},
    )
    await create_audit_log(
        action="stock_import_done",
        resource_type="munim_import",
        resource_id=munim_ref,
        user=current_user,
        details={"new_tag_number": body.tag_number, "item_name": doc.get("item_name")},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"munim_ref": munim_ref, "new_tag_number": body.tag_number}


@router.post("/{munim_ref}/skip")
async def skip_import_piece(
    munim_ref: str,
    body: SkipRequest,
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    doc = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
    if not doc:
        raise HTTPException(status_code=404, detail="Piece not found in import queue")

    await database.db.munim_import_staging.update_one(
        {"munim_ref": munim_ref},
        {"$set": {
            "import_status": STATUS_SKIPPED,
            "skip_reason": body.reason,
            "skipped_at": get_ist_now_isoformat(),
            "skipped_by": current_user.get("username"),
        }},
    )
    await create_audit_log(
        action="stock_import_skip",
        resource_type="munim_import",
        resource_id=munim_ref,
        user=current_user,
        details={"reason": body.reason},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"munim_ref": munim_ref, "skipped": True}


@router.post("/{munim_ref}/reopen")
async def reopen_import_piece(
    munim_ref: str,
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    doc = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
    if not doc:
        raise HTTPException(status_code=404, detail="Piece not found in import queue")

    await database.db.munim_import_staging.update_one(
        {"munim_ref": munim_ref},
        {"$set": {"import_status": STATUS_PENDING},
         "$unset": {"skip_reason": "", "new_tag_number": "", "imported_at": ""}},
    )
    await create_audit_log(
        action="stock_import_reopen",
        resource_type="munim_import",
        resource_id=munim_ref,
        user=current_user,
        details={},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"munim_ref": munim_ref, "reopened": True}
