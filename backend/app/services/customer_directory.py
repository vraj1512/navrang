"""Customer directory helpers: source tags, duplicate evidence, merge planning.

The rules here are deliberately conservative. A duplicate suggestion needs
corroborating evidence, and a merge is refused when the two records look like
different people. Nothing in this module writes to the database; the router
does that inside a transaction after re-checking the same rules.
"""

import re
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

from app.services.customer_families import (
    address_key,
    given_name,
    name_tokens,
    normalize_father,
    normalize_phone,
    same_person,
    surname_of,
)

# Imported old-shop rows were created on this date; anything older was created
# by the shop in Navrang. A merged original therefore counts as both sources.
IMPORT_DAY = "2026-10-25"
RESERVED_TAGS = {"old-erp", "new-erp", "merged", "duplicate"}
TAG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,23}$")
MAX_TAGS = 12

FILL_FIELDS = [
    "prefix", "father_name", "address", "city", "state", "village", "pincode",
    "aadhar", "pan", "gstin", "business_name", "religion", "caste",
    "family_id", "firm_id",
]

REFERENCE_COLLECTIONS = [
    "invoices", "orders", "advances", "customer_debits", "installment_plans",
    "customer_interactions", "sales_entries", "settlements",
]


def normalize_tag(value: Any) -> Optional[str]:
    tag = str(value or "").strip().lower()
    if not tag:
        return None
    if tag in RESERVED_TAGS or not TAG_PATTERN.match(tag):
        return None
    return tag


def normalize_tags(values: Any) -> List[str]:
    if not isinstance(values, list):
        return []
    out: List[str] = []
    for value in values:
        tag = normalize_tag(value)
        if tag and tag not in out:
            out.append(tag)
        if len(out) >= MAX_TAGS:
            break
    return out


def source_tags(customer: Dict[str, Any]) -> List[str]:
    """Derived Old ERP / New ERP / Merged markers. Never stored."""
    tags: List[str] = []
    if customer.get("munim_user_id"):
        tags.append("old-erp")
    created = str(customer.get("created_at") or "")
    if not customer.get("munim_user_id") or (created and created < IMPORT_DAY):
        tags.append("new-erp")
    if customer.get("merged_count") or customer.get("merged_into"):
        tags.append("merged")
    return tags


def phone_valid(customer: Dict[str, Any]) -> bool:
    return bool(normalize_phone(customer.get("contact")))


def suggest_keeper(members: List[Dict[str, Any]]) -> Optional[str]:
    """The record most useful to keep: a usable phone, then the most history."""
    with_phone = [m for m in members if phone_valid(m)]
    pool = with_phone or members
    if not pool:
        return None
    best = max(pool, key=lambda m: (m.get("legacy_total_spend") or 0, m.get("legacy_invoice_count") or 0))
    return best.get("id")


def _name_parts(name: Any) -> Tuple[str, List[str], str]:
    """First name, middle tokens and surname after dropping shop honorifics."""
    tokens = name_tokens(name)
    if not tokens:
        return "", [], ""
    first = given_name(tokens[0])
    surname = tokens[-1] if len(tokens) > 1 else ""
    middle = tokens[1:-1] if len(tokens) > 2 else []
    return first, middle, surname


def _middle_evidence(a_middle: List[str], b_middle: List[str]) -> Optional[Tuple[str, int]]:
    """Middle names are extra evidence, never a reason to merge on their own."""
    if not a_middle and not b_middle:
        return None
    if a_middle and b_middle:
        a = " ".join(a_middle)
        b = " ".join(b_middle)
        if a == b:
            return "same middle name", 10
        if len(a_middle) == len(b_middle) and all(x[:1] == y[:1] for x, y in zip(a_middle, b_middle)):
            return "middle name matches", 5
        if SequenceMatcher(None, a, b).ratio() >= 0.86:
            return "middle name matches", 5
        return None
    # One side simply never recorded a middle name. This is weak evidence, so
    # it only adds a small nudge when another signal already exists.
    return "middle name on one record only", 5


def _address_evidence(address_a: str, address_b: str) -> Optional[Tuple[str, int]]:
    """Exact address is strong; a close spelling gets a smaller nudge."""
    if not address_a or not address_b:
        return None
    if address_a == address_b:
        return "same address", 15
    a_tokens, b_tokens = set(address_a.split()), set(address_b.split())
    if len(a_tokens) >= 2 and len(b_tokens) >= 2:
        overlap = len(a_tokens & b_tokens) / max(1, min(len(a_tokens), len(b_tokens)))
        if overlap >= 0.6:
            return "similar address", 10
    if SequenceMatcher(None, address_a, address_b).ratio() >= 0.82:
        return "similar address", 10
    return None


def _pair_evidence(a: Dict[str, Any], b: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    fa, fb = normalize_father(a.get("father_name")), normalize_father(b.get("father_name"))
    # Two different fathers is the strongest signal that these are two people.
    if fa and fb and fa != fb:
        return None

    first_a, middle_a, _ = _name_parts(a.get("name"))
    first_b, middle_b, _ = _name_parts(b.get("name"))
    if not first_a or not first_b:
        return None
    first_ok = (
        first_a == first_b
        or SequenceMatcher(None, first_a, first_b).ratio() >= 0.86
        or (min(len(first_a), len(first_b)) >= 4 and (first_a.startswith(first_b) or first_b.startswith(first_a)))
    )
    if not first_ok:
        return None

    name_a, name_b = " ".join(name_tokens(a.get("name"))), " ".join(name_tokens(b.get("name")))
    aa, ab = address_key(a.get("address")), address_key(b.get("address"))
    pa, pb = normalize_phone(a.get("contact")), normalize_phone(b.get("contact"))
    city_a = " ".join(name_tokens(a.get("city") or a.get("village")))
    city_b = " ".join(name_tokens(b.get("city") or b.get("village")))

    score = 0
    reasons: List[str] = []
    corroborated = False
    if pa and pa == pb:
        score += 50
        reasons.append("same phone number")
        corroborated = True
    if fa and fa == fb:
        score += 20
        reasons.append("same father name")
        corroborated = True
    address_match = _address_evidence(aa, ab)
    if address_match:
        reason, points = address_match
        score += points
        reasons.append(reason)
        corroborated = True
    if name_a and name_a == name_b:
        score += 15
        reasons.append("same full name")
    middle_match = _middle_evidence(middle_a, middle_b)
    if middle_match:
        reason, points = middle_match
        score += points
        reasons.append(reason)
    if city_a and city_a == city_b:
        score += 5
        reasons.append("same city")

    if not corroborated or score < 30:
        return None
    confidence = "high" if score >= 35 else "medium"
    return {"confidence": confidence, "score": score, "reasons": reasons}


def _brief(customer: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": customer.get("id"),
        "name": customer.get("name"),
        "father_name": customer.get("father_name"),
        "contact": customer.get("contact"),
        "address": customer.get("address"),
        "city": customer.get("city"),
        "village": customer.get("village"),
        "middle_name": " ".join(_name_parts(customer.get("name"))[1]),
        "family_id": customer.get("family_id"),
        "munim_user_id": customer.get("munim_user_id"),
        "legacy_invoice_count": customer.get("legacy_invoice_count") or 0,
        "legacy_total_spend": customer.get("legacy_total_spend") or 0,
        "legacy_last_invoice_date": customer.get("legacy_last_invoice_date"),
        "created_at": customer.get("created_at"),
        "tags": customer.get("tags") or [],
        "auto_tags": source_tags(customer),
        "source_note": customer.get("source_note"),
        "phone_valid": phone_valid(customer),
    }


def duplicate_groups(customers: List[Dict[str, Any]], max_groups: int = 50) -> List[Dict[str, Any]]:
    """Candidate duplicate people, with the evidence that produced them."""
    by_surname: Dict[str, List[Dict[str, Any]]] = {}
    for customer in customers:
        surname = surname_of(customer)
        if surname:
            by_surname.setdefault(surname, []).append(customer)

    groups: List[Dict[str, Any]] = []
    seen = set()
    for members in by_surname.values():
        if len(members) < 2:
            continue
        for i in range(len(members)):
            for j in range(i + 1, len(members)):
                a, b = members[i], members[j]
                pair = tuple(sorted([str(a.get("id")), str(b.get("id"))]))
                if pair in seen:
                    continue
                evidence = _pair_evidence(a, b)
                if not evidence:
                    continue
                seen.add(pair)
                families = {m.get("family_id") for m in (a, b)}
                already_family = len(families) == 1 and None not in families
                groups.append({
                    **evidence,
                    "members": [_brief(a), _brief(b)],
                    "keeper_suggestion": suggest_keeper([a, b]),
                    "already_family": already_family,
                })

    groups.sort(key=lambda g: (-g["score"], g["members"][0].get("name") or ""))
    return groups[:max_groups]


def merge_check(
    keeper: Dict[str, Any],
    duplicate: Dict[str, Any],
    allow_different_phones: bool,
    allow_weak_match: bool = False,
) -> Tuple[bool, str]:
    """Re-check a merge on the server. Returns (allowed, reason).

    ``allow_weak_match`` lets an admin merge a pair a person picked by hand even
    when ``_pair_evidence`` finds no corroborating evidence. Every identity
    guard still applies: same id, deleted rows, names that are not the same
    person, conflicting father names, and differing phones unless explicitly
    allowed.
    """
    if not keeper or not duplicate:
        return False, "Both customers are required"
    if keeper.get("id") == duplicate.get("id"):
        return False, "A customer cannot be merged with itself"
    if keeper.get("deleted_at") or duplicate.get("deleted_at"):
        return False, "One of the customers is already removed"
    if not same_person(keeper.get("name"), duplicate.get("name")):
        return False, "The names do not describe the same person"

    kf = normalize_father(keeper.get("father_name"))
    df = normalize_father(duplicate.get("father_name"))
    if kf and df and kf != df:
        return False, "The father names differ"

    kp = normalize_phone(keeper.get("contact"))
    dp = normalize_phone(duplicate.get("contact"))
    if kp and dp and kp != dp and not allow_different_phones:
        return False, "The two records have different phone numbers. Confirm that they are one person."
    if not allow_weak_match and _pair_evidence(keeper, duplicate) is None:
        return False, "There is not enough matching evidence to merge these records"
    return True, ""


def merge_update(keeper: Dict[str, Any], duplicate: Dict[str, Any]) -> Dict[str, Any]:
    """Fields to write on the keeper. The duplicate is soft-deleted separately."""
    update: Dict[str, Any] = {}
    for field in FILL_FIELDS:
        if not keeper.get(field) and duplicate.get(field):
            update[field] = duplicate[field]

    count = (keeper.get("legacy_invoice_count") or 0) + (duplicate.get("legacy_invoice_count") or 0)
    spend = (keeper.get("legacy_total_spend") or 0) + (duplicate.get("legacy_total_spend") or 0)
    if count != (keeper.get("legacy_invoice_count") or 0):
        update["legacy_invoice_count"] = count
    if spend != (keeper.get("legacy_total_spend") or 0):
        update["legacy_total_spend"] = round(spend, 2)
    dates = [d for d in (keeper.get("legacy_last_invoice_date"), duplicate.get("legacy_last_invoice_date")) if d]
    if dates and max(dates) != (keeper.get("legacy_last_invoice_date") or ""):
        update["legacy_last_invoice_date"] = max(dates)

    tags = list(dict.fromkeys((keeper.get("tags") or []) + (duplicate.get("tags") or [])))[:MAX_TAGS]
    if tags != (keeper.get("tags") or []):
        update["tags"] = tags

    # If the keeper has no number and the duplicate does, keeping the number is
    # the whole point of the merge. Never overwrite a keeper's existing number.
    if not keeper.get("contact") and duplicate.get("contact"):
        update["contact"] = duplicate["contact"]

    if not keeper.get("munim_user_id") and duplicate.get("munim_user_id"):
        update["munim_user_id"] = duplicate["munim_user_id"]
    update["merged_count"] = (keeper.get("merged_count") or 0) + (duplicate.get("merged_count") or 0) + 1
    return update
