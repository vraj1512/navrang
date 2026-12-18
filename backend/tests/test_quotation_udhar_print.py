import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.routers import billing, billing_print


@pytest.mark.parametrize("version", ["v1", "v2"])
@pytest.mark.parametrize("firm_id", ["IE1", "NJ"])
@pytest.mark.parametrize("udhar,expected", [(12345.67, True), (0, False), (None, False)])
def test_quotation_print_shows_only_nonzero_previous_balance(monkeypatch, version, firm_id, udhar, expected):
    invoice = {
        "id": "quotation-1", "firm_id": firm_id, "quotation_number": "Q-1",
        "customer_name": "Test", "items": [], "grand_total": 22345.67,
        "balance_due": 22345.67, "udhar_amount": udhar,
    }
    monkeypatch.setenv("INVOICE_TEMPLATE_VERSION", version)
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=SimpleNamespace(find_one=AsyncMock(return_value=invoice))))
    monkeypatch.setattr(billing_print, "verify_firm_access", lambda firm, request: firm)
    monkeypatch.setattr(billing_print, "_get_logo_b64", lambda name: "")
    response = asyncio.run(billing_print.get_invoice_html(
        invoice["id"], request=SimpleNamespace(), firm_id=firm_id,
        format="quotation", current_user={"role": "admin"},
    ))
    html = response.body.decode()
    assert ("Previous balance (Udhar)" in html) is expected
    if expected:
        row = html.split("Previous balance (Udhar)", 1)[1].split("</div>", 1)[0]
        assert "12,345.67" in row
