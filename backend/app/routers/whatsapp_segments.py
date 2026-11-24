"""Saved segments: reusable audiences built from invoice history.

A segment stores rules, never a frozen list of people. Counting happens when it
is used, so a segment created in March still means the right thing in October
even though customers have come and gone.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view, verify_firm_access
from app.services.whatsapp_campaigns import audience_filter
from app.services.whatsapp_segments import (
    RuleError,
    build_clauses,
    now_iso,
    shape,
    validate_rules,
)

router = APIRouter(prefix="/whatsapp/segments", tags=["WhatsApp Segments"])
logger = logging.getLogger(__name__)


class SegmentSpec(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    firm_id: str = "NJ"
    rules: Dict[str, Any] = Field(default_factory=dict)


async def count_segment(firm_id: str, rules: Dict[str, Any]) -> int:
    """Distinct customers with at least one invoice matching the rules."""
    query: Dict[str, Any] = {"$and": [audience_filter(firm_id)] + build_clauses(rules)}
    phones = set()
    async for doc in database.db.invoices.find(
        query, {"_id": 0, "customer_whatsapp": 1, "customer_phone": 1}
    ):
        value = doc.get("customer_whatsapp") or doc.get("customer_phone") or ""
        digits = "".join(ch for ch in str(value) if ch.isdigit())
        if len(digits) == 12 and digits.startswith("91"):
            digits = digits[2:]
        if len(digits) == 10:
            phones.add(digits)
    return len(phones)


@router.get("")
async def list_segments(current_user: dict = Depends(require_billing_view)):
    rows = [
        shape(doc)
        async for doc in database.db.whatsapp_segments.find({}, {"_id": 0}).sort("created_at", -1)
    ]
    return {"segments": rows, "total": len(rows)}


@router.post("")
async def create_segment(
    request: Request,
    spec: SegmentSpec,
    current_user: dict = Depends(require_admin),
):
    """Save a rule set. Refuses rules that select nobody or everybody."""
    spec.firm_id = verify_firm_access(spec.firm_id or "NJ", request)
    try:
        rules = validate_rules(spec.rules)
    except RuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    count = await count_segment(spec.firm_id, rules)
    if count == 0:
        raise HTTPException(
            status_code=400,
            detail=(
                "No customer matches these rules, so the segment would message nobody. "
                "Loosen one of them."
            ),
        )

    segment = {
        "id": str(uuid.uuid4()),
        "name": spec.name.strip(),
        "firm_id": spec.firm_id,
        "rules": rules,
        "created_by": (current_user or {}).get("username"),
        "created_at": now_iso(),
        "last_count": count,
        "last_counted_at": now_iso(),
    }
    await database.db.whatsapp_segments.insert_one(dict(segment))
    return {"segment": shape(segment), "count": count}


@router.get("/{segment_id}/count")
async def segment_count(
    segment_id: str,
    request: Request,
    current_user: dict = Depends(require_billing_view),
):
    """Recount now. Rules are re-evaluated, because customers move."""
    doc = await database.db.whatsapp_segments.find_one({"id": segment_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Segment not found.")
    # An IE1-tagged segment must not leak its audience size to an NJ session.
    segment_firm = verify_firm_access(doc.get("firm_id") or "NJ", request)
    count = await count_segment(segment_firm, doc.get("rules") or {})
    await database.db.whatsapp_segments.update_one(
        {"id": segment_id}, {"$set": {"last_count": count, "last_counted_at": now_iso()}}
    )
    return {"id": segment_id, "count": count}


@router.delete("/{segment_id}")
async def delete_segment(
    segment_id: str,
    current_user: dict = Depends(require_admin),
):
    result = await database.db.whatsapp_segments.delete_one({"id": segment_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Segment not found.")
    return {"deleted": True}
