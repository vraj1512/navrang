"""Nang (diamond/stone setting) item validation tests.

Contract: frontend/src/features/nang/nang.js. Nang/goods items carry no gold;
the ₹ total lives in extra_charges. Real voucher shapes:
  LONGSET   C-376=2256  S-22=132  TO=2388        (₹6/pc)
  HAR BUTTI 871x6=5226  +209 Pota  =5435
"""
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

from app.models.jewellery import JewelleryItem


def nang_payload(**overrides):
    """Zero-gold nang item matching the LONGSET voucher: (376+22)*6 = 2388."""
    payload = {
        "supplier_id": "nang_supplier",
        "supplier_name": "Haydarbhai Nang sitting",
        "purity": 0,
        "gross_weight": 0,
        "net_weight": 0,
        "wastage_percent": 0,
        "ghat_weight": 0,
        "fine_payable": 0,
        "extra_charges": 2388,
        "item_kind": "nang",
        "c_pcs": 376,
        "s_pcs": 22,
        "rate_per_pc": 6,
        "pota_amount": 0,
    }
    payload.update(overrides)
    return payload


def gold_payload(**overrides):
    """Plain gold item, exactly the shape used before nang fields existed."""
    payload = {
        "supplier_id": "test_supplier",
        "supplier_name": "Test Supplier",
        "purity": 92.0,
        "gross_weight": 100.0,
        "net_weight": 100.0,
        "wastage_percent": 0.0,
        "ghat_weight": 0.0,
        "fine_payable": 92.0,
        "extra_charges": 0.0,
    }
    payload.update(overrides)
    return payload


def test_nang_item_validates_and_round_trips():
    """(a) LONGSET voucher: C-376 + S-22 @ ₹6 = ₹2388, gold zeros, fields round-trip."""
    item = JewelleryItem(**nang_payload())
    assert item.item_kind == "nang"
    assert item.c_pcs == 376
    assert item.s_pcs == 22
    assert item.rate_per_pc == 6
    assert item.pota_amount == 0
    assert item.extra_charges == 2388
    assert item.fine_payable == 0
    # Round-trip through dict (what gets stored in Mongo) and back
    again = JewelleryItem(**item.model_dump())
    assert again.c_pcs == 376 and again.s_pcs == 22
    assert again.extra_charges == 2388


def test_nang_item_real_voucher_with_pota():
    """(b) HAR BUTTI voucher: 871x6=5226 + 209 pota = 5435."""
    item = JewelleryItem(**nang_payload(
        c_pcs=871, s_pcs=0, rate_per_pc=6, pota_amount=209, extra_charges=5435,
        supplier_name="Sefudinbhai Nang Sitting",
    ))
    assert item.extra_charges == 5435
    assert item.pota_amount == 209


def test_nang_item_rejects_nonzero_fine_payable():
    """(c) Nang items cannot smuggle gold onto the books.

    purity 92 makes the fine-payable formula pass (10g * 92% = 9.2g), so the
    zero-gold nang rule is what must reject this payload.
    """
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(purity=92.0, gross_weight=10.0, net_weight=10.0, fine_payable=9.2))
    assert "Nang items cannot carry gold weight" in str(excinfo.value)


def test_nang_item_rejects_gold_weight():
    """(c, weight variant) Non-zero net/gross weight is rejected too."""
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(gross_weight=10.0, net_weight=10.0))
    assert "Nang items cannot carry gold weight" in str(excinfo.value)


def test_nang_item_rejects_mismatched_extra_charges():
    """(d) extra_charges must match (C+S)*rate + pota within ₹1."""
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(extra_charges=9999))
    assert "Nang extra_charges mismatch" in str(excinfo.value)


def test_nang_item_extra_charges_within_one_rupee_ok():
    """₹1 tolerance: 2388.5 vs 2388 is accepted (rounding on paper vouchers)."""
    item = JewelleryItem(**nang_payload(extra_charges=2388.5))
    assert item.extra_charges == 2388.5


def test_invalid_item_kind_rejected():
    """(e) Only 'nang' or 'goods' allowed."""
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(item_kind="gold"))
    assert "item_kind must be 'nang' or 'goods'" in str(excinfo.value)


def test_empty_item_kind_treated_as_none():
    """Empty string kind behaves like absent (gold payload path)."""
    item = JewelleryItem(**gold_payload(item_kind=""))
    assert item.item_kind is None


def test_plain_gold_item_unaffected():
    """(f) Legacy gold payload without any new fields validates exactly as before."""
    item = JewelleryItem(**gold_payload())
    assert item.fine_payable == 92.0
    assert item.item_kind is None
    assert item.c_pcs == 0 and item.s_pcs == 0
    assert item.rate_per_pc == 0 and item.pota_amount == 0
    assert item.goods_qty == 0 and item.goods_rate == 0
    # Gold fine-payable formula still enforced
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**gold_payload(fine_payable=0.0))
    assert "Fine payable calculation mismatch" in str(excinfo.value)


def test_goods_item_qty_rate_validation():
    """(g) Goods item: qty*rate must match extra_charges within ₹1."""
    item = JewelleryItem(**nang_payload(
        item_kind="goods", c_pcs=0, s_pcs=0, rate_per_pc=0,
        goods_qty=12, goods_rate=25, extra_charges=300,
    ))
    assert item.goods_qty == 12 and item.goods_rate == 25
    assert item.extra_charges == 300
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(
            item_kind="goods", c_pcs=0, s_pcs=0, rate_per_pc=0,
            goods_qty=12, goods_rate=25, extra_charges=500,
        ))
    assert "Goods extra_charges mismatch" in str(excinfo.value)


def test_goods_item_free_amount_accepted():
    """(g) Free-amount goods (moti): qty=0, entered ₹500 stands as-is."""
    item = JewelleryItem(**nang_payload(
        item_kind="goods", c_pcs=0, s_pcs=0, rate_per_pc=0,
        goods_qty=0, goods_rate=0, extra_charges=500,
    ))
    assert item.extra_charges == 500


def test_goods_item_rejects_gold_weight():
    """Goods items follow the same zero-gold rule."""
    with pytest.raises(ValidationError) as excinfo:
        JewelleryItem(**nang_payload(
            item_kind="goods", c_pcs=0, s_pcs=0, rate_per_pc=0,
            extra_charges=500, net_weight=1.0, gross_weight=1.0,
        ))
    assert "Nang items cannot carry gold weight" in str(excinfo.value)


def test_negative_c_pcs_rejected():
    """(h) Negative piece counts are rejected."""
    with pytest.raises(ValidationError):
        JewelleryItem(**nang_payload(c_pcs=-1))


def test_string_numbers_coerce():
    """Frontend sends strings sometimes; before-validator coerces them."""
    item = JewelleryItem(**nang_payload(c_pcs="376", s_pcs="22", rate_per_pc="6", extra_charges="2388"))
    assert item.c_pcs == 376 and item.s_pcs == 22
    assert item.rate_per_pc == 6.0