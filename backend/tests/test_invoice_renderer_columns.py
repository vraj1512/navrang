"""The shared renderer must print the same grid the browser shows.

Two bugs lived here:
- `less_weight` and `ghat_display` were missing from the item dicts, so the
  template's `item.ghat_display != '—'` test was true for every line. That
  printed a phantom Ghat column and shifted rate/labour/amount one cell left.
- `ghat_amount` and `other_charges` were missing from the pre-tax subtotal, so
  a ghat bill's subtotal was lower than its own line totals.
"""

import glob
import os
import tempfile
import pytest

from app.services.invoice_renderer import (
    _fmt_inr_indian,
    _fmt_inr,
    _fmt_num,
    _ghat_display,
    render_invoice_html,
    render_invoice_pdf,
)


def _invoice(**overrides):
    inv = {
        "id": "inv-test-1",
        "invoice_number": "NJ/1/INV/0847",
        "firm_id": "NJ",
        "created_at": "2026-11-17T10:00:00",
        "customer_name": "Patel Mehul",
        "customer_prefix": "Mr.",
        "customer_address": "Choksi Bazar",
        "customer_city": "Junagadh",
        "items": [{
            "description": "Kandoro",
            "qty": 1,
            "gross_weight": 51.54,
            "less_weight": 1.2,
            "net_weight": 50.34,
            "metal_rate": 1340,
            "metal_value": 67455.6,
            "ghat_type": "amount",
            "ghat_amount": 500,
            "making_charge_amount": 1000,
            "addons_total": 0,
            "other_charges": 0,
            "purity": "22K",
        }],
        "grand_total": 69400,
        "balance_due": 69400,
        "tax_details": {},
    }
    inv.update(overrides)
    return inv


def test_item_row_has_exactly_the_header_columns():
    html = render_invoice_html(_invoice())
    head = html.split("<thead>")[1].split("</thead>")[0]
    row = html.split('<tr class="item-row">')[1].split("</tr>")[0]
    assert head.count("<th") == row.count("<td")


def test_ghat_and_less_reach_the_printed_row():
    html = render_invoice_html(_invoice())
    row = html.split('<tr class="item-row">')[1].split("</tr>")[0]
    assert "1.200" in row          # Less grams
    assert "500.00" in row         # Ghat rupees
    assert "22K (916)" in row      # purity is normalized like the HTML endpoint


def test_ghat_is_inside_the_pre_tax_subtotal():
    html = render_invoice_html(_invoice())
    # 67,455.60 metal + 500 ghat + 1,000 labour
    assert "68,955.60" in html


def test_pdf_render_leaves_no_weasyprint_temp_fonts():
    """A printed bill must not leave font/PDF residue in /tmp."""
    pattern = os.path.join(tempfile.gettempdir(), "weasyprint-*")
    before = set(glob.glob(pattern))
    pdf = render_invoice_pdf(_invoice())
    assert pdf.startswith(b"%PDF")
    assert set(glob.glob(pattern)) == before


def test_quotation_format_uses_the_quotation_template():
    html = render_invoice_html(_invoice(), template_format="quotation")
    assert "Quotation" in html
    assert "Tax Invoice" not in html.split("<title>")[1].split("</title>")[0]


def test_ghat_display_reads_the_raw_input_only():
    assert _ghat_display({"ghat_type": "weight", "ghat_value": 0.5}) == "0.500g"
    assert _ghat_display({"ghat_type": "amount", "ghat_amount": 500}) == "₹500.00"
    assert _ghat_display({}) == "—"


def test_v2_amounts_use_indian_grouping():
    assert _fmt_inr_indian("1209940.31") == "12,09,940.31"
    assert _fmt_inr_indian("100000") == "1,00,000"
    assert _fmt_inr_indian("+0.47") == "+0.47"
    assert _fmt_inr_indian("—") == "—"


@pytest.mark.parametrize("value,amount,number", [
    (0, "0.00", "0"),
    (50000, "50,000.00", "50,000"),
    (100000, "1,00,000.00", "1,00,000"),
    (23460334.46, "2,34,60,334.46", "2,34,60,334.46"),
    (-123456.25, "-1,23,456.25", "-1,23,456.25"),
])
def test_currency_grouping_preserves_precision(value, amount, number):
    assert _fmt_inr(value) == amount
    assert _fmt_num(value) == number


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
@pytest.mark.parametrize("template_format", [None, "quotation"])
def test_shared_renderer_indian_currency_grouping(firm_id, template_format):
    invoice = _invoice(firm_id=firm_id, grand_total=23460334.46, balance_due=23460334.46)
    html = render_invoice_html(invoice, template_format=template_format)
    assert "2,34,60,334.46" in html
    assert "23,460,334.46" not in html


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
def test_reportlab_invoice_pdf_indian_currency_grouping(monkeypatch, firm_id):
    from reportlab.pdfgen.canvas import Canvas
    from app.services.pdf_generator import generate_invoice_pdf

    printed = []
    original = Canvas.drawString

    def capture(canvas, x, y, text, *args, **kwargs):
        printed.append(str(text))
        return original(canvas, x, y, text, *args, **kwargs)

    monkeypatch.setattr(Canvas, "drawString", capture)
    invoice = _invoice(firm_id=firm_id, grand_total=23460334.46, balance_due=23460334.46)
    assert generate_invoice_pdf(invoice).startswith(b"%PDF")
    assert any("2,34,60,334.46" in text for text in printed)
    assert not any("23,460,334.46" in text for text in printed)


def test_v1_is_default_and_v2_is_the_preview(monkeypatch):
    monkeypatch.delenv("INVOICE_TEMPLATE_VERSION", raising=False)
    assert 'class="corner tl"' in render_invoice_html(_invoice())

    monkeypatch.setenv("INVOICE_TEMPLATE_VERSION", "v2")
    assert 'class="endblock"' in render_invoice_html(_invoice())
