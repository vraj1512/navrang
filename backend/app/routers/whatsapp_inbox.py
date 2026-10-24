"""Live chat inbox: read what customers wrote, reply inside the 24-hour window.

Phase C. Inbound already lands in `whatsapp_events` from the webhook, so the
thread is built from that plus our own replies rather than copying messages into
a second place that can drift.

The 24-hour customer service window is enforced here, on the server. Meta
silently refuses a free-form message outside it, so a UI that only greys out the
box would look like a broken app rather than a rule.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view
from app.services.meta_whatsapp_service import (
    meta_configured,
    send,
    text_payload,
    to_e164,
)
from app.services.whatsapp_inbox_service import (
    build_thread,
    now_iso,
    shape_conversation,
    thread_key,
    window_state,
)

router = APIRouter(prefix="/whatsapp/inbox", tags=["WhatsApp Inbox"])
logger = logging.getLogger(__name__)

# Meta caps a free-form text body at 4096 characters.
TEXT_MAX = 4096


class ReplySpec(BaseModel):
    text: str = Field(..., min_length=1)


class NoteSpec(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)


class StatusSpec(BaseModel):
    status: str = "open"


class AssignSpec(BaseModel):
    username: Optional[str] = None


def _require_lane() -> None:
    if not meta_configured():
        raise HTTPException(
            status_code=503,
            detail="Replying needs META_ACCESS_TOKEN and META_PHONE_NUMBER_ID on the server.",
        )


def _clean_phone(phone: str) -> str:
    key = thread_key(phone)
    if len(key) != 10:
        raise HTTPException(status_code=400, detail="That is not a 10-digit number.")
    return key


async def _conversation_meta(phone: str) -> Dict[str, Any]:
    doc = await database.db.whatsapp_conversations.find_one({"phone": phone}, {"_id": 0})
    return doc or {}


async def _count_unread(phone: str, last_read_at: Optional[str]) -> int:
    query: Dict[str, Any] = {"kind": "inbound", "phone": phone}
    if last_read_at:
        query["received_at"] = {"$gt": last_read_at}
    return await database.db.whatsapp_events.count_documents(query)


@router.get("")
async def list_conversations(
    limit: int = Query(60, ge=1, le=200),
    status: str = Query("open", pattern="^(open|closed|all)$"),
    current_user: dict = Depends(require_billing_view),
):
    """One row per customer who has ever written to us, newest first."""
    pipeline: List[Dict[str, Any]] = [
        {"$match": {"kind": "inbound"}},
        {"$sort": {"received_at": -1}},
        {
            "$group": {
                "_id": "$phone",
                "last_text": {"$first": "$text"},
                "last_at": {"$first": "$received_at"},
                "wa_name": {"$first": "$profile_name"},
                "count": {"$sum": 1},
            }
        },
        {"$sort": {"last_at": -1}},
        {"$limit": limit * 2},
    ]

    threads = [doc async for doc in database.db.whatsapp_events.aggregate(pipeline)]

    rows: List[Dict[str, Any]] = []
    for thread in threads:
        phone = thread_key(thread.get("_id"))
        if not phone:
            continue
        meta = await _conversation_meta(phone)
        if status != "all" and (meta.get("status") or "open") != status:
            continue
        unread = await _count_unread(phone, meta.get("last_read_at"))
        rows.append(
            shape_conversation(
                phone=phone,
                last_text=thread.get("last_text"),
                last_at=thread.get("last_at"),
                wa_name=thread.get("wa_name"),
                unread=unread,
                meta=meta,
            )
        )
        if len(rows) >= limit:
            break

    return {
        "conversations": rows,
        "total": len(rows),
        "unread_total": sum(r["unread"] for r in rows),
        "replyable": sum(1 for r in rows if r["can_reply"]),
    }


@router.get("/{phone}")
async def get_thread(
    phone: str,
    current_user: dict = Depends(require_billing_view),
):
    """Full conversation plus whether a free reply is still allowed."""
    key = _clean_phone(phone)

    inbound = [
        doc
        async for doc in database.db.whatsapp_events.find(
            {"kind": "inbound", "phone": key},
            {"_id": 0, "text": 1, "received_at": 1, "message_id": 1, "profile_name": 1},
        ).sort("received_at", 1)
    ]
    outbound = [
        doc
        async for doc in database.db.whatsapp_messages.find(
            {"phone": key}, {"_id": 0}
        ).sort("created_at", 1)
    ]

    built = build_thread(inbound, outbound)
    meta = await _conversation_meta(key)
    window = window_state(built["last_inbound_at"])

    number = await database.db.whatsapp_numbers.find_one({"phone": key}, {"_id": 0})
    opted = await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0})

    return {
        "phone": key,
        "wa_name": (inbound[-1].get("profile_name") if inbound else "") or meta.get("wa_name") or "",
        "messages": built["messages"],
        "last_inbound_at": built["last_inbound_at"],
        "window": window,
        "can_reply": window["open"],
        "status": meta.get("status") or "open",
        "assigned_to": meta.get("assigned_to"),
        "opted_out": bool(opted),
        "undeliverable": bool((number or {}).get("undeliverable")),
    }


@router.post("/{phone}/reply")
async def reply(
    phone: str,
    spec: ReplySpec,
    current_user: dict = Depends(require_admin),
):
    """Send a free-form message, only inside the 24-hour window."""
    _require_lane()
    key = _clean_phone(phone)

    text = (spec.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Nothing to send.")
    if len(text) > TEXT_MAX:
        raise HTTPException(
            status_code=400,
            detail=f"That is {len(text)} characters; WhatsApp allows {TEXT_MAX}.",
        )

    opted = await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0})
    if opted:
        raise HTTPException(
            status_code=400,
            detail="This person asked to stop. Replying to an opt-out is not allowed.",
        )

    last_inbound = await database.db.whatsapp_events.find_one(
        {"kind": "inbound", "phone": key},
        {"_id": 0, "received_at": 1},
        sort=[("received_at", -1)],
    )
    window = window_state((last_inbound or {}).get("received_at"))
    if not window["open"]:
        raise HTTPException(status_code=400, detail=window["reason"])

    record: Dict[str, Any] = {
        "phone": key,
        "direction": "out",
        "kind": "message",
        "text": text,
        "staff": (current_user or {}).get("username"),
        "created_at": now_iso(),
        "sent_at": None,
        "status": "sending",
    }

    try:
        result = await send(text_payload(to_e164(key), text))
    except ValueError as exc:
        record["status"] = "failed"
        record["error"] = str(exc)[:400]
        await database.db.whatsapp_messages.insert_one(dict(record))
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    record["status"] = "sent"
    record["message_id"] = result.get("message_id")
    record["sent_at"] = now_iso()
    await database.db.whatsapp_messages.insert_one(dict(record))

    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {
            "$set": {
                "phone": key,
                "last_outbound_at": record["sent_at"],
                "updated_at": record["sent_at"],
            },
            "$setOnInsert": {"status": "open", "created_at": record["created_at"]},
        },
        upsert=True,
    )

    return {
        "sent": True,
        "message_id": result.get("message_id"),
        "window": window_state((last_inbound or {}).get("received_at")),
    }


@router.post("/{phone}/note")
async def add_note(
    phone: str,
    spec: NoteSpec,
    current_user: dict = Depends(require_admin),
):
    """Internal note. Never sent to the customer."""
    key = _clean_phone(phone)
    now = now_iso()
    await database.db.whatsapp_messages.insert_one(
        {
            "phone": key,
            "direction": "note",
            "kind": "note",
            "text": spec.text.strip(),
            "staff": (current_user or {}).get("username"),
            "created_at": now,
        }
    )
    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {"$inc": {"note_count": 1}, "$set": {"updated_at": now},
         "$setOnInsert": {"status": "open", "created_at": now}},
        upsert=True,
    )
    return {"saved": True}


@router.post("/{phone}/read")
async def mark_read(
    phone: str,
    current_user: dict = Depends(require_billing_view),
):
    key = _clean_phone(phone)
    now = now_iso()
    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {"$set": {"phone": key, "last_read_at": now, "updated_at": now},
         "$setOnInsert": {"status": "open", "created_at": now}},
        upsert=True,
    )
    return {"read": True, "at": now}


@router.post("/{phone}/status")
async def set_status(
    phone: str,
    spec: StatusSpec,
    current_user: dict = Depends(require_admin),
):
    key = _clean_phone(phone)
    value = (spec.status or "open").lower()
    if value not in ("open", "closed"):
        raise HTTPException(status_code=400, detail="Status must be open or closed.")
    now = now_iso()
    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {"$set": {"phone": key, "status": value, "updated_at": now},
         "$setOnInsert": {"created_at": now}},
        upsert=True,
    )
    return {"status": value}


@router.post("/{phone}/assign")
async def assign(
    phone: str,
    spec: AssignSpec,
    current_user: dict = Depends(require_admin),
):
    key = _clean_phone(phone)
    now = now_iso()
    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {"$set": {"phone": key, "assigned_to": spec.username, "updated_at": now},
         "$setOnInsert": {"status": "open", "created_at": now}},
        upsert=True,
    )
    return {"assigned_to": spec.username}
