"""Business-card OCR parsing: GSTIN validation, phone/PIN separation, fields.

The card text used here is the REAL tesseract output produced on the production
server, so the tests reflect what the shop will actually get.
"""

from pathlib import Path
import sys


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.utils.card_ocr import (
    gstin_check_digit,
    is_valid_gstin,
    parse_business_card,
    repair_gstin,
)

# Verbatim tesseract output for a clean, high-resolution card.
CLEAN_CARD = """SHREE NAKODA JEWELLERS
Wholesale Gold & Diamond Ornaments

Prop: Mahendra Jain

Shop 412, Kalupur Gold Market
Ahmedabad - 380001, Gujarat

Mob: 98250 41733
GSTIN: 24AAKFN2459A1ZK
Making: Rs 850/g Wastage: 8%

Booth A-27 | GGJS 2026
"""

# What tesseract produced for a small, low-quality card. Note the broken GSTIN.
MESSY_CARD = """SHREE NAKODA JEWELLERS

Wholesale Gold & Diamond Ornaments

Prop: Mahendra Jain,

'Shop 412. Kalupur Gold Market

'Ahmedabad -380001, Gujarat

Mob 98250 41733

GSTIN: 24RAKFNN2459R12K

Making: PS850/g Wastage: 8%
"""


# ── GSTIN checksum ───────────────────────────────────────────────────────────

def test_known_published_gstin_validates():
    # Widely published sample GSTIN.
    assert is_valid_gstin("27AAPFU0939F1ZV") is True


def test_check_digit_matches_known_gstin():
    assert gstin_check_digit("27AAPFU0939F1Z") == "V"


def test_wrong_check_digit_is_rejected():
    assert is_valid_gstin("27AAPFU0939F1ZQ") is False


def test_short_or_junk_gstin_rejected():
    assert is_valid_gstin("") is False
    assert is_valid_gstin("24AAKFN2459A1Z") is False
    assert is_valid_gstin("NOTAGSTINATALL") is False


def test_repair_is_disabled_by_design():
    """Auto-repair was removed: a swap can yield multiple valid GSTINs,
    so choosing one is guessing on a tax ID. Flag, don't guess."""
    for broken in (
        "27AAPFU0939F1ZV".replace("U", "O"),  # round-letter confusion
        "27AAPFU0939F1ZV".replace("1", "2"),  # impossible swap
        "24RAKFNN2459R12K",                    # real mangled card
    ):
        repaired, _note = repair_gstin(broken)
        assert repaired is None


def test_repair_refuses_when_ambiguous():
    # A 15-char token far from any valid GSTIN has no unique repair.
    repaired, _note = repair_gstin("ZZZZZZZZZZZZZZZ")
    assert repaired is None


# ── Real card parsing ────────────────────────────────────────────────────────

def test_clean_card_extracts_every_field():
    result = parse_business_card(CLEAN_CARD)

    assert result["firm_name"] == "SHREE NAKODA JEWELLERS"
    assert result["gst_number"] == "24AAKFN2459A1ZK"
    assert result["contact"] == "9825041733"      # spaces normalised away
    assert result["pin_code"] == "380001"
    assert result["city"] == "Ahmedabad"
    assert result["state"] == "Gujarat"
    assert result["warnings"] == []


def test_person_name_is_picked_up_from_prefix():
    result = parse_business_card(CLEAN_CARD)
    assert result["name"] == "Mahendra Jain"


def test_messy_card_flags_the_broken_gstin_instead_of_trusting_it():
    result = parse_business_card(MESSY_CARD)

    # The mangled token must never be saved as a GST number.
    assert result["gst_number"] != "24RAKFNN2459R12K"
    assert any("gstin" in w.lower() for w in result["warnings"])


def test_phone_is_not_invented_from_gstin_digits():
    """Guards a real bug: gluing every digit on the card together."""
    only_gstin = "GSTIN: 24AAKFN2459A1ZK"
    result = parse_business_card(only_gstin)
    assert result["contact"] is None


def test_pin_is_not_confused_with_a_phone_number():
    result = parse_business_card(CLEAN_CARD)
    assert result["pin_code"] == "380001"
    assert result["pin_code"] != result["contact"][-6:]


def test_spaced_landline_is_captured():
    card = "GUPTA GOLD TRADERS\nTel: 02892 266145\nRajkot 360001"
    result = parse_business_card(card)
    assert any("02892" in (value or "") for value in [result["contact"], result["alternate_contact"]])


def test_email_and_website_are_extracted():
    card = "OM JEWELLERS\nomjewellers@gmail.com\nwww.omjewellers.in\nMo 9900112233"
    result = parse_business_card(card)
    assert result["email"] == "omjewellers@gmail.com"
    assert result["website"] == "www.omjewellers.in"


def test_email_hosts_are_not_mistaken_for_a_website():
    card = "OM JEWELLERS\nsales@omjewellers.com\nMo 9900112233"
    result = parse_business_card(card)
    assert result["website"] is None


def test_address_collects_market_and_pin_lines():
    result = parse_business_card(CLEAN_CARD)
    assert result["address"] is not None
    assert "380001" in result["address"]


def test_empty_text_warns_instead_of_crashing():
    result = parse_business_card("")
    assert result["firm_name"] is None
    assert result["contact"] is None
    assert any("phone" in w.lower() for w in result["warnings"])


def test_two_numbers_give_contact_and_alternate():
    card = "SHREE GEMS\nMob: 98250 41733\nOffice: 9900112233"
    result = parse_business_card(card)
    assert result["contact"] == "9825041733"
    assert result["alternate_contact"] == "9900112233"


def test_alternate_is_none_for_a_single_number():
    result = parse_business_card(CLEAN_CARD)
    assert result["alternate_contact"] is None


def test_firm_falls_back_to_first_line_when_no_keyword():
    card = "SUNRISE TRADING CO\nMo 9876543210"
    result = parse_business_card(card)
    assert result["firm_name"] == "SUNRISE TRADING CO"


def test_raw_text_is_returned_for_human_review():
    result = parse_business_card(CLEAN_CARD)
    assert "SHREE NAKODA" in result["raw_text"]