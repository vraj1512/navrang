import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import billing


def test_invoice_image_is_kept_when_another_invoice_references_it(monkeypatch):
    invoices = SimpleNamespace(find_one=AsyncMock(return_value={"_id": "other"}))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))

    result = asyncio.run(billing._invoice_image_referenced_elsewhere("photo.jpg", "invoice-1"))

    assert result is True
    invoices.find_one.assert_awaited_once()


def test_invoice_image_can_be_removed_when_not_referenced_elsewhere(monkeypatch):
    invoices = SimpleNamespace(find_one=AsyncMock(return_value=None))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))

    result = asyncio.run(billing._invoice_image_referenced_elsewhere("photo.jpg", "invoice-1"))

    assert result is False


def test_invoice_image_public_url_reference_is_detected(monkeypatch):
    invoices = SimpleNamespace(find_one=AsyncMock(return_value={"_id": "other"}))
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(invoices=invoices))
    monkeypatch.setenv("R2_PUBLIC_URL", "https://images.example")

    result = asyncio.run(billing._invoice_image_referenced_elsewhere("photo.jpg", "invoice-1"))

    assert result is True
    query = invoices.find_one.await_args.args[0]
    assert "https://images.example/photo.jpg" in query["$or"][0]["items.item_image"]["$in"]
