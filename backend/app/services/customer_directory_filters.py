"""Directory filter semantics shared by the ledger screen and saved segments.

A saved segment is a promise that its filters mean the same thing when it is
applied later. Keeping the Mongo query here means the directory page and any
consumer of a saved segment (export, campaign) resolve membership identically.
"""
import re
from typing import Any, Dict, Optional

from app.services.customer_directory import IMPORT_DAY, normalize_tag
from app.utils.security import sanitize_mongodb_input

PHONE_REGEX = r"^(?:\+91)?[6-9][0-9]{9}$"

VIEWS = (
    "all", "old", "new", "family", "no_phone",
    "no_address", "no_pincode", "no_religion", "no_caste", "no_group",
    "family_no_address",
)


def new_erp_query() -> Dict[str, Any]:
    return {"$or": [{"munim_user_id": None}, {"created_at": {"$lt": IMPORT_DAY}}]}


def no_phone_query() -> Dict[str, Any]:
    return {"$nor": [{"contact": {"$regex": PHONE_REGEX}}]}


BLANK_VALUES = ("", "na", "n/a", "-", "--", "null", "none", "nil")
BLANK_RE = r"^\s*(na|n/?a|-{1,2}|null|none|nil)?\s*$"


def is_blank(value: Any) -> bool:
    """True for None, whitespace, and the placeholders the old ERP wrote."""
    if value is None:
        return True
    return str(value).strip().casefold() in BLANK_VALUES


def blank_query(field: str) -> Dict[str, Any]:
    """Mongo clause matching every value ``is_blank`` treats as empty."""
    return {"$or": [
        {field: None},
        {field: {"$regex": BLANK_RE, "$options": "i"}},
    ]}


def not_blank_query(field: str) -> Dict[str, Any]:
    """Mongo clause matching only values with real content."""
    return {"$nor": [blank_query(field)]}


def _trim(field: str) -> Dict[str, Any]:
    return {"$trim": {"input": {"$toString": {"$ifNull": ["$" + field, ""]}}}}


def has_street_expr(field: str = "address") -> Dict[str, Any]:
    """Mongo expression: the address is a real street, not a village name.

    A single word with no number (Dhandhusar) or an address that repeats the
    village/city is not a doorstep. This mirrors customer_mailing._street_of.
    """
    address = _trim(field)
    lower = {"$toLower": address}
    # At Post Dhandhusar is still Dhandhusar, not a house address.
    prefix = {"$regexFind": {
        "input": lower,
        "regex": r"^(at post |at |post |village |gam |taluka |ta )",
    }}
    street = {"$let": {
        "vars": {"m": prefix},
        "in": {"$cond": [
            {"$eq": ["$$m", None]},
            lower,
            {"$substrCP": [
                lower,
                {"$strLenCP": "$$m.match"},
                {"$subtract": [{"$strLenCP": lower}, {"$strLenCP": "$$m.match"}]},
            ]},
        ]},
    }}
    village = {"$toLower": _trim("village")}
    city = {"$toLower": _trim("city")}
    one_word = {"$not": {"$regexMatch": {"input": street, "regex": r"\s"}}}
    no_digit = {"$not": {"$regexMatch": {"input": street, "regex": "[0-9]"}}}
    blank = {"$regexMatch": {"input": address, "regex": BLANK_RE, "options": "i"}}
    return {"$and": [
        {"$not": blank},
        {"$not": {"$and": [one_word, no_digit]}},
        {"$not": {"$eq": [street, village]}},
        {"$not": {"$eq": [street, city]}},
    ]}


def has_street_query(field: str = "address") -> Dict[str, Any]:
    return {"$expr": has_street_expr(field)}


def no_street_query(field: str = "address") -> Dict[str, Any]:
    return {"$expr": {"$not": has_street_expr(field)}}


def has_street(customer: Dict[str, Any]) -> bool:
    """Python twin of has_street_expr, including the At/Post prefixes."""
    address = re.sub(r"\s+", " ", str(customer.get("address") or "")).strip()
    if is_blank(address):
        return False
    normalized = address.casefold()
    for prefix in ("at post ", "at ", "post ", "village ", "gam ", "taluka ", "ta "):
        if normalized.startswith(prefix):
            normalized = normalized[len(prefix):].strip()
            break
    village = " ".join(str(customer.get("village") or "").casefold().split())
    city = " ".join(str(customer.get("city") or "").casefold().split())
    if normalized and normalized in {village, city, f"{village} {city}".strip()}:
        return False
    if normalized and not re.search(r"\d", normalized) and len(normalized.split()) == 1:
        return False
    return True


def _blank(field: str) -> Dict[str, Any]:
    return blank_query(field)


def no_address_query() -> Dict[str, Any]:
    """No street line. A city or village alone cannot be mailed to."""
    return no_street_query("address")


def no_pincode_query() -> Dict[str, Any]:
    return _blank("pincode")


def no_religion_query() -> Dict[str, Any]:
    return _blank("religion")


def no_caste_query() -> Dict[str, Any]:
    return _blank("caste")


def no_group_query() -> Dict[str, Any]:
    """Neither religion nor caste is recorded."""
    return {"$and": [no_religion_query(), no_caste_query()]}


def build_directory_query(
    q: Optional[str] = None,
    view: str = "all",
    city: Optional[str] = None,
    tag: Optional[str] = None,
) -> Dict[str, Any]:
    """The exact query the directory runs for these filters."""
    query: Dict[str, Any] = {"deleted_at": None}
    and_clauses = []
    if view == "old":
        query["munim_user_id"] = {"$ne": None}
    elif view == "new":
        query.update(new_erp_query())
    elif view == "family":
        query["family_id"] = {"$nin": [None, ""]}
    elif view == "no_phone":
        query.update(no_phone_query())
    elif view == "no_address":
        and_clauses.append(no_address_query())
    elif view == "no_pincode":
        and_clauses.append(no_pincode_query())
    elif view == "no_religion":
        and_clauses.append(no_religion_query())
    elif view == "no_caste":
        and_clauses.append(no_caste_query())
    elif view == "no_group":
        and_clauses.append(no_group_query())

    if tag:
        normalized = normalize_tag(tag)
        query["tags"] = normalized or "__no_such_tag__"

    if q:
        sanitized = sanitize_mongodb_input(str(q).strip()[:80])
        escaped = re.escape(sanitized)
        and_clauses.append({"$or": [
            {"name": {"$regex": escaped, "$options": "i"}},
            {"contact": {"$regex": escaped, "$options": "i"}},
            {"father_name": {"$regex": escaped, "$options": "i"}},
            {"city": {"$regex": escaped, "$options": "i"}},
            {"village": {"$regex": escaped, "$options": "i"}},
            {"tags": {"$regex": escaped, "$options": "i"}},
        ]})
    if city:
        city_clean = sanitize_mongodb_input(str(city).strip()[:60])
        if city_clean.lower() in {"unknown", "__unknown__"}:
            and_clauses.append({"$or": [
                blank_query("city"),
                blank_query("village"),
            ]})
        else:
            city_escaped = re.escape(city_clean)
            and_clauses.append({"$or": [
                {"city": {"$regex": city_escaped, "$options": "i"}},
                {"village": {"$regex": city_escaped, "$options": "i"}},
            ]})
    if and_clauses:
        query["$and"] = and_clauses
    return query
