"""Alerts / needs-attention center for the WhatsApp hub.

One read that answers the question an operator actually opens the app with:
"what is waiting on me right now?" Four things qualify: a customer whose last
message was inbound and unanswered, someone who asked us to stop, a send that
failed in the last day, and a 24-hour messaging quota that is nearly spent.

The endpoint is deliberately forgiving, the same way ``whatsapp_dashboard`` is.
Each section reads its own stores inside its own guard, so a missing collection
or a failed query turns that one section into an empty list rather than turning
the whole card into an error page. An empty database answers 200 with empty
lists.

Field interpretation is the inbox's, not a new one: inbound lives in
``whatsapp_events`` with ``kind == "inbound"`` and ``received_at`` (plus the
``profile_name`` Meta sends), our own sends live in ``whatsapp_messages`` with
``direction == "out"``, and delivery outcomes arrive as ``status`` events. The
phone key is normalised with the shared ``thread_key`` helper so one customer is
one row whatever shape their number was stored in.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends

from app import database
from app.dependencies import require_billing_view
from app.routers.whatsapp_insights import QUOTA_WINDOW_HOURS, unique_recipients_since
from app.services.meta_whatsapp_service import meta_configured
from app.services.whatsapp_campaigns import (
    fetch_messaging_limits,
    quota_remaining,
)
from app.services.whatsapp_inbox_service import parse_timestamp, thread_key

router = APIRouter(prefix="/whatsapp", tags=["WhatsApp Alerts"])
logger = logging.getLogger(__name__)

# Each section is a glance, not a report: twenty rows is already more than
# anyone clears in one sitting.
NEEDS_REPLY_CAP = 20
OPT_OUT_CAP = 20
FAILED_CAP = 20

FAILED_WINDOW_HOURS = 24

# The scans below are bounded so the alerts page stays fast on a busy number.
# A conversation whose last inbound is older than the scan simply is not an
# alert any more.
INBOUND_SCAN_LIMIT = 2000
OUTBOUND_SCAN_LIMIT = 1000
NAME_SCAN_LIMIT = 1000
FAILED_SCAN_LIMIT = 200

# "Nearly spent" for the unique-recipient quota.
QUOTA_LOW_THRESHOLD = 200
# A Meta lookup must never hold the alerts card hostage.
QUOTA_LIMITS_TIMEOUT_SECONDS = 3.0


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now().isoformat()


def _cutoff(hours: int) -> datetime:
    return _now() - timedelta(hours=hours)


def _key(value: Any) -> str:
    return thread_key(value)


def _stamp(value: Any) -> Optional[datetime]:
    """Parse whatever timestamp shape a row carries, or None when unusable."""
    return parse_timestamp(value)


def _sort_key(value: Any) -> datetime:
    """Newest-first sorting that can never crash on a malformed timestamp."""
    return _stamp(value) or datetime.min.replace(tzinfo=timezone.utc)


async def _name_map() -> Dict[str, str]:
    """phone key -> the WhatsApp profile name we last saw for them.

    Guarded on its own: a name is decoration, never a reason to drop an alert.
    """
    names: Dict[str, str] = {}
    try:
        async for doc in (
            database.db.whatsapp_events.find(
                {"kind": "inbound"},
                {"_id": 0, "phone": 1, "phone_key": 1, "profile_name": 1},
            )
            .sort("received_at", -1)
            .limit(NAME_SCAN_LIMIT)
        ):
            key = _key(doc.get("phone_key") or doc.get("phone"))
            name = str(doc.get("profile_name") or "").strip()
            if key and name and key not in names:
                # Events are newest first, so the first name seen is the latest.
                names[key] = name
    except Exception as exc:  # noqa: BLE001 - names are optional
        logger.warning("alerts: name lookup failed: %s", exc)
    return names


async def _opted_out_keys() -> set:
    """Phone keys that asked to stop. A failed read means "unknown", so the
    section that depends on it shows everyone rather than hiding anyone."""
    keys = set()
    try:
        async for doc in database.db.whatsapp_optouts.find(
            {}, {"_id": 0, "phone": 1}
        ):
            key = _key(doc.get("phone"))
            if key:
                keys.add(key)
    except Exception as exc:  # noqa: BLE001
        logger.warning("alerts: opt-out lookup failed: %s", exc)
    return keys


async def _closed_keys() -> set:
    """Phone keys whose conversation is closed.

    Lane A stores the status in ``whatsapp_conversation_meta``; the legacy inbox
    route stores it in ``whatsapp_conversations``. Both are honoured so a chat
    closed through either route stops nagging.
    """
    keys = set()
    for collection_name in ("whatsapp_conversation_meta", "whatsapp_conversations"):
        try:
            collection = getattr(database.db, collection_name)
            async for doc in collection.find(
                {"status": "closed"}, {"_id": 0, "phone": 1}
            ):
                key = _key(doc.get("phone"))
                if key:
                    keys.add(key)
        except Exception as exc:  # noqa: BLE001 - one unreadable store is fine
            logger.warning("alerts: closed lookup failed (%s): %s", collection_name, exc)
    return keys


async def _last_read_map() -> Dict[str, str]:
    """When each conversation was last read, for the unread badge.

    Same source the inbox uses (``whatsapp_conversations.last_read_at``).
    """
    rows: Dict[str, str] = {}
    try:
        async for doc in database.db.whatsapp_conversations.find(
            {}, {"_id": 0, "phone": 1, "last_read_at": 1}
        ):
            key = _key(doc.get("phone"))
            if key and doc.get("last_read_at"):
                rows[key] = doc["last_read_at"]
    except Exception as exc:  # noqa: BLE001 - unread degrades to "all inbound"
        logger.warning("alerts: last-read lookup failed: %s", exc)
    return rows


async def _last_outbound_map() -> Dict[str, str]:
    """phone key -> the latest moment we sent something to them.

    Three places can hold that truth, the same three the inbox merges when it
    builds a thread: our own replies and template sends in ``whatsapp_messages``,
    plus outbound rows in ``whatsapp_events`` that some lanes write there. All
    are read, each in its own guard, and the newest wins.
    """
    latest: Dict[str, str] = {}

    def record(doc: Dict[str, Any]) -> None:
        key = _key(doc.get("phone_key") or doc.get("phone"))
        at = doc.get("sent_at") or doc.get("created_at") or doc.get("received_at")
        if not key or not at:
            return
        previous = latest.get(key)
        if previous is None or _sort_key(at) > _sort_key(previous):
            latest[key] = at

    try:
        async for doc in (
            database.db.whatsapp_messages.find(
                {"direction": "out"},
                {"_id": 0, "phone": 1, "sent_at": 1, "created_at": 1},
            )
            .sort("sent_at", -1)
            .limit(OUTBOUND_SCAN_LIMIT)
        ):
            record(doc)
    except Exception as exc:  # noqa: BLE001
        logger.warning("alerts: outbound message read failed: %s", exc)

    for query in ({"direction": "out"}, {"kind": "outbound"}):
        try:
            async for doc in (
                database.db.whatsapp_events.find(
                    query,
                    {"_id": 0, "phone": 1, "phone_key": 1, "sent_at": 1,
                     "received_at": 1},
                )
                .sort("received_at", -1)
                .limit(OUTBOUND_SCAN_LIMIT)
            ):
                record(doc)
        except Exception as exc:  # noqa: BLE001
            logger.warning("alerts: outbound event read failed: %s", exc)

    return latest


async def compute_needs_reply() -> List[Dict[str, Any]]:
    """Conversations waiting on us: last message inbound, or an unread badge.

    A thread counts when our side has not spoken since their last message, or
    when it still holds unread inbound messages. Opt-outs and closed chats are
    dropped: nobody owes a reply to either.
    """
    try:
        inbound: List[Dict[str, Any]] = [
            doc
            async for doc in (
                database.db.whatsapp_events.find(
                    {"kind": "inbound"},
                    {"_id": 0, "phone": 1, "phone_key": 1, "received_at": 1,
                     "profile_name": 1},
                )
                .sort("received_at", -1)
                .limit(INBOUND_SCAN_LIMIT)
            )
        ]
    except Exception as exc:  # noqa: BLE001 - this section just goes quiet
        logger.warning("alerts: inbound read failed: %s", exc)
        return []

    threads: Dict[str, Dict[str, Any]] = {}
    for doc in inbound:
        key = _key(doc.get("phone_key") or doc.get("phone"))
        at = doc.get("received_at")
        if not key or not at:
            continue
        thread = threads.get(key)
        if thread is None:
            threads[key] = {
                "phone": key,
                "name": str(doc.get("profile_name") or "").strip(),
                "last_at": at,
                "times": [at],
            }
        else:
            thread["times"].append(at)
            if _sort_key(at) > _sort_key(thread["last_at"]):
                thread["last_at"] = at
                if str(doc.get("profile_name") or "").strip():
                    thread["name"] = str(doc["profile_name"]).strip()

    if not threads:
        return []

    outbound = await _last_outbound_map()
    last_read = await _last_read_map()
    opted_out = await _opted_out_keys()
    closed = await _closed_keys()

    rows: List[Dict[str, Any]] = []
    for key, thread in threads.items():
        if key in opted_out or key in closed:
            continue
        last_at = thread["last_at"]
        our_last = outbound.get(key)
        waiting = our_last is None or _sort_key(last_at) > _sort_key(our_last)

        read_at = last_read.get(key)
        unread = sum(
            1
            for at in thread["times"]
            if read_at is None or _sort_key(at) > _sort_key(read_at)
        )

        if not waiting and unread <= 0:
            continue
        rows.append(
            {
                "phone": key,
                # The WhatsApp name when Meta gave us one, else the number.
                "name": thread["name"] or key,
                "last_at": last_at,
                "unread": unread,
            }
        )

    rows.sort(key=lambda row: _sort_key(row["last_at"]), reverse=True)
    return rows[:NEEDS_REPLY_CAP]


async def compute_opt_outs() -> List[Dict[str, Any]]:
    """People who asked us to stop, newest first."""
    try:
        docs: List[Dict[str, Any]] = [
            doc
            async for doc in (
                database.db.whatsapp_optouts.find(
                    {}, {"_id": 0, "phone": 1, "reason": 1, "created_at": 1}
                )
                .sort("created_at", -1)
                .limit(OPT_OUT_CAP)
            )
        ]
    except Exception as exc:  # noqa: BLE001
        logger.warning("alerts: opt-out read failed: %s", exc)
        return []

    names = await _name_map()
    rows: List[Dict[str, Any]] = []
    for doc in docs:
        key = _key(doc.get("phone"))
        if not key:
            continue
        rows.append(
            {
                "phone": key,
                "name": names.get(key) or key,
                "reason": str(doc.get("reason") or "").strip(),
                "at": doc.get("created_at"),
            }
        )

    rows.sort(key=lambda row: _sort_key(row["at"]), reverse=True)
    return rows[:OPT_OUT_CAP]


async def compute_failed_24h() -> List[Dict[str, Any]]:
    """Sends that failed in the last 24 hours, newest first.

    Both lanes count. ``whatsapp_messages`` carries our own failed replies, and
    ``whatsapp_events`` carries failed delivery receipts Meta sent back. The
    window is compared on parsed timestamps, not on the raw ISO strings, because
    this app writes IST timestamps (``+05:30``) while the cutoff is UTC.
    """
    cutoff = _cutoff(FAILED_WINDOW_HOURS)
    rows: List[Dict[str, Any]] = []

    def record(doc: Dict[str, Any], at: Any) -> None:
        stamp = _stamp(at)
        if stamp is None or stamp < cutoff:
            return
        key = _key(doc.get("phone_key") or doc.get("phone"))
        error = str(
            doc.get("error")
            or doc.get("error_title")
            or doc.get("error_message")
            or ""
        ).strip()
        rows.append(
            {"phone": key or "unknown", "at": at, "error": error}
        )

    try:
        async for doc in (
            database.db.whatsapp_messages.find(
                {"direction": "out", "status": "failed"},
                {"_id": 0, "phone": 1, "sent_at": 1, "created_at": 1,
                 "error": 1, "error_title": 1},
            )
            .sort("sent_at", -1)
            .limit(FAILED_SCAN_LIMIT)
        ):
            record(doc, doc.get("sent_at") or doc.get("created_at"))
    except Exception as exc:  # noqa: BLE001 - the other lane may still answer
        logger.warning("alerts: failed message read failed: %s", exc)

    try:
        async for doc in (
            database.db.whatsapp_events.find(
                {"status": "failed"},
                {"_id": 0, "phone": 1, "phone_key": 1, "kind": 1,
                 "received_at": 1, "timestamp": 1, "error_code": 1,
                 "error_title": 1},
            )
            .sort("received_at", -1)
            .limit(FAILED_SCAN_LIMIT)
        ):
            # The funnel in insights never counts an inbound event as a failed
            # send, so neither do we.
            if doc.get("kind") == "inbound":
                continue
            record(doc, doc.get("received_at") or doc.get("timestamp"))
    except Exception as exc:  # noqa: BLE001
        logger.warning("alerts: failed event read failed: %s", exc)

    rows.sort(key=lambda row: _sort_key(row["at"]), reverse=True)
    return rows[:FAILED_CAP]


async def compute_quota_low() -> bool:
    """True when fewer than ``QUOTA_LOW_THRESHOLD`` unique recipients remain.

    Half of this is cheap: what is already spent in the 24-hour window is a
    Mongo read (the insights helper, so the two screens cannot disagree). The
    ceiling itself is not stored anywhere, so it needs one bounded Meta lookup.
    When Meta is not configured, or the lookup fails, or the tier is
    unpublished, the answer is False: an alert that cannot be proven is not
    raised, and the card never stalls waiting on the network.
    """
    if not meta_configured():
        return False

    try:
        used = await unique_recipients_since(QUOTA_WINDOW_HOURS)
    except Exception as exc:  # noqa: BLE001 - an unreadable counter is not an alert
        logger.warning("alerts: quota counter failed: %s", exc)
        return False

    try:
        limits = await asyncio.wait_for(
            fetch_messaging_limits(), timeout=QUOTA_LIMITS_TIMEOUT_SECONDS
        )
    except Exception as exc:  # noqa: BLE001 - no ceiling, no claim
        logger.warning("alerts: messaging limits unavailable: %s", exc)
        return False

    cap = (limits or {}).get("daily_cap")
    if not cap:
        # daily_cap is None when Meta publishes no tier: unknown, not zero.
        return False
    remaining = quota_remaining(cap, used)
    if remaining is None:
        return False
    return remaining < QUOTA_LOW_THRESHOLD


@router.get("/alerts")
async def whatsapp_alerts(current_user: dict = Depends(require_billing_view)):
    """Everything that needs a human, in one payload. Always 200."""
    return {
        "needs_reply": await compute_needs_reply(),
        "opt_outs": await compute_opt_outs(),
        "failed_24h": await compute_failed_24h(),
        "quota_low": await compute_quota_low(),
        "generated_at": _now_iso(),
    }
