"""Item 5: aggregation sums of already-rounded invoice totals must stay exact.

The invoice pipeline quantizes every money field to paise and rounds the grand
total to whole rupees (billing._recalculate_invoice_money). The only residual
float surface is reporting: Mongo ``$sum`` accumulates doubles sequentially,
so many invoices are added in IEEE-754 arithmetic.

This test pins the invariant that makes those aggregations safe:
- every stored grand_total is an exact whole-rupee double, and
- sequential double addition of those totals stays exact well into crore-range
  totals (all partial sums are integers below 2**53).

It also documents the failure mode that whole-rupee totals avoid: the same
sequential accumulation of fractional paise values drifts (OPS-05 legacy value
185118.72, and 0.01 repeated 100 times). No production code is exercised beyond
the pure invoice money builder.
"""
import os
from decimal import Decimal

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

from app.routers import billing


def _has_at_most_two_decimals(value: float) -> bool:
    return Decimal(str(value)).as_tuple().exponent >= -2


def _mongo_sum_double(values) -> float:
    """Sequential IEEE-754 addition, matching Mongo's $sum accumulator.

    Deliberately not Python 3.12's sum(), which uses compensated summation and
    would hide the float drift this test is meant to catch.
    """
    total = 0.0
    for value in values:
        total += value
    return total


def _basket(index: int) -> dict:
    """One deterministic, realistic gold invoice basket."""
    gross_weight = round(2.0 + (index % 11) * 1.375, 3)
    less_weight = (0.0, 0.125, 0.25)[index % 3]
    net_weight = round(gross_weight - less_weight, 3)
    metal_rate = round(6900.0 + index * 73.45, 2)

    making_type = ("Fixed", "/g", "%")[index % 3]
    if making_type == "Fixed":
        making_rate = round(750.0 + index * 111.25, 2)
    elif making_type == "/g":
        making_rate = round(320.0 + (index % 5) * 37.5, 2)
    else:
        making_rate = round(6.5 + (index % 4) * 1.25, 2)

    addons = []
    if index % 3 == 0:
        addons.append({
            "addon_type": "HM STAMP PROCESS CHECKING CARD",
            "label": "Hallmark",
            "quantity": 1,
            "weight": 0,
            "rate": 0,
            "percent": 1.5 if index % 6 == 0 else None,
            "amount": round(180.0 + index * 21.35, 2),
        })
    if index % 5 == 0:
        addons.append({
            "addon_type": "PACKAGING",
            "label": "Box",
            "quantity": 2,
            "weight": 0,
            "rate": 0,
            "amount": round(42.75 + index * 3.2, 2),
        })

    if index % 4 == 0:
        ghat_type, ghat_value = "weight", 0.25
    elif index % 4 == 1:
        ghat_type, ghat_value = "amount", round(125.75 + index * 3.5, 2)
    else:
        ghat_type, ghat_value = None, 0

    return {
        "description": f"Gold ornament {index + 1}",
        "gross_weight": gross_weight,
        "less_weight": less_weight,
        "net_weight": net_weight,
        "metal_rate": metal_rate,
        "making_charge_type": making_type,
        "making_charge_rate": making_rate,
        "ghat_type": ghat_type,
        "ghat_value": ghat_value,
        "addons": addons,
        "other_charges": round((index % 7) * 17.35, 2),
    }


def _build_invoices(count: int = 40) -> list[dict]:
    invoices = []
    for index in range(count):
        firm_id = "IE1" if index % 4 == 0 else "NJ"
        tax_mode = ("cgst_sgst", "none", "igst")[index % 3] if firm_id == "NJ" else "none"

        discount_percent = None
        discount_amount = 0.0
        if index % 6 == 0:
            discount_amount = round(101.25 + index * 1.5, 2)
        elif index % 7 == 0:
            discount_percent = 0.5

        old_gold_exchange = {"exchange_value": round(250.75 + index * 9.25, 2)} if index % 9 == 0 else None
        udhar_amount = round(500.0 + index * 12.25, 2) if index % 5 == 0 else 0.0

        invoices.append(billing._recalculate_invoice_money(
            [_basket(index)],
            firm_id=firm_id,
            tax_mode=tax_mode,
            discount_percent=discount_percent,
            discount_amount=discount_amount,
            old_gold_exchange=old_gold_exchange,
            udhar_amount=udhar_amount,
        ))
    return invoices


@pytest.fixture(scope="module")
def invoices() -> list[dict]:
    return _build_invoices()


def test_invoice_spread_is_dust_free_and_whole_rupee(invoices):
    assert len(invoices) == 40

    money_fields = ("subtotal", "discount_amount", "round_off", "udhar_amount")
    item_money_fields = (
        "metal_value", "metal_rate", "ghat_amount", "making_charge_rate",
        "making_charge_amount", "addons_total", "stone_charge", "other_charges",
        "cgst_amount", "sgst_amount", "igst_amount",
        "total_value_before_tax", "total_value",
    )
    tax_fields = ("cgst_amount", "sgst_amount", "igst_amount", "total_tax")

    for index, money in enumerate(invoices):
        for field in money_fields:
            assert _has_at_most_two_decimals(money[field]), (
                f"invoice {index} {field} has float dust: {money[field]!r}"
            )
        for field in tax_fields:
            value = money["tax_details"][field]
            assert _has_at_most_two_decimals(value), (
                f"invoice {index} tax_details.{field} has float dust: {value!r}"
            )

        grand_total = money["grand_total"]
        assert grand_total == int(grand_total), (
            f"invoice {index} grand_total must be whole rupees: {grand_total!r}"
        )
        assert _has_at_most_two_decimals(grand_total)

        for item in money["items"]:
            for field in item_money_fields:
                assert _has_at_most_two_decimals(item[field]), (
                    f"invoice {index} item.{field} has float dust: {item[field]!r}"
                )


def test_sequential_mongo_sum_matches_exact_decimal_sum(invoices):
    totals = [money["grand_total"] for money in invoices]
    repeats = 100
    thousands_of_invoices = totals * repeats

    aggregate = _mongo_sum_double(thousands_of_invoices)
    exact_sum = sum(int(total) for total in thousands_of_invoices)

    assert aggregate == exact_sum
    assert aggregate == int(aggregate)
    assert Decimal(str(aggregate)) == Decimal(exact_sum)


def test_whole_rupee_doubles_stay_exact_while_paise_values_drift():
    # Whole-rupee totals are exact integer doubles, so sequential addition is exact.
    whole_rupee_total = _mongo_sum_double([185118.0] * 3000)
    assert whole_rupee_total == 555354000.0
    assert whole_rupee_total == int(whole_rupee_total)

    # Fractional paise values do drift under sequential double accumulation.
    paise_total = _mongo_sum_double([185118.72] * 30)
    assert paise_total != 5553561.60
    assert paise_total == 5553561.600000001

    penny_drift = _mongo_sum_double([0.01] * 100)
    assert penny_drift != 1.0
    assert penny_drift == 1.0000000000000007
