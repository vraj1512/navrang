"""Inbox helpers: the 24-hour rule, thread shaping, previews.

The single hard constraint of a WhatsApp inbox is Meta's customer service
window: a free-form reply is only allowed within 24 hours of the customer's last
message to you. After that, only an approved template can be sent. A chat UI
that ignores this looks like it works and then fails on every send, so the
window is computed here and enforced on the server, not just greyed out in the
browser.

Pure functions so the window boundary can be tested without waiting a day.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.utils.datetime_utils import get_ist_now_isoformat

# Meta's documented customer service window.
WINDOW_HOURS = 24

PREVIEW_CHARS = 90


def parse_timestamp(value: Any) -> Optional[datetime]:
    """Accept the ISO strings this app stores, with or without a timezone."""
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value).strip().replace("Z", "+00:00")
    for candidate in (text, text[:19]):
        try:
            parsed = datetime.fromisoformat(candidate)
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def window_state(last_inbound_at: Any, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Is a free-form reply still allowed, and how long is left?

    A missing inbound timestamp means the customer never wrote to us, so the
    window was never opened and only a template can start the conversation.
    """
    now = now or datetime.now(timezone.utc)
    last = parse_timestamp(last_inbound_at)
    if last is None:
        return {
            "open": False,
            "expires_at": None,
            "minutes_left": 0,
            "reason": "They have never messaged us, so only a template can start this.",
        }

    expires = last + timedelta(hours=WINDOW_HOURS)
    remaining = (expires - now).total_seconds()
    if remaining <= 0:
        return {
            "open": False,
            "expires_at": expires.isoformat(),
            "minutes_left": 0,
            "reason": (
                f"They last wrote more than {WINDOW_HOURS} hours ago. WhatsApp only "
                "allows a template now, not a free reply."
            ),
        }
    return {
        "open": True,
        "expires_at": expires.isoformat(),
        "minutes_left": int(remaining // 60),
        "reason": "",
    }


def preview_text(text: Any, limit: int = PREVIEW_CHARS) -> str:
    """One-line preview for the conversation list."""
    clean = " ".join(str(text or "").split())
    if len(clean) <= limit:
        return clean
    return clean[: limit - 1].rstrip() + "\u2026"


def thread_key(value: Any) -> str:
    """Digits-only phone, so one customer is one thread whatever shape arrived."""
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def shape_conversation(
    phone: str,
    last_text: Any,
    last_at: Any,
    wa_name: Any,
    unread: int,
    meta: Optional[Dict[str, Any]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """One row for the inbox list.

    `unread` is counted by the caller from the event log, because that log is
    the only place inbound messages actually live. Deriving it here from a
    stored counter meant a missed webhook silently lost the badge.
    """
    meta = meta or {}
    window = window_state(last_at, now)
    return {
        "phone": phone,
        "wa_name": wa_name or meta.get("wa_name") or "",
        "last_text": preview_text(last_text),
        "last_at": last_at,
        "unread": max(0, int(unread or 0)),
        "status": meta.get("status") or "open",
        "assigned_to": meta.get("assigned_to"),
        "window": window,
        "can_reply": window["open"],
        "note_count": int(meta.get("note_count") or 0),
    }


def build_thread(
    inbound: list,
    outbound: list,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Merge inbound webhook events with our own replies and notes, oldest first.

    Inbound lives in whatsapp_events because that is where Meta's webhook put it.
    Outbound and notes live in whatsapp_messages. Keeping one source each means
    the thread works for messages that arrived before the inbox existed.
    """
    rows = []
    for event in inbound:
        rows.append(
            {
                "direction": "in",
                "kind": "message",
                "text": event.get("text") or "",
                "at": event.get("received_at"),
                "message_id": event.get("message_id"),
                "staff": None,
                "status": None,
            }
        )
    for message in outbound:
        rows.append(
            {
                "direction": message.get("direction") or "out",
                "kind": message.get("kind") or "message",
                "text": message.get("text") or "",
                "at": message.get("sent_at") or message.get("created_at"),
                "message_id": message.get("message_id"),
                "staff": message.get("staff"),
                "status": message.get("status"),
                "error": message.get("error"),
            }
        )

    rows.sort(key=lambda r: str(r.get("at") or ""))
    last_inbound = None
    for row in rows:
        if row["direction"] == "in":
            last_inbound = row["at"]
    return {"messages": rows, "last_inbound_at": last_inbound}


def now_iso() -> str:
    return get_ist_now_isoformat()
