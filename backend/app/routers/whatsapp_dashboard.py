"""Dashboard extras: the small headline band above the WhatsApp hub.

This endpoint is deliberately read-only and deliberately forgiving. It draws
from four stores (messages, events, deals and the automation log) and each one
is read inside its own guard: a missing collection or a failed query turns that
metric into a zero instead of turning the whole dashboard into an error page.

The counts reuse the same field interpretation as ``whatsapp_insights``:
inbound traffic lives in ``whatsapp_events`` with ``kind == "inbound"`` and
``received_at``, outbound traffic lives in ``whatsapp_messages`` with
``direction == "out"`` and ``sent_at``. Events that carry their own outbound
``kind``/``direction`` are added on top when present, never instead of the
message count.

Deals follow the Lane C schema:
``{id, title, phone, stage, value, created_at, updated_at}``.
Stage comparison is case-insensitive and tolerant: anything that is not won or
lost counts as open. A won deal counts toward the 30 day figure only when its
``updated_at`` parses and falls inside the window.

Everything here returns 200. An empty database returns zeros and an empty
activity list.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends

from app import database
from app.dependencies import require_billing_view
from app.routers.whatsapp_insights import _phone_key, compute_response_times
from app.services.whatsapp_inbox_service import parse_timestamp

router = APIRouter(prefix="/whatsapp/dashboard", tags=["WhatsApp Dashboard"])
logger = logging.getLogger(__name__)

WINDOW_DAYS = 7
DEAL_WINDOW_DAYS = 30
ACTIVITY_LIMIT = 12
CLOSED_STAGES = {"won", "lost"}


def _cutoff_days(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def _as_float(value: Any) -> float:
    """Money fields are user input; a bad value must not sink the dashboard."""
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _money(value: float) -> float:
    return round(value, 2)


def _mask_phone(value: Any) -> str:
    key = _phone_key(value)
    if not key:
        return "unknown number"
    return f"{key[:5]}xxxxx"


def _stage(deal: Dict[str, Any]) -> str:
    return str(deal.get("stage") or "").strip().lower()


def _timestamp(value: Any) -> Optional[datetime]:
    return parse_timestamp(value)


def _activity_row(when: Any, what: str) -> Optional[Dict[str, str]]:
    stamp = _timestamp(when)
    if not stamp:
        return None
    return {"when": stamp.isoformat(), "what": what}


async def _count_messages(direction: str, stamp_field: str, cutoff: str) -> int:
    """One guarded count. A failure returns zero and never propagates."""
    try:
        return await database.db.whatsapp_messages.count_documents(
            {"direction": direction, stamp_field: {"$gte": cutoff}}
        )
    except Exception as exc:  # noqa: BLE001 - a dashboard read must never 500
        logger.warning("dashboard: messages count failed (%s): %s", direction, exc)
        return 0


async def _count_inbound_events(cutoff: str) -> int:
    try:
        return await database.db.whatsapp_events.count_documents(
            {"kind": "inbound", "received_at": {"$gte": cutoff}}
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: inbound event count failed: %s", exc)
        return 0


async def _count_outbound_events(cutoff: str) -> int:
    """Only event docs that describe an outbound message.

    Insights treats ``kind == "inbound"`` as a received message and status
    events as delivery truth. A dashboard count should not add delivery status
    events to sends, because the same send is already in ``whatsapp_messages``.
    So we count events only when they carry an explicit outbound type.
    """
    query = {
        "$and": [
            {"$or": [{"kind": "outbound"}, {"direction": "out"}]},
            {"$or": [{"received_at": {"$gte": cutoff}}, {"sent_at": {"$gte": cutoff}}]},
        ]
    }
    try:
        return await database.db.whatsapp_events.count_documents(query)
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: outbound event count failed: %s", exc)
        return 0


async def _median_first_reply(cutoff: str) -> int:
    """Median minutes between an inbound and the next outbound on that chat.

    The pairs are computed by the insights helper so the dashboard and the
    insights screen cannot drift apart. Integer minutes only; no pairs means 0.
    """
    inbounds: List[Dict[str, Any]] = []
    outbounds: List[Dict[str, Any]] = []

    try:
        inbounds = [
            doc
            async for doc in database.db.whatsapp_events.find(
                {"kind": "inbound", "received_at": {"$gte": cutoff}},
                {"_id": 0, "phone": 1, "phone_key": 1, "received_at": 1},
            )
        ]
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: inbound read for median failed: %s", exc)

    try:
        outbounds = [
            doc
            async for doc in database.db.whatsapp_messages.find(
                {"direction": "out", "sent_at": {"$gte": cutoff}},
                {"_id": 0, "phone": 1, "sent_at": 1},
            )
        ]
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: outbound read for median failed: %s", exc)

    try:
        stats = compute_response_times(inbounds, outbounds)
        median = stats.get("median_minutes")
        return int(round(median)) if median is not None else 0
    except Exception as exc:  # noqa: BLE001 - pure helper, still guard the boundary
        logger.warning("dashboard: median calculation failed: %s", exc)
        return 0


async def _deal_metrics(cutoff_30d: str) -> Dict[str, Any]:
    open_deals = 0
    pipeline_value = 0.0
    won_value_30d = 0.0
    cutoff = _timestamp(cutoff_30d)

    try:
        async for deal in database.db.whatsapp_deals.find(
            {}, {"_id": 0, "title": 1, "stage": 1, "value": 1, "updated_at": 1}
        ):
            stage = _stage(deal)
            value = _as_float(deal.get("value"))
            if stage not in CLOSED_STAGES:
                open_deals += 1
                pipeline_value += value
            elif stage == "won":
                updated = _timestamp(deal.get("updated_at"))
                if updated and cutoff and updated >= cutoff:
                    won_value_30d += value
    except Exception as exc:  # noqa: BLE001 - missing collection gives zeros
        logger.warning("dashboard: deal read failed: %s", exc)

    return {
        "open_deals": open_deals,
        "pipeline_value": _money(pipeline_value),
        "won_value_30d": _money(won_value_30d),
    }


async def _automation_activity() -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    try:
        async for doc in (
            database.db.whatsapp_automation_log.find(
                {}, {"_id": 0, "phone": 1, "sent_at": 1}
            )
            .sort("sent_at", -1)
            .limit(ACTIVITY_LIMIT)
        ):
            row = _activity_row(doc.get("sent_at"), f"Auto reply to {_mask_phone(doc.get('phone'))}")
            if row:
                rows.append(row)
    except Exception as exc:  # noqa: BLE001 - one quiet source is fine
        logger.warning("dashboard: automation activity failed: %s", exc)
    return rows


async def _deal_activity() -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []

    try:
        async for doc in (
            database.db.whatsapp_deals.find(
                {}, {"_id": 0, "title": 1, "created_at": 1}
            )
            .sort("created_at", -1)
            .limit(ACTIVITY_LIMIT)
        ):
            title = str(doc.get("title") or "Untitled deal").strip()
            row = _activity_row(doc.get("created_at"), f"Deal created: {title}")
            if row:
                rows.append(row)
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: deal created activity failed: %s", exc)

    try:
        async for doc in (
            database.db.whatsapp_deals.find(
                {"stage": {"$regex": "^won$", "$options": "i"}},
                {"_id": 0, "title": 1, "updated_at": 1},
            )
            .sort("updated_at", -1)
            .limit(ACTIVITY_LIMIT)
        ):
            title = str(doc.get("title") or "Untitled deal").strip()
            row = _activity_row(doc.get("updated_at"), f"Deal won: {title}")
            if row:
                rows.append(row)
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: deal won activity failed: %s", exc)

    return rows


async def _campaign_test_activity() -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    try:
        async for doc in (
            database.db.whatsapp_campaign_tests.find(
                {}, {"_id": 0, "template_name": 1, "to": 1, "sent_at": 1}
            )
            .sort("sent_at", -1)
            .limit(ACTIVITY_LIMIT)
        ):
            template = str(doc.get("template_name") or "template").strip()
            row = _activity_row(
                doc.get("sent_at"),
                f"Campaign test: {template} to {_mask_phone(doc.get('to'))}",
            )
            if row:
                rows.append(row)
    except Exception as exc:  # noqa: BLE001
        logger.warning("dashboard: campaign test activity failed: %s", exc)
    return rows


async def _recent_activity() -> List[Dict[str, str]]:
    """Top 12 across sources, newest first. One broken source drops only itself."""
    merged: List[Dict[str, Any]] = []
    for row in (
        await _automation_activity()
        + await _deal_activity()
        + await _campaign_test_activity()
    ):
        merged.append({**row, "_at": _timestamp(row.get("when"))})

    merged.sort(key=lambda r: r["_at"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    return [{"when": r["when"], "what": r["what"]} for r in merged[:ACTIVITY_LIMIT]]


async def compute_summary() -> Dict[str, Any]:
    """Build the dashboard payload. Never raises; zeros on every failure."""
    cutoff_7d = _cutoff_days(WINDOW_DAYS)
    cutoff_30d = _cutoff_days(DEAL_WINDOW_DAYS)

    # Direction counts: messages first, event directions added when present.
    sent = await _count_messages("out", "sent_at", cutoff_7d)
    received = await _count_messages("in", "received_at", cutoff_7d)
    received += await _count_inbound_events(cutoff_7d)
    sent += await _count_outbound_events(cutoff_7d)

    median = await _median_first_reply(cutoff_7d)
    deals = await _deal_metrics(cutoff_30d)
    activity = await _recent_activity()

    return {
        "sent_7d": int(sent),
        "received_7d": int(received),
        "median_first_reply_minutes_7d": int(median),
        "open_deals": deals["open_deals"],
        "pipeline_value": deals["pipeline_value"],
        "won_value_30d": deals["won_value_30d"],
        "recent_activity": activity,
    }


@router.get("/summary")
async def dashboard_summary(current_user: dict = Depends(require_billing_view)):
    """One flat object for the compact dashboard band. Always 200."""
    return await compute_summary()
