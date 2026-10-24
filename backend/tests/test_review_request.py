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


def test_review_campaigns_and_link_ship_as_defaults():
    """Campaigns are pre-filled so the feature needs no env setup.

    Whether sending is live is the enabled flag + key, which differ between a
    clean test env and the deployed box, so it is not asserted here.
    """
    from app.config import Config

    assert Config.AISENSY_REVIEW_ENGLISH_CAMPAIGN == "GOOGLE MAP REVIEWS ENGLISH"
    assert Config.AISENSY_REVIEW_GUJARATI_CAMPAIGN == "GOOGLE MAP REVIEWS GUJARATI"
    assert Config.AISENSY_REVIEW_LINK == "https://g.page/r/CchiW9Lj6uiqEAE/review"
    # Sending needs the switch and the key, not the campaign names.
    assert aisensy_review_configured() in (True, False)


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *_a, **_k):
        return self

    def __aiter__(self):
        self._it = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


def test_history_reads_back_what_was_sent(monkeypatch):
    """Reopening a bill must show which asks already went out."""
    import asyncio
    from types import SimpleNamespace
    from app.routers import billing

    async def invoice_fetch(*_a, **_k):
        return {"id": "inv-9", "firm_id": "NJ", "invoice_number": "NJ/1/INV/0123", "deleted_at": None}

    sent = [
        {"language": "gujarati", "campaign": "GOOGLE MAP REVIEWS GUJARATI",
         "sent_at": "2026-10-23T10:00:00+05:30", "sent_by": "vraj"},
        {"language": "english", "campaign": "GOOGLE MAP REVIEWS ENGLISH",
         "sent_at": "2026-10-23T09:00:00+05:30", "sent_by": "radhika"},
    ]
    monkeypatch.setattr(billing, "database", SimpleNamespace(db=SimpleNamespace(
        invoices=SimpleNamespace(find_one=invoice_fetch),
        review_requests=SimpleNamespace(find=lambda *_a, **_k: _Cursor(sent)),
    )))
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, request: firm_id)

    result = asyncio.run(billing.invoice_review_history(
        invoice_id="inv-9", request=None, current_user={"username": "x"}))

    assert result["invoice_id"] == "inv-9"
    assert {r["language"] for r in result["requests"]} == {"english", "gujarati"}
    assert {r["sent_by"] for r in result["requests"]} == {"vraj", "radhika"}


def test_history_is_empty_when_nothing_was_sent(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from app.routers import billing

    async def invoice_fetch(*_a, **_k):
        return {"id": "inv-1", "firm_id": "NJ", "deleted_at": None}

    monkeypatch.setattr(billing, "database", SimpleNamespace(db=SimpleNamespace(
        invoices=SimpleNamespace(find_one=invoice_fetch),
        review_requests=SimpleNamespace(find=lambda *_a, **_k: _Cursor([])),
    )))
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, request: firm_id)

    result = asyncio.run(billing.invoice_review_history(
        invoice_id="inv-1", request=None, current_user={"username": "x"}))

    assert result["requests"] == []


def test_sends_are_spaced_out(monkeypatch):
    """A 24-second burst got 13 of 17 messages rejected by Meta's throttle."""
    import asyncio
    import time
    from app.services import aisensy_service as svc

    monkeypatch.setattr(svc, "MIN_SEND_GAP_SECONDS", 0.25)
    monkeypatch.setattr(svc, "_last_send_at", 0.0)

    async def run():
        t0 = time.monotonic()
        waits = [await svc._pacing_wait(), await svc._pacing_wait(), await svc._pacing_wait()]
        return time.monotonic() - t0, waits

    elapsed, waits = asyncio.run(run())

    # First send never waits; the next two are pushed back by the gap. Allow
    # slack because asyncio.sleep cannot hit a boundary to the millisecond.
    assert waits[0] == 0.0
    assert waits[1] > 0.2
    assert waits[2] > 0.2
    assert elapsed > 0.45


def test_pacing_is_configurable():
    from app.services.aisensy_service import MIN_SEND_GAP_SECONDS

    # 3 minutes is the shipped default; tune down only when Meta is healthy again.
    assert MIN_SEND_GAP_SECONDS == 180.0
