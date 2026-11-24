"""Live chat inbox: read what customers wrote, reply inside the 24-hour window.

Phase C. Inbound already lands in `whatsapp_events` from the webhook, so the
thread is built from that plus our own replies rather than copying messages into
a second place that can drift.

The 24-hour customer service window is enforced here, on the server. Meta
silently refuses a free-form message outside it, so a UI that only greys out the
box would look like a broken app rather than a rule.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import logging
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app import database
from app.dependencies import (
    require_admin, require_billing_view, session_firm, firm_scope_filter, and_query,
)
from app.services.meta_whatsapp_service import (
    meta_configured,
    send,
    template_payload,
    text_payload,
    to_e164,
)
from app.services.meta_templates_service import list_templates, shape_template
from app.services.whatsapp_inbox_service import (
    DRAFT_SYSTEM_PROMPT,
    build_draft_prompt,
    build_thread,
    filter_conversations,
    now_iso,
    render_template_text,
    shape_conversation,
    thread_key,
    window_state,
)

router = APIRouter(prefix="/whatsapp/inbox", tags=["WhatsApp Inbox"])
conversations_router = APIRouter(prefix="/whatsapp/conversations", tags=["WhatsApp Conversations"])
logger = logging.getLogger(__name__)

# Meta caps a free-form text body at 4096 characters.
TEXT_MAX = 4096

# AI drafts are free for the customer but cost the owner's key: cap them.
DRAFT_HOURLY_CAP = 10


class ReplySpec(BaseModel):
    text: str = Field(..., min_length=1)


class NoteSpec(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)


class StatusSpec(BaseModel):
    status: str = "open"


class AssignSpec(BaseModel):
    username: Optional[str] = None


class MetaAssignSpec(BaseModel):
    assignee: Optional[str] = None


class MetaStatusSpec(BaseModel):
    status: str = "open"


class MetaNoteSpec(BaseModel):
    body: str = ""


class TemplateSpec(BaseModel):
    template_name: str = Field(..., min_length=1)
    language: str = Field(..., min_length=1)
    parameters: List[str] = Field(default_factory=list)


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


META_STATUSES = ("open", "pending", "closed")


async def _meta_doc(phone: str) -> Dict[str, Any]:
    doc = await database.db.whatsapp_conversation_meta.find_one({"phone": phone}, {"_id": 0})
    if not doc:
        return {"phone": phone, "assigned_to": None, "status": "open", "updated_at": None}
    return doc


def phone_variants(key: str) -> list:
    """Every shape a phone may already be stored as.

    phone_key is written on new events, but rows that arrived before that
    existed carry Meta's raw form (919429159819). Matching both means the
    history is visible before any backfill runs.
    """
    return [key, f"+91{key}", f"91{key}", f"0{key}"]


def inbound_match(key: str) -> Dict[str, Any]:
    return {
        "kind": "inbound",
        "$or": [{"phone_key": key}, {"phone": {"$in": phone_variants(key)}}],
    }


async def _count_unread(phone: str, last_read_at: Optional[str]) -> int:
    query = inbound_match(phone)
    if last_read_at:
        query["received_at"] = {"$gt": last_read_at}
    return await database.db.whatsapp_events.count_documents(query)


@router.get("")
async def list_conversations(
    limit: int = Query(60, ge=1, le=200),
    status: str = Query("open", pattern="^(open|closed|all)$"),
    q: Optional[str] = Query(None, description="Free text over the WhatsApp name or phone digits."),
    filter: str = Query("all", pattern="^(all|unread|repliable|closed)$"),
    current_user: dict = Depends(require_billing_view),
):
    """One row per customer who has ever written to us, newest first.

    `q` and `filter` are applied after the merge/shape step so they narrow the
    result without changing how threads are grouped. `filter="all"` keeps the
    legacy `status` param in charge; any other value supersedes it.
    """
    pipeline: List[Dict[str, Any]] = [
        {"$match": {"kind": "inbound"}},
        {"$sort": {"received_at": -1}},
        {
            "$group": {
                # phone_key when present, raw phone for rows that predate it.
                "_id": {"$ifNull": ["$phone_key", "$phone"]},
                "last_text": {"$first": "$text"},
                "last_at": {"$first": "$received_at"},
                "wa_name": {"$first": "$profile_name"},
                "last_type": {"$first": "$message_type"},
                "count": {"$sum": 1},
            }
        },
        {"$sort": {"last_at": -1}},
        {"$limit": limit * 3},
    ]

    raw_threads = [doc async for doc in database.db.whatsapp_events.aggregate(pipeline)]

    # A person can land in two groups if some of their events carry phone_key and
    # older ones do not. Normalising and merging here keeps one thread per person
    # without needing a migration to have run first.
    merged: Dict[str, Dict[str, Any]] = {}
    for thread in raw_threads:
        key = thread_key(thread.get("_id"))
        if not key:
            continue
        existing = merged.get(key)
        if existing is None:
            merged[key] = {
                "phone": key,
                "last_text": thread.get("last_text"),
                "last_at": thread.get("last_at"),
                "wa_name": thread.get("wa_name"),
                "last_type": thread.get("last_type"),
                "count": thread.get("count") or 0,
            }
        else:
            existing["count"] += thread.get("count") or 0
            if str(thread.get("last_at") or "") > str(existing["last_at"] or ""):
                existing["last_text"] = thread.get("last_text")
                existing["last_at"] = thread.get("last_at")
                existing["last_type"] = thread.get("last_type")
                existing["wa_name"] = thread.get("wa_name") or existing["wa_name"]

    threads = sorted(merged.values(), key=lambda t: str(t["last_at"] or ""), reverse=True)

    rows: List[Dict[str, Any]] = []
    for thread in threads:
        phone = thread["phone"]
        meta = await _conversation_meta(phone)
        unread = await _count_unread(phone, meta.get("last_read_at"))
        rows.append(
            shape_conversation(
                phone=phone,
                last_text=thread.get("last_text"),
                last_at=thread.get("last_at"),
                wa_name=thread.get("wa_name"),
                unread=unread,
                meta=meta,
                last_message_type=thread.get("last_type"),
            )
        )

    # Search and filter chips run on the shaped rows, never on the raw events,
    # so the grouping above is untouched.
    rows = filter_conversations(rows, q=q, filter=filter, status=status)[:limit]

    return {
        "conversations": rows,
        "total": len(rows),
        "unread_total": sum(r["unread"] for r in rows),
        "replyable": sum(1 for r in rows if r["can_reply"]),
    }


@router.get("/assignees")
async def list_assignees(
    current_user: dict = Depends(require_billing_view),
):
    """Active staff who can be assigned a conversation."""
    users = await database.db.users.find(
        {"deleted_at": None, "is_active": True},
        {"_id": 0, "username": 1, "full_name": 1},
    ).to_list(length=200)
    return [
        {
            "username": u.get("username"),
            "full_name": u.get("full_name") or u.get("username"),
        }
        for u in users
        if u.get("username")
    ]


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
            inbound_match(key),
            {"_id": 0, "text": 1, "received_at": 1, "message_id": 1, "profile_name": 1,
             "phone_key": 1, "phone": 1, "message_type": 1, "media_url": 1},
        ).sort("received_at", 1)
    ]
    outbound = [
        doc
        async for doc in database.db.whatsapp_messages.find(
            {"phone": key}, {"_id": 0}
        ).sort("created_at", 1)
    ]

    # Delivery receipts live as kind="status" rows in the events collection and
    # carry only the message id. Join them here, where both collections are
    # available, and let the pure helper pick the latest per message.
    message_ids = [m.get("message_id") for m in outbound if m.get("message_id")]
    status_events: List[Dict[str, Any]] = []
    if message_ids:
        status_events = [
            doc
            async for doc in database.db.whatsapp_events.find(
                {"kind": "status", "message_id": {"$in": message_ids}},
                {"_id": 0, "message_id": 1, "status": 1, "error_code": 1,
                 "error_title": 1, "received_at": 1, "timestamp": 1},
            )
        ]

    built = build_thread(inbound, outbound, status_events=status_events)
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


@router.get("/{phone}/context")
async def get_context(
    phone: str,
    request: Request,
    firm_id: str = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Who is this number, in the shop's own books?

    Invoices are the only durable record of a customer across firms, so the
    panel reads them directly. A number with no history returns zeroes rather
    than an error: an unknown caller is a normal state, not a fault.

    Firm-scoped (audit L5): NJ sessions see only NJ+legacy invoices and no
    firm_ids list — the shared WhatsApp number must not disclose that a
    caller also buys at IE1, nor their IE1 spend. IE1 owner view keeps the
    cross-firm picture including firm_ids.
    """
    firm = session_firm(firm_id, request)
    key = _clean_phone(phone)
    empty = {
        "customer": {
            "name": "",
            "city": "",
            "invoice_count": 0,
            "total_spend": 0,
            "last_invoice_at": None,
            "firm_ids": [] if firm == "IE1" else None,
        }
    }
    if firm != "IE1":
        empty["customer"].pop("firm_ids")

    variants = phone_variants(key)
    query = and_query(
        {
            "$or": [
                {"customer_whatsapp": {"$in": variants}},
                {"customer_phone": {"$in": variants}},
            ]
        },
        firm_scope_filter(firm),
    )
    projection = {
        "_id": 0,
        "customer_name": 1,
        "customer_city": 1,
        "grand_total": 1,
        "created_at": 1,
        "firm_id": 1,
    }
    try:
        docs = [
            doc
            async for doc in database.db.invoices.find(query, projection).sort("created_at", -1)
        ]
    except Exception as exc:  # noqa: BLE001 - a context panel must never break the inbox
        logger.warning("could not load invoice context for %s: %s", key, exc)
        return empty

    if not docs:
        return empty

    total = 0.0
    firm_ids: List[str] = []
    last_at = None
    name = ""
    city = ""
    for doc in docs:
        try:
            total += float(doc.get("grand_total") or 0)
        except (TypeError, ValueError):
            pass
        firm = doc.get("firm_id") or "NJ"
        if firm not in firm_ids:
            firm_ids.append(firm)
        if doc.get("created_at") and (last_at is None or str(doc["created_at"]) > str(last_at)):
            last_at = doc["created_at"]
        # docs are newest first, so the first non-empty name/city wins.
        if not name and (doc.get("customer_name") or "").strip():
            name = doc["customer_name"].strip()
        if not city and (doc.get("customer_city") or "").strip():
            city = doc["customer_city"].strip()

    return {
        "customer": {
            "name": name,
            "city": city,
            "invoice_count": len(docs),
            "total_spend": round(total, 2),
            "last_invoice_at": last_at,
            # firm_ids only in the IE1 owner view (L5): in NJ the key itself
            # would disclose the second firm's existence for shared callers.
            **({"firm_ids": firm_ids} if firm == "IE1" else {}),
        }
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
        inbound_match(key),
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


@router.post("/{phone}/template")
async def send_template(
    phone: str,
    spec: TemplateSpec,
    current_user: dict = Depends(require_admin),
):
    """Send an approved template. This is the only way in once the window shut.

    Outside the 24-hour window Meta refuses free-form text, so a template is not
    a nicety: it is how a reply is physically possible. The template must already
    be APPROVED, because sending a PENDING one is rejected by Meta with an error
    that reads like our bug rather than a missing review.
    """
    _require_lane()
    key = _clean_phone(phone)

    template_name = (spec.template_name or "").strip()
    language = (spec.language or "").strip()
    if not template_name or not language:
        raise HTTPException(status_code=400, detail="Template name and language are required.")

    opted = await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0})
    if opted:
        raise HTTPException(
            status_code=400,
            detail="This person asked to stop. A template to an opt-out is not allowed.",
        )

    try:
        raw_templates = await list_templates()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    shaped = [shape_template(raw) for raw in (raw_templates or [])]
    by_name = [t for t in shaped if (t.get("name") or "") == template_name]
    if not by_name:
        raise HTTPException(
            status_code=404,
            detail=f"No template named {template_name!r} exists on this account.",
        )
    chosen = next((t for t in by_name if (t.get("language") or "") == language), by_name[0])
    if not chosen.get("approved"):
        reason = chosen.get("status_meaning") or chosen.get("rejection_meaning") or ""
        raise HTTPException(
            status_code=400,
            detail=(
                f"Template {template_name!r} is {chosen.get('status') or 'UNKNOWN'}, "
                f"not APPROVED. {reason}".strip()
            ),
        )

    parameters = [str(p) for p in (spec.parameters or [])]
    payload = template_payload(to_e164(key), template_name, language, parameters)

    record: Dict[str, Any] = {
        "phone": key,
        "direction": "out",
        "kind": "message",
        # Fill the placeholders with what Meta actually delivered, and keep the
        # raw parameters beside it for auditability.
        "text": render_template_text(chosen.get("body_text"), parameters) or template_name,
        "parameters": parameters,
        "template_name": template_name,
        "template_language": language,
        "staff": (current_user or {}).get("username"),
        "created_at": now_iso(),
        "sent_at": None,
        "status": "sending",
    }

    try:
        result = await send(payload, category=chosen.get("category"))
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

    last_inbound = await database.db.whatsapp_events.find_one(
        inbound_match(key),
        {"_id": 0, "received_at": 1},
        sort=[("received_at", -1)],
    )
    return {
        "sent": True,
        "message_id": result.get("message_id"),
        "window": window_state((last_inbound or {}).get("received_at")),
    }


@router.post("/{phone}/draft-reply")
async def draft_reply(
    phone: str,
    current_user: dict = Depends(require_admin),
):
    """One-click AI draft, filled into the composer for a human to send.

    Nothing leaves the building here: the draft is returned, not sent, and the
    human still presses Send. Capped at 10 drafts per number per hour so a
    stuck clicker cannot burn the owner's AI key.
    """
    _require_lane()
    key = _clean_phone(phone)

    opted = await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0})
    if opted:
        raise HTTPException(status_code=400, detail="This person asked to stop.")

    hour_ago = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    recent = await database.db.whatsapp_ai_drafts.count_documents(
        {"phone": key, "created_at": {"$gte": hour_ago}}
    )
    if recent >= DRAFT_HOURLY_CAP:
        raise HTTPException(
            status_code=429,
            detail=f"AI draft limit of {DRAFT_HOURLY_CAP} per hour reached for this chat.",
        )

    inbound = [
        d async for d in database.db.whatsapp_events.find(
            inbound_match(key),
            {"_id": 0, "text": 1, "message_type": 1, "received_at": 1},
        ).sort("received_at", -1).limit(12)
    ]
    outbound = [
        d async for d in database.db.whatsapp_messages.find(
            {"phone": key}, {"_id": 0, "text": 1, "direction": 1, "sent_at": 1}
        ).sort("created_at", -1).limit(12)
    ]
    thread = build_thread(list(reversed(inbound)), list(reversed(outbound)))
    meta = await _conversation_meta(key)
    wa_name = meta.get("wa_name") or (inbound[0].get("profile_name") if inbound else "") or ""

    prompt = build_draft_prompt(thread["messages"], wa_name)
    try:
        from app.services.rag_service import _openai_text

        draft = await _openai_text(
            instructions=DRAFT_SYSTEM_PROMPT,
            prompt=prompt,
            max_output_tokens=300,
            reasoning_effort="none",
        )
    except Exception as exc:  # noqa: BLE001 - the AI lane is a convenience, never a 500 for the inbox
        raise HTTPException(status_code=502, detail=f"AI draft failed: {exc}") from exc

    draft = (draft or "").strip()
    if not draft:
        raise HTTPException(status_code=502, detail="AI returned an empty draft.")

    await database.db.whatsapp_ai_drafts.insert_one(
        {"phone": key, "created_at": now_iso(),
         "by": (current_user or {}).get("username"), "model_hint": "provider-default"}
    )
    return {"draft": draft}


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


# ── conversation meta: assignment, status, notes ───────────────────────────
# These routes live on their own router (prefix /whatsapp/conversations) so the
# existing /whatsapp/inbox routes keep their exact contract. The integrator
# includes this router next to the inbox router in server.py.


@conversations_router.get("/{phone}/meta")
async def get_conversation_meta(
    phone: str,
    current_user: dict = Depends(require_billing_view),
):
    """Assignment, status and internal notes for one conversation."""
    key = _clean_phone(phone)
    doc = await _meta_doc(key)
    notes = [
        note async for note in database.db.whatsapp_notes.find(
            {"phone": key}, {"_id": 0}
        )
    ]
    notes.sort(key=lambda n: str(n.get("created_at") or ""), reverse=True)
    return {
        "assigned_to": doc.get("assigned_to"),
        "status": doc.get("status") or "open",
        "notes": notes,
    }


@conversations_router.post("/{phone}/assign")
async def assign_conversation(
    phone: str,
    spec: MetaAssignSpec,
    current_user: dict = Depends(require_admin),
):
    """Assign a staff member, or clear the assignment when assignee is null."""
    key = _clean_phone(phone)
    assignee = (spec.assignee or "").strip() or None
    if assignee:
        user = await database.db.users.find_one(
            {"username": assignee, "deleted_at": None},
            {"_id": 0, "username": 1},
        )
        if not user:
            raise HTTPException(status_code=400, detail="That user does not exist.")
    now = now_iso()
    await database.db.whatsapp_conversation_meta.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "assigned_to": assignee, "updated_at": now},
            "$setOnInsert": {"status": "open", "created_at": now},
        },
        upsert=True,
    )
    return {"assigned_to": assignee}


@conversations_router.post("/{phone}/status")
async def set_conversation_status(
    phone: str,
    spec: MetaStatusSpec,
    current_user: dict = Depends(require_admin),
):
    """Move a conversation between open, pending and closed."""
    key = _clean_phone(phone)
    value = (spec.status or "").strip().lower()
    if value not in META_STATUSES:
        raise HTTPException(
            status_code=400,
            detail="Status must be open, pending or closed.",
        )
    now = now_iso()
    await database.db.whatsapp_conversation_meta.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "status": value, "updated_at": now},
            "$setOnInsert": {"assigned_to": None, "created_at": now},
        },
        upsert=True,
    )
    return {"status": value}


@conversations_router.post("/{phone}/notes")
async def add_conversation_note(
    phone: str,
    spec: MetaNoteSpec,
    current_user: dict = Depends(require_admin),
):
    """Add an internal note. Never sent to the customer."""
    key = _clean_phone(phone)
    body = (spec.body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="Note body cannot be empty.")
    if len(body) > 2000:
        raise HTTPException(
            status_code=400,
            detail="Note body must be 2000 characters or fewer.",
        )
    now = now_iso()
    note = {
        "id": str(uuid.uuid4()),
        "phone": key,
        "body": body,
        "author": (current_user or {}).get("username"),
        "created_at": now,
    }
    await database.db.whatsapp_notes.insert_one(dict(note))
    await database.db.whatsapp_conversation_meta.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "updated_at": now},
            "$setOnInsert": {"status": "open", "assigned_to": None, "created_at": now},
        },
        upsert=True,
    )
    return note


@conversations_router.delete("/{phone}/notes/{note_id}")
async def delete_conversation_note(
    phone: str,
    note_id: str,
    current_user: dict = Depends(require_admin),
):
    """Delete one internal note. A missing id is a 404, not a silent success."""
    key = _clean_phone(phone)
    result = await database.db.whatsapp_notes.delete_one({"id": note_id, "phone": key})
    if getattr(result, "deleted_count", 0) == 0:
        raise HTTPException(status_code=404, detail="Note not found.")
    return {"deleted": True, "id": note_id}


@router.get("/media/{message_id}")
async def get_inbound_media(
    message_id: str,
    download: int = Query(0, ge=0, le=1),
    current_user: dict = Depends(require_billing_view),
):
    """Serve one inbound attachment: inline by default, download=1 as a file.

    Prefers the R2 copy the webhook task saved; falls back to fetching from Meta
    on demand while the media id is still alive; otherwise says honestly that
    nothing was captured (messages that arrived before media saving existed have
    no media id at all and cannot be recovered, Meta keeps no per-message
    history to ask).
    """
    event = await database.db.whatsapp_events.find_one(
        {"message_id": message_id}, {"_id": 0}
    )
    if not event:
        raise HTTPException(status_code=404, detail="Message not found.")

    media_url = str(event.get("media_url") or "")
    data = None
    content_type = "application/octet-stream"
    ext = str(event.get("media_ext") or "bin")

    if media_url.startswith("/api/images/"):
        key = media_url[len("/api/images/"):]
        try:
            import asyncio as _asyncio

            from app.config import Config
            from app.services.r2_service import get_r2_client

            client = get_r2_client()
            obj = await _asyncio.to_thread(
                client.get_object, Bucket=Config.R2_BUCKET_NAME, Key=key
            )
            data = await _asyncio.to_thread(obj["Body"].read)
            content_type = obj.get("ContentType") or content_type
            if "." in key:
                ext = key.rsplit(".", 1)[-1]
        except Exception as exc:  # noqa: BLE001 - fall through to the Meta fetch
            logging.warning("media R2 read failed for %s: %s", key, exc)
            data = None

    if data is None and event.get("media_id"):
        from app.services.meta_whatsapp_service import fetch_inbound_media

        fetched = await fetch_inbound_media(event.get("media_id"))
        if fetched:
            data, content_type, ext = fetched

    if data is None:
        raise HTTPException(
            status_code=404,
            detail=(
                "This media was not saved (it arrived before media saving was "
                "enabled) or Meta has expired it."
            ),
        )

    import io as _io

    from fastapi.responses import StreamingResponse

    disposition = (
        f'attachment; filename="whatsapp-{str(message_id)[-8:].replace(chr(47), "")}.{ext}"'
        if download
        else "inline"
    )
    return StreamingResponse(
        _io.BytesIO(data),
        media_type=content_type,
        headers={"Content-Disposition": disposition},
    )
