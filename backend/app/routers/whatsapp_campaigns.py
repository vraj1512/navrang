"""Campaign endpoints and the send loop.

Phase B of replacing AiSensy. This is the only code in the ERP that can message
hundreds of customers in one action, so it is deliberately slow, loud and hard
to start by accident:

- nothing sends until a draft is explicitly started
- a test send to the admin's own number is offered and recorded
- the runner re-reads the cancel flag before every single message
- a unique (campaign, phone) index makes a double send impossible
- only APPROVED templates are accepted, because a PENDING one fails every
  message and still spends the audience
- a blank variable skips that recipient instead of sending "Hi ,"

The runner is restart-safe: rows are materialised up front, and the loop claims
one queued row at a time. If the container dies mid-campaign, starting it again
continues from whatever is still queued rather than re-sending from the top.
"""

from __future__ import annotations

import asyncio
import csv
import io
import logging
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view, verify_firm_access
from app.services.meta_templates_service import list_templates, shape_template
from app.services.customer_directory_filters import build_directory_query
from app.services.meta_whatsapp_service import (
    send,
    template_payload,
    meta_configured,
)
from app.services.whatsapp_segments import build_clauses
from app.services.whatsapp_campaigns import (
    DEFAULT_GAP_SECONDS,
    extract_phone_numbers,
    is_plausible_indian_mobile,
    phone_key,
    DEFAULT_MAX_RECIPIENTS,
    MIN_GAP_SECONDS,
    VARIABLE_SOURCES,
    audience_filter,
    build_parameters,
    invoice_to_contact,
    fetch_messaging_limits,
    missing_parameters,
    plan_audience,
    quality_advice,
    quota_remaining,
)
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(prefix="/whatsapp/campaigns", tags=["WhatsApp Campaigns"])
logger = logging.getLogger(__name__)

# A saved directory segment is resolved to customer ids before the invoice match.
# The cap keeps a huge segment from building an unbounded $in clause; anything
# larger than this is trimmed before the recipient cap applies anyway.
DIRECTORY_SEGMENT_MEMBER_CAP = 20000

# One campaign at a time. Two loops interleaving would double the real send rate
# past anything the pacing was designed for, so start refuses a second one.
_active: Dict[str, Any] = {"campaign_id": None, "task": None}


class VariableMapping(BaseModel):
    index: int
    source: str = "static"
    value: Optional[str] = ""


class CampaignSpec(BaseModel):
    name: str = ""
    firm_id: str = "NJ"
    template_name: str
    language: str = "gu"
    category: str = "MARKETING"
    mappings: List[VariableMapping] = Field(default_factory=list)
    city: Optional[str] = None
    segment_id: Optional[str] = None
    directory_segment_id: Optional[str] = None
    gap_seconds: float = DEFAULT_GAP_SECONDS
    max_recipients: int = DEFAULT_MAX_RECIPIENTS


class TestSendSpec(BaseModel):
    template_name: str
    language: str = "gu"
    to: str
    mappings: List[VariableMapping] = Field(default_factory=list)


class ImportSpec(BaseModel):
    csv_text: str = ""


async def _ensure_indexes() -> None:
    """The unique index the double-send guarantee depends on.

    Created lazily because it needs a one-time index build. If it cannot be
    created the campaign still runs on deduplicated rows, but the guarantee is
    weaker, so the failure is logged rather than swallowed.
    """
    try:
        await database.db.whatsapp_campaign_recipients.create_index(
            [("campaign_id", 1), ("phone", 1)], unique=True, name="uniq_campaign_phone"
        )
    except Exception as exc:  # noqa: BLE001 - index creation is best effort
        logger.warning("Could not create the campaign recipient index: %s", exc)


def _require_lane() -> None:
    if not meta_configured():
        raise HTTPException(
            status_code=503,
            detail="Sending needs META_ACCESS_TOKEN and META_PHONE_NUMBER_ID on the server.",
        )


async def _approved_template(name: str, language: str) -> Dict[str, Any]:
    """Only an approved template can be broadcast.

    This is a hard stop, not a warning: sending a PENDING template produces one
    failure per recipient and spends the audience for nothing.
    """
    try:
        rows = await list_templates()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    for raw in rows:
        if raw.get("name") == name and raw.get("language") == language:
            shaped = shape_template(raw)
            if shaped["status"] != "APPROVED":
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Template '{name}' is {shaped['status']}, not APPROVED. "
                        "A campaign against it would fail on every recipient."
                    ),
                )
            return shaped
    raise HTTPException(
        status_code=404,
        detail=f"No template named '{name}' in {language} on this account.",
    )


def _variable_count(shaped: Dict[str, Any]) -> int:
    return int(shaped.get("variable_count") or 0)


def _check_mappings(mappings: List[VariableMapping], expected: int) -> List[Dict[str, Any]]:
    """Every variable must be mapped, in order, 1..n."""
    out = [m.model_dump() for m in mappings]
    indexes = sorted(int(m.get("index") or 0) for m in out)
    if expected and indexes != list(range(1, expected + 1)):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Template has {expected} variable(s); mappings must cover 1..{expected} "
                f"with no gaps. Got {indexes}."
            ),
        )
    for mapping in out:
        source = mapping.get("source") or "static"
        if source not in VARIABLE_SOURCES:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown mapping source '{source}'. Use one of {sorted(VARIABLE_SOURCES)}.",
            )
        if source == "static" and not str(mapping.get("value") or "").strip():
            raise HTTPException(
                status_code=400,
                detail=f"Variable {mapping.get('index')} is a fixed value but nothing was typed.",
            )
    return out


async def _opted_out_keys() -> set:
    keys = set()
    async for row in database.db.whatsapp_optouts.find({}, {"_id": 0, "phone": 1}):
        digits = "".join(ch for ch in str(row.get("phone") or "") if ch.isdigit())
        if len(digits) == 12 and digits.startswith("91"):
            digits = digits[2:]
        if digits:
            keys.add(digits)
    return keys


async def _undeliverable_keys() -> set:
    """Numbers Meta already refused. Retrying them hurts the quality rating."""
    keys = set()
    async for row in database.db.whatsapp_numbers.find({"undeliverable": True}, {"_id": 0, "phone": 1}):
        digits = "".join(ch for ch in str(row.get("phone") or "") if ch.isdigit())
        if digits:
            keys.add(digits)
    return keys


def _daily_cap_from_limits(limits: Optional[Dict[str, Any]]) -> int:
    if not limits:
        return 0
    cap = limits.get("daily_cap")
    return cap if cap is not None else 0


async def _used_last_24h() -> Optional[int]:
    """Distinct people already messaged inside the quota window, or None.

    Imported inside the function to avoid a circular import with
    whatsapp_insights. A failure to read the counter returns None (unknown)
    rather than 0, so a lookup problem never invents a full day of free quota.
    """
    try:
        from app.routers.whatsapp_insights import QUOTA_WINDOW_HOURS, unique_recipients_since
    except Exception:  # noqa: BLE001 - insights import must not break campaigns
        return None
    try:
        return int(await unique_recipients_since(QUOTA_WINDOW_HOURS))
    except Exception:  # noqa: BLE001
        return None


def _remaining_quota(limits: Optional[Dict[str, Any]], used: Optional[int]) -> Optional[int]:
    """How many recipients the 24h window still allows, or None when unknown.

    `daily_cap` is the ceiling. Without subtracting what has already gone out
    today, a 1000-person campaign can start with only 200 left and spend two
    days of quota in one run. None means "we could not read it": an unpublished
    tier (daily_cap falsy) or an unreadable counter, never a confident zero.
    """
    if not limits:
        return None
    cap = limits.get("daily_cap")
    if not cap:
        return None
    if used is None:
        return None
    return quota_remaining(cap, used)


def _campaign_hard_cap(
    daily_cap: Optional[int], remaining: Optional[int], requested: int
) -> int:
    """The real ceiling for one campaign, in recipients.

    The remaining quota binds when it is known. An unknown remaining (None) or
    an unpublished ceiling (0/None) drops out of the minimum instead of clamping
    the campaign to zero, which is what keeps a missing number from blocking
    every send while still never exceeding a figure we can read.
    """
    candidates = [int(requested or 0) or DEFAULT_MAX_RECIPIENTS, DEFAULT_MAX_RECIPIENTS]
    if daily_cap:
        candidates.append(int(daily_cap))
    if remaining is not None:
        candidates.append(int(remaining))
    return min(candidates)


async def _segment_clauses(segment_id: Optional[str]) -> List[Dict[str, Any]]:
    """Turn a saved segment into extra invoice clauses. Unknown id is an error,
    never a silent fall back to everyone."""
    if not segment_id:
        return []
    doc = await database.db.whatsapp_segments.find_one({"id": segment_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="That segment no longer exists.")
    return build_clauses(doc.get("rules") or {})


async def _directory_segment_clause(segment_id: Optional[str]) -> List[Dict[str, Any]]:
    """Resolve a saved directory segment to its members at send time.

    Membership is never frozen: the same filter query the ledger screen runs is
    re-run here, so a renamed or newly added customer is included automatically.
    An unknown id is an error; an empty result means nobody matched.
    """
    if not segment_id:
        return []
    doc = await database.db.customer_segments.find_one({"id": segment_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="That saved directory segment no longer exists.")
    filters = doc.get("filters") or {}
    query = build_directory_query(
        q=filters.get("q"),
        view=filters.get("view") or "all",
        city=filters.get("city"),
        tag=filters.get("tag"),
    )
    query["contact"] = {"$nin": [None, ""]}
    rows = await database.db.customers.find(query, {"_id": 0, "id": 1}).limit(DIRECTORY_SEGMENT_MEMBER_CAP).to_list(
        length=DIRECTORY_SEGMENT_MEMBER_CAP
    )
    ids = [str(row["id"]) for row in rows if row.get("id")]
    if not ids:
        # An empty segment must never degrade into "everyone".
        return [{"customer_id": {"$in": []}}]
    return [{"customer_id": {"$in": ids}}]


async def _gather_customers(
    firm_id: str,
    city: Optional[str],
    limit: int,
    segment_id: Optional[str] = None,
    directory_segment_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Audience = invoice contacts plus firm-tagged customer rows.

    Invoices alone used to be the source, which meant a customer imported from
    the old ERP (no new invoice yet) could never be messaged. Customer rows are
    only added when they carry an explicit firm_id, so an NJ campaign still
    never reaches an IE1-only person. Duplicates are collapsed later by phone
    and by family.
    """
    base = audience_filter(firm_id=firm_id, city=city)
    extra = await _segment_clauses(segment_id)
    extra += await _directory_segment_clause(directory_segment_id)
    query = {"$and": [base] + extra} if extra else base
    projection = {
        "_id": 0,
        "customer_id": 1,
        "customer_name": 1,
        "customer_whatsapp": 1,
        "customer_phone": 1,
        "customer_city": 1,
        "customer_village": 1,
        "customer_business_name": 1,
    }
    rows: List[Dict[str, Any]] = []
    async for doc in database.db.invoices.find(query, projection).limit(max(limit * 6, 6000)):
        rows.append(invoice_to_contact(doc))

    # One-time imports and manually added customers have no invoice yet.
    if not segment_id and not directory_segment_id:
        cust_query: Dict[str, Any] = {
            "firm_id": firm_id,
            "deleted_at": None,
            "contact": {"$nin": [None, ""]},
        }
        if city:
            cust_query["city"] = city
        cust_projection = {
            "_id": 0, "id": 1, "name": 1, "contact": 1, "city": 1,
            "village": 1, "business_name": 1, "family_id": 1,
        }
        async for doc in database.db.customers.find(cust_query, cust_projection).limit(6000):
            rows.append({
                "id": doc.get("id"),
                "name": doc.get("name"),
                "contact": doc.get("contact"),
                "city": doc.get("city"),
                "village": doc.get("village"),
                "business_name": doc.get("business_name"),
                "family_id": doc.get("family_id"),
            })

    # Attach the household to invoice-derived rows. Without this a family whose
    # members bill under different numbers would still be messaged twice.
    phone_keys = {phone_key(r.get("contact")) for r in rows if r.get("contact")}
    ids = {r.get("id") for r in rows if r.get("id")}
    family_by_phone: Dict[str, str] = {}
    family_by_id: Dict[str, str] = {}
    if rows:
        async for doc in database.db.customers.find(
            {
                "$or": [
                    {"id": {"$in": list(ids)}},
                    {"contact": {"$in": list(phone_keys)}},
                ],
                "family_id": {"$nin": [None, ""]},
            },
            {"_id": 0, "id": 1, "contact": 1, "family_id": 1},
        ):
            if doc.get("id"):
                family_by_id[doc["id"]] = doc["family_id"]
            if doc.get("contact"):
                family_by_phone[phone_key(doc["contact"])] = doc["family_id"]
    for row in rows:
        row["family_id"] = (
            row.get("family_id")
            or family_by_id.get(row.get("id"))
            or family_by_phone.get(phone_key(row.get("contact")))
        )
    return rows


# ── read side ────────────────────────────────────────────────────────────────

@router.get("/limits")
async def campaign_limits(current_user: dict = Depends(require_billing_view)):
    """What Meta currently permits this number to do."""
    _require_lane()
    try:
        limits = await fetch_messaging_limits()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    limits["advice"] = quality_advice(
        limits.get("quality_rating"), bool(limits.get("cap_known"))
    )
    # What is actually left today: the ceiling minus distinct people already
    # messaged in the last 24h. Both lanes count, replies included.
    from app.routers.whatsapp_insights import QUOTA_WINDOW_HOURS, unique_recipients_since
    used = await unique_recipients_since(QUOTA_WINDOW_HOURS)
    limits["used_24h"] = used
    limits["remaining"] = quota_remaining(limits.get("daily_cap"), used)
    limits["window_hours"] = QUOTA_WINDOW_HOURS
    limits["variable_sources"] = [
        {"code": code, "label": label} for code, label in VARIABLE_SOURCES.items()
    ]
    limits["max_recipients"] = DEFAULT_MAX_RECIPIENTS
    limits["min_gap_seconds"] = MIN_GAP_SECONDS
    limits["default_gap_seconds"] = DEFAULT_GAP_SECONDS
    return limits


@router.post("/audience")
async def preview_audience(
    request: Request,
    spec: CampaignSpec,
    current_user: dict = Depends(require_billing_view),
):
    """Count the real reach and say why people were left out. Sends nothing."""
    spec.firm_id = verify_firm_access(spec.firm_id or "NJ", request)
    _require_lane()
    templates = await list_templates()
    shaped = None
    for raw in templates:
        if raw.get("name") == spec.template_name and raw.get("language") == spec.language:
            shaped = shape_template(raw)
            break
    if shaped is None:
        raise HTTPException(
            status_code=404,
            detail=f"No template named '{spec.template_name}' in {spec.language}.",
        )

    mappings = _check_mappings(spec.mappings, _variable_count(shaped))
    customers = await _gather_customers(
        spec.firm_id, spec.city, spec.max_recipients, spec.segment_id, spec.directory_segment_id
    )
    plan = plan_audience(
        customers,
        await _opted_out_keys(),
        await _undeliverable_keys(),
        spec.max_recipients,
    )

    # Say how many of the reachable actually have a value for every variable.
    by_id = {c.get("id"): c for c in customers}
    unusable = 0
    samples: List[Dict[str, Any]] = []
    for row in plan["rows"]:
        customer = by_id.get(row.get("customer_id"), {})
        params = build_parameters(mappings, customer)
        if missing_parameters(params):
            unusable += 1
        elif len(samples) < 5:
            samples.append({"name": row.get("customer_name"), "phone": row["phone"], "values": params})

    return {
        "template": {"name": shaped["name"], "status": shaped["status"], "category": shaped["category"]},
        "total_customers": len(customers),
        "reachable": plan["total"],
        "will_send": plan["will_send"],
        "unusable_after_mapping": unusable,
        "real_send": plan["will_send"] - unusable,
        "over_cap": plan["over_cap"],
        "capped_to": plan["capped_to"],
        "skipped": plan["skipped"],
        "samples": samples,
        "estimated_minutes": round((plan["will_send"] * max(spec.gap_seconds, MIN_GAP_SECONDS)) / 60, 1),
    }


@router.post("/import")
async def import_numbers(
    spec: ImportSpec,
    current_user: dict = Depends(require_admin),
):
    """Turn a pasted list of numbers into a clean, deduped audience.

    Acceptance of pasted CSV or one-per-line is the whole point: the operator
    copies a column out of a spreadsheet and gets back the numbers that are
    actually sendable. Nothing is sent and nothing is stored here; the caller
    uses the returned numbers for a test send or a campaign.
    """
    _require_lane()
    return extract_phone_numbers(spec.csv_text)


@router.get("")
async def list_campaigns(
    limit: int = Query(50, ge=1, le=200),
    current_user: dict = Depends(require_billing_view),
):
    rows: List[Dict[str, Any]] = []
    async for doc in (
        database.db.whatsapp_campaigns.find({}, {"_id": 0})
        .sort("created_at", -1)
        .limit(limit)
    ):
        rows.append(doc)
    return {"campaigns": rows}


@router.get("/{campaign_id}")
async def campaign_detail(
    campaign_id: str,
    current_user: dict = Depends(require_billing_view),
):
    campaign = await database.db.whatsapp_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    recent: List[Dict[str, Any]] = []
    async for doc in (
        database.db.whatsapp_campaign_recipients.find(
            {"campaign_id": campaign_id}, {"_id": 0}
        )
        .sort("sent_at", -1)
        .limit(40)
    ):
        recent.append(doc)
    counts: Dict[str, int] = {}
    for status in ("queued", "sent", "failed", "skipped"):
        counts[status] = await database.db.whatsapp_campaign_recipients.count_documents(
            {"campaign_id": campaign_id, "status": status}
        )
    return {"campaign": campaign, "counts": counts, "recent": recent}


@router.get("/{campaign_id}/export")
async def export_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_billing_view),
):
    """Download the materialised recipient rows as CSV.

    Read-only and billing-view level: it exposes only what the campaign detail
    screen already shows, but in a form an operator can open in a spreadsheet.
    Rows are streamed so a 1000-recipient campaign does not have to be held in
    memory at once.
    """
    campaign = await database.db.whatsapp_campaigns.find_one({"id": campaign_id}, {"_id": 0, "id": 1})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")

    async def rows():
        buffer = io.StringIO()
        writer = csv.writer(buffer)

        def drain() -> str:
            chunk = buffer.getvalue()
            buffer.seek(0)
            buffer.truncate(0)
            return chunk

        writer.writerow(["phone", "customer_name", "status", "error", "sent_at"])
        yield drain()

        cursor = database.db.whatsapp_campaign_recipients.find(
            {"campaign_id": campaign_id},
            {"_id": 0, "phone": 1, "customer_name": 1, "status": 1, "error": 1, "sent_at": 1},
        )
        async for doc in cursor:
            writer.writerow(
                [
                    doc.get("phone") or "",
                    doc.get("customer_name") or "",
                    doc.get("status") or "",
                    doc.get("error") or "",
                    doc.get("sent_at") or "",
                ]
            )
            yield drain()

    return StreamingResponse(
        rows(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="campaign-{campaign_id}.csv"'},
    )


# ── test send ────────────────────────────────────────────────────────────────

@router.post("/test")
async def test_send(
    spec: TestSendSpec,
    current_user: dict = Depends(require_admin),
):
    """One message to one number, chosen by the admin.

    This exists so the first time a template is broadcast is never the first
    time it is seen on a phone.
    """
    _require_lane()
    if not is_plausible_indian_mobile(phone_key(spec.to)):
        raise HTTPException(
            status_code=400,
            detail="That does not look like a 10-digit Indian mobile number.",
        )
    shaped = await _approved_template(spec.template_name, spec.language)
    mappings = _check_mappings(spec.mappings, _variable_count(shaped))
    params = build_parameters(mappings, {"name": (current_user or {}).get("username") or "Test"})

    try:
        result = await send(
            template_payload(spec.to, spec.template_name, spec.language, params or None),
            category=shaped.get("category"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    await database.db.whatsapp_campaign_tests.insert_one(
        {
            "template_name": spec.template_name,
            "language": spec.language,
            "to": spec.to,
            "parameters": params,
            "message_id": result.get("message_id"),
            "sent_by": (current_user or {}).get("username"),
            "sent_at": get_ist_now_isoformat(),
        }
    )
    return {
        "sent": True,
        "to": spec.to,
        "message_id": result.get("message_id"),
        "parameters": params,
        "message": "Test sent. Check the phone before starting the campaign.",
    }


# ── create + start ───────────────────────────────────────────────────────────

@router.post("")
async def create_campaign(
    request: Request,
    spec: CampaignSpec,
    current_user: dict = Depends(require_admin),
):
    """Materialise the audience as rows. Nothing is sent here."""
    spec.firm_id = verify_firm_access(spec.firm_id or "NJ", request)
    _require_lane()
    shaped = await _approved_template(spec.template_name, spec.language)
    mappings = _check_mappings(spec.mappings, _variable_count(shaped))

    try:
        limits = await fetch_messaging_limits()
    except ValueError:
        limits = None

    daily_cap = _daily_cap_from_limits(limits)
    # The ceiling alone would let a 1000-person campaign start with only 200 of
    # today's quota left. Subtract what has already gone out; fall back to the
    # ceiling only when the remaining figure cannot be read (None), so an
    # unknown number never clamps the campaign to zero.
    remaining = _remaining_quota(limits, await _used_last_24h())
    if remaining is not None and remaining <= 0:
        raise HTTPException(
            status_code=400,
            detail=(
                "Today's 24-hour messaging quota is used up. Wait for the window "
                "to roll over before starting another campaign."
            ),
        )
    hard_cap = _campaign_hard_cap(daily_cap, remaining, spec.max_recipients)
    ceiling_cap = _campaign_hard_cap(daily_cap, None, spec.max_recipients)
    quota_note = None
    if remaining is not None and hard_cap < ceiling_cap:
        quota_note = (
            f"Audience reduced to {hard_cap} recipients by today's remaining quota "
            f"({remaining} left in the 24-hour window)."
        )

    customers = await _gather_customers(
        spec.firm_id, spec.city, hard_cap, spec.segment_id, spec.directory_segment_id
    )
    plan = plan_audience(
        customers,
        await _opted_out_keys(),
        await _undeliverable_keys(),
        hard_cap,
    )
    if not plan["rows"]:
        raise HTTPException(
            status_code=400,
            detail="Nobody is reachable with these filters. Check the firm and the phone numbers.",
        )

    await _ensure_indexes()
    campaign_id = str(uuid.uuid4())
    now = get_ist_now_isoformat()

    by_id = {c.get("id"): c for c in customers}
    rows = []
    for row in plan["rows"]:
        customer = by_id.get(row.get("customer_id"), {})
        params = build_parameters(mappings, customer)
        rows.append(
            {
                "campaign_id": campaign_id,
                "phone": row["phone"],
                "customer_id": row.get("customer_id"),
                "customer_name": row.get("customer_name"),
                "parameters": params,
                "status": "skipped" if missing_parameters(params) else "queued",
                "error": "missing variable value" if missing_parameters(params) else None,
                "sent_at": None,
            }
        )

    await database.db.whatsapp_campaign_recipients.insert_many(rows)

    campaign = {
        "id": campaign_id,
        "name": spec.name or f"{spec.template_name} {now[:10]}",
        "firm_id": spec.firm_id,
        "template_name": spec.template_name,
        "language": spec.language,
        "category": shaped.get("category") or spec.category,
        "mappings": mappings,
        "segment_id": spec.segment_id,
        "directory_segment_id": spec.directory_segment_id,
        "gap_seconds": max(spec.gap_seconds, MIN_GAP_SECONDS),
        "status": "draft",
        "total": len(rows),
        "queued": sum(1 for r in rows if r["status"] == "queued"),
        "skipped": sum(1 for r in rows if r["status"] == "skipped"),
        "sent": 0,
        "failed": 0,
        "cancel_requested": False,
        "created_by": (current_user or {}).get("username"),
        "created_at": now,
        "started_at": None,
        "finished_at": None,
    }
    await database.db.whatsapp_campaigns.insert_one(dict(campaign))

    return {
        "campaign": {k: v for k, v in campaign.items() if k != "_id"},
        "will_send": campaign["queued"],
        "skipped_for_missing_values": campaign["skipped"],
        "daily_cap": daily_cap,
        "remaining_quota": remaining,
        "quota_note": quota_note,
        "message": "Draft ready. Nothing has been sent. Send a test, then start it.",
    }


@router.post("/{campaign_id}/cancel")
async def cancel_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_admin),
):
    """Stop after the message currently in flight. Checked before every send."""
    result = await database.db.whatsapp_campaigns.update_one(
        {"id": campaign_id},
        {"$set": {"cancel_requested": True, "cancelled_by": (current_user or {}).get("username")}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    return {"cancel_requested": True}


@router.post("/{campaign_id}/start")
async def start_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_admin),
):
    """Begin the run. Refuses a second concurrent campaign outright."""
    _require_lane()
    campaign = await database.db.whatsapp_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if campaign["status"] == "sending":
        raise HTTPException(status_code=409, detail="This campaign is already running.")
    if campaign["status"] == "completed":
        raise HTTPException(status_code=409, detail="This campaign already finished.")

    if _active.get("task") and not _active["task"].done():
        raise HTTPException(
            status_code=409,
            detail=(
                "Another campaign is already sending. Only one runs at a time so "
                "the pacing stays honest."
            ),
        )

    queued = await database.db.whatsapp_campaign_recipients.count_documents(
        {"campaign_id": campaign_id, "status": "queued"}
    )
    if queued == 0:
        raise HTTPException(status_code=400, detail="Nothing left queued in this campaign.")

    await database.db.whatsapp_campaigns.update_one(
        {"id": campaign_id},
        {
            "$set": {
                "status": "sending",
                "cancel_requested": False,
                "started_at": campaign.get("started_at") or get_ist_now_isoformat(),
                "resumed_at": get_ist_now_isoformat() if campaign.get("started_at") else None,
            }
        },
    )

    task = asyncio.create_task(_run_campaign(campaign_id))
    _active["task"] = task
    _active["campaign_id"] = campaign_id
    return {"started": True, "campaign_id": campaign_id, "queued": queued}


async def _run_campaign(campaign_id: str) -> None:
    """Send queued rows one at a time. Restart-safe: rows carry their own state."""
    sent = failed = 0
    try:
        while True:
            campaign = await database.db.whatsapp_campaigns.find_one({"id": campaign_id}, {"_id": 0})
            if not campaign:
                logger.error("Campaign %s vanished mid-run", campaign_id)
                return
            if campaign.get("cancel_requested"):
                await database.db.whatsapp_campaigns.update_one(
                    {"id": campaign_id},
                    {"$set": {"status": "cancelled", "finished_at": get_ist_now_isoformat()}},
                )
                logger.info("Campaign %s cancelled by request", campaign_id)
                return

            row = await database.db.whatsapp_campaign_recipients.find_one(
                {"campaign_id": campaign_id, "status": "queued"}, {"_id": 0}
            )
            if not row:
                await database.db.whatsapp_campaigns.update_one(
                    {"id": campaign_id},
                    {"$set": {"status": "completed", "finished_at": get_ist_now_isoformat()}},
                )
                return

            # Claim the row before sending. If the process dies here the row is
            # left as 'sending' and is reported, never silently retried, because
            # a duplicate message cannot be taken back.
            claim = await database.db.whatsapp_campaign_recipients.update_one(
                {"campaign_id": campaign_id, "phone": row["phone"], "status": "queued"},
                {"$set": {"status": "sending", "claimed_at": get_ist_now_isoformat()}},
            )
            if claim.modified_count == 0:
                continue

            try:
                result = await send(
                    template_payload(
                        row["phone"],
                        campaign["template_name"],
                        campaign["language"],
                        row.get("parameters") or None,
                    ),
                    category=campaign.get("category"),
                )
                await database.db.whatsapp_campaign_recipients.update_one(
                    {"campaign_id": campaign_id, "phone": row["phone"]},
                    {
                        "$set": {
                            "status": "sent",
                            "message_id": result.get("message_id"),
                            "sent_at": get_ist_now_isoformat(),
                        }
                    },
                )
                sent += 1
            except ValueError as exc:
                await database.db.whatsapp_campaign_recipients.update_one(
                    {"campaign_id": campaign_id, "phone": row["phone"]},
                    {
                        "$set": {
                            "status": "failed",
                            "error": str(exc)[:400],
                            "sent_at": get_ist_now_isoformat(),
                        }
                    },
                )
                failed += 1
                logger.warning("Campaign %s send failed for %s: %s", campaign_id, row["phone"], exc)

            delta: Dict[str, int] = {}
            if sent:
                delta["sent"] = sent
            if failed:
                delta["failed"] = failed
            if delta:
                await database.db.whatsapp_campaigns.update_one(
                    {"id": campaign_id}, {"$inc": delta}
                )
            sent = failed = 0

            await asyncio.sleep(max(campaign.get("gap_seconds") or DEFAULT_GAP_SECONDS, MIN_GAP_SECONDS))
    except asyncio.CancelledError:
        raise
    except Exception:  # noqa: BLE001 - a crash must not leave the flag stuck
        logger.exception("Campaign %s crashed", campaign_id)
        await database.db.whatsapp_campaigns.update_one(
            {"id": campaign_id},
            {"$set": {"status": "interrupted", "finished_at": get_ist_now_isoformat()}},
        )


@router.delete("/{campaign_id}")
async def delete_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_admin),
):
    """Delete a campaign record. Refuses while it is running."""
    campaign = await database.db.whatsapp_campaigns.find_one({"id": campaign_id}, {"_id": 0})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if campaign["status"] == "sending":
        raise HTTPException(status_code=409, detail="Cancel it before deleting.")
    await database.db.whatsapp_campaign_recipients.delete_many({"campaign_id": campaign_id})
    await database.db.whatsapp_campaigns.delete_one({"id": campaign_id})
    return {"deleted": True}
