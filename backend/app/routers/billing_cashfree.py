"""Cashfree payment guards split out of billing.py (pure move, no logic change)."""
import math
from typing import Optional

from fastapi import HTTPException

from app import database
from app.routers.billing_common import _round_money


def _cashfree_payment_number(value) -> Optional[float]:
    try:
        number = float(value or 0)
    except (TypeError, ValueError, OverflowError):
        return None
    return _round_money(number) if math.isfinite(number) else None


def _cashfree_payment_fingerprint(payment: dict) -> tuple:
    return (
        str(payment.get("cf_payment_id") or ""),
        str(payment.get("method") or ""),
        _cashfree_payment_number(payment.get("amount")),
        str(payment.get("reference_number") or ""),
        str(payment.get("notes") or ""),
        str(payment.get("source") or ""),
        str(payment.get("provider") or ""),
        bool(payment.get("verified")),
        _cashfree_payment_number(payment.get("refunded_amount")),
        str(payment.get("cashfree_order_id") or ""),
        str(payment.get("payment_group") or ""),
        str(payment.get("bank_reference") or ""),
        str(payment.get("payment_time") or ""),
        str(payment.get("settlement_utr") or ""),
        str(payment.get("settlement_confirmed_at") or ""),
    )


def _assert_verified_cashfree_payments_preserved(existing: list, proposed: list) -> None:
    """Cashfree-confirmed rows are immutable outside the refund workflow."""
    protected = {
        str(row.get("cf_payment_id")): _cashfree_payment_fingerprint(row)
        for row in (existing or [])
        if row.get("source") == "cashfree" and row.get("verified") and row.get("cf_payment_id")
    }
    if not protected:
        return
    incoming = {
        str(row.get("cf_payment_id")): _cashfree_payment_fingerprint(row)
        for row in (proposed or [])
        if row.get("cf_payment_id")
    }
    changed = [payment_id for payment_id, fingerprint in protected.items() if incoming.get(payment_id) != fingerprint]
    if changed:
        raise HTTPException(
            status_code=409,
            detail="Verified Cashfree payments cannot be edited or removed. Use the owner-approved refund workflow.",
        )


def _assert_no_forged_cashfree_payments(existing: list, proposed: list) -> None:
    """Only the Cashfree posting transaction may create gateway-backed rows."""
    protected = {
        str(row.get("cf_payment_id")): _cashfree_payment_fingerprint(row)
        for row in (existing or [])
        if row.get("source") == "cashfree" and row.get("verified") and row.get("cf_payment_id")
    }
    gateway_fields = {
        "cf_payment_id",
        "cashfree_order_id",
        "payment_group",
        "bank_reference",
        "payment_time",
        "settlement_utr",
        "settlement_confirmed_at",
    }

    for row in proposed or []:
        if not isinstance(row, dict):
            raise HTTPException(status_code=400, detail="Each payment must be an object")

        payment_id = str(row.get("cf_payment_id") or "")
        if payment_id and protected.get(payment_id) == _cashfree_payment_fingerprint(row):
            continue

        method = str(row.get("method") or row.get("mode") or "").strip().lower()
        source = str(row.get("source") or "").strip().lower()
        provider = str(row.get("provider") or "").strip().lower()
        has_gateway_field = any(row.get(field) not in (None, "") for field in gateway_fields)
        refund_marker = row.get("refunded_amount")
        has_refund_marker = refund_marker not in (None, "", 0, 0.0, "0", "0.0", "0.00")
        if (
            method == "cashfree"
            or source == "cashfree"
            or provider == "cashfree"
            or bool(row.get("verified"))
            or has_gateway_field
            or has_refund_marker
        ):
            raise HTTPException(
                status_code=409,
                detail="Cashfree payments can only be added by the verified owner posting workflow.",
            )


def _has_verified_cashfree_payment(invoice: dict) -> bool:
    return any(
        row.get("source") == "cashfree" and row.get("verified")
        for row in (invoice.get("payments") or [])
    )


def _net_invoice_payment_total(payments: list) -> float:
    total = 0.0
    for payment in payments or []:
        amount = float(payment.get("amount", 0) or 0)
        refunded = float(payment.get("refunded_amount", 0) or 0)
        total += max(0.0, amount - refunded)
    return total


async def _find_blocking_cashfree_request(invoice_id: str) -> Optional[dict]:
    collection = getattr(database.db, "cashfree_payment_requests", None)
    if collection is None:
        return None
    return await collection.find_one({
        "invoice_id": invoice_id,
        "firm_id": "NJ",
        "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
    })
