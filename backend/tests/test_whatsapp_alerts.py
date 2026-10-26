"""Alerts / needs-attention center: what gets raised, what stays quiet.

The card promises two things that are easy to get wrong. It must only raise an
alert that is real (a chat we already answered is not "needs reply", a failure
older than a day is not news, someone who opted out is never chased), and a
single broken store must not take the other three sections down with it. Both
are pinned here with a small in-process Mongo stand-in, so no live database is
needed and a failing read can be simulated on purpose.
"""

import asyncio
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers import whatsapp_alerts as alerts

NOW = datetime.now(timezone.utc)


def minutes_ago(minutes):
    return (NOW - timedelta(minutes=minutes)).isoformat()


def hours_ago(hours):
    return (NOW - timedelta(hours=hours)).isoformat()


# ── an in-process Mongo stand-in ────────────────────────────────────────────


def _matches(doc, query):
    """Equality-only matching: every query the alerts router issues is flat."""
    for key, condition in (query or {}).items():
        if isinstance(condition, dict):
            return False  # the router never uses operators; a dict means a bug
        if doc.get(key) != condition:
            return False
    return True


class FakeCursor:
    def __init__(self, docs):
        self._docs = [dict(d) for d in docs]

    def sort(self, key, direction=1):
        # String compare is enough: the fixtures use ISO timestamps with one
        # timezone, and the router re-sorts its final rows in Python anyway.
        self._docs.sort(
            key=lambda d: str(d.get(key) or ""),
            reverse=(direction == -1),
        )
        return self

    def limit(self, count):
        self._docs = self._docs[:count]
        return self

    def __aiter__(self):
        async def gen():
            for doc in self._docs:
                yield dict(doc)
        return gen()


class FakeCollection:
    """The couple of Motor calls the alerts router makes, and no more."""

    def __init__(self, docs=None, raises=False):
        self.docs = [dict(d) for d in (docs or [])]
        self.raises = raises

    def find(self, query=None, projection=None):  # noqa: ARG002 - projection ignored
        if self.raises:
            raise RuntimeError("collection unavailable")
        return FakeCursor([d for d in self.docs if _matches(d, query or {})])


def base_collections(**over):
    collections = {
        "whatsapp_events": FakeCollection(),
        "whatsapp_messages": FakeCollection(),
        "whatsapp_optouts": FakeCollection(),
        "whatsapp_conversation_meta": FakeCollection(),
        "whatsapp_conversations": FakeCollection(),
        "whatsapp_campaign_recipients": FakeCollection(),
    }
    collections.update(over)
    return collections


def wire(monkeypatch, collections):
    db = SimpleNamespace()
    for name, collection in collections.items():
        setattr(db, name, collection)
    monkeypatch.setattr(alerts, "database", SimpleNamespace(db=db))
    return db


def run_alerts(monkeypatch, collections):
    """Same shape the HTTP route returns, without going through FastAPI."""
    wire(monkeypatch, collections)
    return asyncio.run(
        alerts.whatsapp_alerts(current_user={"username": "tester"})
    )


def inbound(phone, at, name=""):
    return {
        "kind": "inbound",
        "phone": phone,
        "phone_key": phone,
        "received_at": at,
        "profile_name": name,
    }


def outbound_message(phone, at, status="sent"):
    return {"phone": phone, "direction": "out", "status": status, "sent_at": at}


# ── empty database ───────────────────────────────────────────────────────────


def test_empty_database_returns_empty_lists_and_the_promise_shape(monkeypatch):
    result = run_alerts(monkeypatch, base_collections())
    assert result["needs_reply"] == []
    assert result["opt_outs"] == []
    assert result["failed_24h"] == []
    assert result["quota_low"] is False
    assert set(result) == {"needs_reply", "opt_outs", "failed_24h", "quota_low", "generated_at"}
    assert result["generated_at"]


def test_endpoint_answers_200_on_an_empty_database(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    wire(monkeypatch, base_collections())
    app = FastAPI()
    app.include_router(alerts.router)
    app.dependency_overrides[alerts.require_billing_view] = lambda: {"username": "tester"}

    response = TestClient(app).get("/whatsapp/alerts")
    assert response.status_code == 200
    body = response.json()
    assert body["needs_reply"] == []
    assert body["opt_outs"] == []
    assert body["failed_24h"] == []
    assert body["quota_low"] is False


# ── needs reply ──────────────────────────────────────────────────────────────


def test_needs_reply_picks_last_inbound_newest_first(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([
            inbound("9429159819", minutes_ago(30), "Meera"),
            inbound("9123456789", minutes_ago(5), "Kiran"),
            inbound("9876500000", minutes_ago(90)),
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["needs_reply"]
    assert [row["phone"] for row in rows] == ["9123456789", "9429159819", "9876500000"]
    assert rows[1]["name"] == "Meera"
    assert rows[2]["name"] == "9876500000"  # no WhatsApp name, so the number
    assert all(row["unread"] >= 1 for row in rows)


def test_needs_reply_excludes_a_conversation_we_already_answered(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([inbound("9429159819", minutes_ago(60), "Meera")]),
        whatsapp_messages=FakeCollection([
            outbound_message("9429159819", minutes_ago(10)),
        ]),
        # Read after both messages: our reply came last and the badge is clear,
        # so nothing is waiting. (Without the read marker the inbox, and this
        # card with it, still counts the inbound as unread, which is why the
        # row would otherwise stay.)
        whatsapp_conversations=FakeCollection([
            {"phone": "9429159819", "last_read_at": minutes_ago(5)},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    assert result["needs_reply"] == []


def test_an_unread_inbound_keeps_the_row_even_after_our_reply(monkeypatch):
    """The card mirrors the inbox: unread means unread until someone reads it."""
    collections = base_collections(
        whatsapp_events=FakeCollection([inbound("9429159819", minutes_ago(60), "Meera")]),
        whatsapp_messages=FakeCollection([
            outbound_message("9429159819", minutes_ago(10)),
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["needs_reply"]
    assert len(rows) == 1
    assert rows[0]["unread"] == 1


def test_a_newer_inbound_after_our_reply_still_needs_reply(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([inbound("9429159819", minutes_ago(5), "Meera")]),
        whatsapp_messages=FakeCollection([
            outbound_message("9429159819", minutes_ago(30)),
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    assert [row["phone"] for row in result["needs_reply"]] == ["9429159819"]


def test_unread_badge_counts_only_after_the_last_read(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([
            inbound("9429159819", minutes_ago(120), "Meera"),
            inbound("9429159819", minutes_ago(60), "Meera"),
            inbound("9429159819", minutes_ago(30), "Meera"),
        ]),
        whatsapp_messages=FakeCollection([
            outbound_message("9429159819", minutes_ago(10)),
        ]),
        whatsapp_conversations=FakeCollection([
            {"phone": "9429159819", "last_read_at": minutes_ago(90)},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["needs_reply"]
    # Our reply came after their last message, so the thread is not "waiting",
    # yet two inbound messages landed after the read marker and still nag.
    assert len(rows) == 1
    assert rows[0]["unread"] == 2


def test_needs_reply_excludes_opted_out_and_closed(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([
            inbound("9429159819", minutes_ago(10), "Meera"),
            inbound("9123456789", minutes_ago(20), "Kiran"),
            inbound("9876500000", minutes_ago(30), "Nisha"),
        ]),
        whatsapp_optouts=FakeCollection([
            {"phone": "9429159819", "reason": "stop", "created_at": minutes_ago(5)},
        ]),
        whatsapp_conversation_meta=FakeCollection([
            {"phone": "9123456789", "status": "closed"},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    assert [row["phone"] for row in result["needs_reply"]] == ["9876500000"]


def test_needs_reply_also_honours_the_legacy_closed_status(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([inbound("9429159819", minutes_ago(10), "Meera")]),
        whatsapp_conversations=FakeCollection([
            {"phone": "9429159819", "status": "closed"},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    assert result["needs_reply"] == []


def test_needs_reply_is_capped_at_twenty(monkeypatch):
    events = [
        inbound(f"900000{index:04d}", minutes_ago(index + 1), f"Person {index}")
        for index in range(25)
    ]
    result = run_alerts(monkeypatch, base_collections(
        whatsapp_events=FakeCollection(events),
    ))
    rows = result["needs_reply"]
    assert len(rows) == 20
    # Newest first: the most recent arrival leads and the older five are cut.
    assert rows[0]["phone"] == "9000000000"
    assert rows[-1]["phone"] == "9000000019"


# ── opt outs ─────────────────────────────────────────────────────────────────


def test_opt_outs_are_newest_first_and_named(monkeypatch):
    collections = base_collections(
        whatsapp_optouts=FakeCollection([
            {"phone": "9429159819", "reason": "stop", "created_at": minutes_ago(90)},
            {"phone": "9123456789", "reason": "not interested", "created_at": minutes_ago(10)},
        ]),
        whatsapp_events=FakeCollection([
            inbound("9123456789", minutes_ago(200), "Kiran"),
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["opt_outs"]
    assert [row["phone"] for row in rows] == ["9123456789", "9429159819"]
    assert rows[0]["name"] == "Kiran"
    assert rows[0]["reason"] == "not interested"
    assert rows[1]["name"] == "9429159819"
    assert rows[0]["at"] == minutes_ago(10)


def test_opt_outs_are_capped_at_twenty(monkeypatch):
    docs = [
        {"phone": f"900000{index:04d}", "reason": "stop", "created_at": minutes_ago(index + 1)}
        for index in range(25)
    ]
    result = run_alerts(monkeypatch, base_collections(
        whatsapp_optouts=FakeCollection(docs),
    ))
    assert len(result["opt_outs"]) == 20
    assert result["opt_outs"][0]["phone"] == "9000000000"


# ── failed sends ─────────────────────────────────────────────────────────────


def test_failed_window_excludes_anything_older_than_a_day(monkeypatch):
    collections = base_collections(
        whatsapp_messages=FakeCollection([
            {"phone": "9429159819", "direction": "out", "status": "failed",
             "sent_at": hours_ago(30), "error": "too old"},
            {"phone": "9123456789", "direction": "out", "status": "failed",
             "sent_at": hours_ago(2), "error": "re-engagement required"},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["failed_24h"]
    assert [row["phone"] for row in rows] == ["9123456789"]
    assert rows[0]["error"] == "re-engagement required"


def test_failed_reads_delivery_events_when_no_messages_carry_them(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([
            {"kind": "status", "phone": "9429159819", "status": "failed",
             "received_at": hours_ago(1), "error_title": "Message failed"},
            {"kind": "inbound", "phone": "9123456789", "status": "failed",
             "received_at": hours_ago(1)},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    rows = result["failed_24h"]
    # The inbound row is not a failed send, exactly as the insights funnel
    # treats it, so only the status event survives.
    assert [row["phone"] for row in rows] == ["9429159819"]
    assert rows[0]["error"] == "Message failed"


def test_failed_is_capped_at_twenty_newest_first(monkeypatch):
    docs = [
        {"phone": f"900000{index:04d}", "direction": "out", "status": "failed",
         "sent_at": minutes_ago(index + 1), "error": "boom"}
        for index in range(25)
    ]
    result = run_alerts(monkeypatch, base_collections(
        whatsapp_messages=FakeCollection(docs),
    ))
    rows = result["failed_24h"]
    assert len(rows) == 20
    assert rows[0]["phone"] == "9000000000"


# ── tolerance ────────────────────────────────────────────────────────────────


def test_one_raising_collection_still_returns_the_rest(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection(raises=True),
        whatsapp_messages=FakeCollection([
            {"phone": "9123456789", "direction": "out", "status": "failed",
             "sent_at": minutes_ago(15), "error": "re-engagement required"},
        ]),
        whatsapp_optouts=FakeCollection([
            {"phone": "9429159819", "reason": "stop", "created_at": minutes_ago(20)},
        ]),
    )
    result = run_alerts(monkeypatch, collections)
    assert result["needs_reply"] == []
    assert [row["phone"] for row in result["failed_24h"]] == ["9123456789"]
    assert [row["phone"] for row in result["opt_outs"]] == ["9429159819"]
    assert result["quota_low"] is False


def test_a_raising_optout_read_leaves_needs_reply_standing(monkeypatch):
    collections = base_collections(
        whatsapp_events=FakeCollection([inbound("9429159819", minutes_ago(10), "Meera")]),
        whatsapp_optouts=FakeCollection(raises=True),
    )
    result = run_alerts(monkeypatch, collections)
    assert [row["phone"] for row in result["needs_reply"]] == ["9429159819"]
    assert result["opt_outs"] == []


# ── quota ────────────────────────────────────────────────────────────────────


def test_quota_low_is_false_when_meta_is_not_configured(monkeypatch):
    """Without credentials there is no readable ceiling, so no claim is made."""
    monkeypatch.setattr(alerts, "meta_configured", lambda: False)
    result = run_alerts(monkeypatch, base_collections())
    assert result["quota_low"] is False


def test_quota_low_is_true_when_remaining_drops_below_the_threshold(monkeypatch):
    async def fake_used(hours):
        assert hours == alerts.QUOTA_WINDOW_HOURS
        return 1900

    async def fake_limits():
        return {"daily_cap": 2000, "messaging_limit_tier": "TIER_2K"}

    monkeypatch.setattr(alerts, "meta_configured", lambda: True)
    monkeypatch.setattr(alerts, "unique_recipients_since", fake_used)
    monkeypatch.setattr(alerts, "fetch_messaging_limits", fake_limits)
    assert asyncio.run(alerts.compute_quota_low()) is True


def test_quota_low_is_false_when_there_is_room_or_the_tier_is_unknown(monkeypatch):
    async def plenty_used(hours):
        return 100

    async def published_limits():
        return {"daily_cap": 2000}

    monkeypatch.setattr(alerts, "meta_configured", lambda: True)
    monkeypatch.setattr(alerts, "unique_recipients_since", plenty_used)
    monkeypatch.setattr(alerts, "fetch_messaging_limits", published_limits)
    assert asyncio.run(alerts.compute_quota_low()) is False

    async def no_tier():
        return {"daily_cap": None}

    monkeypatch.setattr(alerts, "fetch_messaging_limits", no_tier)
    assert asyncio.run(alerts.compute_quota_low()) is False


def test_quota_low_is_false_when_the_lookup_fails(monkeypatch):
    async def broken_limits():
        raise RuntimeError("meta down")

    monkeypatch.setattr(alerts, "meta_configured", lambda: True)
    monkeypatch.setattr(
        alerts, "unique_recipients_since", lambda hours: _async_value(50)
    )
    monkeypatch.setattr(alerts, "fetch_messaging_limits", broken_limits)
    assert asyncio.run(alerts.compute_quota_low()) is False


async def _async_value(value):
    return value
