"""Bulk edit of customer group and address fields.

Mounted at ``POST /api/customer-bulk-update`` (register in server.py). The path
is deliberately separate from ``/customers/...`` so this multi-field write
cannot collide with the older ``/customers/bulk-tag`` route or the directory
read endpoints.

Two modes:

* ``overwrite``  - set every supplied field on every selected customer.
* ``fill_blank`` - set a supplied field only when that customer's current
  value is empty/None. Existing data is never replaced.

Audit entries record only the count and the field names, never the values, so
a bulk address write does not copy every customer's address into audit_logs.
"""

import re
from typing import Dict, List

from fastapi import APIRouter, Depends, HTTPException
from pymongo import UpdateOne

from app import database
from app.dependencies import require_customer_access
from app.services.customer_directory_filters import has_street, is_blank
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter()

MAX_CUSTOMERS = 2000
MODES = ("fill_blank", "overwrite")
FIELDS = ("religion", "caste", "address", "village", "city", "pincode")
FIELD_LIMITS = {
    "religion": 100,
    "caste": 100,
    "address": 500,
    "village": 100,
    "city": 100,
}
PINCODE_RE = re.compile(r"^\d{6}$")


def _blank(value) -> bool:
    """A missing, None, or whitespace-only value counts as blank."""
    return is_blank(value)


def _clean_ids(raw) -> List[str]:
    """Validate and de-duplicate customer ids, preserving order."""
    if not isinstance(raw, (list, tuple)):
        raise HTTPException(status_code=400, detail="customer_ids must be a list")
    seen = set()
    ids: List[str] = []
    for item in raw:
        if isinstance(item, (dict, list, tuple, set)):
            raise HTTPException(status_code=400, detail="customer_ids must contain ids")
        value = str(item).strip()
        if not value or value in seen:
            continue
        seen.add(value)
        ids.append(value)
    if not ids:
        raise HTTPException(status_code=400, detail="customer_ids is required")
    if len(ids) > MAX_CUSTOMERS:
        raise HTTPException(
            status_code=400,
            detail=f"Too many customers in one call (max {MAX_CUSTOMERS})",
        )
    return ids


def _clean_fields(raw) -> Dict[str, str]:
    """Validate the requested values and drop blanks so nothing is cleared."""
    if not isinstance(raw, dict):
        raise HTTPException(status_code=400, detail="set must be an object")
    unknown = sorted(key for key in raw if key not in FIELDS)
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported field(s): {', '.join(unknown)}",
        )

    cleaned: Dict[str, str] = {}
    for field in FIELDS:
        if field not in raw:
            continue
        value = raw[field]
        if value is None:
            continue
        if not isinstance(value, str):
            raise HTTPException(status_code=400, detail=f"{field} must be a string")
        text = value.strip()
        if not text:
            continue
        if field == "pincode":
            if not PINCODE_RE.match(text):
                raise HTTPException(status_code=400, detail="pincode must be 6 digits")
        else:
            limit = FIELD_LIMITS[field]
            if len(text) > limit:
                raise HTTPException(
                    status_code=400,
                    detail=f"{field} must be at most {limit} characters",
                )
        cleaned[field] = text

    if not cleaned:
        raise HTTPException(
            status_code=400,
            detail="At least one non-empty field is required",
        )
    return cleaned


def _clean_mode(raw) -> str:
    mode = raw or "fill_blank"
    if mode not in MODES:
        raise HTTPException(
            status_code=400,
            detail="mode must be 'fill_blank' or 'overwrite'",
        )
    return mode


async def _fill_blank(ids: List[str], fields: Dict[str, str], now: str) -> int:
    """Set only currently-blank fields, one update per changed customer."""
    collection = database.db.customers
    projection = {"_id": 0, "id": 1}
    projection.update({field: 1 for field in fields})

    operations = []
    async for doc in collection.find(
        {"id": {"$in": ids}, "deleted_at": None}, projection
    ):
        doc_id = doc.get("id")
        if not doc_id:
            continue
        set_values = {}
        for field, value in fields.items():
            missing = not has_street(doc) if field == "address" else _blank(doc.get(field))
            if missing:
                set_values[field] = value
        if not set_values:
            continue
        set_values["updated_at"] = now
        operations.append(
            UpdateOne(
                {"id": doc_id, "deleted_at": None},
                {"$set": set_values},
            )
        )

    if not operations:
        return 0
    result = await collection.bulk_write(operations, ordered=False)
    return getattr(result, "modified_count", len(operations))


@router.post("/customer-bulk-update")
async def customer_bulk_update(
    payload: dict,
    current_user: dict = Depends(require_customer_access),
):
    """Apply group/address edits to many customers in one request."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Request body must be an object")

    ids = _clean_ids(payload.get("customer_ids"))
    fields = _clean_fields(payload.get("set"))
    mode = _clean_mode(payload.get("mode"))
    now = get_ist_now_isoformat()

    if mode == "overwrite":
        update = dict(fields)
        update["updated_at"] = now
        result = await database.db.customers.update_many(
            {"id": {"$in": ids}, "deleted_at": None}, {"$set": update}
        )
        updated = result.modified_count
    else:
        updated = await _fill_blank(ids, fields, now)

    await create_audit_log(
        action="customer_bulk_update",
        resource_type="customer",
        user=current_user,
        details={"updated": updated, "fields": list(fields.keys()), "mode": mode},
    )
    return {"updated": updated, "fields": list(fields.keys())}
