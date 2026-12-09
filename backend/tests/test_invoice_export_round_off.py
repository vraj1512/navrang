"""Invoice Excel/CSV export: ROUND OFF sits right after DISCOUNT.

Billing stores round_off on every finalized invoice (grand_total minus the
after-discount amount). Accounting reads the export in Excel, so the rounding
has to show up as its own number next to the discount, not hidden in the total.
"""
import asyncio
import csv
import io
from types import SimpleNamespace

from app.routers import exports


class _InvoicesCursor:
    """Stands in for the Mongo cursor chain find(...).sort(...).to_list(...)."""

    def __init__(self, docs):
        self._docs = docs

    def sort(self, *_args):
        return self

    async def to_list(self, length=None):
        return self._docs


def _invoice(**overrides):
    base = {
        "invoice_number": "NJ/1/INV/0210",
        "customer_name": "Test Customer",
        "subtotal": 185611.95,
        "discount_amount": 0,
        "grand_total": 191180,
        "round_off": -0.3085,
        "balance_due": 0,
        "tax_details": {"cgst_amount": 2784.02, "sgst_amount": 2784.03},
        "payments": [],
        "advance_amount": 0,
    }
    base.update(overrides)
    return base


def _run_export(monkeypatch, invoices):
    monkeypatch.setattr(
        exports.database,
        "db",
        SimpleNamespace(invoices=SimpleNamespace(find=lambda *_a, **_k: _InvoicesCursor(invoices))),
    )
    monkeypatch.setattr(exports, "verify_firm_access", lambda firm, _req: firm)

    response = asyncio.run(
        exports.export_invoices_csv(
            request=SimpleNamespace(headers={}, query_params={}, cookies={}),
            start_date=None,
            end_date=None,
            start_invoice=None,
            end_invoice=None,
            firm_id="NJ",
            current_user={"id": "user-1", "role": "admin"},
        )
    )
    text = response.body.decode("utf-8-sig")
    return list(csv.reader(io.StringIO(text)))


def test_round_off_column_follows_discount(monkeypatch):
    rows = _run_export(monkeypatch, [_invoice()])

    header, row = rows[0], rows[1]
    assert header[5] == "DISCOUNT"
    assert header[6] == "ROUND OFF"

    assert len(header) == len(row) == 16
    assert row[6] == "-0.31"


def test_round_off_reads_positive_when_bill_rounded_up(monkeypatch):
    rows = _run_export(monkeypatch, [_invoice(round_off=0.3999999999650754)])

    assert rows[1][6] == "0.40"


def test_round_off_defaults_to_zero_when_absent(monkeypatch):
    """Legacy invoices written before round_off existed must not break the export."""
    invoice = _invoice()
    del invoice["round_off"]

    rows = _run_export(monkeypatch, [invoice, _invoice(round_off=None)])

    assert rows[1][6] == "0.00"
    assert rows[2][6] == "0.00"


def test_discount_and_round_off_are_separate_columns(monkeypatch):
    """A discounted bill keeps both numbers visible side by side."""
    rows = _run_export(
        monkeypatch,
        [_invoice(discount_amount=1000, subtotal=480605.60, grand_total=479606, round_off=0.4)],
    )

    row = rows[1]
    assert row[5] == "1000.00"
    assert row[6] == "0.40"
