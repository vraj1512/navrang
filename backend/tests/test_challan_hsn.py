"""Unrefined gold must not inherit the jewellery HSN."""

from app.models.challan import PURITY_HSN_MAP


def test_unrefined_gold_uses_7108():
    assert PURITY_HSN_MAP["Unrefined Gold"] == "7108"
    assert PURITY_HSN_MAP["Gold"] == "7113"
