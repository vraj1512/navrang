"""Insights: the numbers AiSensy shows, computed from our own data.

The headline figure is the unique-recipient quota. Meta publishes the ceiling on
the phone number as `whatsapp_business_manager_messaging_limit` (verified live:
TIER_2K = 2000 per 24 hours on this number). What is left is that ceiling minus
the distinct people we actually messaged in the last 24 hours, which is the same
arithmetic AiSensy displays as "unique users you can send template messages".

Everything else here is derived from data we already store: delivery events from
the webhook, campaign recipients, review requests and inbox messages.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app import database
from app.dependencies import require_billing_view
from app.services.whatsapp_campaigns import (
    fetch_messaging_limits,
    parse_tier_limit,
    quality_advice,
    quota_remaining,
)

router = APIRouter(prefix="/whatsapp/insights", tags=["WhatsApp Insights"])
logger = logging.getLogger(__name__)

# Meta's window for the unique-recipient ceiling.
QUOTA_WINDOW_HOURS = 24


def _cutoff(hours: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()


def _phone_key(value: Any) -> str:
    digits = "".join(ch for ch in str(value or "") if ch.isdigit())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


async def unique_recipients_since(hours: int) -> int:
    """Distinct people we sent something to in the window.

    Both lanes count: campaign rows and free replies from the inbox. Counting
    only campaigns would overstate what is left, because replies spend the same
    quota.
    """
    cutoff = _cutoff(hours)
    phones = set()

    async for row in database.db.whatsapp_campaign_recipients.find(
        {"status": "sent", "sent_at": {"$gte": cutoff}}, {"_id": 0, "phone": 1}
    ):
        key = _phone_key(row.get("phone"))
        if key:
            phones.add(key)

    async for row in database.db.whatsapp_messages.find(
        {"direction": "out", "sent_at": {"$gte": cutoff}}, {"_id": 0, "phone": 1}
    ):
        key = _phone_key(row.get("phone"))
        if key:
            phones.add(key)

    return len(phones)


def compute_response_times(
    inbounds: List[Dict[str, Any]],
    outbounds: List[Dict[str, Any]],
) -> Dict[str, Optional[float]]:
    """Minutes from a customer's message to our next reply on that chat.

    wacrm-style first-response metric: every inbound that got an answer
    contributes one pair (the smallest positive delta wins when several
    replies follow). Unanswered messages are counted separately instead of
    being silently dropped from the average.
    """
    from app.services.whatsapp_inbox_service import parse_timestamp

    out_by_phone: Dict[str, List[Any]] = {}
    for row in outbounds:
        phone = _phone_key(row.get("phone"))
        moment = parse_timestamp(row.get("sent_at"))
        if phone and moment:
            out_by_phone.setdefault(phone, []).append(moment)

    deltas: List[float] = []
    unanswered = 0
    for row in inbounds:
        phone = _phone_key(row.get("phone") or row.get("phone_key"))
        inbound_at = parse_timestamp(row.get("received_at"))
        replies = out_by_phone.get(phone) or []
        if not inbound_at or not replies:
            unanswered += 1
            continue
        upcoming = [r for r in replies if r > inbound_at]
        if not upcoming:
            unanswered += 1
            continue
        delta = (min(upcoming) - inbound_at).total_seconds() / 60.0
        if delta >= 0:
            deltas.append(delta)

    if not deltas:
        return {"pairs": 0, "avg_minutes": None, "median_minutes": None,
                "unanswered": unanswered}
    ordered = sorted(deltas)
    mid = len(ordered) // 2
    median = (ordered[mid] if len(ordered) % 2
              else (ordered[mid - 1] + ordered[mid]) / 2)
    return {
        "pairs": len(deltas),
        "avg_minutes": round(sum(ordered) / len(ordered), 1),
        "median_minutes": round(median, 1),
        "unanswered": unanswered,
    }


def funnel_from_events(events: List[Dict[str, Any]]) -> Dict[str, int]:
    """Count delivery outcomes. One message can produce several events, so the
    funnel counts distinct message ids per outcome, not raw event rows."""
    seen: Dict[str, set] = defaultdict(set)
    for event in events:
        status = (event.get("status") or "").lower()
        message_id = event.get("message_id") or event.get("id") or event.get("received_at")
        if event.get("kind") == "inbound":
            seen["inbound"].add(message_id)
        elif status:
            seen[status].add(message_id)
    return {
        "sent": len(seen.get("sent", set())),
        "delivered": len(seen.get("delivered", set())),
        "read": len(seen.get("read", set())),
        "failed": len(seen.get("failed", set())),
        "inbound": len(seen.get("inbound", set())),
        "rejected": len(seen.get("rejected", set())),
    }


def daily_series(events: List[Dict[str, Any]], days: int = 14) -> List[Dict[str, Any]]:
    """One row per day so the chart has a continuous axis rather than only the
    days that happened to have traffic."""
    buckets: Dict[str, Dict[str, int]] = {}
    today = datetime.now(timezone.utc).date()
    for offset in range(days - 1, -1, -1):
        day = (today - timedelta(days=offset)).isoformat()
        buckets[day] = {"date": day, "outbound": 0, "inbound": 0, "failed": 0}

    for event in events:
        stamp = str(event.get("received_at") or "")[:10]
        if stamp not in buckets:
            continue
        if event.get("kind") == "inbound":
            buckets[stamp]["inbound"] += 1
        elif event.get("status") == "failed":
            buckets[stamp]["failed"] += 1
        elif event.get("status"):
            buckets[stamp]["outbound"] += 1

    return [buckets[key] for key in sorted(buckets)]


async def template_performance(days: int = 30) -> List[Dict[str, Any]]:
    """Per template: how many were sent and how many failed.

    Joined through campaigns because a recipient row does not carry the template
    name itself.
    """
    cutoff = _cutoff(days * 24)
    totals: Dict[str, Dict[str, int]] = defaultdict(lambda: {"sent": 0, "failed": 0})

    async for campaign in database.db.whatsapp_campaigns.find(
        {"created_at": {"$gte": cutoff}}, {"_id": 0, "id": 1, "template_name": 1}
    ):
        name = campaign.get("template_name") or "unknown"
        totals[name]["sent"] += await database.db.whatsapp_campaign_recipients.count_documents(
            {"campaign_id": campaign.get("id"), "status": "sent"}
        )
        totals[name]["failed"] += await database.db.whatsapp_campaign_recipients.count_documents(
            {"campaign_id": campaign.get("id"), "status": "failed"}
        )

    rows = []
    for name, counts in totals.items():
        attempted = counts["sent"] + counts["failed"]
        rows.append(
            {
                "template": name,
                "sent": counts["sent"],
                "failed": counts["failed"],
                "attempted": attempted,
                "delivery_rate": round(counts["sent"] / attempted * 100, 1) if attempted else None,
            }
        )
    rows.sort(key=lambda r: r["attempted"], reverse=True)
    return rows


@router.get("")
async def insights(
    days: int = Query(14, ge=1, le=90),
    current_user: dict = Depends(require_billing_view),
):
    """Everything the operator wants to know before deciding to send."""
    limits: Optional[Dict[str, Any]] = None
    limits_error = None
    try:
        limits = await fetch_messaging_limits()
    except ValueError as exc:
        limits_error = str(exc)

    cap = parse_tier_limit((limits or {}).get("messaging_limit_tier")) if limits else None
    used = await unique_recipients_since(QUOTA_WINDOW_HOURS) if limits else 0
    remaining = quota_remaining(cap, used)

    cutoff = _cutoff(days * 24)
    events = [
        doc
        async for doc in database.db.whatsapp_events.find(
            {"received_at": {"$gte": cutoff}},
            {"_id": 0, "kind": 1, "status": 1, "message_id": 1, "received_at": 1,
             "error_code": 1, "phone": 1, "phone_key": 1},
        ).sort("received_at", -1)
    ]
    inbounds = [e for e in events if e.get("kind") == "inbound"]
    outbounds = [
        doc async for doc in database.db.whatsapp_messages.find(
            {"direction": "out", "sent_at": {"$gte": cutoff}},
            {"_id": 0, "phone": 1, "sent_at": 1},
        )
    ]

    conversations = await database.db.whatsapp_conversations.count_documents({})
    opted_out = await database.db.whatsapp_optouts.count_documents({})
    undeliverable = await database.db.whatsapp_numbers.count_documents({"undeliverable": True})

    return {
        "quota": {
            "ceiling": cap,
            "tier": (limits or {}).get("messaging_limit_tier"),
            "used_24h": used,
            "remaining": remaining,
            "window_hours": QUOTA_WINDOW_HOURS,
            "known": cap is not None,
            "note": (limits or {}).get("cap_note"),
            "error": limits_error,
        },
        "health": {
            "quality_rating": (limits or {}).get("quality_rating"),
            "throughput": (limits or {}).get("throughput"),
            "can_send": (limits or {}).get("can_send"),
            "name_status": (limits or {}).get("name_status"),
            "account_mode": (limits or {}).get("account_mode"),
            "advice": quality_advice((limits or {}).get("quality_rating"), cap is not None) if limits else "",
        },
        "funnel": funnel_from_events(events),
        "response_time": compute_response_times(inbounds, outbounds),
        "series": daily_series(events, days),
        "templates": await template_performance(days),
        "contacts": {
            "conversations": conversations,
            "opted_out": opted_out,
            "undeliverable": undeliverable,
        },
        "window_days": days,
    }
