"""Invoice lists must show only the firm the session is actually in.

/invoices, /invoices/search and /invoices/queue each took ?firm_id with a
default of "NJ" and never consulted the firm token. An IE1 session that
omitted the param (GoldPurchase and ReportsPage both do) was shown NJ's
invoices. Measured live before the fix: 127 NJ invoices, zero IE1.
"""

from pathlib import Path

import pytest
from fastapi import HTTPException

from app.routers import billing

BILLING = Path(__file__).resolve().parents[1] / "app" / "routers" / "billing.py"
CUSTOMERS = Path(__file__).resolve().parents[1] / "app" / "routers" / "customers.py"


class _Req:
    """Just enough of a Request for verify_firm_access."""

    def __init__(self):
        self.headers = {}
        self.cookies = {}
        self.query_params = {}


def test_ie1_session_ignores_an_nj_param(monkeypatch):
    monkeypatch.setattr(billing, "request_firm", lambda request: "IE1")
    assert billing._session_firm("NJ", _Req()) == "IE1"


def test_ie1_session_with_no_param_stays_ie1(monkeypatch):
    monkeypatch.setattr(billing, "request_firm", lambda request: "IE1")
    assert billing._session_firm(None, _Req()) == "IE1"


def test_nj_session_stays_nj(monkeypatch):
    monkeypatch.setattr(billing, "request_firm", lambda request: "NJ")
    assert billing._session_firm(None, _Req()) == "NJ"


def test_asking_for_ie1_without_a_firm_token_is_still_denied(monkeypatch):
    monkeypatch.setattr(billing, "request_firm", lambda request: "NJ")
    with pytest.raises(HTTPException) as caught:
        billing._session_firm("IE1", _Req())
    assert caught.value.status_code == 403


def test_all_invoice_reads_resolve_the_firm_from_the_session():
    source = BILLING.read_text()
    # Guards the wiring, not just the helper: a handler that keeps its own
    # `firm_id or "NJ"` is exactly how this bug survived the first fix.
    # Three lists plus the detail route.
    assert source.count("_invoice_firm_filter(_session_firm(firm_id, request))") == 3
    assert source.count("_session_firm(firm_id, request)") == 4


def test_invoice_cards_receive_the_firm():
    # Both endpoints that feed InvoiceCard must send firm_id. The card uses it
    # for the IE1/NJ badge and to offer the safe IE1 Clear instead of Delete,
    # so omitting it labelled IE1 bills NJ and exposed the unsafe Delete.
    payload = '"firm_id": doc.get("firm_id") or "NJ",'
    assert payload in BILLING.read_text()
    assert payload in CUSTOMERS.read_text()
