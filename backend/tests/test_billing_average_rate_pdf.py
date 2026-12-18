import asyncio
from pathlib import Path
from types import SimpleNamespace
import sys
from unittest.mock import AsyncMock

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers import billing, billing_print


def split_invoice(firm_id):
    return {
        "id": "inv-1",
        "firm_id": firm_id,
        "invoice_number": "IE1/0205" if firm_id == "IE1" else "NJ/1/INV/0205",
        "created_at": "2026-08-26T12:00:00+05:30",
        "customer_name": "Test Customer",
        "items": [{
            "description": "Bangles",
            "qty": 1,
            "purity": "22K",
            "gross_weight": 49.39,
            "less_weight": 0,
            "net_weight": 49.39,
            "metal_rate": 14525.32,
            "metal_value": 717405.50,
            "making_charge_amount": 0,
            "addons_total": 0,
            "rate_splits": [
                {"weight": 42.5, "rate": 14497},
                {"weight": 6.89, "rate": 14700},
            ],
        }],
        "subtotal": 717405.50,
        "grand_total": 717405.50,
        "payments": [{"payment_method": "Cash", "amount": 1000}],
    }


def render(monkeypatch, invoice, template_format=None):
    invoices = SimpleNamespace(find_one=AsyncMock(return_value=invoice))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))
    monkeypatch.setattr(billing_print, "verify_firm_access", lambda firm_id, request: firm_id)
    monkeypatch.setattr(billing_print, "_get_logo_b64", lambda name: "")
    response = asyncio.run(billing_print.get_invoice_html(
        invoice["id"], request=SimpleNamespace(), firm_id=invoice["firm_id"], format=template_format, current_user={"role": "admin"},
    ))
    return response.body.decode()


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
@pytest.mark.parametrize("template_format", [None, "quotation"])
def test_browser_print_indian_currency_grouping(monkeypatch, firm_id, template_format):
    invoice = split_invoice(firm_id)
    invoice.update(grand_total=23460334.46, balance_due=23460334.46)
    html = render(monkeypatch, invoice, template_format)
    assert "2,34,60,334.46" in html
    assert "23,460,334.46" not in html


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
def test_invoice_html_shows_average_rate_calculation_below_amount_words(monkeypatch, firm_id):
    html = render(monkeypatch, split_invoice(firm_id))

    assert "Average Rate Calculation" in html
    assert "42.500 g × ₹ 14,497.00/g" in html
    assert "6.890 g × ₹ 14,700.00/g" in html
    assert "₹ 7,17,405.50 ÷ 49.390 g" in html
    assert "Avg ₹ 14,525.32/g" in html
    assert html.index("Amount in words") < html.index("Average Rate Calculation")
    assert html.index("Average Rate Calculation") < html.index("Payments received")


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
def test_invoice_html_omits_average_rate_box_for_normal_items(monkeypatch, firm_id):
    invoice = split_invoice(firm_id)
    invoice["items"][0].pop("rate_splits")

    assert "Average Rate Calculation" not in render(monkeypatch, invoice)


def test_nj_einvoice_shows_average_rate_calculation(monkeypatch):
    invoice = split_invoice("NJ")
    invoice["irn"] = "test-irn"

    assert "Average Rate Calculation" in render(monkeypatch, invoice)


def test_invoice_html_omits_inconsistent_average_rate_data(monkeypatch):
    invoice = split_invoice("NJ")
    invoice["items"][0]["rate_splits"][1]["weight"] = 1

    assert "Average Rate Calculation" not in render(monkeypatch, invoice)


def test_average_rate_description_is_html_escaped(monkeypatch):
    invoice = split_invoice("NJ")
    invoice["items"][0]["description"] = '<img src=x onerror="alert(1)">'
    html = render(monkeypatch, invoice)

    average_section = html[html.index("Average Rate Calculation"):html.index("Payments received")]
    assert "<img src=x" not in average_section
    assert "&lt;img src=x" in average_section
