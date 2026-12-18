"""Shared primitives for the billing router package.

Split out of ``app/routers/billing.py`` (pure move, no logic change) so the
domain modules (cashfree, stock, huid, advances, print) can share money
rounding, invoice-revision bookkeeping, stock-barcode reading and the asset
cache without importing each other in a cycle.

Every name here is re-exported by ``billing.py`` so existing imports like
``from app.routers.billing import _money`` keep working.
"""
import base64 as _b64_mod
import copy
import hashlib
import json
import os as _os
import re
import uuid
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Optional

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app import database
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.money_utils import money_round, to_decimal

# ── Module-level base64 image cache ─────────────────────────────────────────
# Images are read from disk and base64-encoded ONCE at first use, then served
# from memory. Prevents 622KB+ disk I/O + CPU encoding on every invoice request.
_ASSETS_DIR = _os.path.join(_os.path.dirname(__file__), "..", "templates", "invoices", "assets")
_ASSETS_DIR = _os.path.abspath(_ASSETS_DIR)
_IMAGE_CACHE: dict = {}

def _get_logo_b64(filename: str) -> str:
    """Return base64 data URI for an image, using module-level cache."""
    if filename in _IMAGE_CACHE:
        return _IMAGE_CACHE[filename]
    path = _os.path.join(_ASSETS_DIR, filename)
    if _os.path.exists(path):
        with open(path, "rb") as f:
            result = "data:image/png;base64," + _b64_mod.b64encode(f.read()).decode()
        _IMAGE_CACHE[filename] = result
        return result
    _IMAGE_CACHE[filename] = ""  # cache misses too so we don't retry disk on every req
    return ""


class InvoicePaymentDueDateUpdate(BaseModel):
    """Set the promised payment date on a finalized invoice (no money changes)."""
    expected_updated_at: str = Field(..., min_length=1)
    payment_due_date: Optional[str] = Field(None, description="ISO date YYYY-MM-DD, or null to clear")


def _money(value, field: str, *, minimum: float = 0.0) -> float:
    """Validate one money-ish input and return it as a plain float.

    Parsing goes through Decimal(str(x)) so the value the user typed is the
    value we get — float('185118.72164') style binary drift can never enter
    the pipeline at the door (Issue 4).
    """
    try:
        amount = Decimal(str(value or 0))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"{field} must be a valid amount") from exc
    if not amount.is_finite() or amount < Decimal(str(minimum)):
        raise HTTPException(status_code=422, detail=f"{field} must be finite and at least {minimum}")
    return float(amount)


def _round_money(value: float) -> float:
    """Single rounding rule for every rupee amount: Decimal HALF-UP to paise.

    Replaces Python's round() (banker's rounding: round(2.675, 2) == 2.67)
    that produced float dust like INV/0044's 185118.72164.
    """
    return float(money_round(value))


def _round_money_3(value: float) -> float:
    """Decimal HALF-UP to 3dp — for gram weights stored alongside money."""
    return float(to_decimal(value).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))


def _round_half_up(value: float) -> float:
    """Round the invoice grand total to the WHOLE rupee, half-up, via Decimal.

    The old float version (math.floor(value + 0.5)) mis-rounded at .5 edges
    because value + 0.5 is itself a wobbly float (0.5 + 4.85 == 5.35 is fine,
    but 0.5 + 2.675 arrives as 3.1749999...). Decimal(str(x)) removes the wobble.
    """
    amount = to_decimal(value)
    if amount < 0:
        raise HTTPException(status_code=422, detail="Invoice total cannot be negative")
    return float(amount.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


async def _insert_invoice_revision_in_session(
    *,
    operation: str,
    invoice_id: str,
    invoice_number: Optional[str],
    firm_id: str,
    before: dict,
    after: dict,
    current_user: dict,
    session,
    idempotency_key: Optional[str] = None,
    request_fingerprint: Optional[str] = None,
    related_invoice_id: Optional[str] = None,
) -> None:
    def snapshot(document: dict) -> dict:
        result = copy.deepcopy(document)
        result.pop("_id", None)
        return result

    revision = {
        "id": str(uuid.uuid4()),
        "invoice_id": invoice_id,
        "invoice_number": invoice_number,
        "firm_id": firm_id,
        "operation": operation,
        "before": snapshot(before),
        "after": snapshot(after),
        "related_invoice_id": related_invoice_id,
        "created_at": get_ist_now_isoformat(),
        "created_by": str(current_user.get("id", current_user.get("_id", ""))),
        "created_by_username": current_user.get("username", ""),
    }
    if idempotency_key:
        revision["idempotency_key"] = idempotency_key
    if request_fingerprint:
        revision["request_fingerprint"] = request_fingerprint
    await database.db.invoice_revisions.insert_one(revision, session=session)


def _invoice_operation_fingerprint(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def _find_invoice_revision_replay_in_session(
    *,
    idempotency_key: str,
    operation: str,
    invoice_id: str,
    request_fingerprint: str,
    session,
) -> Optional[dict]:
    revision = await database.db.invoice_revisions.find_one(
        {"idempotency_key": idempotency_key},
        session=session,
    )
    if not revision:
        return None
    if revision.get("operation") != operation or revision.get("invoice_id") != invoice_id:
        raise HTTPException(status_code=409, detail="This idempotency key was already used for another invoice operation")
    if revision.get("request_fingerprint") != request_fingerprint:
        raise HTTPException(status_code=409, detail="This idempotency key was already used with different invoice details")
    return revision


def _weight_change_fingerprint(invoice: dict) -> str:
    """Bind the request to the exact billed weights it was raised for."""
    fields = (
        "firm_id", "items", "subtotal", "discount_percent", "discount_amount",
        "tax_details", "grand_total", "round_off", "payments", "advance_amount",
        "udhar_amount", "balance_due", "customer_id", "customer_name",
    )
    return _invoice_operation_fingerprint({field: invoice.get(field) for field in fields})


_VALID_INVOICE_FIRMS = {"NJ", "IE1"}


def _invoice_stock_barcodes(items: list[dict]) -> list[str]:
    """Read tracked barcodes from invoice items. Pure lookup — no validation.

    This used to call _validate_invoice_stock_lines as a hidden side effect,
    which bricked corrections and splits of every invoice finalized before the
    Jul-2026 stock hardening: their stored items legitimately carry
    is_unstock=False with no barcode, so reading old items raised 422
    ("must be explicitly marked off-book or include a stock tag").

    Callers that accept NEW user-supplied items must validate explicitly with
    _validate_invoice_stock_lines first (draft create, invoice update,
    correction, and finalization all already do).
    """
    barcodes = []
    seen = set()
    for item in items:
        if item.get("is_unstock", False) or not item.get("barcode"):
            continue
        barcode = str(item["barcode"]).strip()
        if not barcode:
            continue
        if barcode in seen:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {barcode} appears more than once on this invoice",
            )
        seen.add(barcode)
        barcodes.append(barcode)
    return barcodes


def _normalized_purity(value) -> str:
    normalized = re.sub(r"[^A-Z0-9]", "", str(value or "").upper())
    return normalized.replace("KT", "K")
