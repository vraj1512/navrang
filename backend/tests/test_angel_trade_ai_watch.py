import asyncio
import json
from types import SimpleNamespace

import pytest
from pymongo.errors import DuplicateKeyError

from app.services import angel_trade_ai_watch as watch


def run(coro):
    return asyncio.run(coro)


def decision(**kwargs):
    return {**dict(category="exposure", account="A1", subject="PORTFOLIO", severity="high",
                   title="Exposure", reason="Exposure is concentrated", action="Review exposure"), **kwargs}


def test_review_validates_and_fails_closed(monkeypatch):
    async def context():
        return {"accounts": [{"client_code": "A1", "holdings": [{"tradingsymbol": "ABC"}], "positions": []}]}
    async def complete(*args, **kwargs):
        return json.dumps({"alerts": [decision(), decision(subject="MADEUP"), decision(action=""),
                                      decision(account="OTHER"), decision(severity="info")]})
    monkeypatch.setattr(watch.angel_trade_ai, "gather_context", context)
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    assert run(watch.review_portfolio()) == [decision()]
    async def malformed(*args, **kwargs):
        return "not JSON"
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", malformed)
    with pytest.raises(ValueError):
        run(watch.review_portfolio())


def _patch_review_context(monkeypatch):
    async def context():
        return {"accounts": [{"client_code": "A1", "holdings": [{"tradingsymbol": "ABC"}], "positions": []}]}
    monkeypatch.setattr(watch.angel_trade_ai, "gather_context", context)


def test_review_accepts_one_complete_fence(monkeypatch):
    _patch_review_context(monkeypatch)
    calls = []
    async def complete(messages, **kwargs):
        calls.append(kwargs["max_tokens"])
        return "```json\n" + json.dumps({"alerts": [decision()]}) + "\n```"
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    assert run(watch.review_portfolio()) == [decision()]
    assert calls == [watch.REVIEW_MAX_TOKENS]


def test_review_retries_truncated_json_once(monkeypatch):
    _patch_review_context(monkeypatch)
    calls = []
    responses = iter([
        '{"alerts": [{"category": "exposure"',
        json.dumps({"alerts": [decision()]}),
    ])
    async def complete(messages, **kwargs):
        calls.append((kwargs["max_tokens"], messages))
        return next(responses)
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    assert run(watch.review_portfolio()) == [decision()]
    assert [c[0] for c in calls] == [watch.REVIEW_MAX_TOKENS, watch.REVIEW_RETRY_MAX_TOKENS]
    assert len(calls[1][1]) == len(calls[0][1]) + 1
    assert "not valid complete JSON" in calls[1][1][-1]["content"]


def test_review_retry_is_bounded_and_fails_closed(monkeypatch):
    _patch_review_context(monkeypatch)
    calls = []
    async def complete(messages, **kwargs):
        calls.append(kwargs["max_tokens"])
        return '{"alerts": ['
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    with pytest.raises(ValueError):
        run(watch.review_portfolio())
    assert calls == [watch.REVIEW_MAX_TOKENS, watch.REVIEW_RETRY_MAX_TOKENS]


@pytest.mark.parametrize("bad_response", [
    "Here is the JSON: " + json.dumps({"alerts": [decision()]}),
    json.dumps({"alerts": [decision()]}) + " trailing prose",
    "```json\n" + json.dumps({"alerts": [decision()]}),
    "not JSON",
])
def test_review_never_extracts_json_from_prose_or_bad_fences(monkeypatch, bad_response):
    _patch_review_context(monkeypatch)
    calls = []
    async def complete(messages, **kwargs):
        calls.append(kwargs["max_tokens"])
        return bad_response
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    with pytest.raises(ValueError):
        run(watch.review_portfolio())
    assert calls == [watch.REVIEW_MAX_TOKENS, watch.REVIEW_RETRY_MAX_TOKENS]


def test_review_invalid_schema_fails_closed_without_retry(monkeypatch):
    _patch_review_context(monkeypatch)
    calls = []
    async def complete(messages, **kwargs):
        calls.append(kwargs["max_tokens"])
        return json.dumps({"alerts": "not-a-list"})
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    with pytest.raises(ValueError, match="Invalid AI watch response"):
        run(watch.review_portfolio())
    assert calls == [watch.REVIEW_MAX_TOKENS]


def test_delivery_dedupes_and_caps(monkeypatch):
    from app import database
    from app.utils import notify
    class Collection:
        def __init__(self):
            self.docs = {}
        async def update_one(self, query, update, upsert):
            key = query["_id"]
            if key in self.docs and self.docs[key]["created_at_epoch"] > query["created_at_epoch"]["$lte"]:
                raise DuplicateKeyError("duplicate")
            self.docs[key] = update["$set"]
        async def delete_one(self, query):
            doc = self.docs.get(query["_id"])
            if doc and doc["claim_id"] == query["claim_id"]:
                del self.docs[query["_id"]]
    collection = Collection()
    monkeypatch.setattr(database, "db", SimpleNamespace(angel_trade_ai_watch=collection))
    calls = []
    async def send(*args, **kwargs):
        calls.append(args)
        return {"admins": 1, "in_app": 1, "push_accepted": 0}
    monkeypatch.setattr(notify, "notify_admins", send)
    items = [decision(category=c) for c in ["exposure", "liquidity", "data_quality", "other_risk"]]
    assert run(watch.deliver_decisions(items + items[:1])) == {"sent": 3, "suppressed": 2, "failed": 0, "in_app": 3, "push_accepted": 0}
    assert run(watch.deliver_decisions(items[:3])) == {"sent": 0, "suppressed": 3, "failed": 0, "in_app": 0, "push_accepted": 0}
    assert len(calls) == 3


def test_cycle_independent_of_rules_and_macro(monkeypatch):
    from app import database
    from app.scheduler import jobs
    from app.services import angel_trade_alerts, angel_trade_macro
    from app.services.angel_one_service import angel_one_monitor
    async def count(*args): return 1
    async def broken(*args): raise RuntimeError("unavailable")
    async def settings(): return {"rules": {"ai_watch": True}}
    called = []
    async def review():
        called.append(True)
        return []
    async def deliver(items): return {"sent": 0, "suppressed": 0, "failed": 0}
    monkeypatch.setattr(database, "db", SimpleNamespace(angel_one_accounts=SimpleNamespace(count_documents=count)))
    monkeypatch.setattr(angel_one_monitor, "refresh_all", broken)
    monkeypatch.setattr(angel_trade_alerts, "run_alert_sweep", broken)
    monkeypatch.setattr(angel_trade_alerts, "get_settings", settings)
    monkeypatch.setattr(angel_trade_macro, "run_macro_bridge", broken)
    monkeypatch.setattr(watch, "review_portfolio", review)
    monkeypatch.setattr(watch, "deliver_decisions", deliver)
    result = run(jobs.angel_trade_watch_cycle())
    assert called == [True]
    assert result["ai_watch"]["sent"] == 0
