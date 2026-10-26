"""Guided menu flows for incoming WhatsApp messages.

This is the AiSensy-style chatbot: instead of one keyword in and one reply out,
a flow sends a menu and remembers, for a short while, that it is waiting for the
customer to pick an option. That memory is the whole risk. A state machine can
get stuck, can answer a stop message, or can hold a conversation open long after
the customer walked away.

So the flow shares every guard the plain automation runner already enforces:

1. Only a real inbound message can start or advance a flow.
2. A stop/opt-out is never answered by a flow.
3. A flow state expires after 15 minutes, so nothing stays half-open.
4. The same shared cooldown and hourly budget gate every send, so a flow cannot
   send more often than a keyword rule can.

The webhook calls :func:`maybe_flow_reply`, which must never raise: Meta retries
a failed webhook for days, and a broken flow must not turn one message into a
week of retries.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

from app import database
from app.services.meta_whatsapp_service import (
    meta_configured,
    send,
    text_payload,
    to_e164,
)
from app.services.whatsapp_automation_service import (
    IST,
    budget_left,
    cooldown_active,
    match_rule,
    normalise,
    within_hours,
)
from app.services.whatsapp_inbox_service import thread_key

logger = logging.getLogger(__name__)

# How long a menu stays open waiting for a choice.
STATE_TTL_MINUTES = 15

MIN_OPTIONS = 2
MAX_OPTIONS = 8

# A flow never answers these. The opt-out handler owns them. Kept as a local copy
# so this module does not import the webhook router (same list as the runner).
STOP_WORDS = {
    "stop", "બંધ", "બંધ કરો", "unsubscribe", "optout", "opt-out", "no thanks",
    "band karo", "mat bhejo",
}


def is_stop_message(text: Any) -> bool:
    body = " ".join(str(text or "").lower().split())
    return any(body == word or body.startswith(word + " ") for word in STOP_WORDS)


# ── validation ──────────────────────────────────────────────────────────────

def _is_clock(value: Any) -> bool:
    try:
        datetime.strptime(str(value), "%H:%M")
        return True
    except (TypeError, ValueError):
        return False


def validate_flow(spec: Dict[str, Any]) -> Dict[str, Any]:
    """Return a clean flow payload or raise ValueError with a human message.

    Every rejection here is a flow that would either never fire or fire into a
    conversation the customer cannot escape. A ValueError (not an HTTPException)
    keeps the service usable from the webhook and the router alike.
    """
    spec = spec or {}

    triggers = [str(k).strip() for k in (spec.get("trigger_keywords") or []) if str(k).strip()]
    if not triggers:
        raise ValueError("Add at least one trigger keyword. A flow with none would never fire.")

    menu_text = str(spec.get("menu_text") or "").strip()
    if not menu_text:
        raise ValueError("The menu text is empty, so the flow would send nothing.")

    raw_options = spec.get("options") or []
    if not isinstance(raw_options, list):
        raise ValueError("Options must be a list of label and reply rows.")
    if len(raw_options) < MIN_OPTIONS or len(raw_options) > MAX_OPTIONS:
        raise ValueError(
            f"A flow needs between {MIN_OPTIONS} and {MAX_OPTIONS} options."
        )

    options: List[Dict[str, Any]] = []
    seen_labels = set()
    for option in raw_options:
        option = option or {}
        label = str(option.get("label") or "").strip()
        reply = str(option.get("reply_text") or "").strip()
        if not label:
            raise ValueError("Every option needs a label, otherwise the customer cannot pick it.")
        if not reply:
            raise ValueError(
                f"Option '{label}' has no reply text, so picking it would send nothing."
            )
        folded = normalise(label)
        if folded in seen_labels:
            raise ValueError(f"Option label '{label}' is used more than once.")
        seen_labels.add(folded)
        keywords = [
            str(k).strip() for k in (option.get("keywords") or []) if str(k).strip()
        ]
        options.append({"label": label, "keywords": keywords, "reply_text": reply})

    hours_from = spec.get("hours_from") or None
    hours_to = spec.get("hours_to") or None
    for label, value in (("hours_from", hours_from), ("hours_to", hours_to)):
        if value and not _is_clock(value):
            raise ValueError(f"{label} must look like 09:30.")
    if bool(hours_from) != bool(hours_to):
        raise ValueError("Set both hours_from and hours_to, or neither for all day.")

    return {
        "name": str(spec.get("name") or "").strip(),
        "trigger_keywords": triggers,
        "menu_text": menu_text,
        "options": options,
        "fallback_reply": str(spec.get("fallback_reply") or "").strip(),
        "hours_from": hours_from,
        "hours_to": hours_to,
        "enabled": bool(spec.get("enabled", True)),
        "priority": int(spec.get("priority") or 100),
    }


# ── matching ────────────────────────────────────────────────────────────────

def is_flow_active(flow: Dict[str, Any], now: Optional[datetime] = None) -> bool:
    """Business hours check for a flow. Missing hours means always."""
    return within_hours(
        {"active_from": (flow or {}).get("hours_from"), "active_to": (flow or {}).get("hours_to")},
        now,
    )


def _priority(flow: Dict[str, Any]) -> int:
    try:
        return int((flow or {}).get("priority") or 100)
    except (TypeError, ValueError):
        return 100


def find_flow_for_inbound(
    flows: List[Dict[str, Any]],
    text: str,
    now: Optional[datetime] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Highest priority enabled flow whose trigger matches, else (None, None).

    Trigger matching reuses match_rule's contains semantics, so a flow keyword
    behaves exactly like an automation keyword.
    """
    usable = [f for f in (flows or []) if f and f.get("enabled", True)]
    usable.sort(key=_priority)
    for flow in usable:
        if not is_flow_active(flow, now):
            continue
        if match_rule({"keywords": flow.get("trigger_keywords") or []}, text):
            return flow, None
    return None, None


def option_for_reply(flow: Dict[str, Any], text: str) -> Optional[Dict[str, Any]]:
    """The option a customer picked, matched on its label or its keywords."""
    if not flow:
        return None
    for option in flow.get("options") or []:
        keywords = [option.get("label")] + list(option.get("keywords") or [])
        if match_rule({"keywords": keywords}, text):
            return option
    return None


# ── runner ──────────────────────────────────────────────────────────────────

async def _recent_sends() -> int:
    since = (datetime.now(IST) - timedelta(hours=1)).isoformat()
    return await database.db.whatsapp_automation_log.count_documents(
        {"sent_at": {"$gte": since}}
    )


def _parse_moment(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=IST)
    return moment


async def _send_and_record(
    key: str,
    text: str,
    flow: Dict[str, Any],
    action: str,
) -> bool:
    """Send one flow reply and record it exactly like the automation runner does."""
    result = await send(text_payload(to_e164(key), text))
    now = datetime.now(IST).isoformat()

    await database.db.whatsapp_messages.insert_one(
        {
            "phone": key,
            "direction": "out",
            "kind": "message",
            "text": text,
            "staff": "chatbot",
            "flow_id": flow.get("id"),
            "message_id": result.get("message_id"),
            "status": "sent",
            "created_at": now,
            "sent_at": now,
        }
    )
    await database.db.whatsapp_conversations.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "last_auto_reply_at": now, "updated_at": now},
            "$setOnInsert": {"status": "open", "created_at": now},
        },
        upsert=True,
    )
    await database.db.whatsapp_automation_log.insert_one(
        {
            "phone": key,
            "kind": "flow",
            "flow_id": flow.get("id"),
            "flow_name": flow.get("name"),
            "action": action,
            "inbound_text": str(text)[:200],
            "reply_text": text[:400],
            "message_id": result.get("message_id"),
            "sent_at": now,
        }
    )
    return True


async def maybe_flow_reply(phone_raw: Any, text: Any) -> bool:
    """Advance a flow for one inbound message. True means handled (stop here).

    Guards are applied in this order: opt-out/stop, an open flow state, then the
    shared cooldown and hourly budget, then a fresh trigger. Never raises.
    """
    try:
        if not meta_configured():
            return False

        key = thread_key(phone_raw)
        if not key or not str(text or "").strip():
            return False

        # The opt-out handler owns stop messages. A flow must never confirm a
        # subscription the customer just cancelled.
        if is_stop_message(text):
            return False

        if await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0, "phone": 1}):
            return False

        now = datetime.now(IST)

        # ── an open menu waiting for a choice ───────────────────────────────
        state = await database.db.whatsapp_flow_states.find_one(
            {"phone": key}, {"_id": 0, "phone": 1, "flow_id": 1, "expires_at": 1}
        )
        if state:
            expires = _parse_moment(state.get("expires_at"))
            if expires and expires >= now:
                flow = await database.db.whatsapp_flows.find_one(
                    {"id": state.get("flow_id")}, {"_id": 0}
                )
                option = option_for_reply(flow, text) if flow else None
                if flow and option:
                    reply = str(option.get("reply_text") or "").strip()
                    if not reply:
                        return False
                    await database.db.whatsapp_flow_states.delete_one({"phone": key})
                    return await _send_and_record(key, reply, flow, "option")
                if flow and str(flow.get("fallback_reply") or "").strip():
                    fallback = str(flow["fallback_reply"]).strip()
                    await database.db.whatsapp_flow_states.delete_one({"phone": key})
                    return await _send_and_record(key, fallback, flow, "fallback")
                # Nothing matched and the flow has no fallback: let the plain
                # automations have a look at this message.
                return False
            # Expired menu: it is over, so clear it and carry on.
            await database.db.whatsapp_flow_states.delete_one({"phone": key})

        # ── shared cooldown and budget ──────────────────────────────────────
        conversation = await database.db.whatsapp_conversations.find_one(
            {"phone": key}, {"_id": 0, "last_auto_reply_at": 1}
        ) or {}
        if cooldown_active(conversation.get("last_auto_reply_at")):
            return False

        if budget_left(await _recent_sends()) <= 0:
            logger.warning("Flow hourly budget exhausted; skipping menu to %s", key)
            return False

        # ── a fresh trigger ─────────────────────────────────────────────────
        flows = [doc async for doc in database.db.whatsapp_flows.find({"enabled": True}, {"_id": 0})]
        flow, _ = find_flow_for_inbound(flows, text, now)
        if not flow:
            return False

        menu = str(flow.get("menu_text") or "").strip()
        if not menu:
            return False

        logger.info("Flow '%s' sent a menu to %s", flow.get("name"), key)
        handled = await _send_and_record(key, menu, flow, "trigger")

        if handled:
            # Open the menu only once the text is on its way: a send failure
            # must not leave a state waiting for a choice the customer never
            # saw. (This guard was documented but missing.)
            expires_at = (now + timedelta(minutes=STATE_TTL_MINUTES)).isoformat()
            await database.db.whatsapp_flow_states.update_one(
                {"phone": key},
                {"$set": {"phone": key, "flow_id": flow.get("id"), "expires_at": expires_at,
                          "updated_at": now.isoformat()}},
                upsert=True,
            )
        return handled
    except Exception as exc:  # noqa: BLE001 - a webhook must never fail on this
        logger.warning("Flow reply failed: %s", exc)
        return False
