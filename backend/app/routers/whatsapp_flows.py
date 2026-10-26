"""Guided menu flows: build the menus, preview what they would say.

A flow is inert data here. Every guard that keeps a chatbot from trapping a
customer (opt-out, expiry, shared cooldown, hourly budget) lives in the service
and runner, so a flow saved from this screen cannot message anyone who did not
ask, and cannot hold a conversation open forever.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view
from app.services.whatsapp_automation_service import IST
from app.services.whatsapp_flow_service import (
    find_flow_for_inbound,
    option_for_reply,
    validate_flow,
)

router = APIRouter(prefix="/whatsapp/flows", tags=["WhatsApp Flows"])
logger = logging.getLogger(__name__)


class FlowOption(BaseModel):
    label: str = ""
    keywords: List[str] = Field(default_factory=list)
    reply_text: str = ""


class FlowSpec(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    trigger_keywords: List[str] = Field(default_factory=list)
    menu_text: str = ""
    options: List[FlowOption] = Field(default_factory=list)
    fallback_reply: str = ""
    hours_from: Optional[str] = None
    hours_to: Optional[str] = None
    enabled: bool = True
    priority: int = 100


class TestSpec(BaseModel):
    text: str


def _clean(spec: FlowSpec) -> Dict[str, Any]:
    """Run the real validator, turning a ValueError into a 400 for the screen."""
    payload = {
        "name": spec.name,
        "trigger_keywords": spec.trigger_keywords,
        "menu_text": spec.menu_text,
        "options": [o.model_dump() for o in (spec.options or [])],
        "fallback_reply": spec.fallback_reply,
        "hours_from": spec.hours_from,
        "hours_to": spec.hours_to,
        "enabled": spec.enabled,
        "priority": spec.priority,
    }
    try:
        return validate_flow(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("")
async def list_flows(current_user: dict = Depends(require_billing_view)):
    flows = [
        doc
        async for doc in database.db.whatsapp_flows.find({}, {"_id": 0}).sort("priority", 1)
    ]
    return {"flows": flows}


@router.post("")
async def create_flow(
    spec: FlowSpec,
    current_user: dict = Depends(require_admin),
):
    """Create a flow. Priority decides who wins a keyword clash, not recency."""
    payload = _clean(spec)
    payload["id"] = str(uuid.uuid4())
    payload["created_by"] = (current_user or {}).get("username")
    payload["created_at"] = datetime.now(IST).isoformat()
    await database.db.whatsapp_flows.insert_one(dict(payload))
    return {"created": True, "flow": payload}


@router.post("/{flow_id}/toggle")
async def toggle_flow(
    flow_id: str,
    current_user: dict = Depends(require_admin),
):
    doc = await database.db.whatsapp_flows.find_one({"id": flow_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Flow not found.")
    enabled = not bool(doc.get("enabled", True))
    await database.db.whatsapp_flows.update_one({"id": flow_id}, {"$set": {"enabled": enabled}})
    return {"enabled": enabled}


@router.delete("/{flow_id}")
async def delete_flow(
    flow_id: str,
    current_user: dict = Depends(require_admin),
):
    result = await database.db.whatsapp_flows.delete_one({"id": flow_id})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Flow not found.")
    return {"deleted": True, "flow_id": flow_id}


@router.post("/test")
async def test_flow(
    spec: TestSpec,
    current_user: dict = Depends(require_billing_view),
):
    """Which flow would answer this message, and with what. Sends nothing.

    A trigger match opens the menu, so that wins. With no trigger the text is
    read as if a menu were open: an option reply, or the flow's fallback when
    nothing matches. This is a preview only; no message leaves the building.
    """
    flows = [
        doc
        async for doc in database.db.whatsapp_flows.find({"enabled": True}, {"_id": 0})
        .sort("priority", 1)
    ]

    flow, _ = find_flow_for_inbound(flows, spec.text)
    if flow:
        return {
            "handled": True,
            "flow": flow.get("name"),
            "action": "trigger",
            "reply_text": flow.get("menu_text"),
        }

    for candidate in flows:
        option = option_for_reply(candidate, spec.text)
        if option:
            return {
                "handled": True,
                "flow": candidate.get("name"),
                "action": "option",
                "reply_text": option.get("reply_text"),
            }
        if str(candidate.get("fallback_reply") or "").strip():
            return {
                "handled": True,
                "flow": candidate.get("name"),
                "action": "fallback",
                "reply_text": candidate.get("fallback_reply"),
            }

    return {"handled": False, "flow": None, "action": "none", "reply_text": None}
