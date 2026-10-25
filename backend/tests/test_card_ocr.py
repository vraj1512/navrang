"""Business-card OCR parsing: GSTIN validation, phone/PIN separation, fields.

The card text used here is the REAL tesseract output produced on the production
server, so the tests reflect what the shop will actually get.
"""

import json
import shutil
from pathlib import Path
import sys
import pytest


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.utils import card_ocr
from app.utils.card_ocr import (
    MAX_UNMATCHED_LINES,
    _orientation_score,
    gstin_check_digit,
    is_valid_gstin,
    merge_card_sides,
    parse_business_card,
    repair_gstin,
    text_read_quality,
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
    # An unreadable card must ask for a retake, not imply the card was read and
    # simply had no phone number on it.
    assert any("could not read" in w.lower() for w in result["warnings"])
    assert result["unmatched_lines"] == []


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


# ── Regressions for bugs found in review ─────────────────────────────────────

def test_digits_are_not_glued_across_lines():
    """A newline must not join two numbers: it destroyed BOTH phone and PIN.

    '\\s' matches '\\n', so '9900112233' + '360001' became '9900112233360001'.
    """
    result = parse_business_card("SHREE GOLD\nMob 9900112233\n360001")
    assert result["contact"] == "9900112233"
    assert result["pin_code"] == "360001"


def test_card_without_gstin_does_not_raise_a_gstin_warning():
    """Every card used to warn, because the search scanned a stripped blob."""
    result = parse_business_card("SHREE NAKODA JEWELLERS\nMob 98250 41733\nAhmedabad 380001")
    assert [w for w in result["warnings"] if "GSTIN" in w] == []


def test_card_labelled_gstin_still_warns_when_unreadable():
    result = parse_business_card("OM GEMS\nGSTIN: 24RAKFNN2459R12K\nMob 98250 41733")
    assert result["gst_number"] is None
    assert any("GSTIN" in w for w in result["warnings"])


def test_a_duplicate_number_is_not_repeated_as_alternate():
    result = parse_business_card("X JEWELLERS\nTel: 02892 266145\n02892266145")
    assert result["alternate_contact"] is None


def test_mobile_is_preferred_over_landline_for_primary_contact():
    result = parse_business_card("GUPTA GOLD\nTel: 02892 266145\nMo 98250 41733")
    assert result["contact"] == "9825041733"
    assert result["alternate_contact"] == "02892-266145"


def test_tagline_does_not_beat_the_real_firm_name():
    result = parse_business_card(
        "Gold & Diamond Jewellery\nSHREE NAKODA JEWELLERS\nProp: Mahendra Jain\nMob 9825041733"
    )
    assert result["firm_name"] == "SHREE NAKODA JEWELLERS"


def test_firm_name_is_not_taken_from_an_address_line():
    result = parse_business_card("Shop 4, Kalupur Gold Market\nAhmedabad 380001\nMob 9825041733")
    assert result["firm_name"] is None


def test_firm_line_is_not_reused_as_the_person_name():
    result = parse_business_card("SHAH JEWELLERS\nMob 9825041733")
    assert result["name"] is None


def test_city_is_not_guessed_as_an_address_word():
    result = parse_business_card("OM GEMS\nShop 412, Kalupur Gold Market\nMob 9825041733")
    assert result["city"] is None


def test_state_is_derived_from_the_gstin_state_code():
    result = parse_business_card("OM GEMS\nGSTIN: 24AAKFN2459A1ZK\nMob 9825041733")
    assert result["state"] == "Gujarat"


def test_unmatched_text_is_returned_to_the_human():
    """Text the OCR read that fitted no field must not be silently dropped."""
    result = parse_business_card(
        "OM JEWELLERS\nProp: Mahendra Jain\nShop 412, Kalapur Market\n"
        "Ahmedabad 380001, Gujarat\nBank: HDFC 50100 1234\nMob 9825041733"
    )
    assert any("HDFC" in line for line in result["unmatched_lines"])


# ── Front + back merge ───────────────────────────────────────────────────────

def test_front_and_back_merge_into_one_record():
    front = parse_business_card("SHREE NAKODA JEWELLERS\nProp: Mahendra Jain\nMob 9825041733")
    back = parse_business_card(
        "Shop 412, Kalupur Gold Market\nAhmedabad 380001, Gujarat\nGSTIN: 24AAKFN2459A1ZK"
    )
    merged = merge_card_sides(front, back)
    assert merged["firm_name"] == "SHREE NAKODA JEWELLERS"
    assert merged["name"] == "Mahendra Jain"
    assert merged["gst_number"] == "24AAKFN2459A1ZK"
    assert merged["pin_code"] == "380001"


def test_merge_never_fuses_two_different_gstins():
    """Two valid but different GSTINs is a real ambiguity, not a merge."""
    merged = merge_card_sides(
        {"gst_number": "24AAKFN2459A1ZK", "warnings": []},
        {"gst_number": "27AAPFU0939F1ZV", "warnings": []},
    )
    assert merged["gst_number"] == "24AAKFN2459A1ZK"
    assert any("different GSTINs" in w for w in merged["warnings"])


def test_merge_combines_two_phone_numbers():
    merged = merge_card_sides(
        {"contact": "9825041733", "warnings": []},
        {"contact": "9900112233", "warnings": []},
    )
    assert merged["contact"] == "9825041733"
    assert merged["alternate_contact"] == "9900112233"


def test_merge_handles_a_missing_side():
    front = parse_business_card(CLEAN_CARD)
    assert merge_card_sides(front, None)["firm_name"] == "SHREE NAKODA JEWELLERS"
    assert merge_card_sides(None, front)["firm_name"] == "SHREE NAKODA JEWELLERS"


def test_merge_returns_none_not_empty_string_for_absent_fields():
    """'' and None behave differently in Mongo queries and in the validators."""
    merged = merge_card_sides(
        {"firm_name": "OM GEMS", "contact": "9825041733", "warnings": []},
        {"address": "", "city": "   ", "warnings": []},
    )
    assert merged["gst_number"] is None
    assert merged["address"] is None
    assert merged["city"] is None
    assert merged["pin_code"] is None


def test_merge_uses_the_gstin_state_over_a_printed_state():
    merged = merge_card_sides(
        {"state": "Maharashtra", "warnings": []},
        {"gst_number": "24AAKFN2459A1ZK", "warnings": []},
    )
    assert merged["state"] == "Gujarat"
    assert any("does not match the GSTIN" in w for w in merged["warnings"])


def test_merge_does_not_print_the_same_address_twice():
    """Both sides often carry the address; spacing differences must not duplicate it."""
    merged = merge_card_sides(
        {"address": "Shop 412, Kalupur Gold Market, Ahmedabad - 380001, Gujarat", "warnings": []},
        {"address": "Shop 412, Kalupur Gold Market, Ahmedabad -380001, Gujarat", "warnings": []},
    )
    assert merged["address"].count("Kalupur") == 1


def test_merge_still_combines_genuinely_different_address_halves():
    merged = merge_card_sides(
        {"address": "Shop 412, Kalupur Gold Market", "warnings": []},
        {"address": "Bank: HDFC, Kalupur, Ahmedabad 380001", "warnings": []},
    )
    assert "Shop 412" in merged["address"]
    assert "Bank: HDFC" in merged["address"]


def test_merge_drops_the_false_no_phone_warning():
    """The back of a card has no phone; that must not alarm the user."""
    merged = merge_card_sides(
        {"contact": "9825041733", "warnings": []},
        {"warnings": ["No phone number found — check the card photo"]},
    )
    assert merged["contact"] == "9825041733"
    assert not any("No phone number found" in w for w in merged["warnings"])


def test_merge_does_not_cry_conflict_over_a_weak_fragment():
    """A misread website on the back is not a competing firm name."""
    merged = merge_card_sides(
        {"firm_name": "SHREE NAKODA JEWELLERS", "warnings": []},
        {"firm_name": "ww. nakodajewellersin", "warnings": []},
    )
    assert merged["firm_name"] == "SHREE NAKODA JEWELLERS"
    assert merged["warnings"] == []


def test_merge_still_warns_when_two_real_firm_names_disagree():
    merged = merge_card_sides(
        {"firm_name": "SHREE NAKODA JEWELLERS", "warnings": []},
        {"firm_name": "KALPANA GOLD TRADERS", "warnings": []},
    )
    assert any("Front read" in w for w in merged["warnings"])


def test_text_that_was_already_extracted_is_not_offered_as_unknown():
    """A perfectly read GSTIN line must not be shown as unidentified text."""
    result = parse_business_card(
        "OM GEMS\nGSTIN: 24AAKFN2459A1ZK\nMob 9825041733\nBank: HDFC 50100 1234"
    )
    assert not any("24AAKFN2459A1ZK" in line for line in result["unmatched_lines"])
    assert not any("9825041733" in line for line in result["unmatched_lines"])
    # Genuinely unparsed text is still offered to the human.
    assert any("HDFC" in line for line in result["unmatched_lines"])


# ── Unreadable photos must not produce garbage ───────────────────────────────

GARBAGE_READ = """SS RSA EESSESA SG SSS SSS SSS
SARS EVR SSS WSS WOME SSR SSE
SSssax SSSA SR SSS ISS
Ses Se SVS EE S Swe RN S 2 SN WSeReTs
SSS SAA > SSE SSSSASSSS SS SSA SSN SS
SSS VSG SSS ES SSS
SANS SSS SEAASSS:S SSassax SSA
Se ESSE SESS SSS SSssSss
WSO SSS SSS SSS SSS
SS SSE SESS SSS BORGES SERIES SE
SSSSSSS SESS SRS SSS SSN
Bea
"""

GOOD_READ = """Satvam Gold
Subhash Mehta
+91 98198 27731
Shop No. 4, Mirza Street
Mumbai - 400 003
satyamgoldmumbai@gmail.com
"""


def test_quality_score_separates_noise_from_real_text():
    assert text_read_quality(GARBAGE_READ) < 0.2
    assert text_read_quality(GOOD_READ) > 0.7


def test_quality_of_empty_text_is_zero():
    assert text_read_quality("") == 0.0
    assert text_read_quality("   \n  ") == 0.0


UPSIDE_DOWN_READ = (
    "wd) pruBg requrumobwusedwes peu COP ISOEL COD COR Quay WAG ABy ION "
    "PUL LP/SR W ON Cows 16LL0 06188 166 CRIOTE OUI BIOD Wma"
)


def test_orientation_is_chosen_by_structure_not_by_token_shape():
    """Upside-down text is full of word-shaped nonsense.

    Counting good-looking tokens once picked an upside-down read over a correct
    one (17 versus 16). Real card structure — a phone, a PIN, an address — is
    what actually separates the two.
    """
    upright = (
        "Satvam Gold\nSubhash Mehta\n+91 98198 27731\n"
        "Shop No. 4, Mirza Street\nMumbai - 400 003"
    )
    assert _orientation_score(upright) > _orientation_score(UPSIDE_DOWN_READ)


def test_gibberish_is_not_offered_as_unidentified_text():
    """The UI must never be flooded with hundreds of noise lines."""
    result = parse_business_card(GARBAGE_READ)
    assert result["unmatched_lines"] == []


def test_unidentified_text_is_capped():
    card = "\n".join(f"Kalupur Road Thing {i}" for i in range(40))
    result = parse_business_card(card)
    assert len(result["unmatched_lines"]) <= MAX_UNMATCHED_LINES


def test_gibberish_produces_no_firm_name():
    """'Bea' was the old output for an unreadable card — nonsense, not a name."""
    result = parse_business_card(GARBAGE_READ)
    assert result["firm_name"] is None


# ── Real-card formats ───────────────────────────────────────────────────────

def test_indian_country_code_phone_is_captured():
    result = parse_business_card("SATVAM GOLD\nSubhash Mehta\n+91 98198 27731")
    assert result["contact"] == "9819827731"


def test_firm_name_split_across_two_lines_is_joined():
    """A card can set 'Satvam' and 'Gold' as separate text runs."""
    result = parse_business_card("Satvam\nGold\nSubhash Mehta\n+91 98198 27731")
    assert result["firm_name"] == "Satvam Gold"
    assert "Gold" not in result["unmatched_lines"]


def test_firm_name_is_not_joined_to_a_long_tagline():
    result = parse_business_card(
        "SHREE NAKODA JEWELLERS\nWholesale Gold & Diamond Ornaments\nMob 9825041733"
    )
    assert result["firm_name"] == "SHREE NAKODA JEWELLERS"


def test_a_mangled_email_line_is_not_used_as_the_firm_name():
    """'Emait satyamgoldmumbai@gmailcom' is an email, not a trading name."""
    result = parse_business_card(
        "Satvam\nGold\nSubhash Mehta\nEmait satyamgoldmumbai@gmailcom"
    )
    assert result["firm_name"] == "Satvam Gold"

# ── The vision-model engine (OCR_ENGINE=vlm) ─────────────────────────────────

def _card_image_bytes():
    """Render CLEAN_CARD into real JPEG bytes, for the engine-selection tests."""
    import io as _io
    from PIL import Image, ImageDraw, ImageFont

    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", 30)
    except Exception:  # noqa: BLE001 - fall back to whatever Pillow ships
        try:
            font = ImageFont.load_default(30)
        except TypeError:
            font = ImageFont.load_default()

    image = Image.new("RGB", (760, 300), (245, 238, 190))
    draw = ImageDraw.Draw(image)
    y = 20
    for line in CLEAN_CARD.splitlines():
        if line.strip():
            draw.text((20, y), line.strip(), fill=(20, 20, 20), font=font)
            y += 36
    buffer = _io.BytesIO()
    image.save(buffer, format="JPEG", quality=90)
    return buffer.getvalue()


def _vlm_stub(monkeypatch, payload):
    """Make the vision call return a canned JSON payload."""
    monkeypatch.setattr(card_ocr, "_vlm_read_card", lambda image_bytes, timeout: payload)


def test_vlm_read_is_turned_into_the_same_shape_as_the_text_parser(monkeypatch):
    _vlm_stub(monkeypatch, {
        "readable": True,
        "firm_name": "Satvam Gold",
        "name": "Subhash Mehta",
        "contact": "+91 98198 27731",
        "gst_number": "24AAKFN2459A1ZK",
        "address": "Shop No. 4, Mirza Street",
        "city": "Mumbai",
        "state": "Maharashtra",
        "pin_code": "400 003",
        "other_text": ["Bank: HDFC 50100 12345 67"],
        "transcript": "Satvam Gold\nSubhash Mehta",
    })
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")

    assert parsed["firm_name"] == "Satvam Gold"
    assert parsed["contact"] == "9819827731"          # +91 stripped
    assert parsed["pin_code"] == "400003"             # space removed
    assert parsed["gst_number"] == "24AAKFN2459A1ZK"
    assert parsed["unmatched_lines"] == ["Bank: HDFC 50100 12345 67"]
    assert parsed["raw_text"] == "Satvam Gold\nSubhash Mehta"
    assert parsed["quality"] > 0.5
    # Same keys the text parser returns, so the merge needs no special case.
    assert set(parsed) >= {"firm_name", "warnings", "unmatched_lines", "raw_text", "quality"}


def test_vlm_cannot_smuggle_in_an_invalid_gst_number(monkeypatch):
    """The model is a witness, not an authority, on tax ids."""
    _vlm_stub(monkeypatch, {
        "readable": True, "firm_name": "OM GEMS",
        "gst_number": "24RAKFNN2459R12K",           # wrong check digit
    })
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["gst_number"] is None
    assert any("checksum" in w.lower() for w in parsed["warnings"])


def test_vlm_number_that_is_not_a_mobile_is_flagged(monkeypatch):
    _vlm_stub(monkeypatch, {
        "readable": True, "firm_name": "OM GEMS", "contact": "02892266145",
    })
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert any("10-digit" in w for w in parsed["warnings"])


def test_vlm_saying_it_cannot_read_gives_a_retake_not_fields(monkeypatch):
    _vlm_stub(monkeypatch, {"readable": False, "firm_name": None, "transcript": ""})
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["quality"] == 0.0
    assert parsed["firm_name"] is None
    assert any("retake" in w.lower() for w in parsed["warnings"])


def test_vlm_returning_nothing_usable_is_treated_as_unreadable(monkeypatch):
    _vlm_stub(monkeypatch, {"readable": True})   # claims readable but found nothing
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["quality"] == 0.0
    assert any("retake" in w.lower() for w in parsed["warnings"])


@pytest.mark.skipif(shutil.which("tesseract") is None,
               reason="tesseract binary not installed on this machine")
def test_a_dead_vision_provider_falls_back_to_tesseract(monkeypatch):
    """An opt-in engine must never be able to break card capture."""
    def _boom(image_bytes, timeout):
        raise RuntimeError("provider has no working channel")
    monkeypatch.setattr(card_ocr, "_vlm_read_card", _boom)

    result = card_ocr.ocr_image(_card_image_bytes(), engine="vlm")
    assert result["engine"] == "tesseract"
    assert result["fields"] is None
    assert any("unavailable" in w.lower() for w in result["warnings"])
    assert card_ocr.parse_business_card(result["text"])["firm_name"] == "SHREE NAKODA JEWELLERS"


# A real Tesseract read of an actual photographic business card: the printed
# side was a script-font logo on a pale yellow card, and Tesseract produced
# letter-shaped noise with a quality of 0.40 — above the 0.35 gate. It was then
# accepted as content and pre-filled the supplier record with
# firm_name ". ¥ iS" and name "= S".
SCRIPT_LOGO_READ = """. ¥ iS
= oye _ :
7 Wey

3 4 iS
= S
NERO ROR CR SY TOON MRSS TA NORA we ee, REECE
"""


def test_letter_shaped_noise_does_not_become_a_firm_name():
    """Noise that happens to score over the ratio gate must still be rejected.

    The ratio alone is not enough: a short dump of gibberish can be half
    "word-shaped" fragments like 'oye' and 'Wey' and clear any threshold.
    """
    parsed = card_ocr.parse_business_card(SCRIPT_LOGO_READ)
    assert parsed["firm_name"] is None
    assert parsed["name"] is None
    assert parsed["contact"] is None
    assert any("retake" in w.lower() for w in parsed["warnings"])


def test_the_readable_side_of_that_same_card_is_still_parsed():
    """The guard must reject noise without losing a genuine read."""
    read = """: Subhash Mehta
: +91 9819827731
Chan tin 4 ARIAT 9nd Floor. Mirza Street, Mumbai - 400 003. '
"""
    parsed = card_ocr.parse_business_card(read)
    assert parsed["contact"] == "9819827731"
    assert parsed["city"] == "Mumbai"
    assert parsed["pin_code"] == "400003"
    assert not any("retake" in w.lower() for w in parsed["warnings"])


def test_vlm_gets_a_timeout_long_enough_for_a_vision_provider(monkeypatch):
    """ocr_image's 30s default is a Tesseract budget, not a vision budget.

    A real read took 33s. With the 30s default every VLM call timed out and
    quietly fell back to Tesseract, so the feature looked enabled while never
    actually running.
    """
    seen = {}
    stub = {"readable": True, "firm_name": "SATYAM GOLD", "contact": "9819827731",
            "city": "Mumbai", "pin_code": "400003", "raw_text": "SATYAM GOLD",
            "quality": 0.9, "warnings": []}

    def _capture(image_bytes, timeout):
        seen["timeout"] = timeout
        return dict(stub)

    monkeypatch.setattr(card_ocr, "parse_business_card_vlm", _capture)
    monkeypatch.delenv("CARD_OCR_VLM_TIMEOUT", raising=False)
    result = card_ocr.ocr_image(b"irrelevant", engine="vlm")
    assert seen["timeout"] >= 90
    assert result["engine"] == "vlm"
    assert result["fields"]["firm_name"] == "SATYAM GOLD"
    assert not result["warnings"]


def test_vlm_timeout_floor_is_configurable(monkeypatch):
    seen = {}

    def _capture(image_bytes, timeout):
        seen["timeout"] = timeout
        return {"readable": True, "firm_name": "X JEWELLERS", "quality": 0.9,
                "warnings": [], "raw_text": "X JEWELLERS"}

    monkeypatch.setattr(card_ocr, "parse_business_card_vlm", _capture)
    monkeypatch.setenv("CARD_OCR_VLM_TIMEOUT", "150")
    card_ocr.ocr_image(b"irrelevant", engine="vlm")
    assert seen["timeout"] == 150

    monkeypatch.setenv("CARD_OCR_VLM_TIMEOUT", "40")
    card_ocr.ocr_image(b"irrelevant", engine="vlm", timeout=60)
    assert seen["timeout"] == 60   # an explicit longer timeout still wins


def test_two_landlines_are_not_fused_into_one_number(monkeypatch):
    """A card printing "Tel: 23451493, 61834028" must not become 2345149361834028.

    Stripping non-digits before splitting fused them into a 16-digit number that
    looks like a real phone, and it was saved with no warning at all.
    """
    _vlm_stub(monkeypatch, {"readable": True, "firm_name": "SATYAM GOLD",
                            "alternate_contact": "23451493, 61834028"})
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["alternate_contact"] == "23451493"
    assert any("more than one phone number" in w for w in parsed["warnings"])
    assert "2345149361834028" not in json.dumps(parsed)


def test_a_single_alternate_phone_is_kept_without_a_warning(monkeypatch):
    _vlm_stub(monkeypatch, {"readable": True, "firm_name": "SATYAM GOLD",
                            "alternate_contact": "+91 22 2345 1493"})
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["alternate_contact"] == "912223451493"
    assert not any("phone number" in w for w in parsed["warnings"])


def test_an_implausible_alternate_phone_is_dropped_and_flagged(monkeypatch):
    _vlm_stub(monkeypatch, {"readable": True, "firm_name": "SATYAM GOLD",
                            "alternate_contact": "12345"})
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["alternate_contact"] is None
    assert any("did not look like a phone" in w for w in parsed["warnings"])


def test_a_vision_model_email_is_flagged_for_character_level_checking(monkeypatch):
    """The same photo gave 'satyamkolumbai', 'satyamgoldumbai' and the correct
    'satyamgoldmumbai' across three reads. A local part cannot be validated, and
    a wrong address fails silently forever, so it is flagged, not trusted."""
    _vlm_stub(monkeypatch, {"readable": True, "firm_name": "SATYAM GOLD",
                            "contact": "9819827731",
                            "email": "satyamgoldumbai@gmail.com"})
    parsed = card_ocr.parse_business_card_vlm(b"irrelevant")
    assert parsed["email"] == "satyamgoldumbai@gmail.com"
    assert any("character by character" in w for w in parsed["warnings"])


def test_ocr_can_use_its_own_provider_without_touching_the_rest_of_the_app(monkeypatch):
    """CARD_OCR_BASE_URL/KEY must override only the OCR engine."""
    captured = {}

    class _FakeOpenAI:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    import sys
    import types
    fake_module = types.ModuleType("openai")
    fake_module.OpenAI = _FakeOpenAI
    monkeypatch.setitem(sys.modules, "openai", fake_module)

    monkeypatch.setenv("CARD_OCR_BASE_URL", "https://inference-api.nousresearch.com/v1")
    monkeypatch.setenv("CARD_OCR_API_KEY", "sk-nous-test")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-app-wide")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://api.openai.fans/v1")

    card_ocr._vlm_client(30)

    assert captured["base_url"] == "https://inference-api.nousresearch.com/v1"
    assert captured["api_key"] == "sk-nous-test"
    assert captured["timeout"] == 30
