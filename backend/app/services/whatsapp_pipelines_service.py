"""Sales pipelines for WhatsApp deals.

A deal is the smallest unit of work the shop tracks: a customer, a stage, and a
value. Nothing here sends a message, so the risk this module carries is a
different one. A deal can be born without a title (then two rows look alike), it
can carry a negative value (then a column total lies), or it can sit in a stage
the board does not draw (then it vanishes from every sum). The validator below
is the one place all three are stopped, and every read groups by the same stage
order, so the number on the header always equals the cards underneath it.

The router turns a ValueError into a 400 and a missing row into a 404; the
service never speaks HTTP, so the same functions stay usable from a seed script
or a future dashboard summary.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from app import database
from app.services.whatsapp_automation_service import IST
from app.services.whatsapp_inbox_service import thread_key

logger = logging.getLogger(__name__)

# The board draws these in this order. Anything else is rejected on write.
STAGES = ["New", "Contacted", "Quoted", "Negotiation", "Won", "Lost"]

TITLE_MAX = 120
NOTES_MAX = 2000


def _clean_title(value: Any) -> str:
    """A deal with no title cannot be told apart from the next one."""
    title = str(value or "").strip()
    if not title:
        raise ValueError("Give the deal a title, otherwise two cards look the same.")
    if len(title) > TITLE_MAX:
        raise ValueError(f"Keep the title to {TITLE_MAX} characters or fewer.")
    return title


def _clean_phone(value: Any) -> str:
    """Digits only, so one customer is one column entry. Empty is allowed."""
    if value is None or not str(value).strip():
        return ""
    return thread_key(value)


def _clean_stage(value: Any) -> str:
    stage = str(value or "").strip()
    if stage not in STAGES:
        raise ValueError(f"Stage must be one of: {', '.join(STAGES)}.")
    return stage


def _clean_value(value: Any) -> float:
    """A value the pipeline total can trust: numeric and never below zero."""
    if value is None or not str(value).strip():
        return 0.0
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        raise ValueError("Deal value must be a number, for example 25000.")
    if numeric < 0:
        raise ValueError("Deal value cannot be negative.")
    return float(numeric)


def _clean_notes(value: Any) -> str:
    notes = str(value or "").strip()
    if len(notes) > NOTES_MAX:
        raise ValueError(f"Keep notes to {NOTES_MAX} characters or fewer.")
    return notes


def validate_deal(spec: Dict[str, Any], partial: bool = False) -> Dict[str, Any]:
    """Return a clean deal payload or raise ValueError with a human message.

    partial=True validates only the fields actually present, which is what a
    PATCH needs: it must be able to move a stage without restating the title.
    """
    spec = spec or {}
    cleaned: Dict[str, Any] = {}

    if not partial or "title" in spec:
        cleaned["title"] = _clean_title(spec.get("title"))
    if not partial or "phone" in spec:
        cleaned["phone"] = _clean_phone(spec.get("phone"))
    if not partial or "stage" in spec:
        cleaned["stage"] = _clean_stage(spec.get("stage", STAGES[0]))
    if not partial or "value" in spec:
        cleaned["value"] = _clean_value(spec.get("value"))
    if not partial or "notes" in spec:
        cleaned["notes"] = _clean_notes(spec.get("notes"))

    return cleaned


def _now() -> str:
    return datetime.now(IST).isoformat()


async def create_deal(
    spec: Dict[str, Any],
    current_user: Optional[dict] = None,
) -> Dict[str, Any]:
    """Create one deal and return the stored document."""
    payload = validate_deal(spec)
    now = _now()
    payload.update(
        {
            "id": str(uuid.uuid4()),
            "created_by": (current_user or {}).get("username"),
            "created_at": now,
            "updated_at": now,
        }
    )
    await database.db.whatsapp_deals.insert_one(dict(payload))
    return payload


async def update_deal(deal_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Apply a patch and return the updated deal, or None when it is missing.

    Only the patched fields are written, so a stage move keeps the title, phone,
    value, and notes exactly as they were.
    """
    cleaned = validate_deal(patch, partial=True)
    cleaned["updated_at"] = _now()
    result = await database.db.whatsapp_deals.update_one({"id": deal_id}, {"$set": cleaned})
    if not result.matched_count:
        return None
    return await database.db.whatsapp_deals.find_one({"id": deal_id}, {"_id": 0})


async def delete_deal(deal_id: str) -> bool:
    """Delete one deal. False means the id did not match a row."""
    result = await database.db.whatsapp_deals.delete_one({"id": deal_id})
    return bool(result.deleted_count)


async def list_deals() -> Dict[str, Any]:
    """Every deal grouped by stage in board order, with the running totals.

    A stored stage the board no longer draws is folded into the first column
    rather than dropped, so no value ever disappears from the header total.
    """
    deals = [doc async for doc in database.db.whatsapp_deals.find({}, {"_id": 0})]

    grouped: Dict[str, List[Dict[str, Any]]] = {stage: [] for stage in STAGES}
    totals_by_stage: Dict[str, float] = {stage: 0.0 for stage in STAGES}

    for deal in deals:
        stage = deal.get("stage")
        if stage not in grouped:
            stage = STAGES[0]
        grouped[stage].append(deal)
        totals_by_stage[stage] += _as_float(deal.get("value"))

    total_value = sum(totals_by_stage.values())
    return {
        "stages": list(STAGES),
        "deals": grouped,
        "totals_by_stage": totals_by_stage,
        "total_value": total_value,
    }


def _as_float(value: Any) -> float:
    """Defensive read for rows that predate validation or arrived by hand."""
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0
