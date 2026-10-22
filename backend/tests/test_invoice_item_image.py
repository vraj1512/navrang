import asyncio
import os
from types import SimpleNamespace

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import pytest
from fastapi import HTTPException

from app.routers import billing


class FakeInvoices:
    def __init__(self, invoice):
        self.invoice = invoice
        self.updates = []

    async def find_one(self, query, projection=None):
        return self.invoice

    async def update_one(self, query, update):
        self.updates.append((query, update))


def install(monkeypatch, **overrides):
    invoice = {
        "id": "inv-1",
        "firm_id": "NJ",
        "status": "Finalized",
        "invoice_number": "NJ/1/INV/0123",
        "deleted_at": None,
        "items": [{"description": "ANTIQUE PENDENT"}, {"description": "COPPER BANGLES"}],
    }
    invoice.update(overrides)
    invoices = FakeInvoices(invoice)
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, request: firm_id)
    monkeypatch.setattr(billing, "create_audit_log", lambda **kwargs: asyncio.sleep(0))
    return invoices


def call(index=0, url="/uploads/piece.jpg", firm_id="NJ"):
    return asyncio.run(billing.set_invoice_item_image(
        invoice_id="inv-1",
        item_index=index,
        payload=billing.InvoiceItemImageUpdate(image_url=url),
        request=None,
        current_user={"username": "staff", "role": "staff", "firm_id": firm_id},
    ))


def test_staff_can_attach_a_photo_to_a_finalized_invoice(monkeypatch):
    invoices = install(monkeypatch)

    result = call()

    assert result == {"item_index": 0, "image_url": "/uploads/piece.jpg"}
    _, update = invoices.updates[0]
    assert update["$set"]["items.0.item_image"] == "/uploads/piece.jpg"
    # Nothing financial is touched by a photo change.
    assert set(update["$set"]) == {"items.0.item_image", "updated_at"}


def test_photo_change_works_for_an_ie1_bill(monkeypatch):
    install(monkeypatch, firm_id="IE1", invoice_number="IE1/0314")

    assert call(firm_id="IE1")["item_index"] == 0


def test_clearing_a_photo_sets_null(monkeypatch):
    invoices = install(monkeypatch)

    call(url="")

    assert invoices.updates[0][1]["$set"]["items.0.item_image"] is None


def test_item_outside_the_bill_is_rejected(monkeypatch):
    install(monkeypatch)

    with pytest.raises(HTTPException) as exc:
        call(index=9)

    assert exc.value.status_code == 400


def test_a_bill_being_finalized_is_rejected(monkeypatch):
    install(monkeypatch, status="Finalizing")

    with pytest.raises(HTTPException) as exc:
        call()

    assert exc.value.status_code == 409
