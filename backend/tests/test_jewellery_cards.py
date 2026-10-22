import os

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers.jewellery_cards import (
    _trackable,
    build_card_message,
    include_weights,
    resolve_centre,
)


def test_weights_are_sent_only_for_rudraksh_mara_and_copper_bangles():
    assert include_weights("RUDRAKSH MARA") is True
    assert include_weights("COPPER BANGLES") is True
    assert include_weights("ANTIQUE PENDENT") is False
    assert include_weights("") is False


def test_message_omits_weights_for_an_ordinary_product():
    message = build_card_message("Mahek Khokhar", {
        "description": "ANTIQUE PENDENT",
        "purity": "22K92",
        "gross_weight": 12.5,
        "less_weight": 0.5,
        "net_weight": 12.0,
        "huid": "abc123",
    })

    assert message == "NAME: Mahek Khokhar\nPURITY: 22K92\nITEM NAME: ANTIQUE PENDENT\nHUID: ABC123"


def test_message_keeps_weights_for_copper_bangles():
    message = build_card_message("Mahek Khokhar", {
        "description": "COPPER BANGLES",
        "purity": "24K999",
        "gross_weight": 12.5,
        "less_weight": 0.5,
        "net_weight": 12.0,
    })

    assert "GW: 12.5GM LW: 0.5GM NW: 12.0GM" in message
    assert "HUID:" not in message


def test_centre_comes_from_the_huid_and_falls_back_to_shreeji():
    assert resolve_centre({"huids": [{"centre": "VAB"}]}) == "VAB"
    assert resolve_centre({"huids": [{"centre": "SHREEJI"}]}) == "SHREEJI"
    assert resolve_centre({"huids": [{"centre": "OTHER"}]}) == "SHREEJI"
    assert resolve_centre({"huids": []}) == "SHREEJI"
    assert resolve_centre(None) == "SHREEJI"


def test_only_invoices_created_from_the_cutoff_are_tracked():
    assert _trackable({"created_at": "2026-10-22T14:38:32.112668+05:30"}) is True
    assert _trackable({"created_at": "2026-10-21T23:59:59.000000+05:30"}) is False
    assert _trackable({}) is False
