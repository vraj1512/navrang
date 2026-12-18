"""
Billing & POS Router
Uses UUID string IDs consistent with the rest of the codebase.
Customer search on /billing/customer-search to avoid route conflict with customers router.
"""
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from fastapi.responses import Response, HTMLResponse
from typing import List, Optional
import re
import logging
import os
import math
import copy
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import uuid
import hashlib
import json

from pydantic import BaseModel, Field

from app import database
from app.dependencies import (
    get_current_user,
    require_billing_create,
    require_billing_finalize,
    require_billing_manage_estimates,
    require_billing_view,
    require_role,
    require_admin_or_staff,
    require_admin,
    request_firm,
    verify_firm_access,
)
from app.models.user import UserRole
from app.permissions import user_has_permission
from app.models.billing import (
    FinalizedInvoiceCorrection,
    FinalizedInvoicePaymentAppend,
    FinalizedInvoiceSplit,
    InvoiceCreate,
    Invoice,
    InvoiceStatus,
)
from app.utils.datetime_utils import get_ist_now_isoformat
from app.utils.invoice_pii import identity_numbers_for_pdf
from app.utils.money_utils import calculate_making_weight, money_round, to_decimal
from app.utils.stock_purity import huid_touch_for_stock
from app.routers.customer_household import _udhar_total

# ── Module-level base64 image cache ─────────────────────────────────────────
# Images are read from disk and base64-encoded ONCE at first use, then served
# from memory. Prevents 622KB+ disk I/O + CPU encoding on every invoice request.
import os as _os
import base64 as _b64_mod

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


class LocationCreate(BaseModel):
    city: str = Field(..., min_length=1, max_length=100)
    pincode: str = Field(..., min_length=1, max_length=10)
    village: str = Field(default="", max_length=100)
    district: str = Field(default="", max_length=100)
    state: str = Field(default="Gujarat", max_length=100)
    taluk: str = Field(default="", max_length=100)

router = APIRouter(tags=["Billing & POS"])


def _invoice_search_weight(raw: str) -> Optional[float]:
    """Parse a search term that consists only of a gram weight."""
    match = re.fullmatch(
        r"\s*(?P<weight>(?:\d+(?:\.\d*)?|\.\d+))\s*(?:g|gm|gms|gram|grams)?\s*",
        raw,
        flags=re.IGNORECASE,
    )
    if not match:
        return None
    try:
        weight = float(match.group("weight"))
    except (TypeError, ValueError, OverflowError):
        return None
    return weight if math.isfinite(weight) else None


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


def _validate_invoice_stock_lines(items: list[dict]) -> None:
    """Reject tracked stock lines that cannot be safely claimed and valued."""
    for index, item in enumerate(items or [], start=1):
        if not isinstance(item, dict):
            continue
        barcode = str(item.get("barcode") or "").strip()
        item_id = str(item.get("item_id") or "").strip()
        has_stock_identity = bool(barcode or item_id)
        if item.get("is_unstock") and has_stock_identity:
            raise HTTPException(
                status_code=422,
                detail=f"Invoice item {index} has a stock tag and cannot be marked off-book",
            )
        if not item.get("is_unstock") and not has_stock_identity:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Invoice item {index} must be explicitly marked off-book "
                    "or include a stock tag"
                ),
            )
        if item_id and not barcode:
            raise HTTPException(
                status_code=422,
                detail=f"Invoice item {index} has a stock identity but no claimable barcode",
            )
        if barcode:
            try:
                net_weight = float(item.get("net_weight") or 0)
                metal_rate = float(item.get("metal_rate") or 0)
            except (TypeError, ValueError, OverflowError) as exc:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} has invalid stock weight or gold rate",
                ) from exc
            if not math.isfinite(net_weight) or net_weight <= 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} must have positive net weight",
                )
            if not math.isfinite(metal_rate) or metal_rate <= 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} must have a positive gold rate",
                )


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


def _invoice_firm_filter(firm_id: str) -> dict:
    """Strict invoice visibility: IE1 never includes NJ, while NJ includes legacy rows."""
    if firm_id == "IE1":
        return {"firm_id": "IE1"}
    return {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


def _session_firm(firm_id: Optional[str], request: Request) -> str:
    """Which firm's invoices this request is allowed to see.

    The session decides, not the query string. ?firm_id defaulted to "NJ", so an
    IE1 session that omitted it was shown NJ's invoices (127 of them, live). The
    firm token always wins, so a stale ?firm_id=NJ cannot widen the view either.
    Asking for ?firm_id=IE1 without a firm token still raises 403.
    """
    firm_id = verify_firm_access(firm_id or "NJ", request)
    return "IE1" if request_firm(request) == "IE1" else firm_id


def _infer_invoice_tax_mode(invoice: dict) -> str:
    if (invoice.get("firm_id") or "NJ") == "IE1":
        return "none"
    tax = invoice.get("tax_details") or {}
    if _money(tax.get("igst_percent", 0), "IGST percent") > 0 or _money(
        tax.get("igst_amount", 0), "IGST amount"
    ) > 0:
        return "igst"
    if any(
        _money(tax.get(field, 0), field.replace("_", " ")) > 0
        for field in ("cgst_percent", "cgst_amount", "sgst_percent", "sgst_amount")
    ):
        return "cgst_sgst"
    return "none"


def _making_billable_weight(weight: float) -> float:
    """Use the same Decimal-backed making rule as POS and order calculations."""
    return float(calculate_making_weight(str(weight)))


def _split_rate_metal_value(item: dict, index: int, net_weight: float, metal_rate: float) -> Optional[float]:
    splits = item.get("rate_splits") or []
    if not splits:
        return None
    if not isinstance(splits, list) or len(splits) < 2:
        raise HTTPException(status_code=422, detail=f"Invoice item {index} split rate requires at least two portions")
    normalized = []
    for part_index, part in enumerate(splits, start=1):
        if not isinstance(part, dict):
            raise HTTPException(status_code=422, detail=f"Invoice item {index} rate portion {part_index} must be an object")
        weight = _money(part.get("weight"), f"Item {index} rate portion {part_index} weight")
        rate = _money(part.get("rate"), f"Item {index} rate portion {part_index} rate")
        if weight <= 0 or rate <= 0:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} rate portions need positive weight and rate")
        normalized.append({"weight": weight, "rate": rate})
    total_weight = sum(part["weight"] for part in normalized)
    if abs(total_weight - net_weight) > 0.001:
        raise HTTPException(status_code=422, detail=f"Invoice item {index} split weights must equal net weight")
    metal_value = sum(part["weight"] * part["rate"] for part in normalized)
    weighted_rate = metal_value / total_weight
    if abs(weighted_rate - metal_rate) > 0.011:
        raise HTTPException(status_code=422, detail=f"Invoice item {index} metal rate must equal its weighted split rate")
    item["rate_splits"] = normalized
    return metal_value


def _validate_invoice_rate_splits(items: list[dict]) -> None:
    for index, raw in enumerate(items, start=1):
        if not isinstance(raw, dict) or not raw.get("rate_splits"):
            continue
        net_weight = _money(raw.get("net_weight"), f"Item {index} net weight")
        metal_rate = _money(raw.get("metal_rate"), f"Item {index} metal rate")
        exact_value = _split_rate_metal_value(raw, index, net_weight, metal_rate)
        stored_value = _money(raw.get("metal_value"), f"Item {index} metal value")
        if exact_value is not None and abs(stored_value - exact_value) > 0.01:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} metal value must equal its split portions")


def _recalculate_invoice_money(
    items: list[dict],
    *,
    firm_id: str,
    tax_mode: str,
    discount_percent: Optional[float],
    discount_amount: float,
    old_gold_exchange: Optional[dict] = None,
    udhar_amount: float = 0.0,
) -> dict:
    """Rebuild every line and invoice total from the same inputs used by POS."""
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    if firm_id == "IE1":
        tax_mode = "none"
    if tax_mode not in {"none", "cgst_sgst", "igst"}:
        raise HTTPException(status_code=422, detail="Tax mode must be none, cgst_sgst, or igst")
    if not items:
        raise HTTPException(status_code=422, detail="A finalized invoice must contain at least one item")

    rebuilt_items: list[dict] = []
    subtotal = 0.0
    gross = 0.0
    cgst_total = 0.0
    sgst_total = 0.0
    igst_total = 0.0
    for index, raw in enumerate(items, start=1):
        if not isinstance(raw, dict):
            raise HTTPException(status_code=422, detail=f"Invoice item {index} must be an object")
        item = copy.deepcopy(raw)
        description = str(item.get("description") or "").strip()
        if not description:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} needs a description")
        gross_weight = _money(item.get("gross_weight"), f"Item {index} gross weight")
        less_weight = _money(item.get("less_weight"), f"Item {index} less weight")
        requested_net = _money(item.get("net_weight"), f"Item {index} net weight")
        computed_net = max(0.0, gross_weight - less_weight)
        net_weight = requested_net if requested_net > 0 else computed_net
        if computed_net > 0 and abs(net_weight - computed_net) > 0.005:
            raise HTTPException(
                status_code=422,
                detail=f"Invoice item {index} net weight does not equal gross weight minus less weight",
            )
        if net_weight <= 0:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} must have positive net weight")
        rate = _money(item.get("metal_rate"), f"Item {index} metal rate")
        if rate <= 0:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} must have a positive metal rate")
        split_metal_value = _split_rate_metal_value(item, index, net_weight, rate)
        metal_value = split_metal_value if split_metal_value is not None else net_weight * rate

        ghat_type = item.get("ghat_type") or None
        ghat_value = _money(item.get("ghat_value"), f"Item {index} ghat")
        if not ghat_type and ghat_value <= 0 and _money(
            item.get("ghat_amount"), f"Item {index} legacy ghat"
        ) > 0:
            ghat_type = "amount"
            ghat_value = _money(item.get("ghat_amount"), f"Item {index} legacy ghat")
        if ghat_type == "weight":
            ghat_amount = ghat_value * rate
        elif ghat_type == "amount":
            ghat_amount = ghat_value
        elif ghat_type in (None, ""):
            ghat_type = None
            ghat_value = 0.0
            ghat_amount = 0.0
        else:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} has an invalid ghat type")

        making_type = item.get("making_charge_type") or "Fixed"
        making_rate_source = item.get("making_charge_rate")
        legacy_making_amount = _money(
            item.get("making_charge_amount", 0),
            f"Item {index} legacy making charge",
        )
        if making_type == "Fixed" and (
            making_rate_source in (None, "")
            or (_money(making_rate_source, f"Item {index} making charge") == 0 and legacy_making_amount > 0)
        ):
            making_rate_source = legacy_making_amount
        making_rate = _money(making_rate_source, f"Item {index} making charge")
        if making_type == "/g":
            making_amount = _making_billable_weight(net_weight) * making_rate
        elif making_type == "%":
            making_amount = metal_value * making_rate / 100.0
        elif making_type == "Fixed":
            making_amount = making_rate
        else:
            raise HTTPException(status_code=422, detail=f"Invoice item {index} has an invalid making type")

        addons = item.get("addons") or []
        if not isinstance(addons, list):
            raise HTTPException(status_code=422, detail=f"Invoice item {index} addons must be a list")
        normalized_addons = []
        for addon_index, raw_addon in enumerate(addons, start=1):
            if not isinstance(raw_addon, dict):
                raise HTTPException(
                    status_code=422,
                    detail=f"Invoice item {index} addon {addon_index} must be an object",
                )
            addon = copy.deepcopy(raw_addon)
            addon["addon_type"] = str(addon.get("addon_type") or "Other")[:100]
            addon["label"] = str(addon.get("label") or addon["addon_type"])[:100]
            addon["quantity"] = max(0, int(addon.get("quantity") or 0))
            addon["weight"] = _round_money(_money(addon.get("weight"), "Addon weight"))
            addon["rate"] = _round_money(_money(addon.get("rate"), "Addon rate"))
            addon["amount"] = _round_money(_money(addon.get("amount"), "Addon amount"))
            if addon.get("percent") is not None:
                addon["percent"] = _round_money(_money(addon.get("percent"), "Addon percent"))
            else:
                addon.pop("percent", None)
            normalized_addons.append(addon)
        if normalized_addons:
            addons_total = sum(addon["amount"] for addon in normalized_addons)
        else:
            addons_total = _money(
                item.get("addons_total", item.get("stone_charge", 0)),
                f"Item {index} addon total",
            )
        other_charges = _money(item.get("other_charges"), f"Item {index} other charges")
        before_tax = metal_value + ghat_amount + making_amount + addons_total + other_charges
        cgst = before_tax * 0.015 if tax_mode == "cgst_sgst" else 0.0
        sgst = before_tax * 0.015 if tax_mode == "cgst_sgst" else 0.0
        igst = before_tax * 0.03 if tax_mode == "igst" else 0.0
        line_total = before_tax + cgst + sgst + igst

        item.update({
            "description": description,
            "gross_weight": _round_money_3(gross_weight),
            "less_weight": _round_money_3(less_weight),
            "net_weight": _round_money_3(net_weight),
            "metal_rate": _round_money(rate),
            "metal_value": _round_money(metal_value),
            "ghat_type": ghat_type,
            "ghat_value": _round_money_3(ghat_value) if ghat_type == "weight" else _round_money(ghat_value),
            "ghat_amount": _round_money(ghat_amount),
            "making_charge_type": making_type,
            "making_charge_rate": _round_money(making_rate),
            "making_charge_amount": _round_money(making_amount),
            "addons": normalized_addons,
            "addons_total": _round_money(addons_total),
            "stone_charge": _round_money(addons_total),
            "other_charges": _round_money(other_charges),
            "cgst_amount": _round_money(cgst),
            "sgst_amount": _round_money(sgst),
            "igst_amount": _round_money(igst),
            "total_value_before_tax": _round_money(before_tax),
            "total_value": _round_money(line_total),
        })
        rebuilt_items.append(item)
        subtotal += item["total_value_before_tax"]
        gross += item["total_value"]
        cgst_total += item["cgst_amount"]
        sgst_total += item["sgst_amount"]
        igst_total += item["igst_amount"]

    pct = None if discount_percent in (None, "") else _money(discount_percent, "Discount percent")
    if pct is not None and pct > 100:
        raise HTTPException(status_code=422, detail="Discount percent cannot exceed 100")
    fixed_discount = _money(discount_amount, "Discount amount")
    discount = gross * pct / 100.0 if pct is not None else fixed_discount
    if discount > gross + 0.005:
        raise HTTPException(status_code=422, detail="Discount cannot exceed the invoice value")
    exchange_value = 0.0
    if isinstance(old_gold_exchange, dict):
        exchange_value = _money(old_gold_exchange.get("exchange_value"), "Old gold exchange")
    remaining_before_exchange = gross - discount
    if exchange_value > remaining_before_exchange + 0.005:
        raise HTTPException(status_code=422, detail="Old-gold exchange cannot exceed the invoice value after discount")
    after_adjustments = max(0.0, remaining_before_exchange - exchange_value)
    grand_total = _round_half_up(after_adjustments + udhar_amount)
    round_off = grand_total - after_adjustments - udhar_amount
    return {
        "items": rebuilt_items,
        "subtotal": _round_money(subtotal),
        "discount_percent": pct,
        "discount_amount": _round_money(discount),
        "tax_details": {
            "cgst_percent": 1.5 if tax_mode == "cgst_sgst" else 0.0,
            "cgst_amount": _round_money(cgst_total),
            "sgst_percent": 1.5 if tax_mode == "cgst_sgst" else 0.0,
            "sgst_amount": _round_money(sgst_total),
            "igst_percent": 3.0 if tax_mode == "igst" else 0.0,
            "igst_amount": _round_money(igst_total),
            "total_tax": _round_money(cgst_total + sgst_total + igst_total),
        },
        "grand_total": _round_money(grand_total),
        "round_off": _round_money(round_off),
        "udhar_amount": _round_money(udhar_amount),
        "tax_mode": tax_mode,
    }


def _financial_item_signature(item: dict) -> tuple:
    addons = tuple(
        (
            addon.get("addon_type"), addon.get("label"), addon.get("quantity"),
            addon.get("weight"), addon.get("rate"), addon.get("amount"),
        )
        for addon in (item.get("addons") or [])
    )
    return (
        item.get("barcode"), item.get("item_id"), bool(item.get("is_unstock")),
        item.get("qty"), item.get("gross_weight"), item.get("less_weight"),
        item.get("net_weight"), item.get("purity"), item.get("metal_rate"),
        item.get("making_charge_type"), item.get("making_charge_rate"),
        item.get("making_charge_amount"), item.get("ghat_type"), item.get("ghat_value"),
        item.get("ghat_amount"), addons, item.get("addons_total"),
        item.get("stone_charge"), item.get("other_charges"),
        item.get("cgst_amount"), item.get("sgst_amount"), item.get("igst_amount"),
        item.get("total_value_before_tax"), item.get("total_value"),
    )


def _finalized_item_non_media_changed(existing: list[dict], proposed: list[dict]) -> bool:
    """Only invoice photos, HUID compliance metadata, and is_unstock flag may use the generic route."""
    if len(existing or []) != len(proposed or []):
        return True

    allowed_fields = {"item_image", "item_images", "huid", "huid_exempt", "is_unstock"}

    def protected_view(item: dict) -> dict:
        result = copy.deepcopy(item)
        for field in allowed_fields:
            result.pop(field, None)
        return result

    return any(
        protected_view(old) != protected_view(new)
        for old, new in zip(existing or [], proposed or [])
    )


async def _upsert_customer_from_invoice(inv: dict) -> Optional[str]:
    """
    Create or update a customer record from invoice fields.
    Returns the customer_id (str) or None if no customer data present.

    When a phone-number match is found we update only non-identity fields
    (address, city, state, etc.) and NEVER overwrite the existing name.
    This prevents family members sharing one phone from silently replacing
    each other's names in the customer directory.
    When no match is found we create a new record.
    """
    import uuid as _uuid
    # Use WhatsApp as canonical contact, fall back to customer_phone if absent.
    # Store None (not "") so the partial unique index (covers only non-empty strings)
    # is never triggered for phone-less customers — prevents DuplicateKeyError when
    # multiple customers are created without any phone number.
    raw_contact = (
        (inv.get("customer_whatsapp") or "").strip()
        or (inv.get("customer_phone") or "").strip()
    )
    contact: Optional[str] = raw_contact if raw_contact else None
    name = (inv.get("customer_name") or "").strip()
    if not contact and not name:
        return None

    # Sync non-empty profile fields represented by the invoice payload. Blank POS
    # fields must not erase established shared-customer/KYC data; name stays identity.
    profile_fields = {
        "customer_prefix": ("prefix", None),
        "customer_birthday": ("birthday", None),
        "customer_anniversary": ("anniversary", None),
        "customer_address": ("address", ""),
        "customer_city": ("city", ""),
        "customer_state": ("state", ""),
        "customer_village": ("village", ""),
        "customer_pincode": ("pincode", ""),
        "customer_gstin": ("gstin", None),
        "customer_business_name": ("business_name", None),
        "customer_community": ("community", None),
        "customer_aadhar": ("aadhar", None),
        "customer_pan": ("pan", None),
        "customer_father_name": ("father_name", None),
    }
    update_fields = {
        customer_field: (inv.get(invoice_field) or empty_value)
        for invoice_field, (customer_field, empty_value) in profile_fields.items()
        if invoice_field in inv
    }

    # A selected customer ID is authoritative. Phone numbers can be shared by
    # family members and must never relink a corrected invoice to another row.
    selected_customer_id = str(inv.get("customer_id") or "").strip()
    search = (
        {"id": selected_customer_id, "deleted_at": None}
        if selected_customer_id
        else ({"contact": contact, "deleted_at": None} if contact else {"name": name, "deleted_at": None})
    )
    existing = await database.db.customers.find_one(search)
    if existing:
        safe_update = {k: v for k, v in update_fields.items() if v not in (None, "")}
        # Contact is identity: update it only when it genuinely changed. If the new
        # number collides with another customer, swallow the duplicate-key error so
        # the invoice save succeeds and the existing linked customer stays unchanged.
        existing_contact = (existing.get("contact") or "").strip()
        if contact and contact != existing_contact:
            safe_update["contact"] = contact
        if safe_update:
            try:
                await database.db.customers.update_one({"_id": existing["_id"]}, {"$set": safe_update})
            except Exception as _upsert_err:
                from pymongo.errors import DuplicateKeyError as _DupKeyError
                if not isinstance(_upsert_err, _DupKeyError):
                    raise
                # Revert contact in memory so callers see the still-linked customer.
                safe_update.pop("contact", None)
        return selected_customer_id or str(existing.get("id") or existing.get("_id", ""))
    if selected_customer_id:
        # Keep the invoice and any allocated advance tied to the submitted ID.
        # A deleted/missing directory row can be repaired separately without
        # silently creating a different customer identity after the transaction.
        return selected_customer_id
    else:
        new_doc = {
            "id": str(_uuid.uuid4()),
            "name": name,
            "father_name": inv.get("customer_father_name") or "",
            "contact": contact,      # None when no WhatsApp — safely excluded from unique index
            "aadhar": inv.get("customer_aadhar") or "",
            "pan": inv.get("customer_pan") or "",
            "prefix": inv.get("customer_prefix") or "",
            "birthday": inv.get("customer_birthday") or None,
            "anniversary": inv.get("customer_anniversary") or None,
            "deleted_at": None,
            "created_at": get_ist_now_isoformat(),
            **update_fields,
        }
        try:
            await database.db.customers.insert_one(new_doc)
            return new_doc["id"]
        except Exception as _insert_err:
            from pymongo.errors import DuplicateKeyError as _DupKeyError
            if not isinstance(_insert_err, _DupKeyError):
                raise
            # Race: another request created the customer with this contact between
            # our find and insert. Return the existing customer instead of failing.
            race_existing = await database.db.customers.find_one(
                {"contact": contact, "deleted_at": None} if contact else {"name": name, "deleted_at": None}
            )
            if race_existing:
                return str(race_existing.get("id") or race_existing.get("_id", ""))
            raise


from app.utils.doc_utils import sanitize_doc
from app.utils.audit import create_audit_log


# ── Today Stats (for pipeline navigation bar) ────────────────────────────────

@router.get("/billing/today-stats")
async def get_today_stats(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(get_current_user)
):
    """Get today's billing summary for pipeline bar"""
    from app.utils.datetime_utils import get_ist_now as _get_ist
    today_start = _get_ist().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

    firm_id = verify_firm_access(firm_id or "NJ", request)
    if firm_id == "IE1":
        firm_filter = _invoice_firm_filter("IE1")
    else:
        firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}

    pipeline_result = await database.db.invoices.aggregate([
        {"$match": {
            "created_at": {"$gte": today_start},
            "status": {"$ne": "Cancelled"},
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                firm_filter,
            ],
        }},
        {"$group": {
            "_id": None,
            "total_amount": {"$sum": "$grand_total"},
            "invoice_count": {"$sum": 1},
            "finalized_count": {"$sum": {"$cond": [{"$eq": ["$status", "Finalized"]}, 1, 0]}},
        }}
    ]).to_list(1)

    stats = pipeline_result[0] if pipeline_result else {"total_amount": 0, "invoice_count": 0, "finalized_count": 0}
    if firm_id == "IE1":
        estimate_count = await database.db.invoices.count_documents({"status": "Estimate", "firm_id": "IE1"})
        draft_count = await database.db.invoices.count_documents({"status": "Draft", "firm_id": "IE1"})
        total_invoices = await database.db.invoices.count_documents({"status": {"$ne": "Cancelled"}, "firm_id": "IE1"})
    else:
        _nj_or = [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]
        estimate_count = await database.db.invoices.count_documents({"status": "Estimate", "$or": _nj_or})
        draft_count = await database.db.invoices.count_documents({"status": "Draft", "$or": _nj_or})
        total_invoices = await database.db.invoices.count_documents({"status": {"$ne": "Cancelled"}, "$or": _nj_or})

    return {
        "today_amount": stats.get("total_amount", 0),
        "today_count": stats.get("invoice_count", 0),
        "today_finalized": stats.get("finalized_count", 0),
        "pending_estimates": estimate_count,
        "pending_drafts": draft_count,
        "total_invoices": total_invoices,
    }


# ── Customer Mini 360 (quick POS context) ────────────────────────────────────

@router.get("/billing/customer-mini360/{customer_id}")
async def get_customer_mini360(
    customer_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(get_current_user)
):
    """Quick customer context for POS — last purchase, advance balance"""
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        return {"found": False}

    firm_id = firm_id or "NJ"
    if firm_id == "IE1":
        inv_firm_filter = _invoice_firm_filter("IE1")
    else:
        _nj_or = [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]
        inv_firm_filter = {"$or": _nj_or}

    recent_invoices = []
    async for inv in database.db.invoices.find(
        {"customer_id": customer_id, "status": "Finalized", **inv_firm_filter}
    ).sort("created_at", -1).limit(3):
        recent_invoices.append({
            "invoice_number": inv.get("invoice_number", ""),
            "grand_total": inv.get("grand_total", 0),
            "created_at": inv.get("created_at", ""),
            "items_count": len(inv.get("items", [])),
        })

    total_pipeline = await database.db.invoices.aggregate([
        {"$match": {"customer_id": customer_id, "status": "Finalized", **inv_firm_filter}},
        {"$group": {"_id": None, "total": {"$sum": "$grand_total"}, "count": {"$sum": 1}}}
    ]).to_list(1)
    total_purchases = total_pipeline[0] if total_pipeline else {"total": 0, "count": 0}

    advance_balance = 0
    # Deliberately firm-agnostic (owner decision 2026-09-29): advances are usable
    # across firms, so the "advance available" figure the POS shows must include
    # the customer's advances from every firm. This matches CustomersPage and the
    # now firm-agnostic finalize allocation. Invoices above stay strictly
    # firm-scoped.
    async for adv in database.db.advances.find(
        {"customer_id": customer_id, "status": "Active"}
    ):
        advance_balance += adv.get("remaining_amount", adv.get("amount", 0))

    return {
        "found": True,
        "customer_name": customer.get("name", ""),
        "total_purchases": total_purchases.get("total", 0),
        "purchase_count": total_purchases.get("count", 0),
        "advance_balance": advance_balance,
        "udhar_balance": await _udhar_total([customer_id], firm_id),
        "recent_invoices": recent_invoices,
    }


# ── Location Auto-complete (PIN code → city/district/state) ───────────────────

@router.get("/billing/pincode/{pincode}")
async def lookup_pincode(
    pincode: str,
    current_user: dict = Depends(get_current_user)
):
    """Lookup PIN code — first check our DB cache, then India Post API, cache result"""
    import httpx

    if not pincode or len(pincode) != 6 or not pincode.isdigit():
        raise HTTPException(status_code=400, detail="Invalid PIN code — must be 6 digits")

    # 1. Check our cache first
    cached = await database.db.locations.find({"pincode": pincode}).to_list(50)
    if cached:
        return [{
            "pincode": doc.get("pincode", ""),
            "city": doc.get("city", ""),
            "village": doc.get("village", ""),
            "district": doc.get("district", ""),
            "state": doc.get("state", ""),
            "taluk": doc.get("taluk", ""),
        } for doc in cached]

    # 2. Fetch from India Post API
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"https://api.postalpincode.in/pincode/{pincode}")
            data = resp.json()

        if not data or data[0].get("Status") != "Success":
            return []

        results = []
        for po in data[0].get("PostOffice", []):
            loc = {
                "pincode": pincode,
                "city": po.get("Block", po.get("Division", "")),
                "village": po.get("Name", ""),
                "district": po.get("District", ""),
                "state": po.get("State", ""),
                "taluk": po.get("Taluk", ""),
            }
            results.append(loc)
            # Cache in DB for future lookups
            await database.db.locations.update_one(
                {"pincode": pincode, "village": loc["village"]},
                {"$set": loc},
                upsert=True
            )
        return results
    except Exception as e:
        logging.warning(f"PIN code lookup failed for {pincode}: {e}")
        return []


@router.get("/billing/locations")
async def get_saved_locations(
    q: str = Query("", description="Search locations by city, village, or pincode"),
    current_user: dict = Depends(get_current_user)
):
    """Search saved locations from our DB cache"""
    query = {}
    if q:
        safe_q = re.escape(q.strip())
        # If query looks like a PIN code, search by pincode
        if q.strip().isdigit() and len(q.strip()) >= 3:
            query["pincode"] = {"$regex": f"^{safe_q}"}
        else:
            query["$or"] = [
                {"city": {"$regex": safe_q, "$options": "i"}},
                {"village": {"$regex": safe_q, "$options": "i"}},
                {"district": {"$regex": safe_q, "$options": "i"}},
            ]
    cursor = database.db.locations.find(query).sort("city", 1).limit(20)
    results = []
    async for doc in cursor:
        results.append({
            "pincode": doc.get("pincode", ""),
            "city": doc.get("city", ""),
            "village": doc.get("village", ""),
            "district": doc.get("district", ""),
            "state": doc.get("state", ""),
            "taluk": doc.get("taluk", ""),
        })
    return results


@router.post("/billing/locations")
async def save_location(
    location: LocationCreate,
    current_user: dict = Depends(require_admin_or_staff)
):
    """Save a new city/village/pincode for future auto-complete"""
    await database.db.locations.update_one(
        {"city": location.city, "pincode": location.pincode},
        {"$set": {
            "city": location.city,
            "village": location.village,
            "district": location.district,
            "pincode": location.pincode,
            "state": location.state,
            "taluk": location.taluk,
        }},
        upsert=True
    )
    return {"message": f"Location saved: {location.city} - {location.pincode}"}


# ── Customer Search (for POS lookup) ─────────────────────────────────────────
# Path is /billing/customer-search to avoid conflict with
# customers router's GET /customers/{customer_id} which would capture "search"

def _customer_search_query(raw: str) -> dict:
    """Every word must match the name or phone, in any order.

    "Vijay Gohel" must find "Vijaykumar Gohel" and "Gohel Vijay". A phone
    token also matches when the stored number has spaces, dashes or +91.
    """
    tokens = [token for token in str(raw or "").strip().split() if token][:8]
    if not tokens:
        return {"deleted_at": None, "id": "__no_customer_search__"}
    clauses = []
    for token in tokens:
        digits = re.sub(r"\D", "", token)
        contact_regex = (
            r"\D*".join(re.escape(ch) for ch in digits)
            if len(digits) >= 3
            else re.escape(token)
        )
        clauses.append({"$or": [
            {"name": {"$regex": re.escape(token), "$options": "i"}},
            {"contact": {"$regex": contact_regex, "$options": "i"}},
        ]})
    return {"deleted_at": None, "$and": clauses}


@router.get("/billing/customer-search")
async def search_customers_for_billing(
    q: str = Query(..., min_length=2, description="Search by name, phone, or WhatsApp"),
    current_user: dict = Depends(get_current_user)
):
    """Search customers for POS billing — returns ALL matching customers (name A→Z)"""
    query = _customer_search_query(q)
    cursor = database.db.customers.find(query).sort("name", 1)
    results = []
    async for doc in cursor:
        # Owner directive: staff make bills and need the customer's KYC to pre-fill,
        # so Aadhaar/PAN are returned in full here (billing search only). Also return
        # gstin/business_name/community/default_wastage so firm-customer detection and
        # ghat defaults pre-fill correctly on selection.
        results.append({
            "id": str(doc.get("id", doc.get("_id", ""))),
            "name": doc.get("name", ""),
            "prefix": doc.get("prefix", ""),
            "father_name": doc.get("father_name", ""),
            "contact": doc.get("contact", ""),
            "address": doc.get("address", ""),
            "city": doc.get("city", ""),
            "state": doc.get("state", ""),
            "village": doc.get("village", ""),
            "pincode": doc.get("pincode", ""),
            "aadhar": doc.get("aadhar", "") or "",
            "pan": doc.get("pan", "") or "",
            "gstin": doc.get("gstin", "") or "",
            "business_name": doc.get("business_name", "") or "",
            "community": doc.get("community", "") or "",
            "default_wastage": doc.get("default_wastage", {}) or {},
        })
    return results


# ── Create Draft Invoice ──────────────────────────────────────────────────────

@router.post("/invoices/draft")
async def create_draft_invoice(
    invoice_data: InvoiceCreate,
    request: Request,
    current_user: dict = Depends(require_billing_create)
):
    """Create a new draft invoice. Reusing an idempotency key returns the same draft."""
    idempotency_key = (invoice_data.idempotency_key or "").strip()
    if idempotency_key:
        existing_draft = await database.db.invoices.find_one({
            "idempotency_key": idempotency_key,
            "deleted_at": None,
        })
        if existing_draft:
            return sanitize_doc(existing_draft)

    # Build the full invoice from the create payload
    # Exclude 'status' from input — we force it to DRAFT server-side
    data = invoice_data.model_dump(exclude_none=False)
    data.pop("status", None)
    invoice = Invoice(
        **data,
        status=InvoiceStatus.DRAFT.value,
        created_by=str(current_user.get("_id", current_user.get("id", ""))),
        created_at=get_ist_now_isoformat(),
        updated_at=get_ist_now_isoformat(),
    )
    invoice_dict = invoice.model_dump()
    _validate_invoice_stock_lines(invoice_dict.get("items", []))
    _assert_no_forged_cashfree_payments([], invoice_dict.get("payments", []))
    # Ensure firm_id is always stored; default to "NJ" if not provided
    # Same hole as orders: the IE1 middleware only guards the query string, so a
    # body firm_id of "IE1" bypassed the firm token. Verify before storing.
    invoice_dict["firm_id"] = verify_firm_access(
        (invoice_data.firm_id if hasattr(invoice_data, "firm_id") and invoice_data.firm_id else None)
        or invoice_dict.get("firm_id") or "NJ",
        request,
    )
    # Remove invoice_number when null so the sparse unique index skips this document.
    # MongoDB 8 indexes documents with { invoice_number: null } even under sparse=True;
    # only absent fields are skipped. Drafts/estimates have no number yet — omit the field.
    if invoice_dict.get("invoice_number") is None:
        invoice_dict.pop("invoice_number", None)

    result = await database.db.invoices.insert_one(invoice_dict)

    # Save/update customer in customers collection for future lookup
    cust_id = await _upsert_customer_from_invoice(invoice_dict)
    if cust_id:
        await database.db.invoices.update_one(
            {"_id": result.inserted_id},
            {"$set": {"customer_id": cust_id}}
        )

    # Save location for future auto-complete (preserve existing district from PIN lookup)
    if invoice_dict.get("customer_city") and invoice_dict.get("customer_pincode"):
        loc_filter = {"city": invoice_dict["customer_city"], "pincode": invoice_dict["customer_pincode"]}
        loc_set = {
            "city": invoice_dict.get("customer_city", ""),
            "village": invoice_dict.get("customer_village", ""),
            "pincode": invoice_dict.get("customer_pincode", ""),
            "state": invoice_dict.get("customer_state", "Gujarat"),
        }
        await database.db.locations.update_one(
            loc_filter,
            {"$set": loc_set, "$setOnInsert": {"district": ""}},
            upsert=True
        )

    created = await database.db.invoices.find_one({"_id": result.inserted_id})
    await create_audit_log(
        action="create",
        resource_type="invoice",
        resource_id=invoice_dict.get("id"),
        user=current_user,
        firm_id=invoice_dict.get("firm_id") or "NJ",
        details={
            "status": "Draft",
            "customer_name": invoice_dict.get("customer_name"),
            "grand_total": invoice_dict.get("grand_total"),
            "items_count": len(invoice_dict.get("items", [])),
        },
    )
    return sanitize_doc(created)


# ── Invoice Search (for bill connection) ─────────────────────────────────────
# IMPORTANT: This MUST come BEFORE /invoices/{invoice_id} to avoid route conflict

@router.get("/invoices/search")
async def search_invoices(
    request: Request,
    q: Optional[str] = Query(None, description="Search by invoice number or customer name"),
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Search invoices for bill connection"""
    if not q or not q.strip():
        return []
    raw_q = q.strip()
    safe_q = re.escape(raw_q)
    # HUID multi-code: comma-split so each part is searched independently
    huid_parts_q = [p.strip() for p in raw_q.split(',') if p.strip()]
    huid_clauses_q = [
        {"items": {"$elemMatch": {"huid": {"$regex": re.escape(p), "$options": "i"}}}}
        for p in huid_parts_q
    ]
    firm_clause = _invoice_firm_filter(_session_firm(firm_id, request))
    query = {
        "status": InvoiceStatus.FINALIZED.value,
        "$and": [
            {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
            {"$or": [
                {"invoice_number": {"$regex": safe_q, "$options": "i"}},
                {"customer_name": {"$regex": safe_q, "$options": "i"}},
                *huid_clauses_q,
            ]},
            firm_clause,
        ],
    }
    cursor = database.db.invoices.find(query).sort("created_at", -1).limit(10)
    results = []
    async for doc in cursor:
        results.append({
            "id": doc.get("id", ""),
            "invoice_number": doc.get("invoice_number", ""),
            "customer_name": doc.get("customer_name", ""),
            "grand_total": doc.get("grand_total", 0),
            "created_at": doc.get("created_at", ""),
        })
    return results


# ── GST Quotation Queue ──────────────────────────────────────────────────────
# IMPORTANT: This MUST come BEFORE /invoices/{invoice_id} to avoid route conflict

@router.get("/invoices/queue")
async def get_quotation_queue(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Get all Estimate invoices pending finalization, ordered by queue_order"""
    firm_clause = _invoice_firm_filter(_session_firm(firm_id, request))
    cursor = database.db.invoices.find(
        {
            "status": InvoiceStatus.ESTIMATE.value,
            "$and": [
                {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]},
                firm_clause,
            ],
        }
    ).sort([("queue_order", 1), ("created_at", 1)])
    results = []
    async for doc in cursor:
        results.append(sanitize_doc(doc))
    return results


# ── List All Invoices ─────────────────────────────────────────────────────────
# IMPORTANT: This MUST come BEFORE /invoices/{invoice_id} catch-all

@router.get("/invoices")
async def list_invoices(
    request: Request,
    status: Optional[str] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    has_balance: bool = Query(False, description="Only return invoices with outstanding balance_due > 0"),
    missing_huid: bool = Query(False, description="Only return finalized invoices with items netweight>2g and no HUID (BIS compliance check). Excludes items containing 'copper' or 'jadtar'."),
    limit: int = Query(15, ge=1, le=10000),   # ge=1 prevents limit=0 unbounded scan; le=10000 for "All" mode
    skip: int = Query(0, ge=0),
    sort_by: Optional[str] = Query("invoice_number", description="Field to sort by: invoice_number|created_at|customer_name|grand_total|balance_due"),
    sort_order: Optional[str] = Query("desc", description="asc or desc"),
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """List all invoices with optional status, search, and date filters"""
    # Exclude soft-deleted invoices. Use $and so search-$or doesn't overwrite this.
    soft_delete_clause = {"$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}]}
    firm_clause = _invoice_firm_filter(_session_firm(firm_id, request))
    query: dict = {}
    if status:
        query["status"] = status
    if search:
        raw = search.strip()
        safe_q = re.escape(raw)
        # HUID multi-code support: split on commas so "YMWMGI,ZCRU7I" (or
        # "YMWMGI, ZCRU7I" with spaces) matches whichever HUID code is stored
        # in items[].huid — regardless of spacing around the comma separator.
        huid_parts = [p.strip() for p in raw.split(',') if p.strip()]
        huid_clauses = [
            {"items": {"$elemMatch": {"huid": {"$regex": re.escape(p), "$options": "i"}}}}
            for p in huid_parts
        ]
        weight = _invoice_search_weight(raw)
        weight_clauses = []
        if weight is not None:
            # Invoice weights are displayed to three decimals, but users often
            # search a rounded value such as 2.3 for a stored 2.306/2.310.
            # Search both values shown on invoice items and allow 10 mg drift.
            tolerance = 0.01
            weight_range = {
                "$gte": round(max(0.0, weight - tolerance), 6),
                "$lte": round(weight + tolerance, 6),
            }
            weight_clauses.extend([
                {"items": {"$elemMatch": {"gross_weight": weight_range}}},
                {"items": {"$elemMatch": {"net_weight": weight_range}}},
            ])
        search_clause = {"$or": [
            {"invoice_number": {"$regex": safe_q, "$options": "i"}},
            {"customer_name": {"$regex": safe_q, "$options": "i"}},
            {"customer_whatsapp": {"$regex": safe_q, "$options": "i"}},
            *huid_clauses,
            {"items": {"$elemMatch": {"description": {"$regex": safe_q, "$options": "i"}}}},
            *weight_clauses,
        ]}
        query["$and"] = [soft_delete_clause, search_clause, firm_clause]
    else:
        query["$and"] = [soft_delete_clause, firm_clause]
    if date_from:
        # Ensure date_from starts at midnight
        if "T" not in date_from:
            date_from = date_from + "T00:00:00+05:30"
        query.setdefault("created_at", {})["$gte"] = date_from
    if date_to:
        # Ensure date_to includes the full day
        if "T" not in date_to:
            date_to = date_to + "T23:59:59+05:30"
        query.setdefault("created_at", {})["$lte"] = date_to
    if has_balance:
        query["balance_due"] = {"$gt": 0.5}
    if missing_huid:
        # BIS compliance: finalized invoices with at least one item where:
        #   net_weight > 2g AND huid is null/empty
        #   AND huid_exempt is not True (admin can manually mark items exempt)
        #   AND description/sub_description don't contain "copper" or "jadtar"
        # Only applies to Finalized status — silently ignore any conflicting status filter.
        query["status"] = "Finalized"
        query["$and"].append({"items": {"$elemMatch": {
            "net_weight": {"$gt": 2},
            "huid": {"$in": [None, ""]},
            "huid_exempt": {"$ne": True},
            "description": {"$not": {"$regex": "copper|jadtar", "$options": "i"}},
            "sub_description": {"$not": {"$regex": "copper|jadtar", "$options": "i"}},
        }}})
    _SORT_FIELDS = {
        "invoice_number": "invoice_number",
        "created_at":     "created_at",
        "customer_name":  "customer_name",
        "grand_total":    "grand_total",
        "balance_due":    "balance_due",
    }
    _sort_field = _SORT_FIELDS.get(sort_by or "invoice_number", "invoice_number")
    _sort_dir   = 1 if (sort_order or "desc") == "asc" else -1
    cursor = database.db.invoices.find(query).sort(_sort_field, _sort_dir).skip(skip).limit(limit)
    results = []
    async for doc in cursor:
        results.append({
            "id": doc.get("id", ""),
            "invoice_number": doc.get("invoice_number"),
            # The card picks its IE1/NJ badge, its Move button and whether Delete
            # is allowed from this. Leaving it out made every IE1 invoice render
            # as NJ, which also exposed the unsafe Delete on finalized IE1 bills.
            "firm_id": doc.get("firm_id") or "NJ",
            "status": doc.get("status", ""),
            "customer_name": doc.get("customer_name", ""),
            "customer_whatsapp": doc.get("customer_whatsapp", ""),
            "customer_id": doc.get("customer_id", ""),
            "grand_total": doc.get("grand_total", 0),
            "advance_amount": doc.get("advance_amount", 0),
            "udhar_amount": doc.get("udhar_amount", 0),
            "balance_due": doc.get("balance_due", 0),
            "items_count": len(doc.get("items", [])),
            "connected_bills": doc.get("connected_bills", []),
            "created_at": doc.get("created_at", ""),
            "discount_amount": doc.get("discount_amount", 0),
            # B2B / E-invoice fields — needed for badges and buttons on invoice cards
            "customer_gstin": doc.get("customer_gstin"),
            "customer_business_name": doc.get("customer_business_name"),
            "is_b2b": doc.get("is_b2b", False),
            "place_of_supply": doc.get("place_of_supply"),
            "place_of_supply_code": doc.get("place_of_supply_code"),
            "irn": doc.get("irn"),
            "e_invoice_status": doc.get("e_invoice_status"),
            # Advance + payment due date
            "advance_payment_method": doc.get("advance_payment_method"),
            "advance_reference": doc.get("advance_reference"),
            "payment_due_date": doc.get("payment_due_date"),
            "tax_details": doc.get("tax_details", {}),
            "payments": doc.get("payments", []),
            "cashfree_review_required": doc.get("cashfree_review_required", False),
            "cashfree_review_reason": doc.get("cashfree_review_reason"),
        })
    total = await database.db.invoices.count_documents(query)
    return {"invoices": results, "total": total}


# ── Get Invoice (catch-all — must be AFTER specific /invoices/xxx routes) ────

@router.get("/invoices/{invoice_id}")
async def get_invoice(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Get a specific invoice by UUID"""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Hide soft-deleted invoices from non-admin users
    if invoice.get("deleted_at") and current_user.get("role") != UserRole.ADMIN.value:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation: prevent NJ users from seeing IE1 invoices and vice versa.
    # An NJ user who somehow has an IE1 UUID must not be able to retrieve it.
    firm_id = _session_firm(firm_id, request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    doc = sanitize_doc(invoice)
    # Mask PII for non-admin users
    if current_user.get("role") != UserRole.ADMIN.value:
        raw_aadhar = doc.get("customer_aadhar", "") or ""
        raw_pan = doc.get("customer_pan", "") or ""
        if len(raw_aadhar) >= 4:
            doc["customer_aadhar"] = "X" * (len(raw_aadhar) - 4) + raw_aadhar[-4:]
        if len(raw_pan) >= 5:
            doc["customer_pan"] = "X" * 5 + raw_pan[5:]
    return doc


# ── Delete Draft/Estimate Invoice ─────────────────────────────────────────────

async def _restore_invoice_stock_in_session(invoice: dict, *, session) -> None:
    invoice_id = invoice["id"]
    for item in invoice.get("items", []):
        if not item.get("barcode") or item.get("is_unstock", False):
            continue
        result = await database.db.stock_items.update_one(
            {
                "id": str(item["barcode"]),
                "status": "sold",
                "invoice_id": invoice_id,
            },
            {
                "$set": {"status": "in_stock", "last_modified": get_ist_now_isoformat()},
                "$unset": {"sold_at": "", "invoice_id": ""},
            },
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {item['barcode']} is no longer linked to this invoice",
            )
        # The piece is back in the shop, so pull the HUIDs it released to the
        # HUID Manager back onto it. This is data tidiness, not money or stock
        # safety, so it must never break the restore transaction: skip it when
        # there is nothing to pull and log any failure instead of raising.
        try:
            restored_stock = await database.db.stock_items.find_one(
                {"id": str(item["barcode"])},
                {"id": 1, "huids": 1, "released_huids": 1},
                session=session,
            )
            if restored_stock and restored_stock.get("released_huids"):
                await _pull_released_huids_back(restored_stock, session=session)
        except Exception as huid_restore_error:
            logging.warning(
                "HUID Manager pull-back after restoring tag %s failed: %s",
                item.get("barcode"),
                huid_restore_error,
            )


def _advance_restore_values(advance: dict, restore_amount: float) -> tuple[float, float]:
    """Validate an advance ledger and return its balances after one restoration."""
    try:
        original_amount = float(advance.get("amount"))
        used_amount = float(advance.get("used_amount", 0) or 0)
        raw_remaining = advance.get("remaining_amount")
        remaining_amount = (
            float(raw_remaining)
            if raw_remaining is not None
            else original_amount - used_amount
        )
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has invalid balance data",
        ) from exc
    values = (original_amount, used_amount, remaining_amount, restore_amount)
    if not all(math.isfinite(value) for value in values):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has non-finite balance data",
        )
    if original_amount <= 0 or used_amount < 0 or remaining_amount < 0:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} has inconsistent balance data",
        )
    if abs((used_amount + remaining_amount) - original_amount) > 0.01:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} balances do not match its original amount",
        )
    if restore_amount <= 0 or restore_amount > used_amount + 0.005:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} cannot restore the requested amount",
        )
    remaining_after = _round_money(remaining_amount + restore_amount)
    used_after = _round_money(used_amount - restore_amount)
    if remaining_after > original_amount + 0.005 or used_after < -0.005:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance.get('id', '')} restoration would exceed its original amount",
        )
    return remaining_after, max(0, used_after)


async def _restore_one_advance_in_session(
    advance_id: str,
    invoice_id: str,
    restore_amount: float,
    *,
    invoice: dict,
    session,
    firm_id: Optional[str] = None,
) -> None:
    advance = await database.db.advances.find_one({"id": advance_id}, session=session)
    if not advance or invoice_id not in list(advance.get("used_in_invoices") or []):
        # Owner policy: advances fully consumed by a finalized bill are purged.
        # When such a bill is cancelled, return the money by recreating the
        # advance (or topping up a previously recreated one) so cancellation
        # never breaks and no customer money is lost.
        from pymongo.errors import DuplicateKeyError as _DupKeyError
        if not advance:
            recreated = {
                "id": advance_id,
                "customer_id": invoice.get("customer_id") if invoice else None,
                "customer_name": (invoice or {}).get("customer_name"),
                # Prefer the firm recorded on the invoice's advance_breakdown (the
                # advance's ORIGINAL firm). Since advances may cross firms, falling
                # back to the invoice's firm alone would return the money to the
                # wrong firm whenever a cross-firm advance had been purged.
                "firm_id": firm_id or (invoice or {}).get("firm_id") or "NJ",
                "amount": restore_amount,
                "used_amount": 0.0,
                "remaining_amount": restore_amount,
                "status": "Active",
                "payment_method": "Unknown",
                "notes": "Auto-recreated during bill cancellation; original advance was purged after full use",
                "recreated_for_invoices": [invoice_id],
                "created_at": get_ist_now_isoformat(),
                "updated_at": get_ist_now_isoformat(),
                "used_in_invoices": [],
                "usage_records": [],
            }
            try:
                await database.db.advances.insert_one(recreated, session=session)
                return
            except _DupKeyError:
                advance = await database.db.advances.find_one({"id": advance_id}, session=session)
                if not advance:
                    raise
        # Advance exists (recreated earlier) but this invoice is not linked:
        # top it up with this bill's restore amount.
        topup = await database.db.advances.find_one_and_update(
            {"id": advance_id, "used_in_invoices": {"$ne": invoice_id}},
            {
                "$inc": {"amount": restore_amount, "remaining_amount": restore_amount},
                "$addToSet": {"recreated_for_invoices": invoice_id},
                "$set": {
                    "status": "Active",
                    "updated_at": get_ist_now_isoformat(),
                },
                "$unset": {"archived_at": ""},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if topup:
            return
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} changed while restoring this invoice",
        )
    remaining_after, used_after = _advance_restore_values(advance, restore_amount)
    balance_match: dict = {
        "id": advance_id,
        "used_in_invoices": invoice_id,
        "amount": advance.get("amount"),
    }
    if "used_amount" in advance:
        balance_match["used_amount"] = advance.get("used_amount")
    else:
        balance_match["used_amount"] = {"$exists": False}
    if advance.get("remaining_amount") is None:
        balance_match["$or"] = [
            {"remaining_amount": {"$exists": False}},
            {"remaining_amount": None},
        ]
    else:
        balance_match["remaining_amount"] = advance.get("remaining_amount")
    result = await database.db.advances.update_one(
        balance_match,
        {
            "$pull": {
                "used_in_invoices": invoice_id,
                "usage_records": {"invoice_id": invoice_id},
            },
            "$set": {
                "remaining_amount": remaining_after,
                "used_amount": used_after,
                "status": "Active",
                "updated_at": get_ist_now_isoformat(),
            },
            "$unset": {"archived_at": ""},
        },
        session=session,
    )
    if result.modified_count != 1:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} changed while restoring this invoice",
        )


async def _restore_invoice_advances_in_session(invoice: dict, *, session) -> None:
    """Restore each linked advance once and remove retry identities for this invoice."""
    invoice_id = invoice["id"]
    totals_by_advance: dict[str, float] = {}
    firms_by_advance: dict[str, str] = {}
    for entry in invoice.get("advance_breakdown", []):
        advance_id = str(entry.get("advance_id") or "").strip()
        try:
            amount = float(entry.get("amount"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance breakdown") from exc
        if not advance_id or not math.isfinite(amount) or amount <= 0:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance breakdown")
        running_total = totals_by_advance.get(advance_id, 0) + amount
        if not math.isfinite(running_total):
            raise HTTPException(status_code=409, detail="Invoice has a non-finite advance breakdown")
        totals_by_advance[advance_id] = _round_money(running_total)
        # First recorded firm wins; entries are per advance and stable.
        entry_firm = str(entry.get("firm_id") or "").strip()
        if entry_firm and advance_id not in firms_by_advance:
            firms_by_advance[advance_id] = entry_firm

    if totals_by_advance:
        try:
            invoice_advance_amount = float(invoice.get("advance_amount"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail="Invoice has an invalid advance total") from exc
        breakdown_total = _round_money(sum(totals_by_advance.values()))
        if (
            not math.isfinite(invoice_advance_amount)
            or invoice_advance_amount <= 0
            or abs(breakdown_total - invoice_advance_amount) > 0.01
        ):
            raise HTTPException(
                status_code=409,
                detail="Invoice advance breakdown does not match its advance total",
            )
        for advance_id, restore_amount in totals_by_advance.items():
            await _restore_one_advance_in_session(
                advance_id,
                invoice_id,
                restore_amount,
                invoice=invoice,
                session=session,
                firm_id=firms_by_advance.get(advance_id),
            )
        return

    try:
        legacy_amount = float(invoice.get("advance_amount", 0) or 0)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(status_code=409, detail="Invoice has an invalid legacy advance total") from exc
    if not math.isfinite(legacy_amount) or legacy_amount < 0:
        raise HTTPException(status_code=409, detail="Invoice has an invalid legacy advance total")
    if legacy_amount == 0:
        return
    linked_advances = await database.db.advances.find(
        {"used_in_invoices": invoice_id},
        session=session,
    ).to_list(None)
    if not linked_advances:
        return
    if len(linked_advances) != 1:
        raise HTTPException(
            status_code=409,
            detail="Legacy invoice uses multiple advances without a breakdown; admin review is required",
        )
    advance_id = linked_advances[0]["id"]
    await _restore_one_advance_in_session(
        advance_id,
        invoice_id,
        legacy_amount,
        invoice=invoice,
        session=session,
    )


async def _allocate_invoice_advances_in_session(
    *,
    invoice_id: str,
    invoice_number: str,
    customer_id: str,
    customer_name: str,
    customer_phone: str,
    firm_id: str,
    requested_amount: float,
    payment_method: Optional[str],
    reference_number: Optional[str],
    current_user: dict,
    session,
) -> list[dict]:
    """Deduct a requested advance amount and return its exact ledger breakdown."""
    requested_amount = _round_money(_money(requested_amount, "Advance amount"))
    if requested_amount <= 0:
        return []
    if not customer_id:
        raise HTTPException(status_code=422, detail="Select a customer before applying an advance")

    active_advances = await database.db.advances.find(
        {"customer_id": customer_id, "status": "Active"},
        session=session,
    ).sort("created_at", 1).to_list(None)
    active_advances = [
        await _normalize_active_advance_in_session(advance, session=session)
        for advance in active_advances
    ]
    available = sum(float(advance.get("remaining_amount", 0) or 0) for advance in active_advances)
    if not math.isfinite(available):
        raise HTTPException(status_code=409, detail="Customer advance balances require review")

    if available + 0.005 < requested_amount:
        if not payment_method:
            raise HTTPException(
                status_code=409,
                detail="The requested advance is not available. Enter how the additional advance was collected.",
            )
        shortfall = _round_money(requested_amount - available)
        new_advance = {
            "id": str(uuid.uuid4()),
            "customer_id": customer_id,
            "customer_name": customer_name,
            "customer_phone": customer_phone,
            "amount": shortfall,
            "remaining_amount": shortfall,
            "used_amount": 0,
            "payment_method": payment_method,
            "reference_number": reference_number,
            "status": "Active",
            "used_in_invoices": [],
            "usage_records": [],
            "notes": f"Auto-recorded during correction of {invoice_number}",
            "created_at": get_ist_now_isoformat(),
            "created_by": str(current_user.get("id", current_user.get("_id", ""))),
            "source": "invoice_correction",
            "source_invoice_id": invoice_id,
            "firm_id": firm_id,
        }
        await database.db.advances.insert_one(new_advance, session=session)
        active_advances.append(new_advance)

    remaining = requested_amount
    breakdown: list[dict] = []
    for advance in active_advances:
        if remaining <= 0.005:
            break
        available_here = _money(
            advance.get("remaining_amount", advance.get("amount", 0)),
            f"Advance {advance.get('id', '')} remaining amount",
        )
        deduct = _round_money(min(remaining, available_here))
        if deduct <= 0:
            continue
        updated = await database.db.advances.find_one_and_update(
            {
                "id": advance["id"],
                "status": "Active",
                "remaining_amount": {"$gte": deduct},
                "used_in_invoices": {"$ne": invoice_id},
            },
            {
                "$inc": {"remaining_amount": -deduct, "used_amount": deduct},
                "$addToSet": {
                    "used_in_invoices": invoice_id,
                    "usage_records": {
                        "invoice_id": invoice_id,
                        "invoice_number": invoice_number,
                        "amount": deduct,
                    },
                },
                "$set": {"updated_at": get_ist_now_isoformat()},
            },
            return_document=True,
            session=session,
        )
        if not updated:
            continue
        if float(updated.get("remaining_amount", 0) or 0) <= 0.005:
            # Owner policy: fully consumed advances are purged immediately.
            await database.db.advances.delete_one(
                {"id": advance["id"], "remaining_amount": {"$lte": 0.005}},
                session=session,
            )
        # Same as the finalize path: record the source firm so a cancellation
        # recreates the advance in the right firm.
        breakdown.append({
            "advance_id": advance["id"],
            "amount": deduct,
            "firm_id": advance.get("firm_id") or "NJ",
        })
        remaining = _round_money(remaining - deduct)

    if remaining > 0.005:
        raise HTTPException(
            status_code=409,
            detail="The requested customer advance changed while saving. Refresh and try again.",
        )
    return breakdown


async def _replace_invoice_advance_in_session(
    invoice: dict,
    *,
    requested_amount: float,
    payment_method: Optional[str],
    reference_number: Optional[str],
    current_user: dict,
    session,
) -> list[dict]:
    current_amount = _money(invoice.get("advance_amount", 0), "Current invoice advance")
    if current_amount > 0:
        await _restore_invoice_advances_in_session(invoice, session=session)
    return await _allocate_invoice_advances_in_session(
        invoice_id=invoice["id"],
        invoice_number=invoice.get("invoice_number") or invoice["id"],
        customer_id=invoice.get("customer_id") or "",
        customer_name=invoice.get("customer_name") or "",
        customer_phone=invoice.get("customer_whatsapp") or invoice.get("customer_phone") or "",
        firm_id=invoice.get("firm_id") or "NJ",
        requested_amount=requested_amount,
        payment_method=payment_method,
        reference_number=reference_number,
        current_user=current_user,
        session=session,
    )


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


async def _reconcile_corrected_stock_in_session(
    invoice_id: str,
    old_items: list[dict],
    new_items: list[dict],
    *,
    session,
) -> None:
    old_barcodes = set(_invoice_stock_barcodes(old_items))
    new_barcodes = set(_invoice_stock_barcodes(new_items))
    removed = sorted(old_barcodes - new_barcodes)
    added = sorted(new_barcodes - old_barcodes)
    retained = sorted(old_barcodes & new_barcodes)

    await _validate_invoice_stock_records_in_session(new_items, session=session)
    for barcode in retained:
        stock = await database.db.stock_items.find_one({"id": barcode, "deleted_at": None}, session=session)
        if not stock or stock.get("status") != "sold" or stock.get("invoice_id") != invoice_id:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} is no longer linked to this invoice")
    for barcode in removed:
        result = await database.db.stock_items.update_one(
            {"id": barcode, "deleted_at": None, "status": "sold", "invoice_id": invoice_id},
            {
                "$set": {"status": "in_stock", "last_modified": get_ist_now_isoformat()},
                "$unset": {"sold_at": "", "invoice_id": ""},
            },
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} could not be released safely")
    if added:
        await _claim_invoice_stock_items_in_session(invoice_id, added, session=session)


_IE1_HUID_APPROVAL_TYPE = "ie1_huid_sale"
_IE1_HUID_CUTOFF_DATE = "2026-07-01"


def _is_ie1_huid_policy_piece(piece: dict) -> bool:
    """Return whether the post-July HUID policy applies to a stock piece."""
    return bool(piece.get("bis_july2026")) or str(piece.get("issue_date") or "") >= _IE1_HUID_CUTOFF_DATE


def _is_ie1_restricted_huid(piece: dict) -> bool:
    """Return whether a post-July piece has a HUID requiring admin review."""
    return bool(str(piece.get("huid") or "").strip()) and _is_ie1_huid_policy_piece(piece)


async def _ie1_restricted_huid_sale_details(
    items: list[dict],
    *,
    session=None,
) -> list[dict]:
    """Get exact stock/HUID details that need explicit IE1 sale approval."""
    details = []
    for barcode in _invoice_stock_barcodes(items):
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            continue
        restricted_huids = [
            {
                "huid": str(piece.get("huid") or "").strip().upper(),
                "issue_date": piece.get("issue_date") or None,
            }
            for piece in (stock.get("huids") or [])
            if _is_ie1_restricted_huid(piece)
        ]
        if restricted_huids:
            details.append({
                "barcode": barcode,
                "tag_number": str(stock.get("tag_number") or barcode),
                "description": str(stock.get("item_name") or stock.get("description") or "Stock item"),
                "restricted_huids": restricted_huids,
            })
    return details


def _ie1_huid_sale_approval_fingerprint(invoice: dict) -> str:
    """Bind approval to the bill contents that affect the requested IE1 sale."""
    fields = (
        "firm_id", "items", "subtotal", "discount_percent", "discount_amount",
        "tax_details", "grand_total", "round_off", "payments", "advance_amount",
        "udhar_amount", "balance_due", "customer_id", "customer_name",
    )
    return _invoice_operation_fingerprint({field: invoice.get(field) for field in fields})


async def _consume_ie1_huid_sale_approval_in_session(
    invoice: dict,
    current_user: dict,
    *,
    session,
) -> None:
    """Consume one matching admin approval before an IE1 restricted-HUID sale."""
    restricted = await _ie1_restricted_huid_sale_details(invoice.get("items") or [], session=session)
    if not restricted:
        return
    fingerprint = _ie1_huid_sale_approval_fingerprint(invoice)
    approval = await database.db.pending_approvals.find_one_and_update(
        {
            "type": _IE1_HUID_APPROVAL_TYPE,
            "status": "approved",
            "used_at": None,
            "data.invoice_id": invoice.get("id"),
            "data.invoice_fingerprint": fingerprint,
        },
        {"$set": {
            "used_at": get_ist_now_isoformat(),
            "used_by": current_user.get("username"),
        }},
        return_document=True,
        session=session,
    )
    if not approval:
        tag_list = ", ".join(item["tag_number"] for item in restricted)
        raise HTTPException(
            status_code=409,
            detail=(
                f"Admin approval is required before IE1 can sell restricted HUID stock tag(s): {tag_list}. "
                "Request approval from this bill, then finalize again after an admin has reviewed and approved it."
            ),
        )


@router.post("/invoices/{invoice_id}/ie1-huid-sale-approval")
async def request_ie1_huid_sale_approval(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_finalize),
):
    """Request a four-eyes admin review before IE1 sells restricted HUID stock."""
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id != "IE1":
        raise HTTPException(status_code=400, detail="This approval is only needed for IE1 sales")
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice or (invoice.get("firm_id") or "NJ") != "IE1":
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.get("status") not in {InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value}:
        raise HTTPException(status_code=409, detail="Only an unfinalized bill can request HUID sale approval")

    restricted = await _ie1_restricted_huid_sale_details(invoice.get("items") or [])
    if not restricted:
        raise HTTPException(status_code=409, detail="This bill has no HUID that needs IE1 sale approval")
    fingerprint = _ie1_huid_sale_approval_fingerprint(invoice)
    existing = await database.db.pending_approvals.find_one({
        "type": _IE1_HUID_APPROVAL_TYPE,
        "data.invoice_id": invoice_id,
        "data.invoice_fingerprint": fingerprint,
        "status": {"$in": ["pending", "approved"]},
        "used_at": None,
    })
    if existing:
        return {
            "approval_id": existing.get("id"),
            "status": existing.get("status"),
            "message": "Admin approval is already pending" if existing.get("status") == "pending" else "Admin approval is ready. Finalize this unchanged bill.",
        }

    now = get_ist_now_isoformat()
    approval = {
        "id": str(uuid.uuid4()),
        "type": _IE1_HUID_APPROVAL_TYPE,
        "data": {
            "invoice_id": invoice_id,
            "invoice_fingerprint": fingerprint,
            "customer_name": invoice.get("customer_name") or "Walk-in customer",
            "grand_total": invoice.get("grand_total") or 0,
            "restricted_stock": restricted,
        },
        "submitted_by": current_user.get("username"),
        "submitted_by_name": current_user.get("full_name") or current_user.get("username"),
        "submitted_at": now,
        "status": "pending",
        "reviewed_by": None,
        "reviewed_at": None,
        "rejection_reason": None,
        "used_at": None,
        "used_by": None,
    }
    await database.db.pending_approvals.insert_one(approval)
    await create_audit_log(
        action="request_ie1_huid_sale_approval",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id="IE1",
        details={"restricted_stock": restricted, "approval_id": approval["id"]},
    )
    try:
        from app.utils.notify import notify_user
        admins = await database.db.users.find(
            {"role": "admin", "is_active": {"$ne": False}, "deleted_at": None}, {"id": 1}
        ).to_list(length=50)
        for admin in admins:
            await notify_user(
                admin.get("id"),
                title="Restricted HUID sale needs review",
                body=f"{approval['submitted_by_name']} requested approval for bill stock tag(s): "
                + ", ".join(item["tag_number"] for item in restricted),
                url="/notifications",
                ntype="approval",
                tag="ie1-huid-sale",
            )
    except Exception as notify_error:
        logging.warning("Restricted HUID sale approval notification failed: %s", notify_error)
    return {"approval_id": approval["id"], "status": "pending", "message": "Sent to an admin for HUID sale review"}


# ── Weight-change approval (hook removed / length altered / pech removed) ─────
#
# The stock record holds the scale weight. A piece altered after it was tagged
# (gold hook cut off, chain shortened, pech/fitting removed) is physically
# lighter, so the bill can never match the stock weight and finalization is
# blocked on purpose. Instead of letting anyone silently overwrite a weight,
# staff request the change with a reason and an admin approves it. On approval
# the stock item keeps the original weight next to the approved/billed one, and
# the bill is finalized.

_WEIGHT_CHANGE_APPROVAL_TYPE = "stock_weight_change"

WEIGHT_CHANGE_REASONS = {
    "gold_hook_removed": "Gold hook removed",
    "length_altered": "Length altered",
    "pech_removed": "Pech / fitting removed",
    "other": "Other weight change",
}


def _weight_change_reason_label(reason_key: str) -> str:
    return WEIGHT_CHANGE_REASONS.get(str(reason_key or "").strip(), WEIGHT_CHANGE_REASONS["other"])


def _weight_change_fingerprint(invoice: dict) -> str:
    """Bind the request to the exact billed weights it was raised for."""
    fields = (
        "firm_id", "items", "subtotal", "discount_percent", "discount_amount",
        "tax_details", "grand_total", "round_off", "payments", "advance_amount",
        "udhar_amount", "balance_due", "customer_id", "customer_name",
    )
    return _invoice_operation_fingerprint({field: invoice.get(field) for field in fields})


async def _invoice_weight_change_lines(items: list[dict], *, session=None) -> list[dict]:
    """Every tracked bill line whose billed weight differs from its stock record."""
    lines: list[dict] = []
    for index, item in enumerate(items or []):
        barcode = str(item.get("barcode") or "").strip()
        if not barcode or item.get("is_unstock", False):
            continue
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            continue
        try:
            billed_gross = float(item.get("gross_weight") or 0)
            billed_less = float(item.get("less_weight") or 0)
            billed_net = float(item.get("net_weight") or 0)
            stock_gross = float(stock.get("gross_weight_grams") or 0)
            stock_less = float(stock.get("less_weight_grams") or 0)
            stock_net = float(stock.get("net_weight_grams") or 0)
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {barcode} has invalid weight data",
            ) from exc
        if (
            not math.isfinite(billed_net)
            or not math.isfinite(stock_net)
            or abs(billed_net - stock_net) <= 0.005
        ):
            continue
        lines.append({
            "item_index": index,
            "barcode": barcode,
            "tag_number": str(stock.get("tag_number") or barcode),
            "description": str(item.get("description") or stock.get("item_name") or "Stock item"),
            "purity": item.get("purity") or stock.get("purity"),
            "huid": item.get("huid") or stock.get("huid") or None,
            "billed_gross_weight": round(billed_gross, 3),
            "billed_less_weight": round(billed_less, 3),
            "billed_net_weight": round(billed_net, 3),
            "stock_gross_weight": round(stock_gross, 3),
            "stock_less_weight": round(stock_less, 3),
            "stock_net_weight": round(stock_net, 3),
            "difference_grams": round(billed_net - stock_net, 3),
        })
    return lines


@router.post("/invoices/{invoice_id}/weight-change-approval")
async def request_weight_change_approval(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    payload: Optional[dict] = Body(None),
    current_user: dict = Depends(require_billing_finalize),
):
    """Ask an admin to approve billed weights that differ from the stock record.

    Staff cannot edit an inventory weight, and a bill whose line weight does not
    match the tagged piece is refused at finalization. This request carries the
    reason (hook removed / length altered / pech removed / other) and the exact
    weights. On approval the stock item keeps both the original and the approved
    weight, and the bill is finalized.
    """
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice or (invoice.get("firm_id") or "NJ") != firm_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.get("status") not in {InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value}:
        raise HTTPException(status_code=409, detail="Only an unfinalized bill can request a weight change")

    body = payload or {}
    reason_key = str(body.get("reason") or "").strip()
    if reason_key not in WEIGHT_CHANGE_REASONS:
        raise HTTPException(
            status_code=422,
            detail="Choose why the weight changed: gold hook removed, length altered, pech removed, or other",
        )
    note = str(body.get("note") or "").strip()[:300]

    lines = await _invoice_weight_change_lines(invoice.get("items") or [])
    if not lines:
        raise HTTPException(
            status_code=409,
            detail="This bill already matches the stock weights; no approval is needed",
        )
    for line in lines:
        stock = await database.db.stock_items.find_one(
            {"id": line["barcode"], "deleted_at": None},
            {"status": 1, "invoice_id": 1, "tag_number": 1},
        )
        if not stock or stock.get("status") != "in_stock" or stock.get("invoice_id"):
            raise HTTPException(
                status_code=409,
                detail=f"Stock tag {line['tag_number']} is no longer available to sell; remove it from this bill",
            )

    fingerprint = _weight_change_fingerprint(invoice)
    existing = await database.db.pending_approvals.find_one({
        "type": _WEIGHT_CHANGE_APPROVAL_TYPE,
        "data.invoice_id": invoice_id,
        "data.invoice_fingerprint": fingerprint,
        "status": "pending",
    })
    if existing:
        return {
            "approval_id": existing.get("id"),
            "status": "pending",
            "message": "This exact weight change is already waiting for admin approval",
            "weight_changes": lines,
        }

    now = get_ist_now_isoformat()
    approval = {
        "id": str(uuid.uuid4()),
        "firm_id": invoice.get("firm_id") or "NJ",
        "type": _WEIGHT_CHANGE_APPROVAL_TYPE,
        "data": {
            "invoice_id": invoice_id,
            "invoice_number": invoice.get("invoice_number"),
            "invoice_fingerprint": fingerprint,
            "customer_name": invoice.get("customer_name") or "Walk-in customer",
            "grand_total": invoice.get("grand_total") or 0,
            "reason": reason_key,
            "reason_label": _weight_change_reason_label(reason_key),
            "note": note,
            "weight_changes": lines,
        },
        "submitted_by": current_user.get("username"),
        "submitted_by_name": current_user.get("full_name") or current_user.get("username"),
        "submitted_at": now,
        "status": "pending",
        "reviewed_by": None,
        "reviewed_at": None,
        "rejection_reason": None,
    }
    await database.db.pending_approvals.insert_one(approval)
    await create_audit_log(
        action="request_weight_change_approval",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=invoice.get("firm_id") or "NJ",
        details={
            "approval_id": approval["id"],
            "reason": reason_key,
            "note": note,
            "weight_changes": lines,
        },
    )
    tag_list = ", ".join(str(line["tag_number"]) for line in lines)
    try:
        from app.utils.notify import notify_user
        admins = await database.db.users.find(
            {"role": "admin", "is_active": {"$ne": False}, "deleted_at": None}, {"id": 1}
        ).to_list(length=50)
        for admin in admins:
            await notify_user(
                admin.get("id"),
                title="Weight change needs your approval",
                body=(
                    f"{approval['submitted_by_name']} asks to bill tag {tag_list} at a changed weight "
                    f"({_weight_change_reason_label(reason_key)})."
                ),
                url="/approvals",
                ntype="approval",
                tag="weight-change",
            )
    except Exception as notify_error:
        logging.warning("Weight change approval notification failed: %s", notify_error)
    return {
        "approval_id": approval["id"],
        "status": "pending",
        "message": "Sent to an admin. The bill is finalized once the weight change is approved.",
        "weight_changes": lines,
    }


async def _delete_finalized_invoice_in_transaction(
    invoice_id: str,
    firm_id: str,
    current_user: dict,
    restore_stock: bool,
    *,
    session,
) -> dict:
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    invoice = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not invoice:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = invoice.get("firm_id") or "NJ"
    if (firm_id == "IE1" and invoice_firm != "IE1") or (firm_id != "IE1" and invoice_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")
    if _has_verified_cashfree_payment(invoice):
        raise HTTPException(
            status_code=409,
            detail="An invoice with a verified Cashfree payment cannot be deleted or cancelled.",
        )
    if invoice_firm == "NJ":
        blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
            {
                "invoice_id": invoice_id,
                "firm_id": "NJ",
                "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
            },
            session=session,
        )
        if blocking_cashfree:
            raise HTTPException(
                status_code=409,
                detail="Resolve the Cashfree payment request before cancelling this invoice.",
            )

    if restore_stock:
        await _restore_invoice_stock_in_session(invoice, session=session)
        await _restore_invoice_advances_in_session(invoice, session=session)
    for linked_id in invoice.get("connected_bills", []):
        await database.db.invoices.update_one(
            {"id": linked_id},
            {"$pull": {"connected_bills": invoice_id}},
            session=session,
        )

    # The delete audit lives in delete_invoice AFTER the commit, wrapped in
    # try/except (see "Post-commit delete audit failed"). An in-transaction copy
    # was added later (a4be047b), which both double-logged every finalized
    # deletion and made an audit hiccup roll back a completed delete. Removed.

    result = await database.db.invoices.update_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": str(current_user.get("id", current_user.get("_id", ""))),
            "deleted_by_username": current_user.get("username", ""),
            "status": InvoiceStatus.CANCELLED.value,
            "updated_at": get_ist_now_isoformat(),
        }},
        session=session,
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Invoice changed while it was being deleted")
    return invoice


async def _invoice_image_referenced_elsewhere(image_key: str, invoice_id: str) -> bool:
    """Never remove an R2 object still used by another invoice."""
    invoices = database.db.invoices
    references = [image_key, f"/api/images/{image_key}"]
    public_url = os.environ.get("R2_PUBLIC_URL", "").rstrip("/")
    if public_url:
        references.append(f"{public_url}/{image_key}")
    linked = await invoices.find_one({
        "id": {"$ne": invoice_id},
        "$or": [
            {"items.item_image": {"$in": references}},
            {"items.item_images": {"$in": references}},
        ],
    }, {"_id": 1})
    return linked is not None


@router.delete("/invoices/{invoice_id}")
async def delete_invoice(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    restore_stock: bool = Query(True, description="Return stock to in_stock status (false keeps it sold)"),
    current_user: dict = Depends(require_billing_view)
):
    """Delete invoice with full cleanup.

    BUG 7 FIX: Staff can only delete DRAFT/ESTIMATE invoices.
    Deleting a FINALIZED invoice (with sequential number, stock marked sold,
    advances deducted) is a significant financial action — admin-only.
    
    restore_stock parameter:
    - true (default): Returns stock to in_stock and restores advances
    - false: Keeps stock as sold, only marks invoice as cancelled
    """
    existing = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation: prevent cross-firm deletions
    firm_id = (firm_id or "NJ").strip()
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = existing.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    existing_status = existing.get("status")
    if existing_status == "Finalizing":
        raise HTTPException(status_code=409, detail="Invoice is being finalized and cannot be edited")
    if (
        existing_status == InvoiceStatus.FINALIZED.value
        and not user_has_permission(current_user, "billing.delete_finalized")
    ):
        raise HTTPException(status_code=403, detail="Finalized invoice cancellation permission is required")
    if (
        existing_status != InvoiceStatus.FINALIZED.value
        and not user_has_permission(current_user, "billing.manage_estimates")
    ):
        raise HTTPException(status_code=403, detail="Draft and estimate management permission is required")

    if _has_verified_cashfree_payment(existing):
        raise HTTPException(
            status_code=409,
            detail="An invoice with a verified Cashfree payment cannot be deleted or cancelled.",
        )
    active_cashfree = await _find_blocking_cashfree_request(invoice_id)
    if active_cashfree:
        raise HTTPException(
            status_code=409,
            detail="Resolve the Cashfree payment request before deleting or cancelling this invoice.",
        )

    is_finalized = existing_status == InvoiceStatus.FINALIZED.value
    if is_finalized:
        client = database.get_mongo_client()
        if client is None:
            raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
        try:
            async with await client.start_session() as session:
                existing = await session.with_transaction(
                    lambda active_session: _delete_finalized_invoice_in_transaction(
                        invoice_id,
                        firm_id,
                        current_user,
                        restore_stock,
                        session=active_session,
                    )
                )
        except HTTPException:
            raise
        except Exception as exc:
            logging.exception("Finalized invoice delete transaction failed for %s", invoice_id)
            raise HTTPException(
                status_code=500,
                detail="Invoice deletion failed safely; stock and advance money were not changed.",
            ) from exc
    else:
        connected = existing.get("connected_bills", [])
        for linked_id in connected:
            await database.db.invoices.update_one(
                {"id": linked_id},
                {"$pull": {"connected_bills": invoice_id}},
            )

    # 4. Delete item images from R2 ONLY for non-finalized invoices.
    #    Finalized invoices are soft-deleted and may need to be restored later,
    #    so we keep their images. Drafts/estimates are hard-deleted, free their R2 storage.
    if not is_finalized:
        try:
            from app.services.r2_service import delete_file_from_r2
            for item in existing.get("items", []):
                images = list(item.get("item_images") or [])
                if item.get("item_image"):
                    images.append(item["item_image"])
                for img in dict.fromkeys(images):
                    # Extract filename from "/api/images/filename.jpg" or plain key
                    key = img.split("/")[-1]
                    if key and "/" not in key and ".." not in key:
                        if await _invoice_image_referenced_elsewhere(key, invoice_id):
                            logging.info("Keeping invoice image %s because another invoice references it", key)
                            continue
                        delete_file_from_r2(key)
                        await database.db.file_uploads.delete_one({"key": key})
        except Exception as img_err:
            logging.warning(f"Could not delete invoice images for {invoice_id}: {img_err}")

    # SOFT DELETE for finalized invoices (preserve financial history for audit/legal).
    # HARD DELETE for drafts/estimates (no sequential number, no financial impact).
    if is_finalized:
        logging.warning(f"Invoice {invoice_id} (FINALIZED, {existing.get('invoice_number')}) SOFT-DELETED by {current_user.get('username', 'unknown')}")
    else:
        await database.db.invoices.delete_one({"id": invoice_id})
        logging.info(f"Invoice {invoice_id} (status={existing.get('status')}) hard-deleted by {current_user.get('username', 'unknown')}")

    try:
        await create_audit_log(
            action="delete",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            details={
                "invoice_number": existing.get("invoice_number"),
                "grand_total": existing.get("grand_total"),
                "status": existing.get("status"),
                "delete_type": "soft" if is_finalized else "hard",
                "customer_name": existing.get("customer_name"),
                "stock_restored": restore_stock if is_finalized else None,
                "advance_amount": existing.get("advance_amount") or 0,
            },
            firm_id=firm_id,
        )
    except Exception as audit_error:
        logging.warning("Post-commit delete audit failed for invoice %s: %s", invoice_id, audit_error)
    return {"message": "Invoice deleted"}


# ── Clear IE1 Bill (owner cleanup: permanent, no restores) ────────────────────

async def _clear_ie1_invoice_in_transaction(
    invoice_id: str,
    current_user: dict,
    request: Request,
    *,
    session,
) -> dict:
    """Atomically clear a finalized IE1 bill: audit log + permanent delete together.

    Issue 3 fix: previously the audit log write and the invoice delete were two
    separate operations. A crash between them left a half-cleared bill (or an
    audit trail referencing a delete that never happened). The transaction
    guarantees both happen or neither does.
    """
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None}, session=session
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if (existing.get("firm_id") or "NJ") != "IE1":
        raise HTTPException(status_code=403, detail="Only IE1 bills can be cleared this way")
    if existing.get("status") != InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=409, detail="Only finalized bills can be cleared")
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(status_code=409, detail="A bill with a verified Cashfree payment cannot be cleared")

    # Audit INSIDE the transaction so the trace and the delete commit together.
    await create_audit_log(
        action="ie1_bill_cleared",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        details={
            "invoice_number": existing.get("invoice_number"),
            "grand_total": existing.get("grand_total"),
            "customer_name": existing.get("customer_name"),
            "advance_amount": existing.get("advance_amount") or 0,
            "advance_breakdown": existing.get("advance_breakdown") or [],
            "stock_kept_sold": True,
            "advances_kept_deducted": True,
        },
        firm_id="IE1",
        session=session,
        ip_address=request.client.host if request.client else "unknown",
    )

    result = await database.db.invoices.delete_one(
        {
            "id": invoice_id,
            "firm_id": "IE1",
            "status": InvoiceStatus.FINALIZED.value,
        },
        session=session,
    )
    if result.deleted_count != 1:
        raise HTTPException(status_code=409, detail="Bill changed while clearing — refresh and retry")
    return existing


@router.post("/invoices/{invoice_id}/ie1-clear")
async def clear_ie1_invoice(
    invoice_id: str,
    request: Request,
    current_user: dict = Depends(require_admin),
):
    """Permanently clear a finalized IE1 bill (owner-only cleanup).

    The sale was real — jewellery delivered, advance money consumed — so unlike
    the regular delete, NOTHING is restored: stock items stay SOLD and advance
    balances stay deducted. The invoice document is removed permanently.

    NJ bills can never be cleared this way (GST requires keeping them).

    The audit log + delete run inside ONE MongoDB transaction (Issue 3 fix):
    either both happen or neither does.
    """
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="IE1 clear transaction is unavailable")

    try:
        async with await client.start_session() as session:
            existing = await session.with_transaction(
                lambda active_session: _clear_ie1_invoice_in_transaction(
                    invoice_id,
                    current_user,
                    request,
                    session=active_session,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("IE1 clear transaction failed for %s", invoice_id)
        raise HTTPException(status_code=500, detail="Bill clear failed — nothing was changed, safe to retry") from exc

    logging.warning(
        "IE1 bill %s (Rs %s) PERMANENTLY CLEARED by %s — stock kept sold, advances kept deducted",
        existing.get("invoice_number"), existing.get("grand_total"), current_user.get("username", "unknown"),
    )

    # Report the exact advance effect so the owner sees the balance go to 0.
    advance_status = []
    for b in (existing.get("advance_breakdown") or []):
        aid = str(b.get("advance_id") or "")
        if not aid:
            continue
        a = await database.db.advances.find_one({"id": aid}, {"remaining_amount": 1, "used_amount": 1})
        if a:
            advance_status.append({
                "advance_id": aid,
                "used_on_bill": float(b.get("amount") or 0),
                "remaining_after": a.get("remaining_amount"),
                "used_after": a.get("used_amount"),
            })

    adv_amt = float(existing.get("advance_amount") or 0)
    if adv_amt > 0:
        message = (
            f"Bill {existing.get('invoice_number')} cleared permanently. "
            f"The Rs {adv_amt:,.0f} advance used stays deducted — that balance becomes 0 and will NOT come back. "
            f"Stock stays sold."
        )
    else:
        message = f"Bill {existing.get('invoice_number')} cleared permanently. No advance was used. Stock stays sold."
    return {
        "message": message,
        "invoice_number": existing.get("invoice_number"),
        "advance_status": advance_status,
    }


# ── Update Draft/Estimate Invoice ─────────────────────────────────────────────

class InvoiceItemImageUpdate(BaseModel):
    image_url: Optional[str] = None


@router.patch("/invoices/{invoice_id}/items/{item_index}/image")
async def set_invoice_item_image(
    invoice_id: str,
    item_index: int,
    payload: InvoiceItemImageUpdate,
    request: Request,
    current_user: dict = Depends(require_billing_view),
):
    """Attach or replace one item photo, including on a finalized bill.

    Staff may do this: it touches a single image field and no money. Editing the
    whole invoice needs billing.edit_finalized, which is why the old full-document
    PUT failed for staff on any finalized bill.
    """
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    firm_id = verify_firm_access(invoice.get("firm_id") or "NJ", request)
    if invoice.get("status") == "Finalizing":
        raise HTTPException(status_code=409, detail="Invoice is being finalized and cannot be edited")

    items = invoice.get("items") or []
    if item_index < 0 or item_index >= len(items):
        raise HTTPException(status_code=400, detail="Item not found on this invoice")

    url = (payload.image_url or "").strip() or None
    await database.db.invoices.update_one(
        {"id": invoice_id},
        {"$set": {f"items.{item_index}.item_image": url, "updated_at": get_ist_now_isoformat()}},
    )
    await create_audit_log(
        action="invoice_item_image_set",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=firm_id,
        details={
            "firm_id": firm_id,
            "invoice_number": invoice.get("invoice_number"),
            "item_index": item_index,
            "has_image": bool(url),
        },
    )
    return {"item_index": item_index, "image_url": url}


class ReviewRequest(BaseModel):
    language: str = "english"


@router.post("/invoices/{invoice_id}/review-request")
async def request_invoice_review(
    invoice_id: str,
    body: ReviewRequest,
    request: Request,
    current_user: dict = Depends(require_billing_view),
):
    """Send the Google review request for this invoice's customer.

    Ask after the bill, so only a finalized invoice qualifies.
    """
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    firm_id = verify_firm_access(invoice.get("firm_id") or "NJ", request)

    if invoice.get("status") != InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=400, detail="Ask for a review only after the bill is finalized.")

    phone = str(invoice.get("customer_whatsapp") or invoice.get("customer_phone") or "").strip()
    if not phone:
        raise HTTPException(status_code=400, detail="This customer has no WhatsApp or phone number.")

    # Opt-in outranks this button: someone who wrote STOP must never be sent to,
    # by any campaign. Meta requires it and it is also the law.
    from app.routers.whatsapp_meta import is_opted_out
    if await is_opted_out(phone):
        raise HTTPException(
            status_code=409,
            detail="This customer asked to stop receiving messages. Remove the opt-out first to contact them.",
        )

    # Meta error 131049 is a per-user cap on marketing templates: a second
    # marketing message inside the window is dropped after we already paid for it.
    from datetime import timedelta
    from app.utils.datetime_utils import get_ist_now
    _cutoff = (get_ist_now() - timedelta(hours=24)).isoformat()
    recent = await database.db.review_requests.find_one(
        {"phone": phone, "sent_at": {"$gte": _cutoff}},
        {"sent_at": 1},
    )
    if recent:
        raise HTTPException(
            status_code=429,
            detail=(
                "A review message already went to this number in the last 24 hours. "
                "Meta allows only one marketing template per customer per day, so the "
                "second one would be dropped. Try again tomorrow."
            ),
        )

    name = str(invoice.get("customer_name") or "").strip()
    from app.config import Config

    if Config.REVIEW_SENDER == "wacrm":
        from app.services.aisensy_service import review_greeting
        from app.services.wacrm_service import WacrmError, send_review_template

        try:
            result = await send_review_template(
                destination=phone,
                user_name=review_greeting(name),
                language=body.language,
            )
        except WacrmError as exc:
            raise HTTPException(status_code=exc.status_code or 502, detail=str(exc))
    else:
        from app.services.aisensy_service import AiSensyError, send_review_request

        try:
            result = await send_review_request(
                destination=phone,
                user_name=name,
                language=body.language,
            )
        except AiSensyError as exc:
            raise HTTPException(status_code=exc.status_code or 502, detail=str(exc))

    await create_audit_log(
        action="review_request_sent",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=firm_id,
        details={
            "firm_id": firm_id,
            "invoice_number": invoice.get("invoice_number"),
            "language": body.language,
            "campaign": result.get("campaign"),
            "greeting": result.get("message_preview"),
        },
    )

    # One row per invoice+language, so reopening the bill shows what was already
    # asked and in which campaign. Upsert: re-sending refreshes the timestamp.
    sent_at = get_ist_now_isoformat()
    await database.db.review_requests.replace_one(
        {"invoice_id": invoice_id, "language": body.language},
        {
            "invoice_id": invoice_id,
            "invoice_number": invoice.get("invoice_number"),
            "firm_id": firm_id,
            "customer_name": name,
            "phone": phone,
            "language": body.language,
            "campaign": result.get("campaign"),
            "message_id": result.get("message_id"),
            "provider_ref": result.get("provider_ref"),
            "sent_at": sent_at,
            "sent_by": current_user.get("username") or current_user.get("id"),
        },
        upsert=True,
    )

    return {
        "sent": True,
        "campaign": result.get("campaign"),
        "sent_at": sent_at,
        "provider_ref": result.get("provider_ref"),
    }


@router.get("/invoices/{invoice_id}/review-request")
async def invoice_review_history(
    invoice_id: str,
    request: Request,
    current_user: dict = Depends(require_billing_view),
):
    """Which review asks already went out for this invoice."""
    invoice = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    verify_firm_access(invoice.get("firm_id") or "NJ", request)

    rows = []
    async for doc in database.db.review_requests.find({"invoice_id": invoice_id}).sort("sent_at", -1):
        rows.append({
            "language": doc.get("language"),
            "campaign": doc.get("campaign"),
            "sent_at": doc.get("sent_at"),
            "sent_by": doc.get("sent_by"),
            "delivery_status": doc.get("delivery_status"),
            "delivery_reason": doc.get("delivery_reason"),
        })
    return {"invoice_id": invoice_id, "requests": rows}


@router.put("/invoices/{invoice_id}")
async def update_draft_invoice(
    invoice_id: str,
    updates: dict,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Update any invoice — admin can edit finalized invoices too (including date)"""
    existing = await database.db.invoices.find_one({"id": invoice_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation: prevent cross-firm edits
    firm_id = firm_id or "NJ"
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = existing.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    existing_status = existing.get("status")
    if existing_status == "Finalizing":
        raise HTTPException(status_code=409, detail="Invoice is being finalized and cannot be edited")
    if (
        existing_status == InvoiceStatus.FINALIZED.value
        and not user_has_permission(current_user, "billing.edit_finalized")
    ):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    if (
        existing_status != InvoiceStatus.FINALIZED.value
        and not user_has_permission(current_user, "billing.manage_estimates")
    ):
        raise HTTPException(status_code=403, detail="Draft and estimate management permission is required")

    financial_request_fields = {
        "items", "subtotal", "discount_percent", "discount_amount", "tax_details",
        "grand_total", "round_off", "payments", "balance_due", "advance_amount", "udhar_amount",
        "invoice_number",
    }
    if existing_status == InvoiceStatus.FINALIZED.value and any(
        field in updates for field in financial_request_fields
    ):
        active_cashfree = await _find_blocking_cashfree_request(invoice_id)
        if active_cashfree:
            raise HTTPException(
                status_code=409,
                detail="Resolve the Cashfree payment request before changing this invoice's financial details.",
            )

    # Allow updating specific fields + created_at for date editing
    allowed = {
        "customer_id", "customer_name", "customer_prefix", "customer_father_name", "customer_whatsapp",
        "customer_phone", "customer_address", "customer_city", "customer_state",
        "customer_village", "customer_pincode", "customer_aadhar", "customer_pan",
        "items", "subtotal", "discount_percent", "discount_amount", "tax_details",
        "grand_total", "round_off", "payments", "balance_due", "advance_amount", "udhar_amount", "notes",
        "advance_payment_method", "advance_reference", "payment_due_date",
        "customer_gstin", "customer_business_name", "customer_community", "is_b2b", "place_of_supply", "place_of_supply_code",
        "customer_birthday", "customer_anniversary",
        "created_at", "invoice_number",
    }

    # Staff cannot modify financial fields on finalized invoices
    if existing.get("status") == InvoiceStatus.FINALIZED.value:
        if not user_has_permission(current_user, "billing.edit_finalized"):
            # Remove financial fields from allowed set for staff on finalized invoices
            financial_fields = {"grand_total", "subtotal", "discount_percent", "discount_amount",
                                "tax_details", "round_off", "payments", "balance_due",
                                "advance_amount", "udhar_amount", "created_at"}
            for f in financial_fields:
                allowed.discard(f)

    # Customer reassignment is valid for Draft/Estimate before any financial allocation.
    # Finalized ownership changes must use the transactional correction endpoint.
    if existing_status == InvoiceStatus.FINALIZED.value:
        allowed.discard("customer_id")
    clean = {k: v for k, v in updates.items() if k in allowed}
    if existing.get("customer_id") and "customer_id" in clean and not clean["customer_id"]:
        clean.pop("customer_id")
    if "payments" in clean:
        if not isinstance(clean["payments"], list):
            raise HTTPException(status_code=400, detail="Payments must be a list")
        _assert_verified_cashfree_payments_preserved(
            existing.get("payments") or [],
            clean.get("payments") or [],
        )
        _assert_no_forged_cashfree_payments(
            existing.get("payments") or [],
            clean.get("payments") or [],
        )
    # Stock validation: skip for finalized invoices (they already passed validation at finalization)
    # Exception: new invoices and draft→finalized transitions must validate
    if "items" in clean and existing_status != InvoiceStatus.FINALIZED.value:
        _validate_invoice_stock_lines(clean.get("items") or [])
        _validate_invoice_rate_splits(clean.get("items") or [])

    if existing_status == InvoiceStatus.FINALIZED.value:
        direct_financial_fields = {
            "subtotal", "discount_percent", "discount_amount", "tax_details",
            "grand_total", "round_off", "payments", "balance_due", "advance_amount", "udhar_amount",
            "advance_payment_method", "advance_reference",
        }
        if any(field in clean for field in direct_financial_fields):
            raise HTTPException(
                status_code=409,
                detail="Use Edit Invoice for finalized financial corrections so stock, advances, totals, and history stay synchronized.",
            )
        if "items" in clean and _finalized_item_non_media_changed(
            existing.get("items") or [], clean.get("items") or []
        ):
            raise HTTPException(
                status_code=409,
                detail="Use Edit Invoice for finalized item or charge changes. Photo and HUID-only updates remain allowed here.",
            )

    # Only admin can change invoice_number directly (with duplicate check)
    if "invoice_number" in clean:
        user_role = current_user.get("role")
        if user_role != UserRole.ADMIN.value:
            clean.pop("invoice_number", None)
        else:
            # Check for duplicate
            new_num = clean["invoice_number"]
            if new_num:
                dup = await database.db.invoices.find_one({
                    "invoice_number": new_num,
                    "id": {"$ne": invoice_id},
                    "status": {"$ne": "Cancelled"},
                    "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
                })
                if dup:
                    raise HTTPException(status_code=400, detail=f"Invoice number {new_num} is already used")

    # Validate discount does not exceed invoice total
    disc = clean.get("discount_amount")
    sub = clean.get("subtotal", existing.get("subtotal", 0)) or 0
    if disc is not None and sub > 0 and disc > sub:
        raise HTTPException(status_code=400, detail=f"Discount (₹{disc:,.2f}) cannot exceed subtotal (₹{sub:,.2f})")

    # ── BUG-035: grand_total tamper guard (FINALIZED invoices only) ──────────
    # Admins may edit finalized invoices. Without this, the client's grand_total
    # is trusted verbatim, so a ₹1,00,000 bill could be hand-typed down to ₹5.
    # We do NOT recompute the total — production carries 3 legacy pricing
    # conventions (POS tax-inclusive item.total_value, edit-path pre-tax
    # subtotal + tax, and an older tax-inclusive subtotal), so a strict recompute
    # would silently CHANGE correct totals. Instead we REJECT only a grand_total
    # that is grossly inconsistent with the invoice's own items/discount/tax.
    # The accept-band is deliberately wide (every known convention, ±10%) so no
    # legitimate edit is ever blocked; it only catches catastrophic fat-finger /
    # tampering. Fires ONLY when grand_total actually changes. Fails OPEN on any
    # internal error (a buggy guard must never break a real save).
    if existing.get("status") == InvoiceStatus.FINALIZED.value and "grand_total" in clean:
        try:
            new_gt = float(clean.get("grand_total") or 0)
            old_gt = float(existing.get("grand_total") or 0)
            if abs(new_gt - old_gt) > 0.5:  # only validate a genuine change
                eff = {**existing, **clean}  # merged view → tracks new discount/items
                eitems = [it for it in (eff.get("items") or []) if isinstance(it, dict)]
                disc = float(eff.get("discount_amount") or 0)
                ro = float(eff.get("round_off") or 0)
                td = eff.get("tax_details") or {}
                td_tax = float(td.get("total_tax") or 0)
                sub = float(eff.get("subtotal") or 0)
                sum_full = sum(float(it.get("total_value") or 0) for it in eitems)
                sum_tvbt = sum(float(it.get("total_value_before_tax") or 0) for it in eitems)
                item_tax = sum(
                    float(it.get("cgst_amount") or 0) + float(it.get("sgst_amount") or 0)
                    + float(it.get("igst_amount") or 0) for it in eitems
                )
                ogx = 0.0
                _ogx = eff.get("old_gold_exchange")
                if isinstance(_ogx, dict):
                    ogx = float(_ogx.get("exchange_value") or 0)
                # Every plausible "what grand_total should be" seen in production:
                refs = [
                    sum_full - disc + ro,                 # POS: item.total_value tax-inclusive
                    sum_tvbt - disc + item_tax + ro,      # edit-path: pre-tax + per-item tax
                    sum_tvbt - disc + td_tax + ro,        # pre-tax + invoice tax
                    sub - disc + td_tax + ro,             # subtotal field + invoice tax
                    sub - disc + ro,                      # subtotal already tax-inclusive
                ]
                refs += [r - ogx for r in refs if ogx > 0]  # allow old-gold exchange reduction (>0 also rejects NaN/inf)
                # Accommodate udhar (previous customer debit added to bill total)
                _udhar = float(eff.get("udhar_amount", 0) or 0)
                refs += [r + _udhar for r in refs if _udhar > 0]
                refs = [r for r in refs if r > 0]
                if refs:  # only enforce when a real reference is computable
                    hi = max(refs)
                    # Drop spurious tiny references that come from missing item
                    # fields (e.g. an invoice with no total_value_before_tax),
                    # which would otherwise collapse the band floor toward ₹0 and
                    # let a catastrophic edit slip through. Genuine conventions for
                    # one invoice cluster within ~tax% of each other near `hi`.
                    refs = [r for r in refs if r >= 0.5 * hi]
                    lo = min(refs)
                    tol = max(100.0, 0.10 * hi)           # wide band: never block legit edits
                    if new_gt < lo - tol or new_gt > hi + tol:
                        logging.warning(
                            "[BUG-035] Blocked grand_total edit on %s by %s: %s -> %s (expected ~%.0f-%.0f)",
                            existing.get("invoice_number"), current_user.get("username"),
                            old_gt, new_gt, lo, hi,
                        )
                        try:
                            await create_audit_log(
                                action="blocked_grand_total_edit", resource_type="invoice",
                                resource_id=invoice_id, user=current_user,
                                firm_id=firm_id,
                                details={
                                    "invoice_number": existing.get("invoice_number"),
                                    "old_grand_total": old_gt,
                                    "attempted_grand_total": new_gt,
                                    "expected_min": round(lo, 2),
                                    "expected_max": round(hi, 2),
                                },
                            )
                        except Exception:
                            pass
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"Grand total ₹{new_gt:,.0f} doesn't match this bill's items "
                                f"(expected about ₹{lo:,.0f}). Re-check the amount, or edit the "
                                f"items/discount instead of typing the total."
                            ),
                        )
        except HTTPException:
            raise
        except Exception as _guard_err:  # guard must never break a legitimate save
            logging.warning("[BUG-035] grand_total guard skipped (non-fatal): %s", _guard_err)

    # Keep the shared customer profile synchronized when POS saves or resumes a bill.
    # This is profile metadata only; customer identity and financial ownership stay unchanged.
    has_customer_fields = any(k in clean for k in (
        "customer_name", "customer_prefix", "customer_father_name", "customer_whatsapp",
        "customer_phone", "customer_address", "customer_city", "customer_state",
        "customer_village", "customer_pincode", "customer_aadhar", "customer_pan",
        "customer_gstin", "customer_business_name", "customer_community",
        "customer_birthday", "customer_anniversary",
    ))
    customer_sync_source = {**existing, **clean}
    if has_customer_fields and not customer_sync_source.get("customer_id"):
        cust_id = await _upsert_customer_from_invoice(customer_sync_source)
        if cust_id:
            clean["customer_id"] = cust_id
            customer_sync_source["customer_id"] = cust_id

    if any(k in clean for k in ("payments", "advance_amount", "udhar_amount", "grand_total", "items", "discount_amount")):
        merged = {**existing, **clean}
        grand_total = float(merged.get("grand_total", 0) or 0)
        paid_total = _net_invoice_payment_total(merged.get("payments") or [])
        advance = float(merged.get("advance_amount", 0) or 0)
        # Audit F6: Decimal HALF-UP, not banker's round() (9.625 → 9.63).
        clean["balance_due"] = _round_money(max(0.0, grand_total - paid_total - advance))

    clean["updated_at"] = get_ist_now_isoformat()

    try:
        updated = await database.db.invoices.find_one_and_update(
            {
                "id": invoice_id,
                "deleted_at": None,
                "status": existing_status,
            },
            {"$set": clean},
            return_document=True,
        )
    except Exception as e:
        from pymongo.errors import DuplicateKeyError as _DupKeyError
        if isinstance(e, _DupKeyError):
            raise HTTPException(status_code=400, detail="That invoice number is already used by another active invoice.")
        raise
    if not updated:
        raise HTTPException(
            status_code=409,
            detail="Invoice changed while saving. Refresh before editing again.",
        )
    # Synchronize only after the guarded invoice write succeeds, using the customer
    # ID accepted by that write so a resumed bill cannot update the wrong person.
    if has_customer_fields and updated.get("customer_id"):
        await _upsert_customer_from_invoice(updated)
    # Audit log for financial mutations on existing invoices.
    # Critical because admins can edit FINALIZED invoices (date, amount, items, etc.)
    financial_keys = {
        "items", "subtotal", "discount_percent", "discount_amount", "tax_details",
        "grand_total", "round_off", "payments", "balance_due", "advance_amount", "udhar_amount",
        "created_at", "invoice_number",
    }
    changed_financial = sorted(set(clean.keys()) & financial_keys)
    if changed_financial or existing.get("status") == InvoiceStatus.FINALIZED.value:
        await create_audit_log(
            action="update",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            firm_id=firm_id,
            details={
                "invoice_number": existing.get("invoice_number"),
                "status": existing.get("status"),
                "fields_changed": list(clean.keys()),
                "financial_fields_changed": changed_financial,
                "old_grand_total": existing.get("grand_total"),
                "new_grand_total": clean.get("grand_total", existing.get("grand_total")),
            },
        )
    return sanitize_doc(updated)


async def _correct_finalized_invoice_in_transaction(
    invoice_id: str,
    firm_id: str,
    correction: FinalizedInvoiceCorrection,
    current_user: dict,
    *,
    session,
) -> dict:
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = existing.get("firm_id") or "NJ"
    if invoice_firm != firm_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if existing.get("updated_at") != correction.expected_updated_at:
        raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and review again.")
    if existing.get("irn") or existing.get("e_invoice_status") == "Generated":
        raise HTTPException(
            status_code=409,
            detail="This invoice already has an IRN. Cancel or correct it through the statutory e-invoice workflow before editing money or items.",
        )
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(
            status_code=409,
            detail="Verified Cashfree payments lock finalized invoice corrections. Use the owner-approved refund workflow.",
        )
    blocking_cashfree = None
    if invoice_firm == "NJ":
        blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
            {
                "invoice_id": invoice_id,
                "firm_id": "NJ",
                "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
            },
            session=session,
        )
    if blocking_cashfree:
        raise HTTPException(status_code=409, detail="Resolve the Cashfree payment request before editing this invoice.")

    data = correction.model_dump(exclude_unset=True)
    data.pop("expected_updated_at", None)
    proposed_items = (
        [item.model_dump() for item in correction.items]
        if correction.items is not None
        else copy.deepcopy(existing.get("items") or [])
    )
    # Validate only when the request supplies new items. Stored items on legacy
    # invoices (finalized before the Jul-2026 stock hardening) legitimately
    # carry is_unstock=False with no barcode and must pass through untouched.
    if correction.items is not None:
        _validate_invoice_stock_lines(proposed_items)
    if firm_id == "IE1":
        old_restricted = {
            item["barcode"]
            for item in await _ie1_restricted_huid_sale_details(existing.get("items") or [], session=session)
        }
        added_restricted = [
            item for item in await _ie1_restricted_huid_sale_details(proposed_items, session=session)
            if item["barcode"] not in old_restricted
        ]
        if added_restricted:
            raise HTTPException(
                status_code=409,
                detail=(
                    "Restricted post-July-2026 HUID stock cannot be added through a finalized invoice correction. "
                    "Use the original bill and the admin approval workflow."
                ),
            )

    proposed_payments = (
        [payment.model_dump() for payment in correction.payments]
        if correction.payments is not None
        else copy.deepcopy(existing.get("payments") or [])
    )
    _assert_verified_cashfree_payments_preserved(existing.get("payments") or [], proposed_payments)
    _assert_no_forged_cashfree_payments(existing.get("payments") or [], proposed_payments)
    for index, payment in enumerate(proposed_payments, start=1):
        amount = _money(payment.get("amount"), f"Payment {index}", minimum=0.01)
        payment["amount"] = _round_money(amount)

    discount_percent = (
        data.get("discount_percent")
        if "discount_percent" in data
        else existing.get("discount_percent")
    )
    discount_amount = (
        data.get("discount_amount")
        if "discount_amount" in data
        else existing.get("discount_amount", 0)
    )
    tax_mode = data.get("tax_mode") or _infer_invoice_tax_mode(existing)
    old_gold_exchange = (
        data.get("old_gold_exchange")
        if "old_gold_exchange" in data
        else existing.get("old_gold_exchange")
    )
    money = _recalculate_invoice_money(
        proposed_items,
        firm_id=firm_id,
        tax_mode=tax_mode,
        discount_percent=discount_percent,
        discount_amount=discount_amount or 0,
        old_gold_exchange=old_gold_exchange,
        udhar_amount=float(data.get("udhar_amount", existing.get("udhar_amount", 0)) or 0),
    )

    requested_advance = _money(
        data.get("advance_amount", existing.get("advance_amount", 0)),
        "Advance amount",
    )
    if requested_advance > money["grand_total"] + 0.005:
        raise HTTPException(status_code=422, detail="Advance cannot exceed the corrected invoice total")
    payments_total = _net_invoice_payment_total(proposed_payments)
    if payments_total + requested_advance > money["grand_total"] + 0.005:
        raise HTTPException(
            status_code=422,
            detail="Payments plus advance exceed the corrected invoice total. Reduce the payment, advance, or discount.",
        )

    await _reconcile_corrected_stock_in_session(
        invoice_id,
        existing.get("items") or [],
        proposed_items,
        session=session,
    )

    advance_changed = abs(requested_advance - _money(existing.get("advance_amount", 0), "Current advance")) > 0.005
    advance_owner_changed = (
        "customer_id" in data
        and data.get("customer_id") != existing.get("customer_id")
        and requested_advance > 0
    )
    if advance_changed or advance_owner_changed:
        advance_source = {
            **existing,
            "customer_id": data.get("customer_id", existing.get("customer_id")),
            "customer_name": data.get("customer_name", existing.get("customer_name")),
            "customer_whatsapp": data.get("customer_whatsapp", existing.get("customer_whatsapp")),
            "customer_phone": data.get("customer_phone", existing.get("customer_phone")),
        }
        advance_breakdown = await _replace_invoice_advance_in_session(
            advance_source,
            requested_amount=requested_advance,
            payment_method=data.get("advance_payment_method", existing.get("advance_payment_method")),
            reference_number=data.get("advance_reference", existing.get("advance_reference")),
            current_user=current_user,
            session=session,
        )
    else:
        advance_breakdown = copy.deepcopy(existing.get("advance_breakdown") or [])

    customer_fields = {
        "customer_id", "customer_name", "customer_prefix", "customer_whatsapp", "customer_phone",
        "customer_address", "customer_city", "customer_state", "customer_village",
        "customer_pincode", "customer_aadhar", "customer_pan", "customer_father_name",
        "customer_gstin", "customer_business_name", "is_b2b", "place_of_supply",
        "place_of_supply_code", "customer_community", "payment_due_date", "notes", "created_at",
        "advance_payment_method", "advance_reference",
        "customer_birthday", "customer_anniversary",
    }
    update_fields = {key: value for key, value in data.items() if key in customer_fields}
    if "customer_name" in update_fields and not str(update_fields["customer_name"] or "").strip():
        raise HTTPException(status_code=422, detail="Customer name cannot be empty")
    update_fields.update(money)
    update_fields.pop("tax_mode", None)
    update_fields.update({
        "old_gold_exchange": old_gold_exchange,
        "payments": proposed_payments,
        "advance_amount": _round_money(requested_advance),
        "advance_breakdown": advance_breakdown,
        "balance_due": _round_money(max(0.0, money["grand_total"] - payments_total - requested_advance)),
        "revision": int(existing.get("revision", 0) or 0) + 1,
        "updated_at": get_ist_now_isoformat(),
        "last_corrected_by": str(current_user.get("id", current_user.get("_id", ""))),
    })

    updated = await database.db.invoices.find_one_and_update(
        {
            "id": invoice_id,
            "deleted_at": None,
            "status": InvoiceStatus.FINALIZED.value,
            "updated_at": existing.get("updated_at"),
        },
        {"$set": update_fields},
        return_document=True,
        session=session,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Invoice changed while saving. Refresh and review again.")
    await _insert_invoice_revision_in_session(
        operation="correction",
        invoice_id=invoice_id,
        invoice_number=existing.get("invoice_number"),
        firm_id=firm_id,
        before=existing,
        after=updated,
        current_user=current_user,
        session=session,
    )
    return updated


@router.put("/invoices/{invoice_id}/correction")
async def correct_finalized_invoice(
    invoice_id: str,
    correction: FinalizedInvoiceCorrection,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Safely correct a finalized invoice, stock links, advance ledger, and totals."""
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    try:
        async with await client.start_session() as session:
            updated = await session.with_transaction(
                lambda active: _correct_finalized_invoice_in_transaction(
                    invoice_id,
                    firm_id,
                    correction,
                    current_user,
                    session=active,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Finalized invoice correction failed for %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Invoice correction failed safely; invoice, stock, payments, and advances were not changed.",
        ) from exc

    try:
        await create_audit_log(
            action="correct_finalized",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            firm_id=firm_id,
            details={
                "invoice_number": updated.get("invoice_number"),
                "revision": updated.get("revision"),
                "grand_total": updated.get("grand_total"),
                "items_count": len(updated.get("items") or []),
            },
        )
    except Exception as audit_error:
        logging.warning("Post-commit correction audit failed for %s: %s", invoice_id, audit_error)

    await _push_sold_huids_to_manager(updated, current_user)

    try:
        cust_id = await _upsert_customer_from_invoice(updated)
        if cust_id and cust_id != updated.get("customer_id"):
            result = await database.db.invoices.update_one(
                {
                    "id": invoice_id,
                    "status": InvoiceStatus.FINALIZED.value,
                    "updated_at": updated.get("updated_at"),
                },
                {"$set": {"customer_id": cust_id}},
            )
            if result.modified_count == 1:
                updated["customer_id"] = cust_id
    except Exception as customer_error:
        logging.warning("Customer sync after invoice correction failed for %s: %s", invoice_id, customer_error)
    return sanitize_doc(updated)


async def _append_finalized_invoice_payment_in_transaction(
    invoice_id: str,
    firm_id: str,
    payment_request: FinalizedInvoicePaymentAppend,
    idempotency_key: str,
    current_user: dict,
    *,
    session,
) -> tuple[dict, bool]:
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = existing.get("firm_id") or "NJ"
    if invoice_firm != firm_id:
        raise HTTPException(status_code=404, detail="Invoice not found")

    request_fingerprint = _invoice_operation_fingerprint(payment_request.model_dump())

    replay_revision = await _find_invoice_revision_replay_in_session(
        idempotency_key=idempotency_key,
        operation="manual_payment_append",
        invoice_id=invoice_id,
        request_fingerprint=request_fingerprint,
        session=session,
    )
    if replay_revision:
        return existing, True

    if existing.get("updated_at") != payment_request.expected_updated_at:
        raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and review again.")
    if existing.get("irn") or existing.get("e_invoice_status") == "Generated":
        raise HTTPException(status_code=409, detail="An IRN-issued invoice cannot be edited automatically")
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(status_code=409, detail="Verified Cashfree payments lock manual invoice edits")
    blocking_cashfree = None
    if invoice_firm == "NJ":
        blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
            {
                "invoice_id": invoice_id,
                "firm_id": "NJ",
                "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
            },
            session=session,
        )
    if blocking_cashfree:
        raise HTTPException(status_code=409, detail="Resolve the Cashfree payment request before collecting manually")

    payment = payment_request.payment.model_dump()
    _assert_no_forged_cashfree_payments(existing.get("payments") or [], [payment])
    payment["amount"] = _round_money(_money(payment.get("amount"), "Payment amount", minimum=0.01))
    proposed_payments = copy.deepcopy(existing.get("payments") or [])
    proposed_payments.append(payment)
    paid_total = _net_invoice_payment_total(proposed_payments)
    if not math.isfinite(paid_total):
        raise HTTPException(status_code=409, detail="Existing invoice payments require review")
    grand_total = _money(existing.get("grand_total"), "Invoice total")
    advance_amount = _money(existing.get("advance_amount", 0), "Invoice advance")
    if paid_total + advance_amount > grand_total + 0.005:
        raise HTTPException(status_code=422, detail="Payment exceeds the remaining invoice balance")

    now = get_ist_now_isoformat()
    updated = await database.db.invoices.find_one_and_update(
        {
            "id": invoice_id,
            "deleted_at": None,
            "status": InvoiceStatus.FINALIZED.value,
            "updated_at": existing.get("updated_at"),
        },
        {"$set": {
            "payments": proposed_payments,
            "balance_due": _round_money(max(0.0, grand_total - paid_total - advance_amount)),
            "revision": int(existing.get("revision", 0) or 0) + 1,
            "updated_at": now,
            "last_corrected_by": str(current_user.get("id", current_user.get("_id", ""))),
        }},
        return_document=True,
        session=session,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Invoice changed while collecting payment. Refresh and try again.")
    await _insert_invoice_revision_in_session(
        operation="manual_payment_append",
        invoice_id=invoice_id,
        invoice_number=existing.get("invoice_number"),
        firm_id=firm_id,
        before=existing,
        after=updated,
        current_user=current_user,
        session=session,
        idempotency_key=idempotency_key,
        request_fingerprint=request_fingerprint,
    )
    return updated, False


@router.post("/invoices/{invoice_id}/payments/manual")
async def append_finalized_invoice_payment(
    invoice_id: str,
    payment_request: FinalizedInvoicePaymentAppend,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Append one manual payment and revision in the same MongoDB transaction."""
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key is required for payment collection")
    if len(idempotency_key) > 200:
        raise HTTPException(status_code=400, detail="Idempotency-Key is too long")

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    try:
        async with await client.start_session() as session:
            updated, replayed = await session.with_transaction(
                lambda active: _append_finalized_invoice_payment_in_transaction(
                    invoice_id,
                    firm_id,
                    payment_request,
                    idempotency_key,
                    current_user,
                    session=active,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Manual payment append failed for invoice %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Payment collection failed safely; the invoice and payment history were not changed.",
        ) from exc

    if not replayed:
        try:
            await create_audit_log(
                action="append_payment",
                resource_type="invoice",
                resource_id=invoice_id,
                user=current_user,
                firm_id=firm_id,
                details={
                    "invoice_number": updated.get("invoice_number"),
                    "payment_amount": payment_request.payment.amount,
                    "payment_method": payment_request.payment.method,
                    "balance_due": updated.get("balance_due"),
                },
            )
        except Exception as audit_error:
            logging.warning("Post-commit payment audit failed for %s: %s", invoice_id, audit_error)
    return sanitize_doc(updated)


def _split_payment_rows(payments: list[dict], allocations: list) -> tuple[list[dict], list[dict]]:
    by_index: dict[int, float] = {}
    for allocation in allocations:
        if allocation.payment_index in by_index:
            raise HTTPException(status_code=422, detail="Each payment can be allocated only once")
        by_index[allocation.payment_index] = _round_money(
            _money(allocation.amount, "Split payment amount")
        )

    source_rows: list[dict] = []
    new_rows: list[dict] = []
    for index, raw in enumerate(payments or []):
        payment = copy.deepcopy(raw)
        if _money(payment.get("refunded_amount", 0), "Refunded payment") > 0:
            raise HTTPException(status_code=409, detail="Invoices with refunded payments cannot be split automatically")
        original = _round_money(_money(payment.get("amount"), f"Payment {index + 1}", minimum=0.01))
        moved = by_index.pop(index, 0.0)
        if moved > original + 0.005:
            raise HTTPException(status_code=422, detail=f"Payment {index + 1} allocation exceeds its amount")
        remaining = _round_money(original - moved)
        if remaining > 0.005:
            source_payment = copy.deepcopy(payment)
            source_payment["amount"] = remaining
            source_rows.append(source_payment)
        if moved > 0.005:
            new_payment = copy.deepcopy(payment)
            new_payment["amount"] = moved
            new_rows.append(new_payment)
    if by_index:
        raise HTTPException(status_code=422, detail="A payment allocation refers to a missing payment row")
    return source_rows, new_rows


async def _split_finalized_invoice_in_transaction(
    invoice_id: str,
    firm_id: str,
    split: FinalizedInvoiceSplit,
    idempotency_key: str,
    current_user: dict,
    *,
    session,
) -> tuple[dict, dict, bool]:
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = existing.get("firm_id") or "NJ"
    if invoice_firm != firm_id:
        raise HTTPException(status_code=404, detail="Invoice not found")
    request_fingerprint = _invoice_operation_fingerprint(split.model_dump())
    replay_revision = await _find_invoice_revision_replay_in_session(
        idempotency_key=idempotency_key,
        operation="split",
        invoice_id=invoice_id,
        request_fingerprint=request_fingerprint,
        session=session,
    )
    if replay_revision:
        replay = await database.db.invoices.find_one(
            {"id": replay_revision.get("related_invoice_id"), "deleted_at": None},
            session=session,
        )
        if not replay:
            raise HTTPException(status_code=409, detail="The split was recorded but its related invoice needs review")
        return existing, replay, True
    if existing.get("last_split_idempotency_key") == idempotency_key:
        replay = await database.db.invoices.find_one(
            {"id": existing.get("last_split_invoice_id"), "deleted_at": None},
            session=session,
        )
        if replay:
            return existing, replay, True
    if existing.get("updated_at") != split.expected_updated_at:
        raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and review again.")
    if existing.get("irn") or existing.get("e_invoice_status") == "Generated":
        raise HTTPException(status_code=409, detail="An IRN-issued invoice cannot be split automatically")
    if existing.get("old_gold_exchange"):
        raise HTTPException(
            status_code=409,
            detail="This invoice contains an old-gold exchange. Correct that allocation manually before splitting.",
        )
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(status_code=409, detail="An invoice with verified Cashfree payment cannot be split")
    blocking_cashfree = None
    if invoice_firm == "NJ":
        blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
            {
                "invoice_id": invoice_id,
                "firm_id": "NJ",
                "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
            },
            session=session,
        )
    if blocking_cashfree:
        raise HTTPException(status_code=409, detail="Resolve the Cashfree payment request before splitting")

    items = copy.deepcopy(existing.get("items") or [])
    indexes = split.item_indexes
    if len(set(indexes)) != len(indexes):
        raise HTTPException(status_code=422, detail="The same item cannot be selected twice")
    if any(index < 0 or index >= len(items) for index in indexes):
        raise HTTPException(status_code=422, detail="A selected split item no longer exists")
    if len(indexes) >= len(items):
        raise HTTPException(status_code=422, detail="Keep at least one item on the original invoice")
    moved_set = set(indexes)
    source_items = [item for index, item in enumerate(items) if index not in moved_set]
    new_items = [item for index, item in enumerate(items) if index in moved_set]

    tax_mode = _infer_invoice_tax_mode(existing)
    original_check = _recalculate_invoice_money(
        items,
        firm_id=firm_id,
        tax_mode=tax_mode,
        discount_percent=existing.get("discount_percent"),
        discount_amount=existing.get("discount_amount", 0),
        udhar_amount=float(existing.get("udhar_amount", 0) or 0),
    )
    original_total = _money(existing.get("grand_total"), "Original invoice total")
    if abs(original_check["grand_total"] - original_total) > 1.01:
        raise HTTPException(
            status_code=409,
            detail="This invoice uses legacy totals. Open Edit Invoice and save it once before splitting.",
        )

    original_discount = _round_money(_money(existing.get("discount_amount", 0), "Original discount"))
    new_discount = _round_money(split.new_invoice_discount_amount)
    if new_discount > original_discount + 0.005:
        raise HTTPException(status_code=422, detail="New invoice discount exceeds the original discount")
    source_discount = _round_money(original_discount - new_discount)
    source_money = _recalculate_invoice_money(
        source_items,
        firm_id=firm_id,
        tax_mode=tax_mode,
        discount_percent=None,
        discount_amount=source_discount,
        udhar_amount=float(existing.get("udhar_amount", 0) or 0),
    )
    new_money = _recalculate_invoice_money(
        new_items,
        firm_id=firm_id,
        tax_mode=tax_mode,
        discount_percent=None,
        discount_amount=new_discount,
        udhar_amount=0.0,
    )
    preservation_adjustment = _round_money(
        original_total - source_money["grand_total"] - new_money["grand_total"]
    )
    if abs(preservation_adjustment) > 1.01:
        raise HTTPException(status_code=409, detail="Split totals do not reconcile with the original invoice")
    source_money["grand_total"] = _round_money(source_money["grand_total"] + preservation_adjustment)
    source_money["round_off"] = _round_money(source_money["round_off"] + preservation_adjustment)

    source_payments, new_payments = _split_payment_rows(
        existing.get("payments") or [], split.payment_allocations
    )
    original_advance = _round_money(_money(existing.get("advance_amount", 0), "Original advance"))
    new_advance = _round_money(split.new_invoice_advance_amount)
    if new_advance > original_advance + 0.005:
        raise HTTPException(status_code=422, detail="New invoice advance exceeds the original advance")
    source_advance = _round_money(original_advance - new_advance)
    source_paid = _net_invoice_payment_total(source_payments)
    new_paid = _net_invoice_payment_total(new_payments)
    if source_paid + source_advance > source_money["grand_total"] + 0.005:
        raise HTTPException(status_code=422, detail="Original invoice payment allocation would overpay it")
    if new_paid + new_advance > new_money["grand_total"] + 0.005:
        raise HTTPException(status_code=422, detail="New invoice payment allocation would overpay it")

    new_invoice_number = await _allocate_next_invoice_number_in_session(
        firm_id,
        session=session,
    )
    new_invoice_id = str(uuid.uuid4())

    if original_advance > 0:
        await _restore_invoice_advances_in_session(existing, session=session)
    common_advance = {
        "customer_id": existing.get("customer_id") or "",
        "customer_name": existing.get("customer_name") or "",
        "customer_phone": existing.get("customer_whatsapp") or existing.get("customer_phone") or "",
        "firm_id": firm_id,
        "payment_method": existing.get("advance_payment_method"),
        "reference_number": existing.get("advance_reference"),
        "current_user": current_user,
        "session": session,
    }
    source_breakdown = await _allocate_invoice_advances_in_session(
        invoice_id=invoice_id,
        invoice_number=existing.get("invoice_number") or invoice_id,
        requested_amount=source_advance,
        **common_advance,
    )
    new_breakdown = await _allocate_invoice_advances_in_session(
        invoice_id=new_invoice_id,
        invoice_number=new_invoice_number,
        requested_amount=new_advance,
        **common_advance,
    )

    for item in new_items:
        barcode = str(item.get("barcode") or "").strip()
        if not barcode or item.get("is_unstock", False):
            continue
        result = await database.db.stock_items.update_one(
            {"id": barcode, "deleted_at": None, "status": "sold", "invoice_id": invoice_id},
            {"$set": {"invoice_id": new_invoice_id, "last_modified": get_ist_now_isoformat()}},
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} changed while splitting")

    now = get_ist_now_isoformat()
    new_document = copy.deepcopy(existing)
    new_document.pop("_id", None)
    for field in (
        "finalize_idempotency_key", "last_split_idempotency_key", "last_split_invoice_id",
        "irn", "ack_no", "ack_date", "e_invoice_signed_qr", "e_invoice_status",
        "e_invoice_generated_at", "cashfree_review_required", "cashfree_review_reason",
        "quotation_number", "queue_order",
    ):
        new_document.pop(field, None)
    new_document.update(new_money)
    new_document.pop("tax_mode", None)
    new_document.update({
        "id": new_invoice_id,
        "invoice_number": new_invoice_number,
        "status": InvoiceStatus.FINALIZED.value,
        "items": new_money["items"],
        "payments": new_payments,
        "advance_amount": new_advance,
        "advance_breakdown": new_breakdown,
        "advance_payment_method": existing.get("advance_payment_method") if new_advance > 0 else None,
        "advance_reference": existing.get("advance_reference") if new_advance > 0 else None,
        "balance_due": _round_money(max(0.0, new_money["grand_total"] - new_paid - new_advance)),
        "connected_bills": [invoice_id],
        "split_from_invoice_id": invoice_id,
        "split_from_invoice_number": existing.get("invoice_number"),
        "notes": split.new_invoice_notes if split.new_invoice_notes is not None else existing.get("notes"),
        "created_by": str(current_user.get("id", current_user.get("_id", ""))),
        "updated_at": now,
        "revision": 1,
    })
    await database.db.invoices.insert_one(new_document, session=session)

    source_update = copy.deepcopy(source_money)
    source_update.pop("tax_mode", None)
    source_update.update({
        "items": source_money["items"],
        "payments": source_payments,
        "advance_amount": source_advance,
        "advance_breakdown": source_breakdown,
        "advance_payment_method": existing.get("advance_payment_method") if source_advance > 0 else None,
        "advance_reference": existing.get("advance_reference") if source_advance > 0 else None,
        "balance_due": _round_money(max(0.0, source_money["grand_total"] - source_paid - source_advance)),
        "updated_at": now,
        "revision": int(existing.get("revision", 0) or 0) + 1,
        "last_split_idempotency_key": idempotency_key,
        "last_split_invoice_id": new_invoice_id,
    })
    source = await database.db.invoices.find_one_and_update(
        {
            "id": invoice_id,
            "deleted_at": None,
            "status": InvoiceStatus.FINALIZED.value,
            "updated_at": existing.get("updated_at"),
        },
        {"$set": source_update, "$addToSet": {"connected_bills": new_invoice_id}},
        return_document=True,
        session=session,
    )
    if not source:
        raise HTTPException(status_code=409, detail="Invoice changed while splitting")

    await _insert_invoice_revision_in_session(
        operation="split",
        invoice_id=invoice_id,
        invoice_number=existing.get("invoice_number"),
        firm_id=firm_id,
        before=existing,
        after=source,
        current_user=current_user,
        session=session,
        idempotency_key=idempotency_key,
        request_fingerprint=request_fingerprint,
        related_invoice_id=new_invoice_id,
    )
    return source, new_document, False


@router.post("/invoices/{invoice_id}/split")
async def split_finalized_invoice(
    invoice_id: str,
    split: FinalizedInvoiceSplit,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Atomically move selected items and allocated money to a new invoice number."""
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key is required for invoice split")
    if len(idempotency_key) > 200:
        raise HTTPException(status_code=400, detail="Idempotency-Key is too long")
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    try:
        async with await client.start_session() as session:
            source, created, replayed = await session.with_transaction(
                lambda active: _split_finalized_invoice_in_transaction(
                    invoice_id,
                    firm_id,
                    split,
                    idempotency_key,
                    current_user,
                    session=active,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Finalized invoice split failed for %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Invoice split failed safely; no invoice number, item, stock, payment, or advance was changed.",
        ) from exc

    if not replayed:
        try:
            await create_audit_log(
                action="split",
                resource_type="invoice",
                resource_id=invoice_id,
                user=current_user,
                firm_id=firm_id,
                details={
                    "source_invoice_number": source.get("invoice_number"),
                    "new_invoice_id": created.get("id"),
                    "new_invoice_number": created.get("invoice_number"),
                    "moved_items_count": len(created.get("items") or []),
                },
            )
        except Exception as audit_error:
            logging.warning("Post-commit split audit failed for %s: %s", invoice_id, audit_error)
    return {"source_invoice": sanitize_doc(source), "new_invoice": sanitize_doc(created), "replayed": replayed}


# ── One-shot fix for historical invoices with wrong balance_due ───────────────

@router.post("/invoices/recover-customer")
async def recover_deleted_customer(
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Admin recovery: given an invoice_id, read the customer fields stored on
    the invoice and recreate the customer record (with a fresh UUID), then
    update the invoice's customer_id to point at the new record.
    Use when a customer was hard-deleted but their invoice still exists.
    Body: { "invoice_id": "NJ/1/INV/0008" }   (invoice_number OR uuid)
    """
    import uuid as _uuid
    body = await request.json()
    invoice_id = body.get("invoice_id", "").strip()
    if not invoice_id:
        raise HTTPException(400, "invoice_id required")

    inv = await database.db.invoices.find_one({
        "$or": [{"id": invoice_id}, {"invoice_number": invoice_id}]
    })
    if not inv:
        raise HTTPException(404, "Invoice not found")

    name = (inv.get("customer_name") or "").strip()
    phone = (inv.get("customer_whatsapp") or "").strip()
    if not name and not phone:
        raise HTTPException(400, "Invoice has no customer name or phone — cannot recover")

    # Check not already in DB (including soft-deleted)
    existing = None
    if phone:
        existing = await database.db.customers.find_one({"contact": phone})
    if not existing and name:
        existing = await database.db.customers.find_one({"name": name, "deleted_at": None})

    if existing:
        # Customer exists — just relink the invoice
        cust_id = str(existing.get("id") or existing.get("_id", ""))
        await database.db.invoices.update_one({"_id": inv["_id"]}, {"$set": {"customer_id": cust_id}})
        await create_audit_log(action="recover_relink", resource_type="customer",
            resource_id=cust_id, user=current_user,
            firm_id=inv.get("firm_id") or "NJ",
            details={"invoice": invoice_id, "name": name})
        return {"action": "relinked", "customer_id": cust_id, "name": existing.get("name")}

    # Customer truly gone — recreate
    import uuid as _uuid
    new_doc = {
        "id": str(_uuid.uuid4()),
        "name": name,
        "father_name": inv.get("customer_father_name") or "",
        "contact": phone,
        "address": inv.get("customer_address") or "",
        "city": inv.get("customer_city") or "",
        "state": inv.get("customer_state") or "Gujarat",
        "village": inv.get("customer_village") or "",
        "pincode": inv.get("customer_pincode") or "",
        "aadhar": inv.get("customer_aadhar") or "",
        "pan": inv.get("customer_pan") or "",
        "prefix": inv.get("customer_prefix") or "",
        "birthday": inv.get("customer_birthday") or None,
        "anniversary": inv.get("customer_anniversary") or None,
        "gstin": inv.get("customer_gstin") or None,
        "business_name": inv.get("customer_business_name") or None,
        "deleted_at": None,
        "created_at": get_ist_now_isoformat(),
    }
    await database.db.customers.insert_one(new_doc)
    await database.db.invoices.update_one({"_id": inv["_id"]}, {"$set": {"customer_id": new_doc["id"]}})
    await create_audit_log(action="recover_recreate", resource_type="customer",
        resource_id=new_doc["id"], user=current_user,
        firm_id=inv.get("firm_id") or "NJ",
        details={"invoice": invoice_id, "name": name, "phone": phone})
    return {"action": "recreated", "customer_id": new_doc["id"], "name": name, "contact": phone}


@router.post("/invoices/backfill-customers")
async def backfill_missing_customers(
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Admin one-shot: scan ALL finalized invoices for broken customer links.

    Handles two cases:
    1. Invoice has no customer_id at all (resumed-draft bug)
    2. Invoice has a customer_id that points to a deleted/missing customer record

    Both result in the customer being invisible in search and directory.
    """
    import uuid as _uuid
    created = 0
    linked = 0
    skipped = 0
    dangling = 0

    # Build a set of all valid customer IDs in one pass (fast)
    valid_cust_ids = set()
    async for c in database.db.customers.find({"deleted_at": None}, {"id": 1}):
        if c.get("id"):
            valid_cust_ids.add(c["id"])

    # Scan every non-deleted finalized invoice
    async for inv in database.db.invoices.find({
        "status": "Finalized",
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
    }):
        inv_id = inv.get("id")
        name = (inv.get("customer_name") or "").strip()
        phone = (inv.get("customer_whatsapp") or "").strip()
        existing_cid = inv.get("customer_id") or ""

        # Case 1: customer_id present AND valid — nothing to do
        if existing_cid and existing_cid in valid_cust_ids:
            continue

        if not name and not phone:
            skipped += 1
            continue

        if existing_cid and existing_cid not in valid_cust_ids:
            # Case 2: dangling customer_id (customer was deleted)
            dangling += 1

        try:
            new_doc = {
                "id": str(_uuid.uuid4()),
                "name": name,
                "father_name": inv.get("customer_father_name") or "",
                "contact": phone,
                "address": inv.get("customer_address") or "",
                "city": inv.get("customer_city") or "",
                "state": inv.get("customer_state") or "Gujarat",
                "village": inv.get("customer_village") or "",
                "pincode": inv.get("customer_pincode") or "",
                "aadhar": inv.get("customer_aadhar") or "",
                "pan": inv.get("customer_pan") or "",
                "prefix": inv.get("customer_prefix") or "",
                "birthday": inv.get("customer_birthday") or None,
                "anniversary": inv.get("customer_anniversary") or None,
                "gstin": inv.get("customer_gstin") or None,
                "business_name": inv.get("customer_business_name") or None,
                "deleted_at": None,
                "created_at": get_ist_now_isoformat(),
            }
            # Check if same phone already exists (avoid duplicates across invoices)
            existing = None
            if phone:
                existing = await database.db.customers.find_one({"contact": phone, "deleted_at": None})
            if not existing and name:
                existing = await database.db.customers.find_one({"name": name, "deleted_at": None})

            if existing:
                cust_id = str(existing.get("id", ""))
                linked += 1
            else:
                await database.db.customers.insert_one(new_doc)
                cust_id = new_doc["id"]
                valid_cust_ids.add(cust_id)  # prevent re-creating same customer for multiple invoices
                created += 1

            await database.db.invoices.update_one({"id": inv_id}, {"$set": {"customer_id": cust_id}})
        except Exception as e:
            logging.warning(f"backfill_missing_customers: failed for {inv_id}: {e}")
            skipped += 1

    result = {
        "customers_created": created,
        "invoices_linked_to_existing": linked,
        "dangling_ids_fixed": dangling,
        "skipped_no_name": skipped,
    }
    await create_audit_log(
        action="backfill_customers", resource_type="invoice",
        user=current_user, details=result,
        # Cross-firm admin maintenance over ALL invoices: tag BOTH so the row
        # does not masquerade as NJ activity (audit L3).
        firm_id="BOTH",
    )
    return result


@router.post("/invoices/recalculate-balances")
async def recalculate_all_balances(
    firm_id: Optional[str] = Query(None, description="Limit recalculation to a specific firm (NJ or IE1). Omit to process all firms (admin maintenance)."),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Admin one-shot: recalculate balance_due for all invoices.

    Fixes the historical bug where finalize stored balance_due ignoring advance_amount
    when no pre-existing advance record matched. Run this once after deploy.
    Optionally scope to a specific firm_id (NJ or IE1).

    Cross-firm admin maintenance (no ?firm_id): kept unscoped by owner design,
    so its audit row is tagged BOTH and stays out of both firms' NJ/IE1 views.
    """
    fixed = 0
    skipped = 0
    # Build firm filter if scoped
    if firm_id == "IE1":
        _firm_filter: dict = {"firm_id": "IE1"}
    elif firm_id == "NJ":
        _firm_filter = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    else:
        _firm_filter = {}  # no filter — all firms (intended for admin maintenance)
    async for inv in database.db.invoices.find(_firm_filter):
        invoice_id = inv.get("id")
        if not invoice_id:
            continue
        grand_total = float(inv.get("grand_total", 0) or 0)
        paid_total = _net_invoice_payment_total(inv.get("payments") or [])
        advance = float(inv.get("advance_amount", 0) or 0)
        new_balance = _round_money(max(0.0, grand_total - paid_total - advance))
        old_balance = _round_money(float(inv.get("balance_due", 0) or 0))
        if abs(new_balance - old_balance) > 0.01:
            await database.db.invoices.update_one(
                {"id": invoice_id},
                {"$set": {"balance_due": new_balance, "updated_at": get_ist_now_isoformat()}}
            )
            fixed += 1
            logging.info(f"Recalc {inv.get('invoice_number', invoice_id)}: balance_due {old_balance} → {new_balance}")
        else:
            skipped += 1
    await create_audit_log(
        action="recalculate_balances", resource_type="invoice",
        firm_id=firm_id or "BOTH",
        details={"fixed": fixed, "skipped": skipped}, user=current_user,
    )
    return {"message": f"Done: {fixed} invoices corrected, {skipped} were already correct.", "fixed": fixed, "skipped": skipped}


# ── Reset Invoice Counter ─────────────────────────────────────────────────────


_VALID_INVOICE_FIRMS = {"NJ", "IE1"}


def _invoice_number_prefix(firm_id: str) -> str:
    return "IE1/" if firm_id == "IE1" else "NJ/1/INV/"


def _format_invoice_number_for_firm(firm_id: str, sequence: int) -> str:
    return f"{_invoice_number_prefix(firm_id)}{sequence:04d}"


async def _allocate_next_invoice_number_in_session(firm_id: str, *, session) -> str:
    """Reserve the next unissued firm invoice number in the active transaction."""
    counter_key = f"invoice_number_{firm_id}"
    for _ in range(10_000):
        counter = await database.db.counters.find_one_and_update(
            {"_id": counter_key},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
            session=session,
        )
        invoice_number = _format_invoice_number_for_firm(
            firm_id,
            int(counter["sequence_value"]),
        )
        occupied = await database.db.invoices.find_one(
            {"invoice_number": invoice_number},
            session=session,
        )
        if occupied:
            continue

        audit_logs = getattr(database.db, "audit_logs", None)
        if audit_logs is not None:
            consumed = await audit_logs.find_one(
                {
                    "action": "finalized_to_estimate",
                    "details.old_invoice_number": invoice_number,
                },
                session=session,
            )
            if consumed:
                continue
        return invoice_number

    raise HTTPException(
        status_code=409,
        detail="Invoice counter is too far behind issued numbers. Run Repair Counter and try again.",
    )


def _parse_invoice_sequence(firm_id: str, invoice_number) -> Optional[int]:
    if not invoice_number or not isinstance(invoice_number, str):
        return None
    prefix = _invoice_number_prefix(firm_id)
    if not invoice_number.startswith(prefix):
        return None
    tail = invoice_number[len(prefix):]
    return int(tail) if tail.isdigit() else None


@router.post("/invoices/repair-counter")
async def repair_invoice_counter(
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Safely lower a jumped-ahead invoice counter down to the first unused number.

    The target is the high-water mark across every invoice serial in use, whatever
    its status, plus numbers permanently consumed via finalized-to-estimate. Taking
    only live invoices (the original rule) left the counter below serials a
    cancelled bill still holds, so the allocator had to skip them and the operator
    could not tell which number the next invoice would get. Refuses to run while a
    bill is mid-finalize so it can never race the counter increment. Only moves the
    counter when it disagrees with the true high-water mark. Admin-only, audited.
    """
    firm_id = (firm_id or "NJ").strip()
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Invalid firm.")
    firm_id = verify_firm_access(firm_id, request)
    counter_key = f"invoice_number_{firm_id}"

    if firm_id == "IE1":
        firm_scope: dict = {"firm_id": "IE1"}
    else:
        firm_scope = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}

    in_flight = await database.db.invoices.count_documents({"status": "Finalizing", **firm_scope})
    if in_flight:
        raise HTTPException(status_code=409, detail="A bill is being finalized right now. Wait a moment and try again.")

    counter_doc = await database.db.counters.find_one({"_id": counter_key})
    counter_exists = counter_doc is not None
    current_sequence = int((counter_doc or {}).get("sequence_value", 0) or 0)

    prefix = _invoice_number_prefix(firm_id)
    number_regex = f"^{re.escape(prefix)}\\d+$"
    query = {"invoice_number": {"$regex": number_regex}, **firm_scope}

    highest_sequence = 0
    async for inv in database.db.invoices.find(query, {"invoice_number": 1}):
        seq = _parse_invoice_sequence(firm_id, inv.get("invoice_number"))
        if seq is not None:
            highest_sequence = max(highest_sequence, seq)

    # Honour permanently-consumed numbers: finalized-to-estimate clears invoice_number
    # but that number can never be reissued. Keep the counter at/above them.
    async for log in database.db.audit_logs.find(
        {"action": "finalized_to_estimate", "details.old_invoice_number": {"$exists": True}},
        {"details.old_invoice_number": 1},
    ):
        seq = _parse_invoice_sequence(firm_id, (log.get("details") or {}).get("old_invoice_number"))
        if seq is not None:
            highest_sequence = max(highest_sequence, seq)

    next_number = _format_invoice_number_for_firm(firm_id, highest_sequence + 1)
    if current_sequence == highest_sequence:
        return {
            "message": f"Counter already correct. Next invoice will be {next_number}",
            "changed": False,
            "old_sequence": current_sequence,
            "new_sequence": highest_sequence,
            "next_invoice_number": next_number,
        }

    if counter_exists:
        update_result = await database.db.counters.update_one(
            {"_id": counter_key, "sequence_value": current_sequence},
            {"$set": {"sequence_value": highest_sequence}},
        )
        if update_result.matched_count == 0:
            raise HTTPException(status_code=409, detail="Invoice counter changed while checking. Refresh and try again.")
    else:
        try:
            await database.db.counters.insert_one({"_id": counter_key, "sequence_value": highest_sequence})
        except Exception:
            raise HTTPException(status_code=409, detail="Invoice counter changed while checking. Refresh and try again.")

    await create_audit_log(
        action="repair_invoice_counter",
        resource_type="counter",
        resource_id=counter_key,
        user=current_user,
        firm_id=firm_id,
        details={
            "firm_id": firm_id,
            "old_sequence": current_sequence,
            "new_sequence": highest_sequence,
            "next_invoice_number": next_number,
        },
    )
    return {
        "message": f"Counter repaired. Next invoice will be {next_number}",
        "changed": True,
        "old_sequence": current_sequence,
        "new_sequence": highest_sequence,
        "next_invoice_number": next_number,
    }


@router.post("/invoices/reset-counter")
async def reset_invoice_counter(
    request: Request,
    new_start: int = Query(..., ge=1),
    force: bool = False,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Set the next invoice number for a firm. Refuses to reuse any issued number unless force=true."""
    firm_id = (firm_id or "NJ").strip()
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Invalid firm.")
    firm_id = verify_firm_access(firm_id, request)
    counter_key = f"invoice_number_{firm_id}"

    # Refuse any number already present on an invoice, whatever its status.
    #
    # This mirrors the allocator: `_allocate_next_invoice_number_in_session`
    # increments the counter and skips a serial that any invoice already holds,
    # cancelled included. Counting only live invoices here (the first attempt at
    # this fix) made the endpoint accept 158 while the allocator would walk past
    # it to 161, so the operator set 158 and still did not get 0161. A guard
    # that disagrees with the allocator is worse than no guard.
    #
    # The explicit force flag remains the only opt-in for an exceptional
    # correction.
    if not force:
        firm_scope = (
            {"firm_id": "IE1"}
            if firm_id == "IE1"
            else {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
        )
        highest_sequence = 0
        prefix = _invoice_number_prefix(firm_id)
        number_regex = f"^{re.escape(prefix)}\\d+$"
        async for invoice in database.db.invoices.find(
            {"invoice_number": {"$regex": number_regex}, **firm_scope},
            {"invoice_number": 1},
        ):
            sequence = _parse_invoice_sequence(firm_id, invoice.get("invoice_number"))
            if sequence is not None:
                highest_sequence = max(highest_sequence, sequence)
        async for log in database.db.audit_logs.find(
            {"action": "finalized_to_estimate", "details.old_invoice_number": {"$exists": True}},
            {"details.old_invoice_number": 1},
        ):
            sequence = _parse_invoice_sequence(firm_id, (log.get("details") or {}).get("old_invoice_number"))
            if sequence is not None:
                highest_sequence = max(highest_sequence, sequence)
        if new_start <= highest_sequence:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Cannot reset to {new_start}: invoice numbers through "
                    f"{highest_sequence} are already used. The next free number is "
                    f"{_format_invoice_number_for_firm(firm_id, highest_sequence + 1)}. "
                    "Use that number, or run Repair Counter to set the counter to "
                    "the highest serial already issued."
                ),
            )

    # Set counter to new_start - 1 so first invoice generated gets new_start
    await database.db.counters.update_one(
        {"_id": counter_key},
        {"$set": {"sequence_value": max(0, new_start - 1)}},
        upsert=True
    )
    await create_audit_log(
        action="reset_invoice_counter",
        resource_type="counter",
        resource_id=counter_key,
        user=current_user,
        firm_id=firm_id,
        details={"new_start": new_start, "force": force, "firm_id": firm_id},
    )
    if firm_id == "IE1":
        next_num = f"IE1/{new_start:04d}"
    else:
        next_num = f"NJ/1/INV/{new_start:04d}"
    return {"message": f"Counter reset. Next invoice will be {next_num}"}


@router.post("/invoices/reset-quotation-counter")
async def reset_quotation_counter(
    request: Request,
    new_start: int = 0,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Reset the quotation (estimate) sequential counter for a given firm."""
    firm_id = verify_firm_access(firm_id or "NJ", request)
    counter_key = f"quotation_number_{firm_id}"
    await database.db.counters.update_one(
        {"_id": counter_key},
        {"$set": {"sequence_value": max(0, new_start - 1)}},
        upsert=True
    )
    await create_audit_log(
        action="reset_quotation_counter",
        resource_type="counter",
        resource_id=counter_key,
        user=current_user,
        firm_id=firm_id,
        details={"new_start": new_start, "firm_id": firm_id},
    )
    next_num = f"IE1/QUO/{new_start:04d}" if firm_id == "IE1" else f"NJ/1/QUO/{new_start:04d}"
    return {"message": f"Quotation counter reset. Next estimate will be {next_num}"}


# ── Swap Invoice Numbers ───────────────────────────────────────────────────────

@router.post("/invoices/swap-numbers")
async def swap_invoice_numbers(
    invoice_id_a: str,
    invoice_id_b: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Swap invoice numbers between two finalized invoices. e.g. swap NJ/1/INV/000006 ↔ NJ/1/INV/000012"""
    if invoice_id_a == invoice_id_b:
        raise HTTPException(status_code=400, detail="Cannot swap an invoice with itself")

    inv_a = await database.db.invoices.find_one({"id": invoice_id_a})
    inv_b = await database.db.invoices.find_one({"id": invoice_id_b})

    if not inv_a or not inv_b:
        raise HTTPException(status_code=404, detail="One or both invoices not found")
    # Firm isolation: prevent swapping numbers across firms
    firm_id = firm_id or "NJ"
    for _inv in (inv_a, inv_b):
        _inv_firm = _inv.get("firm_id") or "NJ"
        if firm_id == "IE1":
            if _inv_firm != "IE1":
                raise HTTPException(status_code=404, detail="One or both invoices not found")
        else:
            if _inv_firm == "IE1":
                raise HTTPException(status_code=404, detail="One or both invoices not found")
    if inv_a.get("status") != InvoiceStatus.FINALIZED.value or inv_b.get("status") != InvoiceStatus.FINALIZED.value:
        raise HTTPException(status_code=400, detail="Both invoices must be Finalized to swap numbers")

    num_a = inv_a.get("invoice_number")
    num_b = inv_b.get("invoice_number")
    if not num_a or not num_b:
        raise HTTPException(status_code=400, detail="Both invoices must have assigned invoice numbers")

    # Atomic swap: assign a temporary number first to avoid unique constraint conflict
    temp_num = f"SWAP_TEMP_{invoice_id_a[:8]}"
    await database.db.invoices.update_one({"id": invoice_id_a}, {"$set": {"invoice_number": temp_num}})
    await database.db.invoices.update_one({"id": invoice_id_b}, {"$set": {"invoice_number": num_a}})
    await database.db.invoices.update_one({"id": invoice_id_a}, {"$set": {"invoice_number": num_b}})

    await create_audit_log(
        action="swap_invoice_numbers",
        resource_type="invoice",
        resource_id=invoice_id_a,
        user=current_user,
        firm_id=firm_id,
        details={"invoice_a": invoice_id_a, "invoice_b": invoice_id_b, "num_a": num_a, "num_b": num_b},
    )
    return {"message": f"Swapped: {num_a} ↔ {num_b}", "invoice_a_new_number": num_b, "invoice_b_new_number": num_a}


# ── Finalize Invoice ──────────────────────────────────────────────────────────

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


async def _claim_invoice_stock_items_in_session(
    invoice_id: str,
    barcodes: list[str],
    *,
    session,
) -> list[str]:
    """Claim every stock tag or let the surrounding transaction abort all claims."""
    claimed = []
    now = get_ist_now_isoformat()
    for barcode in barcodes:
        result = await database.db.stock_items.update_one(
            {
                "id": barcode,
                "deleted_at": None,
                "status": "in_stock",
                "invoice_id": None,
                # Legacy/imported stock has no required-workflow flag. New stock always
                # sets it and must be attached_tallied before finalization can claim it —
                # unless an admin explicitly allowed a no-tag sale (allow_no_tag_sale),
                # e.g. imported old stock being sold while its RFID tag is still pending.
                "$or": [
                    {"tag_workflow_required": {"$ne": True}},
                    {"tag_workflow_state": "attached_tallied"},
                    {"tag_workflow_state": "allow_no_tag_sale"},
                ],
            },
            {"$set": {
                "status": "sold",
                "sold_at": now,
                "invoice_id": invoice_id,
            }},
            session=session,
        )
        if result.modified_count != 1:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Stock tag {barcode} is deleted, unavailable, already sold, "
                    "or has not completed RFID verification"
                ),
            )
        claimed.append(barcode)
    # Sold tags leave any stock set they belonged to. When fewer than two unsold
    # pieces remain, dissolve the set so stale "sold together" hints never show.
    set_groups: dict[str, list[int]] = {}
    for barcode in claimed:
        doc = await database.db.stock_items.find_one(
            {"id": barcode}, {"set_group_id": 1, "set_member_tags": 1}, session=session,
        )
        if doc and doc.get("set_group_id"):
            group_id = str(doc["set_group_id"])
            members = set(set_groups.get(group_id, [])) | {int(barcode)}
            members.update(int(t) for t in (doc.get("set_member_tags") or []))
            set_groups[group_id] = sorted(members)
    for group_id, member_tags in set_groups.items():
        remaining = await database.db.stock_items.find({
            "tag_number": {"$in": member_tags},
            "deleted_at": None,
            "invoice_id": None,
            "status": {"$nin": ["sold", "melted"]},
        }, {"tag_number": 1}, session=session).to_list(len(member_tags) or 1)
        remaining_tags = sorted(int(doc["tag_number"]) for doc in remaining)
        sold_out_tags = sorted(set(member_tags) - set(remaining_tags))
        if sold_out_tags:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": sold_out_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
                session=session,
            )
        if len(remaining_tags) >= 2:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": remaining_tags}, "deleted_at": None},
                {"$set": {"set_member_tags": remaining_tags}},
                session=session,
            )
        else:
            await database.db.stock_items.update_many(
                {"tag_number": {"$in": member_tags}},
                {"$set": {"set_group_id": None, "set_member_tags": [], "set_note": None}},
                session=session,
            )
    return claimed


def _normalized_purity(value) -> str:
    normalized = re.sub(r"[^A-Z0-9]", "", str(value or "").upper())
    return normalized.replace("KT", "K")


async def _validate_invoice_stock_records_in_session(items: list[dict], *, session) -> None:
    """Compare every tracked bill line to its authoritative stock record."""
    for item in items:
        barcode = str(item.get("barcode") or "").strip()
        if not barcode or item.get("is_unstock", False):
            continue
        stock = await database.db.stock_items.find_one(
            {"id": barcode, "deleted_at": None},
            session=session,
        )
        if not stock:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} was not found")
        item_id = str(item.get("item_id") or "").strip()
        if item_id and item_id != str(stock.get("id") or ""):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} has a mismatched item identity")
        try:
            billed_weight = float(item.get("net_weight"))
            stock_weight = float(stock.get("net_weight_grams"))
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} has invalid weight data") from exc
        if (
            not math.isfinite(billed_weight)
            or not math.isfinite(stock_weight)
            or abs(billed_weight - stock_weight) > 0.005
        ):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} net weight does not match inventory")
        if _normalized_purity(item.get("purity")) != _normalized_purity(stock.get("purity")):
            raise HTTPException(status_code=409, detail=f"Stock tag {barcode} purity does not match inventory")


async def _normalize_active_advance_in_session(advance: dict, *, session) -> dict:
    """Validate one active credit and persist a missing legacy balance safely."""
    advance_id = str(advance.get("id") or "").strip()
    try:
        original_amount = float(advance.get("amount"))
        used_amount = float(advance.get("used_amount", 0) or 0)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has invalid balance data and requires review",
        ) from exc
    if (
        not advance_id
        or not math.isfinite(original_amount)
        or not math.isfinite(used_amount)
        or original_amount <= 0
        or used_amount < 0
        or used_amount > original_amount + 0.005
    ):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has inconsistent balance data and requires review",
        )

    raw_remaining = advance.get("remaining_amount")
    if raw_remaining is None:
        remaining_amount = _round_money(original_amount - used_amount)
        balance_match: dict = {
            "id": advance_id,
            "status": "Active",
            "amount": advance.get("amount"),
            "$or": [
                {"remaining_amount": {"$exists": False}},
                {"remaining_amount": None},
            ],
        }
        if "used_amount" in advance:
            balance_match["used_amount"] = advance.get("used_amount")
        else:
            balance_match["used_amount"] = {"$exists": False}
        normalized = await database.db.advances.find_one_and_update(
            balance_match,
            {"$set": {
                "remaining_amount": remaining_amount,
                "updated_at": get_ist_now_isoformat(),
            }},
            return_document=True,
            session=session,
        )
        if not normalized:
            raise HTTPException(
                status_code=409,
                detail=f"Advance {advance_id} changed while normalizing its legacy balance",
            )
        advance = normalized
        raw_remaining = normalized.get("remaining_amount")

    try:
        remaining_amount = float(raw_remaining)
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} has invalid remaining balance and requires review",
        ) from exc
    if (
        not math.isfinite(remaining_amount)
        or remaining_amount < 0
        or remaining_amount > original_amount + 0.005
        or abs((remaining_amount + used_amount) - original_amount) > 0.01
    ):
        raise HTTPException(
            status_code=409,
            detail=f"Advance {advance_id} balances do not match its original amount",
        )
    return advance


def _validate_invoice_for_finalization(
    invoice: dict,
    firm_id: str,
    idempotency_key: Optional[str],
) -> bool:
    """Validate a finalization snapshot; return True for an idempotent replay."""
    if firm_id not in {"NJ", "IE1"}:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    inv_firm = invoice.get("firm_id") or "NJ"
    if inv_firm not in {"NJ", "IE1"}:
        raise HTTPException(status_code=409, detail="Invoice has an unsupported firm and requires admin review")
    if (firm_id == "IE1" and inv_firm != "IE1") or (firm_id != "IE1" and inv_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")

    if invoice.get("status") == InvoiceStatus.FINALIZED.value:
        if idempotency_key and invoice.get("finalize_idempotency_key") == idempotency_key:
            return True
        raise HTTPException(status_code=400, detail="Invoice is already finalized")
    if invoice.get("status") not in {
        InvoiceStatus.DRAFT.value,
        InvoiceStatus.ESTIMATE.value,
    }:
        raise HTTPException(status_code=409, detail="Only a live Draft or Estimate can be finalized")
    if not invoice.get("items"):
        raise HTTPException(status_code=400, detail="Cannot finalize an invoice with no items")

    _validate_invoice_stock_lines(invoice.get("items", []))
    _validate_invoice_rate_splits(invoice.get("items", []))
    try:
        grand_total = float(invoice.get("grand_total", 0) or 0)
        advance_amount = float(invoice.get("advance_amount", 0) or 0)
        payment_amounts = [
            float(payment.get("amount", 0) or 0)
            for payment in invoice.get("payments", [])
        ]
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(status_code=400, detail="Invoice contains an invalid money amount") from exc
    if (
        not math.isfinite(grand_total)
        or not math.isfinite(advance_amount)
        or grand_total < 0
        or advance_amount < 0
        or any(not math.isfinite(amount) or amount < 0 for amount in payment_amounts)
    ):
        raise HTTPException(status_code=400, detail="Invoice money amounts must be finite and non-negative")
    if advance_amount > grand_total:
        raise HTTPException(status_code=400, detail="Advance cannot exceed the invoice total")
    if advance_amount > 0 and not invoice.get("customer_id"):
        raise HTTPException(status_code=400, detail="Select a customer before applying an advance")

    # Audit F4: count NET payments (amount minus refunded_amount), exactly like
    # the correction/append paths (_net_invoice_payment_total). Summing gross
    # amounts blocked fully-paid bills that carried a partial refund.
    payments_total = _net_invoice_payment_total(invoice.get("payments", []))
    max_payable = grand_total - advance_amount
    if payments_total > max_payable + 1:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Payments (₹{payments_total:.2f}) exceed payable amount "
                f"(₹{max_payable:.2f}). Please correct the payment amounts."
            ),
        )
    return False


_HUID_TOUCH_TO_PURITY = {"916": "916", "833": "833", "750": "750"}
_HUID_CODE_RE = re.compile(r"^[A-Z0-9]{6}$")


async def _clear_huid_codes_from_stock(stock: dict, codes: set, *, session=None) -> list:
    """Take already-released HUID codes off a stock item's pieces.

    Owner rule: a HUID lives in exactly one place. Once it is handed to the
    HUID Manager it must leave the piece, otherwise the same HUID sits on a sold
    product AND is offered for import - a duplicate. The codes are remembered in
    released_huids so a cancelled sale can pull them back.
    """
    if not codes or not stock:
        return []
    removed: list = []
    new_pieces: list = []
    for piece in (stock.get("huids") or []):
        code = str(piece.get("huid") or "").strip().upper()
        if code and code in codes:
            removed.append(code)
            new_pieces.append({**piece, "huid": "", "issue_date": None, "centre": None,
                               "category": None, "bis_july2026": False})
        else:
            new_pieces.append(piece)
    if not removed:
        return []
    summary = ",".join(p["huid"] for p in new_pieces if p.get("huid")) or None
    released = list(dict.fromkeys([*(stock.get("released_huids") or []), *removed]))
    await database.db.stock_items.update_one(
        {"id": stock.get("id")},
        {"$set": {"huids": new_pieces, "huid": summary, "released_huids": released}},
        session=session,
    )
    return removed


async def _pull_released_huids_back(stock: dict, *, session=None) -> list:
    """On a cancelled sale, bring a piece's released HUIDs back from the Manager.

    A code that is no longer in the Manager has already been used by another
    product; it is deliberately left there so one HUID never ends up on two
    pieces.
    """
    codes = [str(c).strip().upper() for c in (stock.get("released_huids") or []) if c]
    if not codes:
        return []
    restored: list = []
    for code in codes:
        entry = await database.db.huid_entries.find_one(
            {"huid": code, "deleted_at": None}, {"id": 1}, session=session
        )
        if not entry:
            continue
        await database.db.huid_entries.delete_one({"id": entry["id"]}, session=session)
        restored.append(code)
    pieces = list(stock.get("huids") or [])
    pool = list(restored)
    for index, piece in enumerate(pieces):
        if pool and not str(piece.get("huid") or "").strip():
            pieces[index] = {**piece, "huid": pool.pop(0)}
    summary = ",".join(p["huid"] for p in pieces if p.get("huid")) or None
    if restored:
        await database.db.stock_items.update_one(
            {"id": stock.get("id")},
            {"$set": {"huids": pieces, "huid": summary}, "$unset": {"released_huids": ""}},
            session=session,
        )
    else:
        await database.db.stock_items.update_one(
            {"id": stock.get("id")}, {"$unset": {"released_huids": ""}}, session=session
        )
    return restored


async def _push_sold_huids_to_manager(invoice: dict, current_user: dict) -> None:
    """Move each sold piece's HUID into the HUID Manager library on an IE1 sale.

    Owner rule: on an IE1 sale the piece's HUID goes to the HUID Manager so
    another product can use it, and it leaves the piece - never in two places.
    Fully additive and error-swallowed: never touches financial fields, never
    raises, and is idempotent (a HUID already in the library is left untouched).
    NJ sales are skipped because the HUID already prints on the NJ invoice.
    """
    try:
        if (invoice.get("firm_id") or "NJ") != "IE1":
            return
        barcodes = _invoice_stock_barcodes(invoice.get("items", []))
        if not barcodes:
            return
        now = get_ist_now_isoformat()
        for barcode in barcodes:
            stock = await database.db.stock_items.find_one({"id": barcode})
            if not stock:
                continue
            pushed_for_stock: list = []
            touch = str(stock.get("touch") or "").strip()
            purity = _HUID_TOUCH_TO_PURITY.get(huid_touch_for_stock(touch))
            category = str(stock.get("category") or "Uncategorised").strip() or "Uncategorised"
            for piece in (stock.get("huids") or []):
                code = str(piece.get("huid") or "").strip().upper()
                if not code or not _HUID_CODE_RE.match(code):
                    continue
                if piece.get("bis_july2026"):
                    continue
                if purity is None:
                    continue
                existing = await database.db.huid_entries.find_one(
                    {"huid": code, "deleted_at": None}
                )
                if existing:
                    continue
                weight = float(piece.get("weight_grams") or 0) or float(stock.get("net_weight_grams") or 0)
                piece_category = str(piece.get("category") or "").strip() or category
                doc = {
                    "id": str(__import__("uuid").uuid4()),
                    "huid": code,
                    "weight_grams": round(weight, 3),
                    "purity": purity,
                    "category": piece_category[:100],
                    "centre": piece.get("centre") or None,
                    "issue_date": piece.get("issue_date") or now.split("T")[0],
                    "notes": f"Auto-added from sale {invoice.get('invoice_number') or invoice.get('id')}",
                    "created_by": current_user.get("username"),
                    "created_by_name": current_user.get("full_name"),
                    "created_at": now,
                    "updated_at": None,
                    "updated_by": None,
                    "deleted_at": None,
                    "deleted_by": None,
                }
                try:
                    await database.db.huid_entries.insert_one(doc)
                    pushed_for_stock.append(code)
                except Exception:
                    continue
            # The HUID now lives in the Manager, so take it off the piece.
            if pushed_for_stock:
                await _clear_huid_codes_from_stock(stock, set(pushed_for_stock))
    except Exception as huid_error:
        logging.warning(
            "HUID Manager push after sale of invoice %s failed: %s",
            invoice.get("id"),
            huid_error,
        )


async def _finalize_invoice_in_transaction(
    invoice_id: str,
    firm_id: str,
    idempotency_key: Optional[str],
    current_user: dict,
    *,
    session,
) -> tuple[dict, bool]:
    """Finalize one invoice using only writes owned by the supplied transaction."""
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if _validate_invoice_for_finalization(existing, firm_id, idempotency_key):
        return existing, True

    locked = await database.db.invoices.find_one_and_update(
        {
            "id": invoice_id,
            "deleted_at": None,
            "status": {"$in": [InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value]},
        },
        {"$set": {"status": "Finalizing", "updated_at": get_ist_now_isoformat()}},
        return_document=True,
        session=session,
    )
    if not locked:
        raise HTTPException(status_code=409, detail="Invoice is already being finalized")

    await _validate_invoice_stock_records_in_session(existing.get("items", []), session=session)
    if firm_id == "IE1":
        await _consume_ie1_huid_sale_approval_in_session(
            existing,
            current_user,
            session=session,
        )
    barcodes = _invoice_stock_barcodes(existing.get("items", []))
    await _claim_invoice_stock_items_in_session(invoice_id, barcodes, session=session)

    invoice_firm = locked.get("firm_id") or "NJ"
    invoice_number = await _allocate_next_invoice_number_in_session(
        invoice_firm,
        session=session,
    )

    requested_advance = float(existing.get("advance_amount", 0) or 0)
    advance_breakdown: list[dict] = []
    if requested_advance > 0:
        customer_id = existing["customer_id"]
        # Owner decision (2026-09-29): advances are usable ACROSS firms, so this
        # query is deliberately firm-agnostic. It used to filter to the invoice's
        # own firm, which contradicted both the owner's rule and the shared
        # allocator in _allocate_invoice_advances_in_session (which never filtered).
        # Each advance still carries firm_id, and the breakdown snapshot below
        # records it, so cancelling the bill returns the money to the firm it
        # actually came from.
        active_advances = await database.db.advances.find(
            {
                "customer_id": customer_id,
                "status": "Active",
            },
            session=session,
        ).sort("created_at", 1).to_list(None)
        active_advances = [
            await _normalize_active_advance_in_session(advance, session=session)
            for advance in active_advances
        ]
        available = sum(
            float(advance.get("remaining_amount", 0) or 0)
            for advance in active_advances
        )
        if not math.isfinite(available):
            raise HTTPException(
                status_code=409,
                detail="Customer advance balances cannot be totaled and require review",
            )

        advance_payment_method = existing.get("advance_payment_method")
        if available < requested_advance and advance_payment_method:
            shortfall = _round_money(requested_advance - available)
            new_advance = {
                "id": str(__import__("uuid").uuid4()),
                "customer_id": customer_id,
                "customer_name": existing.get("customer_name", ""),
                "customer_phone": existing.get("customer_whatsapp") or existing.get("customer_phone") or "",
                "amount": shortfall,
                "remaining_amount": shortfall,
                "used_amount": 0,
                "payment_method": advance_payment_method,
                "reference_number": existing.get("advance_reference"),
                "status": "Active",
                "used_in_invoices": [],
                "notes": f"Auto-recorded from POS during finalization of {invoice_number}",
                "created_at": get_ist_now_isoformat(),
                "created_by": str(current_user.get("id", current_user.get("_id", ""))),
                "source": "pos_inline",
                "source_invoice_id": invoice_id,
                "firm_id": invoice_firm,
            }
            await database.db.advances.insert_one(new_advance, session=session)
            active_advances.append(new_advance)

        remaining_to_deduct = requested_advance
        for advance in active_advances:
            if remaining_to_deduct <= 0:
                break
            advance_remaining = float(
                advance.get("remaining_amount", advance.get("amount", 0)) or 0
            )
            deduct = min(remaining_to_deduct, advance_remaining)
            if deduct <= 0:
                continue
            updated_advance = await database.db.advances.find_one_and_update(
                {
                    "id": advance["id"],
                    "status": "Active",
                    "remaining_amount": {"$gte": deduct},
                    "used_in_invoices": {"$ne": invoice_id},
                },
                {
                    "$inc": {"remaining_amount": -deduct, "used_amount": deduct},
                    "$addToSet": {"used_in_invoices": invoice_id},
                    "$set": {"updated_at": get_ist_now_isoformat()},
                },
                return_document=True,
                session=session,
            )
            if not updated_advance:
                continue
            if float(updated_advance.get("remaining_amount", 0) or 0) <= 0:
                # Owner policy: fully consumed advances are purged immediately.
                await database.db.advances.delete_one(
                    {"id": advance["id"], "remaining_amount": {"$lte": 0}},
                    session=session,
                )
            # Record the source firm so a later cancellation recreates the advance
            # in the firm it came from, not the invoice's firm.
            advance_breakdown.append({
                "advance_id": advance["id"],
                "amount": deduct,
                "firm_id": advance.get("firm_id") or "NJ",
            })
            remaining_to_deduct = _round_money(remaining_to_deduct - deduct)

        if remaining_to_deduct > 0:
            raise HTTPException(
                status_code=409,
                detail="The requested customer advance is no longer available. Refresh and try again.",
            )

    requested_udhar = float(existing.get("udhar_amount", 0) or 0)
    if requested_udhar > 0:
        customer_id = existing["customer_id"]
        new_debit = {
            "id": str(uuid.uuid4()),
            "customer_id": customer_id,
            "customer_name": existing.get("customer_name", ""),
            "customer_phone": existing.get("customer_whatsapp") or existing.get("customer_phone") or "",
            "invoice_id": invoice_id,
            "invoice_number": invoice_number,
            "amount": requested_udhar,
            "remaining_amount": requested_udhar,
            "used_amount": 0.0,
            "description": f"Udhar carried forward from invoice {invoice_number}",
            "status": "Active",
            "created_at": get_ist_now_isoformat(),
            "created_by": str(current_user.get("id", current_user.get("_id", ""))),
            "firm_id": invoice_firm,
        }
        await database.db.customer_debits.insert_one(new_debit, session=session)

    # Audit F4/F5: net payments (refunds deducted) and Decimal HALF-UP paise.
    # Python round() stored 9.62 for an exact 9.625 tie instead of 9.63.
    payments_total = _net_invoice_payment_total(existing.get("payments", []))
    corrected_balance = _round_money(
        max(0.0, float(existing.get("grand_total", 0) or 0) - payments_total - requested_advance)
    )
    udhar_amount = float(existing.get("udhar_amount", 0) or 0)
    final_values = {
        "status": InvoiceStatus.FINALIZED.value,
        "invoice_number": invoice_number,
        "firm_id": invoice_firm,
        "advance_breakdown": advance_breakdown,
        "advance_amount": requested_advance,
        "udhar_amount": udhar_amount,
        "balance_due": corrected_balance,
        "updated_at": get_ist_now_isoformat(),
    }
    if idempotency_key:
        final_values["finalize_idempotency_key"] = idempotency_key
    final_result = await database.db.invoices.update_one(
        {"id": invoice_id, "deleted_at": None, "status": "Finalizing"},
        {"$set": final_values},
        session=session,
    )
    if final_result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Invoice changed while it was being finalized")

    updated = await database.db.invoices.find_one({"id": invoice_id}, session=session)
    if not updated:
        raise HTTPException(status_code=409, detail="Finalized invoice could not be reloaded")
    return updated, False


@router.put("/invoices/{invoice_id}/finalize")
async def finalize_invoice(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_finalize)
):
    """Finalize an invoice, its stock and advance as one durable operation."""
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip() or None
    if idempotency_key and len(idempotency_key) > 200:
        raise HTTPException(status_code=400, detail="Idempotency-Key is too long")

    firm_id = verify_firm_access(firm_id or "NJ", request)
    existing = await database.db.invoices.find_one({
        "id": invoice_id,
        "deleted_at": None,
    })
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if _validate_invoice_for_finalization(existing, firm_id, idempotency_key):
        return sanitize_doc(existing)

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail="Invoice safety transaction is unavailable; invoice was not finalized",
        )
    try:
        async with await client.start_session() as session:
            updated, replayed = await session.with_transaction(
                lambda active_session: _finalize_invoice_in_transaction(
                    invoice_id,
                    firm_id,
                    idempotency_key,
                    current_user,
                    session=active_session,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Finalize transaction failed for invoice %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Finalization failed safely; no stock, invoice number, or advance was changed. Please try again.",
        ) from exc

    if not replayed:
        try:
            invoice_number = updated.get("invoice_number")
            for entry in updated.get("advance_breakdown", []):
                await create_audit_log(
                    action="use",
                    resource_type="advance",
                    resource_id=entry.get("advance_id", ""),
                    user=current_user,
                    details={
                        "amount": entry.get("amount", 0),
                        "invoice_number": invoice_number,
                        "invoice_id": invoice_id,
                    },
                    firm_id=firm_id,
                )
            auto_advance = await database.db.advances.find_one({
                "source_invoice_id": invoice_id,
                "source": "pos_inline",
            })
            if auto_advance:
                await create_audit_log(
                    action="create",
                    resource_type="advance",
                    resource_id=auto_advance["id"],
                    user=current_user,
                    details={
                        "amount": auto_advance.get("amount", 0),
                        "source": "pos_inline",
                        "invoice_number": invoice_number,
                        "auto_created": True,
                    },
                    firm_id=firm_id,
                )
            await create_audit_log(
                action="finalize",
                resource_type="invoice",
                resource_id=invoice_id,
                user=current_user,
                details={
                    "invoice_number": invoice_number,
                    "grand_total": updated.get("grand_total"),
                },
                firm_id=firm_id,
            )
        except Exception as audit_error:
            logging.warning(
                "Post-commit audit failed for finalized invoice %s: %s",
                invoice_id,
                audit_error,
            )
        await _push_sold_huids_to_manager(updated, current_user)

        # Thank the customer on WhatsApp. Fire-and-forget: the invoice is
        # already committed, so a CRM outage must never affect it. WACRM only
        # sends this inside the 24h window; otherwise it records a skip.
        try:
            from app.services.wacrm_service import send_invoice_event

            phone = (updated.get("customer_phone") or "").strip()
            if not phone and updated.get("customer_id"):
                customer = await database.db.customers.find_one(
                    {"id": updated.get("customer_id")}
                )
                phone = ((customer or {}).get("contact") or "").strip()
            if phone:
                name = (updated.get("customer_name") or "").strip()
                greeting = f" {name}" if name else ""
                invoice_number_text = updated.get("invoice_number") or ""
                message = (
                    f"નમસ્તે{greeting}! નવરંગ જ્વેલર્સમાંથી ખરીદી બદલ આભાર 🙏\n"
                    f"તમારો બિલ {invoice_number_text} તૈયાર છે. "
                    "કંઈ પણ જોઈએ તો આ જ નંબર પર લખો."
                )
                import asyncio

                asyncio.create_task(
                    send_invoice_event(
                        invoice=updated,
                        phone=phone,
                        message=message,
                    )
                )
        except Exception as thank_you_error:  # noqa: BLE001
            logging.warning(
                "Invoice WhatsApp thank-you skipped for %s: %s",
                invoice_id,
                thank_you_error,
            )

    return sanitize_doc(updated)


# ── Convert Draft to Estimate ─────────────────────────────────────────────────

@router.put("/invoices/{invoice_id}/to-estimate")
async def convert_to_estimate(
    invoice_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_manage_estimates)
):
    """Convert a draft invoice to an Estimate (quotation queue)"""
    existing = await database.db.invoices.find_one({"id": invoice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    inv_firm = existing.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    # Accept Draft (first conversion) OR Estimate (idempotent re-save from POS resume).
    # Rejecting an already-Estimate here used to 400 on every re-save, and the frontend's
    # older demote-to-Draft-first workaround could strand the invoice as a Draft if this
    # call failed. Finalized/Cancelled/Finalizing are still not eligible.
    if existing.get("status") not in [InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value]:
        raise HTTPException(status_code=400, detail="Only draft or estimate invoices can be queued")

    # BUG 10 FIX: Use atomic counter for queue_order instead of MAX query.
    # Two concurrent to-estimate requests would both see the same "last" and
    # assign the same queue_order, making two estimates appear at the same position.
    # Idempotent: keep the existing queue position when re-saving an Estimate so it
    # doesn't jump to the end of the pending queue each time it's edited.
    next_order = existing.get("queue_order")
    if next_order is None:
        counter = await database.db.counters.find_one_and_update(
            {"_id": "estimate_queue_order"},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
        )
        next_order = counter["sequence_value"]

    # Assign a quotation number from a firm-specific counter.
    # Format: NJ/1/QUO/0001 (NJ) or IE1/QUO/0001 (IE1)
    # Only assign if not already present (idempotent on retry).
    quotation_number = existing.get("quotation_number")
    if not quotation_number:
        q_counter_key = f"quotation_number_{firm_id}"
        q_counter = await database.db.counters.find_one_and_update(
            {"_id": q_counter_key},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
        )
        q_seq = q_counter["sequence_value"]
        quotation_number = f"IE1/QUO/{q_seq:04d}" if firm_id == "IE1" else f"NJ/1/QUO/{q_seq:04d}"

    await database.db.invoices.update_one(
        {"id": invoice_id},
        {"$set": {
            "status": InvoiceStatus.ESTIMATE.value,
            "queue_order": next_order,
            "quotation_number": quotation_number,
            "updated_at": get_ist_now_isoformat(),
        }}
    )
    updated = await database.db.invoices.find_one({"id": invoice_id})
    await create_audit_log(
        action="convert_to_estimate",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=firm_id,
        details={"queue_order": next_order, "quotation_number": quotation_number, "grand_total": existing.get("grand_total")},
    )
    return sanitize_doc(updated)


# ── Convert Invoice between firm series (NJ ↔ IE1) ────────────────────────────

def _convert_firm_money(inv: dict, target_firm: str) -> dict:
    """Rebuild per-item GST + invoice totals for the target firm.

    target == "NJ"  → add 3% GST (CGST 1.5% + SGST 1.5%, intra-state default).
    target == "IE1" → strip all GST (IE1 is tax-free / no HSN).

    Rebuilt from each line item's TRUE pre-tax base (`total_value_before_tax`),
    NOT from the ambiguous invoice-level `subtotal` — see BUG-035. This mirrors
    the POS `calcItem`/totals math exactly. Raises ValueError on any
    inconsistency so the caller can bail without mutating money.
    """
    items = inv.get("items", []) or []
    add_gst = target_firm == "NJ"
    new_items: list = []
    gross = 0.0
    cgst_sum = 0.0
    sgst_sum = 0.0
    for raw in items:
        it = dict(raw)
        base = it.get("total_value_before_tax")
        if base is None:
            base = (
                float(it.get("metal_value") or 0)
                + float(it.get("ghat_amount") or 0)
                + float(it.get("making_charge_amount") or 0)
                + float(it.get("addons_total") or 0)
            )
        base = _round_money(float(base or 0))
        if base < 0:
            raise ValueError("negative item base")
        cgst = _round_money(base * 0.015) if add_gst else 0.0
        sgst = _round_money(base * 0.015) if add_gst else 0.0
        it["cgst_amount"] = cgst
        it["sgst_amount"] = sgst
        it["igst_amount"] = 0.0  # convert defaults to intra-state/none; operator sets IGST in POS if needed
        it["total_value_before_tax"] = base
        it["total_value"] = _round_money(base + cgst + sgst)
        gross += it["total_value"]
        cgst_sum += cgst
        sgst_sum += sgst
        new_items.append(it)

    gross = _round_money(gross)
    disc_pct = inv.get("discount_percent")
    if disc_pct:
        discount = _round_money(gross * float(disc_pct) / 100.0)
    else:
        discount = _round_money(float(inv.get("discount_amount") or 0))
    discount = max(0.0, min(discount, gross))
    after_discount = max(0.0, gross - discount)
    udhar = float(inv.get("udhar_amount", 0) or 0)
    # Half-up rounding to match JS Math.round (POS). Python round() is banker's
    # rounding (X.5 → nearest even), which would diverge by ₹1 on exact X.50 totals.
    # after_discount is always >= 0 here, so int(x + 0.5) is exact half-up parity.
    grand_total = float(int(after_discount + udhar + 0.5))  # POS: Math.round(afterDiscount + udharAmount)
    round_off = _round_money(grand_total - after_discount - udhar)
    subtotal = _round_money(
        sum(i["total_value"] - i["cgst_amount"] - i["sgst_amount"] for i in new_items)
    )
    if items and grand_total <= 0:
        raise ValueError("non-positive grand_total")

    paid = _net_invoice_payment_total(inv.get("payments") or [])
    advance = float(inv.get("advance_amount") or 0)
    balance_due = _round_money(max(0.0, grand_total - advance - paid))

    return {
        "items": new_items,
        "subtotal": subtotal,
        "discount_amount": discount,
        "tax_details": {
            "cgst_percent": 1.5 if add_gst else 0,
            "cgst_amount": _round_money(cgst_sum),
            "sgst_percent": 1.5 if add_gst else 0,
            "sgst_amount": _round_money(sgst_sum),
            "igst_percent": 0,
            "igst_amount": 0.0,
            "total_tax": _round_money(cgst_sum + sgst_sum),
        },
        "grand_total": grand_total,
        "round_off": round_off,
        "balance_due": balance_due,
        "udhar_amount": _round_money(udhar),
    }


@router.put("/invoices/{invoice_id}/convert-firm")
async def convert_invoice_firm(
    invoice_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Move a Draft/Estimate invoice between firm series (NJ ↔ IE1).

    Admin-only. Target firm = opposite of the invoice's current firm.
    Recomputes GST: → NJ adds 3% (CGST+SGST); → IE1 strips tax.
    Hard-blocked on Finalized invoices (they hold a locked, sequential
    invoice_number — moving firms would corrupt the number series). No
    invoice counter is touched here, so there is zero series-corruption risk.
    """
    existing = await database.db.invoices.find_one({"id": invoice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")
    status = existing.get("status")
    if status not in (InvoiceStatus.DRAFT.value, InvoiceStatus.ESTIMATE.value):
        raise HTTPException(status_code=400, detail="Only drafts/estimates can change firm")

    source_firm = existing.get("firm_id") or "NJ"
    target_firm = "NJ" if source_firm == "IE1" else "IE1"

    # Recompute money for the target firm. Any inconsistency → bail, money untouched.
    try:
        money = _convert_firm_money(existing, target_firm)
    except Exception as _e:  # noqa: BLE001 — bail safely on any recompute issue
        logging.warning("[convert-firm] recompute failed on %s: %s", invoice_id, _e)
        raise HTTPException(
            status_code=422,
            detail="Could not recompute totals — open in POS, re-save, then retry",
        )

    set_fields = {"firm_id": target_firm, "updated_at": get_ist_now_isoformat(), **money}

    # Atomic guarded flip — a concurrent finalize/convert can't race past this.
    firm_guard = (
        {"firm_id": "IE1"}
        if source_firm == "IE1"
        else {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    )
    result = await database.db.invoices.find_one_and_update(
        {"id": invoice_id, "status": status, **firm_guard},
        {"$set": set_fields},
        return_document=True,
    )
    if not result:
        raise HTTPException(status_code=409, detail="Invoice changed — refresh and retry")

    # Estimates carry a firm-prefixed quotation_number — reissue under the target counter.
    # Done AFTER the guarded flip succeeds, so a lost race never leaks a counter value.
    old_quotation = existing.get("quotation_number")
    new_quotation = None
    if status == InvoiceStatus.ESTIMATE.value:
        q_counter_key = f"quotation_number_{target_firm}"
        q_counter = await database.db.counters.find_one_and_update(
            {"_id": q_counter_key},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
        )
        q_seq = q_counter["sequence_value"]
        new_quotation = (
            f"IE1/QUO/{q_seq:04d}" if target_firm == "IE1" else f"NJ/1/QUO/{q_seq:04d}"
        )
        await database.db.invoices.update_one(
            {"id": invoice_id},
            {"$set": {"quotation_number": new_quotation, "updated_at": get_ist_now_isoformat()}},
        )
        result["quotation_number"] = new_quotation

    await create_audit_log(
        action="convert_firm",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=target_firm,
        details={
            "from_firm": source_firm,
            "to_firm": target_firm,
            "status": status,
            "old_quotation_number": old_quotation,
            "new_quotation_number": new_quotation,
            "old_grand_total": existing.get("grand_total"),
            "new_grand_total": money.get("grand_total"),
        },
    )
    return sanitize_doc(result)


# ── Convert Finalized Invoice → Estimate ──────────────────────────────────────

async def _convert_finalized_to_estimate_in_transaction(
    invoice_id: str,
    firm_id: str,
    *,
    session,
) -> tuple[dict, str]:
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    existing = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        session=session,
    )
    if not existing:
        raise HTTPException(status_code=409, detail="Invoice is no longer finalized")
    invoice_firm = existing.get("firm_id") or "NJ"
    if (firm_id == "IE1" and invoice_firm != "IE1") or (firm_id != "IE1" and invoice_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")
    if _has_verified_cashfree_payment(existing):
        raise HTTPException(
            status_code=409,
            detail="An invoice with a verified Cashfree payment cannot be reverted to Estimate.",
        )
    blocking_cashfree = await database.db.cashfree_payment_requests.find_one(
        {
            "invoice_id": invoice_id,
            "firm_id": "NJ",
            "status": {"$in": ["ACTIVE", "VERIFIED_PENDING_POST", "REVIEW_REQUIRED"]},
        },
        session=session,
    )
    if blocking_cashfree:
        raise HTTPException(
            status_code=409,
            detail="Resolve the Cashfree payment request before reverting this invoice to Estimate.",
        )

    await _restore_invoice_stock_in_session(existing, session=session)
    await _restore_invoice_advances_in_session(existing, session=session)

    queue_counter = await database.db.counters.find_one_and_update(
        {"_id": "estimate_queue_order"},
        {"$inc": {"sequence_value": 1}},
        upsert=True,
        return_document=True,
        session=session,
    )
    quotation_number = existing.get("quotation_number")
    if not quotation_number:
        quotation_counter = await database.db.counters.find_one_and_update(
            {"_id": f"quotation_number_{invoice_firm}"},
            {"$inc": {"sequence_value": 1}},
            upsert=True,
            return_document=True,
            session=session,
        )
        sequence = quotation_counter["sequence_value"]
        quotation_number = (
            f"IE1/QUO/{sequence:04d}"
            if invoice_firm == "IE1"
            else f"NJ/1/QUO/{sequence:04d}"
        )

    old_invoice_number = existing.get("invoice_number", "")
    result = await database.db.invoices.update_one(
        {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
        {
            "$set": {
                "status": InvoiceStatus.ESTIMATE.value,
                "queue_order": queue_counter["sequence_value"],
                "quotation_number": quotation_number,
                "updated_at": get_ist_now_isoformat(),
            },
            "$unset": {"invoice_number": "", "finalize_idempotency_key": ""},
        },
        session=session,
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Invoice changed while reverting to Estimate")
    updated = await database.db.invoices.find_one({"id": invoice_id}, session=session)
    if not updated:
        raise HTTPException(status_code=409, detail="Estimate could not be reloaded")
    return updated, old_invoice_number


@router.put("/invoices/{invoice_id}/finalized-to-estimate")
async def convert_finalized_to_estimate(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Revert a Finalized invoice back to Estimate (pending quotation queue).

    Admin-only. Full rollback:
      1. Stock items restored to "in_stock"
      2. Advance amounts restored (uses advance_breakdown for accuracy)
      3. invoice_number cleared — that sequential number is permanently consumed
         (creates a gap in the sequence; acceptable for admin correction)
      4. Status set to Estimate with a new queue_order and quotation_number

    The released invoice number CANNOT be reclaimed. Audited.
    """
    existing = await database.db.invoices.find_one({"id": invoice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Firm isolation — mirrors delete_invoice
    firm_id = (firm_id or "NJ").strip()
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = existing.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    if existing.get("status") != InvoiceStatus.FINALIZED.value:
        raise HTTPException(
            status_code=400,
            detail=f"Only Finalized invoices can be converted to Estimate. "
                   f"Current status: '{existing.get('status')}'.",
        )

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    try:
        async with await client.start_session() as session:
            updated, old_invoice_number = await session.with_transaction(
                lambda active_session: _convert_finalized_to_estimate_in_transaction(
                    invoice_id,
                    firm_id,
                    session=active_session,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Finalized-to-estimate transaction failed for %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Revert failed safely; stock and advance money were not changed.",
        ) from exc

    try:
        await create_audit_log(
            action="finalized_to_estimate",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            details={
                "old_invoice_number": old_invoice_number,
                "quotation_number": updated.get("quotation_number"),
                "grand_total": existing.get("grand_total"),
                "customer_name": existing.get("customer_name"),
            },
            firm_id=firm_id,
        )
    except Exception as audit_error:
        logging.warning(
            "Post-commit finalized-to-estimate audit failed for invoice %s: %s",
            invoice_id,
            audit_error,
        )

    return sanitize_doc(updated)


# ── Reorder Quotation Queue ──────────────────────────────────────────────────

@router.put("/invoices/queue/reorder")
async def reorder_queue(
    order: List[str],
    current_user: dict = Depends(require_billing_manage_estimates)
):
    """Reorder the quotation queue. Body is a list of invoice IDs in new order."""
    if len(order) > 200:
        raise HTTPException(status_code=400, detail="Cannot reorder more than 200 invoices at once")
    if len(order) != len(set(order)):
        raise HTTPException(status_code=400, detail="Duplicate invoice IDs in reorder request")
    updated_count = 0
    for idx, inv_id in enumerate(order):
        result = await database.db.invoices.update_one(
            {"id": inv_id, "status": InvoiceStatus.ESTIMATE.value},
            {"$set": {"queue_order": idx + 1}}
        )
        if result.matched_count > 0:
            updated_count += 1
    return {"message": f"Reordered {updated_count} of {len(order)} invoices"}


# ── Bill Connection ───────────────────────────────────────────────────────────

@router.post("/invoices/{invoice_id}/connect/{target_id}")
async def connect_bills(
    invoice_id: str,
    target_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_manage_estimates)
):
    """Link two invoices together (family split billing)"""
    if invoice_id == target_id:
        raise HTTPException(status_code=400, detail="Cannot connect a bill to itself")

    inv1 = await database.db.invoices.find_one({"id": invoice_id})
    inv2 = await database.db.invoices.find_one({"id": target_id})
    if not inv1 or not inv2:
        raise HTTPException(status_code=404, detail="One or both invoices not found")
    # Firm isolation: both invoices must belong to the requested firm
    firm_id = firm_id or "NJ"
    for _inv in (inv1, inv2):
        _inv_firm = _inv.get("firm_id") or "NJ"
        if firm_id == "IE1":
            if _inv_firm != "IE1":
                raise HTTPException(status_code=404, detail="One or both invoices not found")
        else:
            if _inv_firm == "IE1":
                raise HTTPException(status_code=404, detail="One or both invoices not found")

    # Add connection both ways (bidirectional)
    await database.db.invoices.update_one(
        {"id": invoice_id},
        {"$addToSet": {"connected_bills": target_id}}
    )
    await database.db.invoices.update_one(
        {"id": target_id},
        {"$addToSet": {"connected_bills": invoice_id}}
    )
    return {"message": f"Connected {inv1.get('invoice_number', invoice_id)} ↔ {inv2.get('invoice_number', target_id)}"}




async def _restore_deleted_invoice_in_transaction(
    invoice_id: str,
    firm_id: str,
    restore_stock_as_sold: bool,
    current_user: dict,
    *,
    session,
) -> dict:
    """Restore a soft-deleted invoice and optionally re-mark stock as sold."""
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    
    invoice = await database.db.invoices.find_one(
        {"id": invoice_id, "deleted_at": {"$ne": None}, "status": InvoiceStatus.CANCELLED.value},
        session=session,
    )
    if not invoice:
        raise HTTPException(status_code=404, detail="Deleted invoice not found")
    
    invoice_firm = invoice.get("firm_id") or "NJ"
    if (firm_id == "IE1" and invoice_firm != "IE1") or (firm_id != "IE1" and invoice_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")
    
    # Verify stock can be re-sold if requested
    if restore_stock_as_sold:
        for item in invoice.get("items", []):
            if not item.get("barcode") or item.get("is_unstock", False):
                continue
            stock = await database.db.stock_items.find_one(
                {"id": str(item["barcode"]), "deleted_at": None},
                session=session
            )
            if not stock:
                raise HTTPException(
                    status_code=409,
                    detail=f"Stock tag {item['barcode']} no longer exists"
                )
            if stock.get("status") not in ["in_stock", "pending_hallmark"]:
                raise HTTPException(
                    status_code=409,
                    detail=f"Stock tag {item['barcode']} is {stock.get('status')}, cannot be marked as sold"
                )
            # Check if already sold in another invoice
            if stock.get("invoice_id") and stock.get("invoice_id") != invoice_id:
                raise HTTPException(
                    status_code=409,
                    detail=f"Stock tag {item['barcode']} is already sold in another invoice"
                )
    
    # Verify advances can be re-deducted
    for entry in invoice.get("advance_breakdown", []):
        advance_id = entry.get("advance_id")
        amount_to_deduct = float(entry.get("amount", 0))
        if amount_to_deduct <= 0:
            continue
        
        advance = await database.db.advances.find_one({"id": advance_id}, session=session)
        if not advance:
            raise HTTPException(
                status_code=409,
                detail=f"Advance {advance_id} no longer exists, cannot restore invoice"
            )
        
        remaining = float(advance.get("remaining_amount", 0))
        if remaining < amount_to_deduct:
            raise HTTPException(
                status_code=409,
                detail=f"Advance {advance_id} only has ₹{remaining:.2f} remaining, need ₹{amount_to_deduct:.2f}"
            )
    
    # Restore the invoice
    result = await database.db.invoices.update_one(
        {"id": invoice_id, "deleted_at": {"$ne": None}},
        {
            "$unset": {"deleted_at": "", "deleted_by_username": ""},
            "$set": {
                "status": InvoiceStatus.FINALIZED.value,
                "updated_at": get_ist_now_isoformat(),
            }
        },
        session=session,
    )
    
    if result.modified_count != 1:
        raise HTTPException(status_code=409, detail="Invoice changed while being restored")
    
    # Re-mark stock as sold if requested
    if restore_stock_as_sold:
        for item in invoice.get("items", []):
            if not item.get("barcode") or item.get("is_unstock", False):
                continue
            
            await database.db.stock_items.update_one(
                {"id": str(item["barcode"]), "deleted_at": None},
                {
                    "$set": {
                        "status": "sold",
                        "invoice_id": invoice_id,
                        "sold_at": invoice.get("finalized_at") or get_ist_now_isoformat(),
                        "last_modified": get_ist_now_isoformat(),
                    }
                },
                session=session,
            )
    
    # Re-deduct advances
    for entry in invoice.get("advance_breakdown", []):
        advance_id = entry.get("advance_id")
        amount_to_deduct = float(entry.get("amount", 0))
        if amount_to_deduct <= 0:
            continue
        
        advance = await database.db.advances.find_one({"id": advance_id}, session=session)
        old_remaining = float(advance.get("remaining_amount", 0))
        old_used = float(advance.get("used_amount", 0))
        
        new_remaining = old_remaining - amount_to_deduct
        new_used = old_used + amount_to_deduct
        
        used_in = list(advance.get("used_in_invoices") or [])
        if invoice_id not in used_in:
            used_in.append(invoice_id)
        
        await database.db.advances.update_one(
            {"id": advance_id},
            {
                "$set": {
                    "remaining_amount": new_remaining,
                    "used_amount": new_used,
                    "used_in_invoices": used_in,
                    "updated_at": get_ist_now_isoformat(),
                }
            },
            session=session,
        )
    
    # Audit log
    await create_audit_log(
        action="restore",
        resource_type="invoice",
        resource_id=invoice_id,
        user=current_user,
        firm_id=firm_id,
        details={
            "invoice_number": invoice.get("invoice_number"),
            "grand_total": invoice.get("grand_total"),
            "customer_name": invoice.get("customer_name"),
            "stock_restored_as_sold": restore_stock_as_sold,
            "advance_amount": invoice.get("advance_amount") or 0,
        }
    )
    
    return await database.db.invoices.find_one({"id": invoice_id}, session=session)


@router.post("/invoices/{invoice_id}/restore")
async def restore_deleted_invoice(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    restore_stock_as_sold: bool = Query(True, description="Re-mark stock items as sold"),
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Restore a soft-deleted invoice.
    
    Admin-only. Restores the invoice to finalized status and:
    - If restore_stock_as_sold=true: re-marks stock as sold (default)
    - If restore_stock_as_sold=false: leaves stock as in_stock
    - Always re-deducts advances
    
    Fails if:
    - Stock is already sold in another invoice
    - Advances don't have enough balance
    - Stock items were deleted
    """
    firm_id = (firm_id or "NJ").strip()
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")
    
    firm_id = verify_firm_access(firm_id, request)
    
    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice restore transaction is unavailable")
    
    try:
        async with await client.start_session() as session:
            restored = await session.with_transaction(
                lambda active_session: _restore_deleted_invoice_in_transaction(
                    invoice_id,
                    firm_id,
                    restore_stock_as_sold,
                    current_user,
                    session=active_session,
                )
            )
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Invoice restore transaction failed for %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Restore failed safely; no changes were made. Please try again.",
        ) from exc
    
    return sanitize_doc(restored)


@router.delete("/invoices/{invoice_id}/connect/{target_id}")
async def disconnect_bills(
    invoice_id: str,
    target_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_manage_estimates)
):
    """Unlink two connected invoices"""
    # Firm isolation: verify invoice belongs to the requested firm before modifying
    firm_id = firm_id or "NJ"
    _existing = await database.db.invoices.find_one({"id": invoice_id})
    if _existing:
        _inv_firm = _existing.get("firm_id") or "NJ"
        if firm_id == "IE1":
            if _inv_firm != "IE1":
                raise HTTPException(status_code=404, detail="Invoice not found")
        else:
            if _inv_firm == "IE1":
                raise HTTPException(status_code=404, detail="Invoice not found")
    await database.db.invoices.update_one(
        {"id": invoice_id},
        {"$pull": {"connected_bills": target_id}}
    )
    await database.db.invoices.update_one(
        {"id": target_id},
        {"$pull": {"connected_bills": invoice_id}}
    )
    return {"message": "Bills disconnected"}


@router.get("/invoices/{invoice_id}/connected")
async def get_connected_bills(
    invoice_id: str,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Get all bills connected to this invoice"""
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    connected_ids = invoice.get("connected_bills", [])
    if not connected_ids:
        return []

    connected = []
    async for doc in database.db.invoices.find({
        "id": {"$in": connected_ids},
        "$or": [{"deleted_at": {"$exists": False}}, {"deleted_at": None}],
    }):
        connected.append({
            "id": doc.get("id", ""),
            "invoice_number": doc.get("invoice_number", ""),
            "customer_name": doc.get("customer_name", ""),
            "grand_total": doc.get("grand_total", 0),
            "status": doc.get("status", ""),
            "created_at": doc.get("created_at", ""),
        })
    return connected


# ── Invoice PDF ───────────────────────────────────────────────────────────────

@router.get("/invoices/{invoice_id}/pdf")
async def download_invoice_pdf(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Generate and download invoice PDF"""
    from app.services.pdf_generator import generate_invoice_pdf

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    tax = invoice.get("tax_details", {})
    cgst_total = tax.get("cgst_amount", 0.0)
    sgst_total = tax.get("sgst_amount", 0.0)
    igst_total = tax.get("igst_amount", 0.0)  # inter-state: one IGST line, not CGST+SGST
    igst_percent = tax.get("igst_percent", 0.0)
    grand_total = invoice.get("grand_total", 0.0)
    advance_amount = invoice.get("advance_amount", 0) or 0
    paid_amount = sum(p.get("amount", 0) for p in invoice.get("payments", []))
    balance_due = invoice.get("balance_due", grand_total - paid_amount - advance_amount)

    def num_to_words(n: float) -> str:
        """Convert number to Indian English words for invoice"""
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
                'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
                'Seventeen', 'Eighteen', 'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

        n = int(round(abs(n)))
        if n == 0:
            return "Rupees Zero Only"

        def two_digits(num):
            if num < 20:
                return ones[num]
            return tens[num // 10] + ('' if num % 10 == 0 else ' ' + ones[num % 10])

        def three_digits(num):
            if num >= 100:
                return ones[num // 100] + ' Hundred' + ('' if num % 100 == 0 else ' and ' + two_digits(num % 100))
            return two_digits(num)

        parts = []
        if n >= 10000000:  # Crore
            parts.append(two_digits(n // 10000000) + ' Crore')
            n %= 10000000
        if n >= 100000:  # Lakh
            parts.append(two_digits(n // 100000) + ' Lakh')
            n %= 100000
        if n >= 1000:  # Thousand
            parts.append(two_digits(n // 1000) + ' Thousand')
            n %= 1000
        if n > 0:
            parts.append(three_digits(n))

        return 'Rupees ' + ' '.join(parts) + ' Only'

    aadhar_for_pdf, pan_for_pdf = identity_numbers_for_pdf(
        invoice, invoice.get("customer_aadhar"), invoice.get("customer_pan")
    )
    invoice_data = {
        "invoice_number": invoice.get("invoice_number", "DRAFT"),
        "created_at": str(invoice.get("created_at", "")),
        "customer_name": invoice.get("customer_name", ""),
        "customer_address": invoice.get("customer_address", ""),
        "customer_city": invoice.get("customer_city", ""),
        "customer_village": invoice.get("customer_village", ""),
        "customer_state": invoice.get("customer_state", ""),
        "customer_pincode": invoice.get("customer_pincode", ""),
        "customer_phone": invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
        "customer_aadhar": aadhar_for_pdf,
        "customer_pan": pan_for_pdf,
        "customer_father_name": invoice.get("customer_father_name"),
        "customer_prefix": invoice.get("customer_prefix", ""),
        "items": [
            {
                "description": item.get("description", ""),
                "sub_description": item.get("sub_description", ""),
                "huid": item.get("huid", ""),
                "qty": item.get("qty", 1),
                "hsn": item.get("hsn", "7113"),
                "purity": item.get("purity", ""),
                "gross_weight": item.get("gross_weight", 0.0),
                "less_weight": item.get("less_weight", 0.0),
                "net_weight": item.get("net_weight", 0.0),
                "metal_rate": item.get("metal_rate", 0.0),
                "metal_value": item.get("metal_value", 0.0),
                "making_charge_amount": item.get("making_charge_amount", 0.0),
                "making_charge_type": item.get("making_charge_type", "Fixed"),
                "stone_charge": item.get("stone_charge", 0.0),
                "other_charges": item.get("other_charges", 0.0),
                "addons": item.get("addons", []),
                "addons_total": item.get("addons_total", 0.0),
                "cgst_amount": item.get("cgst_amount", 0.0),
                "sgst_amount": item.get("sgst_amount", 0.0),
                "igst_amount": item.get("igst_amount", 0.0),
                "total_value": item.get("total_value_before_tax", 0.0) + item.get("cgst_amount", 0.0) + item.get("sgst_amount", 0.0) + item.get("igst_amount", 0.0),
            }
            for item in invoice.get("items", [])
        ],
        "subtotal": invoice.get("subtotal", 0.0),
        "cgst_total": cgst_total,
        "sgst_total": sgst_total,
        "igst_total": igst_total,
        "igst_percent": igst_percent,
        "is_igst": igst_total > 0,
        "grand_total": grand_total,
        "discount_amount": invoice.get("discount_amount", 0),
        "round_off": round(grand_total) - grand_total,
        "advance_amount": invoice.get("advance_amount", 0),
        "paid_amount": paid_amount,
        "balance_due": balance_due,
        "payments": [
            {
                "mode": p.get("method", ""),
                "reference": p.get("reference_number", ""),
                "amount": p.get("amount", 0.0),
                "date": str(invoice.get("created_at", ""))[:10],
            }
            for p in invoice.get("payments", [])
        ],
        # BUG 3 FIX: GST invoice must show grand_total in words, not paid_amount.
        # If paid_amount=50000 on a 80000 bill, PDF must say "Eighty Thousand",
        # not "Fifty Thousand". The "Amount in Words" line is a legal requirement.
        "amount_in_words": num_to_words(grand_total),
        "old_gold_exchange": invoice.get("old_gold_exchange"),
    }

    from fastapi.concurrency import run_in_threadpool
    pdf_bytes = await run_in_threadpool(generate_invoice_pdf, invoice_data)
    inv_num = str(invoice_data.get("invoice_number", "invoice")).replace("/", "_")
    filename = f"{inv_num}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={filename}",
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache",
        },
    )


@router.get("/invoices/{invoice_id}/print.pdf")
async def download_invoice_print_pdf(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    format: Optional[str] = Query(None, description="Use 'quotation' for the GST quotation"),
    current_user: dict = Depends(require_billing_view),
):
    """The invoice HTML rendered to PDF, for iOS home-screen PWAs.

    window.print() is a no-op inside a standalone iOS web app (WebKit 327504),
    and some iOS builds print the WebView's dark chrome instead of the sheet.
    The invoice page therefore hands this PDF to the native share sheet, which
    carries AirPrint and Save to Files together. WeasyPrint renders the same
    Jinja template the browser shows, so screen and paper stay one design.
    """
    from fastapi.concurrency import run_in_threadpool
    from app.services.invoice_renderer import render_invoice_pdf

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation, same rule as /html and /pdf.
    firm_id = verify_firm_access(firm_id or "NJ", request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if (firm_id == "IE1") != (inv_firm == "IE1"):
        raise HTTPException(status_code=404, detail="Invoice not found")

    template_format = "quotation" if format == "quotation" else None
    # The HTML view prints the customer's Aadhaar/PAN on NJ bills, so the PDF
    # must not silently differ.
    pdf_bytes = await run_in_threadpool(render_invoice_pdf, invoice, True, template_format)
    number = invoice.get("quotation_number") or invoice.get("invoice_number") or "invoice"
    filename = str(number).replace("/", "-")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={filename}.pdf",
            # A printed bill is personal data. Do not let the browser, a proxy,
            # or Cloudflare keep a copy after the response has been read.
            "Cache-Control": "no-store, private",
            "Pragma": "no-cache",
        },
    )


# ── HTML Invoice (browser-printable, themeable) ───────────────────────────────

@router.get("/invoices/{invoice_id}/html", response_class=HTMLResponse)
async def get_invoice_html(
    invoice_id: str,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    format: Optional[str] = Query(None, description="Use 'quotation' to render as GST Quotation"),
    current_user: dict = Depends(require_billing_view)
):
    """Render invoice as HTML using the Editorial Luxury theme. Open in browser and print."""
    from jinja2 import Environment, FileSystemLoader, select_autoescape
    import os

    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation: prevent cross-firm HTML access
    firm_id = firm_id or "NJ"
    firm_id = verify_firm_access(firm_id, request)
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    # ── Helper: format Indian currency ──
    def fmt_inr(n):
        if n is None:
            return "0.00"
        return f"{float(n):,.2f}"

    # ── Helper: format without trailing .00 (for rate / making columns) ──
    def fmt_num(n):
        if n is None:
            return "0"
        val = float(n)
        if val == int(val):
            return f"{int(val):,}"
        return f"{val:,.2f}"

    # ── Helper: number to words (Indian) ──
    def num_to_words(n: float) -> str:
        ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
                'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
                'Seventeen', 'Eighteen', 'Nineteen']
        tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
        n = int(round(abs(float(n or 0))))
        if n == 0:
            return "Zero"

        def two_digits(num):
            if num < 20:
                return ones[num]
            return tens[num // 10] + ('' if num % 10 == 0 else ' ' + ones[num % 10])

        def three_digits(num):
            if num >= 100:
                return ones[num // 100] + ' Hundred' + ('' if num % 100 == 0 else ' and ' + two_digits(num % 100))
            return two_digits(num)

        parts = []
        if n >= 10000000:
            parts.append(two_digits(n // 10000000) + ' Crore')
            n %= 10000000
        if n >= 100000:
            parts.append(two_digits(n // 100000) + ' Lakh')
            n %= 100000
        if n >= 1000:
            parts.append(two_digits(n // 1000) + ' Thousand')
            n %= 1000
        if n > 0:
            parts.append(three_digits(n))
        return 'Rupees ' + ' '.join(parts) + ' Only'

    # ── Format invoice date ──
    from datetime import datetime as _dt
    raw_date = invoice.get("created_at", "")
    try:
        date_obj = _dt.fromisoformat(str(raw_date).replace('Z', '+00:00'))
        invoice_date = date_obj.strftime('%d %B %Y')
    except Exception:
        invoice_date = str(raw_date)[:10] if raw_date else "—"

    # ── Customer display name ──
    # For B2B invoices, the firm/business name is the actual customer (no prefix for businesses)
    prefix = invoice.get("customer_prefix", "")
    name = invoice.get("customer_name", "")
    business_name = invoice.get("customer_business_name", "")
    invoice_gstin = invoice.get("customer_gstin", "")
    is_b2b_html = bool(invoice_gstin and business_name)
    if is_b2b_html:
        customer_display_name = business_name.upper()
    else:
        customer_display_name = f"{prefix} {name}".strip() if prefix else name

    # ── Father name (suppressed for B2B firms) ──
    # Use prefix-aware relationship: Smt/Mrs → w/o, Mr/Shri → S/o, else just name
    father_name_raw = invoice.get("customer_father_name", "")
    father_name = ""
    if father_name_raw and not is_b2b_html:
        prefix_lower = (invoice.get("customer_prefix", "") or "").lower().strip().rstrip(".")
        if prefix_lower in ("smt", "mrs", "shrimati", "श्रीमती"):
            father_name = f"W/o {father_name_raw}"
        elif prefix_lower in ("mr", "shri", "श्री", "kumar"):
            father_name = f"S/o {father_name_raw}"
        else:
            father_name = father_name_raw
    # For B2B, show GSTIN as the secondary line under the firm name
    if is_b2b_html:
        father_name = f"GSTIN: {invoice_gstin}"
        # If contact person name differs from business name, show it as a contact label
        if name and name.upper() != business_name.upper():
            father_name = f"GSTIN: {invoice_gstin} · Contact: {name}"

    # ── Full address — dedupe consecutive identical parts (e.g. village = city) ──
    raw_parts = [
        invoice.get("customer_address", ""),
        invoice.get("customer_village", ""),
        invoice.get("customer_city", ""),
        invoice.get("customer_state", ""),
        invoice.get("customer_pincode", ""),
    ]
    seen = set()
    addr_parts = []
    for p in raw_parts:
        p = (p or "").strip()
        if p and p.lower() not in seen:
            addr_parts.append(p)
            seen.add(p.lower())
    customer_address_full = ", ".join(addr_parts)

    # ── Purity display helper — e.g. "22K" → "22K (916)", "20ct" → "20K (833)", "750" → "18K (750)" ──
    _KARAT_FINENESS = {24: 999, 22: 916, 21: 875, 20: 833, 18: 750, 14: 585, 10: 417, 9: 375}
    _FINENESS_TO_KARAT = {v: k for k, v in _KARAT_FINENESS.items()}

    def _purity_display(raw: str) -> str:
        """Normalize purity to '22K (916)' form. Accepts: 22K, 22k, 22Kt, 22 KT, 20ct, 18 CT, plain 22, fineness 916."""
        if not raw:
            return raw
        import re as _re
        s = str(raw).strip()
        # Skip if already formatted (contains parens)
        if "(" in s and ")" in s:
            return s
        # Karat / ct notation OR plain digit string
        m = _re.match(r"^(\d+)\s*(?:[KkCc][Tt]?)?\s*$", s)
        if m:
            n = int(m.group(1))
            if n in _KARAT_FINENESS:
                return f"{n}K ({_KARAT_FINENESS[n]})"
            if n in _FINENESS_TO_KARAT:  # stored as fineness e.g. "916"
                return f"{_FINENESS_TO_KARAT[n]}K ({n})"
        return raw  # pass-through for anything else (e.g. "Silver", "Diamond")

    # ── Items ──
    items_data = []
    average_rate_items = []
    total_qty = 0
    total_gross = 0.0
    total_net = 0.0
    total_making = 0.0
    subtotal_raw = 0.0

    for item in invoice.get("items", []):
        qty = item.get("qty", 1) or 1
        gross = float(item.get("gross_weight", 0) or 0)
        less = float(item.get("less_weight", 0) or 0)
        net = float(item.get("net_weight", 0) or 0)
        rate = float(item.get("metal_rate", 0) or 0)
        making = float(item.get("making_charge_amount", 0) or 0)
        metal_val = float(item.get("metal_value", 0) or 0)
        addons_total = float(item.get("addons_total", 0) or 0)
        other_charges = float(item.get("other_charges", 0) or 0)
        ghat_type = item.get("ghat_type")
        ghat_value = float(item.get("ghat_value", 0) or 0)
        ghat_amount = float(item.get("ghat_amount", 0) or 0)

        # Subtotal = metal + ghat + making + all item charges (before tax)
        pre_tax = metal_val + ghat_amount + making + addons_total + other_charges

        addons_formatted = []
        for addon in item.get("addons", []):
            amt = float(addon.get("amount", 0) or 0)
            label = addon.get("label") or addon.get("addon_type", "")
            qty_a = addon.get("quantity", "")
            rate_a = addon.get("rate", "")
            calc_text = f"{qty_a} × ₹ {rate_a}" if qty_a and rate_a else "flat charge"
            addons_formatted.append({
                "label": label,
                "addon_type": addon.get("addon_type", ""),
                "calc_text": calc_text,
                "amount_formatted": fmt_inr(amt),
            })
        if other_charges > 0:
            addons_formatted.append({
                "label": "Other item charges",
                "addon_type": "Other",
                "calc_text": "flat charge",
                "amount_formatted": fmt_inr(other_charges),
            })

        raw_rate_parts = item.get("rate_splits") or []
        rate_parts = []
        rate_parts_valid = isinstance(raw_rate_parts, list) and len(raw_rate_parts) >= 2
        for part in raw_rate_parts if rate_parts_valid else []:
            try:
                part_weight = float(part.get("weight", 0) or 0)
                part_rate = float(part.get("rate", 0) or 0)
            except (AttributeError, TypeError, ValueError):
                rate_parts_valid = False
                break
            if not math.isfinite(part_weight) or not math.isfinite(part_rate) or part_weight <= 0 or part_rate <= 0:
                rate_parts_valid = False
                break
            rate_parts.append({
                "weight": f"{part_weight:.3f}",
                "rate": fmt_inr(part_rate),
                "value": fmt_inr(part_weight * part_rate),
                "raw_weight": part_weight,
                "raw_value": part_weight * part_rate,
            })
        if rate_parts_valid:
            split_weight = sum(part["raw_weight"] for part in rate_parts)
            split_value = sum(part["raw_value"] for part in rate_parts)
            weighted_rate = split_value / split_weight
            rate_parts_valid = (
                abs(split_weight - net) <= 0.001
                and abs(split_value - metal_val) <= 0.01
                and abs(weighted_rate - rate) <= 0.011
            )
        if rate_parts_valid:
            average_rate_items.append({
                "description": item.get("description", "Item"),
                "parts": rate_parts,
                "total_weight": f"{split_weight:.3f}",
                "combined_value": fmt_inr(split_value),
                "average_rate": fmt_inr(weighted_rate),
            })

        total_qty += qty
        total_gross += gross
        total_net += net
        total_making += making
        subtotal_raw += pre_tax

        # Ghat column — shows raw input value (grams or ₹), no formula
        if ghat_type == "weight" and ghat_value > 0:
            ghat_display = f"{ghat_value:.3f}g"
        elif ghat_type == "amount" and ghat_amount > 0:
            ghat_display = f"₹{fmt_inr(ghat_amount)}"
        else:
            ghat_display = "—"

        items_data.append({
            "description": item.get("description", ""),
            "sub_description": item.get("sub_description", ""),
            "huid": item.get("huid", ""),
            "qty": qty,
            "purity": _purity_display(item.get("purity", "22K")),
            "gross_weight": f"{gross:.3f}",
            "less_weight": f"{less:.3f}" if less > 0 else "—",
            "net_weight": f"{net:.3f}",
            "ghat_display": ghat_display,
            "rate_per_10g": fmt_num(rate * 10),
            "making_formatted": fmt_num(making),
            "amount_formatted": fmt_inr(pre_tax),
            "addons": addons_formatted,
        })

    # ── Dynamic purity declaration for the T&C buy-back clause ──
    # Templates pre-print the primary purity 916 (22K). Based on the purities of
    # the POS items on THIS invoice:
    #   - all items 916/22K          → primary shown, blank gets a green tick
    #   - only other purities        → primary struck through, others written in
    #   - mix of 916/22K + others    → primary kept, others also written in
    #   - 3+ purities                → all the others listed
    # Non-gold items (Silver/Diamond) carry no karat and are ignored here.
    def _purity_to_karat(raw):
        if not raw:
            return None
        m = re.search(r"(\d+)", str(raw))
        if not m:
            return None
        n = int(m.group(1))
        if n in _KARAT_FINENESS:
            return n
        if n in _FINENESS_TO_KARAT:  # stored as fineness e.g. 916
            return _FINENESS_TO_KARAT[n]
        return None

    _karats_present = []
    for _it in invoice.get("items", []):
        _k = _purity_to_karat(_it.get("purity"))
        if _k and _k not in _karats_present:
            _karats_present.append(_k)
    _extras = sorted([k for k in _karats_present if k != 22], reverse=True)
    _has_primary = 22 in _karats_present
    _has_gold = len(_karats_present) > 0
    purity_decl = {
        "has_gold": _has_gold,
        "primary_struck": _has_gold and not _has_primary,
        "all_primary": _has_primary and not _extras,
        "extra_fineness": ", ".join(str(_KARAT_FINENESS[k]) for k in _extras),
        "extra_karat": ", ".join(f"{k}K" for k in _extras),
        "extra_combined": ", ".join(f"{_KARAT_FINENESS[k]} ({k}K)" for k in _extras),
    }

    # ── Totals ──
    grand_total = float(invoice.get("grand_total", 0) or 0)
    discount = float(invoice.get("discount_amount", 0) or 0)
    advance = float(invoice.get("advance_amount", 0) or 0)
    udhar = float(invoice.get("udhar_amount", 0) or 0)
    balance_due = float(invoice.get("balance_due", 0) or 0)
    round_off = float(invoice.get("round_off", 0) or 0)

    tax = invoice.get("tax_details", {}) or {}
    cgst_total = float(tax.get("cgst_amount", 0) or 0)
    sgst_total = float(tax.get("sgst_amount", 0) or 0)
    if cgst_total == 0 and sgst_total == 0:
        for item in invoice.get("items", []):
            cgst_total += float(item.get("cgst_amount", 0) or 0)
            sgst_total += float(item.get("sgst_amount", 0) or 0)

    # Inter-state sales use IGST (one combined line) instead of CGST+SGST. The data
    # stores it in tax_details.igst_amount; show it when present.
    igst_total = float(tax.get("igst_amount", 0) or 0)
    igst_percent = float(tax.get("igst_percent", 0) or 0)
    is_igst = igst_total > 0

    taxable = subtotal_raw - discount
    total_paid = sum(float(p.get("amount", 0) or 0) for p in invoice.get("payments", []))

    payments_data = []
    for p in invoice.get("payments", []):
        payments_data.append({
            "mode": p.get("method", p.get("mode", "")),          # stored as "method"
            "reference": p.get("reference_number", p.get("reference", "")),  # stored as "reference_number"
            "amount_formatted": fmt_inr(float(p.get("amount", 0) or 0)),
        })

    # ── Mask PII for non-admin ──
    aadhar = invoice.get("customer_aadhar", "") or ""
    pan = invoice.get("customer_pan", "") or ""
    if current_user.get("role") != "admin":
        if len(aadhar) >= 4:
            aadhar = "X" * (len(aadhar) - 4) + aadhar[-4:]
        if len(pan) >= 5:
            pan = "X" * 5 + pan[5:]
    aadhar, pan = identity_numbers_for_pdf(invoice, aadhar, pan)

    # ── e-Invoice (IRP) QR + IRN — only on B2B invoices already e-invoiced ──
    einv_irn = invoice.get("irn") or ""
    einv_qr_b64 = ""
    if einv_irn and invoice.get("e_invoice_signed_qr"):
        try:
            import qrcode as _qrcode, io as _eio, base64 as _eb64
            from qrcode.image.pil import PilImage as _PilImage
            _qr = _qrcode.QRCode(error_correction=_qrcode.constants.ERROR_CORRECT_M, box_size=8, border=2)
            _qr.add_data(invoice["e_invoice_signed_qr"])
            _qr.make(fit=True)
            _qimg = _qr.make_image(image_factory=_PilImage)
            _qbuf = _eio.BytesIO()
            _qimg.save(_qbuf, format="PNG")
            einv_qr_b64 = _eb64.b64encode(_qbuf.getvalue()).decode()
        except Exception as _qerr:
            logging.warning(f"e-invoice QR render failed for {invoice.get('invoice_number')}: {_qerr}")

    # ── Template context ──
    ctx = {
        "inv": {
            "irn": einv_irn,
            "ack_no": invoice.get("ack_no") or "",
            "ack_date": invoice.get("ack_date") or "",
            "e_invoice_qr_b64": einv_qr_b64,
            # For quotation format use the quotation_number; never show "DRAFT" on a quotation.
            "quotation_number": invoice.get("quotation_number") or "",
            "invoice_number": (
                invoice.get("quotation_number") or ""
                if format == "quotation"
                else (invoice.get("invoice_number") or "DRAFT")
            ),
            "invoice_date": invoice_date,
            "firm_id": invoice.get("firm_id") or "NJ",
            "is_ie1": invoice.get("firm_id") == "IE1",
            "is_quotation": format == "quotation",
            "status": invoice.get("status") or "",
            "is_b2b": is_b2b_html,
            "customer_display_name": customer_display_name,
            "customer_father_name": father_name,
            "customer_address_full": customer_address_full,
            "customer_phone": invoice.get("customer_whatsapp") or invoice.get("customer_phone", ""),
            "customer_gstin": invoice_gstin,
            "customer_aadhar": aadhar,
            "customer_pan": pan,
            "line_items": items_data,
            "average_rate_items": average_rate_items,
            "total_qty": total_qty,
            "total_gross": f"{total_gross:.3f}",
            "total_net": f"{total_net:.3f}",
            "total_making": fmt_num(round(total_making, 2)),  # fmt_num strips .00; round fixes float drift
            "subtotal_formatted": fmt_inr(subtotal_raw),
            "discount_amount": discount,
            "discount_formatted": fmt_inr(discount),
            "taxable_formatted": fmt_inr(taxable),
            "cgst_formatted": fmt_inr(cgst_total),
            "sgst_formatted": fmt_inr(sgst_total),
            "cgst_percent": float(tax.get("cgst_percent", 0) or 0),
            "sgst_percent": float(tax.get("sgst_percent", 0) or 0),
            "igst_formatted": fmt_inr(igst_total),
            "igst_percent": igst_percent,
            "is_igst": is_igst,
            "round_off": round_off,
            "round_off_formatted": (f"+{fmt_inr(round_off)}" if round_off >= 0 else fmt_inr(round_off)),
            "grand_total_formatted": fmt_inr(grand_total),
            "advance_amount": advance,
            "advance_formatted": fmt_inr(advance),
            "udhar_amount": udhar,
            "udhar_formatted": fmt_inr(udhar),
            "total_paid": total_paid,
            "total_paid_formatted": fmt_inr(total_paid),
            "balance_due_formatted": fmt_inr(balance_due),
            "is_paid": balance_due <= 0.5,
            "payments": payments_data,
            "amount_in_words": num_to_words(grand_total),
            "advance_method_label": invoice.get("advance_payment_method", "") or "",
            "notes": invoice.get("notes", ""),
            "payment_due_date": invoice.get("payment_due_date", ""),
        }
    }

    # ── Render template ──
    template_dir = os.path.join(os.path.dirname(__file__), "..", "templates", "invoices")
    template_dir = os.path.abspath(template_dir)
    template_version = (os.getenv("INVOICE_TEMPLATE_VERSION") or "v1").strip().lower()
    if template_version == "v1":
        if invoice.get("firm_id") == "IE1":
            template_file = "v1_ie1.html"
        elif format == "quotation":
            template_file = "v1_quotation.html"
        elif invoice.get("irn"):
            template_file = "v1_einvoice.html"
        else:
            template_file = "v1_editorial.html"
    elif invoice.get("irn"):
        # Keep the IRN/QR clone for B2B invoices that already carry an IRP QR.
        template_file = "v1_einvoice.html"
    else:
        template_file = "v2_invoice.html"

    # Embed logo images as base64 — uses module-level cache, disk read only once per startup.
    ctx["purity_decl"] = purity_decl
    ctx["navrang_logo_b64"] = _get_logo_b64("navrang-logo.png")
    ctx["bis_logo_b64"]     = _get_logo_b64("bis-logo.png")
    ctx["stamp_b64"]        = _get_logo_b64("stamp-authority.png")

    # 🔒 SECURITY (Sep 21 review #1): autoescape ON for .html templates.
    # select_autoescape escapes {{ var }} output in HTML templates, so customer
    # names, addresses, notes, item descriptions and addon labels can no longer
    # inject scripts into the printable invoice page. Templates intentionally
    # passing pre-built HTML would need "|safe" — none do today (verified).
    env = Environment(
        loader=FileSystemLoader(template_dir),
        autoescape=select_autoescape(enabled_extensions=("html",), default_for_string=False),
    )
    from app.services.invoice_renderer import _fmt_inr_indian
    env.filters["inr"] = _fmt_inr_indian
    template = env.get_template(template_file)
    html_content = template.render(**ctx)

    return HTMLResponse(content=html_content, status_code=200)


# ── Certificate of Authenticity ───────────────────────────────────────────────

@router.get("/invoices/{invoice_id}/certificate/{item_index}")
async def generate_certificate(
    invoice_id: str,
    item_index: int,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view)
):
    """Generate a Certificate of Authenticity PDF for a specific item"""
    import io as _io
    invoice = await database.db.invoices.find_one({"id": invoice_id})
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    # Firm isolation
    firm_id = firm_id or "NJ"
    inv_firm = invoice.get("firm_id") or "NJ"
    if firm_id == "IE1":
        if inv_firm != "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")
    else:
        if inv_firm == "IE1":
            raise HTTPException(status_code=404, detail="Invoice not found")

    items = invoice.get("items", [])
    if item_index < 0 or item_index >= len(items):
        raise HTTPException(status_code=400, detail="Invalid item index")

    item = items[item_index]

    # Build certificate using ReportLab
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors as rl_colors

    buffer = _io.BytesIO()
    width, height = A4
    c = rl_canvas.Canvas(buffer, pagesize=A4)
    c.setTitle("Certificate of Authenticity - Navrang Jewellers")

    margin = 50
    pw = width - 2 * margin

    # Border
    c.setStrokeColor(rl_colors.HexColor('#D4A843'))
    c.setLineWidth(3)
    c.rect(margin - 10, margin - 10, pw + 20, height - 2 * margin + 20)
    c.setLineWidth(1)
    c.rect(margin - 5, margin - 5, pw + 10, height - 2 * margin + 10)

    y = height - 80

    # Header
    c.setFont('Times-Bold', 28)
    c.setFillColor(rl_colors.HexColor('#1a1a2e'))
    title = "CERTIFICATE OF AUTHENTICITY"
    tw = c.stringWidth(title, 'Times-Bold', 28)
    c.drawString(margin + (pw - tw) / 2, y, title)
    y -= 30

    c.setFont('Times-Bold', 16)
    c.setFillColor(rl_colors.HexColor('#D4A843'))
    shop = "NAVRANG JEWELLERS"
    sw = c.stringWidth(shop, 'Times-Bold', 16)
    c.drawString(margin + (pw - sw) / 2, y, shop)
    y -= 14

    c.setFont('Helvetica-Oblique', 9)
    c.setFillColor(rl_colors.gray)
    addr = "Opp. Commercial Co-operative Bank, Choksi Bazar, Junagadh - 362001"
    aw = c.stringWidth(addr, 'Helvetica-Oblique', 9)
    c.drawString(margin + (pw - aw) / 2, y, addr)
    y -= 30

    # Divider
    c.setStrokeColor(rl_colors.HexColor('#D4A843'))
    c.setLineWidth(0.5)
    c.line(margin + 40, y, margin + pw - 40, y)
    y -= 30

    # Certificate text
    c.setFillColor(rl_colors.black)
    c.setFont('Helvetica', 11)
    cert_text = "This is to certify that the following jewellery item has been"
    ctw = c.stringWidth(cert_text, 'Helvetica', 11)
    c.drawString(margin + (pw - ctw) / 2, y, cert_text)
    y -= 16
    cert_text2 = "tested, verified and sold by Navrang Jewellers."
    ctw2 = c.stringWidth(cert_text2, 'Helvetica', 11)
    c.drawString(margin + (pw - ctw2) / 2, y, cert_text2)
    y -= 40

    # Item details table
    details = [
        ("Invoice Number", invoice.get("invoice_number", "")),
        ("Date", str(invoice.get("created_at", ""))[:10]),
        ("Item Description", item.get("description", "")),
        ("Purity / Karatage", item.get("purity", "")),
        ("Gross Weight", f"{item.get('gross_weight', 0):.3f} grams"),
        ("Net Weight", f"{item.get('net_weight', 0):.3f} grams"),
        ("HUID", item.get("huid", "") or "N/A"),
        ("Customer Name", invoice.get("customer_name", "")),
    ]

    for label, value in details:
        c.setFont('Helvetica-Bold', 11)
        c.drawString(margin + 40, y, f"{label}:")
        c.setFont('Helvetica', 11)
        c.drawString(margin + 200, y, str(value))
        y -= 22

    y -= 30

    # Divider
    c.line(margin + 40, y, margin + pw - 40, y)
    y -= 30

    # Guarantee text
    c.setFont('Helvetica', 10)
    guarantee_lines = [
        "We guarantee the purity and weight of this jewellery as stated above.",
        "This certificate is valid as proof of purchase and quality assurance.",
        "For any queries, contact: +91-9429420243 / +91-9898235406",
    ]
    for line in guarantee_lines:
        lw = c.stringWidth(line, 'Helvetica', 10)
        c.drawString(margin + (pw - lw) / 2, y, line)
        y -= 16

    y -= 50

    # Signatures
    c.setFont('Helvetica', 10)
    c.drawString(margin + 40, y, "Customer Signature: ________________")
    c.drawString(margin + pw - 240, y, "For Navrang Jewellers")
    y -= 20
    c.drawString(margin + pw - 240, y, "Authorised Signatory: ________________")

    c.showPage()
    c.save()
    buffer.seek(0)
    pdf_bytes = buffer.read()

    inv_num = str(invoice.get("invoice_number", "cert")).replace("/", "_")
    filename = f"Certificate_{inv_num}_item{item_index + 1}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


class InvoicePaymentDueDateUpdate(BaseModel):
    """Set the promised payment date on a finalized invoice (no money changes)."""
    expected_updated_at: str = Field(..., min_length=1)
    payment_due_date: Optional[str] = Field(None, description="ISO date YYYY-MM-DD, or null to clear")


@router.patch("/invoices/{invoice_id}/payment-due-date")
async def update_invoice_payment_due_date(
    invoice_id: str,
    body: InvoicePaymentDueDateUpdate,
    request: Request,
    firm_id: Optional[str] = Query("NJ"),
    current_user: dict = Depends(require_billing_view),
):
    """Update only payment_due_date on a finalized invoice, atomically.

    Permission is billing.edit_finalized because this rewrites a finalized
    document (a revision is recorded). Money fields are untouched by design:
    this is a reminder-scheduling field, not a payment.
    """
    if not user_has_permission(current_user, "billing.edit_finalized"):
        raise HTTPException(status_code=403, detail="Finalized invoice correction permission is required")
    firm_id = verify_firm_access((firm_id or "NJ").strip(), request)
    if firm_id not in _VALID_INVOICE_FIRMS:
        raise HTTPException(status_code=400, detail="Unsupported firm")

    date_value = (body.payment_due_date or "").strip() or None
    if date_value is not None:
        from datetime import date as _date
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_value):
            raise HTTPException(status_code=422, detail="Date must be in YYYY-MM-DD format")
        try:
            _date.fromisoformat(date_value)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Date is not a valid calendar date") from exc

    client = database.get_mongo_client()
    if client is None:
        raise HTTPException(status_code=503, detail="Invoice safety transaction is unavailable")
    idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()
    try:
        async with await client.start_session() as session:
            async def apply(active):
                existing = await database.db.invoices.find_one(
                    {"id": invoice_id, "deleted_at": None, "status": InvoiceStatus.FINALIZED.value},
                    session=active,
                )
                if not existing:
                    raise HTTPException(status_code=404, detail="Finalized invoice not found")
                if (existing.get("firm_id") or "NJ") != firm_id:
                    raise HTTPException(status_code=404, detail="Invoice not found")
                if existing.get("updated_at") != body.expected_updated_at:
                    raise HTTPException(status_code=409, detail="Invoice changed after you opened it. Refresh and try again.")
                now = get_ist_now_isoformat()
                updated = await database.db.invoices.find_one_and_update(
                    {
                        "id": invoice_id,
                        "deleted_at": None,
                        "status": InvoiceStatus.FINALIZED.value,
                        "updated_at": existing.get("updated_at"),
                    },
                    {"$set": {
                        "payment_due_date": date_value,
                        "revision": int(existing.get("revision", 0) or 0) + 1,
                        "updated_at": now,
                    }},
                    return_document=True,
                    session=active,
                )
                if not updated:
                    raise HTTPException(status_code=409, detail="Invoice changed while saving. Try again.")
                if idempotency_key:
                    from pymongo.errors import DuplicateKeyError as _DupKeyError
                    try:
                        await database.db.invoice_revisions.insert_one({
                            "id": str(uuid.uuid4()),
                            "invoice_id": invoice_id,
                            "operation": "payment_due_date_update",
                            "idempotency_key": idempotency_key,
                            "request_fingerprint": _invoice_operation_fingerprint({
                                "payment_due_date": date_value,
                            }),
                            "before": {"payment_due_date": existing.get("payment_due_date")},
                            "after": {"payment_due_date": date_value},
                            "performed_by": str(current_user.get("id", current_user.get("_id", ""))),
                            "created_at": now,
                        }, session=active)
                    except _DupKeyError:
                        pass
                return updated

            updated = await session.with_transaction(apply)
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Payment due date update failed for invoice %s", invoice_id)
        raise HTTPException(status_code=500, detail="Date update failed safely; nothing was changed") from exc

    try:
        await create_audit_log(
            action="update_payment_due_date",
            resource_type="invoice",
            resource_id=invoice_id,
            user=current_user,
            firm_id=firm_id,
            details={
                "invoice_number": updated.get("invoice_number"),
                "payment_due_date": date_value,
            },
        )
    except Exception as audit_error:
        logging.warning("Post-commit due-date audit failed for %s: %s", invoice_id, audit_error)

    return sanitize_doc(updated)
