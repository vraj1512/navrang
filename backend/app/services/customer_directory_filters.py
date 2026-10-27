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

VIEWS = ("all", "old", "new", "family", "no_phone")


def new_erp_query() -> Dict[str, Any]:
    return {"$or": [{"munim_user_id": None}, {"created_at": {"$lt": IMPORT_DAY}}]}


def no_phone_query() -> Dict[str, Any]:
    return {"$nor": [{"contact": {"$regex": PHONE_REGEX}}]}


def build_directory_query(
    q: Optional[str] = None,
    view: str = "all",
    city: Optional[str] = None,
    tag: Optional[str] = None,
) -> Dict[str, Any]:
    """The exact query the directory runs for these filters."""
    query: Dict[str, Any] = {"deleted_at": None}
    if view == "old":
        query["munim_user_id"] = {"$ne": None}
    elif view == "new":
        query.update(new_erp_query())
    elif view == "family":
        query["family_id"] = {"$nin": [None, ""]}
    elif view == "no_phone":
        query.update(no_phone_query())

    if tag:
        normalized = normalize_tag(tag)
        query["tags"] = normalized or "__no_such_tag__"

    and_clauses = []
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
                {"city": {"$in": [None, "", "NA"]}},
                {"village": {"$in": [None, "", "NA"]}},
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