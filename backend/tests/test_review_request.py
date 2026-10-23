import os

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.aisensy_service import (
    REVIEW_LANGUAGES,
    aisensy_review_configured,
    review_greeting,
)


def test_two_word_names_are_untouched():
    """156 of 161 IE1 customers are already first + last."""
    assert review_greeting("Samatbhai Parmar") == "Samatbhai Parmar"


def test_middle_part_is_dropped_for_three_word_names():
    assert review_greeting("Manishaben Prakashbhai Basiya") == "Manishaben Basiya"
    assert review_greeting("Dhansukhbhai B Paghdal") == "Dhansukhbhai Paghdal"


def test_four_words_keep_only_first_and_last():
    assert review_greeting("Rameshkumar Kumarbhai Shah Patel") == "Rameshkumar Patel"


def test_blank_or_missing_name_falls_back_to_customer():
    assert review_greeting("") == "Customer"
    assert review_greeting(None) == "Customer"


def test_both_languages_map_to_the_live_campaigns():
    assert set(REVIEW_LANGUAGES) == {"english", "gujarati"}
    assert REVIEW_LANGUAGES["english"] == "ENGLISH"
    assert REVIEW_LANGUAGES["gujarati"] == "GUJARATI"


def test_review_needs_a_switched_on_channel_but_defaults_are_live():
    """Campaigns ship pre-filled, so only the enabled flag and key are required."""
    from app.config import Config

    assert Config.AISENSY_REVIEW_ENGLISH_CAMPAIGN == "GOOGLE MAP REVIEWS ENGLISH"
    assert Config.AISENSY_REVIEW_GUJARATI_CAMPAIGN == "GOOGLE MAP REVIEWS GUJARATI"
    assert Config.AISENSY_REVIEW_LINK == "https://g.page/r/CchiW9Lj6uiqEAE/review"
    # Off in tests because no key is set.
    assert aisensy_review_configured() is False
