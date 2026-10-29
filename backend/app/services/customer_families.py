"""Household (family) grouping helpers.

A family is a marketing audience of one: the WhatsApp campaign planner sends at
most one message per family_id. Grouping is deliberately conservative because a
wrong link silences a real customer. The only automatic link is a shared phone
number. Surname + address and father-name matches are SUGGESTIONS for a human
to confirm, never applied on their own: in this shop's data 57 customers share
the surname Divraniya in one village and they are not one household.
"""

import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any, Dict, Iterable, List

_NAME_NOISE = {
    "mr", "mrs", "ms", "shri", "smt", "dr", "bhai", "ben", "bhaiya", "kumar", "devi",
}

# Munim stores the relation as a one-letter prefix: S/o, W/o, D/o, H/o.
# The next character must be a capital, otherwise "Suresh" loses its S.
_RELATION_PREFIX = re.compile(r"^[SWDH](?=[A-Z])")

_ADDRESS_NOISE = {
    "road", "street", "society", "nagar", "park", "apartment", "flat", "block",
    "wing", "near", "behind", "opp", "opposite", "house", "home", "junagadh",
    "ta", "taluka", "dist", "district", "gujarat", "india",
}


def normalize_phone(value: Any) -> str:
    """10-digit Indian mobile, or '' when it is not usable."""
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) > 10 and digits.startswith("91"):
        digits = digits[-10:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 10 and digits[0] in "6789" else ""


def name_tokens(value: Any) -> List[str]:
    text = unicodedata.normalize("NFKD", str(value or "").lower())
    text = re.sub(r"[^a-z ]", " ", text)
    return [word for word in text.split() if word and word not in _NAME_NOISE]


def surname_of(customer: Dict[str, Any]) -> str:
    """Last token of the stored surname, falling back to the last name token."""
    tokens = name_tokens(customer.get("surname") or customer.get("last_name"))
    if not tokens:
        tokens = name_tokens(customer.get("name"))
    return tokens[-1] if tokens else ""


def normalize_father(value: Any) -> str:
    text = str(value or "").strip()
    if not text or text.upper() == "NULL":
        return ""
    text = _RELATION_PREFIX.sub("", text)
    tokens = name_tokens(text)
    return " ".join(tokens) if len(" ".join(tokens)) >= 3 else ""


def given_name(token: str) -> str:
    """Drop the Gujarati honorific suffix so Hiteshbhai == Hiteshkumar."""
    for suffix in ("bhaiya", "bhai", "ben", "kumar"):
        if token.endswith(suffix) and len(token) - len(suffix) >= 3:
            return token[: -len(suffix)]
    return token


def _consonant_key(token: str) -> str:
    """A rough phonetic key for Indian transliterations.

    Mahammad, Mohmad, Muhammad and Mahmad all reduce to mhmd. Vowels carry most
    of the spelling variation, consonants carry the name.
    """
    letters = [ch for ch in token if ch.isalpha() and ch not in "aeiou"]
    out = []
    for ch in letters:
        if not out or out[-1] != ch:
            out.append(ch)
    return "".join(out)


def same_person(name_a: Any, name_b: Any) -> bool:
    """Same individual under two spellings, not merely the same household."""
    a, b = name_tokens(name_a), name_tokens(name_b)
    if not a or not b:
        return False
    first_a, first_b = given_name(a[0]), given_name(b[0])
    shorter = min((first_a, first_b), key=len)
    key_a, key_b = _consonant_key(first_a), _consonant_key(first_b)
    first_ok = (
        first_a == first_b
        or SequenceMatcher(None, first_a, first_b).ratio() >= 0.8
        or (len(shorter) >= 4 and (first_a.startswith(first_b) or first_b.startswith(first_a)))
        or (len(key_a) >= 3 and key_a == key_b)
    )
    if not first_ok:
        return False
    surname_a = a[-1] if len(a) > 1 else ""
    surname_b = b[-1] if len(b) > 1 else ""
    if surname_a and surname_b:
        return SequenceMatcher(None, surname_a, surname_b).ratio() >= 0.6
    return True


def address_key(value: Any) -> str:
    tokens = [
        word for word in name_tokens(value)
        if word not in _ADDRESS_NOISE and not word.isdigit()
    ]
    return " ".join(tokens)


def _city_key(customer: Dict[str, Any]) -> str:
    city = str(customer.get("city") or customer.get("village") or "").split(",")[0]
    return " ".join(name_tokens(city))


def _brief(customer: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": customer.get("id"),
        "name": customer.get("name"),
        "contact": customer.get("contact"),
        "father_name": customer.get("father_name"),
        "address": customer.get("address"),
        "city": customer.get("city"),
        "family_id": customer.get("family_id"),
    }


def _group(items: Iterable[Dict[str, Any]], key_fn) -> Dict[Any, List[Dict[str, Any]]]:
    groups: Dict[Any, List[Dict[str, Any]]] = {}
    for item in items:
        key = key_fn(item)
        if key:
            groups.setdefault(key, []).append(item)
    return groups


def family_suggestions(customers: List[Dict[str, Any]], max_members: int = 6) -> List[Dict[str, Any]]:
    """Candidate households that are not linked yet.

    Returned newest-evidence-first. Nothing here writes to the database.
    """
    suggestions: List[Dict[str, Any]] = []
    seen_pairs = set()

    def add(reason: str, confidence: str, members: List[Dict[str, Any]]):
        ids = frozenset(m.get("id") for m in members if m.get("id"))
        if len(ids) < 2 or ids in seen_pairs:
            return
        # Already one family: nothing to suggest.
        families = {m.get("family_id") for m in members if m.get("family_id")}
        if len(families) == 1 and all(m.get("family_id") for m in members):
            return
        seen_pairs.add(ids)
        suggestions.append({
            "reason": reason,
            "confidence": confidence,
            "members": [_brief(m) for m in members],
        })

    for _phone, members in _group(customers, lambda c: normalize_phone(c.get("contact"))).items():
        if 2 <= len(members) <= max_members:
            add("shared_phone", "high", members)

    sibling_key = lambda c: (
        (surname_of(c), normalize_father(c.get("father_name")))
        if surname_of(c) and normalize_father(c.get("father_name"))
        else ""
    )
    for _key, members in _group(customers, sibling_key).items():
        if 2 <= len(members) <= max_members:
            add("same_father", "medium", members)

    address_group_key = lambda c: (
        (surname_of(c), address_key(c.get("address")), _city_key(c))
        if surname_of(c) and address_key(c.get("address"))
        else ""
    )
    for _key, members in _group(customers, address_group_key).items():
        if 2 <= len(members) <= max_members:
            add("same_address", "low", members)

    order = {"high": 0, "medium": 1, "low": 2}
    suggestions.sort(key=lambda s: (order[s["confidence"]], s["reason"]))
    return suggestions
