"""Family trade portal: alert rules, dedupe/notify, AI manager, router.

All upstream I/O mocked (FakeCollection + httpx.MockTransport), mirroring
test_angel_one.py. Covers: every alert rule branch, cooldown dedupe,
never-raise guarantee, AI context secret-freedom/staleness, chat/brief
provider flows, watch cycle, and the admin-only router contract.
"""
import asyncio
import json
import time
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import database
from app.services import angel_trade_alerts as alerts
from app.services import angel_trade_ai as ai
from app.services import angel_trade_macro as macro


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


_REAL_MACRO_BRIDGE = macro.run_macro_bridge


@pytest.fixture(autouse=True)
def _no_live_macro_fetch(monkeypatch):
    """Watch-cycle tests must never touch the network. Bridge tests below
    call ``_REAL_MACRO_BRIDGE`` directly with explicit MockTransports."""
    async def noop_bridge(**kw):
        return {"source": None, "signals": 0, "saved": False}
    monkeypatch.setattr(macro, "run_macro_bridge", noop_bridge)


class FakeCollection:
    def __init__(self):
        self.docs = {}

    def _match(self, doc, query):
        return all(doc.get(k) == v for k, v in query.items())

    async def find_one(self, query, projection=None):
        for doc in self.docs.values():
            if self._match(doc, query):
                return dict(doc)
        return None

    def find(self, query):
        docs = [dict(d) for d in self.docs.values() if self._match(d, query)]

        class Cursor:
            def sort(self, key, direction):
                docs.sort(key=lambda d: d.get(key) or 0, reverse=direction < 0)
                return self

            async def to_list(self, length=None):
                return docs[:length] if length else docs

        return Cursor()

    async def insert_one(self, doc):
        self.docs[doc["_id"]] = dict(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, query, update, upsert=False):
        existing = await self.find_one(query)
        if existing is None and upsert:
            doc = dict(query)
            doc.update(update.get("$setOnInsert") or {})
            doc.update(update.get("$set") or {})
            doc.setdefault("_id", query.get("_id") or query.get("dedupe_key"))
            self.docs[doc["_id"]] = doc
            return SimpleNamespace(matched_count=0)
        if existing is not None:
            changes = update.get("$set") or {}
            if "_id" in changes and changes["_id"] != existing["_id"]:
                raise ValueError("MongoDB immutable _id cannot be changed")
            self.docs[existing["_id"]].update(changes)
        return SimpleNamespace(matched_count=int(existing is not None))

    async def count_documents(self, query):
        return sum(1 for d in self.docs.values() if self._match(d, query))


ACCOUNT = {"id": "acc1", "label": "Vraj main", "client_code": "V12345",
           "enabled": True, "last_login_status": "ok", "last_error": None}


def make_snapshot(**summary_overrides):
    summary = {"available_cash": 10000.0, "net": 25000.0, "used_margin": 1500.0,
               "day_pnl": 0.0, "holdings_value": 44000.0, "holdings_pnl": 1300.0}
    summary.update(summary_overrides)
    return {"funds": {"availablecash": str(summary["available_cash"])},
            "holdings": [], "positions": [], "orders": [],
            "summary": summary, "errors": {},
            "fetched_at_epoch": time.time()}


@pytest.fixture
def env(monkeypatch):
    settings = FakeCollection()
    alert_docs = FakeCollection()
    briefs = FakeCollection()
    accounts = FakeCollection()
    snapshots = FakeCollection()
    monkeypatch.setattr(database, "db", SimpleNamespace(
        angel_trade_settings=settings, angel_trade_alerts=alert_docs,
        angel_trade_briefs=briefs, angel_one_accounts=accounts,
        angel_one_snapshots=snapshots, angel_trade_macro=FakeCollection(),
        angel_trade_history=FakeCollection(), angel_trade_orders=FakeCollection(),
        angel_trade_trades=FakeCollection()))
    sent = []

    async def fake_notify(title, body="", url="/", ntype="general", tag=""):
        sent.append({"title": title, "body": body, "url": url, "tag": tag})
        return {"admins": 1, "in_app": 1, "push_accepted": 0}

    import app.utils.notify as notify_mod
    monkeypatch.setattr(notify_mod, "notify_admins", fake_notify)
    return SimpleNamespace(settings=settings, alerts=alert_docs, briefs=briefs,
                           accounts=accounts, snapshots=snapshots, sent=sent)


# ─────────────────────── pure rule evaluation ───────────────────────

def rules(**over):
    r = dict(alerts.DEFAULT_RULES)
    r.update(over)
    return r


def test_no_alerts_on_healthy_account():
    assert alerts.evaluate_rules(ACCOUNT, make_snapshot(), rules()) == []


def test_day_loss_and_profit_rules():
    loss = alerts.evaluate_rules(ACCOUNT, make_snapshot(day_pnl=-6000.0), rules())
    assert [a["rule"] for a in loss] == ["day_loss"]
    assert loss[0]["severity"] == "high"
    profit = alerts.evaluate_rules(ACCOUNT, make_snapshot(day_pnl=12000.0), rules())
    assert [a["rule"] for a in profit] == ["day_profit"]
    # Exactly at the boundary fires (<= -limit, >= target)
    assert alerts.evaluate_rules(ACCOUNT, make_snapshot(day_pnl=-5000.0), rules())
    # Disabled by zero
    assert alerts.evaluate_rules(ACCOUNT, make_snapshot(day_pnl=-6000.0),
                                 rules(day_loss_limit=0)) == []


def test_low_cash_requires_funds_section():
    snap = make_snapshot(available_cash=500.0)
    assert [a["rule"] for a in alerts.evaluate_rules(ACCOUNT, snap, rules())] == ["low_cash"]
    snap["funds"] = None  # RMS failed: don't alert on missing data
    assert alerts.evaluate_rules(ACCOUNT, snap, rules()) == []


def test_margin_rule():
    snap = make_snapshot(net=10000.0, used_margin=8500.0)
    fired = alerts.evaluate_rules(ACCOUNT, snap, rules())
    assert [a["rule"] for a in fired] == ["margin_high"]
    assert "85%" in fired[0]["body"]
    # net=0 must not divide by zero
    assert alerts.evaluate_rules(ACCOUNT, make_snapshot(net=0.0), rules()) == []


def test_holding_drop_rule():
    snap = make_snapshot()
    snap["holdings"] = [
        {"tradingsymbol": "TCS-EQ", "averageprice": "4000", "quantity": "10",
         "profitandloss": "-8000"},   # -20% -> fires
        {"tradingsymbol": "RELIANCE-EQ", "averageprice": "2500", "quantity": "10",
         "profitandloss": "-1000"},   # -4% -> quiet
        {"tradingsymbol": "GOLDPETAL", "averageprice": "0", "quantity": "1",
         "profitandloss": "-500"},    # zero invested -> no division, quiet
    ]
    fired = alerts.evaluate_rules(ACCOUNT, snap, rules())
    assert [a["rule"] for a in fired] == ["holding_drop"]
    assert fired[0]["subject"] == "V12345:TCS-EQ"
    assert "20%" in fired[0]["title"]


def test_login_failed_rule():
    bad = dict(ACCOUNT, last_login_status="error", last_error="Invalid PIN")
    fired = alerts.evaluate_rules(bad, None, rules())
    assert [a["rule"] for a in fired] == ["login_failed"]
    assert "Invalid PIN" in fired[0]["body"]
    assert alerts.evaluate_rules(bad, None, rules(login_failed=False)) == []
    assert alerts.evaluate_rules(dict(bad, enabled=False), None, rules()) == []


def test_order_rejected_rule():
    snap = make_snapshot()
    snap["orders"] = [
        {"orderid": "9", "status": "rejected", "tradingsymbol": "CRUDEOILFUT",
         "text": "insufficient margin"},
        {"orderid": "10", "status": "complete", "tradingsymbol": "TCS-EQ"},
    ]
    fired = alerts.evaluate_rules(ACCOUNT, snap, rules())
    assert [a["rule"] for a in fired] == ["order_rejected"]
    assert "insufficient margin" in fired[0]["body"]
    assert fired[0]["subject"] == "V12345:9"


def test_garbage_numbers_never_raise():
    snap = make_snapshot(day_pnl="garbage", net=None, available_cash="x")
    snap["holdings"] = [{"averageprice": None, "quantity": "abc", "profitandloss": "?"}]
    assert isinstance(alerts.evaluate_rules(ACCOUNT, snap, rules()), list)


# ─────────────────────── dedupe + delivery ───────────────────────

def test_process_alerts_fires_then_dedupes(env):
    snap = make_snapshot(day_pnl=-6000.0)
    entries = [{"account": ACCOUNT, "snapshot": snap}]
    first = run(alerts.process_alerts(entries, rules()))
    assert first == {"fired": 1, "deduped": 0}
    assert len(env.sent) == 1
    assert env.sent[0]["url"] == "/trade"
    stored = next(iter(env.alerts.docs.values()))
    assert stored["delivery"] == {"admins": 1, "in_app": 1, "push_accepted": 0}
    second = run(alerts.process_alerts(entries, rules()))
    assert second == {"fired": 0, "deduped": 1}
    assert len(env.sent) == 1
    # After the cooldown window the alert fires again
    key_doc = next(iter(env.alerts.docs.values()))
    env.alerts.docs[key_doc["_id"]]["created_at_epoch"] = time.time() - 7 * 3600
    third = run(alerts.process_alerts(entries, rules()))
    assert third["fired"] == 1
    assert len(env.sent) == 2
    assert len(env.alerts.docs) == 1
    assert next(iter(env.alerts.docs.values()))["_id"] == key_doc["_id"]


def test_process_alerts_never_raises(env, monkeypatch):
    async def boom(*a, **k):
        raise RuntimeError("push down")

    import app.utils.notify as notify_mod
    monkeypatch.setattr(notify_mod, "notify_admins", boom)
    result = run(alerts.process_alerts(
        [{"account": ACCOUNT, "snapshot": make_snapshot(day_pnl=-6000.0)}], rules()))
    assert result["fired"] == 0  # delivery failed but no exception escaped


def test_settings_roundtrip_and_validation(env):
    saved = run(alerts.save_settings({"day_loss_limit": 2000, "ai_watch": False}))
    assert saved["rules"]["day_loss_limit"] == 2000.0
    assert saved["rules"]["ai_watch"] is False
    loaded = run(alerts.get_settings())
    assert loaded["rules"]["day_loss_limit"] == 2000.0
    with pytest.raises(ValueError):
        run(alerts.save_settings({"day_loss_limit": -5}))
    with pytest.raises(ValueError):
        run(alerts.save_settings({"place_orders": True}))


def test_alert_feed_strips_dedupe_key(env):
    run(alerts.process_alerts(
        [{"account": ACCOUNT, "snapshot": make_snapshot(day_pnl=-6000.0)}], rules()))
    feed = run(alerts.alert_feed())
    assert feed and all("dedupe_key" not in a for a in feed)


# ─────────────────────── AI context + provider ───────────────────────

def test_build_context_shape_staleness_and_secrets():
    snapshot = make_snapshot()
    snapshot["holdings"] = [{"tradingsymbol": "GOLDM25DECFUT", "quantity": "1",
                             "averageprice": "70000", "ltp": "71000",
                             "profitandloss": "1000", "exchange": "MCX",
                             "jwt_enc": "SHOULD_NOT_APPEAR"}]
    snapshot["positions"] = [
        {"tradingsymbol": "CRUDEOILFUT", "netqty": "1", "unrealised": "50"},
        {"tradingsymbol": "SILVERMICFUT", "netqty": "0", "unrealised": "0"},
        {"tradingsymbol": "SILVERMIC26FEB27FUT", "netqty": "14",
         "buyavgprice": "0.0", "cfbuyavgprice": "180287.54",
         "sellavgprice": "0.0", "cfsellavgprice": "0.0",
         "ltp": "157003.0", "expirydate": "26FEB2027",
         "producttype": "CARRYFORWARD", "lotsize": "1",
         "unrealised": "-325983.56", "exchange": "MCX"},
    ]
    summary = {"accounts": [{"account": ACCOUNT, "snapshot": {}}],
               "totals": {"net": 25000.0}}
    context = ai.build_context(summary, {"acc1": snapshot},
                               [{"title": "t", "body": "b", "severity": "high",
                                 "created_at": "now", "dedupe_key": "x"}])
    blob = json.dumps(context)
    assert "SHOULD_NOT_APPEAR" not in blob
    assert "dedupe_key" not in blob
    account = context["accounts"][0]
    assert account["snapshot_stale"] is False
    assert account["holdings"][0]["exchange"] == "MCX"
    # zero-qty positions are dropped
    assert [p["tradingsymbol"] for p in account["positions"]] == [
        "CRUDEOILFUT", "SILVERMIC26FEB27FUT"]
    # carryforward basis + market context reach the AI
    cf = account["positions"][1]
    assert cf["buyavgprice"] == 180287.54
    assert cf["ltp"] == "157003.0"
    assert cf["expirydate"] == "26FEB2027"
    assert cf["producttype"] == "CARRYFORWARD"
    # stale snapshot flagged
    snapshot["fetched_at_epoch"] = time.time() - 3 * 3600
    stale = ai.build_context(summary, {"acc1": snapshot}, [])
    assert stale["accounts"][0]["snapshot_stale"] is True
    # missing snapshot
    none = ai.build_context(summary, {}, [])
    assert none["accounts"][0]["snapshot_age_minutes"] is None


def test_macro_context_ttl_and_merge(env):
    payload = {"source": "gev", "signals": [
        {"symbol": "CRUDEOIL", "kind": "tankers", "headline": "Hormuz clustering",
         "severity": "medium"}]}
    run(ai.save_macro_context(payload))
    fresh = run(ai.get_fresh_macro())
    assert fresh["source"] == "gev"
    assert "received_at" in fresh and "_id" not in fresh
    # merged into context
    context = ai.build_context({"accounts": [], "totals": {}}, {}, [], macro=fresh)
    assert context["macro_context"]["signals"][0]["symbol"] == "CRUDEOIL"
    # absent when not supplied
    assert "macro_context" not in ai.build_context({"accounts": [], "totals": {}}, {}, [])
    # stale macro ignored
    doc = env and database.db.angel_trade_macro.docs["latest"]
    doc["received_at_epoch"] = time.time() - 7 * 3600
    assert run(ai.get_fresh_macro()) is None


def provider_transport(reply="Watch CRUDEOIL margin.", capture=None):
    def handler(request):
        body = json.loads(request.content)
        if capture is not None:
            capture.append(body)
        assert request.headers["Authorization"] == "Bearer test-key"
        assert body["model"] == "test-model"
        return httpx.Response(200, json={"choices": [{"message": {"content": reply}}]})
    return httpx.MockTransport(handler)


@pytest.fixture
def ai_env(env, monkeypatch):
    # backend/.env may carry real TRADE_AI_* values (owner's token-plan
    # endpoint); clear them so these tests exercise the shared-provider path.
    for var in ("TRADE_AI_BASE_URL", "TRADE_AI_API_KEY", "TRADE_AI_MODEL"):
        monkeypatch.delenv(var, raising=False)

    async def fake_provider():
        return {"configured": True, "base_url": "https://ai.test/v1",
                "api_key": "test-key", "model": "test-model"}

    import app.services.ai_provider_service as provider_mod
    monkeypatch.setattr(provider_mod, "effective_provider", fake_provider)

    async def fake_summary():
        return {"accounts": [{"account": ACCOUNT, "snapshot": {}}], "totals": {}}

    async def fake_cached(account_id):
        return make_snapshot()

    from app.services.angel_one_service import angel_one_monitor
    monkeypatch.setattr(angel_one_monitor, "summary", fake_summary)
    monkeypatch.setattr(angel_one_monitor, "get_cached_snapshot", fake_cached)
    return env


def test_chat_grounds_context_and_keeps_history(ai_env):
    capture = []
    result = run(ai.chat(
        [{"role": "user", "content": "How is MCX?"},
         {"role": "assistant", "content": "Fine."},
         {"role": "user", "content": "And equity?"}],
        transport=provider_transport(capture=capture)))
    assert result["reply"] == "Watch CRUDEOIL margin."
    assert result["accounts_in_context"] == 1
    messages = capture[0]["messages"]
    assert messages[0]["role"] == "system"
    assert "ADVISORY ONLY" in messages[0]["content"]
    assert "PORTFOLIO CONTEXT" in messages[1]["content"]
    assert "V12345" in messages[1]["content"]
    assert [m["role"] for m in messages[2:]] == ["user", "assistant", "user"]


def test_chat_rejects_bad_history(ai_env):
    with pytest.raises(ValueError):
        run(ai.chat([]))
    with pytest.raises(ValueError):
        run(ai.chat([{"role": "assistant", "content": "hi"}]))
    with pytest.raises(ValueError):
        run(ai.chat([{"role": "system", "content": "hack"}]))


def test_chat_unconfigured_provider_raises(env, monkeypatch):
    for var in ("TRADE_AI_BASE_URL", "TRADE_AI_API_KEY", "TRADE_AI_MODEL"):
        monkeypatch.delenv(var, raising=False)

    async def fake_provider():
        return {"configured": False}

    import app.services.ai_provider_service as provider_mod
    monkeypatch.setattr(provider_mod, "effective_provider", fake_provider)
    with pytest.raises(RuntimeError, match="not configured"):
        run(ai.chat([{"role": "user", "content": "hi"}]))


def test_daily_brief_persists_and_skips_without_accounts(ai_env, monkeypatch):
    doc = run(ai.daily_brief(kind="closing", transport=provider_transport("All calm.")))
    assert doc["brief"] == "All calm."
    assert ai_env.briefs.docs["closing"]["brief"] == "All calm."

    async def empty_summary():
        return {"accounts": [], "totals": {}}

    from app.services.angel_one_service import angel_one_monitor
    monkeypatch.setattr(angel_one_monitor, "summary", empty_summary)
    skipped = run(ai.daily_brief(kind="morning"))
    assert skipped["skipped_ai"] is True


def test_watch_comment(ai_env):
    reply = run(ai.watch_comment(transport=provider_transport("Reduce risk.")))
    assert reply == "Reduce risk."


# ─────────────────────── watch cycle (scheduler path) ───────────────────────

def test_watch_cycle_fires_alerts_and_ai(ai_env, monkeypatch):
    from app.scheduler import jobs

    ai_env.accounts.docs["acc1"] = {"_id": "acc1", "client_code": "V12345",
                                    "enabled": True}

    async def fake_refresh_all():
        return {"accounts": [{"id": "acc1", "ok": True}]}

    async def losing_snapshot(account_id):
        return make_snapshot(day_pnl=-6000.0)

    from app.services import angel_trade_ai_watch as watch

    async def fake_review():
        return [{"category": "exposure", "account": "V12345", "subject": "PORTFOLIO"}]

    async def fake_deliver(decisions):
        assert decisions[0]["account"] == "V12345"
        return {"sent": 1, "suppressed": 0, "failed": 0}

    from app.services.angel_one_service import angel_one_monitor
    monkeypatch.setattr(angel_one_monitor, "refresh_all", fake_refresh_all)
    monkeypatch.setattr(angel_one_monitor, "get_cached_snapshot", losing_snapshot)
    monkeypatch.setattr(watch, "review_portfolio", fake_review)
    monkeypatch.setattr(watch, "deliver_decisions", fake_deliver)
    result = run(jobs.angel_trade_watch_cycle())
    assert result["refreshed"] == 1
    assert result["alerts"]["fired"] == 1
    assert result["ai_watch"] == {"sent": 1, "suppressed": 0, "failed": 0}
    assert len(ai_env.sent) == 1


def test_watch_cycle_ai_failure_keeps_rule_alerts(ai_env, monkeypatch):
    from app.scheduler import jobs

    ai_env.accounts.docs["acc1"] = {"_id": "acc1", "client_code": "V12345",
                                    "enabled": True}

    async def fake_refresh_all():
        return {"accounts": [{"id": "acc1", "ok": True}]}

    async def losing_snapshot(account_id):
        return make_snapshot(day_pnl=-6000.0)

    from app.services import angel_trade_ai_watch as watch

    async def broken_review():
        raise RuntimeError("provider down")

    from app.services.angel_one_service import angel_one_monitor
    monkeypatch.setattr(angel_one_monitor, "refresh_all", fake_refresh_all)
    monkeypatch.setattr(angel_one_monitor, "get_cached_snapshot", losing_snapshot)
    monkeypatch.setattr(watch, "review_portfolio", broken_review)
    result = run(jobs.angel_trade_watch_cycle())
    assert result["alerts"]["fired"] == 1
    assert result["ai_watch"] == {"error": "review failed"}
    assert len(ai_env.sent) == 1


def test_watch_cycle_noop_without_accounts(env):
    from app.scheduler import jobs
    result = run(jobs.angel_trade_watch_cycle())
    assert result["refreshed"] == 0
    assert env.sent == []


# ─────────────────────── router ───────────────────────

@pytest.fixture
def client(ai_env, monkeypatch):
    from app.routers import angel_trade as router_mod

    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[router_mod._admin] = lambda: {"username": "admin", "role": "admin"}

    async def fake_chat(history, **kw):
        return {"reply": "ok", "context_at": "now", "accounts_in_context": 1}

    monkeypatch.setattr(router_mod.ai, "chat", fake_chat)
    with TestClient(app) as test_client:
        yield SimpleNamespace(http=test_client, env=ai_env)


def test_overview_shape(client):
    body = client.http.get("/api/angel-trade/overview").json()
    assert set(body) == {"portfolio", "alerts", "rules", "briefs"}
    assert body["rules"]["day_loss_limit"] == 5000.0


def test_auth_verify_is_cheap_admin_check(client):
    """nginx auth_request front door: 200 + {ok} for admins, no data leak."""
    resp = client.http.get("/api/angel-trade/auth-verify")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}


def test_rules_update_and_validation(client):
    saved = client.http.put("/api/angel-trade/rules", json={"day_loss_limit": 2500})
    assert saved.status_code == 200
    assert saved.json()["rules"]["day_loss_limit"] == 2500.0
    assert client.http.put("/api/angel-trade/rules",
                           json={"margin_used_above": 150}).status_code == 422
    assert client.http.put("/api/angel-trade/rules",
                           json={"can_trade": True}).status_code == 422


def test_chat_endpoint_validation(client):
    ok = client.http.post("/api/angel-trade/ai/chat",
                          json={"messages": [{"role": "user", "content": "hi"}]})
    assert ok.status_code == 200
    assert ok.json()["reply"] == "ok"
    bad = client.http.post("/api/angel-trade/ai/chat",
                           json={"messages": [{"role": "system", "content": "x"}]})
    assert bad.status_code == 422
    empty = client.http.post("/api/angel-trade/ai/chat", json={"messages": []})
    assert empty.status_code == 422


def test_agent_feed_contract_and_secret_freedom(client):
    body = client.http.get("/api/angel-trade/agent-feed").json()
    assert body["capabilities"]["can_place_orders"] is False
    assert body["capabilities"]["read_only"] is True
    assert body["context"]["accounts"][0]["client_code"] == "V12345"
    blob = json.dumps(body)
    for leak in ("pin_enc", "totp_enc", "jwt_enc", "api_key_enc"):
        assert leak not in blob


def test_macro_ingest_validation_and_agent_feed(client):
    ok = client.http.post("/api/angel-trade/macro-context", json={
        "source": "gev", "signals": [{"symbol": "CRUDEOIL", "kind": "tankers",
                                      "headline": "Hormuz clustering"}]})
    assert ok.status_code == 200 and ok.json()["signals"] == 1
    feed = client.http.get("/api/angel-trade/agent-feed").json()
    assert feed["context"]["macro_context"]["source"] == "gev"
    assert "alerts" in feed
    assert feed["capabilities"]["macro_ingest_endpoint"] == "/api/angel-trade/macro-context"
    bad = client.http.post("/api/angel-trade/macro-context", json={
        "source": "gev", "signals": [{"symbol": "X", "kind": "k",
                                      "headline": "h", "severity": "critical"}]})
    assert bad.status_code == 422
    oversized = client.http.post("/api/angel-trade/macro-context", json={
        "source": "gev", "signals": [{"symbol": "X", "kind": "k", "headline": "h"}] * 21})
    assert oversized.status_code == 422


def test_trade_routes_require_admin(ai_env):
    from app.dependencies import get_current_user
    from app.routers import angel_trade as router_mod

    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"username": "staff", "role": "staff"}
    with TestClient(app) as test_client:
        assert test_client.get("/api/angel-trade/overview").status_code == 403
        assert test_client.get("/api/angel-trade/agent-feed").status_code == 403
        assert test_client.get("/api/angel-trade/auth-verify").status_code == 403
        assert test_client.post("/api/angel-trade/ai/chat", json={
            "messages": [{"role": "user", "content": "hi"}]}).status_code == 403


# ─────────────────────── macro bridge (GEV + direct feeds) ───────────────────────

def usgs_feature(mag, lon, lat, place="Antofagasta, Chile"):
    return {"properties": {"mag": mag, "place": place,
                           "url": "https://earthquake.usgs.gov/x"},
            "geometry": {"coordinates": [lon, lat, 30.0]}}


def gdelt_payload(count):
    return {"articles": [{"title": f"Gulf headline {i}",
                          "url": f"https://news.test/{i}"}
                         for i in range(count)]}


def test_usgs_copper_belt_filter():
    feed = {"features": [
        usgs_feature(6.8, -70.2, -22.5),          # Chile: strong, in belt
        usgs_feature(5.6, -71.0, -30.0),          # Chile: weaker, in belt
        usgs_feature(7.0, 142.0, 38.0, "Japan"),  # big but out of belt
        usgs_feature(4.9, -70.0, -22.0),          # in belt but below M5.5
    ]}
    signals = macro.signals_from_usgs(feed)
    assert len(signals) == 1
    assert signals[0]["symbol"] == "COPPER"
    assert signals[0]["severity"] == "high"       # M6.8 >= 6.5
    assert "max_mag=6.8" in signals[0]["metric"]
    assert "events=2" in signals[0]["metric"]
    assert macro.signals_from_usgs({"features": []}) == []
    assert macro.signals_from_usgs(None) == []
    assert macro.signals_from_usgs({"features": [{"properties": None, "geometry": None}]}) == []


def test_gdelt_escalation_tiers():
    calm = macro.signals_from_gdelt(gdelt_payload(5))
    assert [s["symbol"] for s in calm] == ["CRUDEOIL"]
    assert calm[0]["severity"] == "info"
    elevated = macro.signals_from_gdelt(gdelt_payload(25))
    assert {s["symbol"] for s in elevated} == {"CRUDEOIL", "GOLD"}
    assert all(s["severity"] == "medium" for s in elevated)
    crisis = macro.signals_from_gdelt(gdelt_payload(45))
    assert all(s["severity"] == "high" for s in crisis)
    assert macro.signals_from_gdelt({}) == []
    assert macro.signals_from_gdelt(None) == []


def test_gev_signal_mapping():
    vessels = {"total": 30, "returned": 2, "truncated": True,
               "freshness": "current", "rows": [{"type": "Tanker"}] * 2}
    quakes = {"rows": [
        {"mag": 5.9, "lat": -23.0, "lon": -69.5, "url": "https://q"},
        {"mag": 6.0, "lat": 35.0, "lon": 140.0},   # Japan: ignored
    ]}
    signals = macro.signals_from_gev(vessels, quakes)
    kinds = {s["kind"]: s for s in signals}
    assert kinds["hormuz_tanker_traffic"]["severity"] == "info"
    assert kinds["hormuz_tanker_traffic"]["metric"] == "tankers=30"
    assert kinds["mining_belt_earthquake"]["symbol"] == "COPPER"
    assert macro.signals_from_gev(None, None) == []
    assert macro.signals_from_gev({"total": 0, "freshness": "unknown"}, None) == []
    assert macro.signals_from_gev({"total": 0, "freshness": "stale"}, None) == []


def gev_transport(vessels_ok=True, quakes_ok=True):
    def handler(request):
        body = json.loads(request.content)
        tool = body["params"]["name"]
        if tool == "vessels_in_area" and vessels_ok:
            assert body["params"]["arguments"]["type"] == "tanker"
            data = {"total": 14, "returned": 2, "truncated": True,
                    "freshness": "current", "rows": [{"type": "Tanker"}] * 2}
        elif tool == "get_earthquakes" and quakes_ok:
            assert body["params"]["arguments"]["area"] == {"bbox": macro.COPPER_BBOX}
            data = {"rows": [{"magnitude": 6.1, "lat": -22.0, "lon": -70.0}]}
        else:
            return httpx.Response(500)
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1,
                                         "result": {"structuredContent": data}})
    return httpx.MockTransport(handler)


def direct_transport(usgs_ok=True, gdelt_ok=True, gdelt_count=50):
    def handler(request):
        if "usgs.gov" in request.url.host:
            if not usgs_ok:
                return httpx.Response(503)
            return httpx.Response(200, json={"features": [usgs_feature(6.0, -70.0, -23.0)]})
        if "gdeltproject.org" in request.url.host:
            if not gdelt_ok:
                return httpx.Response(429)
            return httpx.Response(200, json=gdelt_payload(gdelt_count))
        return httpx.Response(404)
    return httpx.MockTransport(handler)


def combined_transport(gev_up=True, **direct_kw):
    gev = gev_transport()
    direct = direct_transport(**direct_kw)

    def handler(request):
        if request.url.path == "/mcp":
            if not gev_up:
                raise httpx.ConnectError("GEV down", request=request)
            return gev.handle_request(request)
        return direct.handle_request(request)
    return httpx.MockTransport(handler)


def test_gev_independent_failures_and_unavailable():
    only_quakes = run(macro.fetch_gev_signals(transport=gev_transport(vessels_ok=False)))
    assert not only_quakes["vessels_ok"] and only_quakes["quakes_ok"]
    assert [s["symbol"] for s in only_quakes["signals"]] == ["COPPER"]
    only_vessels = run(macro.fetch_gev_signals(transport=gev_transport(quakes_ok=False)))
    assert only_vessels["vessels_ok"] and not only_vessels["quakes_ok"]
    assert [s["symbol"] for s in only_vessels["signals"]] == ["CRUDEOIL"]

    def unavailable(request):
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1,
            "result": {"isError": True, "structuredContent": {"error": "unavailable"}}})
    result = run(macro.fetch_gev_signals(transport=httpx.MockTransport(unavailable)))
    assert result == {"signals": [], "vessels_ok": False, "quakes_ok": False}


def test_partial_gev_fallback_avoids_duplicate_feeds(env):
    direct = direct_transport()
    for vessels_ok, quakes_ok, expected_host, expected_kinds in [
        (False, True, "api.gdeltproject.org", {"mining_belt_earthquake", "gulf_conflict_coverage", "safe_haven_conflict_colour"}),
        (True, False, "earthquake.usgs.gov", {"hormuz_tanker_traffic", "mining_belt_earthquake"}),
    ]:
        gev = gev_transport(vessels_ok=vessels_ok, quakes_ok=quakes_ok)
        hosts = []
        def handler(request):
            if request.url.path == "/mcp":
                return gev.handle_request(request)
            hosts.append(request.url.host)
            return direct.handle_request(request)
        status = run(_REAL_MACRO_BRIDGE(transport=httpx.MockTransport(handler)))
        assert status["source"] == "gev+direct-feeds"
        assert hosts == [expected_host]
        kinds = [s["kind"] for s in database.db.angel_trade_macro.docs["latest"]["signals"]]
        assert set(kinds) == expected_kinds
        assert len(kinds) == len(set(kinds))


def test_valid_empty_gev_quakes_do_not_trigger_fallback(env):
    gev = gev_transport()
    def handler(request):
        if request.url.path != "/mcp":
            raise AssertionError("valid empty data must not trigger fallback")
        body = json.loads(request.content)
        if body["params"]["name"] == "get_earthquakes":
            return httpx.Response(200, json={"result": {"structuredContent": {"rows": [], "total": 0}}})
        return gev.handle_request(request)
    status = run(_REAL_MACRO_BRIDGE(transport=httpx.MockTransport(handler)))
    assert status == {"source": "gev", "signals": 1, "saved": True}


def test_bridge_prefers_gev(env):
    status = run(_REAL_MACRO_BRIDGE(transport=combined_transport(gev_up=True)))
    assert status["source"] == "gev"
    assert status["saved"] is True
    doc = database.db.angel_trade_macro.docs["latest"]
    assert doc["source"] == "gev"
    assert {s["symbol"] for s in doc["signals"]} == {"CRUDEOIL", "COPPER"}
    # stored payload passes the router's MacroContext validation
    from app.routers.angel_trade import MacroContext
    MacroContext(**{k: doc[k] for k in ("source", "signals", "note")})
    # and reaches the AI context while fresh
    fresh = run(ai.get_fresh_macro())
    context = ai.build_context({"accounts": [], "totals": {}}, {}, [], macro=fresh)
    assert context["macro_context"]["source"] == "gev"


def test_bridge_falls_back_to_direct_feeds(env):
    status = run(_REAL_MACRO_BRIDGE(transport=combined_transport(gev_up=False)))
    assert status["source"] == "direct-feeds"
    assert status["saved"] is True
    doc = database.db.angel_trade_macro.docs["latest"]
    assert {s["symbol"] for s in doc["signals"]} == {"COPPER", "CRUDEOIL", "GOLD"}


def test_bridge_partial_feed_failure(env):
    # GEV down, GDELT rate-limited: USGS alone still saves.
    status = run(_REAL_MACRO_BRIDGE(
        transport=combined_transport(gev_up=False, gdelt_ok=False)))
    assert status["signals"] == 1
    assert status["saved"] is True
    # everything down: no save, no raise, previous macro left untouched
    run(ai.save_macro_context({"source": "gev", "signals": [
        {"symbol": "GOLD", "kind": "k", "headline": "h"}]}))
    status = run(_REAL_MACRO_BRIDGE(
        transport=combined_transport(gev_up=False, usgs_ok=False, gdelt_ok=False)))
    assert status == {"source": "direct-feeds", "signals": 0, "saved": False}
    assert database.db.angel_trade_macro.docs["latest"]["source"] == "gev"


def test_bridge_never_raises(env, monkeypatch):
    async def broken_save(payload):
        raise RuntimeError("mongo down")
    monkeypatch.setattr(ai, "save_macro_context", broken_save)
    status = run(_REAL_MACRO_BRIDGE(transport=combined_transport(gev_up=True)))
    assert status["saved"] is False


def test_watch_cycle_includes_macro_status(ai_env, monkeypatch):
    from app.scheduler import jobs

    ai_env.accounts.docs["acc1"] = {"_id": "acc1", "client_code": "V12345",
                                    "enabled": True}

    async def fake_refresh_all():
        return {"accounts": [{"id": "acc1", "ok": True}]}

    async def healthy_snapshot(account_id):
        return make_snapshot()

    async def real_bridge(**kw):
        return {"source": "gev", "signals": 2, "saved": True}

    from app.services.angel_one_service import angel_one_monitor
    monkeypatch.setattr(angel_one_monitor, "refresh_all", fake_refresh_all)
    monkeypatch.setattr(angel_one_monitor, "get_cached_snapshot", healthy_snapshot)
    monkeypatch.setattr(macro, "run_macro_bridge", real_bridge)
    result = run(jobs.angel_trade_watch_cycle())
    assert result["macro"] == {"source": "gev", "signals": 2, "saved": True}
    assert result["alerts"]["fired"] == 0


def test_trade_provider_env_override(monkeypatch):
    """TRADE_AI_* env (Alibaba token plan, owner 2026-11-24) wins over the
    shared ERP provider; unset falls back."""
    monkeypatch.setenv("TRADE_AI_BASE_URL",
                       "https://token-plan.example.com/compatible-mode/v1/")
    monkeypatch.setenv("TRADE_AI_API_KEY", "tp-key")
    monkeypatch.delenv("TRADE_AI_MODEL", raising=False)  # local .env may pin one
    provider = run(ai._trade_provider())
    assert provider["source"] == "trade-env"
    assert provider["base_url"] == "https://token-plan.example.com/compatible-mode/v1"
    assert provider["api_key"] == "tp-key"
    assert provider["model"] == "deepseek-v4.1-flash"  # default (owner 2026-11-24)
    monkeypatch.setenv("TRADE_AI_MODEL", "glm-5.2")
    assert run(ai._trade_provider())["model"] == "glm-5.2"
    # bare host gets /v1 appended
    monkeypatch.setenv("TRADE_AI_BASE_URL", "https://token-plan.example.com/compatible-mode")
    assert run(ai._trade_provider())["base_url"].endswith("/compatible-mode/v1")
    # partial config falls back to shared provider
    monkeypatch.delenv("TRADE_AI_API_KEY")
    import app.services.ai_provider_service as provider_mod

    async def fake_provider():
        return {"configured": True, "base_url": "https://shared.test/v1",
                "api_key": "k", "model": "m", "source": "settings"}

    monkeypatch.setattr(provider_mod, "effective_provider", fake_provider)
    assert run(ai._trade_provider())["source"] == "settings"


def test_chat_uses_trade_env_provider(ai_env, monkeypatch):
    monkeypatch.setenv("TRADE_AI_BASE_URL", "https://token-plan.example.com/compatible-mode/v1")
    monkeypatch.setenv("TRADE_AI_API_KEY", "tp-key")
    monkeypatch.setenv("TRADE_AI_MODEL", "qwen3.7-plus")
    capture = []

    def handler(request):
        assert str(request.url) == (
            "https://token-plan.example.com/compatible-mode/v1/chat/completions")
        assert request.headers["Authorization"] == "Bearer tp-key"
        body = json.loads(request.content)
        assert body["model"] == "qwen3.7-plus"
        capture.append(body)
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    result = run(ai.chat([{"role": "user", "content": "compare"}],
                         transport=httpx.MockTransport(handler)))
    assert result["reply"] == "ok"
    assert capture


def test_deepseek_reasoning_headroom(ai_env, monkeypatch):
    """deepseek v4.1 burns completion tokens on reasoning_content first;
    _complete must add headroom so the visible answer is not cut to ''."""
    monkeypatch.setenv("TRADE_AI_BASE_URL", "https://token-plan.example.com/compatible-mode/v1")
    monkeypatch.setenv("TRADE_AI_API_KEY", "tp-key")
    monkeypatch.setenv("TRADE_AI_MODEL", "deepseek-v4.1-flash")
    caps = []

    def handler(request):
        body = json.loads(request.content)
        caps.append(body["max_tokens"])
        return httpx.Response(200, json={"choices": [{"message": {
            "reasoning_content": "thinking...", "content": "advice"}}]})

    result = run(ai.chat([{"role": "user", "content": "how are we"}],
                         transport=httpx.MockTransport(handler)))
    assert result["reply"] == "advice"
    assert caps[0] == 2400 + 4000  # default answer cap + reasoning headroom

    # Non-reasoning models keep the exact caller cap.
    monkeypatch.setenv("TRADE_AI_MODEL", "qwen3.7-plus")
    run(ai.chat([{"role": "user", "content": "hi"}],
                transport=httpx.MockTransport(handler)))
    assert caps[1] == 2400
