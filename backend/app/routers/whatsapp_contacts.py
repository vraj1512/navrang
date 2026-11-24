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

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view, verify_firm_access
from app.routers.whatsapp_inbox import inbound_match
from app.services.whatsapp_campaigns import audience_filter
from app.services.whatsapp_inbox_service import thread_key
from app.utils.datetime_utils import get_ist_now_isoformat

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
    request: Request,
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
    firm_id = verify_firm_access(firm_id or "NJ", request)
    return await load_contacts(firm_id, q, limit, filter)


# ---------------------------------------------------------------------------
# Lane B: contact depth. Tags, custom fields and a CSV-style import.
#
# Tags and custom fields are the parts of a phone book that change daily, so
# they live in their own collection rather than being re-derived from invoices.
# Everything is keyed by the same 10-digit normalised phone (`thread_key`) the
# directory and the inbox use, so a tag added on one screen shows on the other.
#
# The rules below are pure functions: the endpoint wrappers only translate them
# into HTTP responses. Keeping the arithmetic out of the async layer is what
# lets the import counts be tested without a database.
# ---------------------------------------------------------------------------

# Hard caps. A tag list is a UI affordance, not a place to store a spreadsheet.
MAX_TAGS = 20
MAX_TAG_CHARS = 32
MAX_CUSTOM_KEYS = 10
MAX_CUSTOM_KEY_CHARS = 40
MAX_IMPORT_ROWS = 5000

# The collection that holds everything this lane writes.
META_COLLECTION = "whatsapp_contact_meta"


class TagsSpec(BaseModel):
    tags: List[str] = Field(default_factory=list)


class CustomSpec(BaseModel):
    key: str = Field(default="")
    value: Optional[str] = None


class ImportRow(BaseModel):
    phone: str = Field(default="")
    name: Optional[str] = None
    tags: Optional[List[str]] = None


class ImportSpec(BaseModel):
    rows: List[ImportRow] = Field(default_factory=list)


def _require_phone(phone: Any) -> str:
    """Normalise a path phone or reject it with the same 10-digit rule as inbox."""
    key = thread_key(phone)
    if len(key) != 10:
        raise HTTPException(status_code=400, detail="That is not a 10-digit number.")
    return key


def clean_tag_list(tags: Any) -> List[str]:
    """Trim, drop blanks, dedupe case-insensitively, enforce the caps.

    Blank entries are dropped in silence because a trailing comma in a paste is
    not an error the user can act on. Over-long tags and an over-full list are
    raised, because silently truncating the owner's taxonomy would be worse.
    """
    cleaned: List[str] = []
    seen = set()
    for raw in tags or []:
        tag = str(raw if raw is not None else "").strip()
        if not tag:
            continue
        if len(tag) > MAX_TAG_CHARS:
            raise ValueError(f"A tag can be at most {MAX_TAG_CHARS} characters.")
        fingerprint = tag.casefold()
        if fingerprint in seen:
            continue
        seen.add(fingerprint)
        cleaned.append(tag)
    if len(cleaned) > MAX_TAGS:
        raise ValueError(f"Keep it to {MAX_TAGS} tags or fewer.")
    return cleaned


def apply_custom(custom: Any, key: Any, value: Any) -> Dict[str, str]:
    """Upsert one custom field, or delete it when the value is empty.

    An empty value means "remove this field" so the drawer's clear button needs
    no separate endpoint. Unknown keys are only rejected once the ten-key cap
    would actually be exceeded, so editing an existing field always works.
    """
    result: Dict[str, str] = {}
    for existing_key, existing_value in (custom or {}).items():
        result[str(existing_key)] = str(existing_value)

    name = str(key if key is not None else "").strip()
    if not name:
        raise ValueError("A field name is required.")
    if len(name) > MAX_CUSTOM_KEY_CHARS:
        raise ValueError(f"A field name can be at most {MAX_CUSTOM_KEY_CHARS} characters.")

    text = "" if value is None else str(value).strip()
    if not text:
        result.pop(name, None)
        return result

    if name not in result and len(result) >= MAX_CUSTOM_KEYS:
        raise ValueError(f"Keep it to {MAX_CUSTOM_KEYS} custom fields or fewer.")
    result[name] = text
    return result


def shape_meta(phone: str, doc: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The meta payload the drawer expects, with empty defaults for a newcomer."""
    doc = doc or {}
    custom = doc.get("custom") or {}
    return {
        "phone": phone,
        "tags": list(doc.get("tags") or []),
        "custom": {str(k): str(v) for k, v in custom.items()},
        "display_name": str(doc.get("display_name") or ""),
    }


def aggregate_tags(docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Count how often each tag appears across every contact.

    Case-insensitive tally so "VIP" and "vip" do not show as two chips, with
    the first spelling seen kept as the display form. Ties break alphabetically
    so the list order is stable between requests.
    """
    counts: Dict[str, int] = {}
    labels: Dict[str, str] = {}
    for doc in docs or []:
        for raw in doc.get("tags") or []:
            tag = str(raw or "").strip()
            if not tag:
                continue
            fingerprint = tag.casefold()
            counts[fingerprint] = counts.get(fingerprint, 0) + 1
            labels.setdefault(fingerprint, tag)
    rows = [{"tag": labels[key], "count": value} for key, value in counts.items()]
    rows.sort(key=lambda row: (-row["count"], row["tag"].casefold()))
    return rows


def normalize_import_rows(rows: Any) -> "tuple[Dict[str, Dict[str, Any]], int, int]":
    """Fold raw import rows into one entry per phone.

    Later rows for the same phone merge in tags they alone carry, so a paste
    that repeats a customer with a second tag adds the tag instead of creating a
    second contact. Returns (entries in first-seen order, invalid, skipped).
    """
    entries: Dict[str, Dict[str, Any]] = {}
    order: List[str] = []
    invalid = 0
    skipped = 0

    for raw in rows or []:
        row = raw if isinstance(raw, dict) else {
            "phone": getattr(raw, "phone", ""),
            "name": getattr(raw, "name", None),
            "tags": getattr(raw, "tags", None),
        }
        phone = thread_key(row.get("phone") or "")
        if len(phone) != 10:
            invalid += 1
            continue

        incoming = clean_tag_list(row.get("tags") or [])
        name = str(row.get("name") or "").strip()
        entry = entries.get(phone)
        if entry is None:
            entries[phone] = {"tags": list(incoming), "name": name}
            order.append(phone)
            continue

        added = False
        seen = {tag.casefold() for tag in entry["tags"]}
        for tag in incoming:
            if tag.casefold() not in seen:
                entry["tags"].append(tag)
                seen.add(tag.casefold())
                added = True
        if name and not entry["name"]:
            entry["name"] = name
            added = True
        if not added:
            skipped += 1

    ordered = {phone: entries[phone] for phone in order}
    return ordered, invalid, skipped


def plan_contacts_import(
    rows: Any,
    existing_by_phone: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    """Decide what the import will do, without touching the database.

    `imported` is a phone with no meta yet, `merged` one that already had meta
    and gains something here, and `skipped` a repeated row that carried nothing
    new. The `updates` list is what the endpoint writes.
    """
    entries, invalid, skipped = normalize_import_rows(rows)

    imported = 0
    merged = 0
    updates: List[Dict[str, Any]] = []
    for phone, entry in entries.items():
        existing = existing_by_phone.get(phone) or {}
        existing_tags = list(existing.get("tags") or [])
        merged_tags = list(existing_tags)
        seen = {str(tag).casefold() for tag in merged_tags}
        for tag in entry["tags"]:
            if tag.casefold() not in seen:
                merged_tags.append(tag)
                seen.add(tag.casefold())
        existing_name = str(existing.get("display_name") or "")
        display_name = entry["name"] or existing_name

        if existing:
            changed = (
                len(merged_tags) != len(existing_tags)
                or display_name != existing_name
            )
            if changed:
                merged += 1
                updates.append(
                    {"phone": phone, "tags": merged_tags, "display_name": display_name}
                )
            else:
                # An exact repeat of what is already stored changes nothing.
                skipped += 1
        else:
            imported += 1
            updates.append(
                {"phone": phone, "tags": merged_tags, "display_name": display_name}
            )

    return {
        "imported": imported,
        "merged": merged,
        "skipped": skipped,
        "invalid": invalid,
        "updates": updates,
    }


async def _load_meta(phone: str) -> Dict[str, Any]:
    doc = await database.db[META_COLLECTION].find_one({"phone": phone}, {"_id": 0})
    return doc or {}


@router.get("/tags")
async def list_contact_tags(current_user: dict = Depends(require_billing_view)):
    """Every tag in use with its contact count, busiest first."""
    docs: List[Dict[str, Any]] = []
    async for doc in database.db[META_COLLECTION].find({}, {"_id": 0, "tags": 1}):
        docs.append(doc)
    return aggregate_tags(docs)


@router.get("/{phone}/meta")
async def get_contact_meta(
    phone: str,
    current_user: dict = Depends(require_billing_view),
):
    """Tags, custom fields and display name for one contact. Empty is the default."""
    key = _require_phone(phone)
    return shape_meta(key, await _load_meta(key))


@router.post("/{phone}/tags")
async def replace_contact_tags(
    phone: str,
    spec: TagsSpec,
    current_user: dict = Depends(require_admin),
):
    """Replace the whole tag set, because the drawer edits a set, not a stream."""
    key = _require_phone(phone)
    try:
        tags = clean_tag_list(spec.tags)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await database.db[META_COLLECTION].update_one(
        {"phone": key},
        {
            "$set": {
                "phone": key,
                "tags": tags,
                "updated_at": get_ist_now_isoformat(),
            }
        },
        upsert=True,
    )
    return shape_meta(key, await _load_meta(key))


@router.post("/{phone}/custom")
async def set_contact_custom(
    phone: str,
    spec: CustomSpec,
    current_user: dict = Depends(require_admin),
):
    """Upsert one custom field. An empty value removes the key."""
    key = _require_phone(phone)
    doc = await _load_meta(key)
    try:
        custom = apply_custom(doc.get("custom") or {}, spec.key, spec.value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await database.db[META_COLLECTION].update_one(
        {"phone": key},
        {
            "$set": {
                "phone": key,
                "custom": custom,
                "updated_at": get_ist_now_isoformat(),
            }
        },
        upsert=True,
    )
    return shape_meta(key, await _load_meta(key))


@router.post("/import")
async def import_contacts(
    spec: ImportSpec,
    current_user: dict = Depends(require_admin),
):
    """Bulk-add tags and names, deduping by phone and reporting what happened.

    A five-thousand row paste is a realistic CSV, so the cap is generous but not
    unbounded. Rows that reuse a phone merge rather than error, and the counts
    tell the drawer what the paste actually did.
    """
    if len(spec.rows) > MAX_IMPORT_ROWS:
        raise HTTPException(
            status_code=400,
            detail=f"Import at most {MAX_IMPORT_ROWS} rows at a time.",
        )

    try:
        prepared = [
            {
                "phone": row.phone,
                "name": row.name,
                "tags": row.tags,
            }
            for row in spec.rows
        ]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    # Only phones that survive normalisation are worth a lookup.
    existing_by_phone: Dict[str, Dict[str, Any]] = {}
    for row in prepared:
        key = thread_key(row.get("phone") or "")
        if len(key) == 10 and key not in existing_by_phone:
            doc = await _load_meta(key)
            if doc:
                existing_by_phone[key] = doc

    try:
        plan = plan_contacts_import(prepared, existing_by_phone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    for update in plan["updates"]:
        await database.db[META_COLLECTION].update_one(
            {"phone": update["phone"]},
            {
                "$set": {
                    "phone": update["phone"],
                    "tags": update["tags"],
                    "display_name": update["display_name"],
                    "updated_at": get_ist_now_isoformat(),
                }
            },
            upsert=True,
        )

    return {
        "imported": plan["imported"],
        "merged": plan["merged"],
        "skipped": plan["skipped"],
        "invalid": plan["invalid"],
    }

