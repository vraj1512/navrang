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
from typing import Any, Dict, List, Optional

from app.utils.datetime_utils import get_ist_now_isoformat

# Meta's documented customer service window.
WINDOW_HOURS = 24

PREVIEW_CHARS = 90


def render_template_text(body: Any, parameters: list) -> str:
    """Substitute {{n}} placeholders so our thread reads what the customer got.

    The stored thread previously kept the template SOURCE text, so staff saw
    raw {{1}} where the customer saw the filled greeting.
    """
    text = str(body or "")
    for index, value in enumerate(parameters or [], start=1):
        for form in (f"{{{{{index}}}}}", f"{{{{ {index} }}}}"):
            text = text.replace(form, str(value))
    return text

# How a body-less inbound reads in the thread. The two legacy anchors in
# production are a "reaction" and an "image"; "(no text)" described neither.
MEDIA_LABELS = {
    "image": "Photo",
    "video": "Video",
    "audio": "Voice note",
    "sticker": "Sticker",
    "document": "Document",
    "location": "Location",
    "contact": "Contact card",
    "reaction": "Reaction",
}


def message_type_label(message_type: Any, fallback: str = "Message without text") -> str:
    """Human label for an inbound message that carries no text body."""
    return MEDIA_LABELS.get(str(message_type or "").strip().lower(), fallback)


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
    last_message_type: Any = None,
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
        # A media reaction or photo has no text: say what it WAS.
        "last_text": preview_text(last_text) or message_type_label(last_message_type),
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
    status_events: Optional[list] = None,
) -> Dict[str, Any]:
    """Merge inbound webhook events with our own replies and notes, oldest first.

    Inbound lives in whatsapp_events because that is where Meta's webhook put it.
    Outbound and notes live in whatsapp_messages. Keeping one source each means
    the thread works for messages that arrived before the inbox existed.

    `status_events` are the delivery receipts Meta sends back later (kind
    "status" rows in the same collection). Sending only proves Meta accepted the
    message; only a receipt proves it arrived, so the latest receipt replaces the
    optimistic "sent" we wrote at send time.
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
                "message_type": event.get("message_type"),
                "media_url": event.get("media_url"),
                "media_id": event.get("media_id"),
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

    apply_delivery_receipts(rows, status_events or [])

    rows.sort(key=lambda r: str(r.get("at") or ""))
    last_inbound = None
    for row in rows:
        if row["direction"] == "in":
            last_inbound = row["at"]
    return {"messages": rows, "last_inbound_at": last_inbound}


DRAFT_SYSTEM_PROMPT = (
    "You are the front desk of Navrang Jewellers, a jewellery shop in "
    "Junagadh, India. Reply to the customer's WhatsApp message as a short, "
    "warm shop assistant (1-3 sentences). Match the language and script they "
    "wrote in: Gujarati message gets Gujarati reply, Hindi gets Hindi, English "
    "gets English. Never invent prices, stock or delivery dates. If they ask "
    "about an order, ask for the invoice number. If unsure, invite them to "
    "visit the showroom. Output ONLY the reply text, nothing else."
)


def build_draft_prompt(messages: list, wa_name: str = "") -> str:
    """Transcript for the AI draft. Pure so the prompt is unit-testable."""
    lines = []
    for row in messages[-12:]:
        who = "Customer" if row.get("direction") == "in" else "Shop"
        text = str(row.get("text") or "").strip()
        if not text:
            continue
        lines.append(f"{who}: {text}")
    transcript = "\n".join(lines) if lines else "(no messages yet)"
    name = f" (customer name: {wa_name})" if wa_name else ""
    return f"Conversation{name}:\n{transcript}"


def now_iso() -> str:
    return get_ist_now_isoformat()


# Meta sends delivery receipts as separate webhook events carrying only the
# message id, so a receipt can only be joined back to the row we stored at send
# time by that id. Pure functions so the join is testable without a database.

RECEIPT_STATUSES = ("sent", "delivered", "read", "failed")


def latest_delivery_status(status_events: list) -> Dict[str, Dict[str, Any]]:
    """Newest receipt per message id, from a list of kind="status" events."""
    latest: Dict[str, Dict[str, Any]] = {}
    for event in status_events or []:
        message_id = event.get("message_id")
        if not message_id:
            continue
        status = (event.get("status") or "").lower()
        if status not in RECEIPT_STATUSES:
            continue
        at = event.get("received_at") or event.get("timestamp")
        previous = latest.get(message_id)
        # >= so equal timestamps resolve to the later event in the list, which
        # is insertion order out of the events query.
        if previous is None or str(at or "") >= str(previous.get("at") or ""):
            latest[message_id] = {
                "status": status,
                "error_code": event.get("error_code"),
                "error_title": event.get("error_title"),
                "at": at,
            }
    return latest


def apply_delivery_receipts(rows: list, status_events: list) -> list:
    """Upgrade outbound rows with the latest delivery receipt, in place.

    Returns the same list so the caller can chain. Rows without a matching
    receipt keep whatever status they were stored with.
    """
    receipts = latest_delivery_status(status_events)
    if not receipts:
        return rows
    for row in rows:
        if row.get("direction") != "out":
            continue
        receipt = receipts.get(row.get("message_id"))
        if not receipt:
            continue
        row["status"] = receipt["status"]
        if receipt.get("error_code") is not None:
            row["error_code"] = receipt["error_code"]
            row["error"] = receipt.get("error_title") or str(receipt["error_code"])
    return rows


def filter_conversations(
    rows: list,
    q: Optional[str] = None,
    filter: str = "all",
    status: str = "open",
) -> list:
    """Apply the inbox search box and filter chips to already-shaped rows.

    Runs after merging and shaping so it never changes how threads are grouped.
    `filter` "all" leaves the legacy `status` param in charge; any other value
    supersedes it, so "closed" alone shows closed threads without also needing
    status=all. `q` matches the WhatsApp name or any run of digits in the phone,
    case-insensitively.
    """
    value = (filter or "all").lower()
    needle = (q or "").strip().lower()
    digits = "".join(ch for ch in needle if ch.isdigit())
    # Someone pastes "+91 9429159819" or "09429159819"; compare on the last ten
    # digits too so those forms still match the stored 10-digit key.
    digit_forms = {d for d in (digits, thread_key(digits), digits[-10:]) if d}

    kept: List[Dict[str, Any]] = []
    for row in rows:
        row_status = row.get("status") or "open"

        if value == "unread":
            if int(row.get("unread") or 0) <= 0:
                continue
        elif value == "repliable":
            if not row.get("can_reply"):
                continue
        elif value == "closed":
            if row_status != "closed":
                continue
        else:  # "all": keep the legacy status behaviour
            if status != "all" and row_status != status:
                continue

        if needle:
            name = str(row.get("wa_name") or "").lower()
            phone = str(row.get("phone") or "")
            phone_hit = any(form in phone for form in digit_forms)
            if needle not in name and not phone_hit:
                continue

        kept.append(row)
    return kept
