"""Address completion queue.

The directory can only be mailed, mapped or routed when a customer has a
street/village/city and a pincode. This router serves the two endpoints the
one-at-a-time address queue needs:

* ``GET /customer-address-queue`` - the work list, no-address first, then name.
* ``PATCH /customers/{customer_id}/address`` - save one customer's address.

Routes live on their own non-colliding paths; ``server.py`` only has to include
this router.
"""

import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, validator

from app import database
from app.dependencies import require_customer_access
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(tags=["Customer Address Queue"])

# Legacy imports wrote "NA" / "N/A" into address fields. They mean "not known"
# exactly like an empty value, and the families rollup treats them that way.
_BLANK_RE = r"^\s*(na|n/a)?\s*$"

SUMMARY_FIELDS = (
    "id",
    "name",
    "contact",
    "address",
    "village",
    "city",
    "state",
    "pincode",
    "family_id",
    "munim_user_id",
)


def _blank_clause(field: str) -> dict:
    """Match null, missing, empty/whitespace and legacy "NA" values."""
    return {
        "$or": [
            {field: None},
            {field: {"$regex": _BLANK_RE, "$options": "i"}},
        ]
    }


def _all(*clauses: dict) -> dict:
    return {"$and": list(clauses)}


ACTIVE = {"deleted_at": None}
# No street line: a city or village alone cannot be mailed to.
NO_ADDRESS = _blank_clause("address")
NO_PINCODE = _blank_clause("pincode")


def _summary(doc: dict) -> dict:
    return {field: doc.get(field) for field in SUMMARY_FIELDS}


def _needs(doc: dict) -> dict:
    """Python twin of the query above, used by tests and callers that already
    hold the document. Kept deliberately narrow: None, blank and "NA"."""
    def blank(value) -> bool:
        return bool(re.fullmatch(_BLANK_RE, str(value if value is not None else ""), re.IGNORECASE))

    no_address = blank(doc.get("address"))
    no_pincode = blank(doc.get("pincode"))
    return {"no_address": no_address, "no_pincode": no_pincode}


@router.get("/customer-address-queue")
async def list_address_queue(
    limit: int = Query(300, ge=1, le=1000, description="Maximum customers to return"),
    _: dict = Depends(require_customer_access),
):
    """Customers whose address or pincode is missing, worst first.

    Ordering is fixed: every customer with no street line comes first, then the
    pincode-only gaps, each block sorted by name. Counts describe the
    whole active customer base, not just the returned page.
    """
    no_address_count = await database.db.customers.count_documents(_all(ACTIVE, NO_ADDRESS))
    no_pincode_count = await database.db.customers.count_documents(_all(ACTIVE, NO_PINCODE))
    total = await database.db.customers.count_documents(
        _all(ACTIVE, {"$or": [NO_ADDRESS, NO_PINCODE]})
    )

    projection = {"_id": 0, **{field: 1 for field in SUMMARY_FIELDS}}

    items = []
    cursor = database.db.customers.find(_all(ACTIVE, NO_ADDRESS), projection).sort("name", 1)
    async for doc in cursor:
        if len(items) >= limit:
            break
        items.append(_summary(doc))

    remaining = limit - len(items)
    if remaining > 0:
        # Pincode-only rows must not repeat a customer already listed above.
        only_pincode = _all(ACTIVE, NO_PINCODE, {"$nor": [NO_ADDRESS]})
        cursor = database.db.customers.find(only_pincode, projection).sort("name", 1)
        async for doc in cursor:
            if len(items) >= limit:
                break
            items.append(_summary(doc))

    return {
        "items": items,
        "counts": {
            "no_address": no_address_count,
            "no_pincode": no_pincode_count,
            "total": total,
        },
    }


class AddressUpdate(BaseModel):
    """Partial address write. Only supplied keys are changed."""

    address: Optional[str] = Field(None, max_length=500)
    village: Optional[str] = Field(None, max_length=100)
    city: Optional[str] = Field(None, max_length=100)
    state: Optional[str] = Field(None, max_length=100)
    pincode: Optional[str] = Field(None, max_length=10)

    class Config:
        extra = "forbid"

    @validator("address", "village", "city", "state", pre=True)
    def strip_text(cls, value):
        if value is None:
            return None
        return str(value).strip()

    @validator("pincode", pre=True)
    def validate_pincode(cls, value):
        if value is None:
            return None
        text = str(value).strip()
        # Blank is a valid explicit clear ("this customer has no pincode").
        if not text:
            return ""
        if not re.fullmatch(r"\d{6}", text):
            raise ValueError("Pincode must be 6 digits")
        return text


@router.patch("/customers/{customer_id}/address")
async def update_customer_address(
    customer_id: str,
    payload: AddressUpdate,
    request: Request,
    current_user: dict = Depends(require_customer_access),
):
    """Write the supplied address fields for one customer.

    A missing customer is a 404, an empty body is a 400. The audit entry is
    written after the update and never blocks it (see create_audit_log).
    """
    changes = payload.dict(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="No address fields supplied")

    existing = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Customer not found")

    now = get_ist_now_isoformat()
    updates = {**changes, "updated_at": now}
    await database.db.customers.update_one({"id": customer_id}, {"$set": updates})

    updated = await database.db.customers.find_one({"id": customer_id}, {"_id": 0})
    if not updated:
        raise HTTPException(status_code=404, detail="Customer not found")

    await create_audit_log(
        action="customer_address_update",
        resource_type="customer",
        resource_id=customer_id,
        user=current_user,
        details={"fields": sorted(changes.keys()), "customer_name": existing.get("name")},
        ip_address=request.client.host if getattr(request, "client", None) else None,
    )

    return _summary(updated)