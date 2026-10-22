"""Regression coverage for stock gallery filtering and public data safety."""

from pathlib import Path
import asyncio
import hashlib
import sys
from decimal import Decimal
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from pydantic import ValidationError


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers import r2_images, stock_gallery
from app.routers.r2_images import (
    _invoice_item_image_references,
    _is_protected_r2_key,
    _orphaned_objects,
    _stock_image_references,
)
from app.models.stock import normalize_stock_image_rotations
from app.middleware.auth_middleware import _is_public_path
from app.services.stock_gallery_pricing import (
    calculate_stock_estimate,
    choose_making_rule,
    rate_for_purity,
)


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
        "image_urls": ["https://signed.example/ring.jpg?ttl=900"],
        "image_rotations": [0],
    }
    assert "supplier_name" not in result
    assert "making_charges" not in result
    assert "huid" not in result
    assert "rfid_tid" not in result


def test_customer_item_signs_every_unique_stock_photo_in_order(monkeypatch):
    monkeypatch.setattr(
        stock_gallery,
        "generate_presigned_url",
        lambda key, _expires: f"https://signed.example/{key}",
    )

    result = stock_gallery._customer_item({
        "tag_number": 14512,
        "item_name": "Ring",
        "image_urls": [
            "/api/images/front.jpg",
            "/api/images/side.jpg",
            "/api/images/front.jpg",
        ],
        "image_rotations": [90, 180, 270],
    })

    assert result["image_urls"] == [
        "https://signed.example/front.jpg",
        "https://signed.example/side.jpg",
    ]
    assert result["image_rotations"] == [90, 180]


def test_stock_image_rotations_are_quarter_turns_and_align_to_images():
    assert normalize_stock_image_rotations([90, 180], 3) == [90, 180, 0]
    assert normalize_stock_image_rotations([90, 180, 270, 0], 2) == [90, 180]
    with pytest.raises(ValueError):
        normalize_stock_image_rotations([45], 1)


def test_r2_orphan_scan_includes_all_stock_image_fields():
    references = _stock_image_references({
        "image_urls": ["/api/images/front.jpg", "/api/images/side.jpg"],
        "thumbnail_url": "/api/images/front.jpg",
        "supplier_tag_image_url": "/api/images/tag.jpg",
        "supplier_tag_image_urls": ["/api/images/tag-back.jpg"],
    })

    assert references == [
        "/api/images/front.jpg",
        "/api/images/side.jpg",
        "/api/images/tag.jpg",
        "/api/images/tag-back.jpg",
    ]


def test_r2_orphan_scan_collects_every_saved_multi_photo_stock_key(monkeypatch):
    class AsyncRows:
        def __init__(self, rows):
            self.rows = rows

        def __aiter__(self):
            async def iterate():
                for row in self.rows:
                    yield row
            return iterate()

    class FakeCollection:
        def __init__(self, rows=()):
            self.rows = list(rows)

        def find(self, *_args, **_kwargs):
            return AsyncRows(self.rows)

    empty = FakeCollection()
    stock_items = FakeCollection([{
        "image_urls": [
            "/api/images/stock/front.jpg",
            "https://images.example/stock/side.jpg",
        ],
        "thumbnail_url": "/api/images/stock/front.jpg",
        "supplier_tag_image_url": "/api/images/stock/tag.jpg",
        "supplier_tag_image_urls": ["/api/images/stock/tag-back.jpg"],
    }])
    monkeypatch.setattr(
        r2_images.database,
        "db",
        SimpleNamespace(
            invoices=empty,
            jewellery_entries=empty,
            settlements=empty,
            supplier_returns=empty,
            orders=empty,
            order_payments=empty,
            order_changes=empty,
            pending_approvals=empty,
            stock_items=stock_items,
        ),
    )
    monkeypatch.setattr(
        r2_images,
        "extract_r2_key_from_url",
        lambda value: value if not value.startswith("https://images.example/") else value.split("https://images.example/", 1)[1],
    )

    references = asyncio.run(r2_images._collect_all_referenced_keys())

    assert {
        "stock/front.jpg",
        "stock/side.jpg",
        "stock/tag.jpg",
        "stock/tag-back.jpg",
    }.issubset(references)


def test_orphan_scan_protects_fresh_uploads_and_backup_archives():
    now = datetime(2026, 8, 18, 12, 0, tzinfo=timezone.utc)
    result = _orphaned_objects(
        [
            {"key": "linked.jpg", "size": 10, "last_modified": "2026-08-10T12:00:00+00:00"},
            {"key": "old-orphan.jpg", "size": 20, "last_modified": "2026-08-10T12:00:00+00:00"},
            {"key": "fresh-upload.jpg", "size": 30, "last_modified": "2026-08-18T11:30:00+00:00"},
            {"key": "backups/20260818/db.gz", "size": 40, "last_modified": "2026-08-10T12:00:00+00:00"},
        ],
        {"linked.jpg"},
        now=now,
    )

    assert [item["key"] for item in result["orphaned"]] == ["old-orphan.jpg"]
    assert result["protected_recent"] == 1
    assert result["protected_system"] == 1
    assert _is_protected_r2_key("backups/20260818/db.gz")
    assert not _is_protected_r2_key("old-orphan.jpg")


def test_r2_orphan_scan_includes_legacy_and_multi_invoice_photos_once():
    references = _invoice_item_image_references({
        "item_image": "/api/images/front.jpg",
        "item_images": ["/api/images/front.jpg", "/api/images/side.jpg"],
    })

    assert references == ["/api/images/front.jpg", "/api/images/side.jpg"]


def test_public_gallery_api_is_auth_middleware_allowlisted():
    assert _is_public_path("/api/stock-gallery/public/valid-token")
    assert not _is_public_path("/api/stock-gallery/shares")


def test_create_share_stores_hash_and_encrypted_reusable_token(monkeypatch):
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
    assert inserted["token_ciphertext"] != token
    assert stock_gallery._decrypt_token(inserted["token_ciphertext"]) == token
    assert inserted["tag_numbers"] == [14176, 14175]


def test_rate_mapping_handles_numeric_purity_and_rejects_non_gold():
    rates = {
        "rate_24k": 8000, "rate_22k": 7360, "rate_20k": 7120,
        "rate_18k": 6000, "rate_14k": 4680,
    }

    assert rate_for_purity(rates, "92.0") == 7360
    assert rate_for_purity(rates, "21K") == 7000
    assert rate_for_purity(rates, "875") == 7000
    assert rate_for_purity(rates, "87.5") == 7000
    precise_rates = {**rates, "rate_24k": 14426.70}
    assert rate_for_purity(precise_rates, "87.50") == Decimal("12623.36")
    assert rate_for_purity(rates, "75.50") == 6000
    assert rate_for_purity(rates, "585") == 4680
    assert rate_for_purity(rates, "24K Coin") == 8000
    assert rate_for_purity(rates, "Silver") is None


def test_gallery_estimate_matches_pos_making_and_gst_rules():
    item = {
        "tag_number": 14176,
        "purity": "22K",
        "net_weight_grams": 5.25,
        "making_charge_type": "/g",
        "making_charge_rate": 1000,
        "addons": [{"amount": 500}],
    }
    estimate = calculate_stock_estimate(
        item,
        {"rate_22k": 7000},
        None,
        round_to=100,
        include_breakdown=True,
    )

    assert estimate["exact_total"] == 44032.5
    assert estimate["estimated_total"] == 44000
    assert estimate["breakdown"] == {
        "gold_value": 36750.0,
        "making": 5500.0,
        "addons": 500.0,
        "gst": 1282.5,
    }


def test_selected_tag_rule_beats_category_and_purity_rules():
    snapshot = {
        "default_rule": {"charge_type": "/g", "rate": 500},
        "rules": [
            {"category": "RING", "charge_type": "/g", "rate": 700},
            {"category": "RING", "purity": "22K", "charge_type": "/g", "rate": 900},
            {"tag_numbers": [14176], "charge_type": "Fixed", "rate": 0},
        ],
    }

    assert choose_making_rule({"tag_number": 14176, "category": "Ring", "purity": "22k"}, snapshot)["rate"] == 0
    assert choose_making_rule({"tag_number": 14175, "category": "Ring", "purity": "22k"}, snapshot)["rate"] == 900


def test_share_models_keep_recipient_details_internal_and_allow_zero_making_offer():
    request = stock_gallery.CreateGalleryShareRequest(
        tag_numbers=[14176],
        recipient_name="Customer A",
        recipient_phone="9876543210",
        recipient_notes="Wedding shortlist",
        price_mode="live",
    )
    rule = stock_gallery.PricingRuleInput(tag_numbers=[14176], charge_type="Fixed", rate=0)

    assert request.recipient_name == "Customer A"
    assert rule.rate == 0


def test_public_estimate_omits_exact_total_and_internal_making_source(monkeypatch):
    monkeypatch.setattr(
        stock_gallery,
        "generate_presigned_url",
        lambda key, _expires: f"https://signed.example/{key}",
    )
    result = stock_gallery._customer_item(
        {
            "tag_number": 14176,
            "item_name": "Ring",
            "category": "RING",
            "purity": "22K",
            "net_weight_grams": 5.25,
            "image_urls": ["/api/images/ring.jpg"],
            "making_charge_type": "/g",
            "making_charge_rate": 1000,
        },
        {"rate_22k": 7000},
        {"price_mode": "live", "round_to": 100, "show_breakdown": False},
    )

    assert result["estimate"] == {
        "estimated_total": 43500.0,
        "includes_gst": True,
        "rounded_to": 100,
    }
    assert "exact_total" not in result["estimate"]
    assert "making_source" not in result["estimate"]


def test_pricing_profile_overrides_require_a_selector():
    with pytest.raises(ValidationError):
        stock_gallery.PricingProfileRequest(
            name="Invalid",
            rules=[stock_gallery.PricingRuleInput(charge_type="Fixed", rate=0)],
        )


def test_share_state_accepts_naive_mongo_expiry_dates():
    now = datetime.now(timezone.utc)

    assert stock_gallery._share_state(
        {"expires_at": (now + timedelta(days=2)).replace(tzinfo=None)},
        now,
    ) == "active"
    assert stock_gallery._share_state(
        {"expires_at": (now + timedelta(hours=12)).replace(tzinfo=None)},
        now,
    ) == "expiring"
    assert stock_gallery._share_state(
        {"expires_at": (now - timedelta(minutes=1)).replace(tzinfo=None)},
        now,
    ) == "expired"


def test_share_cap_covers_what_the_public_viewer_renders():
    # A share the viewer would truncate is acceptable; a share the viewer can
    # render but the API refuses is not. 492 pieces under 4g hit the old 200.
    assert stock_gallery.MAX_SHARE_ITEMS == stock_gallery.MAX_PREVIEW_ITEMS
    assert stock_gallery.MAX_SHARE_ITEMS >= 500


def test_pin_attempts_lock_the_share(monkeypatch):
    # A 4-digit PIN is 10,000 guesses; the share must lock, not just the IP.
    from fastapi import HTTPException, Response

    written = {}

    class _Shares:
        async def update_one(self, flt, update):
            written.update(update["$set"])

    class _Db:
        db = SimpleNamespace(stock_gallery_shares=_Shares())

    share = {"id": "s1", "pin_hash": "h", "pin_salt": "s", "pin_failed_attempts": 4}

    async def _load(token):
        return dict(share)

    monkeypatch.setattr(stock_gallery, "_load_public_share", _load)
    monkeypatch.setattr(stock_gallery, "_verify_pin", lambda *a: False)
    monkeypatch.setattr(stock_gallery, "database", _Db())

    payload = SimpleNamespace(pin="1234", refresh=False)
    with pytest.raises(HTTPException) as failed:
        asyncio.run(stock_gallery.unlock_public_gallery(None, Response(), "t" * 32, payload))
    assert failed.value.status_code == 403
    assert written["pin_failed_attempts"] == 0
    assert written["pin_locked_until"] > datetime.utcnow()

    # While locked, a correct-looking attempt is refused without touching the PIN.
    share["pin_locked_until"] = datetime.utcnow() + timedelta(minutes=5)
    with pytest.raises(HTTPException) as locked:
        asyncio.run(stock_gallery.unlock_public_gallery(None, Response(), "t" * 32, payload))
    assert locked.value.status_code == 429


def test_pin_screen_does_not_name_the_customer(monkeypatch):
    # The link is forwarded before the PIN is known, so the customer's name and
    # the free-text title stay hidden until the PIN is entered.
    from fastapi import Response

    share = {
        "id": "s1",
        "pin_hash": "h",
        "pin_salt": "s",
        "title": "Mehta ji wedding set",
        "customer_label": "Mehta ji",
        "expires_at": datetime.utcnow(),
    }

    async def _load(token):
        return dict(share)

    monkeypatch.setattr(stock_gallery, "_load_public_share", _load)

    payload = asyncio.run(
        stock_gallery.get_public_gallery(None, Response(), "t" * 32, False)
    )

    assert payload["pin_required"] is True
    assert payload["title"] == "Navrang Jewellers Collection"
    assert "customer_label" not in payload
    assert "Mehta" not in str(payload)
