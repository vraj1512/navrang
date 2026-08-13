"""Shared HUID category catalog helpers.

The catalog stores category names independently from HUID records. This lets
stock entry remember a category chosen for a piece without creating a HUID
Manager record before that physical HUID is eligible to move there.
"""
import uuid
from collections.abc import Iterable
from typing import Optional

from pymongo.errors import DuplicateKeyError

from app.utils.datetime_utils import get_ist_now_isoformat


def normalize_huid_category(value: object) -> Optional[str]:
    """Return a display-safe HUID category, or None for an empty value."""
    category = " ".join(str(value or "").split())
    return category[:100] or None


def huid_category_key(value: object) -> Optional[str]:
    """Return the case-insensitive uniqueness key for a HUID category."""
    category = normalize_huid_category(value)
    return category.casefold() if category else None


def merge_huid_categories(*category_groups: Iterable[object]) -> list[str]:
    """Deduplicate category names while preserving the first display spelling."""
    categories: dict[str, str] = {}
    for group in category_groups:
        for raw in group or []:
            category = normalize_huid_category(raw)
            key = huid_category_key(category)
            if category and key:
                categories.setdefault(key, category)
    return sorted(categories.values(), key=lambda category: category.casefold())


def stock_huid_categories(huids: Iterable[object]) -> list[str]:
    """Extract meaningful category values from stock's per-piece HUID rows."""
    values = []
    for huid in huids or []:
        if isinstance(huid, dict):
            values.append(huid.get("category"))
        else:
            values.append(getattr(huid, "category", None))
    return merge_huid_categories(values)


async def register_huid_categories(collection, categories: Iterable[object], user: dict) -> list[str]:
    """Upsert category names so all stock entry paths share one suggestion list."""
    saved = merge_huid_categories(categories)
    if not saved:
        return []

    now = get_ist_now_isoformat()
    username = user.get("username")
    full_name = user.get("full_name")
    for category in saved:
        category_key = huid_category_key(category)
        update = {
            "$setOnInsert": {
                "id": str(uuid.uuid4()),
                "category": category,
                "category_key": category_key,
                "created_at": now,
                "created_by": username,
                "created_by_name": full_name,
            },
            "$set": {
                "last_used_at": now,
                "last_used_by": username,
            },
        }
        try:
            await collection.update_one({"category_key": category_key}, update, upsert=True)
        except DuplicateKeyError:
            # A concurrent save inserted the same normalized category first.
            await collection.update_one({"category_key": category_key}, update)
    return saved
