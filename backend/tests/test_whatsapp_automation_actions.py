"""Automation action steps: a rule can do more than reply.

wacrm parity lets an automation tag the contact, assign the conversation, call
a webhook, or reply. The reply must stay exactly what it always was, every old
rule must keep working untouched, and a broken side action must never take the
reply down with it. Those three promises are what these tests defend.
"""

import os
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_automation_service import (  # noqa: E402
    IST,
    MAX_TAGS,
    TAG_MAX_CHARS,
    merge_tag,
    normalise_actions,
    rule_actions,
)


def rule(**over):
    base = {
        "id": "r1",
        "name": "Rate list",
        "keywords": ["rate"],
        "match_type": "contains",
        "reply_text": "",
        "actions": [],
        "enabled": True,
        "priority": 100,
    }
    base.update(over)
    return base


# ── validation: pure ────────────────────────────────────────────────────────

def test_back_compat_reply_text_becomes_a_single_reply_action():
    """An old rule carries only reply_text. It must run as one reply with no
    migration and no edit."""
    actions = rule_actions(rule(reply_text="Today's rate: ..."))
    assert actions == [{"type": "reply", "text": "Today's rate: ..."}]


def test_a_rule_with_neither_actions_nor_reply_runs_nothing():
    assert rule_actions(rule(reply_text="   ")) == []


def test_actions_win_over_stale_reply_text():
    actions = rule_actions(rule(reply_text="old", actions=[{"type": "tag_contact", "tag": "VIP"}]))
    assert actions == [{"type": "tag_contact", "tag": "VIP"}]


def test_unknown_action_type_is_rejected():
    with pytest.raises(ValueError):
        normalise_actions([{"type": "sms", "text": "hi"}])


def test_reply_action_without_text_is_rejected():
    with pytest.raises(ValueError):
        normalise_actions([{"type": "reply", "text": "   "}])


def test_two_reply_actions_are_rejected():
    with pytest.raises(ValueError):
        normalise_actions([
            {"type": "reply", "text": "one"},
            {"type": "reply", "text": "two"},
        ])


def test_webhook_must_be_https():
    with pytest.raises(ValueError):
        normalise_actions([{"type": "webhook", "url": "http://example.com/hook"}])
    with pytest.raises(ValueError):
        normalise_actions([{"type": "webhook", "url": "example.com/hook"}])
    assert normalise_actions([{"type": "webhook", "url": "https://example.com/hook"}]) == [
        {"type": "webhook", "url": "https://example.com/hook"}
    ]


def test_tag_longer_than_the_cap_is_rejected():
    with pytest.raises(ValueError):
        normalise_actions([{"type": "tag_contact", "tag": "x" * (TAG_MAX_CHARS + 1)}])


def test_tag_action_without_a_name_is_rejected():
    with pytest.raises(ValueError):
        normalise_actions([{"type": "tag_contact", "tag": ""}])


def test_actions_keep_their_order():
    actions = normalise_actions([
        {"type": "tag_contact", "tag": "Lead"},
        {"type": "reply", "text": "Hi"},
        {"type": "webhook", "url": "https://example.com/hook"},
    ])
    assert [a["type"] for a in actions] == ["tag_contact", "reply", "webhook"]


def test_merge_tag_dedupes_case_insensitively_and_caps_the_list():
    assert merge_tag(["VIP"], "vip") == ["VIP"]
    assert merge_tag(["VIP"], "Lead") == ["VIP", "Lead"]
    full = [f"tag{i}" for i in range(MAX_TAGS)]
    assert len(merge_tag(full, "overflow")) == MAX_TAGS


# ── validation: the router, which needs the users collection ────────────────

class _OneResult:
    def __init__(self, value):
        self.value = value

    async def find_one(self, *a, **k):
        return self.value


def _validate_with_users(spec, user=None):
    import asyncio
    from app.routers import whatsapp_automations as router

    db = type("FakeDb", (), {"users": _OneResult(user)})()
    fake_database = type("FakeDatabase", (), {"db": db})()
    original = router.database
    router.database = fake_database
    try:
        return asyncio.run(router._validate(spec))
    finally:
        router.database = original


def test_unknown_assignee_is_rejected_at_save_time():
    from app.routers.whatsapp_automations import AutomationSpec

    spec = AutomationSpec(
        name="Lead", keywords=["rate"],
        actions=[{"type": "assign", "assignee": "ghost"}],
    )
    with pytest.raises(HTTPException) as exc:
        _validate_with_users(spec, user=None)
    assert exc.value.status_code == 400


def test_a_known_assignee_is_accepted_and_reply_text_is_mirrored():
    from app.routers.whatsapp_automations import AutomationSpec

    spec = AutomationSpec(
        name="Lead", keywords=["rate"],
        actions=[
            {"type": "assign", "assignee": "priya"},
            {"type": "reply", "text": "On it."},
        ],
    )
    payload = _validate_with_users(spec, user={"username": "priya"})
    assert payload["actions"][0] == {"type": "assign", "assignee": "priya"}
    assert payload["reply_text"] == "On it."


def test_no_actions_and_no_reply_text_is_rejected():
    from app.routers.whatsapp_automations import AutomationSpec

    spec = AutomationSpec(name="Empty", keywords=["rate"])
    with pytest.raises(HTTPException) as exc:
        _validate_with_users(spec)
    assert exc.value.status_code == 400


# ── runner: the actions actually run, in order, with one send ───────────────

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
        self.updated = []
        self.deleted = []
        self.name = ""

    async def find_one(self, *a, **k):
        return self.one

    def find(self, *a, **k):
        return FakeCursor(self.rows)

    async def count_documents(self, *a, **k):
        return self.count

    async def insert_one(self, doc):
        self.inserted.append(doc)

    async def update_one(self, filt, update, **k):
        self.updated.append((filt, update))
        return None

    async def delete_one(self, filt, **k):
        self.deleted.append(filt)
        return None


def base_collections(**over):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_automations": FakeCollection(rows=[rule()]),
        "whatsapp_messages": FakeCollection(),
        "whatsapp_contact_meta": FakeCollection(one=None),
        "whatsapp_conversation_meta": FakeCollection(one=None),
    }
    collections.update(over)
    return collections


def run_runner(monkeypatch, collections, order=None, text="rate?", phone="9429159819"):
    import asyncio
    from app.services import whatsapp_automation_runner as runner

    order = order if order is not None else []
    sent = []

    async def fake_send(payload, **kw):
        sent.append(payload)
        order.append(("send", payload["text"]["body"]))
        return {"message_id": "wamid.test"}

    db = type("FakeDb", (), {})()
    for name, collection in collections.items():
        setattr(db, name, collection)
        collection.name = name
    fake_database = type("FakeDatabase", (), {"db": db})()

    monkeypatch.setattr(runner, "database", fake_database)
    monkeypatch.setattr(runner, "send", fake_send)
    monkeypatch.setattr(runner, "meta_configured", lambda: True)

    result = asyncio.run(runner.maybe_auto_reply(phone, text))
    return result, sent


def test_tag_then_reply_runs_in_order_with_one_send(monkeypatch):
    order = []

    class Tagging(FakeCollection):
        async def update_one(self, filt, update, **k):
            order.append(("update", self.name))
            return await super().update_one(filt, update, **k)

    collections = base_collections(
        whatsapp_automations=FakeCollection(rows=[
            rule(reply_text="", actions=[
                {"type": "tag_contact", "tag": "VIP"},
                {"type": "reply", "text": "Welcome."},
            ])
        ]),
        whatsapp_contact_meta=Tagging(one={"phone": "9429159819", "tags": ["Lead"]}),
    )
    result, sent = run_runner(monkeypatch, collections, order=order)

    assert result is not None
    assert len(sent) == 1
    assert sent[0]["text"]["body"] == "Welcome."
    assert order == [("update", "whatsapp_contact_meta"), ("send", "Welcome.")]

    _, update = collections["whatsapp_contact_meta"].updated[0]
    assert update["$set"]["tags"] == ["Lead", "VIP"]
    assert len(collections["whatsapp_automation_log"].inserted) == 1


def test_assign_action_writes_the_conversation_meta(monkeypatch):
    collections = base_collections(
        whatsapp_automations=FakeCollection(rows=[
            rule(actions=[{"type": "assign", "assignee": "priya"}])
        ]),
    )
    result, sent = run_runner(monkeypatch, collections)

    assert sent == []
    assert result is not None
    filt, update = collections["whatsapp_conversation_meta"].updated[0]
    assert filt == {"phone": "9429159819"}
    assert update["$set"]["assigned_to"] == "priya"
    assert update["$setOnInsert"]["status"] == "open"


def test_a_broken_webhook_does_not_stop_the_reply(monkeypatch):
    from app.services import whatsapp_automation_runner as runner

    async def exploding_webhook(url, payload):
        raise RuntimeError("endpoint on fire")

    monkeypatch.setattr(runner, "_deliver_webhook", exploding_webhook)

    collections = base_collections(
        whatsapp_automations=FakeCollection(rows=[
            rule(actions=[
                {"type": "reply", "text": "Welcome."},
                {"type": "webhook", "url": "https://example.com/hook"},
            ])
        ]),
    )
    result, sent = run_runner(monkeypatch, collections)

    assert result is not None
    assert len(sent) == 1
    assert sent[0]["text"]["body"] == "Welcome."


def test_the_webhook_fires_after_the_reply_with_the_agreed_payload(monkeypatch):
    from app.services import whatsapp_automation_runner as runner

    order = []
    calls = []

    async def recording_webhook(url, payload):
        order.append(("webhook", url))
        calls.append(payload)

    monkeypatch.setattr(runner, "_deliver_webhook", recording_webhook)

    collections = base_collections(
        whatsapp_automations=FakeCollection(rows=[
            rule(actions=[
                {"type": "webhook", "url": "https://example.com/hook"},
                {"type": "reply", "text": "Welcome."},
            ])
        ]),
    )
    result, sent = run_runner(monkeypatch, collections, order=order)

    assert len(sent) == 1
    assert order == [("send", "Welcome."), ("webhook", "https://example.com/hook")]
    payload = calls[0]
    assert payload["phone"] == "9429159819"
    assert payload["text"] == "rate?"
    assert payload["rule_id"] == "r1"
    assert payload["rule_name"] == "Rate list"
    assert "at" in payload


def test_a_side_action_failure_is_swallowed_and_the_reply_still_goes(monkeypatch):
    collections = base_collections(
        whatsapp_automations=FakeCollection(rows=[
            rule(actions=[
                {"type": "tag_contact", "tag": "VIP"},
                {"type": "reply", "text": "Welcome."},
            ])
        ]),
        whatsapp_contact_meta=_Exploding(),
    )
    result, sent = run_runner(monkeypatch, collections)
    assert len(sent) == 1


class _Exploding(FakeCollection):
    async def find_one(self, *a, **k):
        raise RuntimeError("contact meta on fire")

    async def update_one(self, *a, **k):
        raise RuntimeError("contact meta on fire")


def test_a_rule_with_only_side_actions_still_runs_under_the_guards(monkeypatch):
    recent = (datetime.now(IST) - timedelta(minutes=30)).isoformat()
    collections = base_collections(
        whatsapp_conversations=FakeCollection(one={"last_auto_reply_at": recent}),
        whatsapp_automations=FakeCollection(rows=[
            rule(actions=[{"type": "tag_contact", "tag": "VIP"}])
        ]),
    )
    result, sent = run_runner(monkeypatch, collections)
    assert result is None
    assert sent == []
    assert collections["whatsapp_contact_meta"].updated == []


# ── the test endpoint mirrors the actions ───────────────────────────────────

def test_test_endpoint_echoes_the_actions(monkeypatch):
    import asyncio
    from app.routers import whatsapp_automations as router
    from app.routers.whatsapp_automations import TestSpec

    stored = rule(reply_text="", actions=[
        {"type": "tag_contact", "tag": "VIP"},
        {"type": "reply", "text": "Today's rate: ..."},
    ])
    db = type("FakeDb", (), {"whatsapp_automations": FakeCollection(rows=[stored])})()
    fake_database = type("FakeDatabase", (), {"db": db})()
    monkeypatch.setattr(router, "database", fake_database)

    out = asyncio.run(router.test_automation(TestSpec(text="rate?"), {"username": "x"}))
    assert out["matched"] is True
    assert [a["type"] for a in out["actions"]] == ["tag_contact", "reply"]
    assert out["actions"][1]["text"] == "Today's rate: ..."
