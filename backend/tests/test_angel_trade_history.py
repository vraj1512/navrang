"""Append-only trade history: snapshot series, order/fill upserts, purge,
History API contract, and the AI learning digest. All I/O is FakeCollection
(mirrors test_angel_one.py); no network, no real Mongo.
"""
import asyncio
import time
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app import database
from app.services import angel_trade_history as hist
from app.services import angel_trade_ai as ai


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


class FakeCollection:
    def __init__(self):
        self.docs = {}
        self._next = 0

    def _match(self, doc, query):
        for k, v in query.items():
            if isinstance(v, dict) and "$gte" in v:
                if not (doc.get(k) is not None and doc.get(k) >= v["$gte"]):
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def _key(self, query):
        return tuple(sorted((k, str(v)) for k, v in query.items()))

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

    async def update_one(self, query, update, upsert=False):
        existing = await self.find_one(query)
        if existing is None and upsert:
            doc = dict(query)
            doc.update(update.get("$setOnInsert") or {})
            doc.update(update.get("$set") or {})
            self._next += 1
            doc.setdefault("_id", f"auto{self._next}")
            self.docs[doc["_id"]] = doc
            return SimpleNamespace(matched_count=0)
        if existing is not None:
            self.docs[existing["_id"]].update(update.get("$set") or {})
        return SimpleNamespace(matched_count=int(existing is not None))

    async def delete_many(self, query):
        keys = [k for k, d in self.docs.items() if self._match(d, query)]
        for k in keys:
            del self.docs[k]
        return SimpleNamespace(deleted_count=len(keys))


@pytest.fixture
def env(monkeypatch):
    history = FakeCollection()
    orders = FakeCollection()
    trades = FakeCollection()
    monkeypatch.setattr(database, "db", SimpleNamespace(
        angel_trade_history=history, angel_trade_orders=orders,
        angel_trade_trades=trades))
    return SimpleNamespace(history=history, orders=orders, trades=trades)


def make_snapshot(epoch=None, **summary):
    s = {"net": 25000.0, "available_cash": 10000.0, "day_pnl": 0.0,
         "holdings_value": 44000.0, "holdings_pnl": 1300.0}
    s.update(summary)
    return {
        "fetched_at": "2026-11-24T10:00:00+05:30",
        "fetched_at_epoch": epoch if epoch is not None else time.time(),
        "funds": {"availablecash": "10000", "net": "25000", "utiliseddebits": "1500",
                  "m2munrealized": "-120", "m2mrealized": "80"},
        "holdings": [{"tradingsymbol": "RELIANCE-EQ", "exchange": "NSE",
                      "quantity": "10", "averageprice": "2400", "ltp": "2500",
                      "profitandloss": "1000", "isin": "SECRET-NOISE"}],
        "positions": [{"tradingsymbol": "GOLDM26NOVFUT", "exchange": "MCX",
                       "netqty": "1", "buyavgprice": "71000", "sellavgprice": "0",
                       "unrealised": "500", "realised": "0"},
                      {"tradingsymbol": "FLAT", "netqty": "0"}],
        "orders": [{"orderid": "o1", "tradingsymbol": "RELIANCE-EQ", "status": "open",
                    "transactiontype": "BUY", "quantity": "10", "price": "2480"}],
        "summary": s,
        "errors": {},
    }


# ─────────────────────────── writers ───────────────────────────

def test_record_snapshot_stores_compact_point(env):
    snap = make_snapshot()
    run(hist.record_snapshot("acc1", "V12345", "Vraj", snap))
    assert len(env.history.docs) == 1
    doc = next(iter(env.history.docs.values()))
    assert doc["account_id"] == "acc1"
    assert doc["summary"]["holdings_value"] == 44000.0
    assert doc["funds"]["net"] == 25000.0
    # compact holdings: only whitelisted keys, no raw noise
    assert "isin" not in doc["holdings"][0]
    # flat positions dropped
    assert [p["tradingsymbol"] for p in doc["positions"]] == ["GOLDM26NOVFUT"]
    # order book rows persisted too
    assert len(env.orders.docs) == 1


def test_record_snapshot_carryforward_basis_and_full_funds(env):
    """MCX CARRYFORWARD lots report buyavgprice 0; history must keep the real
    cfbuyavgprice basis, LTP/expiry and the wider funds detail."""
    snap = make_snapshot()
    snap["funds"].update({"utilisedpayout": "25267.355", "collateral": "0",
                          "availablelimitmargin": "-20912.54"})
    snap["positions"] = [{
        "tradingsymbol": "SILVERMIC26FEB27FUT", "exchange": "MCX", "netqty": "14",
        "buyavgprice": "0.0", "sellavgprice": "0.0",
        "cfbuyavgprice": "180287.54", "cfsellavgprice": "0.0",
        "ltp": "157003.0", "expirydate": "26FEB2027",
        "producttype": "CARRYFORWARD", "lotsize": "1",
        "unrealised": "-325983.56", "realised": "-0.00"}]
    run(hist.record_snapshot("acc1", "V12345", "Vraj", snap))
    doc = next(iter(env.history.docs.values()))
    pos = doc["positions"][0]
    assert pos["buyavgprice"] == 180287.54
    assert pos["ltp"] == "157003.0"
    assert pos["expirydate"] == "26FEB2027"
    assert pos["producttype"] == "CARRYFORWARD"
    assert doc["funds"]["utilisedpayout"] == 25267.355
    assert doc["funds"]["availablelimitmargin"] == -20912.54
    assert doc["funds"]["collateral"] == 0.0


def test_record_snapshot_idempotent_per_fetch(env):
    snap = make_snapshot(epoch=1000.0)
    run(hist.record_snapshot("acc1", "V12345", "Vraj", snap))
    run(hist.record_snapshot("acc1", "V12345", "Vraj", snap))
    assert len(env.history.docs) == 1


def test_order_upsert_keeps_first_seen_updates_status(env):
    run(hist.record_orders("acc1", "V12345", "Vraj",
                           [{"orderid": "o1", "status": "open"}]))
    first = next(iter(env.orders.docs.values()))["first_seen_epoch"]
    run(hist.record_orders("acc1", "V12345", "Vraj",
                           [{"orderid": "o1", "status": "complete"}]))
    assert len(env.orders.docs) == 1
    doc = next(iter(env.orders.docs.values()))
    assert doc["status"] == "complete"
    assert doc["first_seen_epoch"] == first


def test_fill_dedupe_by_identity(env):
    fill = {"orderid": "o1", "filltime": "2026-11-24T10:15:00+05:30",
            "fillsize": "10", "fillprice": "2485", "transactiontype": "BUY",
            "tradingsymbol": "RELIANCE-EQ"}
    assert run(hist.record_trades("acc1", "V12345", "Vraj", [fill, fill])) == 2
    assert len(env.trades.docs) == 1
    # partial fill of same order at same time/price but different size = new row
    partial = dict(fill, fillsize="5")
    run(hist.record_trades("acc1", "V12345", "Vraj", [partial]))
    assert len(env.trades.docs) == 2


def test_fill_identity_canonical_for_numeric_values(env):
    fill = {"orderid": "o1", "filltime": "2026-11-24T10:15:00+05:30",
            "fillsize": 10, "fillprice": 2485.5, "transactiontype": "BUY",
            "tradingsymbol": "RELIANCE-EQ"}
    run(hist.record_trades("acc1", "V12345", "Vraj", [fill]))
    # Re-delivery with equivalent numeric/string spellings must match the
    # stored identity instead of inserting a duplicate row.
    run(hist.record_trades("acc1", "V12345", "Vraj",
                           [dict(fill, fillsize=10.0, fillprice="2485.50")]))
    run(hist.record_trades("acc1", "V12345", "Vraj",
                           [dict(fill, fillsize="10.00", fillprice=2485.5)]))
    run(hist.record_trades("acc1", "V12345", "Vraj",
                           [dict(fill, fillsize="10", fillprice="2485.5")]))
    assert len(env.trades.docs) == 1
    doc = next(iter(env.trades.docs.values()))
    assert doc["fillsize"] == "10"
    assert doc["fillprice"] == "2485.5"
    assert doc["orderid"] == "o1"


def test_fill_upgrade_updates_legacy_string_identity_in_place(env):
    legacy = {"_id": "legacy-string", "account_id": "acc1", "orderid": "o1",
              "filltime": "2026-11-24T10:15:00+05:30", "fillsize": "10",
              "fillprice": "2485.00", "first_seen_epoch": 111.0}
    env.trades.docs[legacy["_id"]] = dict(legacy)
    fill = {"orderid": "o1", "filltime": "2026-11-24T10:15:00+05:30",
            "fillsize": "10", "fillprice": "2485.00", "transactiontype": "BUY"}
    run(hist.record_trades("acc1", "V12345", "Vraj", [fill]))
    assert len(env.trades.docs) == 1
    doc = env.trades.docs["legacy-string"]
    assert doc["fillsize"] == "10"
    assert doc["fillprice"] == "2485"
    assert doc["first_seen_epoch"] == 111.0


def test_fill_upgrade_updates_legacy_numeric_identity_in_place(env):
    legacy = {"_id": "legacy-numeric", "account_id": "acc1", "orderid": "o2",
              "filltime": "2026-11-24T10:16:00+05:30", "fillsize": 10,
              "fillprice": 2485.5, "first_seen_epoch": 222.0}
    env.trades.docs[legacy["_id"]] = dict(legacy)
    fill = {"orderid": "o2", "filltime": "2026-11-24T10:16:00+05:30",
            "fillsize": 10, "fillprice": 2485.5, "transactiontype": "BUY"}
    run(hist.record_trades("acc1", "V12345", "Vraj", [fill]))
    assert len(env.trades.docs) == 1
    doc = env.trades.docs["legacy-numeric"]
    assert doc["fillsize"] == "10"
    assert doc["fillprice"] == "2485.5"
    assert doc["first_seen_epoch"] == 222.0


class RacingTradesCollection(FakeCollection):
    """Simulates a concurrent writer winning the upsert insert race once."""

    def __init__(self):
        super().__init__()
        self.races_left = 1
        self.raced_first_seen = None

    async def update_one(self, query, update, upsert=False):
        if upsert and self.races_left:
            self.races_left -= 1
            await FakeCollection.update_one(self, query, update, upsert=True)
            stored = await self.find_one(query)
            self.raced_first_seen = stored.get("first_seen_epoch")
            raise DuplicateKeyError("E11000 duplicate key error", 11000)
        return await super().update_one(query, update, upsert=upsert)


def test_fill_upsert_recovers_from_duplicate_key_race(env):
    racing = RacingTradesCollection()
    database.db.angel_trade_trades = racing
    fill = {"orderid": "o1", "filltime": "2026-11-24T10:15:00+05:30",
            "fillsize": 10, "fillprice": 2485.0, "transactiontype": "BUY"}
    later = dict(fill, orderid="o2", filltime="2026-11-24T10:16:00+05:30")
    written = run(hist.record_trades("acc1", "V12345", "Vraj", [fill, later]))
    assert written == 2
    assert len(racing.docs) == 2
    assert {d["orderid"] for d in racing.docs.values()} == {"o1", "o2"}
    raced = next(d for d in racing.docs.values() if d["orderid"] == "o1")
    # Retry updated the winning row in place, keeping its first_seen stamp.
    assert raced["first_seen_epoch"] == racing.raced_first_seen
    assert raced["fillsize"] == "10"
    assert raced["fillprice"] == "2485"


def test_garbage_rows_skipped(env):
    assert run(hist.record_orders("a", "C", "L", [None, "x", {}, {"orderid": ""}])) == 0
    assert run(hist.record_trades("a", "C", "L", [None, {}, {"orderid": ""}])) == 0


def test_history_write_failure_never_raises(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot()))  # no raise
    assert run(hist.record_orders("a", "C", "L", [{"orderid": "x"}])) == 0


def test_purge_account_removes_all_three(env):
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot()))
    run(hist.record_trades("acc1", "V12345", "Vraj",
                           [{"orderid": "o1", "filltime": "t", "fillsize": "1", "fillprice": "2"}]))
    run(hist.record_snapshot("acc2", "B999", "Vivek", make_snapshot(epoch=time.time() + 1)))
    run(hist.purge_account("acc1"))
    assert all(d["account_id"] == "acc2" for d in env.history.docs.values())
    # acc2's snapshot also upserted order o1; only acc1's order row may vanish.
    assert all(d["account_id"] == "acc2" for d in env.orders.docs.values())
    assert env.trades.docs == {}


# ─────────────────────────── readers ───────────────────────────

def test_history_feed_series_oldest_first_and_windowed(env):
    now = time.time()
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot(epoch=now - 100)))
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot(epoch=now - 50, day_pnl=200.0)))
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot(epoch=now - 40 * 24 * 3600)))
    feed = run(hist.history_feed(days=30))
    assert feed["days"] == 30
    epochs = [p["fetched_at_epoch"] for p in feed["snapshots"]]
    assert epochs == sorted(epochs)
    assert len(epochs) == 2  # 40-day-old point outside window


def test_history_feed_account_filter(env):
    now = time.time()
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot(epoch=now)))
    run(hist.record_snapshot("acc2", "B999", "Vivek", make_snapshot(epoch=now + 1)))
    feed = run(hist.history_feed("acc2"))
    assert {p["account_id"] for p in feed["snapshots"]} == {"acc2"}


def test_history_feed_strips_internal_fields(env):
    run(hist.record_orders("acc1", "V12345", "Vraj", [{"orderid": "o1", "status": "open"}]))
    feed = run(hist.history_feed())
    row = feed["orders"][0]
    assert "_id" not in row and "first_seen_epoch" not in row and "last_seen_epoch" not in row


# ─────────────────────────── AI digest ───────────────────────────

def test_digest_daily_rollup_last_point_of_day_wins():
    from datetime import datetime, timedelta, timezone
    ist = timezone(timedelta(hours=5, minutes=30))
    morning = datetime(2026, 11, 24, 10, 0, tzinfo=ist).timestamp()
    evening = datetime(2026, 11, 24, 22, 0, tzinfo=ist).timestamp()
    series = [
        {"client_code": "V12345", "fetched_at_epoch": morning,
         "summary": {"net": 25000.0, "day_pnl": 100.0, "holdings_value": 44000.0}},
        {"client_code": "V12345", "fetched_at_epoch": evening,
         "summary": {"net": 26000.0, "day_pnl": -500.0, "holdings_value": 44500.0}},
    ]
    digest = hist.build_digest(series, [], [])
    assert len(digest["daily"]) == 1
    day = digest["daily"][0]
    assert day["date"] == "2026-11-24"
    assert day["family_day_pnl"] == -500.0  # evening reading, not morning
    assert day["family_net"] == 26000.0


def test_digest_fills_and_order_outcomes():
    trades = [
        {"transactiontype": "BUY", "fillsize": "10", "fillprice": "2485",
         "filltime": "2026-11-24T10:15:00+05:30", "account_label": "Vraj",
         "tradingsymbol": "RELIANCE-EQ"},
        {"transactiontype": "SELL", "fillsize": "1", "fillprice": "72000",
         "filltime": "2026-11-24T18:40:00+05:30", "account_label": "Vraj",
         "tradingsymbol": "GOLDM26NOVFUT"},
    ]
    orders = [{"status": "rejected"}, {"status": "rejected"}, {"status": "complete"}]
    digest = hist.build_digest([], orders, trades)
    assert digest["order_status_counts"] == {"rejected": 2, "complete": 1}
    day = digest["fills_by_day"]["2026-11-24"]
    assert day["fills"] == 2
    assert day["buy_value"] == 24850.0
    assert day["sell_value"] == 72000.0
    assert len(digest["recent_fills"]) == 2


def test_digest_none_when_no_history(env):
    assert run(hist.history_digest()) is None


def test_digest_present_with_data(env):
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot()))
    digest = run(hist.history_digest())
    assert digest is not None
    assert digest["window_days"] == hist.DIGEST_DAYS
    assert digest["daily"]


def test_build_context_includes_history_only_when_present():
    summary = {"accounts": [], "totals": {}}
    assert "history" not in ai.build_context(summary, {}, [])
    ctx = ai.build_context(summary, {}, [], history={"daily": [{"date": "2026-11-24"}]})
    assert ctx["history"]["daily"][0]["date"] == "2026-11-24"


def test_context_trades_are_secret_free_and_compact():
    summary = {"accounts": [{"account": {"id": "acc1", "client_code": "V12345",
                                         "label": "Vraj", "enabled": True}}], "totals": {}}
    snap = make_snapshot()
    snap["trades"] = [{"tradingsymbol": "RELIANCE-EQ", "transactiontype": "BUY",
                       "fillsize": "10", "fillprice": "2485", "exchange": "NSE",
                       "filltime": "2026-11-24T10:15:00+05:30", "internal": "noise"}]
    ctx = ai.build_context(summary, {"acc1": snap}, [])
    trade = ctx["accounts"][0]["trades"][0]
    assert trade["fillprice"] == "2485"
    assert "internal" not in trade


def test_system_prompt_teaches_history_learning():
    assert "RECORDED trading history" in ai.SYSTEM_PROMPT
    assert "absence of history is not a signal" in ai.SYSTEM_PROMPT


# ─────────────────────────── router ───────────────────────────

@pytest.fixture
def client(env):
    from app.routers import angel_trade as router_mod
    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[router_mod._admin] = lambda: {"username": "admin", "role": "admin"}
    with TestClient(app) as test_client:
        yield SimpleNamespace(http=test_client, env=env)


def test_history_endpoint_contract(client):
    run(hist.record_snapshot("acc1", "V12345", "Vraj", make_snapshot()))
    body = client.http.get("/api/angel-trade/history").json()
    assert set(body) == {"days", "snapshots", "orders", "trades"}
    assert body["snapshots"][0]["client_code"] == "V12345"
    assert body["orders"][0]["orderid"] == "o1"


def test_history_endpoint_validation(client):
    assert client.http.get("/api/angel-trade/history?days=0").status_code == 422
    assert client.http.get("/api/angel-trade/history?days=400").status_code == 422
    assert client.http.get("/api/angel-trade/history?limit=99999").status_code == 422
    ok = client.http.get("/api/angel-trade/history?days=7&account_id=acc1")
    assert ok.status_code == 200
    assert ok.json()["snapshots"] == []


def test_history_requires_admin(env):
    from app.dependencies import get_current_user
    from app.routers import angel_trade as router_mod
    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"username": "staff", "role": "staff"}
    with TestClient(app) as test_client:
        assert test_client.get("/api/angel-trade/history").status_code == 403
