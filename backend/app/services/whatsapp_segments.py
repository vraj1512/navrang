"""Saved audiences, so a festival blast is one click instead of a filter puzzle.

Rules are deliberately few and each one maps to a field verified to exist on
every invoice: created_at (320 of 320), grand_total, and customer_city. There is
no invoice_date field in this database, so "last purchase" is the invoice's
created_at rather than a date the operator typed.

Rules are stored as data, not code, so a segment can be inspected and explained
without reading this file.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

# The shop's timestamps are stored with a +05:30 offset. Cutoffs are built in the
# same offset so string comparison in Mongo lines up with the stored values.
IST = timezone(timedelta(hours=5, minutes=30))

RULE_LABELS = {
    "last_days": "Bought within the last N days",
    "min_total": "Invoice total at least",
    "max_total": "Invoice total at most",
    "city": "Customer city",
}


class RuleError(ValueError):
    """A segment rule that would silently select nobody, or everybody."""


def _cutoff(days: int) -> str:
    moment = datetime.now(IST) - timedelta(days=int(days))
    return moment.strftime("%Y-%m-%dT%H:%M:%S")


def validate_rules(rules: Dict[str, Any]) -> Dict[str, Any]:
    """Reject rules that cannot mean anything, rather than storing them."""
    clean: Dict[str, Any] = {}
    if not isinstance(rules, dict):
        raise RuleError("Segment rules must be an object.")

    if rules.get("last_days") not in (None, ""):
        try:
            days = int(rules["last_days"])
        except (TypeError, ValueError):
            raise RuleError("last_days must be a whole number of days.")
        if days < 1 or days > 3650:
            raise RuleError("last_days must be between 1 and 3650.")
        clean["last_days"] = days

    for key in ("min_total", "max_total"):
        if rules.get(key) not in (None, ""):
            try:
                value = float(rules[key])
            except (TypeError, ValueError):
                raise RuleError(f"{key} must be a number of rupees.")
            if value < 0:
                raise RuleError(f"{key} cannot be negative.")
            clean[key] = value

    if clean.get("min_total") and clean.get("max_total") and clean["min_total"] > clean["max_total"]:
        raise RuleError("The minimum total is higher than the maximum, so nothing matches.")

    city = str(rules.get("city") or "").strip()
    if city:
        clean["city"] = city

    if not clean:
        raise RuleError(
            "A segment needs at least one rule, otherwise it selects every customer."
        )
    return clean


def build_clauses(rules: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Invoice query clauses for a segment. Combined with the firm filter."""
    clauses: List[Dict[str, Any]] = []
    if rules.get("last_days"):
        clauses.append({"created_at": {"$gte": _cutoff(rules["last_days"])}})
    if rules.get("min_total") is not None:
        clauses.append({"grand_total": {"$gte": float(rules["min_total"])}})
    if rules.get("max_total") is not None:
        clauses.append({"grand_total": {"$lte": float(rules["max_total"])}})
    if rules.get("city"):
        clauses.append({"customer_city": rules["city"]})
    return clauses


def describe(rules: Dict[str, Any]) -> str:
    """Plain sentence for the picker, so nobody sends to the wrong list."""
    parts = []
    if rules.get("last_days"):
        parts.append(f"bought in the last {rules['last_days']} days")
    if rules.get("min_total") is not None and rules.get("max_total") is not None:
        parts.append(
            f"spent between ₹{rules['min_total']:,.0f} and ₹{rules['max_total']:,.0f}"
        )
    elif rules.get("min_total") is not None:
        parts.append(f"spent ₹{rules['min_total']:,.0f} or more")
    elif rules.get("max_total") is not None:
        parts.append(f"spent up to ₹{rules['max_total']:,.0f}")
    if rules.get("city"):
        parts.append(f"from {rules['city']}")
    return ", ".join(parts) if parts else "every customer"


def shape(segment: Dict[str, Any]) -> Dict[str, Any]:
    rules = segment.get("rules") or {}
    return {
        "id": segment.get("id"),
        "name": segment.get("name"),
        "firm_id": segment.get("firm_id"),
        "rules": rules,
        "description": describe(rules),
        "created_at": segment.get("created_at"),
        "created_by": segment.get("created_by"),
        "last_count": segment.get("last_count"),
        "last_counted_at": segment.get("last_counted_at"),
    }


def now_iso() -> str:
    return datetime.now(IST).isoformat()


def days_cutoff(days: Optional[int]) -> Optional[str]:
    return _cutoff(days) if days else None
