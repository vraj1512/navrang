"""Automation guards.

The matcher is simple. The danger is everything around it: a rule that answers an
opt-out, a rule that answers itself, or a rule that fires for every message that
arrives. Each of those is a real way to message a customer who did not ask, so
every one gets a test that asserts send() was never called.
"""

import os
from datetime import datetime, timedelta

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_automation_service import (
    COOLDOWN_HOURS,
    HOURLY_BUDGET,
    IST,
    budget_left,
    cooldown_active,
    match_rule,
    normalise,
    pick_rule,
    within_hours,
)


def rule(**over):
    base = {
        "id": "r1",
        "name": "Rate list",
        "keywords": ["rate", "ભાવ"],
        "match_type": "contains",
        "reply_text": "Today's rate: ...",
        "enabled": True,
        "priority": 100,
    }
    base.update(over)
    return base


# ── matching ────────────────────────────────────────────────────────────────

def test_contains_matches_inside_a_sentence():
    assert match_rule(rule(), "what is today's RATE?") is True


def test_exact_does_not_match_a_sentence():
    assert match_rule(rule(match_type="exact"), "what is the rate") is False
    assert match_rule(rule(match_type="exact"), "rate") is True


def test_starts_with_matches_the_opening_word():
    assert match_rule(rule(match_type="starts_with"), "rate today?") is True
    assert match_rule(rule(match_type="starts_with"), "today rate") is False


def test_gujarati_keywords_match():
    assert match_rule(rule(), "આજનો ભાવ શું છે") is True


def test_rule_without_keywords_never_matches():
    """A blank keyword list must not mean 'everything'. That is the single most
    dangerous possible default for an auto-reply."""
    assert match_rule(rule(keywords=[]), "anything at all") is False
    assert match_rule(rule(keywords=["   "]), "anything at all") is False


def test_empty_inbound_text_never_matches():
    assert match_rule(rule(), "") is False


def test_normalise_collapses_whitespace_and_case():
    assert normalise("  Hello   WORLD \n") == "hello world"


# ── priority and ordering ───────────────────────────────────────────────────

def test_lower_priority_number_wins():
    rules = [rule(id="b", name="B", priority=50, keywords=["rate"]),
             rule(id="a", name="A", priority=10, keywords=["rate"])]
    assert pick_rule(rules, "rate?")["name"] == "A"


def test_disabled_rules_are_skipped():
    rules = [rule(name="off", enabled=False, priority=1)]
    assert pick_rule(rules, "rate?") is None


def test_no_match_returns_none():
    assert pick_rule([rule()], "completely unrelated") is None


# ── business hours ──────────────────────────────────────────────────────────

def test_no_hours_means_always():
    assert within_hours(rule(), datetime(2026, 10, 24, 3, 0, tzinfo=IST)) is True


def test_daytime_window():
    r = rule(active_from="10:00", active_to="18:00")
    assert within_hours(r, datetime(2026, 10, 24, 12, 0, tzinfo=IST)) is True
    assert within_hours(r, datetime(2026, 10, 24, 21, 0, tzinfo=IST)) is False


def test_overnight_window_spans_midnight():
    r = rule(active_from="21:00", active_to="09:00")
    assert within_hours(r, datetime(2026, 10, 24, 23, 0, tzinfo=IST)) is True
    assert within_hours(r, datetime(2026, 10, 24, 6, 0, tzinfo=IST)) is True
    assert within_hours(r, datetime(2026, 10, 24, 12, 0, tzinfo=IST)) is False


def test_unreadable_hours_do_not_silently_never_fire():
    """Treating a typo as 'never' would make the rule look broken with no clue."""
    assert within_hours(rule(active_from="oops", active_to="18:00")) is True


def test_rule_outside_hours_is_skipped_by_pick():
    rules = [rule(active_from="10:00", active_to="11:00")]
    assert pick_rule(rules, "rate?", datetime(2026, 10, 24, 23, 0, tzinfo=IST)) is None


# ── cooldown and budget ─────────────────────────────────────────────────────

def test_no_previous_reply_means_no_cooldown():
    assert cooldown_active(None) is False


def test_recent_reply_blocks_another():
    recent = (datetime.now(IST) - timedelta(hours=1)).isoformat()
    assert cooldown_active(recent) is True


def test_old_reply_does_not_block():
    old = (datetime.now(IST) - timedelta(hours=COOLDOWN_HOURS + 1)).isoformat()
    assert cooldown_active(old) is False


def test_garbage_timestamp_does_not_block_forever():
    assert cooldown_active("not a date") is False


def test_budget_decreases_and_floors_at_zero():
    assert budget_left(0) == HOURLY_BUDGET
    assert budget_left(HOURLY_BUDGET) == 0
    assert budget_left(HOURLY_BUDGET + 10) == 0


# ── runner: send() must not be called when a guard blocks ───────────────────

class FakeCursor:
    def __init__(self, rows):
        self._rows = rows

    def __aiter__(self):
        async def gen():
            for row in self._rows:
                yield row
        return gen()


class FakeCollection:
    def __init__(self, rows=None, one=None, count=0):
        self.rows = rows or []
        self.one = one
        self.count = count
        self.inserted = []

    async def find_one(self, *a, **k):
        return self.one

    def find(self, *a, **k):
        return FakeCursor(self.rows)

    async def count_documents(self, *a, **k):
        return self.count

    async def insert_one(self, doc):
        self.inserted.append(doc)

    async def update_one(self, *a, **k):
        return None


def run_runner(monkeypatch, collections, text="rate?", phone="9429159819"):
    import asyncio
    from app.services import whatsapp_automation_runner as runner

    sent = []

    async def fake_send(payload, **kw):
        sent.append(payload)
        return {"message_id": "wamid.test"}

    class FakeDb:
        pass

    db = FakeDb()
    for name, collection in collections.items():
        setattr(db, name, collection)

    class FakeDatabase:
        pass

    fake_database = FakeDatabase()
    fake_database.db = db

    monkeypatch.setattr(runner, "database", fake_database)
    monkeypatch.setattr(runner, "send", fake_send)
    monkeypatch.setattr(runner, "meta_configured", lambda: True)

    result = asyncio.run(runner.maybe_auto_reply(phone, text))
    return result, sent


def test_runner_sends_when_everything_allows(monkeypatch):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections)
    assert result is not None
    assert len(sent) == 1


def test_runner_never_answers_a_stop_message(monkeypatch):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule(keywords=["stop", "rate"])]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections, text="stop")
    assert result is None
    assert sent == []


def test_runner_never_messages_someone_who_opted_out(monkeypatch):
    collections = {
        "whatsapp_optouts": FakeCollection(one={"phone": "9429159819"}),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections)
    assert result is None
    assert sent == []


def test_runner_respects_the_cooldown(monkeypatch):
    recent = (datetime.now(IST) - timedelta(minutes=30)).isoformat()
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": recent}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections)
    assert result is None
    assert sent == []


def test_runner_stops_at_the_hourly_budget(monkeypatch):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=HOURLY_BUDGET),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections)
    assert result is None
    assert sent == []


def test_runner_does_nothing_when_no_rule_matches(monkeypatch):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
    }
    result, sent = run_runner(monkeypatch, collections, text="good morning")
    assert result is None
    assert sent == []


def test_runner_swallows_errors_so_the_webhook_survives(monkeypatch):
    """Meta retries a failing webhook for seven days. A broken rule must not
    turn into a week of retries."""
    import asyncio
    from app.services import whatsapp_automation_runner as runner

    class Exploding:
        async def find_one(self, *a, **k):
            raise RuntimeError("database on fire")

    class FakeDb:
        whatsapp_optouts = Exploding()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(runner, "database", FakeDatabase)
    monkeypatch.setattr(runner, "meta_configured", lambda: True)
    assert asyncio.run(runner.maybe_auto_reply("9429159819", "rate?")) is None


def test_stop_detection_covers_hindi_and_gujarati():
    from app.services.whatsapp_automation_runner import is_stop_message

    assert is_stop_message("STOP") is True
    assert is_stop_message("બંધ કરો") is True
    assert is_stop_message("band karo") is True
    assert is_stop_message("what is the rate") is False
