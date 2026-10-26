"""Runs the keyword rules when a customer writes in.

Called from the webhook, so it must never raise: Meta retries a failed webhook
for up to seven days, and a bad rule would turn one message into a week of
retries. Every failure is logged and swallowed.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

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
    merge_tag,
    pick_rule,
    rule_actions,
)
from app.services.whatsapp_inbox_service import thread_key

logger = logging.getLogger(__name__)

# A webhook is a courtesy call to the owner's other systems. It gets five
# seconds and no retries, and the reply never waits behind it.
WEBHOOK_TIMEOUT_SECONDS = 5.0

# Words that mean stop. A rule must never answer these; the opt-out handler owns
# them. Kept as a local copy so this module does not import the webhook router.
STOP_WORDS = {
    "stop", "બંધ", "બંધ કરો", "unsubscribe", "optout", "opt-out", "no thanks",
    "band karo", "mat bhejo",
}


def is_stop_message(text: str) -> bool:
    body = " ".join(str(text or "").lower().split())
    return any(body == word or body.startswith(word + " ") for word in STOP_WORDS)


async def _recent_sends() -> int:
    since = (datetime.now(IST) - timedelta(hours=1)).isoformat()
    return await database.db.whatsapp_automation_log.count_documents(
        {"sent_at": {"$gte": since}}
    )


# ---------------------------------------------------------------------------
# Side actions. Each one upserts the same meta collection the inbox and the
# contacts drawer write to, so anything an automation adds shows up on those
# screens without a second code path.
# ---------------------------------------------------------------------------


async def _apply_tag(key: str, tag: str, now: str) -> None:
    """Add one tag to the contact's meta row, upserting it if needed."""
    doc = await database.db.whatsapp_contact_meta.find_one(
        {"phone": key}, {"_id": 0, "tags": 1}
    )
    tags = merge_tag((doc or {}).get("tags"), tag)
    await database.db.whatsapp_contact_meta.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "tags": tags, "updated_at": now},
            "$setOnInsert": {"custom": {}, "display_name": "", "created_at": now},
        },
        upsert=True,
    )


async def _apply_assign(key: str, assignee: str, now: str) -> None:
    """Set the conversation's assignee, upserting the meta row if needed."""
    await database.db.whatsapp_conversation_meta.update_one(
        {"phone": key},
        {
            "$set": {"phone": key, "assigned_to": assignee, "updated_at": now},
            "$setOnInsert": {"status": "open", "created_at": now},
        },
        upsert=True,
    )


async def _deliver_webhook(url: str, payload: Dict[str, Any]) -> None:
    """POST the payload once, with no retries. Raises on any failure; the
    caller swallows it so a dead endpoint can never break the reply."""
    import httpx

    async with httpx.AsyncClient(timeout=WEBHOOK_TIMEOUT_SECONDS) as client:
        await client.post(url, json=payload)


async def maybe_auto_reply(phone_raw: Any, text: Any) -> Optional[Dict[str, Any]]:
    """Send one automatic reply if a rule fires and every guard allows it."""
    try:
        if not meta_configured():
            return None

        key = thread_key(phone_raw)
        if not key or not str(text or "").strip():
            return None

        # The opt-out handler owns stop messages. Replying to one would confirm
        # the subscription the customer just cancelled.
        if is_stop_message(text):
            return None

        if await database.db.whatsapp_optouts.find_one({"phone": key}, {"_id": 0, "phone": 1}):
            return None

        conversation = await database.db.whatsapp_conversations.find_one(
            {"phone": key}, {"_id": 0, "last_auto_reply_at": 1}
        ) or {}
        if cooldown_active(conversation.get("last_auto_reply_at")):
            return None

        if budget_left(await _recent_sends()) <= 0:
            logger.warning("Automation hourly budget exhausted; skipping reply to %s", key)
            return None

        rules = [
            doc
            async for doc in database.db.whatsapp_automations.find({"enabled": True}, {"_id": 0})
        ]
        rule = pick_rule(rules, text)
        if not rule:
            return None

        actions = rule_actions(rule)
        if not actions:
            return None

        now = datetime.now(IST).isoformat()
        message_id = None
        replies = 0
        # Webhooks wait until the reply is away: a customer must never be held
        # up by someone else's server. Everything else runs in the owner's
        # order.
        webhooks: List[Dict[str, Any]] = []

        for action in actions:
            kind = action.get("type")
            if kind == "reply":
                if replies:
                    # Validation allows only one, but a hand-edited document
                    # must not be able to send twice.
                    continue
                body = str(action.get("text") or "").strip()
                if not body:
                    continue
                result = await send(text_payload(to_e164(key), body))
                message_id = result.get("message_id")
                replies += 1
                await database.db.whatsapp_messages.insert_one(
                    {
                        "phone": key,
                        "direction": "out",
                        "kind": "message",
                        "text": body,
                        "staff": "automation",
                        "rule_id": rule.get("id"),
                        "message_id": message_id,
                        "status": "sent",
                        "created_at": now,
                        "sent_at": now,
                    }
                )
                await database.db.whatsapp_conversations.update_one(
                    {"phone": key},
                    {"$set": {"phone": key, "last_auto_reply_at": now, "updated_at": now},
                     "$setOnInsert": {"status": "open", "created_at": now}},
                    upsert=True,
                )
                await database.db.whatsapp_automation_log.insert_one(
                    {
                        "phone": key,
                        "rule_id": rule.get("id"),
                        "rule_name": rule.get("name"),
                        "inbound_text": str(text)[:200],
                        "reply_text": body[:400],
                        "message_id": message_id,
                        "sent_at": now,
                    }
                )
            elif kind == "tag_contact":
                try:
                    await _apply_tag(key, str(action.get("tag") or ""), now)
                except Exception as exc:  # noqa: BLE001 - a side action must not abort
                    logger.warning("Automation tag action failed for %s: %s", key, exc)
            elif kind == "assign":
                try:
                    await _apply_assign(key, str(action.get("assignee") or ""), now)
                except Exception as exc:  # noqa: BLE001 - a side action must not abort
                    logger.warning("Automation assign action failed for %s: %s", key, exc)
            elif kind == "webhook":
                webhooks.append(action)

        for action in webhooks:
            try:
                await _deliver_webhook(
                    str(action.get("url") or ""),
                    {
                        "phone": key,
                        "text": str(text),
                        "rule_id": rule.get("id"),
                        "rule_name": rule.get("name"),
                        "at": datetime.now(IST).isoformat(),
                    },
                )
            except Exception as exc:  # noqa: BLE001 - a webhook must never break the reply
                logger.warning("Automation webhook failed for %s: %s", key, exc)

        kinds = [a.get("type") for a in actions]
        if replies:
            logger.info("Automation '%s' replied to %s", rule.get("name"), key)
        else:
            logger.info("Automation '%s' ran side actions for %s", rule.get("name"), key)
        return {"rule": rule.get("name"), "message_id": message_id, "actions": kinds}
    except Exception as exc:  # noqa: BLE001 - a webhook must never fail on this
        logger.warning("Auto reply failed: %s", exc)
        return None
