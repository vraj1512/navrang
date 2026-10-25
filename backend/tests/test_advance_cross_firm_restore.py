"""A cancelled bill must return advance money to the firm the money came from.

Owner decision 2026-09-29: advances may be used across firms. That created a
latent money bug this module guards against.

Advances fully consumed by a finalized bill are HARD-purged (owner policy), and
`_restore_one_advance_in_session` recreates them when the bill is cancelled. That
recreation used to take `firm_id` from the INVOICE:

    "firm_id": (invoice or {}).get("firm_id") or "NJ"

which was harmless only while a cross-firm use was impossible. Once an NJ advance
could settle an IE1 invoice, cancelling that invoice would have recreated the
advance as an IE1 advance: the customer's money would reappear in the wrong firm.

The fix records the advance's original firm on the invoice's `advance_breakdown`
snapshot at both allocation sites, and the restore now prefers it.
"""
import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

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


class PurgedAdvances:
    """The advance no longer exists: it was purged when it hit zero balance."""

    def __init__(self):
        self.recreated = None

    async def find_one(self, query, projection=None, session=None):
        return None

    async def insert_one(self, document, session=None):
        self.recreated = document


def install(monkeypatch, advances):
    monkeypatch.setattr(
        billing.database, "db", SimpleNamespace(advances=advances)
    )
    monkeypatch.setattr(billing, "create_audit_log", AsyncMock())


def invoice(firm_id="NJ"):
    return {
        "id": "invoice-1",
        "firm_id": firm_id,
        "customer_id": "customer-1",
        "customer_name": "Test Customer",
    }


def test_purged_advance_is_recreated_in_its_original_firm(monkeypatch):
    """An NJ advance used on an IE1 bill must come back as an NJ advance."""
    advances = PurgedAdvances()
    install(monkeypatch, advances)

    asyncio.run(billing._restore_one_advance_in_session(
        "advance-1",
        "invoice-1",
        200.0,
        invoice=invoice(firm_id="IE1"),
        session=None,
        firm_id="NJ",
    ))

    assert advances.recreated is not None
    assert advances.recreated["firm_id"] == "NJ", (
        "the advance must return to the firm it came from, not the invoice's firm"
    )
    assert advances.recreated["id"] == "advance-1"
    assert advances.recreated["remaining_amount"] == 200.0
    assert advances.recreated["used_amount"] == 0.0


def test_restore_falls_back_to_the_invoice_firm_for_legacy_records(monkeypatch):
    """Invoices written before the snapshot carried firm_id must still restore."""
    advances = PurgedAdvances()
    install(monkeypatch, advances)

    asyncio.run(billing._restore_one_advance_in_session(
        "advance-1",
        "invoice-1",
        150.0,
        invoice=invoice(firm_id="IE1"),
        session=None,
        firm_id=None,
    ))

    assert advances.recreated["firm_id"] == "IE1"


def test_restore_survives_a_missing_invoice(monkeypatch):
    """The pre-existing fallbacks must not regress to a crash."""
    advances = PurgedAdvances()
    install(monkeypatch, advances)

    asyncio.run(billing._restore_one_advance_in_session(
        "advance-1",
        "invoice-1",
        100.0,
        invoice=None,
        session=None,
        firm_id=None,
    ))

    assert advances.recreated["firm_id"] == "NJ"


def test_restore_uses_the_breakdown_firm_on_a_real_invoice(monkeypatch):
    """End-to-end through _restore_invoice_advances_in_session.

    The invoice carries a breakdown entry whose firm_id is the advance's original
    firm (NJ) while the invoice itself is IE1. The recreated advance must be NJ.
    """
    advances = PurgedAdvances()
    install(monkeypatch, advances)

    the_invoice = invoice(firm_id="IE1")
    the_invoice["advance_amount"] = 200.0
    the_invoice["advance_breakdown"] = [
        {"advance_id": "advance-1", "amount": 200.0, "firm_id": "NJ"},
    ]

    asyncio.run(billing._restore_invoice_advances_in_session(the_invoice, session=None))

    assert advances.recreated is not None
    assert advances.recreated["firm_id"] == "NJ"


def test_restore_rejects_a_breakdown_that_disagrees_with_the_total(monkeypatch):
    """The existing integrity guard must still fire."""
    advances = PurgedAdvances()
    install(monkeypatch, advances)

    the_invoice = invoice(firm_id="IE1")
    the_invoice["advance_amount"] = 500.0
    the_invoice["advance_breakdown"] = [
        {"advance_id": "advance-1", "amount": 200.0, "firm_id": "NJ"},
    ]

    with pytest.raises(billing.HTTPException) as exc_info:
        asyncio.run(billing._restore_invoice_advances_in_session(the_invoice, session=None))

    assert exc_info.value.status_code == 409
    assert "does not match its advance total" in exc_info.value.detail
    assert advances.recreated is None