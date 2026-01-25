import sys
import os
import pytest
from pydantic import ValidationError

# Set dummy environment variables to bypass Config.validate()
os.environ["JWT_SECRET_KEY"] = "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2"
os.environ["R2_ACCOUNT_ID"] = "dummy_id"
os.environ["R2_ACCESS_KEY_ID"] = "dummy_key"
os.environ["R2_SECRET_ACCESS_KEY"] = "dummy_secret"
os.environ["R2_BUCKET_NAME"] = "dummy_bucket"
os.environ["MONGO_URL"] = "mongodb://localhost:27017"
os.environ["DB_NAME"] = "test_db"

# Add backend directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.models.jewellery import JewelleryItem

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
