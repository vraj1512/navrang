"""
Unit tests for app/utils/money_utils.py — the Decimal money math that every
invoice/order total depends on. Pure functions, no DB, no env needed.

Targets verified by reading the source directly (not assumed):
  money_round, to_decimal, calculate_making_weight,
  calculate_order_totals, apply_discount
"""
import importlib.util
import os
from decimal import Decimal

# Load money_utils.py directly by file path. It only imports `decimal` and
# `typing`, so this avoids triggering app/utils/__init__.py (which eagerly
# pulls in security/audit/db deps). Keeps these pure tests dependency-free.
_MOD_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "app", "utils", "money_utils.py",
)
_spec = importlib.util.spec_from_file_location("money_utils", _MOD_PATH)
money_utils = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(money_utils)

to_decimal = money_utils.to_decimal
money_round = money_utils.money_round
calculate_making_weight = money_utils.calculate_making_weight
calculate_order_totals = money_utils.calculate_order_totals
apply_discount = money_utils.apply_discount


# ---------- to_decimal ----------

def test_to_decimal_passthrough_decimal():
    d = Decimal("8.610")
    assert to_decimal(d) is d


def test_to_decimal_float_via_str_avoids_binary_drift():
    # str(7200.50) keeps the human value, not the float repr
    assert to_decimal(7200.50) == Decimal("7200.50")


# ---------- money_round (ROUND_HALF_UP to 2dp) ----------

def test_money_round_kills_float_noise():
    assert money_round(61992.00000001) == Decimal("61992.00")


def test_money_round_half_up_from_string():
    assert money_round("7318.499") == Decimal("7318.50")


def test_money_round_half_up_third_decimal():
    assert money_round("100.125") == Decimal("100.13")


def test_money_round_always_two_places():
    assert str(money_round(5)) == "5.00"


# ---------- calculate_making_weight (custom billing rule) ----------

def test_making_weight_exact_whole_stays():
    assert calculate_making_weight("5.00") == Decimal("5.0")
    assert calculate_making_weight("4.00") == Decimal("4.0")


def test_making_weight_low_fraction_rounds_to_half():
    # 0.01–0.49 → 0.5
    assert calculate_making_weight("5.25") == Decimal("5.5")
    assert calculate_making_weight("5.49") == Decimal("5.5")
    assert calculate_making_weight("5.01") == Decimal("5.5")


def test_making_weight_exact_half_kept():
    assert calculate_making_weight("5.50") == Decimal("5.5")


def test_making_weight_high_fraction_rounds_up_whole():
    # 0.51–0.99 → next whole
    assert calculate_making_weight("5.51") == Decimal("6")
    assert calculate_making_weight("1.80") == Decimal("2")
    assert calculate_making_weight("5.99") == Decimal("6")


# ---------- calculate_order_totals ----------

def test_order_totals_docstring_example():
    r = calculate_order_totals(
        weight_grams="5.25",
        gold_rate_per_gram="7200",
        making_rate_per_gram="850",
    )
    assert r["billable_making_weight"] == Decimal("5.5")
    assert r["gold_value"] == Decimal("37800.00")   # 5.25 * 7200
    assert r["making_charges"] == Decimal("4675.00")  # 5.5 * 850 (billable wt)
    assert r["subtotal"] == Decimal("42475.00")
    assert r["total"] == r["subtotal"]


def test_order_totals_making_uses_billable_not_actual_weight():
    # 5.25g actual but making billed on 5.5g — the core custom rule
    r = calculate_order_totals(weight_grams="5.25", gold_rate_per_gram="0",
                               making_rate_per_gram="1000")
    assert r["making_charges"] == Decimal("5500.00")  # 5.5 * 1000, NOT 5250


def test_order_totals_fixed_making_when_no_per_gram():
    r = calculate_order_totals(weight_grams="10", gold_rate_per_gram="7000",
                               making_charges_fixed="1234.56")
    assert r["making_charges"] == Decimal("1234.56")
    assert r["gold_value"] == Decimal("70000.00")


def test_order_totals_sums_all_charges():
    r = calculate_order_totals(weight_grams="1", gold_rate_per_gram="100",
                               making_charges_fixed="10", stone_charges="20",
                               hallmark_charges="30", other_charges="40")
    # 100 + 10 + 20 + 30 + 40
    assert r["subtotal"] == Decimal("200.00")


# ---------- apply_discount ----------

def test_apply_discount_percent():
    r = apply_discount("100000", discount_percent="5")
    assert r["discount_amount"] == Decimal("5000.00")
    assert r["grand_total"] == Decimal("95000.00")


def test_apply_discount_fixed_overrides_percent():
    # fixed amount wins when both provided
    r = apply_discount("100000", discount_percent="5", discount_amount="1000")
    assert r["discount_amount"] == Decimal("1000.00")
    assert r["grand_total"] == Decimal("99000.00")
    assert r["discount_percent"] == Decimal("1.00")  # back-computed 1000/100000*100


def test_apply_discount_none():
    r = apply_discount("100000")
    assert r["discount_amount"] == Decimal("0")
    assert r["grand_total"] == Decimal("100000.00")


def test_apply_discount_zero_subtotal_no_divzero():
    r = apply_discount("0", discount_amount="0")
    assert r["grand_total"] == Decimal("0.00")
