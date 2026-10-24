"""Runs the keyword rules when a customer writes in.

Called from the webhook, so it must never raise: Meta retries a failed webhook
for up to seven days, and a bad rule would turn one message into a week of
retries. Every failure is logged and swallowed.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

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
    pick_rule,
)
from app.services.whatsapp_inbox_service import thread_key

logger = logging.getLogger(__name__)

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

        reply = str(rule.get("reply_text") or "").strip()
        if not reply:
            return None

        result = await send(text_payload(to_e164(key), reply))
        now = datetime.now(IST).isoformat()

        await database.db.whatsapp_messages.insert_one(
            {
                "phone": key,
                "direction": "out",
                "kind": "message",
                "text": reply,
                "staff": "automation",
                "rule_id": rule.get("id"),
                "message_id": result.get("message_id"),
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
                "reply_text": reply[:400],
                "message_id": result.get("message_id"),
                "sent_at": now,
            }
        )
        logger.info("Automation '%s' replied to %s", rule.get("name"), key)
        return {"rule": rule.get("name"), "message_id": result.get("message_id")}
    except Exception as exc:  # noqa: BLE001 - a webhook must never fail on this
        logger.warning("Auto reply failed: %s", exc)
        return None
