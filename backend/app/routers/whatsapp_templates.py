"""Template management endpoints: create, submit, watch approval, delete.

This is the Phase A replacement for AiSensy's template builder. Reads are open
to anyone who can view billing (staff need to know which templates exist);
writes are admin-only because a bad submission burns a review cycle and Meta
counts rejections against the business.

Every submission is logged to `whatsapp_template_submissions` so a rejection
can be explained later without guessing which text was sent.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view
from app.services.meta_templates_service import (
    LANGUAGES,
    build_template_payload,
    delete_template,
    list_templates,
    meta_templates_configured,
    shape_template,
    submit_template,
    template_name_from_label,
    validate_spec,
)
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(prefix="/whatsapp", tags=["WhatsApp Templates"])
logger = logging.getLogger(__name__)


class TemplateButton(BaseModel):
    type: str
    text: str
    url: Optional[str] = None
    phone_number: Optional[str] = None
    example: Optional[str] = None


class TemplateSpec(BaseModel):
    """What the builder form sends. Loose on purpose: Meta's own rules are
    checked by validate_spec so the error text matches Meta's wording."""

    name: str = ""
    label: Optional[str] = Field(default=None, description="Human title, slugged into name")
    language: str = "en"
    category: str = "UTILITY"
    header_format: str = "NONE"
    header_text: Optional[str] = None
    body: str = ""
    footer_text: Optional[str] = None
    examples: List[str] = Field(default_factory=list)
    buttons: List[TemplateButton] = Field(default_factory=list)


def _normalise(spec: TemplateSpec) -> Dict[str, Any]:
    """Model to plain dict, slugging the name when only a label was typed."""
    data = spec.model_dump()
    if not (data.get("name") or "").strip() and (data.get("label") or "").strip():
        data["name"] = template_name_from_label(data["label"])
    return data


def _guard_configured() -> None:
    if not meta_templates_configured():
        raise HTTPException(
            status_code=503,
            detail=(
                "Template management needs META_ACCESS_TOKEN and "
                "META_BUSINESS_ACCOUNT_ID on the server."
            ),
        )


async def _log_submission(record: Dict[str, Any]) -> None:
    """Write the audit row, but never let bookkeeping hide the real answer.

    A logging failure raising here would replace a clear Meta error with an
    AttributeError, which is exactly backwards: the operator needs to know why
    the template was refused, not that our own insert failed.
    """
    try:
        await database.db.whatsapp_template_submissions.insert_one(record)
    except Exception as exc:  # noqa: BLE001 - deliberately broad, never fatal
        logger.warning("Could not log template submission: %s", exc)


@router.get("/templates/languages")
async def template_languages(current_user: dict = Depends(require_billing_view)):
    """The language codes this shop actually writes in."""
    return {"languages": [{"code": c, "label": lbl} for c, lbl in LANGUAGES.items()]}


@router.post("/templates/preview")
async def preview_template(
    spec: TemplateSpec,
    current_user: dict = Depends(require_admin),
):
    """Validate and show the exact payload without submitting anything.

    This exists so a rejection is never the first time someone learns that
    {{1}} needs an example value.
    """
    data = _normalise(spec)
    errors = validate_spec(data)
    return {
        "valid": not errors,
        "errors": errors,
        "name": data.get("name"),
        "payload": build_template_payload(data),
    }


@router.get("/templates")
async def get_templates(
    limit: int = Query(200, ge=1, le=500),
    current_user: dict = Depends(require_billing_view),
):
    """Every template on the WABA with its review state."""
    _guard_configured()
    try:
        raw = await list_templates(limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    shaped = [shape_template(row) for row in raw]
    order = {"APPROVED": 0, "PENDING": 1, "IN_APPEAL": 1, "PAUSED": 2, "REJECTED": 3}
    shaped.sort(key=lambda t: (order.get(t["status"], 4), (t["name"] or "")))

    counts: Dict[str, int] = {}
    for row in shaped:
        counts[row["status"]] = counts.get(row["status"], 0) + 1

    return {"templates": shaped, "counts": counts, "total": len(shaped)}


@router.post("/templates")
async def create_template(
    spec: TemplateSpec,
    current_user: dict = Depends(require_admin),
):
    """Create the template on Meta and send it for review."""
    _guard_configured()
    data = _normalise(spec)

    errors = validate_spec(data)
    if errors:
        raise HTTPException(status_code=400, detail="; ".join(errors))

    try:
        result = await submit_template(data)
    except ValueError as exc:
        await _log_submission(
            {
                "name": data.get("name"),
                "language": data.get("language"),
                "category": data.get("category"),
                "ok": False,
                "error": str(exc)[:600],
                "submitted_by": (current_user or {}).get("username"),
                "submitted_at": get_ist_now_isoformat(),
            }
        )
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    await _log_submission(
        {
            "name": data.get("name"),
            "language": data.get("language"),
            "category": data.get("category"),
            "ok": True,
            "meta_template_id": result.get("id"),
            "meta_status": result.get("status"),
            "submitted_by": (current_user or {}).get("username"),
            "submitted_at": get_ist_now_isoformat(),
        }
    )

    return {
        "created": True,
        "id": result.get("id"),
        "status": (result.get("status") or "").upper(),
        "category": result.get("category"),
        "message": (
            "Submitted. Meta usually answers in minutes. It will show as "
            "PENDING until then."
        ),
    }


@router.get("/templates/history")
async def template_history(
    limit: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_admin),
):
    """Our own log of every submission attempt, successful or not."""
    rows = []
    async for doc in (
        database.db.whatsapp_template_submissions.find({}, {"_id": 0})
        .sort("submitted_at", -1)
        .limit(limit)
    ):
        rows.append(doc)
    return {"history": rows}


@router.delete("/templates/{name}")
async def remove_template(
    name: str,
    current_user: dict = Depends(require_admin),
):
    """Delete a template. Removes every language variant with that name."""
    _guard_configured()
    try:
        result = await delete_template(name)
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"deleted": True, "name": name, "raw": result}
