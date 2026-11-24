"""World-vs-portfolio compare: commodity root parsing, exposure aggregation,
signal linking, and the admin-only /macro-compare router contract.
Pure-function tests + FakeCollection env mirroring test_angel_trade.py.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import database
from app.services import angel_trade_compare as compare


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


class FakeCollection:
    def __init__(self):
        self.docs = {}

    async def find_one(self, query, projection=None):
        for doc in self.docs.values():
            if all(doc.get(k) == v for k, v in query.items()):
                return dict(doc)
        return None


def test_commodity_root_parsing():
    assert compare.commodity_root("GOLDM24DECFUT", "MCX") == "GOLDM"
    assert compare.commodity_root("CRUDEOIL25JANFUT", "MCX") == "CRUDEOIL"
    assert compare.commodity_root("NATURALGAS25JANFUT", "MCX") == "NATURALGAS"
    assert compare.commodity_root("SILVERMIC26FEBFUT", "MCX") == "SILVERMIC"
    assert compare.commodity_root("COPPER25JANFUT", "MCX") == "COPPER"
    assert compare.commodity_root("GOLD", "MCX") == "GOLD"
    # equity never masquerades as commodity
    assert compare.commodity_root("GOLDBEES-EQ", "NSE") is None
    assert compare.commodity_root("RELIANCE-EQ", "NSE") is None
    assert compare.commodity_root("SILVERBEES-EQ", "NSE") is None
    assert compare.commodity_root("", "MCX") is None
    assert compare.commodity_root(None) is None


def test_equity_symbol_parsing():
    assert compare.equity_symbol("RELIANCE-EQ", "NSE") == "RELIANCE"
    assert compare.equity_symbol("TCS-EQ", "BSE") == "TCS"
    assert compare.equity_symbol("GOLDBEES-EQ", "NSE") == "GOLDBEES"
    assert compare.equity_symbol("GOLDM24DECFUT", "MCX") is None
    assert compare.equity_symbol("-EQ", "NSE") is None
    assert compare.equity_symbol(None) is None


def snap(holdings=(), positions=()):
    return {"holdings": list(holdings), "positions": list(positions)}


def test_build_exposure_aggregates_across_accounts():
    snapshots = {
        "a1": snap(holdings=[{"tradingsymbol": "GOLDM24DECFUT", "exchange": "MCX",
                              "ltp": "70000", "quantity": "2", "profitandloss": "1500"},
                             {"tradingsymbol": "RELIANCE-EQ", "exchange": "NSE",
                              "ltp": "1300", "quantity": "10", "profitandloss": "200"}],
                   positions=[{"tradingsymbol": "CRUDEOIL25JANFUT", "exchange": "MCX",
                               "netqty": "1", "unrealised": "-800", "realised": "100"},
                              {"tradingsymbol": "GOLDM24DECFUT", "exchange": "MCX",
                               "netqty": "0", "unrealised": "999"}]),
        "a2": snap(holdings=[{"tradingsymbol": "GOLD25FEBFUT", "exchange": "MCX",
                              "ltp": "72000", "quantity": "1", "profitandloss": "-300"}]),
    }
    accounts = {"a1": {"label": "Vraj main"}, "a2": {"label": "Papa"}}
    rows = compare.build_exposure(snapshots, accounts)
    by = {r["symbol"]: r for r in rows}
    assert set(by) == {"GOLDM", "CRUDEOIL", "GOLD", "RELIANCE"}  # zero-qty skipped
    assert by["RELIANCE"]["kind"] == "equity"
    assert by["RELIANCE"]["market_value"] == 13000.0
    assert by["GOLDM"]["kind"] == "commodity"
    assert by["GOLDM"]["market_value"] == 140000.0
    assert by["GOLDM"]["unrealised"] == 1500.0
    assert by["CRUDEOIL"]["unrealised"] == -700.0
    assert by["CRUDEOIL"]["positions"] == 1
    assert by["GOLD"]["accounts"] == ["Papa"]
    assert rows[0]["symbol"] == "GOLDM"  # sorted by market value desc
    assert compare.build_exposure({}, {}) == []
    assert compare.build_exposure({"a1": None}, {}) == []


def test_link_signals_aliases_and_uncovered():
    exposure = compare.build_exposure({
        "a1": snap(holdings=[
            {"tradingsymbol": "SILVERM25MARFUT", "exchange": "MCX",
             "ltp": "90000", "quantity": "1", "profitandloss": "0"},
            {"tradingsymbol": "ZINC25JANFUT", "exchange": "MCX",
             "ltp": "280", "quantity": "100", "profitandloss": "0"}]),
    }, {"a1": {"label": "Vraj main"}})
    signals = [
        {"symbol": "GOLD", "kind": "safe_haven_conflict_colour", "headline": "h",
         "severity": "medium"},
        {"symbol": "CRUDEOIL", "kind": "gulf_conflict_coverage", "headline": "h2",
         "severity": "info"},
    ]
    links, uncovered = compare.link_signals(signals, exposure)
    gold_link = links[0]
    assert gold_link["covered"] is True
    assert gold_link["exposed"][0]["symbol"] == "SILVERM"  # GOLD colour covers silver
    assert links[1]["covered"] is False                    # no crude held
    assert uncovered == ["ZINC"]
    empty_links, empty_unc = compare.link_signals([], exposure)
    assert empty_links == []
    assert set(empty_unc) == {"SILVERM", "ZINC"}


def test_equity_signal_links_to_share():
    exposure = compare.build_exposure({
        "a1": snap(holdings=[{"tradingsymbol": "RELIANCE-EQ", "exchange": "NSE",
                              "ltp": "1300", "quantity": "10", "profitandloss": "0"}]),
    }, {"a1": {"label": "Vraj main"}})
    links, uncovered = compare.link_signals(
        [{"symbol": "RELIANCE", "kind": "news", "headline": "RIL news", "severity": "info"}],
        exposure)
    assert links[0]["covered"] is True
    assert links[0]["exposed"][0]["symbol"] == "RELIANCE"
    assert uncovered == []


@pytest.fixture
def env(monkeypatch):
    macro_col = FakeCollection()
    monkeypatch.setattr(database, "db", SimpleNamespace(angel_trade_macro=macro_col))
    return SimpleNamespace(macro=macro_col)


def test_macro_compare_endpoint(env, monkeypatch):
    import time
    from app.services.angel_one_service import angel_one_monitor

    async def fake_summary():
        return {"accounts": [{"account": {"id": "a1", "label": "Vraj main",
                                          "enabled": True}}], "totals": {}}

    async def fake_cached(account_id):
        return snap(holdings=[{"tradingsymbol": "CRUDEOIL25JANFUT", "exchange": "MCX",
                               "ltp": "6000", "quantity": "10", "profitandloss": "-500"}])

    monkeypatch.setattr(angel_one_monitor, "summary", fake_summary)
    monkeypatch.setattr(angel_one_monitor, "get_cached_snapshot", fake_cached)
    env.macro.docs["latest"] = {
        "_id": "latest", "source": "direct-feeds",
        "received_at_epoch": time.time(), "received_at": "now",
        "signals": [{"symbol": "CRUDEOIL", "kind": "gulf_conflict_coverage",
                     "headline": "Gulf tension", "severity": "medium"}],
    }
    result = run(compare.macro_compare())
    assert result["macro"]["source"] == "direct-feeds"
    assert result["exposure"][0]["symbol"] == "CRUDEOIL"
    assert result["exposure"][0]["market_value"] == 60000.0
    assert result["links"][0]["covered"] is True
    assert result["links"][0]["exposed"][0]["accounts"] == ["Vraj main"]
    assert result["uncovered_symbols"] == []

    # stale macro -> null macro, exposure still present, nothing covered
    env.macro.docs["latest"]["received_at_epoch"] = time.time() - 7 * 3600
    result = run(compare.macro_compare())
    assert result["macro"] is None
    assert result["exposure"]
    assert result["links"] == []
    assert result["uncovered_symbols"] == ["CRUDEOIL"]


def test_macro_compare_requires_admin(env):
    from app.dependencies import get_current_user
    from app.routers import angel_trade as router_mod

    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"username": "staff", "role": "staff"}
    with TestClient(app) as client:
        assert client.get("/api/angel-trade/macro-compare").status_code == 403