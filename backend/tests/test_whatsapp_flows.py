"""Guided menu flow guards.

A menu is the one automation that remembers state, and remembered state is where
conversations get stuck. Each guard gets a test, and the tests that matter most
assert that send() was never called: a stop message answered, a menu opened for
someone who opted out, or a flow that keeps talking into the void.

Matching is checked with real Gujarati strings because the shop's customers write
in Gujarati and Gujarati is where a careless normaliser would silently break.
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

from app.services.whatsapp_automation_service import HOURLY_BUDGET, IST
from app.services.whatsapp_flow_service import (
    MAX_OPTIONS,
    MIN_OPTIONS,
    find_flow_for_inbound,
    is_flow_active,
    option_for_reply,
    validate_flow,
)


def flow(**over):
    base = {
        "id": "f1",
        "name": "Main menu",
        "trigger_keywords": ["menu", "મેનૂ", "help"],
        "menu_text": "1 Rate, 2 Order status, 3 Talk to us",
        "options": [
            {"label": "1", "keywords": ["rate", "ભાવ"], "reply_text": "Today's rate: ..."},
            {"label": "2", "keywords": ["order", "ઓર્ડર"], "reply_text": "Your order is on the way."},
            {"label": "Talk", "keywords": ["talk", "વાત"], "reply_text": "A staff member will call you."},
        ],
        "fallback_reply": "Please reply 1, 2 or Talk.",
        "enabled": True,
        "priority": 100,
    }
    base.update(over)
    return base


def spec(**over):
    base = {
        "name": "Main menu",
        "trigger_keywords": ["menu"],
        "menu_text": "Pick one",
        "options": [
            {"label": "1", "reply_text": "Rate"},
            {"label": "2", "reply_text": "Order"},
        ],
    }
    base.update(over)
    return base


# ── validation ──────────────────────────────────────────────────────────────

def test_flow_without_trigger_keywords_is_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(trigger_keywords=[]))
    with pytest.raises(ValueError):
        validate_flow(spec(trigger_keywords=["   "]))


def test_empty_menu_text_is_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(menu_text="   "))


def test_too_few_options_is_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(options=[{"label": "1", "reply_text": "Rate"}]))


def test_too_many_options_is_rejected():
    many = [{"label": str(i), "reply_text": f"Reply {i}"} for i in range(MAX_OPTIONS + 1)]
    with pytest.raises(ValueError):
        validate_flow(spec(options=many))


def test_an_option_without_a_label_is_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(options=[{"label": "", "reply_text": "Rate"},
                                    {"label": "2", "reply_text": "Order"}]))


def test_an_option_without_reply_text_is_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(options=[{"label": "1", "reply_text": "  "},
                                    {"label": "2", "reply_text": "Order"}]))


def test_duplicate_labels_are_rejected_case_insensitively():
    with pytest.raises(ValueError):
        validate_flow(spec(options=[{"label": "Talk", "reply_text": "A"},
                                    {"label": "talk", "reply_text": "B"}]))


def test_bad_hours_are_rejected():
    with pytest.raises(ValueError):
        validate_flow(spec(hours_from="9am", hours_to="18:00"))
    with pytest.raises(ValueError):
        validate_flow(spec(hours_from="09:00", hours_to="25:99"))


def test_hours_must_be_set_as_a_pair():
    with pytest.raises(ValueError):
        validate_flow(spec(hours_from="09:00"))


def test_a_valid_flow_comes_back_clean():
    out = validate_flow(spec())
    assert out["trigger_keywords"] == ["menu"]
    assert len(out["options"]) == 2
    assert out["options"][0]["label"] == "1"
    assert out["enabled"] is True
    assert out["priority"] == 100


# ── matching ────────────────────────────────────────────────────────────────

def test_trigger_matches_inside_a_sentence():
    found, reason = find_flow_for_inbound([flow()], "please show the MENU")
    assert found is not None
    assert reason is None


def test_gujarati_trigger_matches():
    found, _ = find_flow_for_inbound([flow()], "મને મેનૂ બતાવો")
    assert found is not None


def test_no_trigger_returns_none_pair():
    assert find_flow_for_inbound([flow()], "good morning") == (None, None)


def test_option_matches_by_label():
    assert option_for_reply(flow(), "2")["label"] == "2"


def test_option_matches_by_keyword():
    assert option_for_reply(flow(), "what is the rate today")["label"] == "1"


def test_gujarati_option_keyword_matches():
    assert option_for_reply(flow(), "આજનો ભાવ શું છે")["label"] == "1"


def test_option_returns_none_when_nothing_matches():
    assert option_for_reply(flow(), "something else") is None


def test_lower_priority_number_wins_a_clash():
    flows = [flow(id="b", name="B", priority=50), flow(id="a", name="A", priority=10)]
    found, _ = find_flow_for_inbound(flows, "menu")
    assert found["name"] == "A"


def test_disabled_flow_is_skipped():
    assert find_flow_for_inbound([flow(enabled=False)], "menu")[0] is None


# ── business hours ──────────────────────────────────────────────────────────

def test_no_hours_means_always_active():
    assert is_flow_active(flow(), datetime(2026, 10, 24, 3, 0, tzinfo=IST)) is True


def test_daytime_window():
    f = flow(hours_from="10:00", hours_to="18:00")
    assert is_flow_active(f, datetime(2026, 10, 24, 12, 0, tzinfo=IST)) is True
    assert is_flow_active(f, datetime(2026, 10, 24, 21, 0, tzinfo=IST)) is False


def test_overnight_window_spans_midnight():
    f = flow(hours_from="21:00", hours_to="09:00")
    assert is_flow_active(f, datetime(2026, 10, 24, 23, 0, tzinfo=IST)) is True
    assert is_flow_active(f, datetime(2026, 10, 24, 6, 0, tzinfo=IST)) is True
    assert is_flow_active(f, datetime(2026, 10, 24, 12, 0, tzinfo=IST)) is False


def test_flow_outside_hours_is_not_found():
    f = flow(hours_from="10:00", hours_to="11:00")
    assert find_flow_for_inbound([f], "menu", datetime(2026, 10, 24, 23, 0, tzinfo=IST))[0] is None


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
        self.updated = []
        self.deleted = []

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


class Result:
    deleted_count = 1


def run_flow(monkeypatch, collections, text="menu", phone="9429159819"):
    import asyncio
    from app.services import whatsapp_flow_service as svc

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

    monkeypatch.setattr(svc, "database", fake_database)
    monkeypatch.setattr(svc, "send", fake_send)
    monkeypatch.setattr(svc, "meta_configured", lambda: True)

    result = asyncio.run(svc.maybe_flow_reply(phone, text))
    return result, sent


def base_collections(**over):
    collections = {
        "whatsapp_optouts": FakeCollection(one=None),
        "whatsapp_conversations": FakeCollection(one={"last_auto_reply_at": None}),
        "whatsapp_automation_log": FakeCollection(count=0),
        "whatsapp_flow_states": FakeCollection(one=None),
        "whatsapp_flows": FakeCollection(rows=[flow()]),
        "whatsapp_messages": FakeCollection(),
    }
    collections.update(over)
    return collections


def test_trigger_sends_the_menu_and_opens_a_state(monkeypatch):
    collections = base_collections()
    handled, sent = run_flow(monkeypatch, collections, text="menu")
    assert handled is True
    assert len(sent) == 1
    assert sent[0]["text"]["body"] == flow()["menu_text"]
    assert collections["whatsapp_flow_states"].updated, "the menu must open a state"
    assert collections["whatsapp_automation_log"].inserted[0]["kind"] == "flow"
    assert collections["whatsapp_messages"].inserted[0]["staff"] == "chatbot"


def test_mid_flow_option_sends_once_and_clears_the_state(monkeypatch):
    state = {
        "phone": "9429159819",
        "flow_id": "f1",
        "expires_at": (datetime.now(IST) + timedelta(minutes=10)).isoformat(),
    }
    collections = base_collections(
        whatsapp_flow_states=FakeCollection(one=state),
        whatsapp_flows=FakeCollection(one=flow()),
    )
    handled, sent = run_flow(monkeypatch, collections, text="2")
    assert handled is True
    assert len(sent) == 1
    assert sent[0]["text"]["body"] == "Your order is on the way."
    assert collections["whatsapp_flow_states"].deleted, "the state must be cleared"
    assert collections["whatsapp_automation_log"].inserted[0]["action"] == "option"


def test_mid_flow_fallback_sends_and_clears_the_state(monkeypatch):
    state = {
        "phone": "9429159819",
        "flow_id": "f1",
        "expires_at": (datetime.now(IST) + timedelta(minutes=10)).isoformat(),
    }
    collections = base_collections(
        whatsapp_flow_states=FakeCollection(one=state),
        whatsapp_flows=FakeCollection(one=flow()),
    )
    handled, sent = run_flow(monkeypatch, collections, text="blah blah")
    assert handled is True
    assert sent[0]["text"]["body"] == flow()["fallback_reply"]
    assert collections["whatsapp_flow_states"].deleted


def test_expired_state_is_ignored_and_a_fresh_trigger_wins(monkeypatch):
    state = {
        "phone": "9429159819",
        "flow_id": "f1",
        "expires_at": (datetime.now(IST) - timedelta(minutes=10)).isoformat(),
    }
    collections = base_collections(
        whatsapp_flow_states=FakeCollection(one=state),
        whatsapp_flows=FakeCollection(rows=[flow()]),
    )
    handled, sent = run_flow(monkeypatch, collections, text="menu")
    assert handled is True
    assert sent[0]["text"]["body"] == flow()["menu_text"]
    assert collections["whatsapp_flow_states"].deleted, "the stale state must be cleared"


def test_flow_never_answers_a_stop_message(monkeypatch):
    collections = base_collections()
    handled, sent = run_flow(monkeypatch, collections, text="stop")
    assert handled is False
    assert sent == []


def test_flow_never_messages_someone_who_opted_out(monkeypatch):
    collections = base_collections(whatsapp_optouts=FakeCollection(one={"phone": "9429159819"}))
    handled, sent = run_flow(monkeypatch, collections, text="menu")
    assert handled is False
    assert sent == []


def test_flow_respects_the_shared_cooldown(monkeypatch):
    recent = (datetime.now(IST) - timedelta(minutes=30)).isoformat()
    collections = base_collections(
        whatsapp_conversations=FakeCollection(one={"last_auto_reply_at": recent})
    )
    handled, sent = run_flow(monkeypatch, collections, text="menu")
    assert handled is False
    assert sent == []


def test_flow_stops_at_the_hourly_budget(monkeypatch):
    collections = base_collections(
        whatsapp_automation_log=FakeCollection(count=HOURLY_BUDGET)
    )
    handled, sent = run_flow(monkeypatch, collections, text="menu")
    assert handled is False
    assert sent == []


def test_flow_does_nothing_when_no_trigger_matches(monkeypatch):
    collections = base_collections()
    handled, sent = run_flow(monkeypatch, collections, text="good morning")
    assert handled is False
    assert sent == []


def test_flow_never_raises_even_when_send_explodes(monkeypatch):
    """Meta retries a failing webhook for days. A broken flow must not become a
    week of retries, so an exploding send has to end in False, not an exception."""
    import asyncio
    from app.services import whatsapp_flow_service as svc

    async def exploding_send(payload, **kw):
        raise RuntimeError("meta on fire")

    collections = base_collections()

    class FakeDb:
        pass

    db = FakeDb()
    for name, collection in collections.items():
        setattr(db, name, collection)

    class FakeDatabase:
        pass

    fake_database = FakeDatabase()
    fake_database.db = db

    monkeypatch.setattr(svc, "database", fake_database)
    monkeypatch.setattr(svc, "send", exploding_send)
    monkeypatch.setattr(svc, "meta_configured", lambda: True)

    assert asyncio.run(svc.maybe_flow_reply("9429159819", "menu")) is False


def test_flow_returns_false_when_meta_is_not_configured(monkeypatch):
    collections = base_collections()
    import asyncio
    from app.services import whatsapp_flow_service as svc

    class FakeDb:
        pass

    db = FakeDb()
    for name, collection in collections.items():
        setattr(db, name, collection)

    class FakeDatabase:
        pass

    fake_database = FakeDatabase()
    fake_database.db = db

    monkeypatch.setattr(svc, "database", fake_database)
    monkeypatch.setattr(svc, "meta_configured", lambda: False)

    assert asyncio.run(svc.maybe_flow_reply("9429159819", "menu")) is False


def test_min_options_constant_matches_the_rule():
    assert MIN_OPTIONS == 2
    assert MAX_OPTIONS == 8


# ── validation: the menu must not open when its send failed ─────────────────

def test_failed_menu_send_leaves_no_state(monkeypatch):
    """The docstring promised 'open the menu only once the text is on its way'
    but the state write ran unconditionally: a failed send left a menu waiting
    for a choice the customer never received."""
    import asyncio
    from app.services import whatsapp_flow_service as wfs

    states = []
    state_calls = []

    class _Cursor:
        def __init__(self, rows):
            self._rows = rows

        def __aiter__(self):
            async def gen():
                for r in self._rows:
                    yield r
            return gen()

    class _Coll:
        async def find_one(self, *a, **k):
            return None

        def find(self, *a, **k):
            return _Cursor([{
                "id": "f1", "name": "price", "enabled": True,
                "trigger_keywords": ["price"],
                "menu_text": "Choose one", "options": [
                    {"label": "Gold", "keywords": ["gold"], "reply_text": "Gold rate..."},
                ],
                "fallback_reply": "", "hours_from": None, "hours_to": None,
                "priority": 100,
            }])

        async def count_documents(self, *a, **k):
            return 0

        async def update_one(self, q, u, **kw):
            state_calls.append((q, u))

        async def delete_one(self, *a, **k):
            states.clear()

    class _Db:
        whatsapp_optouts = _Coll()
        whatsapp_flow_states = _Coll()
        whatsapp_flows = _Coll()
        whatsapp_conversations = _Coll()
        whatsapp_automation_log = _Coll()
        whatsapp_messages = _Coll()

    class _Database:
        db = _Db()

    monkeypatch.setattr(wfs, "database", _Database())
    monkeypatch.setattr(wfs, "meta_configured", lambda: True)

    async def failed_send(key, reply, flow, action):
        return False

    monkeypatch.setattr(wfs, "_send_and_record", failed_send)

    handled = asyncio.run(wfs.maybe_flow_reply("9429159819", "price?"))
    assert handled is False
    assert state_calls == [], "a failed menu must not open a waiting state"


def test_successful_menu_send_opens_the_state(monkeypatch):
    import asyncio
    from app.services import whatsapp_flow_service as wfs

    state_calls = []

    class _Cursor:
        def __init__(self, rows):
            self._rows = rows

        def __aiter__(self):
            async def gen():
                for r in self._rows:
                    yield r
            return gen()

    class _Coll:
        async def find_one(self, *a, **k):
            return None

        def find(self, *a, **k):
            return _Cursor([{
                "id": "f1", "name": "price", "enabled": True,
                "trigger_keywords": ["price"], "menu_text": "Choose one",
                "options": [{"label": "Gold", "keywords": ["gold"], "reply_text": "Gold rate..."}],
                "fallback_reply": "", "priority": 100,
            }])

        async def count_documents(self, *a, **k):
            return 0

        async def update_one(self, q, u, **kw):
            state_calls.append(u)

        async def delete_one(self, *a, **k):
            pass

    class _Db:
        whatsapp_optouts = _Coll()
        whatsapp_flow_states = _Coll()
        whatsapp_flows = _Coll()
        whatsapp_conversations = _Coll()
        whatsapp_automation_log = _Coll()
        whatsapp_messages = _Coll()

    class _Database:
        db = _Db()

    monkeypatch.setattr(wfs, "database", _Database())
    monkeypatch.setattr(wfs, "meta_configured", lambda: True)

    async def ok_send(key, reply, flow, action):
        return True

    monkeypatch.setattr(wfs, "_send_and_record", ok_send)

    handled = asyncio.run(wfs.maybe_flow_reply("9429159819", "price?"))
    assert handled is True
    assert len(state_calls) == 1
    assert "expires_at" in state_calls[0]["$set"]
