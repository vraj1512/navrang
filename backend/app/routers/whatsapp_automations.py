"""Keyword automations: create the rules, inspect what they have done.

The rules themselves are inert data. All the guard rails live in the service and
runner, so a rule saved here cannot loop, cannot answer an opt-out, and cannot
exceed the hourly budget.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view
from app.services.whatsapp_automation_service import (
    IST,
    MATCH_TYPES,
    pick_rule,
    normalise_actions,
    rule_actions,
)
from datetime import datetime

router = APIRouter(prefix="/whatsapp/automations", tags=["WhatsApp Automations"])
logger = logging.getLogger(__name__)


class ActionSpec(BaseModel):
    """One step a rule runs when it fires.

    Only the field matching `type` is read: a reply reads text, a tag reads
    tag, an assign reads assignee, a webhook reads url. The rest are ignored so
    the UI can post one flat row shape.
    """

    type: str = ""
    text: str = ""
    tag: str = ""
    assignee: str = ""
    url: str = ""


class AutomationSpec(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    keywords: List[str] = Field(default_factory=list)
    reply_text: str = ""
    match_type: str = "contains"
    enabled: bool = True
    priority: int = 100
    active_from: Optional[str] = None
    active_to: Optional[str] = None
    actions: List[ActionSpec] = Field(default_factory=list)


class TestSpec(BaseModel):
    text: str


async def _validate(spec: AutomationSpec) -> Dict[str, Any]:
    keywords = [k.strip() for k in (spec.keywords or []) if str(k).strip()]
    if not keywords:
        raise HTTPException(
            status_code=400,
            detail="Add at least one keyword. A rule with none would never fire.",
        )
    match_type = (spec.match_type or "contains").lower()
    if match_type not in MATCH_TYPES:
        raise HTTPException(
            status_code=400, detail=f"match_type must be one of {', '.join(MATCH_TYPES)}."
        )
    for label, value in (("active_from", spec.active_from), ("active_to", spec.active_to)):
        if value:
            try:
                datetime.strptime(value, "%H:%M")
            except ValueError:
                raise HTTPException(
                    status_code=400, detail=f"{label} must look like 09:30."
                )
    if bool(spec.active_from) != bool(spec.active_to):
        raise HTTPException(
            status_code=400,
            detail="Set both active_from and active_to, or neither for all day.",
        )

    try:
        actions = normalise_actions(spec.actions)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not actions:
        # Back-compat: a rule saved before actions existed is exactly one reply
        # built from reply_text. Existing documents keep working untouched.
        reply = (spec.reply_text or "").strip()
        if not reply:
            raise HTTPException(
                status_code=400,
                detail="Add a reply or at least one action step, or the rule would do nothing.",
            )
        if len(reply) > 4096:
            raise HTTPException(
                status_code=400, detail="Replies are capped at 4096 characters by WhatsApp."
            )
        reply_text = reply
    else:
        # The reply action is mirrored back into reply_text so older readers
        # and the list view keep showing the reply.
        reply_text = next((a["text"] for a in actions if a["type"] == "reply"), "")
        for action in actions:
            if action["type"] != "assign":
                continue
            user = await database.db.users.find_one(
                {"username": action["assignee"], "deleted_at": None},
                {"_id": 0, "username": 1},
            )
            if not user:
                raise HTTPException(
                    status_code=400,
                    detail=f"No active staff member is named {action['assignee']}.",
                )

    return {
        "name": spec.name.strip(),
        "keywords": keywords,
        "reply_text": reply_text,
        "match_type": match_type,
        "enabled": bool(spec.enabled),
        "priority": int(spec.priority or 100),
        "active_from": spec.active_from,
        "active_to": spec.active_to,
        "actions": actions,
    }


@router.get("")
async def list_automations(current_user: dict = Depends(require_billing_view)):
    rules = [
        doc
        async for doc in database.db.whatsapp_automations.find({}, {"_id": 0}).sort("priority", 1)
    ]
    log = [
        doc
        async for doc in database.db.whatsapp_automation_log.find({}, {"_id": 0})
        .sort("sent_at", -1)
        .limit(30)
    ]
    return {"automations": rules, "recent": log}


@router.post("")
async def save_automation(
    spec: AutomationSpec,
    current_user: dict = Depends(require_admin),
):
    """Create a rule. Newest rules do not silently outrank old ones: priority does."""
    payload = await _validate(spec)
    payload["id"] = str(uuid.uuid4())
    payload["created_by"] = (current_user or {}).get("username")
    payload["created_at"] = datetime.now(IST).isoformat()
    await database.db.whatsapp_automations.insert_one(dict(payload))
    return {"created": True, "automation": payload}


@router.post("/{rule_id}/toggle")
async def toggle_automation(
    rule_id: str,
    current_user: dict = Depends(require_admin),
):
    doc = await database.db.whatsapp_automations.find_one({"id": rule_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Rule not found.")
    enabled = not bool(doc.get("enabled", True))
    await database.db.whatsapp_automations.update_one(
        {"id": rule_id}, {"$set": {"enabled": enabled}}
    )
    return {"enabled": enabled}


@router.delete("/{rule_id}")
async def delete_automation(
    rule_id: str,
    current_user: dict = Depends(require_admin),
):
    result = await database.db.whatsapp_automations.delete_one({"id": rule_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Rule not found.")
    return {"deleted": True}


@router.post("/test")
async def test_automation(
    spec: TestSpec,
    current_user: dict = Depends(require_billing_view),
):
    """Which rule would answer this message. Sends nothing."""
    rules = [doc async for doc in database.db.whatsapp_automations.find({}, {"_id": 0})]
    rule = pick_rule(rules, spec.text)
    if not rule:
        return {"matched": False, "reason": "No enabled rule matches this text right now."}
    actions = rule_actions(rule)
    return {
        "matched": True,
        "rule": rule.get("name"),
        "reply_text": rule.get("reply_text"),
        "priority": rule.get("priority"),
        "actions": actions,
    }
