import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import files


def test_legacy_invoice_image_without_upload_registry_is_signed(monkeypatch):
    uploads = SimpleNamespace(find_one=AsyncMock(return_value=None))
    entries = SimpleNamespace(find_one=AsyncMock(return_value=None))
    invoices = SimpleNamespace(find_one=AsyncMock(return_value={"_id": "invoice-1"}))
    monkeypatch.setattr(
        files.database,
        "db",
        SimpleNamespace(file_uploads=uploads, jewellery_entries=entries, invoices=invoices),
    )
    monkeypatch.setattr(
        "app.utils.presigned_url_utils.get_presigned_url",
        lambda key, expiration_seconds: f"https://signed.example/{key}?ttl={expiration_seconds}",
    )

    response = asyncio.run(
        files.serve_image(
            "20260817_113315_7375bfe9-864b-4dbe-aff5-76b267139ee9.jpg",
            current_user={"id": "user-1", "username": "admin"},
        )
    )

    assert response.status_code == 307
    assert invoices.find_one.await_count == 1


def test_saved_stock_photo_without_upload_registry_is_signed(monkeypatch):
    uploads = SimpleNamespace(find_one=AsyncMock(return_value=None))
    entries = SimpleNamespace(find_one=AsyncMock(return_value=None))
    invoices = SimpleNamespace(find_one=AsyncMock(return_value=None))
    stock_items = SimpleNamespace(find_one=AsyncMock(return_value={"_id": "stock-1"}))
    monkeypatch.setattr(
        files.database,
        "db",
        SimpleNamespace(file_uploads=uploads, jewellery_entries=entries, invoices=invoices, stock_items=stock_items),
    )
    monkeypatch.setattr(
        "app.utils.presigned_url_utils.get_presigned_url",
        lambda key, expiration_seconds: f"https://signed.example/{key}?ttl={expiration_seconds}",
    )

    response = asyncio.run(
        files.serve_image(
            "20260828_073253_d9e8efdc-a656-406d-8ce8-fba08577923b.jpg",
            current_user={"id": "user-1", "username": "admin"},
        )
    )

    assert response.status_code == 307
    assert stock_items.find_one.await_count == 1


def test_image_key_pattern_matches_every_stored_url_form():
    import re

    pattern = files._image_key_pattern("abc.jpg")

    assert re.search(pattern, "abc.jpg")
    assert re.search(pattern, "/api/images/abc.jpg")
    assert re.search(pattern, "https://pub-x.r2.dev/abc.jpg")
    assert re.search(pattern, "https://images.nj.zexus.co/abc.jpg?X-Amz-Signature=1")
    assert not re.search(pattern, "notabc.jpg")
