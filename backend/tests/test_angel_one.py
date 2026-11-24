"""Angel One SmartAPI multi-account monitor.

Upstream is mocked with httpx.MockTransport using the contract verified
against the vendor SDK (angel-one/smartapi-python) on 2026-11-24. No real
network calls anywhere. Covers: TOTP vectors, credential encryption,
read-only route allowlist, login/renew/expiry flows, snapshot aggregation,
and the admin router (including secret redaction).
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
from app.config import Config
from app.services import angel_one_service as mod
from app.services.angel_one_service import (
    ROUTE_ALL_HOLDING,
    ROUTE_LOGIN,
    ROUTE_ORDER_BOOK,
    ROUTE_POSITION,
    ROUTE_RMS,
    ROUTE_TOKENS,
    ROUTE_TRADE_BOOK,
    AngelOneAuthError,
    AngelOneError,
    AngelOneMonitor,
    AngelOneSession,
    add_account,
    aggregate_summaries,
    decrypt_secret,
    encrypt_secret,
    generate_totp,
    normalize_totp_secret,
    summarize_snapshot,
)

TOTP_SEED = "JBSWY3DPEHPK3PXP"  # base32("Hello!\xde\xad\xbe\xef")-style test seed


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


# ─────────────────────────── fakes ───────────────────────────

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
            async def to_list(self, length=None):
                return docs

        return Cursor()

    async def insert_one(self, doc):
        self.docs[doc["_id"]] = dict(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, query, update, upsert=False):
        key = query.get("_id")
        doc = self.docs.get(key)
        if doc is None and upsert:
            doc = self.docs[key] = dict(query)
        if doc is not None:
            doc.update(update.get("$set") or {})
        return SimpleNamespace(matched_count=int(doc is not None))

    async def delete_one(self, query):
        key = query.get("_id")
        existed = key in self.docs
        self.docs.pop(key, None)
        return SimpleNamespace(deleted_count=int(existed))

    async def count_documents(self, query):
        return sum(1 for d in self.docs.values() if self._match(d, query))

    async def delete_many(self, query):
        keys = [k for k, d in self.docs.items() if self._match(d, query)]
        for k in keys:
            del self.docs[k]
        return SimpleNamespace(deleted_count=len(keys))


FUNDS = {"availablecash": "10000.50", "net": "25000.00", "utiliseddebits": "1500.25",
         "m2munrealized": "-120.00", "m2mrealized": "80.00"}
HOLDINGS = {"holdings": [
    {"tradingsymbol": "RELIANCE-EQ", "quantity": "10", "ltp": "2500.00",
     "profitandloss": "1500.00", "isin": "INE002A01018"},
    {"tradingsymbol": "TCS-EQ", "quantity": "5", "ltp": "3800.00",
     "profitandloss": "-200.00", "isin": "INE467B01029"},
], "totalholding": {"totalholdingvalue": "44000.00"}}
POSITIONS = [
    {"tradingsymbol": "NIFTY28NOV24C", "netqty": "50", "unrealised": "300.00", "realised": "50.00"},
    {"tradingsymbol": "BANKNIFTYFUT", "netqty": "0", "unrealised": "0", "realised": "10.00"},
]
ORDERS = [
    {"orderid": "1", "status": "complete", "tradingsymbol": "RELIANCE-EQ"},
    {"orderid": "2", "status": "open", "tradingsymbol": "TCS-EQ"},
    {"orderid": "3", "status": "trigger pending", "tradingsymbol": "INFY-EQ"},
    {"orderid": "4", "status": "rejected", "tradingsymbol": "SBIN-EQ"},
]
TRADES = [
    {"orderid": "1", "tradingsymbol": "RELIANCE-EQ", "transactiontype": "BUY",
     "fillsize": "10", "fillprice": "2485.00", "exchange": "NSE",
     "filltime": "2026-11-24T10:15:00+05:30"},
    {"orderid": "5", "tradingsymbol": "GOLDM26NOVFUT", "transactiontype": "SELL",
     "fillsize": "1", "fillprice": "72000.00", "exchange": "MCX",
     "filltime": "2026-11-24T18:40:00+05:30"},
]


def make_transport(*, login_fail=False, expire_first_read=False,
                   renew_fail=False, rms_fail=False):
    """SmartAPI mock per the SDK contract: status/data envelope,
    Bearer jwt on /rest/secure, TokenException on expiry."""
    state = {"logins": [], "renews": 0, "reads": {}, "auth_headers": []}

    def ok(data):
        return httpx.Response(200, json={"status": True, "message": "SUCCESS",
                                         "errorcode": "", "data": data})

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        assert request.headers.get("x-privatekey") == "test-api-key"
        assert request.headers.get("x-usertype") == "USER"
        assert request.headers.get("x-sourceid") == "WEB"
        if path == ROUTE_LOGIN:
            body = json.loads(request.content)
            state["logins"].append(body)
            if login_fail:
                return httpx.Response(200, json={
                    "status": False, "message": "Invalid TOTP",
                    "errorcode": "AB1050", "error_type": "LoginException"})
            assert body["clientcode"] == "V12345"
            assert body["password"] == "1234"
            assert len(body["totp"]) == 6 and body["totp"].isdigit()
            return ok({"jwtToken": "jwt-1", "refreshToken": "refresh-1", "feedToken": "feed-1"})
        if path == ROUTE_TOKENS:
            state["renews"] += 1
            if renew_fail:
                return httpx.Response(200, json={
                    "status": False, "message": "Invalid refresh token",
                    "error_type": "TokenException"})
            return ok({"jwtToken": "jwt-2", "refreshToken": "refresh-2", "feedToken": "feed-2"})
        if path.startswith("/rest/secure/"):
            auth = request.headers.get("authorization", "")
            state["auth_headers"].append(auth)
            assert auth.startswith("Bearer jwt-"), f"secure route needs Bearer jwt, got {auth!r}"
            state["reads"][path] = state["reads"].get(path, 0) + 1
            if expire_first_read and state["reads"][path] == 1 and auth == "Bearer jwt-1":
                return httpx.Response(403, json={
                    "status": False, "message": "Token expired",
                    "error_type": "TokenException"})
            if path == ROUTE_RMS:
                if rms_fail:
                    return httpx.Response(200, json={
                        "status": False, "message": "RMS down", "error_type": "GeneralException"})
                return ok(FUNDS)
            if path == ROUTE_ALL_HOLDING:
                return ok(HOLDINGS)
            if path == ROUTE_POSITION:
                return ok(POSITIONS)
            if path == ROUTE_ORDER_BOOK:
                return ok(ORDERS)
            if path == ROUTE_TRADE_BOOK:
                return ok(TRADES)
        raise AssertionError(f"unexpected URL {request.url}")

    return httpx.MockTransport(handler), state


@pytest.fixture
def env(monkeypatch):
    accounts = FakeCollection()
    snapshots = FakeCollection()
    monkeypatch.setattr(database, "db", SimpleNamespace(
        angel_one_accounts=accounts, angel_one_snapshots=snapshots,
        angel_trade_history=FakeCollection(), angel_trade_orders=FakeCollection(),
        angel_trade_trades=FakeCollection()))
    monkeypatch.setattr(Config, "ANGEL_ONE_SECRET", "unit-test-angel-secret", raising=False)
    return SimpleNamespace(accounts=accounts, snapshots=snapshots)


def make_account(env, client_code="V12345"):
    return run(add_account(label="Vraj main", client_code=client_code,
                           api_key="test-api-key", pin="1234", totp_secret=TOTP_SEED))


# ─────────────────────────── TOTP ───────────────────────────

def test_totp_rfc6238_sha1_vector():
    # RFC 6238 test seed "12345678901234567890" = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ.
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert generate_totp(secret, at=59) == "287082"
    assert generate_totp(secret, at=1111111109) == "081804"
    assert generate_totp(secret, at=1234567890) == "005924"


def test_totp_secret_normalization():
    assert normalize_totp_secret("jbsw y3dp-ehpk 3pxp") == TOTP_SEED
    with pytest.raises(ValueError):
        normalize_totp_secret("not base32 !!!")
    with pytest.raises(ValueError):
        normalize_totp_secret("")


def test_totp_window_stable_within_30s():
    assert generate_totp(TOTP_SEED, at=60) == generate_totp(TOTP_SEED, at=89)
    assert generate_totp(TOTP_SEED, at=60) != generate_totp(TOTP_SEED, at=90)


# ─────────────────────────── vault ───────────────────────────

def test_secret_roundtrip_and_wrong_key(env):
    token = encrypt_secret("s3cret")
    assert "s3cret" not in token
    assert decrypt_secret(token) == "s3cret"
    Config.ANGEL_ONE_SECRET = "rotated"
    assert decrypt_secret(token) is None


def test_add_account_encrypts_and_redacts(env):
    account = make_account(env)
    stored = env.accounts.docs[account["id"]]
    assert stored["client_code"] == "V12345"
    assert "1234" not in stored["pin_enc"]
    assert decrypt_secret(stored["pin_enc"]) == "1234"
    assert decrypt_secret(stored["totp_enc"]) == TOTP_SEED
    blob = json.dumps(account)
    for leak in ("pin_enc", "totp_enc", "api_key_enc", "jwt_enc", "refresh_enc", TOTP_SEED):
        assert leak not in blob
    # "1234" can coincide inside a uuid/timestamp, so check fields, not substrings.
    assert set(account) == {"id", "label", "client_code", "enabled", "has_session",
                            "session_at", "last_login_status", "last_error",
                            "created_at", "updated_at"}


def test_add_account_validation(env):
    with pytest.raises(ValueError):
        run(add_account(label="", client_code="V1", api_key="k", pin="abcd", totp_secret=TOTP_SEED))
    with pytest.raises(ValueError):
        run(add_account(label="", client_code="V1", api_key="k", pin="1234", totp_secret="???"))
    make_account(env)
    with pytest.raises(ValueError):
        make_account(env)  # duplicate client code


def test_update_rotating_secrets_drops_session(env):
    account = make_account(env)
    run(mod._persist_session(account["id"], jwt="j", refresh="r", status="ok"))
    updated = run(mod.update_account(account["id"], pin="9999"))
    stored = env.accounts.docs[account["id"]]
    assert stored["jwt_enc"] is None and stored["refresh_enc"] is None
    assert decrypt_secret(stored["pin_enc"]) == "9999"
    assert updated["has_session"] is False


# ─────────────────────────── read-only guarantee ───────────────────────────

def test_order_placement_routes_are_rejected(env):
    session = AngelOneSession(transport=httpx.MockTransport(
        lambda request: pytest.fail("no upstream call may happen for a blocked route")))
    session._api_key = "test-api-key"
    session._jwt = "jwt-1"
    for route in ("/rest/secure/angelbroking/order/v1/placeOrder",
                  "/rest/secure/angelbroking/order/v1/modifyOrder",
                  "/rest/secure/angelbroking/order/v1/cancelOrder",
                  "/gtt-service/rest/secure/angelbroking/gtt/v1/createRule"):
        with pytest.raises(AngelOneError, match="read-only"):
            run(session._request(route, method="POST", payload={}))


# ─────────────────────────── session flows ───────────────────────────

def test_login_then_snapshot(env):
    account = make_account(env)
    transport, state = make_transport()
    monitor = AngelOneMonitor(transport=transport)
    snapshot = run(monitor.fetch_snapshot(account["id"]))
    assert len(state["logins"]) == 1
    assert snapshot["summary"]["holdings_count"] == 2
    assert snapshot["summary"]["holdings_value"] == 44000.0
    assert snapshot["summary"]["holdings_pnl"] == 1300.0
    assert snapshot["summary"]["day_pnl"] == 360.0
    assert snapshot["summary"]["positions_count"] == 1
    assert snapshot["summary"]["open_orders_count"] == 2
    assert snapshot["summary"]["available_cash"] == 10000.5
    # tokens persisted encrypted
    stored = env.accounts.docs[account["id"]]
    assert stored["jwt_enc"] and "jwt-1" not in stored["jwt_enc"]
    assert decrypt_secret(stored["jwt_enc"]) == "jwt-1"
    assert stored["last_login_status"] == "ok"


def test_stored_session_reused_no_second_login(env):
    account = make_account(env)
    transport, state = make_transport()
    monitor = AngelOneMonitor(transport=transport)
    run(monitor.fetch_snapshot(account["id"]))
    run(monitor.fetch_snapshot(account["id"]))
    assert len(state["logins"]) == 1, "fresh stored jwt must be reused"


def test_expired_jwt_renews_via_refresh_token(env):
    account = make_account(env)
    transport, state = make_transport(expire_first_read=True)
    monitor = AngelOneMonitor(transport=transport)
    snapshot = run(monitor.fetch_snapshot(account["id"]))
    assert state["renews"] >= 1
    assert snapshot["summary"]["holdings_count"] == 2
    assert len(state["logins"]) == 1, "renew should avoid a full re-login"


def test_stale_session_full_relogin(env):
    account = make_account(env)
    stored = env.accounts.docs[account["id"]]
    stored["jwt_enc"] = encrypt_secret("jwt-old")
    stored["session_at"] = time.time() - mod.SESSION_MAX_AGE_SECONDS - 10
    transport, state = make_transport(renew_fail=True)
    monitor = AngelOneMonitor(transport=transport)
    run(monitor.fetch_snapshot(account["id"]))
    assert len(state["logins"]) == 1


def test_login_failure_marks_account_error(env):
    account = make_account(env)
    transport, _ = make_transport(login_fail=True)
    monitor = AngelOneMonitor(transport=transport)
    with pytest.raises(AngelOneAuthError, match="Invalid TOTP"):
        run(monitor.fetch_snapshot(account["id"]))
    stored = env.accounts.docs[account["id"]]
    assert stored["last_login_status"] == "error"
    assert "Invalid TOTP" in stored["last_error"]
    assert stored["jwt_enc"] is None


def test_partial_failure_keeps_other_sections(env):
    account = make_account(env)
    transport, _ = make_transport(rms_fail=True)
    monitor = AngelOneMonitor(transport=transport)
    snapshot = run(monitor.fetch_snapshot(account["id"]))
    assert snapshot["errors"]["funds"] == "RMS down"
    assert snapshot["funds"] is None
    assert snapshot["summary"]["holdings_count"] == 2  # rest still fetched


def test_refresh_all_isolates_failures(env):
    good = make_account(env, "V12345")
    bad = make_account(env, "B99999")
    # Bad account: undecryptable credentials.
    env.accounts.docs[bad["id"]]["pin_enc"] = "garbage"
    transport, _ = make_transport()
    monitor = AngelOneMonitor(transport=transport)
    monkey_sleep = mod.ACCOUNT_SPACING_SECONDS
    mod.ACCOUNT_SPACING_SECONDS = 0
    try:
        result = run(monitor.refresh_all())
    finally:
        mod.ACCOUNT_SPACING_SECONDS = monkey_sleep
    by_code = {r["client_code"]: r for r in result["accounts"]}
    assert by_code["V12345"]["ok"] is True
    assert by_code["B99999"]["ok"] is False
    assert result["totals"]["accounts_count"] == 1
    assert result["totals"]["holdings_value"] == 44000.0


# ─────────────────────────── pure aggregation ───────────────────────────

def test_summarize_handles_nulls_and_garbage():
    summary = summarize_snapshot(None, None, None, None)
    assert summary["holdings_value"] == 0
    summary = summarize_snapshot({"availablecash": None},
                                 [{"ltp": "abc", "quantity": "3"}], [], [])
    assert summary["holdings_value"] == 0
    assert summary["holdings_count"] == 1


def test_position_avgs_carryforward_fallback():
    from app.services.angel_one_service import position_avgs
    # intraday averages win when present
    assert position_avgs({"buyavgprice": "100", "cfbuyavgprice": "90",
                          "sellavgprice": "105"}) == (100.0, 105.0)
    # MCX carryforward: zeros fall back to cf fields
    assert position_avgs({"buyavgprice": "0.0", "cfbuyavgprice": "180287.54",
                          "sellavgprice": "0.0", "cfsellavgprice": "0.0"}) == (180287.54, 0.0)
    # missing/garbage stays 0
    assert position_avgs({}) == (0.0, 0.0)
    assert position_avgs({"buyavgprice": "abc"}) == (0.0, 0.0)


def test_aggregate_summaries():
    s = summarize_snapshot(FUNDS, HOLDINGS["holdings"], POSITIONS, ORDERS)
    totals = aggregate_summaries([s, s])
    assert totals["accounts_count"] == 2
    assert totals["holdings_value"] == 88000.0
    assert totals["open_orders_count"] == 4


# ─────────────────────────── router ───────────────────────────

@pytest.fixture
def client(env, monkeypatch):
    from app.routers import angel_one as router_mod

    transport, state = make_transport()
    monitor = AngelOneMonitor(transport=transport)
    monkeypatch.setattr(router_mod.svc, "angel_one_monitor", monitor)

    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    admin_dep = router_mod._admin
    app.dependency_overrides[admin_dep] = lambda: {"username": "admin", "role": "admin"}
    with TestClient(app) as test_client:
        yield SimpleNamespace(http=test_client, state=state, router_mod=router_mod)


ACCOUNT_BODY = {"label": "Vraj main", "client_code": "V12345",
                "api_key": "test-api-key", "pin": "1234", "totp_secret": TOTP_SEED}


def test_create_account_runs_login_test(client):
    response = client.http.post("/api/angel-one/accounts", json=ACCOUNT_BODY)
    assert response.status_code == 200
    body = response.json()
    assert body["login_test"]["ok"] is True
    assert body["login_test"]["summary"]["holdings_count"] == 2
    blob = response.text
    for leak in (TOTP_SEED, '"1234"', "test-api-key", "jwt-1"):
        assert leak not in blob


def test_accounts_summary_and_detail(client):
    created = client.http.post("/api/angel-one/accounts", json=ACCOUNT_BODY).json()
    listing = client.http.get("/api/angel-one/accounts").json()
    assert listing["totals"]["accounts_count"] == 1
    assert listing["accounts"][0]["account"]["client_code"] == "V12345"
    detail = client.http.get(f"/api/angel-one/accounts/{created['id']}").json()
    assert detail["snapshot"]["summary"]["holdings_value"] == 44000.0
    assert "pin_enc" not in response_text(detail)
    assert "jwt_enc" not in response_text(detail)


def response_text(obj):
    return json.dumps(obj)


def test_mass_assignment_rejected(client):
    body = dict(ACCOUNT_BODY, jwt_enc="hack", is_admin=True)
    assert client.http.post("/api/angel-one/accounts", json=body).status_code == 422


def test_refresh_and_delete(client):
    created = client.http.post("/api/angel-one/accounts", json=ACCOUNT_BODY).json()
    refreshed = client.http.post(f"/api/angel-one/accounts/{created['id']}/refresh")
    assert refreshed.status_code == 200
    assert refreshed.json()["summary"]["orders_count"] == 4
    all_result = client.http.post("/api/angel-one/refresh-all").json()
    assert all_result["accounts"][0]["ok"] is True
    deleted = client.http.delete(f"/api/angel-one/accounts/{created['id']}")
    assert deleted.status_code == 200
    assert client.http.get(f"/api/angel-one/accounts/{created['id']}").status_code == 404


def test_disable_account_excludes_from_refresh(client, env):
    created = client.http.post("/api/angel-one/accounts", json=ACCOUNT_BODY).json()
    client.http.patch(f"/api/angel-one/accounts/{created['id']}", json={"enabled": False})
    result = client.http.post("/api/angel-one/refresh-all").json()
    assert result["accounts"] == []
    assert result["totals"]["accounts_count"] == 0


def test_routes_require_admin(env):
    """Without the override the real role dependency must reject staff."""
    from app.dependencies import get_current_user
    from app.routers import angel_one as router_mod

    app = FastAPI()
    app.include_router(router_mod.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"username": "staff", "role": "staff"}
    with TestClient(app) as test_client:
        assert test_client.get("/api/angel-one/accounts").status_code == 403
        assert test_client.post("/api/angel-one/refresh-all").status_code == 403
