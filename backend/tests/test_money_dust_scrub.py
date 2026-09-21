"""Tests for the money-dust scrub script (review #6, INV/0044 follow-up)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))

from scrub_invoice_money_dust import (  # noqa: E402
    build_updates,
    clean_invoice_rows,
    clean_value,
    has_dust,
)


def test_clean_value_rounds_dust_to_paise():
    cleaned, changed = clean_value(185118.72164)
    assert changed
    assert cleaned == 185118.72


def test_clean_value_whole_rupee_mode():
    cleaned, changed = clean_value(185118.72164, whole_rupee=True)
    assert changed
    assert cleaned == 185119.0


def test_clean_value_passes_exact_values_through():
    assert clean_value(185118.72) == (185118.72, False)
    assert clean_value(185119) == (185119, False)
    assert clean_value(None) == (None, False)
    assert clean_value(0) == (0, False)


def test_clean_value_skips_non_numeric():
    # Strings that are not money are left alone (reported, not crashed on)
    cleaned, changed = clean_value("Finalized")
    assert not changed


def test_has_dust_detects_inv0044_case():
    assert has_dust(185118.72164)
    assert not has_dust(185118.72)


def test_build_updates_invoice_grand_total_and_payments():
    doc = {
        "id": "inv-1",
        "invoice_number": "INV/0044",
        "grand_total": 185118.72164,
        "balance_due": 50000.105,
        "payments": [
            {"amount": 100.005, "method": "cash"},
            {"amount": 100.0, "method": "upi"},
        ],
    }
    set_body, notes = build_updates(doc, "invoices")
    assert set_body["grand_total"] == 185119.0
    assert set_body["balance_due"] == 50000.11  # half-up at paise
    assert set_body["payments"][0]["amount"] == 100.01  # 100.005 -> half-up 100.01
    assert set_body["payments"][1]["amount"] == 100.0
    assert any("grand_total" in n for n in notes)


def test_build_updates_untouched_documents_produce_no_writes():
    doc = {
        "id": "inv-2",
        "grand_total": 185119,
        "balance_due": 0,
        "payments": [{"amount": 250.5}],
    }
    set_body, notes = build_updates(doc, "invoices")
    assert set_body == {}
    assert notes == []

def test_build_updates_settlement_fields():
    doc = {"id": "s-1", "amount": 52300.000000001, "rate_per_gram": 7155.55}
    set_body, notes = build_updates(doc, "settlements")
    assert set_body["amount"] == 52300.0
    assert "rate_per_gram" not in set_body
