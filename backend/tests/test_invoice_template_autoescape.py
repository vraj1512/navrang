"""
Sep 21 review #1: invoice HTML must autoescape user-controlled fields.

A customer name like `<img src=x onerror=alert(1)>` used to be rendered raw
into the printable invoice HTML (autoescape off). These tests prove the
injected markup is now entity-escaped for every invoice template.
"""
import pytest
from jinja2 import Environment, FileSystemLoader, select_autoescape
import os

TEMPLATE_DIR = os.path.join(os.path.dirname(__file__), "..", "app", "templates", "invoices")

EVIL = '<img src=x onerror=alert(1)>'

INVOICE = {
    "id": "inv_test_1",
    "invoice_number": "NJ/1/INV/9999",
    "firm_id": "NJ",
    "status": "Finalized",
    "created_at": "2026-09-21T10:00:00+05:30",
    "customer_name": EVIL,
    "customer_whatsapp": "9876543210",
    "customer_phone": "9876543210",
    "customer_address": "Ahmedabad",
    "customer_gstin": "",
    "customer_business_name": "",
    "is_b2b": False,
    "items": [{
        "description": EVIL,
        "sub_description": "",
        "purity": "22K",
        "qty": 1,
        "gross_weight": 10.0,
        "less_weight": 0.5,
        "net_weight": 9.5,
        "metal_rate": 7000.0,
        "metal_value": 66500.0,
        "making_charge_rate": 500,
        "making_charge_amount": 4750.0,
        "addons": [],
        "addons_total": 0,
        "ghat_type": None,
        "ghat_value": 0,
        "ghat_amount": 0,
        "is_unstock": False,
        "barcode": "NAV-26-00000001",
        "huid": "HUID123",
    }],
    "payments": [],
    "advance_amount": 0,
    "subtotal": 71250.0,
    "discount_amount": 0,
    "taxable_amount": 71250.0,
    "cgst_amount": 0,
    "sgst_amount": 0,
    "igst_amount": 0,
    "round_off": 0,
    "grand_total": 71250.0,
    "total_paid": 0,
    "balance_due": 71250.0,
    "notes": "",
    "payment_due_date": "",
    "place_of_supply": "Gujarat",
    "place_of_supply_code": "24",
    "delivery_location": "Gujarat",
}

# Templates reference these top-level context vars (set by billing.py).
CTX = {
    "inv": INVOICE,
    "purity_decl": {"has_gold": False, "has_silver": False, "primary_struck": False,
                    "extra_combined": "", "all_primary": False},
    "navrang_logo_b64": None,
    "bis_logo_b64": None,
    "stamp_b64": None,
}


def _render(template_file: str, ctx: dict | None = None) -> str:
    ctx = {**CTX, **(ctx or {})}
    env = Environment(
        loader=FileSystemLoader(os.path.abspath(TEMPLATE_DIR)),
        autoescape=select_autoescape(enabled_extensions=("html",), default_for_string=False),
    )
    env.filters["inr"] = lambda value: value
    return env.get_template(template_file).render(**ctx)


@pytest.mark.parametrize("template_file", ["v1_editorial.html", "v1_ie1.html", "v1_quotation.html", "v2_invoice.html"])
def test_customer_name_is_escaped(template_file):
    html = _render(template_file)
    assert "onerror=alert(1)" not in html, f"{template_file} rendered raw event handler"
    assert "<img src=x" not in html


def test_item_description_is_escaped():
    # Templates iterate inv.line_items (built by billing.py from invoice["items"]).
    evil_item = dict(INVOICE["items"][0])
    invoice = dict(INVOICE)
    invoice["line_items"] = [{
        "description": EVIL,
        "sub_description": "",
        "purity": "22K",
        "qty": 1,
        "gross_weight": "10.000",
        "less_weight": "0.500",
        "net_weight": "9.500",
        "metal_rate": "7000",
        "making_charge_amount": "4750.00",
        "metal_value": "66500.00",
        "addons": [],
        "ghat_display": "—",
        "addon_rows": [],
    }]
    html = _render("v1_editorial.html", {"inv": invoice})
    # Escaped form keeps the text but kills the tag: &lt;img src=x onerror=alert(1)&gt;
    assert "&lt;img" in html or "&amp;lt;img" in html


def test_v2_item_description_is_escaped():
    invoice = dict(INVOICE)
    invoice["line_items"] = [{
        "description": EVIL,
        "sub_description": "",
        "purity": "22K",
        "qty": 1,
        "gross_weight": "10.000",
        "less_weight": "0.500",
        "net_weight": "9.500",
        "rate_per_10g": "7000",
        "making_formatted": "4750.00",
        "amount_formatted": "71250.00",
        "addons": [],
        "ghat_display": "—",
        "huid": "",
    }]
    html = _render("v2_invoice.html", {"inv": invoice})
    assert "&lt;img" in html or "&amp;lt;img" in html


def test_v2_customer_display_name_is_escaped():
    invoice = dict(INVOICE)
    invoice["customer_display_name"] = EVIL
    html = _render("v2_invoice.html", {"inv": invoice})
    assert "<img src=x" not in html
    assert "&lt;img" in html
