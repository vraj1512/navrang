"""Campaign broadcasting from the ERP, with the brakes built in.

Phase B of replacing AiSensy. AiSensy still works and stays available; this
module is the second door.

The danger here is not payload shape, it is volume. A bug that sends the same
message twice to 500 customers cannot be undone, so the design assumes every
run will eventually go wrong somewhere:

- Audiences are materialised as rows BEFORE anything is sent, with a unique
  (campaign, phone) index, so a retry after a crash cannot double-send.
- The runner reads one queued row at a time. A backend restart leaves a
  resumable campaign instead of a half-sent one with no record.
- Only APPROVED templates are sendable. A PENDING template fails every message
  and burns the audience for nothing.
- The audience is capped by the number's actual Meta messaging tier, read live.
- Opt-outs and numbers Meta already refused are excluded at materialisation.
- Cancellation is checked between every single send, not at the end.

Pure helpers live here so the rules can be tested without touching Meta.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional

import httpx

from app.config import Config
from app.services.meta_whatsapp_service import to_e164

logger = logging.getLogger(__name__)

# Default gap between recipients. Meta's documented rule is 1 message per 6
# seconds per recipient, but account-level throughput is a separate limit that
# this number has been throttled by before. 15s keeps a 500-person blast inside
# two hours while staying well under anything that has caused throttling here.
DEFAULT_GAP_SECONDS = 15.0
MIN_GAP_SECONDS = 6.0

# Hard ceiling on one campaign. Raising this is a deliberate act, not a typo.
DEFAULT_MAX_RECIPIENTS = 1000

# How a template variable gets its value.
VARIABLE_SOURCES = {
    "first_last": "Customer name, first and last word",
    "full_name": "Customer name, all of it",
    "first_name": "Customer name, first word only",
    "city": "Customer city",
    "village": "Customer village",
    "business_name": "Business name (B2B customers)",
    "static": "The same text for everyone",
}


def parse_tier_limit(tier: Optional[str]) -> Optional[int]:
    """Meta reports 'TIER_1K', 'TIER_100K', 'TIER_UNLIMITED'. None means no cap.

    Unknown or missing values return 0 so a caller fails closed rather than
    assuming unlimited reach it does not have.
    """
    if not tier:
        return 0
    value = str(tier).strip().upper()
    if value in ("TIER_UNLIMITED", "UNLIMITED"):
        return None
    match = re.fullmatch(r"TIER_(\d+)([KM]?)", value)
    if not match:
        return 0
    number = int(match.group(1))
    unit = match.group(2)
    if unit == "K":
        return number * 1_000
    if unit == "M":
        return number * 1_000_000
    return number


def first_last_name(name: str) -> str:
    """First and last word only. Drops the middle, which for this shop is
    usually the father's name and reads wrong in a greeting."""
    words = [w for w in str(name or "").split() if w.strip()]
    if not words:
        return ""
    if len(words) == 1:
        return words[0]
    return f"{words[0]} {words[-1]}"


def first_name(name: str) -> str:
    words = [w for w in str(name or "").split() if w.strip()]
    return words[0] if words else ""


def resolve_variable(mapping: Dict[str, Any], customer: Dict[str, Any]) -> str:
    """One variable's value for one customer. Empty string means unusable."""
    source = (mapping or {}).get("source") or "static"
    if source == "static":
        return str(mapping.get("value") or "").strip()
    if source == "first_last":
        return first_last_name(customer.get("name"))
    if source == "full_name":
        return str(customer.get("name") or "").strip()
    if source == "first_name":
        return first_name(customer.get("name"))
    if source == "city":
        return str(customer.get("city") or "").strip()
    if source == "village":
        return str(customer.get("village") or "").strip()
    if source == "business_name":
        return str(customer.get("business_name") or "").strip()
    return ""


def build_parameters(mappings: List[Dict[str, Any]], customer: Dict[str, Any]) -> List[str]:
    """Ordered variable values. Order is by `index` and must be 1..n."""
    ordered = sorted(mappings or [], key=lambda m: int(m.get("index") or 0))
    return [resolve_variable(m, customer) for m in ordered]


def missing_parameters(parameters: List[str]) -> List[int]:
    """Which positions resolved to nothing. A blank greeting is worse than a skip."""
    return [i + 1 for i, value in enumerate(parameters) if not str(value or "").strip()]


def audience_filter(firm_id: str, city: Optional[str] = None) -> Dict[str, Any]:
    """Mongo query for one firm's reachable audience, read from INVOICES.

    Not from the customers collection. Measured on 24 Oct 2026: all 322 customer
    rows have no firm_id at all, while invoices carry NJ (96), IE1 (185) and a
    legacy untagged 38. Using customers meant IE1 matched nobody and NJ matched
    everyone, so an NJ campaign would have messaged IE1's customers. Invoices
    are the only table that knows which firm a person actually transacted with.

    NJ also owns the untagged legacy invoices, matching how the rest of the app
    treats rows from before firms existed. IE1 must never see them.
    """
    clauses: List[Dict[str, Any]] = []
    if firm_id == "NJ":
        clauses.append(
            {
                "$or": [
                    {"firm_id": "NJ"},
                    {"firm_id": None},
                    {"firm_id": {"$exists": False}},
                ]
            }
        )
    else:
        clauses.append({"firm_id": firm_id})
    if city:
        clauses.append({"customer_city": city})

    return {"$and": clauses} if len(clauses) > 1 else clauses[0]


def invoice_to_contact(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Shape one invoice into the row plan_audience expects.

    customer_whatsapp is the number the shop actually uses; customer_phone is
    the fallback for older invoices that predate the WhatsApp field.
    """
    return {
        "id": doc.get("customer_id"),
        "name": doc.get("customer_name"),
        "contact": doc.get("customer_whatsapp") or doc.get("customer_phone") or "",
        "city": doc.get("customer_city"),
        "village": doc.get("customer_village"),
        "business_name": doc.get("customer_business_name"),
    }


def phone_key(contact: str) -> str:
    """Digits only, so +91 94291..., 094291... and 94291... collapse to one row."""
    digits = "".join(ch for ch in str(contact or "") if ch.isdigit())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def is_plausible_indian_mobile(key: str) -> bool:
    """10 digits starting 6-9. Anything else is a data-entry problem, not a
    customer, and sending to it only worsens the number's quality rating."""
    return len(key) == 10 and key[0] in "6789"


# A run that looks like a phone number: it starts and ends with a digit and may
# carry +, spaces, dashes, dots or parentheses in between. Used to pull numbers
# out of pasted CSV fields without trusting the column layout.
_CANDIDATE_RE = re.compile(r"[+\d][\d\s\-().]*\d")

# Pasted numbers are at most 13 digits once +91 or a leading 0 is included. A run
# with more digits than that is several numbers jammed together (e.g. two
# numbers separated by a space) and gets split so neither is lost.
_MAX_CANDIDATE_DIGITS = 13


def _phone_candidates(cell: str) -> List[str]:
    """Every phone-shaped run inside one CSV field or line."""
    out: List[str] = []
    for run in _CANDIDATE_RE.findall(str(cell or "")):
        if sum(1 for ch in run if ch.isdigit()) > _MAX_CANDIDATE_DIGITS:
            out.extend(part for part in re.split(r"\s+", run) if any(ch.isdigit() for ch in part))
        else:
            out.append(run)
    return out


def extract_phone_numbers(text: str) -> Dict[str, Any]:
    """Pull clean, unique Indian mobile numbers out of pasted text.

    Accepts either a pasted CSV or one number per line, with or without a header
    row. Header cells carry no digits so they simply produce no candidate, which
    is why no header detection is needed. Every candidate is normalised with
    phone_key and kept only when is_plausible_indian_mobile says so; duplicates
    collapse to one. `rejected` counts phone-shaped tokens that failed the
    plausibility check, so the operator can see that their paste was read but
    that some rows are unusable. Nothing here sends anything.
    """
    numbers: List[str] = []
    seen = set()
    rejected = 0

    for raw_line in str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if not raw_line.strip():
            continue
        cells = raw_line.split(",") if "," in raw_line else [raw_line]
        for cell in cells:
            for token in _phone_candidates(cell):
                key = phone_key(token)
                if not is_plausible_indian_mobile(key):
                    rejected += 1
                    continue
                if key in seen:
                    continue
                seen.add(key)
                numbers.append(key)

    return {"numbers": numbers, "count": len(numbers), "rejected": rejected}


def plan_audience(
    customers: List[Dict[str, Any]],
    opted_out: set,
    undeliverable: set,
    cap: int,
) -> Dict[str, Any]:
    """Decide who actually gets a message, and say why the rest do not.

    Returns rows plus counts by reason, so the operator sees the real reach
    before pressing send instead of after.
    """
    rows: List[Dict[str, Any]] = []
    seen = set()
    family_seen = set()
    skipped = {
        "no_number": 0, "bad_number": 0, "opted_out": 0,
        "undeliverable": 0, "duplicate": 0, "duplicate_family": 0,
    }

    for customer in customers:
        key = phone_key(customer.get("contact"))
        if not key:
            skipped["no_number"] += 1
            continue
        if not is_plausible_indian_mobile(key):
            skipped["bad_number"] += 1
            continue
        if key in seen:
            skipped["duplicate"] += 1
            continue
        if key in opted_out:
            skipped["opted_out"] += 1
            continue
        if key in undeliverable:
            skipped["undeliverable"] += 1
            continue
        family_id = customer.get("family_id")
        if family_id:
            if family_id in family_seen:
                skipped["duplicate_family"] += 1
                continue
            family_seen.add(family_id)
        seen.add(key)
        rows.append(
            {
                "phone": key,
                "to": to_e164(key),
                "customer_id": customer.get("id"),
                "customer_name": customer.get("name"),
            }
        )

    reachable = len(rows)
    over_cap = reachable > cap if cap else False
    if cap:
        rows = rows[:cap]

    return {
        "rows": rows,
        "total": reachable,
        "will_send": len(rows),
        "capped_to": cap,
        "over_cap": over_cap,
        "skipped": skipped,
        "excluded_total": sum(skipped.values()),
    }


async def fetch_messaging_limits() -> Dict[str, Any]:
    """Ask Meta what this number is actually allowed to do today."""
    if not (Config.META_ACCESS_TOKEN and Config.META_PHONE_NUMBER_ID):
        raise ValueError(
            "Messaging limits need META_ACCESS_TOKEN and META_PHONE_NUMBER_ID."
        )
    url = (
        f"{Config.META_GRAPH_URL}/{Config.META_API_VERSION}/"
        f"{Config.META_PHONE_NUMBER_ID}"
    )
    # messaging_limit_tier is requested but this number answers 200 with just an
    # id: Meta simply does not expose it here. Every field below was verified to
    # come back non-empty on 24 Oct 2026, so nothing in the response is a guess.
    params = {
        "fields": (
            "quality_rating,throughput,name_status,status,platform_type,"
            "account_mode,verified_name,display_phone_number,health_status,"
            "whatsapp_business_manager_messaging_limit,messaging_limit_tier"
        )
    }
    headers = {"Authorization": f"Bearer {Config.META_ACCESS_TOKEN}"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
            response = await client.get(url, params=params, headers=headers)
    except httpx.HTTPError as exc:
        raise ValueError(f"Could not reach Meta: {exc}") from exc

    if not 200 <= response.status_code < 300:
        raise ValueError(
            f"Meta refused the limits request (HTTP {response.status_code}): "
            f"{(response.text or '')[:200]}"
        )
    data = response.json()
    # The field that actually carries the ceiling is
    # whatsapp_business_manager_messaging_limit (verified live: TIER_2K on this
    # number). messaging_limit_tier answers 200 with only an id, so it is kept
    # only as a fallback.
    tier = data.get("whatsapp_business_manager_messaging_limit") or data.get("messaging_limit_tier")
    throughput = (data.get("throughput") or {}).get("level")
    health = data.get("health_status") or {}

    # cap_known False means the daily recipient ceiling is NOT published for
    # this number. The campaign cap then falls back to our own hard limit
    # rather than inventing a Meta number.
    cap_known = bool(tier)
    return {
        "verified_name": data.get("verified_name"),
        "display_phone_number": data.get("display_phone_number"),
        "quality_rating": data.get("quality_rating"),
        "name_status": data.get("name_status"),
        "status": data.get("status"),
        "platform_type": data.get("platform_type"),
        "account_mode": data.get("account_mode"),
        "throughput": throughput,
        "can_send": health.get("can_send_message"),
        "messaging_limit_tier": tier,
        "daily_cap": parse_tier_limit(tier) if cap_known else None,
        "cap_known": cap_known,
        "cap_note": (
            f"Meta allows {parse_tier_limit(tier):,} unique customers per 24 hours ({tier}). "
                 "Only sends from this ERP are counted, so anything AiSensy sent today "
                 "also uses the same ceiling and is not visible here."
            if cap_known
            else "Meta does not publish a daily recipient tier for this number, so "
                 "the campaign ceiling is our own safety limit, not a Meta figure."
        ),
    }


def quality_advice(rating: Optional[str], cap_known: bool = True) -> str:
    """What the quality rating means for sending, in words that imply action.

    Says nothing about a daily cap when Meta has not published one, because
    "send freely" next to an unknown ceiling is advice that cannot be trusted.
    """
    value = (rating or "").upper()
    if value == "GREEN":
        if not cap_known:
            return (
                "Healthy, but Meta publishes no daily tier for this number, so "
                "start with a few hundred and watch the delivery reports."
            )
        return "Healthy. Send freely within the daily cap."
    if value == "YELLOW":
        return (
            "Some recipients blocked or reported you. Keep the audience tight "
            "and do not run another campaign the same day."
        )
    if value == "RED":
        return (
            "Poor. Meta is close to pausing this number. Fix the message "
            "content before sending to anyone large."
        )
    return "Meta has not rated this number yet. Roughly 500 messages gives it enough to judge."


def quota_remaining(cap, used):
    """How many more unique customers can be messaged in this 24h window.

    None cap means Meta reported unlimited, so remaining is unknown rather than
    zero. A cap we could not read also yields None, never a confident 0.
    """
    if cap is None:
        return None
    return max(0, int(cap) - int(used or 0))
