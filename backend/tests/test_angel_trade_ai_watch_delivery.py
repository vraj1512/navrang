import asyncio
import json
from types import SimpleNamespace

import pytest
from pymongo.errors import DuplicateKeyError

from app.services import angel_trade_ai_watch as watch


def run(coro):
    return asyncio.run(coro)


@pytest.mark.parametrize("wrapper", [lambda s: s, lambda s: '```json\n' + s + '\n```',
                                   lambda s: '```JSON\r\n' + s + '\r\n```',
                                   lambda s: '```\n' + s + '\n```'])
def test_json_and_fenced_json(monkeypatch, wrapper):
    async def context(): return {"accounts": []}
    async def complete(*args, **kwargs): return wrapper(json.dumps({"alerts": []}))
    monkeypatch.setattr(watch.angel_trade_ai, "gather_context", context)
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    assert run(watch.review_portfolio()) == []


@pytest.mark.parametrize("raw", ['```json\n{"alerts": []}', 'text\n```json\n{"alerts": []}\n```',
                                 '```javascript\n{"alerts": []}\n```', '```json\n{}\n``` trailing'])
def test_malformed_fences_fail_closed(monkeypatch, raw):
    async def context(): return {"accounts": []}
    async def complete(*args, **kwargs): return raw
    monkeypatch.setattr(watch.angel_trade_ai, "gather_context", context)
    monkeypatch.setattr(watch.angel_trade_ai, "_complete", complete)
    with pytest.raises(ValueError): run(watch.review_portfolio())


class Claims:
    def __init__(self): self.docs = {}
    async def update_one(self, query, update, upsert):
        key = query['_id']
        if key in self.docs and self.docs[key]['created_at_epoch'] > query['created_at_epoch']['$lte']:
            raise DuplicateKeyError('duplicate')
        self.docs[key] = update['$set']
    async def delete_one(self, query):
        doc = self.docs.get(query['_id'])
        if doc and doc['claim_id'] == query['claim_id']:
            del self.docs[query['_id']]


def test_zero_in_app_retries_and_push_counts_are_honest(monkeypatch):
    from app import database
    from app.utils import notify
    claims = Claims()
    monkeypatch.setattr(database, 'db', SimpleNamespace(angel_trade_ai_watch=claims))
    outcomes = iter([{'admins': 1, 'in_app': 0, 'push_accepted': 1},
                     {'admins': 1, 'in_app': 1, 'push_accepted': 0}])
    async def send(*args, **kwargs): return next(outcomes)
    monkeypatch.setattr(notify, 'notify_admins', send)
    item = {'category': 'exposure', 'account': 'A', 'subject': 'PORTFOLIO', 'severity': 'high',
            'title': 'Risk', 'reason': 'Risk evidence', 'action': 'Review'}
    assert run(watch.deliver_decisions([item])) == {'sent': 0, 'failed': 1, 'suppressed': 0, 'in_app': 0, 'push_accepted': 1}
    assert claims.docs == {}
    assert run(watch.deliver_decisions([item])) == {'sent': 1, 'failed': 0, 'suppressed': 0, 'in_app': 1, 'push_accepted': 0}
    assert run(watch.deliver_decisions([item]))['suppressed'] == 1


def test_notify_exception_releases_claim_and_attempt_cap(monkeypatch):
    from app import database
    from app.utils import notify
    claims = Claims()
    monkeypatch.setattr(database, 'db', SimpleNamespace(angel_trade_ai_watch=claims))
    calls = []
    async def send(*args, **kwargs):
        calls.append(1)
        raise RuntimeError('unavailable')
    monkeypatch.setattr(notify, 'notify_admins', send)
    items = [{'category': 'exposure', 'account': str(i), 'subject': 'PORTFOLIO', 'severity': 'high',
              'title': 'Risk', 'reason': 'Risk evidence', 'action': 'Review'} for i in range(4)]
    result = run(watch.deliver_decisions(items))
    assert (result['failed'], result['suppressed'], len(calls)) == (3, 1, 3)
    assert not claims.docs
