import sys
import os
import pytest
from pydantic import ValidationError

# Set dummy environment variables to bypass Config.validate()
os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

# Add backend directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.models.jewellery import JewelleryItem, JewelleryEntryCreate
from app.config import Config

def test_jewellery_item_validation_malicious_fine_payable():
    """Test that JewelleryItem rejects fine_payable that doesn't match the formula"""
    payload = {
        "supplier_id": "test_supplier",
        "supplier_name": "Test Supplier",
        "purity": 92.0,
        "gross_weight": 100.0,
        "net_weight": 100.0,
        "wastage_percent": 0.0,
        "ghat_weight": 0.0,
        "fine_payable": 0.0, # MALICIOUS: Should be ~92.0
        "extra_charges": 0.0
    }

    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**payload)

    assert "Fine payable calculation mismatch" in str(excinfo.value)

def test_jewellery_item_validation_correct_calculation():
    """Test that JewelleryItem accepts correct calculation"""
    payload = {
        "supplier_id": "test_supplier",
        "supplier_name": "Test Supplier",
        "purity": 92.0,
        "gross_weight": 100.0,
        "net_weight": 100.0,
        "wastage_percent": 0.0,
        "ghat_weight": 0.0,
        "fine_payable": 92.0, # Correct
        "extra_charges": 0.0
    }

    item = JewelleryItem(**payload)
    assert item.fine_payable == 92.0

# ────────────────────────── Voucher Policy Tests ──────────────────────────

def test_jewellery_entry_create_owner_can_skip_voucher():
    """Test that owner can create entries without any voucher images"""
    # Mock owner user
    owner_user = {"username": Config.OWNER_USERNAME}
    
    # Entry with NO vouchers at all (owner privilege)
    entry_data = JewelleryEntryCreate(
        items=[{
            "supplier_id": "test_supplier",
            "supplier_name": "Test Supplier",
            "purity": 92.0,
            "gross_weight": 100.0,
            "net_weight": 100.0,
            "wastage_percent": 0.0,
            "ghat_weight": 0.0,
            "fine_payable": 92.0,
            "extra_charges": 0.0
        }],
        voucher_images=[],  # Explicitly empty
        notes="Owner entry without voucher"
    )
    
    # Should NOT raise validation error
    from app.routers.jewellery import _validate_voucher_policy
    _validate_voucher_policy(entry_data, owner_user)  # Should pass silently

def test_jewellery_entry_create_non_owner_requires_voucher():
    """Test that non-owner users must upload at least one voucher"""
    # Mock regular user
    regular_user = {"username": "some_other_user"}
    
    # Entry with NO vouchers at all
    entry_data = JewelleryEntryCreate(
        items=[{
            "supplier_id": "test_supplier",
            "supplier_name": "Test Supplier",
            "purity": 92.0,
            "gross_weight": 100.0,
            "net_weight": 100.0,
            "wastage_percent": 0.0,
            "ghat_weight": 0.0,
            "fine_payable": 92.0,
            "extra_charges": 0.0
        }],
        voucher_images=[],  # Empty
        notes="Regular user trying to skip voucher"
    )
    
    # Should raise HTTPException
    from app.routers.jewellery import _validate_voucher_policy
    import pytest
    with pytest.raises(Exception) as exc_info:
        _validate_voucher_policy(entry_data, regular_user)
    assert "voucher image is required" in str(exc_info.value)

def test_jewellery_entry_create_non_owner_with_voucher_passes():
    """Test that non-owner users with voucher images are accepted"""
    # Mock regular user
    regular_user = {"username": "some_other_user"}
    
    # Entry WITH voucher
    entry_data = JewelleryEntryCreate(
        items=[{
            "supplier_id": "test_supplier",
            "supplier_name": "Test Supplier",
            "purity": 92.0,
            "gross_weight": 100.0,
            "net_weight": 100.0,
            "wastage_percent": 0.0,
            "ghat_weight": 0.0,
            "fine_payable": 92.0,
            "extra_charges": 0.0
        }],
        voucher_images=["https://example.com/voucher.jpg"],  # Has voucher
        notes="Regular user with voucher"
    )
    
    # Should NOT raise validation error
    from app.routers.jewellery import _validate_voucher_policy
    _validate_voucher_policy(entry_data, regular_user)  # Should pass silently

def test_jewellery_item_validation_with_wastage():
    """Test calculation with wastage"""
    # Net: 100, Purity: 92, Wastage: 4
    # Expected: 100 * (92+4)/100 = 96.0
    payload = {
        "supplier_id": "test_supplier",
        "supplier_name": "Test Supplier",
        "purity": 92.0,
        "gross_weight": 100.0,
        "net_weight": 100.0,
        "wastage_percent": 4.0,
        "ghat_weight": 0.0,
        "fine_payable": 96.0,
        "extra_charges": 0.0
    }

    item = JewelleryItem(**payload)
    assert item.fine_payable == 96.0

def test_jewellery_item_validation_999_purity():
    """Test calculation with 999 purity (Net + Ghat)"""
    # Net: 100, Purity: 99.9, Ghat: 0.5
    # Expected: 100 + 0.5 = 100.5
    payload = {
        "supplier_id": "test_supplier",
        "supplier_name": "Test Supplier",
        "purity": 99.9,
        "gross_weight": 100.0,
        "net_weight": 100.0,
        "wastage_percent": 0.0, # Ignored usually or 0
        "ghat_weight": 0.5,
        "fine_payable": 100.5,
        "extra_charges": 0.0
    }

    item = JewelleryItem(**payload)
    assert item.fine_payable == 100.5

# ────────────────────────── R2 key parser regression ──────────────────────────

def test_r2_key_parser_handles_legacy_public_urls():
    """Regression: weak parser returned FULL URL for images.nj.zexus.co links,
    making purge CopyObject fail with NoSuchKey (Maangalya, Sep 2026)."""
    from app.services.r2_service import extract_r2_key_from_url as weak
    from app.utils.image_utils import extract_r2_key_from_url as robust

    cases = {
        "https://images.nj.zexus.co/20251223_064610_f1caf69a.jpg": "20251223_064610_f1caf69a.jpg",
        "/api/images/20251231_130720_20fa7abc.jpg": "20251231_130720_20fa7abc.jpg",
        "20251231_130720_20fa7abc.jpg": "20251231_130720_20fa7abc.jpg",
        "https://pub-abc.r2.dev/uploads/design.jpg": "design.jpg",
    }
    for url, expected in cases.items():
        assert weak(url) == expected, f"weak parser failed for {url}"
        assert robust(url) == expected, f"robust parser failed for {url}"
