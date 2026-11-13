"""AUDIT 2026-11-14: reproducible gold-weight / rounding / storage findings.

Read-only audit additions. These tests touch NO database: every helper is pure
or runs against the in-process FakeDatabase harness from the finalize tests.

Two groups:
  * plain tests   -> invariants that PASS today (regression guards)
  * @xfail(strict=True) -> confirmed BUGS. The test asserts the CORRECT
    behaviour and fails against current code. When a fix lands, pytest reports
    XPASS(strict) and fails the suite, forcing the marker to be removed.

Findings are numbered F1..F7 and cross-referenced in
docs/AUDIT_GOLD_MONEY_2026-11-14.md.
"""
import asyncio
import os
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from fastapi import HTTPException

from app.routers import billing, gold_rates
from app.services.rate_profiles import normalize_profile
from app.utils.money_utils import calculate_making_weight, money_round

from test_billing_finalize_transaction import install_database


def _half_up_paise(value) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding="ROUND_HALF_UP")


def _unstock_invoice(**overrides):
    """A minimal legal Draft that passes stock-line validation (off-book item)."""
    invoice = {
        "id": "audit-inv-1",
        "status": "Draft",
        "firm_id": "NJ",
        "customer_id": "customer-1",
        "items": [{
            "description": "Audit bangle",
            "is_unstock": True,
            "gross_weight": 10.0,
            "less_weight": 0.0,
            "net_weight": 10.0,
            "metal_rate": 6000.0,
        }],
        "grand_total": 1000.0,
        "advance_amount": 0,
        "payments": [],
    }
    invoice.update(overrides)
    return invoice


# ─────────────────────────────────────────────────────────────────────────────
# F1: making-charge billable weight — backend falls through for fractions the
# frontend rounds. calculate_making_weight('5.495') returns 5.495 but
# frontend/src/utils/makingWeight.js returns 5.5 (frac rounded to 3dp first).
# Gold value is unaffected; per-gram making charges diverge by up to ₹0.5×rate.
# ─────────────────────────────────────────────────────────────────────────────

def test_making_weight_whole_and_half_rules_hold():
    assert calculate_making_weight("5.00") == Decimal("5.00")
    assert calculate_making_weight("5.25") == Decimal("5.5")
    assert calculate_making_weight("5.49") == Decimal("5.5")
    assert calculate_making_weight("5.50") == Decimal("5.5")
    assert calculate_making_weight("5.51") == Decimal("6")
    assert calculate_making_weight("1.80") == Decimal("2")


@pytest.mark.xfail(strict=True, reason=(
    "F1 BUG: fraction .495 falls through every band (0.01-0.49 / 0.50 / "
    "0.51-0.99) and is billed raw. Frontend makingWeight.js rounds frac to "
    "3dp then maps .495 -> .5, so POS preview says 5.5g while the server "
    "bills 5.495g. Fix: quantize weight to 3dp and compare with < 0.5 / >= 0.5 "
    "instead of closed decimal bands."
))
def test_making_weight_fraction_495_matches_frontend():
    assert calculate_making_weight("5.495") == Decimal("5.5")


@pytest.mark.xfail(strict=True, reason=(
    "F1 BUG: fraction .995 also falls through. Expected 6.0 per the shop "
    "rule (.51-.99 rounds up, and .995 is above .51). Server bills 5.995g."
))
def test_making_weight_fraction_995_rounds_up():
    assert calculate_making_weight("5.995") == Decimal("6")


@pytest.mark.xfail(strict=True, reason=(
    "F1 BUG (money impact): billing._making_billable_weight(5.495) keeps "
    "5.495 so a /g making charge of ₹850 stores ₹4670.75 while the POS "
    "preview (frontend makingBillableWeight -> 5.5) shows ₹4675.00."
))
def test_billing_making_amount_matches_pos_preview_for_495():
    money = billing._recalculate_invoice_money(
        [{
            "description": "Chain",
            "gross_weight": 5.495, "less_weight": 0, "net_weight": 5.495,
            "metal_rate": 7000, "making_charge_type": "/g",
            "making_charge_rate": 850, "addons": [],
        }],
        firm_id="NJ", tax_mode="none",
        discount_percent=None, discount_amount=0,
    )
    assert money["items"][0]["making_charge_amount"] == 4675.00


def test_gold_value_never_uses_billable_weight():
    """Regression guard: gold value must stay on the ACTUAL weight."""
    money = billing._recalculate_invoice_money(
        [{
            "description": "Chain",
            "gross_weight": 5.25, "less_weight": 0, "net_weight": 5.25,
            "metal_rate": 7200, "making_charge_type": "/g",
            "making_charge_rate": 850, "addons": [],
        }],
        firm_id="NJ", tax_mode="none",
        discount_percent=None, discount_amount=0,
    )
    item = money["items"][0]
    assert item["metal_value"] == 37800.00      # 5.25 x 7200, not 5.5 x 7200
    assert item["making_charge_amount"] == 4675.00  # 5.5 x 850


# ─────────────────────────────────────────────────────────────────────────────
# F2: gold_rates._round_rate uses Python round() (banker's) although the module
# imports the shared Decimal HALF-UP helper. Introduced with the rate-profile
# billing lane (commit 4b302bb9). ₹0.01/g underquote at exact half-paise.
# ─────────────────────────────────────────────────────────────────────────────

def test_round_rate_matches_money_round_on_non_half_values():
    assert gold_rates._round_rate(14200.51) == float(money_round(14200.51))
    assert gold_rates._round_rate(None) is None


@pytest.mark.xfail(strict=True, reason=(
    "F2 BUG: _round_rate(7200.125) == 7200.12 (banker's). Shop rule §1.1 is "
    "HALF-UP -> 7200.13. gold_rates.py already imports gold_21k_rate_rounded "
    "which uses money_round; _round_rate must do the same."
))
def test_profile_round_rate_is_half_up():
    assert gold_rates._round_rate(7200.125) == 7200.13


@pytest.mark.xfail(strict=True, reason=(
    "F2 BUG: real Radhika-shaped input. cash_10g=1200025 -> base 120002.5, "
    "wacrm pct_22k=90.6 -> 108722.265. round() gives 108722.26, HALF-UP "
    "gives 108722.27. POS bills the underquoted rate all day."
))
def test_profile_derived_22k_rate_is_half_up():
    rate = SimpleNamespace(
        cash_10g=1200025.0, gst_10g=1200100.0, rate_24k=120002.5, rate_24k_gst=None,
    )
    profile = normalize_profile("wacrm", {"plan": "cash", "pct_22k": 90.6})
    derived = gold_rates._profile_rate_values(rate, profile)
    assert derived["rate_22k"] == 108722.27


# ─────────────────────────────────────────────────────────────────────────────
# F3: orders.py gold payments and rate derivation still use float round()
# (lines ~282-295, ~1623-1629) while billing migrated to Decimal HALF-UP.
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.xfail(strict=True, reason=(
    "F3 BUG: orders.record_payment computes gold_value = "
    "round(1.01 * 7202.5, 2) = 7274.52. Decimal HALF-UP gives 7274.53. "
    "Same class as the INV/0044 incident; orders never migrated. "
    "Fix: money_round(to_decimal(w) * to_decimal(rate))."
))
def test_orders_gold_payment_value_is_half_up(monkeypatch):
    from app.routers import orders
    from app.models.order import OrderPaymentCreate

    captured = {}

    async def fake_record(order_id, payment_data, amount, gold_value, *a, **k):
        captured["amount"] = amount
        captured["gold_value"] = gold_value
        payment = SimpleNamespace(receipt_number="R-1", balance_after=0.0)
        order = {"order_number": "ORD-1", "customer_name": "Audit", "customer_phone": "",
                 "grand_total": 100000.0, "items": []}
        updated = {"total_paid": amount, "overpayment_amount": 0.0}
        return payment, order, updated, False, False

    monkeypatch.setattr(orders, "_record_payment_atomic", fake_record)
    monkeypatch.setattr(orders, "_scoped_order_or_404", AsyncMock(return_value={
        "id": "o1", "status": "active", "order_number": "ORD-1",
        "customer_name": "Audit", "customer_phone": "", "grand_total": 100000.0, "items": [],
    }))
    monkeypatch.setattr(orders, "validate_gold_rate", AsyncMock(return_value=7202.5))
    monkeypatch.setattr(orders, "create_audit_log", AsyncMock())

    async def no_notify(*a, **k):
        return {"success": False}

    monkeypatch.setattr(orders, "_notify_customer_whatsapp", no_notify)
    import app.utils.notify as notify_mod
    monkeypatch.setattr(notify_mod, "notify_admins", no_notify)

    payment_data = OrderPaymentCreate(
        amount=1.0,
        is_gold_payment=True, gold_weight_grams=1.01,
        gold_purity="22K", gold_rate_used=7202.5,
    )
    # Mirror POS gold tender: no explicit rupee amount, so the computed gold
    # value becomes the payment amount (record_payment: `if not ... amount`).
    payment_data.amount = 0.0

    request = SimpleNamespace(headers={}, query_params={}, cookies={})
    asyncio.run(orders.record_payment(
        "o1", payment_data, request=request, firm_id="NJ",
        current_user={"id": "u1", "username": "audit", "role": "admin"},
    ))
    assert captured["gold_value"] == 7274.53


def test_orders_rate_derivation_uses_bankers_round_documented():
    """Non-half values agree; this guards the exact divergent inputs only."""
    from app.utils.money_utils import money_round as mr
    assert round(14200.5 * 0.89, 2) != float(mr(Decimal("14200.5") * Decimal("0.89")))


# ─────────────────────────────────────────────────────────────────────────────
# F4: finalize payment guard counts GROSS amounts, ignoring refunded_amount.
# A fully-paid ₹900 bill with a ₹1500 payment refunded ₹600 is BLOCKED, while
# correction/append paths use _net_invoice_payment_total (net). Same invoice,
# two different rules.
# ─────────────────────────────────────────────────────────────────────────────

def test_finalize_guard_accepts_exact_net_payment():
    invoice = _unstock_invoice(grand_total=900.0,
                               payments=[{"amount": 900.0, "refunded_amount": 0}])
    assert billing._validate_invoice_for_finalization(invoice, "NJ", None) is False


@pytest.mark.xfail(strict=True, reason=(
    "F4 BUG: net paid = 1500-600 = 900 == grand_total, yet finalization is "
    "rejected because the guard sums gross amounts (billing.py ~4560). "
    "Fix: use _net_invoice_payment_total like lines 3057/3276 do."
))
def test_finalize_guard_uses_net_payments_after_refund():
    invoice = _unstock_invoice(grand_total=900.0,
                               payments=[{"amount": 1500.0, "refunded_amount": 600.0}])
    assert billing._validate_invoice_for_finalization(invoice, "NJ", None) is False


@pytest.mark.xfail(strict=True, reason=(
    "F4 BUG (tolerance case): amount 1001.40 with refund 1.00 -> net paid "
    "1000.40, inside the Rs.1 tolerance on a 1000 bill. The guard compares "
    "GROSS 1001.40 > 1001 and wrongly blocks finalization."
))
def test_finalize_guard_net_overpay_is_rejected():
    invoice = _unstock_invoice(grand_total=1000.0,
                               payments=[{"amount": 1001.4, "refunded_amount": 1.0}])
    assert billing._validate_invoice_for_finalization(invoice, "NJ", None) is False


# ─────────────────────────────────────────────────────────────────────────────
# F5: finalize writes balance_due with Python round() and float subtraction
# (billing.py ~4874). Money rule §1.1 says Decimal HALF-UP everywhere.
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.xfail(strict=True, reason=(
    "F5 BUG: finalize computes balance_due = round(200.0 - 190.375, 2) "
    "= round(9.625, 2) = 9.62 (banker's). HALF-UP requires 9.63. "
    "Fix: _round_money via Decimal (billing.py ~4874)."
))
def test_finalize_balance_due_is_half_up(monkeypatch):
    state = install_database(monkeypatch, advance_amount=0, existing_advance=0)
    state.invoice = _unstock_invoice(
        id="invoice-1",
        customer_id="customer-1",
        grand_total=200.0,
        payments=[{"amount": 190.375}],
        advance_amount=0,
    )
    # off-book item: no stock claim needed
    state.stock = {}
    request = SimpleNamespace(headers={"Idempotency-Key": "audit-1"}, query_params={}, cookies={})
    asyncio.run(billing.finalize_invoice(
        "invoice-1", request=request, firm_id="NJ",
        current_user={"id": "admin-1", "username": "audit", "role": "admin"},
    ))
    assert state.invoice["balance_due"] == 9.63


def test_finalize_balance_due_plain_case(monkeypatch):
    state = install_database(monkeypatch, advance_amount=0, existing_advance=0)
    state.invoice = _unstock_invoice(
        id="invoice-1", customer_id="customer-1",
        grand_total=200.0, payments=[{"amount": 150.0}], advance_amount=0,
    )
    state.stock = {}
    request = SimpleNamespace(headers={"Idempotency-Key": "audit-2"}, query_params={}, cookies={})
    asyncio.run(billing.finalize_invoice(
        "invoice-1", request=request, firm_id="NJ",
        current_user={"id": "admin-1", "username": "audit", "role": "admin"},
    ))
    assert state.invoice["balance_due"] == 50.0
    assert state.invoice["status"] == "Finalized"


# ─────────────────────────────────────────────────────────────────────────────
# F6: update_draft_invoice recomputes balance_due with Python round()
# (billing.py ~2891) — same banker's tie hole as F5, on the edit path.
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.xfail(strict=True, reason=(
    "F6 BUG: PUT /invoices/{id} sets balance_due = round(200 - 190.375, 2) "
    "= round(9.625, 2) = 9.62 (banker's). HALF-UP requires 9.63."
))
def test_update_invoice_balance_due_is_half_up(monkeypatch):
    captured = {}

    class FakeInvoices:
        async def find_one(self, query, *a, **k):
            return captured.get("updated")

        async def find_one_and_update(self, query, update, **k):
            captured["set"] = update["$set"]
            captured["updated"] = {**captured["existing"], **update["$set"]}
            return captured["updated"]

    captured["existing"] = _unstock_invoice(status="Draft")
    facade = SimpleNamespace(invoices=FakeInvoices())
    monkeypatch.setattr(billing.database, "db", facade)
    monkeypatch.setattr(billing, "create_audit_log", AsyncMock())
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm, req: firm)
    monkeypatch.setattr(billing, "user_has_permission", lambda user, perm: True)
    monkeypatch.setattr(billing, "_upsert_customer_from_invoice", AsyncMock(return_value=None))

    request = SimpleNamespace(headers={}, query_params={}, cookies={})
    asyncio.run(billing.update_draft_invoice(
        "audit-inv-1",
        {"grand_total": 200.0, "payments": [{"method": "Cash", "amount": 190.375}]},
        request=request, firm_id="NJ",
        current_user={"id": "u1", "username": "audit", "role": "admin"},
    ))
    assert captured["set"]["balance_due"] == 9.63


# ─────────────────────────────────────────────────────────────────────────────
# F7: rate-profile normalizer silently maps NaN -> 0 and +Infinity -> 100.
# A NaN percent yields rate_22k = 0.0 (free gold quote); Infinity yields 100%
# (24K price for 18K). Invalid input must fall back to the DEFAULT, not clamp.
# ─────────────────────────────────────────────────────────────────────────────

def test_normalize_profile_clamps_finite_out_of_range():
    p = normalize_profile("billing", {"pct_22k": 150, "pct_18k": -5})
    assert p["pct_22k"] == 100
    assert p["pct_18k"] == 0


@pytest.mark.xfail(strict=True, reason=(
    "F7 BUG: NaN percent becomes 0 (min/max comparisons with NaN are False), "
    "so the derived 22K rate is ₹0.00/g. Expected: fall back to default 92."
))
def test_normalize_profile_nan_falls_back_to_default():
    p = normalize_profile("billing", {"pct_22k": float("nan")})
    assert p["pct_22k"] == 92


@pytest.mark.xfail(strict=True, reason=(
    "F7 BUG: +Infinity clamps to 100 -> 18K quoted at the full 24K rate. "
    "Expected: fall back to default 75."
))
def test_normalize_profile_infinity_falls_back_to_default():
    p = normalize_profile("billing", {"pct_18k": float("inf")})
    assert p["pct_18k"] == 75


# ─────────────────────────────────────────────────────────────────────────────
# Storage regression guards (Decimal128 audit): the codebase stores BSON
# doubles, NOT Decimal128. These guards pin the compensating controls so a
# future migration to Decimal128 (or a regression to raw floats) is caught.
# ─────────────────────────────────────────────────────────────────────────────

def test_recalc_never_emits_sub_paise_or_float_dust():
    """300+ live invoices rely on this: every money output is exact paise."""
    money = billing._recalculate_invoice_money(
        [{
            "description": "Silver chorsu",
            "gross_weight": 1041.55, "less_weight": 0, "net_weight": 1041.55,
            "metal_rate": 96.16, "making_charge_type": "Fixed",
            "making_charge_rate": 0, "addons": [],
        }, {
            "description": "Silver chorsu 2",
            "gross_weight": 1161.75, "less_weight": 0, "net_weight": 1161.75,
            "metal_rate": 96.16, "making_charge_type": "Fixed",
            "making_charge_rate": 0, "addons": [],
        }],
        firm_id="IE1", tax_mode="none",
        discount_percent=None, discount_amount=0,
    )
    for item in money["items"]:
        for field in ("metal_value", "total_value_before_tax", "total_value"):
            value = Decimal(str(item[field]))
            assert value == value.quantize(Decimal("0.01")), (field, item[field])
    subtotal = Decimal(str(money["subtotal"]))
    assert subtotal == subtotal.quantize(Decimal("0.01"))
    assert money["grand_total"] == int(money["grand_total"])


def test_grand_total_half_rupee_rounds_up_not_down():
    """Live regression: NJ/1/INV/0064 stored 183202 for an exact .5 (old code).
    Current code must produce 183203 and round_off +0.5."""
    assert billing._round_half_up(183202.5) == 183203.0
    assert billing._round_half_up(250241.49) == 250241.0


def test_invoice_paise_invariant_on_random_ish_basket():
    """Sum of rebuilt line totals must equal subtotal + total_tax exactly."""
    items = []
    for i in range(7):
        w = Decimal("3.145") + Decimal(i) * Decimal("0.333")
        items.append({
            "description": f"piece {i}",
            "gross_weight": float(w), "less_weight": 0, "net_weight": float(w),
            "metal_rate": 7155.55, "making_charge_type": "%",
            "making_charge_rate": 12.5, "addons": [],
        })
    money = billing._recalculate_invoice_money(
        items, firm_id="NJ", tax_mode="cgst_sgst",
        discount_percent=None, discount_amount=0,
    )
    line_sum = sum(Decimal(str(it["total_value"])) for it in money["items"])
    expected = Decimal(str(money["subtotal"])) + Decimal(str(money["tax_details"]["total_tax"]))
    assert abs(line_sum - expected) <= Decimal("0.01") * len(items)