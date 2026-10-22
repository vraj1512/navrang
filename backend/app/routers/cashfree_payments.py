"""Cashfree payment collection for finalized NJ invoices only."""

from __future__ import annotations

import hashlib
import logging
import re
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_DOWN, ROUND_HALF_UP
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import database
from app.config import Config
from app.dependencies import require_billing_finalize, require_billing_view, require_role
from app.models.user import UserRole
from app.services.aisensy_service import (
    AiSensyError,
    aisensy_configured,
    send_payment_link,
)
from app.services.cashfree_service import (
    CashfreeAPIError,
    CashfreeClient,
    cashfree_mode,
    decrypt_public_token,
    encrypt_public_token,
    hash_public_token,
    issue_public_token,
    require_cashfree_enabled,
    verify_webhook_signature,
    webhook_event_hash,
)
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import ensure_ist_aware, get_ist_now, get_ist_now_isoformat
from app.utils.doc_utils import sanitize_doc


router = APIRouter(prefix="/cashfree", tags=["Cashfree Payments"])
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


_PHONE_RE = re.compile(r"\D+")
_TERMINAL_ATTEMPT_STATES = {"POSTED", "FAILED", "TERMINATED", "EXPIRED", "USER_DROPPED"}
_VERIFIED_REQUEST_STATUS = "VERIFIED_PENDING_POST"
_VERIFIED_ATTEMPT_STATUS = "VERIFIED"
_CAMPAIGN_START = date(2026, 6, 12)
_CAMPAIGN_END = date(2026, 8, 31)
_CAMPAIGN_MONTHLY_GTV_CAP = Decimal("2000000.00")
_CAMPAIGN_ACCOUNT_REVIEW_GTV = Decimal("500000.00")
_CAMPAIGN_MIN_UPI_SHARE = Decimal("40.00")
_CAMPAIGN_RM_CREDIT_CARD_REVIEW_SHARE = Decimal("60.00")
_CAMPAIGN_TERMS_URL = "https://www.cashfree.com/payment-gateway-charges/#cf-10yr-anniversary-tnc"


class CreatePaymentRequestBody(BaseModel):
    amount: float = Field(..., gt=0)
    expires_in_hours: int = Field(default=168, ge=1, le=720)


class RefundBody(BaseModel):
    amount: float = Field(..., gt=0)
    note: str = Field(default="Customer refund", min_length=3, max_length=200)
    speed: str = Field(default="STANDARD")


class PostPaymentBody(BaseModel):
    confirm_invoice_number: str = Field(..., min_length=3, max_length=100)


def _raise_cashfree(exc: CashfreeAPIError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


def _money(value: Any) -> float:
    try:
        amount = Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise HTTPException(status_code=409, detail="Payment amount is invalid") from exc
    if not amount.is_finite():
        raise HTTPException(status_code=409, detail="Payment amount is invalid")
    return float(amount)


def _normalize_phone(value: Any) -> str:
    digits = _PHONE_RE.sub("", str(value or ""))
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    return digits if len(digits) == 10 else ""


def _parse_iso(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    # Legacy/manual documents can carry naive timestamps; comparing them with
    # the IST-aware clock raises TypeError and 500s the public payment page.
    # Localize naive values to IST (app convention) so expiry checks degrade
    # gracefully instead of crashing.
    return ensure_ist_aware(parsed) if parsed.tzinfo is None else parsed


def _is_expired(document: dict) -> bool:
    expires_at = _parse_iso(document.get("expires_at"))
    return bool(expires_at and expires_at <= get_ist_now())


def _public_url(token: str) -> str:
    return f"{Config.CASHFREE_PUBLIC_BASE_URL}/pay/{token}"


def _origin_allowed(request: Request) -> bool:
    if Config.ENVIRONMENT.lower() != "production":
        return True
    origin = (request.headers.get("origin") or "").rstrip("/")
    return origin in set(Config.CASHFREE_ALLOWED_PUBLIC_ORIGINS)


def _customer_safe_request(document: dict) -> dict:
    return {
        "request_id": document["id"],
        "merchant_name": "Navrang Jewellers",
        "invoice_number": document.get("invoice_number"),
        "customer_name": document.get("customer_name"),
        "amount": document.get("requested_amount"),
        "currency": "INR",
        "status": document.get("status", "ACTIVE"),
        "expires_at": document.get("expires_at"),
        "paid_at": document.get("paid_at"),
        "payment_method": document.get("payment_method"),
        "bank_reference": document.get("bank_reference"),
        "cashfree_mode": cashfree_mode(),
        "cashfree_enabled": Config.CASHFREE_ENABLED,
        "store_confirmation_pending": document.get("status") == _VERIFIED_REQUEST_STATUS,
        "allowed_payment_methods": [
            item.strip()
            for item in Config.CASHFREE_PAYMENT_METHODS.split(",")
            if item.strip()
        ],
    }


async def _request_from_token(token: str) -> dict:
    document = await database.db.cashfree_payment_requests.find_one({
        "token_hash": hash_public_token(token),
        "firm_id": "NJ",
    })
    if not document:
        raise HTTPException(status_code=404, detail="Payment request not found")
    if document.get("status") == "ACTIVE" and _is_expired(document):
        await database.db.cashfree_payment_requests.update_one(
            {"id": document["id"], "status": "ACTIVE"},
            {
                "$set": {"status": "EXPIRED", "updated_at": get_ist_now_isoformat()},
                "$unset": {"active_invoice_slot": ""},
            },
        )
        document["status"] = "EXPIRED"
    return document


async def _nj_finalized_invoice(invoice_id: str) -> dict:
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice or (invoice.get("firm_id") or "NJ") != "NJ":
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.get("status") != "Finalized":
        raise HTTPException(status_code=409, detail="Online collection requires a finalized NJ invoice")
    return invoice


def _attempt_response(attempt: dict) -> dict:
    return {
        "payment_session_id": attempt.get("payment_session_id"),
        "order_id": attempt.get("order_id"),
        "expires_at": attempt.get("expires_at"),
        "cashfree_mode": cashfree_mode(),
        "return_url": attempt.get("return_url"),
    }


def _payment_method(payment_group: Any) -> str:
    group = str(payment_group or "").lower().replace(" ", "_")
    if "upi" in group:
        return "UPI"
    if "credit_card" in group or "debit_card" in group or "card" in group:
        return "Card"
    if "net_banking" in group or "netbanking" in group:
        return "Net Banking"
    if "bank_transfer" in group:
        return "Bank Transfer"
    if "wallet" in group:
        return "Wallet"
    return "Cashfree"


def _payment_group_key(payment: dict) -> str:
    return str(payment.get("payment_group") or "").strip().lower().replace(" ", "_")


def _upi_instrument(payment: dict) -> str:
    stored = str(payment.get("upi_instrument") or "").strip().upper()
    if stored:
        return stored
    method_details = payment.get("payment_method") or {}
    upi_details = method_details.get("upi") if isinstance(method_details, dict) else {}
    return str((upi_details or {}).get("upi_instrument") or "").strip().upper()


def _assert_postable_payment_method(payment: dict) -> None:
    payment_group = _payment_group_key(payment)
    if payment_group not in Config.CASHFREE_POSTABLE_PAYMENT_GROUPS:
        raise HTTPException(
            status_code=409,
            detail=(
                f"{_payment_method(payment_group)} payments are not approved for gold release. "
                "Do not release goods; owner review is required."
            ),
        )
    if payment_group == "upi":
        instrument = _upi_instrument(payment)
        if any(marker in instrument for marker in ("CREDIT", "PPI", "PREPAID")):
            raise HTTPException(
                status_code=409,
                detail=(
                    "This UPI payment used a credit or prepaid instrument and is not approved "
                    "for gold release. Do not release goods; owner review is required."
                ),
            )


def _campaign_channel(payment: dict) -> str:
    group = _payment_group_key(payment)
    instrument = _upi_instrument(payment)
    if "credit_card" in group:
        return "credit_card"
    if group == "upi" or group.startswith("upi_"):
        if "CREDIT" in instrument and "CARD" in instrument:
            return "credit_card"
        if any(marker in instrument for marker in ("CREDIT", "PPI", "PREPAID")):
            return "other"
        return "upi"
    return "other"


def _campaign_amount(value: Any) -> Optional[Decimal]:
    try:
        amount = Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError):
        return None
    return amount if amount.is_finite() and amount > 0 else None


def _cashfree_campaign_tracker(payments: list[dict], *, now: Optional[datetime] = None) -> dict:
    """Summarize this month's locally verified GTV for the Cashfree campaign."""
    current = now or get_ist_now()
    totals = {
        "upi": Decimal("0.00"),
        "credit_card": Decimal("0.00"),
        "other": Decimal("0.00"),
    }
    seen_payment_ids = set()
    transaction_count = 0

    for payment in payments:
        payment_id = str(payment.get("cf_payment_id") or "").strip()
        if not payment_id or payment_id in seen_payment_ids:
            continue
        # Refunded money is netted out of campaign GTV by Cashfree; mirror that.
        if payment.get("status") in {"REFUNDED", "PARTIALLY_REFUNDED"}:
            continue
        paid_at = _parse_iso(payment.get("payment_time")) or _parse_iso(payment.get("gateway_verified_at"))
        if not paid_at:
            continue
        if paid_at.tzinfo and current.tzinfo:
            paid_at = paid_at.astimezone(current.tzinfo)
        if paid_at.year != current.year or paid_at.month != current.month:
            continue
        amount = _campaign_amount(
            payment.get("gateway_verified_amount", payment.get("payment_amount"))
        )
        if amount is None:
            continue
        seen_payment_ids.add(payment_id)
        totals[_campaign_channel(payment)] += amount
        transaction_count += 1

    total_gtv = sum(totals.values(), Decimal("0.00"))

    def exact_share(amount: Decimal) -> Decimal:
        if total_gtv <= 0:
            return Decimal("0.00")
        return (amount / total_gtv) * Decimal("100")

    def displayed_share(amount: Decimal) -> float:
        return float(exact_share(amount).quantize(Decimal("0.01"), rounding=ROUND_DOWN))

    upi_share = exact_share(totals["upi"])
    credit_card_share = exact_share(totals["credit_card"])
    non_upi_gtv = totals["credit_card"] + totals["other"]
    checkpoint_reached = total_gtv >= _CAMPAIGN_ACCOUNT_REVIEW_GTV
    official_upi_minimum_met = total_gtv == 0 or upi_share >= _CAMPAIGN_MIN_UPI_SHARE
    rm_credit_card_review_required = (
        checkpoint_reached
        and credit_card_share >= _CAMPAIGN_RM_CREDIT_CARD_REVIEW_SHARE
    )

    return {
        "month": current.strftime("%B %Y"),
        "campaign_active": _CAMPAIGN_START <= current.date() <= _CAMPAIGN_END,
        "campaign_start": _CAMPAIGN_START.isoformat(),
        "campaign_end": _CAMPAIGN_END.isoformat(),
        "terms_url": _CAMPAIGN_TERMS_URL,
        "terms_checked_on": "2026-07-28",
        "monthly_gtv_cap": float(_CAMPAIGN_MONTHLY_GTV_CAP),
        "account_review_gtv": float(_CAMPAIGN_ACCOUNT_REVIEW_GTV),
        "minimum_upi_share": float(_CAMPAIGN_MIN_UPI_SHARE),
        "rm_credit_card_review_share": float(_CAMPAIGN_RM_CREDIT_CARD_REVIEW_SHARE),
        "transaction_count": transaction_count,
        "total_gtv": float(total_gtv),
        "upi_gtv": float(totals["upi"]),
        "credit_card_gtv": float(totals["credit_card"]),
        "other_gtv": float(totals["other"]),
        "non_upi_gtv": float(non_upi_gtv),
        "upi_share": displayed_share(totals["upi"]),
        "credit_card_share": displayed_share(totals["credit_card"]),
        "non_upi_share": displayed_share(non_upi_gtv),
        "remaining_to_account_review": float(max(
            _CAMPAIGN_ACCOUNT_REVIEW_GTV - total_gtv, Decimal("0.00")
        )),
        "remaining_free_gtv": float(max(
            _CAMPAIGN_MONTHLY_GTV_CAP - total_gtv, Decimal("0.00")
        )),
        "account_review_progress": min(
            round(float((total_gtv / _CAMPAIGN_ACCOUNT_REVIEW_GTV) * Decimal("100")), 2),
            100.0,
        ),
        "monthly_cap_progress": min(
            round(float((total_gtv / _CAMPAIGN_MONTHLY_GTV_CAP) * Decimal("100")), 2),
            100.0,
        ),
        "checkpoint_reached": checkpoint_reached,
        "official_upi_minimum_met": official_upi_minimum_met,
        "rm_credit_card_review_required": rm_credit_card_review_required,
        "monthly_cap_exceeded": total_gtv > _CAMPAIGN_MONTHLY_GTV_CAP,
        "source_note": (
            "ERP total uses Cashfree payments verified by this system. Cashfree Dashboard "
            "and written Cashfree confirmation control final campaign eligibility."
        ),
    }


async def _merge_dashboard_report(tracker: dict, month_key: str) -> dict:
    """Fold an owner-reported Dashboard GTV record (e.g. months processed before
    this ERP went live) into the tracker so the panel shows the true month."""
    if not tracker:
        return tracker
    report = await database.db.cashfree_gtv_reports.find_one({"month": month_key})
    if not report:
        return tracker
    merged = dict(tracker)
    upi = Decimal(str(merged.get("upi_gtv") or 0)) + Decimal(str(report.get("upi_gtv") or 0))
    card = Decimal(str(merged.get("credit_card_gtv") or 0)) + Decimal(str(report.get("credit_card_gtv") or 0))
    other = Decimal(str(merged.get("other_gtv") or 0)) + Decimal(str(report.get("other_gtv") or 0))
    total = upi + card + other

    def share(part: Decimal) -> float:
        return float((part / total * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_DOWN)) if total > 0 else 0.0

    non_upi = card + other
    merged.update({
        "total_gtv": float(total),
        "upi_gtv": float(upi),
        "credit_card_gtv": float(card),
        "other_gtv": float(other),
        "non_upi_gtv": float(non_upi),
        "upi_share": share(upi),
        "credit_card_share": share(card),
        "non_upi_share": share(non_upi),
        "remaining_to_account_review": float(max(_CAMPAIGN_ACCOUNT_REVIEW_GTV - total, Decimal("0.00"))),
        "remaining_free_gtv": float(max(_CAMPAIGN_MONTHLY_GTV_CAP - total, Decimal("0.00"))),
        "account_review_progress": min(round(float(total / _CAMPAIGN_ACCOUNT_REVIEW_GTV * Decimal("100")), 2), 100.0),
        "monthly_cap_progress": min(round(float(total / _CAMPAIGN_MONTHLY_GTV_CAP * Decimal("100")), 2), 100.0),
        "checkpoint_reached": total >= _CAMPAIGN_ACCOUNT_REVIEW_GTV,
        "official_upi_minimum_met": total == 0 or (upi / total * Decimal("100")) >= _CAMPAIGN_MIN_UPI_SHARE,
        "rm_credit_card_review_required": total >= _CAMPAIGN_ACCOUNT_REVIEW_GTV and (card / total * Decimal("100")) >= _CAMPAIGN_RM_CREDIT_CARD_REVIEW_SHARE,
        "monthly_cap_exceeded": total > _CAMPAIGN_MONTHLY_GTV_CAP,
        "dashboard_reported": {
            "upi_gtv": float(report.get("upi_gtv") or 0),
            "credit_card_gtv": float(report.get("credit_card_gtv") or 0),
            "note": report.get("note"),
            "updated_by": report.get("updated_by"),
            "updated_at": report.get("updated_at"),
        },
        "source_note": (
            f"Includes owner-reported Cashfree Dashboard totals for {tracker.get('month')}. "
            "Cashfree Dashboard and written Cashfree confirmation control final campaign eligibility."
        ),
    })
    return merged


def _settlement_proof(
    settlement: Any,
    *,
    attempt: Optional[dict] = None,
    payment: Optional[dict] = None,
) -> dict:
    if not isinstance(settlement, dict):
        return {"status": "", "utr": None}
    order_details = settlement.get("order_details") or {}
    payment_details = settlement.get("payment_details") or {}
    details = settlement.get("settlement_details") or {}
    status = str(details.get("status") or "").upper()
    utr = str(details.get("settlement_utr") or "").strip() or None

    if attempt is not None:
        if str(order_details.get("order_id") or "") != str(attempt.get("order_id") or ""):
            return {"status": "MISMATCH", "utr": None}
        if str(order_details.get("order_currency") or "").upper() != "INR":
            return {"status": "MISMATCH", "utr": None}
        if _money(order_details.get("order_amount")) != _money(attempt.get("amount")):
            return {"status": "MISMATCH", "utr": None}

    if payment is not None:
        if str(payment_details.get("cf_payment_id") or "") != str(payment.get("cf_payment_id") or ""):
            return {"status": "MISMATCH", "utr": None}
        if str(payment_details.get("payment_currency") or "").upper() != "INR":
            return {"status": "MISMATCH", "utr": None}
        if _money(payment_details.get("payment_amount")) != _money(payment.get("payment_amount")):
            return {"status": "MISMATCH", "utr": None}

    if (attempt is not None or payment is not None) and str(
        details.get("settlement_currency") or ""
    ).upper() != "INR":
        return {"status": "MISMATCH", "utr": None}
    return {"status": status, "utr": utr}


def _validated_gateway_payment(attempt: dict, order: dict, payment: dict) -> dict:
    if str(order.get("order_id") or "") != str(attempt.get("order_id") or ""):
        raise HTTPException(status_code=409, detail="Cashfree order identity does not match")
    cf_payment_id = str(payment.get("cf_payment_id") or "").strip()
    if not cf_payment_id:
        raise HTTPException(status_code=409, detail="Cashfree payment ID is missing")
    payment_amount = _money(payment.get("payment_amount", order.get("order_amount")))
    expected_amount = _money(attempt.get("amount"))
    if abs(payment_amount - expected_amount) > 0.01:
        raise HTTPException(status_code=409, detail="Cashfree payment amount does not match the request")
    order_currency = str(order.get("order_currency") or "INR").upper()
    payment_currency = str(payment.get("payment_currency") or order_currency).upper()
    if order_currency != "INR" or payment_currency != "INR":
        raise HTTPException(status_code=409, detail="Cashfree payment currency is invalid")
    if str(payment.get("payment_status") or "").upper() != "SUCCESS":
        raise HTTPException(status_code=409, detail="Cashfree payment is not successful")
    return {
        "cf_payment_id": cf_payment_id,
        "payment_amount": payment_amount,
    }


def _verified_payment_row(
    payment: dict,
    order_id: str,
    amount: float,
    posted_by: str,
    settlement: Optional[dict] = None,
) -> dict:
    cf_payment_id = str(payment.get("cf_payment_id") or "")
    bank_reference = str(payment.get("bank_reference") or "") or None
    group = payment.get("payment_group") or payment.get("payment_method")
    return {
        "method": _payment_method(group),
        "amount": amount,
        "reference_number": bank_reference or cf_payment_id,
        "notes": f"Cashfree verified; posted by {posted_by}",
        "source": "cashfree",
        "provider": "cashfree",
        "verified": True,
        "cf_payment_id": cf_payment_id,
        "cashfree_order_id": order_id,
        "payment_group": payment.get("payment_group"),
        "bank_reference": bank_reference,
        "payment_time": payment.get("payment_time"),
        "settlement_utr": (settlement or {}).get("utr"),
        "settlement_confirmed_at": get_ist_now_isoformat() if (settlement or {}).get("status") == "SUCCESS" else None,
        "refunded_amount": 0.0,
    }


async def _cancel_competing_active_requests(request_doc: dict, now: str) -> None:
    other_active = await database.db.cashfree_payment_requests.find({
        "invoice_id": request_doc["invoice_id"],
        "firm_id": "NJ",
        "id": {"$ne": request_doc["id"]},
        "status": "ACTIVE",
    }).to_list(None)
    if not other_active:
        return
    other_ids = [row["id"] for row in other_active]
    await database.db.cashfree_payment_requests.update_many(
        {"id": {"$in": other_ids}, "firm_id": "NJ", "status": "ACTIVE"},
        {"$set": {
            "status": "CANCELLED",
            "cancel_reason": "Another Cashfree payment was verified",
            "updated_at": now,
        }, "$unset": {"active_invoice_slot": ""}},
    )
    for other in other_active:
        await _terminate_request_attempts(other["id"])


def _verified_request_update(request_doc: dict, target_status: str, values: dict) -> dict:
    set_values = {**values, "status": target_status}
    update = {"$set": set_values}
    if target_status in {_VERIFIED_REQUEST_STATUS, "REVIEW_REQUIRED"}:
        set_values["active_invoice_slot"] = request_doc["invoice_id"]
    else:
        update["$unset"] = {"active_invoice_slot": ""}
    return update


async def _stage_verified_payment(attempt: dict, order: dict, payment: dict) -> dict:
    """Store Cashfree proof without changing invoice payments or balance."""
    verified = _validated_gateway_payment(attempt, order, payment)
    now = get_ist_now_isoformat()
    request_doc = await database.db.cashfree_payment_requests.find_one({
        "id": attempt["request_id"],
        "firm_id": "NJ",
    })
    if not request_doc:
        raise HTTPException(status_code=404, detail="Cashfree payment request not found")
    current_status = request_doc.get("status")
    target_status = (
        _VERIFIED_REQUEST_STATUS
        if current_status in {"ACTIVE", _VERIFIED_REQUEST_STATUS}
        else "PAID" if current_status == "PAID"
        else "REVIEW_REQUIRED"
    )
    await _cancel_competing_active_requests(request_doc, now)
    try:
        await database.db.cashfree_payment_attempts.update_one(
            {"id": attempt["id"], "status": {"$ne": "POSTED"}},
            {"$set": {
                "status": _VERIFIED_ATTEMPT_STATUS,
                "cf_order_id": order.get("cf_order_id"),
                "cf_payment_id": verified["cf_payment_id"],
                "payment_group": payment.get("payment_group"),
                "upi_instrument": _upi_instrument(payment) or None,
                "bank_reference": payment.get("bank_reference"),
                "payment_time": payment.get("payment_time"),
                "payment_amount": verified["payment_amount"],
                "gateway_verified_at": now,
                "updated_at": now,
            }, "$unset": {"active_slot": ""}},
        )
    except DuplicateKeyError as exc:
        owner = await database.db.cashfree_payment_attempts.find_one({
            "cf_payment_id": verified["cf_payment_id"],
        })
        if not owner or owner.get("id") != attempt.get("id"):
            raise HTTPException(
                status_code=409,
                detail="This Cashfree payment is already attached to another request",
            ) from exc

    request_values = {
            "cf_payment_id": verified["cf_payment_id"],
            "payment_method": _payment_method(payment.get("payment_group")),
            "payment_group": payment.get("payment_group"),
            "upi_instrument": _upi_instrument(payment) or None,
            "bank_reference": payment.get("bank_reference"),
            "payment_time": payment.get("payment_time"),
            "gateway_verified_amount": verified["payment_amount"],
            "gateway_verified_at": now,
            "review_reason": (
                f"Payment succeeded after request became {str(current_status).lower()}"
                if target_status == "REVIEW_REQUIRED"
                else None
            ),
            "updated_at": now,
    }
    request_filter = {
        "id": attempt["request_id"],
        "firm_id": "NJ",
        "status": current_status,
    }
    try:
        request_update = await database.db.cashfree_payment_requests.update_one(
            request_filter,
            _verified_request_update(request_doc, target_status, request_values),
        )
    except DuplicateKeyError:
        await _cancel_competing_active_requests(request_doc, now)
        request_update = await database.db.cashfree_payment_requests.update_one(
            request_filter,
            _verified_request_update(request_doc, target_status, request_values),
        )
    if getattr(request_update, "matched_count", 1) == 0:
        latest_request = await database.db.cashfree_payment_requests.find_one({
            "id": attempt["request_id"],
            "firm_id": "NJ",
        })
        if not latest_request:
            raise HTTPException(status_code=404, detail="Cashfree payment request not found")
        if latest_request.get("status") == "PAID":
            target_status = "PAID"
        else:
            target_status = "REVIEW_REQUIRED"
            await _cancel_competing_active_requests(latest_request, now)
            await database.db.cashfree_payment_requests.update_one(
                {
                    "id": attempt["request_id"],
                    "firm_id": "NJ",
                    "status": latest_request.get("status"),
                },
                _verified_request_update(latest_request, target_status, {
                    "cf_payment_id": verified["cf_payment_id"],
                    "gateway_verified_amount": verified["payment_amount"],
                    "gateway_verified_at": now,
                    "review_reason": "Payment succeeded while the request status was changing",
                    "updated_at": now,
                }),
            )
    return {
        "cf_payment_id": verified["cf_payment_id"],
        "payment_amount": verified["payment_amount"],
        "status": target_status,
    }


async def _flag_payment_review_required(attempt: dict, reason: str, details: Optional[dict] = None) -> None:
    """Persist gateway inconsistencies so staff cannot miss them after an API error."""
    now = get_ist_now_isoformat()
    await database.db.cashfree_payment_attempts.update_one(
        {"id": attempt["id"], "status": {"$ne": "POSTED"}},
        {"$set": {
            "status": "REVIEW_REQUIRED",
            "review_reason": reason,
            "review_details": details or {},
            "updated_at": now,
        }, "$unset": {"active_slot": ""}},
    )
    request_doc = await database.db.cashfree_payment_requests.find_one({
        "id": attempt["request_id"], "firm_id": "NJ",
    })
    if not request_doc or request_doc.get("status") == "PAID":
        return
    should_audit = (
        request_doc.get("status") != "REVIEW_REQUIRED"
        or request_doc.get("review_reason") != reason
    )
    await database.db.cashfree_payment_requests.update_one(
        {"id": request_doc["id"], "firm_id": "NJ", "status": {"$ne": "PAID"}},
        {"$set": {
            "status": "REVIEW_REQUIRED",
            "review_reason": reason,
            "review_details": details or {},
            "updated_at": now,
        }, "$unset": {"active_invoice_slot": ""}},
    )
    await database.db.invoices.update_one(
        {"id": request_doc["invoice_id"], "deleted_at": None},
        {"$set": {
            "cashfree_review_required": True,
            "cashfree_review_reason": reason,
            "updated_at": now,
        }},
    )
    if should_audit:
        try:
            await create_audit_log(
                action="cashfree_payment_review",
                resource_type="invoice",
                resource_id=request_doc["invoice_id"],
                user={"id": "cashfree-verifier", "username": "Cashfree verifier", "role": "system"},
                details={"order_id": attempt.get("order_id"), "reason": reason, **(details or {})},
                firm_id="NJ",
            )
        except Exception as audit_error:
            logging.error("Cashfree review audit failed for %s: %s", attempt.get("order_id"), audit_error)


async def _apply_verified_payment(
    attempt: dict,
    order: dict,
    payment: dict,
    current_user: dict,
    settlement: Optional[dict] = None,
) -> dict:
    """Post a re-verified payment only after explicit admin confirmation."""
    verified = _validated_gateway_payment(attempt, order, payment)
    cf_payment_id = verified["cf_payment_id"]
    payment_amount = verified["payment_amount"]
    _assert_postable_payment_method(payment)
    posted_by = str(
        current_user.get("username")
        or current_user.get("id")
        or current_user.get("_id")
        or "admin"
    )

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Payment verification transaction is unavailable")

    async def apply(session):
        current_attempt = await database.db.cashfree_payment_attempts.find_one(
            {"order_id": attempt["order_id"]}, session=session
        )
        if not current_attempt:
            raise HTTPException(status_code=404, detail="Cashfree payment attempt not found")
        request_doc = await database.db.cashfree_payment_requests.find_one(
            {"id": current_attempt["request_id"], "firm_id": "NJ"}, session=session
        )
        if not request_doc:
            raise HTTPException(status_code=404, detail="Cashfree payment request not found")
        if current_attempt.get("status") not in {_VERIFIED_ATTEMPT_STATUS, "POSTED"}:
            raise HTTPException(status_code=409, detail="Cashfree payment attempt requires owner review")
        if request_doc.get("status") not in {_VERIFIED_REQUEST_STATUS, "PAID"}:
            raise HTTPException(status_code=409, detail="Cashfree payment request requires owner review")
        if current_attempt.get("cf_payment_id") and str(current_attempt.get("cf_payment_id")) != cf_payment_id:
            raise HTTPException(status_code=409, detail="Cashfree payment identity changed before posting")
        if request_doc.get("cf_payment_id") and str(request_doc.get("cf_payment_id")) != cf_payment_id:
            raise HTTPException(status_code=409, detail="Cashfree request payment identity changed before posting")
        invoice = await database.db.invoices.find_one(
            {"id": request_doc["invoice_id"], "deleted_at": None}, session=session
        )
        if not invoice or (invoice.get("firm_id") or "NJ") != "NJ":
            raise HTTPException(status_code=409, detail="Cashfree invoice is unavailable")
        if invoice.get("status") != "Finalized":
            raise HTTPException(status_code=409, detail="Cashfree invoice is no longer finalized")
        if str(invoice.get("invoice_number") or "") != str(request_doc.get("invoice_number") or ""):
            raise HTTPException(status_code=409, detail="Cashfree invoice number changed before posting")
        if invoice.get("cashfree_review_required"):
            raise HTTPException(status_code=409, detail="Cashfree invoice requires owner review")

        existing_payments = list(invoice.get("payments") or [])
        if any(str(row.get("cf_payment_id") or "") == cf_payment_id for row in existing_payments):
            await database.db.cashfree_payment_requests.update_one(
                {"id": request_doc["id"], "firm_id": "NJ"},
                {"$unset": {"active_invoice_slot": ""}},
                session=session,
            )
            return {"invoice": invoice, "request": request_doc, "replayed": True, "excess": 0.0}

        current_due = _money(invoice.get("balance_due"))
        if payment_amount > current_due + 0.01:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Invoice balance is lower than the verified Cashfree payment. "
                    "Do not release goods; review the invoice and refund from Cashfree Dashboard."
                ),
            )
        payment_row = _verified_payment_row(
            payment,
            attempt["order_id"],
            payment_amount,
            posted_by,
            settlement,
        )
        existing_payments.append(payment_row)
        new_balance = round(max(0, current_due - payment_amount), 2)
        invoice_update = await database.db.invoices.update_one(
            {
                "id": invoice["id"],
                "deleted_at": None,
                "balance_due": invoice.get("balance_due", 0),
                "payments.cf_payment_id": {"$ne": cf_payment_id},
            },
            {"$set": {
                "payments": existing_payments,
                "balance_due": new_balance,
                "cashfree_review_required": False,
                "updated_at": get_ist_now_isoformat(),
            }},
            session=session,
        )
        if invoice_update.modified_count != 1:
            raise HTTPException(status_code=409, detail="Invoice changed while applying Cashfree payment")

        now = get_ist_now_isoformat()
        await database.db.cashfree_payment_attempts.update_one(
            {"id": current_attempt["id"]},
            {"$set": {
                "status": "POSTED",
                "cf_order_id": order.get("cf_order_id"),
                "cf_payment_id": cf_payment_id,
                "payment_group": payment.get("payment_group"),
                "upi_instrument": _upi_instrument(payment) or None,
                "payment_method": payment.get("payment_method"),
                "bank_reference": payment.get("bank_reference"),
                "payment_time": payment.get("payment_time"),
                "payment_amount": payment_amount,
                "applied_amount": payment_amount,
                "posted_at": now,
                "posted_by": posted_by,
                "release_policy": Config.CASHFREE_RELEASE_POLICY,
                "settlement_status": (settlement or {}).get("status"),
                "settlement_utr": (settlement or {}).get("utr"),
                "updated_at": now,
            }, "$unset": {"active_slot": ""}},
            session=session,
        )
        await database.db.cashfree_payment_requests.update_one(
            {"id": request_doc["id"]},
            {"$set": {
                "status": "PAID",
                "cf_payment_id": cf_payment_id,
                "payment_method": _payment_method(payment.get("payment_group")),
                "payment_group": payment.get("payment_group"),
                "upi_instrument": _upi_instrument(payment) or None,
                "bank_reference": payment.get("bank_reference"),
                "paid_at": payment.get("payment_time") or now,
                "applied_amount": payment_amount,
                "posted_at": now,
                "posted_by": posted_by,
                "release_policy": Config.CASHFREE_RELEASE_POLICY,
                "settlement_status": (settlement or {}).get("status"),
                "settlement_utr": (settlement or {}).get("utr"),
                "updated_at": now,
            }, "$unset": {"active_invoice_slot": ""}},
            session=session,
        )
        await database.db.cashfree_payment_requests.update_many(
            {
                "invoice_id": invoice["id"],
                "firm_id": "NJ",
                "id": {"$ne": request_doc["id"]},
                "status": "ACTIVE",
            },
            {"$set": {
                "status": "CANCELLED",
                "cancel_reason": "Another online payment completed",
                "updated_at": now,
            }, "$unset": {"active_invoice_slot": ""}},
            session=session,
        )
        updated_invoice = {**invoice, "payments": existing_payments, "balance_due": new_balance}
        return {
            "invoice": updated_invoice,
            "request": {**request_doc, "status": "PAID"},
            "replayed": False,
            "excess": 0.0,
        }

    async with await client.start_session() as session:
        result = await session.with_transaction(apply)

    if not result["replayed"]:
        try:
            await create_audit_log(
                action="payment",
                resource_type="invoice",
                resource_id=result["invoice"]["id"],
                user=current_user,
                details={
                    "provider": "cashfree",
                    "cf_payment_id": cf_payment_id,
                    "order_id": attempt["order_id"],
                    "received_amount": payment_amount,
                    "applied_amount": payment_amount,
                    "cashfree_reverified_at_posting": True,
                    "release_policy": Config.CASHFREE_RELEASE_POLICY,
                    "settlement_utr": (settlement or {}).get("utr"),
                    "invoice_number": result["invoice"].get("invoice_number"),
                },
                firm_id="NJ",
            )
        except Exception as audit_error:
            logging.error("Post-commit Cashfree payment audit failed for %s: %s", cf_payment_id, audit_error)
    return result


async def _apply_successful_refund(refund_doc: dict, refund_response: dict) -> dict:
    """Apply a confirmed Cashfree refund without deleting the original payment."""
    amount = _money(
        refund_response.get("refund_amount", refund_doc.get("amount"))
    )
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Refund transaction is unavailable")

    async def apply(session):
        current_refund = await database.db.cashfree_refunds.find_one(
            {"refund_id": refund_doc["refund_id"]}, session=session
        )
        if not current_refund:
            raise HTTPException(status_code=404, detail="Cashfree refund not found")
        if current_refund.get("applied_at"):
            return {"replayed": True, "invoice_id": current_refund.get("invoice_id")}
        if str(refund_response.get("refund_id") or "") != str(current_refund.get("refund_id") or ""):
            raise HTTPException(status_code=409, detail="Cashfree refund identity does not match")
        if str(refund_response.get("refund_status") or "").upper() != "SUCCESS":
            raise HTTPException(status_code=409, detail="Cashfree refund is not successful")
        if amount != _money(current_refund.get("amount")):
            raise HTTPException(status_code=409, detail="Cashfree refund amount does not match")
        attempt = await database.db.cashfree_payment_attempts.find_one(
            {"id": current_refund["attempt_id"], "status": "POSTED"}, session=session
        )
        if not attempt:
            raise HTTPException(status_code=409, detail="Original Cashfree payment is unavailable")
        invoice = await database.db.invoices.find_one(
            {"id": current_refund["invoice_id"], "deleted_at": None}, session=session
        )
        if not invoice or (invoice.get("firm_id") or "NJ") != "NJ":
            raise HTTPException(status_code=409, detail="Refund invoice is unavailable")

        original_payments = invoice.get("payments") or []
        payments = [dict(row) for row in original_payments]
        matched = False
        for row in payments:
            if str(row.get("cf_payment_id") or "") != str(attempt.get("cf_payment_id") or ""):
                continue
            already = _money(row.get("refunded_amount"))
            if already + amount > _money(row.get("amount")) + 0.01:
                raise HTTPException(status_code=409, detail="Refund exceeds the applied invoice payment")
            row["refunded_amount"] = round(already + amount, 2)
            matched = True
            break
        if not matched:
            raise HTTPException(status_code=409, detail="Verified Cashfree invoice payment was not found")

        net_paid = sum(
            max(0, _money(row.get("amount")) - _money(row.get("refunded_amount")))
            for row in payments
        )
        balance_due = round(max(
            0,
            _money(invoice.get("grand_total"))
            - net_paid
            - _money(invoice.get("advance_amount")),
        ), 2)
        invoice_result = await database.db.invoices.update_one(
            {"id": invoice["id"], "deleted_at": None, "payments": original_payments},
            {"$set": {
                "payments": payments,
                "balance_due": balance_due,
                "updated_at": get_ist_now_isoformat(),
            }},
            session=session,
        )
        if invoice_result.modified_count != 1:
            raise HTTPException(status_code=409, detail="Invoice changed while applying Cashfree refund")

        now = get_ist_now_isoformat()
        await database.db.cashfree_refunds.update_one(
            {"id": current_refund["id"]},
            {"$set": {
                "status": "SUCCESS",
                "cf_refund_id": refund_response.get("cf_refund_id") or current_refund.get("cf_refund_id"),
                "applied_at": now,
                "updated_at": now,
                "raw_response": refund_response,
            }},
            session=session,
        )
        request_doc = await database.db.cashfree_payment_requests.find_one(
            {"id": current_refund["request_id"]}, session=session
        )
        if not request_doc:
            raise HTTPException(status_code=409, detail="Cashfree payment request is unavailable for refund")
        total_refunded = round(_money((request_doc or {}).get("refunded_amount")) + amount, 2)
        payment_amount = _money(attempt.get("payment_amount"))
        await database.db.cashfree_payment_requests.update_one(
            {"id": current_refund["request_id"]},
            {"$set": {
                "refunded_amount": total_refunded,
                "status": "REFUNDED" if total_refunded >= payment_amount - 0.01 else "PARTIALLY_REFUNDED",
                "updated_at": now,
            }},
            session=session,
        )
        return {"replayed": False, "invoice_id": invoice["id"], "balance_due": balance_due}

    async with await client.start_session() as session:
        result = await session.with_transaction(apply)
    if not result["replayed"]:
        try:
            await create_audit_log(
                action="refund",
                resource_type="invoice",
                resource_id=result["invoice_id"],
                user={"id": "cashfree-webhook", "username": "Cashfree", "role": "system"},
                details={"refund_id": refund_doc["refund_id"], "amount": amount},
                firm_id="NJ",
            )
        except Exception as audit_error:
            logging.error("Post-commit Cashfree refund audit failed for %s: %s", refund_doc["refund_id"], audit_error)
    return result


async def _fetch_successful_payment(attempt: dict) -> tuple[Optional[dict], Optional[dict], str]:
    client = CashfreeClient()
    try:
        order = await client.get_order(attempt["order_id"])
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    order_status = str(order.get("order_status") or "").upper()
    if order_status != "PAID":
        mapped = "EXPIRED" if order_status == "EXPIRED" else "TERMINATED" if order_status == "TERMINATED" else "ACTIVE"
        if attempt.get("status") not in {_VERIFIED_ATTEMPT_STATUS, "POSTED"}:
            await database.db.cashfree_payment_attempts.update_one(
                {"id": attempt["id"]},
                {"$set": {"status": mapped, "updated_at": get_ist_now_isoformat()}, **({"$unset": {"active_slot": ""}} if mapped in _TERMINAL_ATTEMPT_STATES else {})},
            )
        return None, None, mapped
    try:
        payments = await client.get_order_payments(attempt["order_id"])
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    successful_payments = [
        row for row in payments
        if str(row.get("payment_status") or "").upper() == "SUCCESS"
    ]
    if not successful_payments:
        await _flag_payment_review_required(
            attempt,
            "Cashfree order is PAID but no successful payment was returned",
        )
        raise HTTPException(status_code=409, detail="Cashfree order is paid but no successful payment was found")
    if len(successful_payments) != 1:
        await _flag_payment_review_required(
            attempt,
            "Multiple successful Cashfree payments were returned for one order",
            {"successful_payment_ids": [str(row.get("cf_payment_id") or "") for row in successful_payments]},
        )
        raise HTTPException(
            status_code=409,
            detail="Multiple successful Cashfree payments require owner review. Do not release goods.",
        )
    successful = successful_payments[0]
    try:
        _validated_gateway_payment(attempt, order, successful)
    except HTTPException as exc:
        await _flag_payment_review_required(
            attempt,
            f"Cashfree paid-order verification mismatch: {exc.detail}",
            {"cf_payment_id": successful.get("cf_payment_id")},
        )
        raise
    return order, successful, "PAID"


async def _verify_attempt(attempt: dict) -> dict:
    order, successful, status = await _fetch_successful_payment(attempt)
    if not order or not successful:
        return {"gateway_verified": False, "paid": False, "status": status}
    if attempt.get("status") == "POSTED":
        return {"gateway_verified": True, "paid": True, "posted": True, "status": "PAID"}
    result = await _stage_verified_payment(attempt, order, successful)
    return {
        "gateway_verified": True,
        "paid": False,
        "posted": False,
        "status": result["status"],
        "result": result,
    }


async def _terminate_request_attempts(request_id: str) -> None:
    attempts = await database.db.cashfree_payment_attempts.find({
        "request_id": request_id,
        "status": {"$in": ["CREATING", "ACTIVE"]},
    }).to_list(None)
    client = CashfreeClient()
    for attempt in attempts:
        try:
            await client.terminate_order(attempt["order_id"])
        except Exception:
            logging.warning("Cashfree order termination failed for %s", attempt.get("order_id"))
        await database.db.cashfree_payment_attempts.update_one(
            {"id": attempt["id"], "status": {"$in": ["CREATING", "ACTIVE"]}},
            {"$set": {"status": "TERMINATED", "updated_at": get_ist_now_isoformat()}, "$unset": {"active_slot": ""}},
        )


async def _flag_refund_review_required(attempt: dict, refund: dict, reason: str) -> None:
    """Surface external/automatic refunds without silently rewriting the invoice ledger."""
    now = get_ist_now_isoformat()
    await database.db.cashfree_payment_attempts.update_one(
        {"id": attempt["id"]},
        {"$set": {
            "status": "REFUND_REVIEW_REQUIRED",
            "refund_alert": refund,
            "updated_at": now,
        }, "$unset": {"active_slot": ""}},
    )
    request_doc = await database.db.cashfree_payment_requests.find_one({
        "id": attempt["request_id"], "firm_id": "NJ",
    })
    if not request_doc:
        return
    await database.db.cashfree_payment_requests.update_one(
        {"id": request_doc["id"]},
        {"$set": {
            "status": "REVIEW_REQUIRED",
            "review_reason": reason,
            "refund_alert": refund,
            "updated_at": now,
        }, "$unset": {"active_invoice_slot": ""}},
    )
    await database.db.invoices.update_one(
        {"id": request_doc["invoice_id"], "deleted_at": None},
        {"$set": {
            "cashfree_review_required": True,
            "cashfree_review_reason": reason,
            "updated_at": now,
        }},
    )
    await create_audit_log(
        action="cashfree_refund_alert",
        resource_type="invoice",
        resource_id=request_doc["invoice_id"],
        user={"id": "cashfree-webhook", "username": "Cashfree", "role": "system"},
        details={
            "order_id": attempt.get("order_id"),
            "cf_payment_id": refund.get("cf_payment_id"),
            "refund_id": refund.get("refund_id"),
            "refund_amount": refund.get("refund_amount"),
            "reason": reason,
        },
        firm_id="NJ",
    )


@router.post("/invoices/{invoice_id}/requests")
async def create_invoice_payment_request(
    invoice_id: str,
    body: CreatePaymentRequestBody,
    request: Request,
    current_user: dict = Depends(require_billing_finalize),
):
    try:
        require_cashfree_enabled()
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    invoice = await _nj_finalized_invoice(invoice_id)
    due = _money(invoice.get("balance_due"))
    amount = _money(body.amount)
    if due <= 0.5:
        raise HTTPException(status_code=409, detail="This invoice has no outstanding balance")
    if amount > due + 0.01:
        raise HTTPException(status_code=400, detail=f"Amount cannot exceed balance due ₹{due:,.2f}")
    phone = _normalize_phone(invoice.get("customer_whatsapp") or invoice.get("customer_phone"))
    if not invoice.get("customer_id") or not phone:
        raise HTTPException(
            status_code=400,
            detail="Select a saved customer with a valid 10-digit phone before collecting online",
        )

    pending_post = await database.db.cashfree_payment_requests.find_one({
        "invoice_id": invoice_id,
        "firm_id": "NJ",
        "status": {"$in": [_VERIFIED_REQUEST_STATUS, "REVIEW_REQUIRED"]},
    })
    if pending_post:
        raise HTTPException(
            status_code=409,
            detail="A Cashfree payment is already awaiting cashier confirmation for this invoice",
        )

    active = await database.db.cashfree_payment_requests.find({
        "invoice_id": invoice_id,
        "firm_id": "NJ",
        "status": "ACTIVE",
    }).to_list(None)
    for old in active:
        await _terminate_request_attempts(old["id"])
    if active:
        await database.db.cashfree_payment_requests.update_many(
            {"id": {"$in": [row["id"] for row in active]}, "status": "ACTIVE"},
            {"$set": {
                "status": "CANCELLED",
                "cancel_reason": "Replaced by a new payment request",
                "updated_at": get_ist_now_isoformat(),
            }, "$unset": {"active_invoice_slot": ""}},
        )

    token = issue_public_token()
    now = get_ist_now()
    document = {
        "id": str(uuid.uuid4()),
        "token_hash": hash_public_token(token),
        "token_ciphertext": encrypt_public_token(token),
        "provider": "cashfree",
        "firm_id": "NJ",
        "invoice_id": invoice["id"],
        "invoice_number": invoice.get("invoice_number"),
        "customer_id": invoice.get("customer_id"),
        "customer_name": invoice.get("customer_name"),
        "customer_phone": phone,
        "requested_amount": amount,
        "currency": "INR",
        "status": "ACTIVE",
        "active_invoice_slot": invoice["id"],
        "expires_at": (now + timedelta(hours=body.expires_in_hours)).isoformat(),
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
        "created_by": str(current_user.get("id") or current_user.get("_id") or ""),
    }
    try:
        await database.db.cashfree_payment_requests.insert_one(document)
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=409,
            detail="Another payment request is already active for this invoice",
        ) from exc
    await create_audit_log(
        action="create",
        resource_type="cashfree_payment_request",
        resource_id=document["id"],
        user=current_user,
        details={
            "invoice_id": invoice_id,
            "invoice_number": invoice.get("invoice_number"),
            "amount": amount,
        },
        ip_address=request.client.host if request.client else None,
        firm_id="NJ",
    )
    return {**sanitize_doc(document), "public_url": _public_url(token)}


@router.get("/invoices/{invoice_id}/requests")
async def list_invoice_payment_requests(
    invoice_id: str,
    current_user: dict = Depends(require_billing_view),
):
    await _nj_finalized_invoice(invoice_id)
    rows = await database.db.cashfree_payment_requests.find({
        "invoice_id": invoice_id,
        "firm_id": "NJ",
    }).sort("created_at", -1).to_list(50)
    result = []
    for row in rows:
        token = decrypt_public_token(row.get("token_ciphertext", ""))
        result.append({
            **sanitize_doc(row),
            "public_url": _public_url(token) if token else None,
        })
    campaign_tracker = None
    reported_month_tracker = None
    if current_user.get("role") == UserRole.ADMIN.value:
        now = get_ist_now()
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        if now.month == 12:
            next_month = month_start.replace(year=now.year + 1, month=1)
        else:
            next_month = month_start.replace(month=now.month + 1)

        async def month_rows(start_dt, end_dt):
            return await database.db.cashfree_payment_requests.find({
                "firm_id": "NJ",
                "cf_payment_id": {"$type": "string", "$gt": ""},
                "gateway_verified_at": {
                    "$gte": start_dt.isoformat(),
                    "$lt": end_dt.isoformat(),
                },
            }).sort("gateway_verified_at", -1).to_list(5000)

        campaign_tracker = _cashfree_campaign_tracker(await month_rows(month_start, next_month), now=now)
        current_month_key = month_start.strftime("%Y-%m")
        campaign_tracker = await _merge_dashboard_report(campaign_tracker, current_month_key)
        # Owner-reported months processed before this ERP went live (e.g. August).
        latest_report = await database.db.cashfree_gtv_reports.find_one(
            {"month": {"$ne": current_month_key}}, sort=[("month", -1)]
        )
        if latest_report:
            year, mon = (int(part) for part in str(latest_report["month"]).split("-"))
            rep_start = now.replace(year=year, month=mon, day=1, hour=0, minute=0, second=0, microsecond=0)
            if mon == 12:
                rep_next = rep_start.replace(year=year + 1, month=1)
            else:
                rep_next = rep_start.replace(month=mon + 1)
            reported_month_tracker = _cashfree_campaign_tracker(await month_rows(rep_start, rep_next), now=now)
            reported_month_tracker = await _merge_dashboard_report(reported_month_tracker, latest_report["month"])
    return {
        "requests": result,
        "cashfree_enabled": Config.CASHFREE_ENABLED,
        "payment_posting_enabled": Config.CASHFREE_PAYMENT_POSTING_ENABLED,
        "refunds_enabled": Config.CASHFREE_REFUNDS_ENABLED,
        "release_policy": Config.CASHFREE_RELEASE_POLICY,
        "whatsapp_enabled": aisensy_configured(),
        "campaign_tracker": campaign_tracker,
        "reported_month_tracker": reported_month_tracker,
    }


@router.post("/requests/{request_id}/send-whatsapp")
async def send_request_whatsapp(
    request_id: str,
    request: Request,
    current_user: dict = Depends(require_billing_finalize),
):
    """Send the active payment link to the customer's WhatsApp via AiSensy.

    Only ACTIVE requests can be delivered (a cancelled/expired/paid request has
    nothing left to pay). Re-sending is allowed so a staff member can retry a
    message the customer says they never received.
    """
    doc = await database.db.cashfree_payment_requests.find_one({
        "id": request_id,
        "firm_id": "NJ",
    })
    if not doc:
        raise HTTPException(status_code=404, detail="Payment request not found")
    if doc.get("status") != "ACTIVE":
        raise HTTPException(
            status_code=409,
            detail=f"Only an active payment request can be sent (current status: {doc.get('status')})",
        )

    phone = _normalize_phone(doc.get("customer_phone"))
    if not phone:
        raise HTTPException(
            status_code=400,
            detail="This request has no valid 10-digit customer phone to message",
        )

    token = decrypt_public_token(doc.get("token_ciphertext", ""))
    if not token:
        raise HTTPException(status_code=409, detail="Payment link for this request is unavailable")
    public_url = _public_url(token)

    try:
        result = await send_payment_link(
            destination=phone,
            user_name=str(doc.get("customer_name") or ""),
            invoice_number=str(doc.get("invoice_number") or ""),
            amount=doc.get("requested_amount"),
            public_url=public_url,
        )
    except AiSensyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    now_iso = get_ist_now_isoformat()
    await database.db.cashfree_payment_requests.update_one(
        {"id": request_id},
        {
            "$set": {
                "whatsapp_last_sent_at": now_iso,
                "whatsapp_last_sent_by": str(current_user.get("id") or current_user.get("_id") or ""),
            },
            "$inc": {"whatsapp_send_count": 1},
        },
    )
    await create_audit_log(
        action="cashfree_whatsapp_sent",
        resource_type="cashfree_payment_request",
        resource_id=request_id,
        user=current_user,
        details={
            "invoice_id": doc.get("invoice_id"),
            "invoice_number": doc.get("invoice_number"),
            "amount": doc.get("requested_amount"),
            "destination_phone_suffix": f"***{phone[-4:]}",
            "provider": "aisensy",
        },
        ip_address=request.client.host if request.client else None,
        firm_id="NJ",
    )
    return {
        "sent": True,
        "message_preview": result["message_preview"],
        "sent_at": now_iso,
        "public_url": public_url,
    }


@router.post("/requests/{request_id}/cancel")
async def cancel_payment_request(
    request_id: str,
    current_user: dict = Depends(require_billing_finalize),
):
    document = await database.db.cashfree_payment_requests.find_one({"id": request_id, "firm_id": "NJ"})
    if not document:
        raise HTTPException(status_code=404, detail="Payment request not found")
    if document.get("status") in {"PAID", _VERIFIED_REQUEST_STATUS, "REVIEW_REQUIRED"}:
        raise HTTPException(
            status_code=409,
            detail="A request with a verified payment cannot be cancelled",
        )
    await _terminate_request_attempts(request_id)
    cancel_result = await database.db.cashfree_payment_requests.update_one(
        {"id": request_id, "firm_id": "NJ", "status": "ACTIVE"},
        {
            "$set": {"status": "CANCELLED", "updated_at": get_ist_now_isoformat()},
            "$unset": {"active_invoice_slot": ""},
        },
    )
    if cancel_result.modified_count != 1:
        latest = await database.db.cashfree_payment_requests.find_one({"id": request_id, "firm_id": "NJ"})
        if latest and latest.get("status") in {_VERIFIED_REQUEST_STATUS, "REVIEW_REQUIRED", "PAID"}:
            raise HTTPException(status_code=409, detail="Payment was verified while cancellation was in progress")
        raise HTTPException(status_code=409, detail="Payment request changed while cancellation was in progress")
    await create_audit_log(
        action="cancel",
        resource_type="cashfree_payment_request",
        resource_id=request_id,
        user=current_user,
        details={"invoice_id": document.get("invoice_id")},
        firm_id="NJ",
    )
    return {"status": "CANCELLED"}


@router.post("/requests/{request_id}/verify")
async def verify_payment_request(
    request_id: str,
    current_user: dict = Depends(require_billing_view),
):
    document = await database.db.cashfree_payment_requests.find_one({"id": request_id, "firm_id": "NJ"})
    if not document:
        raise HTTPException(status_code=404, detail="Payment request not found")
    attempt = await database.db.cashfree_payment_attempts.find({
        "request_id": request_id,
    }).sort("created_at", -1).to_list(1)
    if not attempt:
        return {"paid": False, "status": document.get("status")}
    return await _verify_attempt(attempt[0])


@router.post("/requests/{request_id}/post-payment")
async def post_verified_payment(
    request_id: str,
    body: PostPaymentBody,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    if not Config.CASHFREE_PAYMENT_POSTING_ENABLED:
        raise HTTPException(
            status_code=503,
            detail="Cashfree invoice posting is locked until sandbox acceptance is complete",
        )
    request_doc = await database.db.cashfree_payment_requests.find_one({
        "id": request_id,
        "firm_id": "NJ",
        "status": {"$in": [_VERIFIED_REQUEST_STATUS, "PAID"]},
    })
    if not request_doc:
        raise HTTPException(status_code=404, detail="Verified Cashfree payment request not found")
    if body.confirm_invoice_number.strip() != str(request_doc.get("invoice_number") or ""):
        raise HTTPException(status_code=400, detail="Invoice number confirmation does not match")
    attempt = await database.db.cashfree_payment_attempts.find_one({
        "request_id": request_id,
        "firm_id": "NJ",
        "status": {"$in": [_VERIFIED_ATTEMPT_STATUS, "POSTED"]},
    })
    if not attempt:
        raise HTTPException(status_code=404, detail="Verified Cashfree payment attempt not found")
    order, payment, status = await _fetch_successful_payment(attempt)
    if not order or not payment or status != "PAID":
        raise HTTPException(
            status_code=409,
            detail="Cashfree no longer reports this order as paid. Do not release goods.",
        )
    settlement_proof = None
    if Config.CASHFREE_RELEASE_POLICY == "settled":
        try:
            settlement_response = await CashfreeClient().get_order_settlements(attempt["order_id"])
        except CashfreeAPIError as exc:
            raise HTTPException(
                status_code=409,
                detail="Cashfree settlement is not confirmed yet. Do not release goods.",
            ) from exc
        settlement_proof = _settlement_proof(
            settlement_response,
            attempt=attempt,
            payment=payment,
        )
        await database.db.cashfree_payment_attempts.update_one(
            {"id": attempt["id"]},
            {"$set": {
                "settlement": settlement_response,
                "settlement_checked_at": get_ist_now_isoformat(),
            }},
        )
        if settlement_proof["status"] != "SUCCESS" or not settlement_proof["utr"]:
            raise HTTPException(
                status_code=409,
                detail="Cashfree settlement has not reached SUCCESS with a bank UTR. Do not release goods.",
            )
    result = await _apply_verified_payment(
        attempt,
        order,
        payment,
        current_user,
        settlement=settlement_proof,
    )
    return {
        "posted": True,
        "status": "PAID",
        "invoice_id": result["invoice"]["id"],
        "balance_due": result["invoice"].get("balance_due"),
        "replayed": result["replayed"],
    }


@router.get("/requests/{request_id}/settlement")
async def get_payment_settlement(
    request_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    attempt = await database.db.cashfree_payment_attempts.find_one({
        "request_id": request_id,
        "firm_id": "NJ",
        "status": "POSTED",
    })
    if not attempt:
        raise HTTPException(status_code=404, detail="Successful Cashfree payment not found")
    try:
        settlement = await CashfreeClient().get_order_settlements(attempt["order_id"])
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    await database.db.cashfree_payment_attempts.update_one(
        {"id": attempt["id"]},
        {"$set": {"settlement": settlement, "settlement_checked_at": get_ist_now_isoformat()}},
    )
    return {"settlement": settlement}


@router.post("/requests/{request_id}/refunds")
async def create_payment_refund(
    request_id: str,
    body: RefundBody,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    if not Config.CASHFREE_REFUNDS_ENABLED:
        raise HTTPException(
            status_code=503,
            detail="ERP refunds are disabled; use Cashfree Dashboard with owner approval",
        )
    request_doc = await database.db.cashfree_payment_requests.find_one({
        "id": request_id,
        "firm_id": "NJ",
        "status": {"$in": ["PAID", "PARTIALLY_REFUNDED"]},
    })
    if not request_doc:
        raise HTTPException(status_code=404, detail="Paid Cashfree request not found")
    attempt = await database.db.cashfree_payment_attempts.find_one({
        "request_id": request_id,
        "status": "POSTED",
    })
    if not attempt:
        raise HTTPException(status_code=404, detail="Successful Cashfree payment not found")
    already_refunded = _money(request_doc.get("refunded_amount"))
    refundable = round(_money(attempt.get("payment_amount")) - already_refunded, 2)
    amount = _money(body.amount)
    if amount > refundable + 0.01:
        raise HTTPException(status_code=400, detail=f"Refund cannot exceed ₹{refundable:,.2f}")
    speed = body.speed.upper()
    if speed not in {"STANDARD", "INSTANT"}:
        raise HTTPException(status_code=400, detail="Refund speed must be STANDARD or INSTANT")
    refund_id = f"RF-{uuid.uuid4().hex[:20]}"
    try:
        response = await CashfreeClient().create_refund(
            attempt["order_id"],
            {
                "refund_amount": amount,
                "refund_id": refund_id,
                "refund_note": body.note,
                "refund_speed": speed,
            },
            idempotency_key=str(uuid.uuid4()),
        )
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    document = {
        "id": str(uuid.uuid4()),
        "refund_id": refund_id,
        "cf_refund_id": response.get("cf_refund_id"),
        "request_id": request_id,
        "attempt_id": attempt["id"],
        "invoice_id": request_doc["invoice_id"],
        "firm_id": "NJ",
        "order_id": attempt["order_id"],
        "amount": amount,
        "status": response.get("refund_status", "PENDING"),
        "note": body.note,
        "speed": speed,
        "created_at": get_ist_now_isoformat(),
        "created_by": str(current_user.get("id") or current_user.get("_id") or ""),
        "raw_response": response,
    }
    await database.db.cashfree_refunds.insert_one(document)
    await create_audit_log(
        action="refund_requested",
        resource_type="cashfree_payment",
        resource_id=str(attempt.get("cf_payment_id") or attempt["id"]),
        user=current_user,
        details={"refund_id": refund_id, "amount": amount, "invoice_id": request_doc["invoice_id"]},
        firm_id="NJ",
    )
    if str(response.get("refund_status") or "").upper() == "SUCCESS":
        await _apply_successful_refund(document, response)
    return sanitize_doc(document)


@router.post("/refunds/{refund_id}/verify")
async def verify_payment_refund(
    refund_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    refund_doc = await database.db.cashfree_refunds.find_one({"refund_id": refund_id, "firm_id": "NJ"})
    if not refund_doc:
        raise HTTPException(status_code=404, detail="Cashfree refund not found")
    try:
        response = await CashfreeClient().get_refund(refund_doc["order_id"], refund_id)
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    status = str(response.get("refund_status") or "").upper()
    await database.db.cashfree_refunds.update_one(
        {"id": refund_doc["id"]},
        {"$set": {"status": status or "PENDING", "raw_response": response, "updated_at": get_ist_now_isoformat()}},
    )
    if status == "SUCCESS":
        await _apply_successful_refund(refund_doc, response)
    return {"refund_id": refund_id, "status": status or "PENDING"}


@router.get("/public/{token}")
async def get_public_payment_request(token: str, request: Request):
    return _customer_safe_request(await _request_from_token(token))


@router.post("/public/{token}/session")
async def create_public_payment_session(token: str, request: Request):
    if not _origin_allowed(request):
        raise HTTPException(status_code=403, detail="Payment page origin is not approved")
    try:
        require_cashfree_enabled()
    except CashfreeAPIError as exc:
        _raise_cashfree(exc)
    request_doc = await _request_from_token(token)
    if request_doc.get("status") != "ACTIVE":
        raise HTTPException(status_code=409, detail=f"Payment request is {request_doc.get('status', 'unavailable').lower()}")
    invoice = await _nj_finalized_invoice(request_doc["invoice_id"])
    due = _money(invoice.get("balance_due"))
    amount = _money(request_doc.get("requested_amount"))
    if due <= 0.5:
        await database.db.cashfree_payment_requests.update_one(
            {"id": request_doc["id"]},
            {
                "$set": {
                    "status": "CANCELLED",
                    "cancel_reason": "Invoice already settled",
                    "updated_at": get_ist_now_isoformat(),
                },
                "$unset": {"active_invoice_slot": ""},
            },
        )
        raise HTTPException(status_code=409, detail="Invoice is already settled")
    if amount > due + 0.01:
        raise HTTPException(status_code=409, detail="Invoice balance changed; ask the shop for a new payment request")

    recent = await database.db.cashfree_payment_attempts.find({
        "request_id": request_doc["id"],
        "status": {"$in": ["CREATING", "ACTIVE"]},
    }).sort("created_at", -1).to_list(1)
    if recent:
        current = recent[0]
        if current.get("status") == "ACTIVE" and not _is_expired(current) and current.get("payment_session_id"):
            return _attempt_response(current)
        try:
            order = await CashfreeClient().get_order(current["order_id"])
            if order.get("payment_session_id") and str(order.get("order_status") or "").upper() == "ACTIVE":
                await database.db.cashfree_payment_attempts.update_one(
                    {"id": current["id"]},
                    {"$set": {
                        "status": "ACTIVE",
                        "payment_session_id": order["payment_session_id"],
                        "cf_order_id": order.get("cf_order_id"),
                        "updated_at": get_ist_now_isoformat(),
                    }},
                )
                return _attempt_response({**current, **order, "status": "ACTIVE"})
        except CashfreeAPIError:
            pass
        await database.db.cashfree_payment_attempts.update_one(
            {"id": current["id"]},
            {"$set": {"status": "FAILED", "updated_at": get_ist_now_isoformat()}, "$unset": {"active_slot": ""}},
        )

    attempt_id = str(uuid.uuid4())
    order_id = f"NJ-{request_doc['invoice_id'][:8]}-{uuid.uuid4().hex[:12]}"
    now = get_ist_now()
    expires_at = now + timedelta(minutes=max(5, Config.CASHFREE_ORDER_EXPIRY_MINUTES))
    return_url = f"{_public_url(token)}?returned=1"
    attempt = {
        "id": attempt_id,
        "request_id": request_doc["id"],
        "invoice_id": invoice["id"],
        "invoice_number": invoice.get("invoice_number"),
        "firm_id": "NJ",
        "order_id": order_id,
        "amount": amount,
        "currency": "INR",
        "status": "CREATING",
        "active_slot": request_doc["id"],
        "return_url": return_url,
        "expires_at": expires_at.isoformat(),
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
    }
    try:
        await database.db.cashfree_payment_attempts.insert_one(attempt)
    except DuplicateKeyError:
        winner = await database.db.cashfree_payment_attempts.find_one({
            "active_slot": request_doc["id"],
        })
        if winner and winner.get("payment_session_id"):
            return _attempt_response(winner)
        raise HTTPException(status_code=409, detail="Payment session is being prepared; try again")

    payload = {
        "order_id": order_id,
        "order_amount": amount,
        "order_currency": "INR",
        "customer_details": {
            "customer_id": str(request_doc["customer_id"])[:50],
            "customer_name": str(request_doc.get("customer_name") or "Customer")[:100],
            "customer_phone": request_doc["customer_phone"],
        },
        "order_meta": {
            "return_url": return_url,
            "notify_url": Config.CASHFREE_NOTIFY_URL,
            **({"payment_methods": Config.CASHFREE_PAYMENT_METHODS} if Config.CASHFREE_PAYMENT_METHODS else {}),
        },
        "order_note": f"Payment for {request_doc.get('invoice_number')}",
        "order_expiry_time": expires_at.isoformat(),
        "order_tags": {
            "firm_id": "NJ",
            "invoice_id": invoice["id"],
            "payment_request_id": request_doc["id"],
        },
    }
    try:
        order = await CashfreeClient().create_order(payload, idempotency_key=attempt_id)
    except CashfreeAPIError as exc:
        await database.db.cashfree_payment_attempts.update_one(
            {"id": attempt_id},
            {"$set": {"status": "FAILED", "error": str(exc), "updated_at": get_ist_now_isoformat()}, "$unset": {"active_slot": ""}},
        )
        _raise_cashfree(exc)
    await database.db.cashfree_payment_attempts.update_one(
        {"id": attempt_id},
        {"$set": {
            "status": "ACTIVE",
            "cf_order_id": order.get("cf_order_id"),
            "payment_session_id": order.get("payment_session_id"),
            "updated_at": get_ist_now_isoformat(),
        }},
    )
    return _attempt_response({**attempt, **order, "status": "ACTIVE"})


@router.post("/public/{token}/verify")
async def verify_public_payment(token: str, request: Request):
    if not _origin_allowed(request):
        raise HTTPException(status_code=403, detail="Payment page origin is not approved")
    request_doc = await _request_from_token(token)
    attempts = await database.db.cashfree_payment_attempts.find({
        "request_id": request_doc["id"],
    }).sort("created_at", -1).to_list(1)
    if not attempts:
        return _customer_safe_request(request_doc)
    await _verify_attempt(attempts[0])
    refreshed = await database.db.cashfree_payment_requests.find_one({"id": request_doc["id"]})
    return _customer_safe_request(refreshed or request_doc)


@router.post("/webhooks")
async def cashfree_webhook(request: Request):
    raw_body = await request.body()
    timestamp = request.headers.get("x-webhook-timestamp", "")
    signature = request.headers.get("x-webhook-signature", "")
    idempotency_key = request.headers.get("x-idempotency-key", "")
    if not verify_webhook_signature(raw_body, timestamp, signature):
        raise HTTPException(status_code=401, detail="Invalid Cashfree webhook signature")
    try:
        payload = __import__("json").loads(raw_body)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid Cashfree webhook payload") from exc

    event_id = webhook_event_hash(raw_body, timestamp, idempotency_key)
    now = get_ist_now_isoformat()
    event_doc = {
        "id": event_id,
        "event_type": payload.get("type"),
        "cashfree_idempotency_key": idempotency_key or None,
        "received_at": now,
        "processed": False,
        "processing": True,
        "processing_attempts": 1,
        "processing_started_at": now,
        "payload_sha256": hashlib.sha256(raw_body).hexdigest(),
    }
    try:
        await database.db.cashfree_webhook_events.insert_one(event_doc)
    except DuplicateKeyError:
        existing_event = await database.db.cashfree_webhook_events.find_one({"id": event_id})
        if existing_event and existing_event.get("processed"):
            return {"received": True, "duplicate": True}
        stale_before = (get_ist_now() - timedelta(minutes=5)).isoformat()
        claimed = await database.db.cashfree_webhook_events.find_one_and_update(
            {
                "id": event_id,
                "processed": False,
                "$or": [
                    {"processing": {"$ne": True}},
                    {"processing_started_at": {"$lt": stale_before}},
                ],
            },
            {
                "$inc": {"processing_attempts": 1},
                "$set": {
                    "processing": True,
                    "processing_started_at": get_ist_now_isoformat(),
                    "retried_at": get_ist_now_isoformat(),
                },
            },
            return_document=True,
        )
        if not claimed:
            raise HTTPException(status_code=409, detail="Cashfree webhook is already being processed")

    event_type = str(payload.get("type") or "").upper()
    data = payload.get("data") or {}
    try:
        if "AUTO_REFUND" in event_type:
            auto_refund = data.get("auto_refund") or {}
            order_id = str(auto_refund.get("order_id") or "")
            cf_payment_id = str(auto_refund.get("cf_payment_id") or "")
            refund_status = str(auto_refund.get("refund_status") or "").upper()
            attempt = None
            if order_id:
                attempt = await database.db.cashfree_payment_attempts.find_one({"order_id": order_id})
            if not attempt and cf_payment_id:
                attempt = await database.db.cashfree_payment_attempts.find_one({"cf_payment_id": cf_payment_id})
            if attempt and refund_status == "SUCCESS":
                await _flag_refund_review_required(
                    attempt,
                    auto_refund,
                    "Cashfree reported a successful automatic refund",
                )
        elif "REFUND" in event_type:
            refund = data.get("refund") or {}
            refund_id = str(refund.get("refund_id") or "")
            if refund_id:
                refund_doc = await database.db.cashfree_refunds.find_one({"refund_id": refund_id, "firm_id": "NJ"})
                if refund_doc:
                    try:
                        verified_refund = await CashfreeClient().get_refund(refund_doc["order_id"], refund_id)
                    except CashfreeAPIError as exc:
                        raise HTTPException(status_code=502, detail=str(exc)) from exc
                    refund_status = str(verified_refund.get("refund_status") or "").upper()
                    await database.db.cashfree_refunds.update_one(
                        {"id": refund_doc["id"]},
                        {"$set": {
                            "status": refund_status or "PENDING",
                            "raw_webhook": refund,
                            "raw_response": verified_refund,
                            "updated_at": get_ist_now_isoformat(),
                        }},
                    )
                    if refund_status == "SUCCESS":
                        await _apply_successful_refund(refund_doc, verified_refund)
                elif str(refund.get("refund_status") or "").upper() == "SUCCESS":
                    order_id = str(refund.get("order_id") or "")
                    cf_payment_id = str(refund.get("cf_payment_id") or "")
                    attempt = None
                    if order_id:
                        attempt = await database.db.cashfree_payment_attempts.find_one({"order_id": order_id})
                    if not attempt and cf_payment_id:
                        attempt = await database.db.cashfree_payment_attempts.find_one({"cf_payment_id": cf_payment_id})
                    if attempt:
                        await _flag_refund_review_required(
                            attempt,
                            refund,
                            "Cashfree Dashboard refund reported; reconcile invoice accounting",
                        )
        else:
            order_id = str((data.get("order") or {}).get("order_id") or "")
            if order_id:
                attempt = await database.db.cashfree_payment_attempts.find_one({"order_id": order_id})
                if attempt:
                    if "SUCCESS" in event_type:
                        await _verify_attempt(attempt)
                    elif "FAILED" in event_type or "USER_DROPPED" in event_type:
                        payment = data.get("payment") or {}
                        await database.db.cashfree_payment_attempts.update_one(
                            {
                                "id": attempt["id"],
                                "status": {"$nin": [
                                    _VERIFIED_ATTEMPT_STATUS,
                                    "POSTED",
                                    "REFUND_REVIEW_REQUIRED",
                                ]},
                            },
                            {"$set": {
                                "status": "FAILED" if "FAILED" in event_type else "USER_DROPPED",
                                "cf_payment_id": payment.get("cf_payment_id"),
                                "error_code": payment.get("payment_message"),
                                "updated_at": get_ist_now_isoformat(),
                            }, "$unset": {"active_slot": ""}},
                        )
        await database.db.cashfree_webhook_events.update_one(
            {"id": event_id},
            {"$set": {
                "processed": True,
                "processing": False,
                "processed_at": get_ist_now_isoformat(),
            }},
        )
    except Exception as exc:
        await database.db.cashfree_webhook_events.update_one(
            {"id": event_id},
            {"$set": {
                "processing": False,
                "error": str(exc)[:500],
                "failed_at": get_ist_now_isoformat(),
            }},
        )
        raise
    return {"received": True}
