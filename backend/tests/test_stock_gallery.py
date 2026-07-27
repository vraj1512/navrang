"""Regression coverage for stock gallery filtering and public data safety."""

from pathlib import Path
import asyncio
import hashlib
import sys
from types import SimpleNamespace

import pytest
from pydantic import ValidationError


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers import stock_gallery
from app.routers.r2_images import _stock_image_references
from app.middleware.auth_middleware import _is_public_path


def test_gallery_query_is_live_photo_stock_only_and_escapes_search():
    query = stock_gallery._build_gallery_query(
        category="Ring",
        purity="22K",
        min_weight=1.5,
        max_weight=4.0,
        search="ring.*",
    )

    assert query["deleted_at"] is None
    assert query["status"] == "in_stock"
    assert query["invoice_id"] is None
    assert query["image_urls"]["$ne"] == []
    assert query["category"]["$regex"] == "^Ring$"
    assert query["purity"]["$regex"] == "^22K$"
    assert query["net_weight_grams"] == {"$gte": 1.5, "$lte": 4.0}
    assert query["$or"][0]["item_name"]["$regex"] == r"ring\.\*"


def test_gallery_share_requires_selection_or_filters_and_valid_weight_range():
    with pytest.raises(ValidationError):
        stock_gallery.CreateGalleryShareRequest()

    with pytest.raises(ValidationError):
        stock_gallery.GalleryShareFilters(min_weight=5, max_weight=2)

    request = stock_gallery.CreateGalleryShareRequest(tag_numbers=[14100, 14100, 14101])
    assert request.tag_numbers == [14100, 14101]


def test_customer_item_exposes_only_customer_safe_fields(monkeypatch):
    monkeypatch.setattr(
        stock_gallery,
        "generate_presigned_url",
        lambda key, expires: f"https://signed.example/{key}?ttl={expires}",
    )
    source = {
        "tag_number": 14176,
        "item_name": " Ladies Ring ",
        "category": "RING",
        "purity": "22K",
        "net_weight_grams": 3.21,
        "gross_weight_grams": 3.3,
        "size": "14",
        "image_urls": ["/api/images/ring.jpg"],
        "supplier_name": "Must stay private",
        "making_charges": 9999,
        "huid": "ABC123",
        "rfid_tid": "SECRET",
    }

    result = stock_gallery._customer_item(source)

    assert result == {
        "tag_number": 14176,
        "item_name": "Ladies Ring",
        "category": "RING",
        "purity": "22K",
        "net_weight_grams": 3.21,
        "gross_weight_grams": 3.3,
        "size": "14",
        "image_urls": ["https://signed.example/ring.jpg?ttl=3600"],
    }
    assert "supplier_name" not in result
    assert "making_charges" not in result
    assert "huid" not in result
    assert "rfid_tid" not in result


def test_r2_orphan_scan_includes_all_stock_image_fields():
    references = _stock_image_references({
        "image_urls": ["/api/images/front.jpg", "/api/images/side.jpg"],
        "thumbnail_url": "/api/images/front.jpg",
        "supplier_tag_image_url": "/api/images/tag.jpg",
    })

    assert references == [
        "/api/images/front.jpg",
        "/api/images/side.jpg",
        "/api/images/front.jpg",
        "/api/images/tag.jpg",
    ]


def test_public_gallery_api_is_auth_middleware_allowlisted():
    assert _is_public_path("/api/stock-gallery/public/valid-token")
    assert not _is_public_path("/api/stock-gallery/shares")


def test_create_share_stores_only_token_hash(monkeypatch):
    inserted = {}

    class FakeCursor:
        async def to_list(self, _length):
            return [{"tag_number": 14176}, {"tag_number": 14175}]

    class FakeStockItems:
        def find(self, _query, _projection):
            return FakeCursor()

    class FakeShares:
        async def insert_one(self, document):
            inserted.update(document)

    async def ignore_audit(**_kwargs):
        return None

    monkeypatch.setattr(
        stock_gallery.database,
        "db",
        SimpleNamespace(stock_items=FakeStockItems(), stock_gallery_shares=FakeShares()),
    )
    monkeypatch.setattr(stock_gallery, "create_audit_log", ignore_audit)

    result = asyncio.run(stock_gallery.create_gallery_share(
        stock_gallery.CreateGalleryShareRequest(tag_numbers=[14176, 14175]),
        SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
        {"id": "owner-1", "username": "admin", "role": "admin"},
    ))

    token = result["share_path"].rsplit("/", 1)[-1]
    assert inserted["token_hash"] == hashlib.sha256(token.encode("utf-8")).hexdigest()
    assert "token" not in inserted
    assert inserted["tag_numbers"] == [14176, 14175]
