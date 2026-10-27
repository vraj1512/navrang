"""The card photo must be one that still exists.

invoice.item_image is whatever was current when the bill was written. Images get
replaced and purged, so that reference can point at a deleted object: the card
then shows no photo and there is nothing to share. Live example on 2026-10-26:
NJ/1/INV/0132 (CHAIN, tag 14673) stored 20260824_143505_55a8470d..., which R2
answers NoSuchKey for, while its second photo was fine.
"""
import asyncio
import os
from pathlib import Path
import sys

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

from app.routers import jewellery_cards


def test_image_key_understands_every_reference_shape():
    assert jewellery_cards._image_key("/api/images/abc.jpg") == "abc.jpg"
    assert jewellery_cards._image_key("https://images.nj.zexus.co/abc.jpg") == "abc.jpg"
    assert jewellery_cards._image_key("abc.jpg") == "abc.jpg"
    assert jewellery_cards._image_key("abc.jpg?X-Amz-Signature=1") == "abc.jpg"
    assert jewellery_cards._image_key(None) == ""
    assert jewellery_cards._image_key("   ") == ""


@pytest.fixture()
def only_these_exist(monkeypatch):
    def wire(existing):
        async def fake_exists(reference):
            return jewellery_cards._image_key(reference) in existing
        monkeypatch.setattr(jewellery_cards, "_exists_in_bucket", fake_exists)
    return wire


def test_a_dead_first_photo_falls_through_to_the_next_one(only_these_exist):
    only_these_exist({"second.jpg"})

    chosen = asyncio.run(
        jewellery_cards._first_existing_image(
            {
                "item_image": "/api/images/dead.jpg",
                "item_images": ["/api/images/dead.jpg", "/api/images/second.jpg"],
            },
            None,
        )
    )

    assert chosen == "/api/images/second.jpg"


def test_stock_photos_are_the_last_resort(only_these_exist):
    only_these_exist({"stock.jpg"})

    chosen = asyncio.run(
        jewellery_cards._first_existing_image(
            {"item_image": "/api/images/dead.jpg"},
            {"image_urls": ["/api/images/dead-too.jpg", "stock.jpg"]},
        )
    )

    assert chosen == "stock.jpg"


def test_nothing_survives_means_no_photo(only_these_exist):
    only_these_exist(set())
    stock_item = {"image_urls": ["gone.jpg"], "thumbnail_url": "gone2.jpg"}

    chosen = asyncio.run(
        jewellery_cards._first_existing_image({"item_image": "/api/images/dead.jpg"}, stock_item)
    )

    assert chosen is None


def test_the_same_object_is_only_looked_up_once(monkeypatch):
    seen = []

    async def fake_exists(reference):
        seen.append(jewellery_cards._image_key(reference))
        return False

    monkeypatch.setattr(jewellery_cards, "_exists_in_bucket", fake_exists)

    asyncio.run(
        jewellery_cards._first_existing_image(
            {"item_image": "/api/images/same.jpg", "item_images": ["same.jpg", "/api/images/same.jpg"]},
            {"image_urls": ["/api/images/same.jpg"]},
        )
    )

    assert seen == ["same.jpg"]
