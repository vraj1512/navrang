"""Mailing-label list for customers.

Printing labels is the one customer export where a silent mistake is physical:
two labels for one household waste a sheet, a missing label means a customer is
never contacted. The grouping rules therefore live here as pure functions that
the endpoint and the tests share.

Rules
-----
* Only active customers are considered (``deleted_at`` is empty).
* A household (``family_id``) is one audience. All its active members inherit
  that family's *single* address, so a family never receives two labels.
* A usable ("strong") address is a street plus either a pincode or an area
  (city/village). Everyone on the same strong address shares one card, even
  when they belong to different families.
* A household with no street gets one card of its own keyed by its area, or by
  the household id when even the area is missing. These cards are reported as
  ``address_needed`` because no label can actually be mailed yet.
* Every active customer lands on exactly one card. The response carries
  ``duplicate_address_keys`` and ``duplicate_members`` so a caller can assert
  that invariant instead of trusting it.

The route is intentionally named ``/customer-mailing-list`` (singular
"customer-") so it can never be swallowed by ``/customers/{customer_id}``.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from typing import Any, Dict, Iterable, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from app import database
from app.dependencies import (
    require_customer_access,
    session_firm,
    ie1_only_customer_ids,
    ie1_only_customer_guard,
    and_query,
)
from app.services.customer_directory_filters import BLANK_VALUES

router = APIRouter()

PROJECTION = {
    "_id": 0,
    "id": 1,
    "name": 1,
    "contact": 1,
    "address": 1,
    "city": 1,
    "village": 1,
    "state": 1,
    "pincode": 1,
    "family_id": 1,
    "deleted_at": 1,
}

LABEL_HEADER = [
    "card_no", "recipient", "members", "line1", "line2", "state", "pincode", "phones",
]


def _clean(value: Any) -> str:
    """Trim, collapse internal whitespace, and treat legacy placeholders as blank."""
    text = " ".join(str(value or "").split())
    if text.casefold() in BLANK_VALUES:
        return ""
    return text


def _normalize(value: Any) -> str:
    """Case/punctuation-insensitive key. 'Main Road,' and 'main road' match."""
    text = str(value or "").casefold()
    tokens = re.findall(r"[a-z0-9\u0900-\u097F]+", text)
    return " ".join(token for token in tokens if token not in BLANK_VALUES)


def _pincode(value: Any) -> str:
    return re.sub(r"\D", "", str(value or ""))


def _area_of(customer: Dict[str, Any]) -> str:
    """City is the postal town; village is the fallback used by the directory."""
    return _clean(customer.get("city")) or _clean(customer.get("village"))


def _street_of(customer: Dict[str, Any]) -> str:
    """A real street line, not a village/city typed into the address field.

    A single word with no number (Dhandhusar) or the address repeating the
    village/city is not a doorstep. Printing it would send a label to the
    whole village, so it goes to address_needed.csv instead.
    """
    text = _clean(customer.get("address"))
    if not text:
        return ""
    normalized = _normalize(text)
    for prefix in ("at post ", "at ", "post ", "village ", "gam ", "taluka ", "ta "):
        if normalized.startswith(prefix):
            normalized = normalized[len(prefix):].strip()
    village = _normalize(customer.get("village"))
    city = _normalize(customer.get("city"))
    if normalized and (
        normalized == village
        or normalized == city
        or normalized == f"{village} {city}".strip()
    ):
        return ""
    if normalized and not re.search(r"\d", normalized) and len(normalized.split()) == 1:
        return ""
    return text


def _group_key(customer: Dict[str, Any]) -> str:
    family_id = _clean(customer.get("family_id"))
    if family_id:
        return f"family:{family_id}"
    return f"person:{_clean(customer.get('id')) or _clean(customer.get('name'))}"


def address_signature(customer: Dict[str, Any]) -> Optional[str]:
    """Strong-address key, or ``None`` when the street is unusable.

    Street + pincode is the strongest key. Without a pincode the street + area
    still identifies one doorstep reliably enough to print one label.
    """
    street = _normalize(_street_of(customer))
    if not street:
        return None
    pincode = _pincode(customer.get("pincode"))
    if pincode:
        return f"addr:{street}|{pincode}"
    area = _normalize(_area_of(customer))
    if area:
        return f"addr:{street}|{area}"
    return None


def _member_record(customer: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": _clean(customer.get("id")),
        "name": _clean(customer.get("name")) or "Unnamed customer",
        "phone": _clean(customer.get("contact")),
        "family_id": _clean(customer.get("family_id")) or None,
    }


def _choose_group_address(members: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Pick the one address a household inherits.

    A strong address wins over an area-only address. When members disagree,
    the most common strong key wins (ties broken by key) so the choice is
    deterministic instead of depending on database order.
    """
    strong: Dict[str, List[Dict[str, Any]]] = {}
    for member in members:
        key = address_signature(member)
        if key:
            strong.setdefault(key, []).append(member)

    if strong:
        key = min(strong, key=lambda k: (-len(strong[k]), k))
        source = sorted(strong[key], key=lambda m: (m.get("name") or "", m.get("id") or ""))[0]
        return {
            "kind": "strong",
            "signature": key,
            "line1": _street_of(source),
            "area": _area_of(source),
            "state": _clean(source.get("state")),
            "pincode": _pincode(source.get("pincode")),
            "needs_street": False,
        }

    areas: Dict[str, List[Dict[str, Any]]] = {}
    for member in members:
        area = _area_of(member)
        if area:
            areas.setdefault(_normalize(area), []).append(member)

    if areas:
        key = min(areas, key=lambda k: (-len(areas[k]), k))
        source = sorted(areas[key], key=lambda m: (m.get("name") or "", m.get("id") or ""))[0]
        return {
            "kind": "area",
            "signature": None,
            "line1": _area_of(source),
            "area": _area_of(source),
            "state": _clean(source.get("state")),
            "pincode": _pincode(source.get("pincode")),
            "needs_street": True,
        }

    source = sorted(members, key=lambda m: (m.get("name") or "", m.get("id") or ""))[0]
    return {
        "kind": "none",
        "signature": None,
        "line1": "",
        "area": "",
        "state": _clean(source.get("state")),
        "pincode": _pincode(source.get("pincode")),
        "needs_street": True,
    }


def _card_identity(group_key: str, members: List[Dict[str, Any]]):
    """The card key and address one bucket of members belongs to."""
    address = _choose_group_address(members)
    if address["kind"] == "strong":
        return address["signature"], address
    if address["kind"] == "area":
        return f"area:{group_key}:{_normalize(address['area'])}", address
    return f"none:{group_key}", address


def _card_payload(key: str, card: Dict[str, Any]) -> Dict[str, Any]:
    members = sorted(card["members"], key=lambda m: (m["name"], m["id"]))
    phones: List[str] = []
    for member in members:
        phone = member.get("phone")
        if phone and phone not in phones:
            phones.append(phone)
    address = card["address"]
    line1 = address["line1"]
    area = address["area"]
    if address["kind"] == "strong":
        line2 = ", ".join(part for part in (area, address["state"]) if part)
    else:
        # No street: the area is the only line we have, so do not repeat it.
        line2 = address["state"]
    return {
        "card_no": None,  # assigned after sorting
        "key": key,
        "recipient": members[0]["name"] if members else "",
        "members": [m["name"] for m in members],
        "member_ids": [m["id"] for m in members],
        "member_count": len(members),
        "line1": line1,
        "line2": line2,
        "state": address["state"],
        "pincode": address["pincode"],
        "phones": phones,
        "needs_street": bool(address["needs_street"]),
    }


def build_mailing_cards(customers: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """Group active customers into mailing cards plus the two self-checks."""
    active = [c for c in customers if not _clean(c.get("deleted_at"))]

    groups: Dict[str, List[Dict[str, Any]]] = {}
    for customer in active:
        groups.setdefault(_group_key(customer), []).append(customer)

    cards_by_key: Dict[str, Dict[str, Any]] = {}
    split_families = 0
    for group_key in sorted(groups):
        members = groups[group_key]
        buckets = [members]
        if group_key.startswith("family:"):
            by_signature: Dict[str, List[Dict[str, Any]]] = {}
            unplaced: List[Dict[str, Any]] = []
            for member in members:
                signature = address_signature(member)
                if signature:
                    by_signature.setdefault(signature, []).append(member)
                else:
                    unplaced.append(member)
            if len(by_signature) > 1:
                # A household record with two different streets is not one
                # doorstep. Print a card per address instead of sending one
                # member to the other member's address.
                split_families += 1
                buckets = list(by_signature.values())
                if unplaced:
                    buckets.append(unplaced)

        for bucket in buckets:
            card_key, address = _card_identity(group_key, bucket)
            card = cards_by_key.setdefault(
                card_key,
                {"key": card_key, "address": address, "members": []},
            )
            # A shared strong address normally comes from one household, but two
            # households on the same doorstep merge here. Keep the richer address.
            if address["kind"] == "strong" and card["address"]["kind"] != "strong":
                card["address"] = address
            card["members"].extend(_member_record(member) for member in bucket)

    cards = [_card_payload(key, cards_by_key[key]) for key in sorted(cards_by_key)]
    for index, card in enumerate(cards, start=1):
        card["card_no"] = index

    keys = [card["key"] for card in cards]
    seen_members: Dict[str, int] = {}
    for card in cards:
        for member_id in card["member_ids"]:
            seen_members[member_id] = seen_members.get(member_id, 0) + 1
    duplicate_members = sum(count - 1 for count in seen_members.values() if count > 1)
    people_on_cards = sum(card["member_count"] for card in cards)
    active_ids = {str(customer.get("id")) for customer in active if customer.get("id")}
    missing_members = len(active_ids - set(seen_members))

    return {
        "total": len(cards),
        "cards": cards,
        "people_on_cards": people_on_cards,
        "address_needed": sum(
            card["member_count"] for card in cards if card["needs_street"]
        ),
        "address_needed_cards": sum(1 for card in cards if card["needs_street"]),
        "checks": {
            "duplicate_address_keys": len(keys) - len(set(keys)),
            "duplicate_members": duplicate_members,
            "missing_members": missing_members,
            "family_address_conflicts": split_families,
        },
        "preview": cards[:5],
    }


def _csv_bytes(header: List[str], rows: List[List[Any]]) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(header)
    for row in rows:
        writer.writerow(row)
    return buffer.getvalue().encode("utf-8")


def render_zip(result: Dict[str, Any]) -> bytes:
    """labels.csv + address_needed.csv + summary.txt, all in memory."""
    # A card without a street cannot be printed. It must appear only in
    # address_needed.csv, never in the sheet the label printer uses.
    printable_cards = [card for card in result["cards"] if not card["needs_street"]]
    needed_cards = [card for card in result["cards"] if card["needs_street"]]
    label_rows = [
        [
            card["card_no"],
            card["recipient"],
            " / ".join(card["members"]),
            card["line1"],
            card["line2"],
            card["state"],
            card["pincode"],
            " / ".join(card["phones"]),
        ]
        for card in printable_cards
    ]
    needed_rows = [
        [
            card["card_no"],
            card["recipient"],
            " / ".join(card["members"]),
            card["line1"],
            card["line2"],
            card["state"],
            card["pincode"],
            " / ".join(card["phones"]),
        ]
        for card in needed_cards
    ]

    summary = "\n".join([
        "Navrang customer mailing list",
        f"Printable labels: {len(label_rows)}",
        f"Cards: {result['total']}",
        f"People on cards: {result['people_on_cards']}",
        f"People needing a street address: {result['address_needed']}",
        f"Cards needing a street address: {result['address_needed_cards']}",
        f"Duplicate address keys: {result['checks']['duplicate_address_keys']}",
        f"Duplicate members: {result['checks']['duplicate_members']}",
        f"Missing people: {result['checks']['missing_members']}",
        f"Households split by address: {result['checks']['family_address_conflicts']}",
        "",
        "address_needed.csv lists the cards that cannot be mailed until a street",
        "address is filled in on the customer profile.",
    ]) + "\n"

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("labels.csv", _csv_bytes(LABEL_HEADER, label_rows))
        archive.writestr("address_needed.csv", _csv_bytes(LABEL_HEADER, needed_rows))
        archive.writestr("summary.txt", summary.encode("utf-8"))
    return buffer.getvalue()


@router.get("/customer-mailing-list")
async def customer_mailing_list(
    request: Request,
    fmt: str = Query("json", alias="format"),
    _: dict = Depends(require_customer_access),
):
    """Mailing cards as JSON preview data or a printable ZIP of CSVs.

    Requires customer-module access: the payload contains names, phones and
    home addresses. IE1-only customers never appear in an NJ session's mailing
    list (audit L4) — a printed card is still their identity.
    """
    ie1_guard = ie1_only_customer_guard(
        [] if session_firm(None, request) == "IE1" else await ie1_only_customer_ids()
    )
    output = str(fmt or "json").strip().lower()
    if output not in {"json", "zip"}:
        raise HTTPException(status_code=400, detail="format must be json or zip")

    customers = [
        doc async for doc in database.db.customers.find(and_query({"deleted_at": None}, ie1_guard), PROJECTION)
    ]
    result = build_mailing_cards(customers)

    if output == "zip":
        return Response(
            content=render_zip(result),
            media_type="application/zip",
            headers={
                "Content-Disposition": 'attachment; filename="customer-mailing-list.zip"'
            },
        )
    return result
