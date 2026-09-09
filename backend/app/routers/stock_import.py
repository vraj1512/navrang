

import json
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_stock_import
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc
from app.utils.stock_purity import canonical_import_pos_stock_purity
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter(prefix="/stock-import", tags=["Stock Import"])

STATUS_PENDING = "pending"
STATUS_IMPORTED = "imported"
STATUS_SKIPPED = "skipped"
SCRIPT_DIR = Path(__file__).resolve().parents[2] / "scripts"
TRIAL_SEED_FILE = SCRIPT_DIR / "munim_gold_import.json"
REMAINING_SEED_FILE = SCRIPT_DIR / "munim_gold_import_remaining.json"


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
    notes: Optional[str] = Field(None, max_length=1000)


class SeedRequest(BaseModel):
    rows: List[SeedRow] = Field(..., min_length=1, max_length=5000)


class MarkImportedRequest(BaseModel):
    tag_number: int = Field(..., ge=1)


class LinkExistingRequest(BaseModel):
    tag_number: int = Field(..., ge=1)


class SkipRequest(BaseModel):
    reason: Optional[str] = Field(None, max_length=300)


class CatalogApplyRequest(BaseModel):
    item_name_map: Dict[str, str] = Field(default_factory=dict)
    category_map: Dict[str, str] = Field(default_factory=dict)


def _clean_catalog_value(value: str, label: str) -> str:
    cleaned = " ".join(str(value or "").split())
    if not cleaned:
        raise HTTPException(status_code=422, detail=f"{label} cannot be blank")
    if len(cleaned) > 120:
        raise HTTPException(status_code=422, detail=f"{label} is too long")
    return cleaned


def _catalog_mapping(mapping: Dict[str, str], label: str) -> Dict[str, str]:
    cleaned: Dict[str, str] = {}
    for source, target in mapping.items():
        normalized_source = _clean_catalog_value(source, label)
        normalized_target = _clean_catalog_value(target, label)
        if normalized_source != normalized_target:
            cleaned[normalized_source] = normalized_target
    chained_sources = sorted(set(cleaned).intersection(cleaned.values()))
    if chained_sources:
        raise HTTPException(
            status_code=422,
            detail=f"{label} changes cannot chain through: {', '.join(chained_sources)}",
        )
    return cleaned


PIECE_COUNT_RULES = (
    (3, ("pendant set", "pendal set", "pendent set", "necklace set", "bridal set", "layered set", "choker set")),
    (2, ("tops", "earring", "earing", "jhumka", "butti", "bali", "bangle", "bangles", "kada", "kadi", "payal", "anklet", "pair")),
)


def _declared_piece_count(doc: dict) -> int:
    try:
        return max(1, int(float(doc.get("piece_count") or 1)))
    except (TypeError, ValueError, OverflowError):
        return 1


def _category_piece_count(doc: dict) -> int:
    text = f"{doc.get('category') or ''} {doc.get('item_name') or ''}".lower()
    for count, keywords in PIECE_COUNT_RULES:
        if any(keyword in text for keyword in keywords):
            return count
    return 1


def _prefill_huids_at_gross_weight(doc: dict) -> List[dict]:
    """Return HUID review slots with the certificate's gross piece weight.

    Older Munim staging files stored the net weight in each HUID record. That
    value cannot be trusted at review time because a HUID identifies the whole
    physical piece, including stones. Keep its descriptive details, but always
    calculate its review weight from the imported gross weight.
    """
    raw_huids = doc.get("huids") or []
    if not isinstance(raw_huids, list):
        raw_huids = []

    slots = [dict(slot) for slot in raw_huids if isinstance(slot, dict)]
    if not slots and doc.get("huid"):
        slots = [{"huid": code.strip()} for code in str(doc["huid"]).split(",") if code.strip()]

    if not slots:
        return []

    declared_count = _declared_piece_count(doc)
    piece_count = max(1, declared_count, _category_piece_count(doc), len(slots))

    try:
        gross_weight = float(doc.get("gross_weight_grams") or 0)
    except (TypeError, ValueError):
        gross_weight = 0.0
    gross_per_piece = round(gross_weight / piece_count, 3) if gross_weight > 0 else 0.0

    return [{**slot, "weight_grams": gross_per_piece} for slot in slots]


def _prefill(doc: dict) -> dict:
    keep = (
        "munim_ref", "munim_barcode", "munim_supplier", "item_name", "category",
        "subcategory", "metal", "purity", "touch", "supplier_purity",
        "gross_weight_grams", "less_weight_grams", "packaging_weight_grams",
        "melting_ghat_grams", "wastage_percent", "making_code", "making_charges",
        "addons", "huid", "huids", "piece_count", "has_bis_hallmark",
        "hallmark_state", "size", "status", "location", "notes",
    )
    result = {k: doc.get(k) for k in keep}
    result["huids"] = _prefill_huids_at_gross_weight(doc)
    result["piece_count"] = max(
        1,
        _declared_piece_count(doc),
        _category_piece_count(doc),
        len(result["huids"]),
    )
    preset = canonical_import_pos_stock_purity(doc)
    if preset:
        result.update(preset)
    else:
        result.update({"supplier_purity": None, "purity": "", "touch": ""})
        result["purity_import_issue"] = (
            "This old purity is not available in POS. Choose 22K, legacy 21K, 20K, 18K or 14K before saving."
        )
    return result


def _load_seed_file(path: Path) -> List[SeedRow]:
    if not path.exists():
        raise HTTPException(status_code=404, detail="Import seed file not found")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return [SeedRow.model_validate(row) for row in raw]
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not read import seed file: {exc}")


async def _seed_rows(rows: List[SeedRow], request: Request, current_user: dict, source: str) -> dict:
    now = get_ist_now_isoformat()
    inserted, skipped = 0, 0
    for row in rows:
        existing = await database.db.munim_import_staging.find_one({"munim_ref": row.munim_ref})
        if existing:
            skipped += 1
            continue
        doc = row.model_dump()
        doc["import_status"] = STATUS_PENDING
        doc["seeded_at"] = now
        doc["seeded_by"] = current_user.get("username")
        doc["seed_source"] = source
        doc["new_tag_number"] = None
        doc["imported_at"] = None
        await database.db.munim_import_staging.insert_one(doc)
        inserted += 1
    await create_audit_log(
        action="stock_import_seed",
        resource_type="munim_import",
        resource_id=source,
        user=current_user,
        details={"inserted": inserted, "already_present": skipped, "source": source},
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"inserted": inserted, "already_present": skipped}


@limiter.limit("60/minute")


@router.post("/seed")
async def seed_import_queue(
    request: Request,
    body: SeedRequest,
    current_user: dict = Depends(require_stock_import),
):
    return await _seed_rows(body.rows, request, current_user, "manual")


@limiter.limit("60/minute")


@router.post("/seed-trial")
async def seed_trial_import_queue(
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    rows = _load_seed_file(TRIAL_SEED_FILE)
    return await _seed_rows(rows, request, current_user, "trial")


@limiter.limit("60/minute")


@router.post("/seed-remaining")
async def seed_remaining_import_queue(
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    rows = _load_seed_file(REMAINING_SEED_FILE)
    return await _seed_rows(rows, request, current_user, "remaining")


@limiter.limit("60/minute")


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


@limiter.limit("60/minute")


@router.get("/queue")
async def import_queue(
    status: str = Query(STATUS_PENDING),
    search: str = Query(""),
    category: str = Query(""),
    weight: Optional[float] = Query(None, ge=0, description="Gross weight in grams; matches within 0.001g"),
    limit: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_stock_import),
):
    del current_user
    if status not in (STATUS_PENDING, STATUS_IMPORTED, STATUS_SKIPPED, "all"):
        raise HTTPException(status_code=400, detail="Invalid status filter")

    query: dict = {}
    if status != "all":
        query["import_status"] = status
    cat = (category or "").strip()
    if cat:
        query["category"] = cat
    term = (search or "").strip()
    numeric_weight = weight if isinstance(weight, (int, float)) else None
    if numeric_weight is None and term:
        try:
            numeric_weight = float(term)
        except ValueError:
            numeric_weight = None
    if numeric_weight is not None:
        safe = term.replace("\\", "\\\\").replace("$", "").replace("{", "").replace("}", "")
        query["$or"] = [
            {"gross_weight_grams": {"$gte": numeric_weight - 0.001, "$lte": numeric_weight + 0.001}},
            {"munim_barcode": {"$regex": safe, "$options": "i"}},
        ]
    elif term:
        safe = term.replace("\\", "\\\\").replace("$", "").replace("{", "").replace("}", "")
        query["$or"] = [
            {"munim_ref": {"$regex": safe, "$options": "i"}},
            {"munim_barcode": {"$regex": safe, "$options": "i"}},
            {"item_name": {"$regex": safe, "$options": "i"}},
            {"category": {"$regex": safe, "$options": "i"}},
            # Old imports use both the legacy comma-separated HUID field and
            # the newer per-piece HUID records.
            {"huid": {"$regex": safe, "$options": "i"}},
            {"huids.huid": {"$regex": safe, "$options": "i"}},
        ]

    cursor = database.db.munim_import_staging.find(query).sort("munim_ref", 1).limit(limit)
    items = [sanitize_doc(doc) async for doc in cursor]
    return {"items": items, "count": len(items)}


@limiter.limit("60/minute")


@router.get("/categories")
async def import_categories(
    status: str = Query(STATUS_PENDING),
    current_user: dict = Depends(require_stock_import),
):
    del current_user
    if status not in (STATUS_PENDING, STATUS_IMPORTED, STATUS_SKIPPED, "all"):
        raise HTTPException(status_code=400, detail="Invalid status filter")
    match = {} if status == "all" else {"import_status": status}
    pipeline = [
        {"$match": match},
        {"$group": {"_id": "$category", "count": {"$sum": 1}}},
        {"$sort": {"count": -1, "_id": 1}},
    ]
    rows = []
    async for row in database.db.munim_import_staging.aggregate(pipeline):
        rows.append({"category": row.get("_id") or "Uncategorised", "count": row.get("count", 0)})
    return {"categories": rows}


@limiter.limit("60/minute")


@router.get("/catalog")
async def import_catalog(current_user: dict = Depends(require_stock_import)):
    del current_user
    staging = database.db.munim_import_staging
    stock = database.db.stock_items

    async def grouped(field: str) -> list[dict]:
        pipeline = [
            {"$group": {
                "_id": {"$ifNull": [f"${field}", ""]},
                "total_count": {"$sum": 1},
                "pending_count": {"$sum": {"$cond": [{"$eq": ["$import_status", STATUS_PENDING]}, 1, 0]}},
                "imported_count": {"$sum": {"$cond": [{"$eq": ["$import_status", STATUS_IMPORTED]}, 1, 0]}},
                "sample_refs": {"$push": "$munim_ref"},
                "imported_tags": {"$push": {"$cond": [
                    {"$eq": ["$import_status", STATUS_IMPORTED]}, "$new_tag_number", None
                ]}},
            }},
            {"$sort": {"total_count": -1, "_id": 1}},
        ]
        values = []
        async for row in staging.aggregate(pipeline):
            value = row.get("_id") or "Uncategorised"
            tags = [tag for tag in row.get("imported_tags", []) if isinstance(tag, int)]
            live_count = await stock.count_documents({
                "tag_number": {"$in": tags},
                "deleted_at": None,
            }) if tags else 0
            values.append({
                "value": value,
                "total_count": row.get("total_count", 0),
                "pending_count": row.get("pending_count", 0),
                "imported_count": row.get("imported_count", 0),
                "live_stock_count": live_count,
                "sample_refs": [ref for ref in row.get("sample_refs", []) if ref][:5],
            })
        return values

    return {"item_names": await grouped("item_name"), "categories": await grouped("category")}


@limiter.limit("60/minute")


@router.post("/catalog/apply")
async def apply_import_catalog(
    body: CatalogApplyRequest,
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    item_name_map = _catalog_mapping(body.item_name_map, "Item name")
    category_map = _catalog_mapping(body.category_map, "Category")
    if not item_name_map and not category_map:
        raise HTTPException(status_code=400, detail="Choose at least one changed item name or category")

    staging = database.db.munim_import_staging
    stock = database.db.stock_items
    staging_updates = 0
    stock_updates = 0
    now = get_ist_now_isoformat()

    for source, target in item_name_map.items():
        imported_tags = [
            row.get("new_tag_number")
            async for row in staging.find(
                {"item_name": source, "import_status": STATUS_IMPORTED},
                {"new_tag_number": 1},
            )
            if isinstance(row.get("new_tag_number"), int)
        ]
        result = await staging.update_many({"item_name": source}, {"$set": {"item_name": target}})
        staging_updates += result.modified_count
        if imported_tags:
            result = await stock.update_many(
                {
                    "tag_number": {"$in": imported_tags},
                    "deleted_at": None,
                    "migration_source.type": "munim_import",
                },
                {"$set": {"item_name": target, "last_modified": now, "modified_by": current_user.get("username")}},
            )
            stock_updates += result.modified_count

    for source, target in category_map.items():
        imported_tags = [
            row.get("new_tag_number")
            async for row in staging.find(
                {"category": source, "import_status": STATUS_IMPORTED},
                {"new_tag_number": 1},
            )
            if isinstance(row.get("new_tag_number"), int)
        ]
        result = await staging.update_many({"category": source}, {"$set": {"category": target}})
        staging_updates += result.modified_count
        if imported_tags:
            result = await stock.update_many(
                {
                    "tag_number": {"$in": imported_tags},
                    "deleted_at": None,
                    "migration_source.type": "munim_import",
                },
                {"$set": {"category": target, "last_modified": now, "modified_by": current_user.get("username")}},
            )
            stock_updates += result.modified_count

    await create_audit_log(
        action="stock_import_catalog_apply",
        resource_type="munim_import_catalog",
        resource_id="legacy-import",
        user=current_user,
        details={
            "item_name_map": item_name_map,
            "category_map": category_map,
            "staging_updates": staging_updates,
            "stock_updates": stock_updates,
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"staging_updates": staging_updates, "stock_updates": stock_updates}


@limiter.limit("60/minute")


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


@limiter.limit("60/minute")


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
        if doc.get("new_tag_number") != body.tag_number:
            raise HTTPException(status_code=409, detail="This old-stock product is already linked to another tag")
        return {"munim_ref": munim_ref, "already": True, "new_tag_number": doc.get("new_tag_number")}

    stock = await database.db.stock_items.find_one({
        "tag_number": body.tag_number,
        "deleted_at": None,
        "migration_source.type": "munim_import",
        "migration_source.munim_ref": munim_ref,
    })
    if not stock:
        raise HTTPException(status_code=409, detail="The saved stock tag is not linked to this old-stock product")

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


def _reconcile_linked_stock(doc: dict, stock: dict) -> dict:
    staged_huids = _prefill_huids_at_gross_weight(doc)
    stock_huid_count = sum(
        1 for huid in (stock.get("huids") or [])
        if isinstance(huid, dict) and str(huid.get("huid") or "").strip()
    )
    piece_count = max(
        _declared_piece_count(doc),
        _category_piece_count(doc),
        len(staged_huids),
        _declared_piece_count(stock),
        stock_huid_count,
    )

    addons = []
    hallmark_added = False
    for raw_addon in stock.get("addons") or []:
        addon = dict(raw_addon)
        if str(addon.get("addon_type") or "").strip() != "Hallmark":
            addons.append(addon)
            continue
        if hallmark_added:
            continue
        addons.append({
            **addon,
            "addon_type": "Hallmark",
            "label": str(addon.get("label") or "Hallmark").strip() or "Hallmark",
            "quantity": piece_count,
            "weight": 0.0,
            "rate": 45.0,
            "amount": piece_count * 45.0,
        })
        hallmark_added = True

    if not hallmark_added and float(stock.get("hallmark_charges") or 0) > 0:
        addons.append({
            "addon_type": "Hallmark",
            "label": "Hallmark",
            "quantity": piece_count,
            "weight": 0.0,
            "rate": 45.0,
            "amount": piece_count * 45.0,
        })
        hallmark_added = True

    update = {"piece_count": piece_count}
    if hallmark_added:
        update.update({"addons": addons, "hallmark_charges": piece_count * 45.0})
    return update


@limiter.limit("60/minute")


@router.post("/{munim_ref}/link-existing")
async def link_existing_stock_item(
    munim_ref: str,
    body: LinkExistingRequest,
    request: Request,
    current_user: dict = Depends(require_stock_import),
):
    doc = await database.db.munim_import_staging.find_one({"munim_ref": munim_ref})
    if not doc:
        raise HTTPException(status_code=404, detail="Piece not found in import queue")
    stock = await database.db.stock_items.find_one({
        "tag_number": body.tag_number,
        "deleted_at": None,
        "migration_source.type": "munim_import",
        "migration_source.munim_ref": munim_ref,
    })
    if not stock:
        raise HTTPException(
            status_code=409,
            detail="Stock tag not linked to this old-stock product"
        )
    stock_filter = {
        "tag_number": body.tag_number,
        "deleted_at": None,
        "migration_source.type": "munim_import",
        "migration_source.munim_ref": munim_ref,
    }
    stock_update = _reconcile_linked_stock(doc, stock)
    repair_result = await database.db.stock_items.update_one(stock_filter, {"$set": stock_update})
    if repair_result.matched_count != 1:
        raise HTTPException(status_code=409, detail="Existing stock changed; refresh and link it again")

    now = get_ist_now_isoformat()
    await database.db.munim_import_staging.update_one(
        {"munim_ref": munim_ref},
        {"$set": {
            "import_status": STATUS_IMPORTED,
            "new_tag_number": body.tag_number,
            "imported_at": now,
            "imported_by": current_user.get("username"),
            "linked_existing": True,
        }},
    )
    await create_audit_log(
        action="stock_import_link_existing",
        resource_type="munim_import",
        resource_id=munim_ref,
        user=current_user,
        details={
            "existing_tag_number": body.tag_number,
            "old_code": doc.get("munim_barcode"),
            "item_name": doc.get("item_name"),
            "stock_item_name": stock.get("item_name"),
            "piece_count_before": stock.get("piece_count"),
            "piece_count_after": stock_update["piece_count"],
            "hallmark_charges_after": stock_update.get("hallmark_charges", stock.get("hallmark_charges")),
        },
        ip_address=request.client.host if request.client else "unknown",
    )
    return {"munim_ref": munim_ref, "new_tag_number": body.tag_number, "linked_existing": True}


@limiter.limit("60/minute")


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


@limiter.limit("60/minute")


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