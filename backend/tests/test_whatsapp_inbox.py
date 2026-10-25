"""The 24-hour customer service window and thread merging.

This is the rule the whole inbox depends on. Meta refuses a free-form message
outside the window and returns an error that looks like a bug, so if the window
is computed wrong the app appears broken at exactly the moment someone is
trying to answer a customer.

The boundary is tested with a fixed clock so it never becomes a flaky test.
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

from app.services.whatsapp_inbox_service import (
    WINDOW_HOURS,
    build_thread,
    parse_timestamp,
    preview_text,
    shape_conversation,
    thread_key,
    window_state,
)

NOW = datetime(2026, 10, 24, 12, 0, tzinfo=timezone.utc)


def hours_ago(hours):
    return (NOW - timedelta(hours=hours)).isoformat()


# ── the window ───────────────────────────────────────────────────────────────

def test_reply_allowed_just_after_they_wrote():
    state = window_state(hours_ago(1), NOW)
    assert state["open"] is True
    assert state["minutes_left"] == pytest.approx(23 * 60, abs=1)


def test_window_is_still_open_at_23_hours():
    assert window_state(hours_ago(23), NOW)["open"] is True


def test_window_closes_just_past_24_hours():
    state = window_state(hours_ago(24.5), NOW)
    assert state["open"] is False
    assert "template" in state["reason"].lower()


def test_exactly_24_hours_old_is_closed():
    state = window_state(hours_ago(WINDOW_HOURS), NOW)
    assert state["open"] is False


def test_never_messaged_means_only_a_template_can_start_it():
    state = window_state(None, NOW)
    assert state["open"] is False
    assert "never messaged" in state["reason"].lower()


def test_minutes_left_counts_down():
    state = window_state(hours_ago(23.5), NOW)
    assert state["minutes_left"] == pytest.approx(30, abs=1)


def test_window_handles_a_timezone_naive_timestamp():
    naive = (NOW - timedelta(hours=2)).replace(tzinfo=None).isoformat()
    assert window_state(naive, NOW)["open"] is True


def test_window_tolerates_the_trailing_z_shape():
    assert parse_timestamp("2026-10-24T10:00:00Z") is not None


def test_window_rejects_garbage_without_crashing():
    state = window_state("not a date", NOW)
    assert state["open"] is False


# ── previews and keys ────────────────────────────────────────────────────────

def test_preview_collapses_whitespace():
    assert preview_text("  hello\n\nthere  ") == "hello there"


def test_preview_truncates_with_an_ellipsis():
    out = preview_text("x" * 200, limit=20)
    assert len(out) == 20
    assert out.endswith("\u2026")


def test_thread_key_normalises_every_stored_shape():
    for raw in ("9429159819", "+919429159819", "919429159819", "09429159819"):
        assert thread_key(raw) == "9429159819"


# ── shaping ──────────────────────────────────────────────────────────────────

def test_conversation_row_carries_the_window():
    row = shape_conversation(
        phone="9429159819", last_text="Hi", last_at=hours_ago(1),
        wa_name="Ramesh", unread=2, meta={}, now=NOW,
    )
    assert row["can_reply"] is True
    assert row["unread"] == 2
    assert row["wa_name"] == "Ramesh"


def test_closed_conversation_is_still_returned_but_not_replyable():
    row = shape_conversation(
        phone="9429159819", last_text="Hi", last_at=hours_ago(30),
        wa_name="", unread=0, meta={}, now=NOW,
    )
    assert row["can_reply"] is False


# ── thread merging ───────────────────────────────────────────────────────────

def test_thread_merges_inbound_and_outbound_in_order():
    inbound = [
        {"text": "Do you have 22K?", "received_at": "2026-10-24T10:00:00+05:30"},
    ]
    outbound = [
        {"direction": "out", "kind": "message", "text": "Yes, come in",
         "sent_at": "2026-10-24T10:05:00+05:30"},
    ]
    built = build_thread(inbound, outbound)
    assert [m["direction"] for m in built["messages"]] == ["in", "out"]
    assert built["last_inbound_at"] == "2026-10-24T10:00:00+05:30"


def test_notes_appear_in_the_thread_but_are_marked():
    built = build_thread(
        [{"text": "Hi", "received_at": "2026-10-24T10:00:00+05:30"}],
        [{"direction": "note", "kind": "note", "text": "wants 22K chain",
          "created_at": "2026-10-24T10:01:00+05:30"}],
    )
    notes = [m for m in built["messages"] if m["kind"] == "note"]
    assert len(notes) == 1
    assert notes[0]["direction"] == "note"


def test_last_inbound_ignores_a_later_outbound():
    """The window is anchored on the customer's last message, not ours. Using
    our own reply would keep the window open forever."""
    built = build_thread(
        [{"text": "Hi", "received_at": "2026-10-24T10:00:00+05:30"}],
        [{"direction": "out", "text": "Hello", "sent_at": "2026-10-24T11:00:00+05:30"}],
    )
    assert built["last_inbound_at"] == "2026-10-24T10:00:00+05:30"


def test_bodyless_inbound_reads_as_what_it_was():
    """The two legacy anchors are a reaction and an image; '(no text)'
    described neither, so the label comes from message_type."""
    from app.services.whatsapp_inbox_service import message_type_label

    assert message_type_label("reaction") == "Reaction"
    assert message_type_label("image") == "Photo"
    assert message_type_label("document") == "Document"
    assert message_type_label(None) == "Message without text"
    assert message_type_label("unknown-kind") == "Message without text"


def test_conversation_preview_falls_back_to_the_media_label():
    row = shape_conversation(
        phone="9429159819", last_text=None, last_at="2026-10-24T10:00:00+05:30",
        wa_name="Vraj", unread=0, meta={}, now=NOW,
        last_message_type="reaction",
    )
    assert row["last_text"] == "Reaction"


def test_thread_rows_carry_message_type():
    built = build_thread(
        [{"text": None, "received_at": "2026-10-24T10:00:00+05:30",
          "message_id": "m1", "message_type": "image"}],
        [],
    )
    assert built["messages"][0]["message_type"] == "image"


def test_empty_thread_has_no_inbound():
    assert build_thread([], [])["last_inbound_at"] is None


# ── router guards ────────────────────────────────────────────────────────────

def test_reply_outside_the_window_is_refused(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    class FakeEvents:
        async def find_one(self, *a, **k):
            return {"received_at": (datetime.now(timezone.utc) - timedelta(hours=30)).isoformat()}

    class FakeOptouts:
        async def find_one(self, *a, **k):
            return None

    class FakeDb:
        whatsapp_events = FakeEvents()
        whatsapp_optouts = FakeOptouts()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(wbox, "database", FakeDatabase)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wbox.reply("9429159819", wbox.ReplySpec(text="hello"), {"username": "t"}))
    assert exc.value.status_code == 400
    assert "template" in str(exc.value.detail).lower()


def test_reply_to_an_opted_out_person_is_refused(monkeypatch):
    """Somebody who said stop does not get a friendly reply, however recent."""
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    class FakeOptouts:
        async def find_one(self, *a, **k):
            return {"phone": "9429159819", "reason": "stop"}

    class FakeEvents:
        async def find_one(self, *a, **k):
            return {"received_at": datetime.now(timezone.utc).isoformat()}

    class FakeDb:
        whatsapp_events = FakeEvents()
        whatsapp_optouts = FakeOptouts()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(wbox, "database", FakeDatabase)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wbox.reply("9429159819", wbox.ReplySpec(text="hello"), {"username": "t"}))
    assert exc.value.status_code == 400
    assert "opt-out" in str(exc.value.detail).lower()


def test_reply_rejects_a_junk_phone_before_anything_else(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    # The lane guard runs first, so satisfy it to test the phone check.
    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wbox.reply("123", wbox.ReplySpec(text="hi"), {"username": "t"}))
    assert exc.value.status_code == 400


def test_overlong_text_is_refused_before_meta(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wbox.reply("9429159819", wbox.ReplySpec(text="x" * 5000), {"username": "t"}))
    assert exc.value.status_code == 400
    assert "4096" in str(exc.value.detail)
