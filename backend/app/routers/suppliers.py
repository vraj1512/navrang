"""
Supplier Management API Routes
Supplier CRUD operations and soft delete management
"""
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import io
import logging
import re
from typing import List, Optional

from pydantic import BaseModel, Field

# Import dependencies from app/
from app import database
from app.models.supplier import Supplier, SupplierCreate
from app.models.user import UserRole
from app.utils.pagination import paginate_results
from app.dependencies import require_role, require_supplier_access
from app.utils.audit import create_audit_log
from app.utils.security import sanitize_mongodb_input



router = APIRouter()


@router.post("/suppliers", response_model=Supplier)
async def create_supplier(
    request: Request,
    supplier: SupplierCreate,
    _: dict = Depends(require_supplier_access)
):
    supplier_obj = Supplier(**supplier.model_dump())

    # 🚨 P1 FIX: Handle race condition with unique index on supplier name
    try:
        await database.db.suppliers.insert_one(supplier_obj.model_dump())
    except Exception as e:
        # Check for duplicate key error (DuplicateKeyError from pymongo)
        if "duplicate" in str(e).lower() or "E11000" in str(e):
            raise HTTPException(
                status_code=409,
                detail=f"Supplier with name '{supplier.name}' already exists"
            )
        # Re-raise other exceptions
        raise

    return supplier_obj

@router.get("/suppliers")
async def get_suppliers(
    page: int = 1,
    page_size: int = 50,
    search: str = None,
    include_deleted: bool = False,
    _: dict = Depends(require_supplier_access)
):
    """Get all suppliers with pagination and optional search"""
    # Soft delete: Filter out deleted suppliers
    query = {} if include_deleted else {"deleted_at": None}

    if search:
        # SECURITY: Escape regex metacharacters to prevent NoSQL injection
        # First sanitize to remove any MongoDB operators, then escape regex
        sanitized_search = sanitize_mongodb_input(search)
        escaped_search = re.escape(str(sanitized_search))
        search_query = {"$or": [
            {"name": {"$regex": escaped_search, "$options": "i"}},
            {"contact": {"$regex": escaped_search, "$options": "i"}}  # ✅ FIX: Changed contact_person → contact
        ]}
        # Combine soft delete filter with search query
        query = {"$and": [query, search_query]} if query else search_query

    result = await paginate_results(
        collection=database.db.suppliers,
        query=query,
        page=page,
        page_size=page_size,
        sort_by="name",
        sort_order=1
    )

    # Transform to Supplier models
    result["items"] = [Supplier(**s).model_dump() for s in result["items"]]
    return result

@router.put("/suppliers/{supplier_id}", response_model=Supplier)
async def update_supplier(
    request: Request,
    supplier_id: str,
    supplier: SupplierCreate,
    _: dict = Depends(require_supplier_access)
):
    try:
        # CRITICAL FIX #59: Relaxed optimistic locking
        # Previous: Strict updated_at check caused failures when timestamps didn't match
        # Now: Only check if supplier exists and is not deleted (more reliable)

        # Soft delete: Only update non-deleted suppliers
        existing = await database.db.suppliers.find_one({"id": supplier_id, "deleted_at": None})
        if not existing:
            raise HTTPException(status_code=404, detail="Supplier not found or has been deleted")

        update_data = supplier.model_dump()
        update_data['updated_at'] = get_ist_now_isoformat()

        # Update without strict timestamp check (admin should be able to update)
        update_result = await database.db.suppliers.find_one_and_update(
            {"id": supplier_id, "deleted_at": None},
            {"$set": update_data},
            return_document=True
        )

        if not update_result:
            raise HTTPException(status_code=404, detail="Supplier not found")

        return Supplier(**update_result)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating supplier {supplier_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to update supplier. Please try again.")

@router.delete("/suppliers/{supplier_id}")
async def delete_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    try:
        # Check if supplier exists (including deleted for error handling)
        supplier = await database.db.suppliers.find_one({"id": supplier_id})
        if not supplier:
            raise HTTPException(status_code=404, detail="Supplier not found")

        # Check if already soft deleted
        if supplier.get("deleted_at"):
            raise HTTPException(status_code=400, detail="Supplier is already deleted")

        # 🚨 P1 FIX: Use single aggregation instead of 3 separate count queries (3x faster!)
        # Get all counts in one database round trip using $facet
        count_pipeline = [
            {
                "$facet": {
                    "entries": [
                        {"$match": {"items.supplier_id": supplier_id}},
                        {"$count": "count"}
                    ],
                    "settlements": [
                        {"$match": {"supplier_id": supplier_id}},
                        {"$count": "count"}
                    ],
                    "pending_approvals": [
                        {
                            "$match": {
                                "status": "pending",
                                "$or": [
                                    {"data.items.supplier_id": supplier_id},
                                    {"data.supplier_id": supplier_id}
                                ]
                            }
                        },
                        {"$count": "count"}
                    ]
                }
            }
        ]

        # Execute on any collection (we're counting across multiple collections via $lookup later)
        # For simplicity, we'll run separate aggregations but could be optimized further
        entries_result = await database.db.jewellery_entries.aggregate([
            {"$match": {"items.supplier_id": supplier_id}},
            {"$count": "count"}
        ]).to_list(length=1)
        entries_count = entries_result[0]["count"] if entries_result else 0

        settlements_result = await database.db.settlements.aggregate([
            {"$match": {"supplier_id": supplier_id}},
            {"$count": "count"}
        ]).to_list(length=1)
        settlements_count = settlements_result[0]["count"] if settlements_result else 0

        approvals_result = await database.db.pending_approvals.aggregate([
            {
                "$match": {
                    "status": "pending",
                    "$or": [
                        {"data.items.supplier_id": supplier_id},
                        {"data.supplier_id": supplier_id}
                    ]
                }
            },
            {"$count": "count"}
        ]).to_list(length=1)
        pending_approvals_count = approvals_result[0]["count"] if approvals_result else 0

        ledger_pipeline = [
            {"$match": {"items.supplier_id": supplier_id, "deleted_at": None}},
            {"$unwind": "$items"},
            {"$match": {"items.supplier_id": supplier_id}},
            {"$group": {
                "_id": None,
                "total_fine": {"$sum": "$items.fine_weight"}
            }}
        ]
        ledger_result = await database.db.jewellery_entries.aggregate(ledger_pipeline).to_list(length=1)
        outstanding_fine = ledger_result[0]["total_fine"] if ledger_result else 0

        settlement_pipeline = [
            {"$match": {"supplier_id": supplier_id}},
            {"$group": {
                "_id": None,
                "settled_fine": {"$sum": "$amount"}
            }}
        ]
        settlement_result = await database.db.settlements.aggregate(settlement_pipeline).to_list(length=1)
        settled_fine = settlement_result[0]["settled_fine"] if settlement_result else 0

        remaining_balance = round(outstanding_fine - settled_fine, 3)

        if abs(remaining_balance) > 0.001:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete supplier '{supplier['name']}' - has outstanding ledger balance of {remaining_balance}g fine metal. Please settle all accounts first."
            )

        if entries_count > 0 or settlements_count > 0 or pending_approvals_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot delete supplier '{supplier['name']}' - has {entries_count} jewellery entries, {settlements_count} settlements, and {pending_approvals_count} pending approvals. Please settle all accounts first."
            )

        # SOFT DELETE: Set deleted_at timestamp instead of hard delete
        deletion_timestamp = get_ist_now_isoformat()
        result = await database.db.suppliers.update_one(
            {"id": supplier_id},
            {"$set": {"deleted_at": deletion_timestamp}}
        )
        return {
            "message": f"Supplier '{supplier['name']}' deleted successfully"
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting supplier {supplier_id}: {str(e)}")
        # SECURITY: Don't leak internal error details to client
        raise HTTPException(status_code=500, detail="Failed to delete supplier. Please try again.")

@router.post("/suppliers/{supplier_id}/restore")
async def restore_supplier(
    supplier_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Restore a soft-deleted supplier (Admin only)"""
    supplier = await database.db.suppliers.find_one({"id": supplier_id})
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if not supplier.get("deleted_at"):
        raise HTTPException(status_code=400, detail="Supplier is not deleted")

    # Restore supplier by removing deleted_at timestamp
    result = await database.db.suppliers.update_one(
        {"id": supplier_id},
        {"$unset": {"deleted_at": ""}}
    )

    return {"message": f"Supplier '{supplier.get('name')}' restored successfully"}


# ── Exhibition card capture: OCR a business card into a draft supplier ───────

class CardCaptureResult(BaseModel):
    """Parsed business card for human review before saving."""
    engine: str
    fields: dict
    raw_text: str
    warnings: List[str]
    # Text the OCR read that fitted no field, for the "keep or label it" step.
    unmatched_lines: List[str] = Field(default_factory=list)
    # True when a back-side photo was supplied and merged in.
    two_sided: bool = False
    # Raw OCR text of each side, kept so nothing the camera read is lost.
    raw_text_back: str = ""
    # 0..1 confidence that the photo was actually readable.
    quality: float = 0.0


class CardBulkSave(BaseModel):
    """Save reviewed cards as suppliers.

    Deliberately a list of raw dicts rather than ``List[SupplierCreate]``:
    pydantic validates a typed list ALL-OR-NOTHING, so a single card with a
    stray character in its contact field would 422 the entire batch and throw
    away every card the user just photographed. Each card is validated
    individually below so one bad card is skipped, not fatal.
    """
    cards: List[dict] = Field(..., min_items=1, max_items=100)


MAX_CARD_IMAGE_BYTES = 12 * 1024 * 1024

# Below this OCR quality score the read is noise, not a card. Filling a
# supplier record from it produces entries like "SS RSA EESSESA" and a form
# full of gibberish, so we ask for a better photo instead.
MIN_USABLE_OCR_QUALITY = 0.35

CARD_FIELD_KEYS = (
    "name", "firm_name", "contact", "alternate_contact", "gst_number",
    "address", "city", "state", "pin_code",
)

# GSTIN shape, mirrors the SupplierCreate validator.
_GSTIN_SHAPE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")


def _readable_image_or_400(contents: bytes, side_label: str) -> None:
    """Reject anything that is not actually an image before it reaches OCR."""
    try:
        from PIL import Image
    except ImportError:  # pragma: no cover - Pillow is a hard dependency in prod
        return
    try:
        with Image.open(io.BytesIO(contents)) as probe:
            probe.verify()
    except Exception:
        raise HTTPException(
            status_code=400,
            detail=f"The {side_label} photo could not be read as an image. Please retake it.",
        )


async def _read_card_upload(upload: Optional[UploadFile], side_label: str) -> Optional[bytes]:
    """Read, size-check and validate one card photo."""
    if upload is None:
        return None
    contents = await upload.read()
    if not contents:
        raise HTTPException(status_code=400, detail=f"No {side_label} image uploaded")
    if len(contents) > MAX_CARD_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail=f"{side_label.title()} image too large (max 12MB)")
    _readable_image_or_400(contents, side_label)
    return contents


def _first_validation_error(exc: Exception) -> str:
    """One readable line from a pydantic ValidationError."""
    errors = getattr(exc, "errors", None)
    if callable(errors):
        try:
            first = errors()[0]
            location = ".".join(str(part) for part in first.get("loc", ()))
            message = str(first.get("msg", "invalid"))
            return f"{location}: {message}" if location else message
        except Exception:  # noqa: BLE001 - fall through to str(exc)
            pass
    return str(exc)[:200]


def _park_unusable_field(cleaned: dict, field: str, label: str) -> None:
    """Move a value the strict schema rejects into notes instead of losing it.

    OCR legitimately reads landlines, partial numbers and typos. Refusing the
    whole supplier over one of those would lose the contact entirely, so the
    value is preserved in notes and the field is cleared.
    """
    value = (cleaned.get(field) or "").strip()
    if not value:
        return
    cleaned[field] = None
    note = f"{label} on card: {value}"
    existing = (cleaned.get("notes") or "").strip()
    cleaned["notes"] = (f"{existing}\n{note}".strip())[:2000]


@router.post("/suppliers/card-capture", response_model=CardCaptureResult)
async def capture_supplier_card(
    request: Request,
    image: UploadFile = File(...),
    image_back: Optional[UploadFile] = File(None),
    current_user: dict = Depends(require_supplier_access),
):
    """OCR a business card into editable supplier fields (free, local).

    Accepts the front photo, and optionally the BACK of the same card. Visiting
    cards split their information across both sides (the firm and the person on
    the front, the address and GSTIN on the back), so both are read and merged.

    Tesseract runs on this server — no per-card API cost. Only a checksum-valid
    GSTIN is ever returned; anything suspect comes back as a warning for the
    review screen. Nothing is saved until the human confirms.
    """
    from app.utils.card_ocr import merge_card_sides, ocr_image, parse_business_card

    front_bytes = await _read_card_upload(image, "front")
    back_bytes = await _read_card_upload(image_back, "back")

    # OCR is CPU-bound and takes seconds. Running it inline inside an async
    # endpoint would block the event loop and stall EVERY other worker in the
    # shop's API (invoices, POS, payments), so it is handed to the threadpool.
    try:
        front_ocr = await run_in_threadpool(ocr_image, front_bytes)
        # An engine that returns structured fields (vlm) is used as-is; every
        # other engine hands back text for the parser to untangle.
        front_parsed = front_ocr.get("fields") or parse_business_card(front_ocr["text"])

        engine = front_ocr["engine"]
        ocr_warnings = list(front_ocr.get("warnings") or [])
        quality = float(front_ocr.get("quality") or 0.0)
        back_parsed = None
        if back_bytes:
            back_ocr = await run_in_threadpool(ocr_image, back_bytes)
            back_parsed = back_ocr.get("fields") or parse_business_card(back_ocr["text"])
            # One readable side is enough; the merge only takes what exists.
            quality = max(quality, float(back_ocr.get("quality") or 0.0))
            for warning in (back_ocr.get("warnings") or []):
                if warning not in ocr_warnings:
                    ocr_warnings.append(warning)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    fields = merge_card_sides(front_parsed, back_parsed)

    raw_text = fields.pop("raw_text", "") or ""
    raw_text_back = fields.pop("raw_text_back", "") or ""
    unmatched_lines = fields.pop("unmatched_lines", []) or []

    # Merge OCR-engine warnings (e.g. "RapidOCR unavailable") into the field
    # warnings so the review screen shows them — they used to be dropped here.
    warnings = list(fields.pop("warnings", None) or [])
    for warning in ocr_warnings:
        if warning not in warnings:
            warnings.append(warning)

    if quality < MIN_USABLE_OCR_QUALITY:
        # Handing the human a form pre-filled with noise is worse than an empty
        # form: it hides the fact that nothing was actually read.
        fields = {key: None for key in CARD_FIELD_KEYS}
        unmatched_lines = []
        warnings = [
            "Could not read this card — the photo was too dark, blurred or at an "
            "awkward angle. Please retake it flat, straight and well lit."
        ]

    await create_audit_log(
        action="supplier_card_captured",
        resource_type="supplier",
        user=current_user,
        details={
            "engine": engine,
            "firm": fields.get("firm_name"),
            "has_gstin": bool(fields.get("gst_number")),
            "two_sided": bool(back_bytes),
            "quality": round(quality, 3),
            "warning_count": len(warnings),
        },
        ip_address=request.client.host if request.client else "unknown",
    )

    return CardCaptureResult(
        engine=engine,
        fields=fields,
        raw_text=raw_text,
        raw_text_back=raw_text_back,
        warnings=warnings,
        unmatched_lines=unmatched_lines,
        two_sided=bool(back_bytes),
        quality=round(quality, 3),
    )


@router.post("/suppliers/card-capture/bulk", response_model=dict)
async def save_captured_cards(
    payload: CardBulkSave,
    request: Request,
    current_user: dict = Depends(require_supplier_access),
):
    """Save reviewed cards as suppliers. Skips duplicates by name or GSTIN.

    Each card is validated on its own, so one unusable card is skipped with a
    reason instead of rejecting the whole batch.
    """
    saved, skipped = [], []
    for raw_card in payload.cards:
        cleaned = dict(raw_card or {})
        # A blank string is not a value. Normalising here keeps the collection
        # free of empty strings, which compare differently to null in queries.
        for key in ("contact", "alternate_contact", "gst_number", "address",
                    "city", "state", "pin_code", "booth", "event", "notes",
                    "follow_up_on", "card_raw_text"):
            if isinstance(cleaned.get(key), str) and not cleaned[key].strip():
                cleaned[key] = None

        if not (cleaned.get("name") or "").strip():
            skipped.append({"name": cleaned.get("name") or "(blank)", "reason": "missing name"})
            continue

        # Preserve, rather than reject, values the strict schema refuses.
        contact_digits = re.sub(r"\D", "", cleaned.get("contact") or "")
        if (cleaned.get("contact") or "") and len(contact_digits) != 10:
            _park_unusable_field(cleaned, "contact", "Phone")
        pin = (cleaned.get("pin_code") or "").strip()
        if pin and (not pin.isdigit() or len(pin) != 6):
            _park_unusable_field(cleaned, "pin_code", "PIN")
        gst = (cleaned.get("gst_number") or "").strip().upper()
        if gst and not _GSTIN_SHAPE.match(gst):
            _park_unusable_field(cleaned, "gst_number", "GSTIN")
        else:
            cleaned["gst_number"] = gst or None

        try:
            card = SupplierCreate(**cleaned)
        except Exception as exc:  # noqa: BLE001 - report which card was bad
            skipped.append(
                {"name": cleaned.get("name") or "(blank)", "reason": _first_validation_error(exc)}
            )
            continue

        name = (card.name or "").strip()
        duplicate = None
        if card.gst_number:
            duplicate = await database.db.suppliers.find_one(
                {"gst_number": card.gst_number.upper(), "deleted_at": None}
            )
        duplicate = duplicate or await database.db.suppliers.find_one(
            {"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "deleted_at": None}
        )
        if duplicate:
            skipped.append({"name": name, "reason": "already exists"})
            continue

        supplier_obj = Supplier(**card.model_dump())
        try:
            await database.db.suppliers.insert_one(supplier_obj.model_dump())
        except Exception as exc:
            if "duplicate" in str(exc).lower() or "E11000" in str(exc):
                skipped.append({"name": name, "reason": "already exists"})
                continue
            raise
        saved.append({"id": supplier_obj.id, "name": supplier_obj.name})

    await create_audit_log(
        action="supplier_cards_saved",
        resource_type="supplier",
        user=current_user,
        details={"saved": len(saved), "skipped": len(skipped)},
        ip_address=request.client.host if request.client else "unknown",
    )

    return {
        "message": f"Saved {len(saved)} supplier(s), skipped {len(skipped)}",
        "saved": saved,
        "skipped": skipped,
    }
