"""One household (family) in full: its members, shared group and money picture.

Read-only. The family list endpoint answers "which households exist"; this one
answers "tell me everything about this household". Financial records are
attributed only by explicit customer_id (never by phone or name), matching
``list_families`` and ``family_rollups``: a shared phone number is not proof
that a purchase belongs to a different member.
"""
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app import database
from app.dependencies import (
    require_customer_access,
    session_firm,
    ie1_only_customer_ids,
    ie1_only_customer_guard,
    and_query,
)
from app.services.customer_directory_filters import has_street

router = APIRouter()

_ACTIVE_DEBIT_STATUSES = ("pending", "partial", "overdue")


def household_consensus(members: List[Dict[str, Any]]) -> Dict[str, Any]:
    """The group a household agrees on, and whether its members disagree.

    A label is only reported when every labelled member carries the same value.
    Spellings that differ only by case are one value. If one member says Jain
    and another says Hindu the household is reported as mixed instead of
    inheriting the head's label.
    """
    def consensus(field: str):
        values: Dict[str, str] = {}
        for member in members:
            value = str(member.get(field) or "").strip()
            if value:
                values.setdefault(value.casefold(), value)
        if len(values) == 1:
            return next(iter(values.values())), False
        return None, len(values) > 1

    religion, religion_mixed = consensus("religion")
    caste, caste_mixed = consensus("caste")
    return {
        "religion": religion,
        "caste": caste,
        "group_mixed": religion_mixed or caste_mixed,
    }


def member_brief(member: Dict[str, Any]) -> Dict[str, Any]:
    """The member fields the household page renders, nothing sensitive."""
    return {
        "id": member.get("id"),
        "name": member.get("name"),
        "contact": member.get("contact"),
        "father_name": member.get("father_name"),
        "address": member.get("address"),
        "village": member.get("village"),
        "city": member.get("city"),
        "state": member.get("state"),
        "pincode": member.get("pincode"),
        "religion": member.get("religion"),
        "caste": member.get("caste"),
        "munim_user_id": member.get("munim_user_id"),
        "legacy_total_spend": round(float(member.get("legacy_total_spend") or 0), 2),
    }


def build_household(
    family_id: str,
    members: List[Dict[str, Any]],
    invoice_stats: Optional[Dict[str, Any]] = None,
    debit_total: float = 0,
) -> Dict[str, Any]:
    """Pure roll-up of one household from raw member documents.

    ``invoice_stats`` is ``{"total", "count", "last"}`` for finalized invoices
    belonging to these members; ``debit_total`` is the outstanding udhar. The
    caller reads the database; everything here is deterministic.
    """
    invoice_stats = invoice_stats or {}
    ordered = sorted(
        members,
        key=lambda m: (-(m.get("legacy_total_spend") or 0), m.get("name") or ""),
    )
    head = ordered[0] if ordered else {}
    consensus = household_consensus(ordered)
    # A village or city alone cannot be mailed to, so it does not count as an
    # address here. This matches the directory's no_address view, the address
    # queue and the mailing export.
    has_address = any(has_street(m) for m in ordered)
    legacy_dates = [
        str(m.get("legacy_last_invoice_date"))
        for m in ordered
        if m.get("legacy_last_invoice_date")
    ]
    last_purchase_at = invoice_stats.get("last") or (max(legacy_dates) if legacy_dates else None)

    return {
        "family_id": family_id,
        "name": head.get("name"),
        "member_count": len(ordered),
        "members": [member_brief(m) for m in ordered],
        "contacts": [m.get("contact") for m in ordered if m.get("contact")],
        "religion": consensus["religion"],
        "caste": consensus["caste"],
        "group_mixed": consensus["group_mixed"],
        "has_address": has_address,
        "total_legacy_spend": round(
            sum(float(m.get("legacy_total_spend") or 0) for m in ordered), 2
        ),
        "total_invoices": int(invoice_stats.get("count") or 0),
        "total_purchases": round(float(invoice_stats.get("total") or 0), 2),
        "udhar_balance": round(float(debit_total or 0), 2),
        "last_purchase_at": last_purchase_at,
    }


def _firm_filter(firm_id: str) -> Dict[str, Any]:
    if firm_id == "NJ":
        return {"$or": [
            {"firm_id": "NJ"},
            {"firm_id": None},
            {"firm_id": {"$exists": False}},
        ]}
    return {"firm_id": firm_id}


async def _invoice_stats(customer_ids: List[str], firm_id: str) -> Dict[str, Any]:
    """Finalized invoice total/count/last purchase for these exact customers."""
    stats: Dict[str, Any] = {"total": 0.0, "count": 0, "last": None}
    pipeline = [
        {"$match": {"$and": [
            _firm_filter(firm_id),
            {
                "customer_id": {"$in": customer_ids},
                "status": "Finalized",
                "deleted_at": None,
            },
        ]}},
        {"$group": {
            "_id": None,
            "total": {"$sum": "$grand_total"},
            "count": {"$sum": 1},
            "last": {"$max": "$created_at"},
        }},
    ]
    async for row in database.db.invoices.aggregate(pipeline):
        stats = {
            "total": row.get("total") or 0,
            "count": row.get("count") or 0,
            "last": row.get("last"),
        }
        break
    return stats


async def _udhar_total(customer_ids: List[str], firm_id: str) -> float:
    """Remaining amount on unpaid customer debits for these exact customers."""
    total = 0.0
    pipeline = [
        {"$match": {"$and": [
            _firm_filter(firm_id),
            {
                "customer_id": {"$in": customer_ids},
                "status": {"$in": list(_ACTIVE_DEBIT_STATUSES)},
                "deleted_at": None,
            },
        ]}},
        {"$group": {"_id": None, "total": {"$sum": "$remaining_amount"}}},
    ]
    async for row in database.db.customer_debits.aggregate(pipeline):
        total = row.get("total") or 0
        break
    return total


@router.get("/customers/families/{family_id}")
async def get_household(
    family_id: str,
    request: Request,
    firm_id: str = Query("NJ", description="Firm ID (NJ or IE1)"),
    _: dict = Depends(require_customer_access),
):
    """One linked household: members, agreed group, address and money totals.

    Returns 404 when the family has no active members, so a stale link never
    renders an empty household.
    """
    family_id = str(family_id or "").strip()
    if not family_id:
        raise HTTPException(status_code=404, detail="Household not found")

    firm_id = session_firm(firm_id, request)
    # IE1-only members must not appear in an NJ household (audit L4). If every
    # member is IE1-only the household 404s, so its existence stays private.
    ie1_guard = ie1_only_customer_guard(
        [] if firm_id == "IE1" else await ie1_only_customer_ids()
    )

    projection = {
        "_id": 0, "id": 1, "name": 1, "contact": 1, "father_name": 1,
        "address": 1, "village": 1, "city": 1, "state": 1, "pincode": 1,
        "religion": 1, "caste": 1, "family_id": 1, "munim_user_id": 1,
        "legacy_total_spend": 1, "legacy_last_invoice_date": 1,
    }
    members = [
        doc async for doc in database.db.customers.find(
            and_query({"family_id": family_id, "deleted_at": None}, ie1_guard), projection
        )
    ]
    if not members:
        raise HTTPException(status_code=404, detail="Household not found")

    customer_ids = [m.get("id") for m in members if m.get("id")]
    invoice_stats = await _invoice_stats(customer_ids, firm_id) if customer_ids else {}
    debit_total = await _udhar_total(customer_ids, firm_id) if customer_ids else 0
    return build_household(family_id, members, invoice_stats, debit_total)
