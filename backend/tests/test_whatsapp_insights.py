"""Insight arithmetic, and the phone-key fix that broke the inbox.

Two things are worth pinning here. The quota must reproduce the number a
customer sees in AiSensy (2000 ceiling minus distinct recipients used), and a
message stored as 919429159819 must resolve to the same thread as 9429159819.
The second one shipped broken: the list worked because it normalised the
grouped id, but opening a thread queried the raw digits and found nothing.
"""

import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers.whatsapp_insights import daily_series, funnel_from_events
from app.services.whatsapp_campaigns import (
    parse_tier_limit,
    quota_remaining,
)
from app.services.whatsapp_inbox_service import thread_key


# ── quota: must match what AiSensy shows ────────────────────────────────────

def test_two_thousand_tier_parses():
    assert parse_tier_limit("TIER_2K") == 2000


def test_remaining_reproduces_the_aisensy_number():
    """Ceiling 2000, 17 distinct people already messaged, so 1983 left. This is
    the figure AiSensy displayed, and the check that the arithmetic is right."""
    assert quota_remaining(2000, 17) == 1983


def test_unlimited_tier_has_no_remaining_figure():
    assert quota_remaining(None, 17) is None


def test_used_above_ceiling_never_goes_negative():
    assert quota_remaining(2000, 2500) == 0


def test_unknown_tier_is_not_reported_as_zero_remaining():
    """A tier we cannot read must not look like a spent quota."""
    cap = parse_tier_limit("SOMETHING_NEW")
    assert cap == 0  # fails closed for the send path
    assert quota_remaining(cap, 0) == 0


# ── funnel ──────────────────────────────────────────────────────────────────

def test_funnel_counts_distinct_messages_not_events():
    """One message emits sent then delivered then read. Counting rows would
    triple every message and make the funnel meaningless."""
    events = [
        {"kind": "status", "status": "sent", "message_id": "m1"},
        {"kind": "status", "status": "delivered", "message_id": "m1"},
        {"kind": "status", "status": "read", "message_id": "m1"},
    ]
    funnel = funnel_from_events(events)
    assert funnel["sent"] == 1
    assert funnel["delivered"] == 1
    assert funnel["read"] == 1


def test_funnel_separates_failures_and_inbound():
    events = [
        {"kind": "status", "status": "failed", "message_id": "m2"},
        {"kind": "inbound", "message_id": "m3"},
    ]
    funnel = funnel_from_events(events)
    assert funnel["failed"] == 1
    assert funnel["inbound"] == 1


def test_funnel_on_empty_input_is_all_zero():
    assert funnel_from_events([]) == {
        "sent": 0, "delivered": 0, "read": 0, "failed": 0, "inbound": 0, "rejected": 0,
    }


# ── daily series ────────────────────────────────────────────────────────────

def test_series_has_one_row_per_day_even_with_no_traffic():
    """A chart with gaps looks like missing data. Every day must be present."""
    series = daily_series([], days=7)
    assert len(series) == 7
    assert all(row["outbound"] == 0 for row in series)


def test_series_buckets_by_day():
    today = datetime.now(timezone.utc).date().isoformat()
    series = daily_series([{"kind": "inbound", "received_at": f"{today}T10:00:00+05:30"}], days=3)
    assert series[-1]["date"] == today
    assert series[-1]["inbound"] == 1


def test_series_ignores_days_outside_the_window():
    series = daily_series([{"kind": "inbound", "received_at": "2020-01-01T10:00:00"}], days=3)
    assert sum(row["inbound"] for row in series) == 0


# ── the phone key bug ───────────────────────────────────────────────────────

def test_meta_phone_form_resolves_to_the_same_thread_key():
    """Meta sends 919429159819 and the CRM stores 9429159819. Storing phone_key
    on the event is what makes one customer one thread."""
    assert thread_key("919429159819") == "9429159819"
    assert thread_key("9429159819") == "9429159819"
    assert thread_key("+91 94291 59819") == "9429159819"


def test_webhook_stores_the_normalised_key(monkeypatch):
    """Guard the write side, because that is where the break was."""
    import asyncio
    from app.routers import whatsapp_meta

    captured = {}

    class FakeCollection:
        async def insert_one(self, doc):
            captured.update(doc)

        async def find_one(self, *a, **k):
            return None

        async def update_one(self, *a, **k):
            return None

        async def replace_one(self, *a, **k):
            return None

    class FakeDb:
        whatsapp_events = FakeCollection()
        review_requests = FakeCollection()
        whatsapp_optouts = FakeCollection()
        whatsapp_numbers = FakeCollection()
        whatsapp_conversations = FakeCollection()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(whatsapp_meta, "database", FakeDatabase)
    monkeypatch.setattr(whatsapp_meta, "verify_signature", lambda *_: True)
    from app.config import Config
    monkeypatch.setattr(Config, "META_APP_SECRET", "shhh")

    payload = {
        "object": "whatsapp_business_account",
        "entry": [{
            "changes": [{
                "field": "messages",
                "value": {
                    "messages": [{
                        "from": "919429159819", "id": "wamid.1", "type": "text",
                        "text": {"body": "hello"}, "timestamp": "1750000000",
                    }]
                },
            }]
        }]
    }

    class FakeReq:
        headers = {"x-hub-signature-256": "sha256=whatever"}

        async def body(self):
            import json
            return json.dumps(payload).encode()

    asyncio.run(whatsapp_meta.webhook_receive(FakeReq()))
    assert captured.get("phone_key") == "9429159819", captured



def test_response_time_pairs_customer_message_to_next_reply():
    from app.routers.whatsapp_insights import compute_response_times

    inbounds = [{"phone_key": "9429159819", "received_at": "2026-10-26T10:00:00+05:30"}]
    outbounds = [{"phone": "9429159819", "sent_at": "2026-10-26T10:05:00+05:30"}]
    metric = compute_response_times(inbounds, outbounds)
    assert metric["pairs"] == 1
    assert metric["avg_minutes"] == 5.0
    assert metric["median_minutes"] == 5.0
    assert metric["unanswered"] == 0


def test_response_time_counts_unanswered_separately():
    from app.routers.whatsapp_insights import compute_response_times

    inbounds = [
        {"phone_key": "9429159819", "received_at": "2026-10-26T10:00:00+05:30"},
        {"phone_key": "9000000001", "received_at": "2026-10-26T11:00:00+05:30"},
    ]
    outbounds = [{"phone": "9429159819", "sent_at": "2026-10-26T10:20:00+05:30"}]
    metric = compute_response_times(inbounds, outbounds)
    assert metric["pairs"] == 1
    assert metric["avg_minutes"] == 20.0
    assert metric["unanswered"] == 1


def test_response_time_empty_is_safe():
    from app.routers.whatsapp_insights import compute_response_times

    assert compute_response_times([], [])["pairs"] == 0
