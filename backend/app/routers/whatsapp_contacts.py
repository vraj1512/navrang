"""Contacts directory: the AiSensy-style phone book, warts and all.

One row per customer phone, joined across four read-only sources so staff can
answer "who is this, have they bought, can we reach them, did they tell us to
stop?" without opening four screens.

WHY THE AUDIENCE COMES FROM INVOICES, NOT `customers`
-----------------------------------------------------
The `customers` collection has no `firm_id` field at all. Measured on 24 Oct
2026: all 322 customer rows were untagged, so "customers for firm IE1" matched
nobody and "customers for firm NJ" matched everyone. Invoices do carry
`firm_id` (NJ 96, IE1 185, plus 38 legacy untagged rows), so invoices are the
only table that knows which firm a person actually transacted with. Following
`audience_filter`, untagged legacy invoices belong to NJ and are hidden from
IE1. A directory built from `customers` would have shown IE1 staff NJ's phone
book, which is exactly the cross-firm leak the invoice path avoids.

Everything here is read-only. Sending lives in whatsapp_campaigns; opt-outs are
recorded by the webhook in whatsapp_meta. This module never writes.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Query

from app import database
from app.dependencies import require_billing_view
from app.routers.whatsapp_inbox import inbound_match
from app.services.whatsapp_campaigns import audience_filter
from app.services.whatsapp_inbox_service import thread_key

router = APIRouter(prefix="/whatsapp/contacts", tags=["WhatsApp Contacts"])
logger = logging.getLogger(__name__)

# One page of the directory. The list is scrollable, not exported in full.
DEFAULT_LIMIT = 100
MAX_LIMIT = 500

FILTERS = ("all", "opted_out", "on_whatsapp", "chatted")

INVOICE_PROJECTION = {
    "_id": 0,
    "customer_whatsapp": 1,
    "customer_phone": 1,
    "customer_name": 1,
    "customer_city": 1,
    "created_at": 1,
    "grand_total": 1,
}

EVENT_PROJECTION = {"_id": 0, "phone_key": 1, "phone": 1, "received_at": 1, "text": 1}


def _float(value: Any) -> float:
    """Grand totals arrive as Decimal from Mongo, or as text from imports."""
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _events_query(phones: List[str]) -> Optional[Dict[str, Any]]:
    """Inbound events for exactly these phones, using the inbox match helpers.

    `inbound_match` is the same clause the inbox uses, so a legacy raw row that
    stored Meta's 919429159819 still resolves to the 10-digit key. Importing it
    rather than re-deriving the variants means the two views can never drift.
    """
    if not phones:
        return None
    return {"$or": [inbound_match(phone) for phone in phones]}


def build_contacts(
    invoice_docs: List[Dict[str, Any]],
    inbound_events: List[Dict[str, Any]],
    optout_docs: List[Dict[str, Any]],
    number_docs: List[Dict[str, Any]],
    q: Optional[str] = None,
    filter: str = "all",
    limit: int = DEFAULT_LIMIT,
) -> Dict[str, Any]:
    """Pure assembly of the directory, so the joins are testable without a DB.

    Invoices are aggregated per normalised 10-digit phone (thread_key), so the
    same customer billed under +91, 0-prefixed and bare forms collapses into one
    row. Inbound events, opt-outs and reachability are then joined on that key.
    """
    contacts: Dict[str, Dict[str, Any]] = {}

    for doc in invoice_docs or []:
        phone = thread_key(doc.get("customer_whatsapp") or doc.get("customer_phone") or "")
        if len(phone) != 10:
            continue
        row = contacts.get(phone)
        if row is None:
            row = {
                "phone": phone,
                "name": "",
                "city": "",
                "invoice_count": 0,
                "total_spend": 0.0,
                "last_invoice_at": "",
                "_name_at": "",
                "_city_at": "",
            }
            contacts[phone] = row

        row["invoice_count"] += 1
        row["total_spend"] += _float(doc.get("grand_total"))

        at = str(doc.get("created_at") or "")
        if at >= row["last_invoice_at"]:
            row["last_invoice_at"] = at
        # Latest NON-EMPTY name/city wins, so a blank on the newest invoice
        # does not erase the name we already know.
        name = str(doc.get("customer_name") or "").strip()
        if name and at >= row["_name_at"]:
            row["name"] = name
            row["_name_at"] = at
        city = str(doc.get("customer_city") or "").strip()
        if city and at >= row["_city_at"]:
            row["city"] = city
            row["_city_at"] = at

    # Latest inbound per stored phone shape. Queried with inbound_match, so a
    # raw 91-prefixed legacy row arrives here looking like that raw value; the
    # thread_key normalisation below reunites it with its 10-digit contact.
    inbound_index: Dict[str, Any] = {}
    for event in inbound_events or []:
        at = event.get("received_at")
        text = str(event.get("text") or "")
        forms = {
            str(event.get("phone_key") or "").strip(),
            str(event.get("phone") or "").strip(),
        }
        for form in forms:
            if not form:
                continue
            previous = inbound_index.get(form)
            if previous is None or str(at or "") >= str(previous[0] or ""):
                inbound_index[form] = (at, text)

    optout_index: Dict[str, Dict[str, Any]] = {}
    for doc in optout_docs or []:
        key = thread_key(doc.get("phone") or "")
        if key:
            optout_index[key] = doc

    number_index: Dict[str, Dict[str, Any]] = {}
    for doc in number_docs or []:
        key = thread_key(doc.get("phone") or "")
        if key:
            number_index[key] = doc

    rows: List[Dict[str, Any]] = []
    for phone, row in contacts.items():
        hit = inbound_index.get(phone)
        if hit is None:
            # Legacy raw forms: normalise the event side and look again.
            for form, value in inbound_index.items():
                if thread_key(form) == phone:
                    hit = value
                    break
        optout = optout_index.get(phone) or {}
        number = number_index.get(phone) or {}
        rows.append(
            {
                "phone": phone,
                "name": row["name"],
                "city": row["city"],
                "invoice_count": row["invoice_count"],
                "total_spend": round(row["total_spend"], 2),
                "last_invoice_at": row["last_invoice_at"] or None,
                "last_inbound_at": hit[0] if hit else None,
                "last_text": hit[1] if hit else "",
                "opted_out": bool(optout),
                "optout_reason": optout.get("reason") or "",
                "has_whatsapp": number.get("has_whatsapp"),
                "undeliverable": bool(number.get("undeliverable")),
                "wa_name": number.get("wa_name") or "",
            }
        )

    # Counts describe the whole directory for the firm, before search narrows
    # it, so the chips keep showing the size of each slice.
    counts = {
        "total": len(rows),
        "opted_out": sum(1 for r in rows if r["opted_out"]),
        "on_whatsapp": sum(1 for r in rows if r["has_whatsapp"]),
        "chatted": sum(1 for r in rows if r["last_inbound_at"]),
    }

    rows = apply_query(rows, q=q, filter=filter)

    # Most recent activity first: whoever wrote or bought last is who staff
    # are usually looking for. Name breaks ties so the order is stable.
    rows.sort(
        key=lambda r: (
            str(r.get("last_inbound_at") or r.get("last_invoice_at") or ""),
            str(r.get("name") or ""),
        ),
        reverse=True,
    )
    return {"contacts": rows[:limit], "counts": counts, "filter": filter}


def apply_query(
    rows: List[Dict[str, Any]],
    q: Optional[str] = None,
    filter: str = "all",
) -> List[Dict[str, Any]]:
    """Search box and filter chips, mirroring the inbox's filter_conversations.

    `q` matches the name or any run of digits in the phone, so "+91 94291..."
    or "094291..." both find the stored 10-digit key.
    """
    value = (filter or "all").lower()
    needle = (q or "").strip().lower()
    digits = "".join(ch for ch in needle if ch.isdigit())
    digit_forms = {form for form in (digits, thread_key(digits), digits[-10:]) if form}

    kept: List[Dict[str, Any]] = []
    for row in rows:
        if value == "opted_out" and not row["opted_out"]:
            continue
        if value == "on_whatsapp" and not row["has_whatsapp"]:
            continue
        if value == "chatted" and not row["last_inbound_at"]:
            continue

        if needle:
            name = str(row.get("name") or "").lower()
            phone = str(row.get("phone") or "")
            phone_hit = any(form in phone for form in digit_forms)
            if needle not in name and not phone_hit:
                continue

        kept.append(row)
    return kept


async def load_contacts(
    firm_id: str,
    q: Optional[str],
    limit: int,
    filter: str,
) -> Dict[str, Any]:
    """Read the four sources and hand them to build_contacts."""
    invoice_docs: List[Dict[str, Any]] = []
    async for doc in database.db.invoices.find(audience_filter(firm_id), INVOICE_PROJECTION):
        invoice_docs.append(doc)

    phones = sorted(
        {
            key
            for key in (
                thread_key(d.get("customer_whatsapp") or d.get("customer_phone") or "")
                for d in invoice_docs
            )
            if len(key) == 10
        }
    )

    inbound_events: List[Dict[str, Any]] = []
    events_query = _events_query(phones)
    if events_query is not None:
        async for doc in database.db.whatsapp_events.find(events_query, EVENT_PROJECTION):
            inbound_events.append(doc)

    optout_docs: List[Dict[str, Any]] = []
    async for doc in database.db.whatsapp_optouts.find({}, {"_id": 0}):
        optout_docs.append(doc)

    number_docs: List[Dict[str, Any]] = []
    async for doc in database.db.whatsapp_numbers.find({}, {"_id": 0}):
        number_docs.append(doc)

    return build_contacts(
        invoice_docs,
        inbound_events,
        optout_docs,
        number_docs,
        q=q,
        filter=filter,
        limit=limit,
    )


@router.get("")
async def list_contacts(
    q: Optional[str] = Query(None, description="Free text over the name or phone digits."),
    firm_id: str = Query("NJ", description="NJ also owns the legacy untagged invoices; IE1 never sees them."),
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    filter: str = Query("all", pattern="^(all|opted_out|on_whatsapp|chatted)$"),
    current_user: dict = Depends(require_billing_view),
):
    """The contacts directory: invoices joined with chat, opt-outs and presence.

    The audience comes from INVOICES because the customers table has no
    firm_id, so it cannot say which firm a person belongs to.
    """
    return await load_contacts(firm_id, q, limit, filter)
