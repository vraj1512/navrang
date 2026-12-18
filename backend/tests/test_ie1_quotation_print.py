import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.routers import billing, billing_print
from app.services.invoice_renderer import render_invoice_html


@pytest.mark.parametrize("firm_id", ["NJ", "IE1"])
def test_quotation_browser_and_pdf_renderer_use_firm_design(monkeypatch, firm_id):
    monkeypatch.setenv("INVOICE_TEMPLATE_VERSION", "v1")
    invoice = {
        "id": "quote-1", "firm_id": firm_id, "quotation_number": f"{firm_id}/QUO/123",
        "invoice_number": "DRAFT", "customer_name": "Test", "items": [],
        "grand_total": 100, "balance_due": 100,
    }
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=SimpleNamespace(find_one=AsyncMock(return_value=invoice))))
    monkeypatch.setattr(billing_print, "verify_firm_access", lambda firm, request: firm)
    monkeypatch.setattr(billing_print, "_get_logo_b64", lambda name: "")
    response = asyncio.run(billing.get_invoice_html(
        invoice["id"], request=SimpleNamespace(), firm_id=firm_id,
        format="quotation", current_user={"role": "admin"},
    ))
    for html in (response.body.decode(), render_invoice_html(invoice, template_format="quotation")):
        assert invoice["quotation_number"] in html
        if firm_id == "IE1":
            assert '<div class="doc-title">Quotation</div>' in html
            assert 'Quotation No.' in html
            assert 'GST Quotation' not in html
        else:
            assert 'GST Quotation' in html
