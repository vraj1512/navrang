"""A sold tag must still carry a photo the browser can load.

Live case: tag 14673 (CHAIN, sold on NJ/1/INV/0132) kept only
/api/images/20260824_143505_55a8470d…, whose object had been deleted. The bill
still held a live photo of the same piece. The stock list now appends the
selling bill's photos as extra candidates and the tile walks them on error.
"""
import asyncio
import os
from pathlib import Path
import sys
from types import SimpleNamespace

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

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers import stock


class FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)
        self._iter = iter(self._docs)

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            return next(self._iter)
        except StopIteration:
            raise StopAsyncIteration


def wire_invoices(monkeypatch, docs):
    invoices = SimpleNamespace(find=lambda query, projection: FakeCursor(docs))
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(invoices=invoices))


def item(tag_number, image_urls):
    return SimpleNamespace(tag_number=tag_number, image_urls=list(image_urls))


def test_bill_photos_are_appended_after_the_stored_one(monkeypatch):
    wire_invoices(monkeypatch, [{
        "items": [{
            "barcode": 14673,
            "item_image": "/api/images/20260824_143505_dead.jpg",
            "item_images": ["/api/images/20260824_143505_dead.jpg", "/api/images/20261026_145759_alive.jpg"],
        }]
    }])

    rows = asyncio.run(stock._attach_invoice_photos([item(14673, ["/api/images/20260824_143505_dead.jpg"])]))

    assert rows[0].image_urls == [
        "/api/images/20260824_143505_dead.jpg",
        "/api/images/20261026_145759_alive.jpg",
    ]


def test_tags_without_a_bill_are_untouched(monkeypatch):
    wire_invoices(monkeypatch, [])

    rows = asyncio.run(stock._attach_invoice_photos([item(99999, ["/api/images/only.jpg"])]))

    assert rows[0].image_urls == ["/api/images/only.jpg"]


def test_a_tag_with_no_photos_gains_the_bill_photo(monkeypatch):
    wire_invoices(monkeypatch, [{
        "items": [{"item_id": "14810", "item_image": "/api/images/bali.jpg", "item_images": []}]
    }])

    rows = asyncio.run(stock._attach_invoice_photos([item(14810, [])]))

    assert rows[0].image_urls == ["/api/images/bali.jpg"]


def test_the_same_photo_is_not_listed_twice(monkeypatch):
    wire_invoices(monkeypatch, [{
        "items": [{"barcode": "14673", "item_image": "/api/images/same.jpg", "item_images": ["/api/images/same.jpg"]}]
    }])

    rows = asyncio.run(stock._attach_invoice_photos([item(14673, ["/api/images/same.jpg"])]))

    assert rows[0].image_urls == ["/api/images/same.jpg"]