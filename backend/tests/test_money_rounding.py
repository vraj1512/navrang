"""Issue 4: money math must be exact paise — no banker's rounding, no float dust.

Real incidents pinned here:
- INV/0044 stored grand_total 185118.72164 (five decimals — impossible in paise)
- Python round() is banker's rounding: round(2.675, 2) == 2.67, losing a paisa
- Grand totals must land on whole rupees (half-up), per the invoice invariant
"""
import os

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
from app.utils.money_utils import money_round


def test_money_round_half_up_not_bankers():
    # Python's round(2.675, 2) == 2.67 (banker's + float wobble). Money must be 2.68.
    # money_round returns Decimal — compare through float().
    assert float(money_round(2.675)) == 2.68
    assert float(money_round("7318.499")) == 7318.50


def test_billing_round_money_matches_shared_rule():
    assert billing._round_money(2.675) == 2.68
    assert billing._round_money(185118.72164) == 185118.72


def test_billing_round_money_3_for_grams():
    assert billing._round_money_3(5.2344999) == 5.234
    assert billing._round_money_3(5.2345) == 5.235


def test_billing_grand_total_whole_rupee_half_up():
    # .5 exactly rounds UP to the next rupee (old floor(x+0.5) wobbled on floats)
    assert billing._round_half_up(185118.5) == 185119.0
    assert billing._round_half_up(185118.4) == 185118.0


def test_billing_grand_total_rejects_negative():
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        billing._round_half_up(-1)
    assert exc.value.status_code == 422


def test_billing_money_parses_through_decimal():
    """A value typed by the user must survive parsing without binary drift."""
    assert billing._money("185118.72164", "total") == 185118.72164
    assert billing._money(0.1, "rate") == 0.1


def test_billing_money_rejects_garbage():
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        billing._money("abc", "amount")
    with pytest.raises(HTTPException):
        billing._money(float("nan"), "amount")


def test_recalculate_invoice_money_is_dust_free():
    """The full invoice rebuild must never emit more than 2 decimals on money
    fields (and grand totals must be whole rupees)."""
    items = [{
        "description": "Gold chain 22K",
        "gross_weight": 10.5,
        "less_weight": 0.5,
        "net_weight": 10.0,
        "metal_rate": 7155.55,
        "making_charge_type": "/g",
        "making_charge_rate": 350.0,
        "addons": [],
        "other_charges": 0,
    }]
    money = billing._recalculate_invoice_money(
        items,
        firm_id="NJ",
        tax_mode="cgst_sgst",
        discount_percent=None,
        discount_amount=0,
    )

    def only_paise(value):
        return round(value, 2) == value

    assert only_paise(money["subtotal"])
    assert only_paise(money["tax_details"]["cgst_amount"])
    assert only_paise(money["tax_details"]["sgst_amount"])
    assert only_paise(money["tax_details"]["total_tax"])
    assert money["grand_total"] == int(money["grand_total"]), "grand total must be whole rupees"
    for item in money["items"]:
        for field in ("metal_value", "ghat_amount", "making_charge_amount",
                      "addons_total", "other_charges", "cgst_amount",
                      "sgst_amount", "igst_amount", "total_value_before_tax", "total_value"):
            assert only_paise(item[field]), f"{field} has float dust: {item[field]}"
        # weights stay at 3dp (grams), never more
        assert round(item["net_weight"], 3) == item["net_weight"]


def test_estimate_finalization_keeps_the_saved_quoted_rate():
    """Finalizing an estimate must use its stored quote rate, not today's rate."""
    quoted_rate = 7312.50
    money = billing._recalculate_invoice_money(
        [{
            "description": "Quoted gold chain",
            "gross_weight": 13.0,
            "less_weight": 0.0,
            "net_weight": 13.0,
            "metal_rate": quoted_rate,
            "making_charge_type": "Fixed",
            "making_charge_rate": 0,
            "addons": [],
            "other_charges": 0,
        }],
        firm_id="NJ",
        tax_mode="cgst_sgst",
        discount_percent=None,
        discount_amount=0,
    )

    assert money["items"][0]["metal_rate"] == quoted_rate
    assert money["items"][0]["metal_value"] == 13 * quoted_rate


def test_recalculate_invoice_money_keeps_addon_percentage_for_resumed_quotes():
    money = billing._recalculate_invoice_money(
        [{
            "description": "HM quoted ring",
            "gross_weight": 1.0,
            "less_weight": 0.0,
            "net_weight": 1.0,
            "metal_rate": 1000,
            "making_charge_type": "Fixed",
            "making_charge_rate": 0,
            "addons": [{
                "addon_type": "HM STAMP PROCESS CHECKING CARD",
                "quantity": 0,
                "weight": 0,
                "rate": 0,
                "percent": 1.5,
                "amount": 15,
            }],
            "other_charges": 0,
        }],
        firm_id="IE1",
        tax_mode="none",
        discount_percent=None,
        discount_amount=0,
    )

    assert money["items"][0]["addons"][0]["percent"] == 1.5


def test_settlement_validator_quantizes_wobbly_input():
    from app.models.settlement import Settlement
    s = Settlement(
        supplier_id="sup-1",
        supplier_name="Ramesh",
        settlement_type="money",
        amount=52300.000000001,  # float dust arriving from anywhere
    )
    assert s.amount == 52300.0


def test_money_to_fine_keeps_milligram_precision_and_derives_rate():
    from app.models.settlement import SettlementCreate

    s = SettlementCreate(
        supplier_id="sup-1",
        supplier_name="Samor Gold",
        settlement_type="money_to_fine",
        amount="0.201",
        cash_paid="3019",
    )

    assert s.amount == 0.201
    assert s.cash_paid == 3019.0
    assert s.rate_per_gram == 15019.9


def test_order_totals_quantity_never_creates_dust():
    from app.models.order import OrderItem
    item = OrderItem(
        description="Test bangle",
        purity="22K",
        estimated_weight_grams=5.25,
        quantity=3,
        locked_gold_rate=7200.0,
        making_rate_per_gram=850.0,
    )
    assert round(item.gold_value, 2) == item.gold_value
    assert round(item.item_total, 2) == item.item_total
