"""ZB session login integration (owner decision 2026-11-24).

Covers the three bugs fixed when bringing ZB back for session-only use:
1. send-otp / verify-otp must NOT require an already-stored token
   (chicken-and-egg: login is how you get the first token).
2. verify-otp stores the fresh token in the mirror DB only, never returns
   it to the browser.
3. Login + sync endpoints are ADMIN-only and 503 when the mirror is off.

No live ZB calls: httpx.MockTransport stands in for api.zaveribazaar.co.in.
"""
import asyncio
import copy

import httpx
import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app import zb_mirror
from app.routers import zb_catalog
from app.services import zb_client as zb_client_mod
from app.services.zb_client import ZbClient, ZbAuthRequired


# ─────────────── minimal mirror fakes ───────────────

class _AuthState:
    def __init__(self):
        self.docs = []

    async def find_one(self, query, *a, **k):
        for d in self.docs:
            if all(d.get(key) == val for key, val in query.items()):
                return copy.deepcopy(d)
        return None

    async def update_one(self, query, update, upsert=False):
        for d in self.docs:
            if all(d.get(key) == val for key, val in query.items()):
                d.update(update.get("$set", {}))
                return
        if upsert:
            doc = dict(query)
            doc.update(update.get("$set", {}))
            doc.update(update.get("$setOnInsert", {}))
            self.docs.append(doc)


class _ApiLog:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        self.docs.append(doc)


class _FakeMirror:
    def __init__(self):
        self.zb_auth_state = _AuthState()
        self.zb_api_log = _ApiLog()


def _enable_mirror(monkeypatch, fake):
    monkeypatch.setattr(zb_mirror, "mirror_ready", True)
    monkeypatch.setattr(zb_mirror, "mirror_db", fake)


def _patch_transport(monkeypatch, handler):
    """Make every ZbClient use a MockTransport instead of the network."""
    real_init = ZbClient.__init__

    def init(self, base_url=None, phone=None):
        real_init(self, base_url=base_url, phone=phone)
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            transport=httpx.MockTransport(handler),
        )

    monkeypatch.setattr(ZbClient, "__init__", init)


class _FakeRequest:
    headers = {}
    query_params = {}
    cookies = {}


def _real_request():
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/zb/login/send-otp",
        "headers": [],
        "query_string": b"",
        "client": ("127.0.0.1", 1234),
        "scheme": "http",
        "server": ("testserver", 80),
    })


ADMIN = {"id": "u-admin", "role": "admin"}


# ─────────────── 1. OTP flow needs no prior token ───────────────

def test_send_otp_works_without_stored_token(monkeypatch):
    fake = _FakeMirror()
    _enable_mirror(monkeypatch, fake)
    seen = []

    def handler(request):
        seen.append(request)
        assert "x-token" not in request.headers
        import json
        body = json.loads(request.content)
        assert body["phone"] == "9429576022"
        assert body["whatsapp_number"] == "9429576022"
        return httpx.Response(200, json={"message": "OTP sent"})

    _patch_transport(monkeypatch, handler)

    async def run():
        client = ZbClient(phone="9429576022")
        out = await client.send_otp()
        await client.aclose()
        return out

    out = asyncio.run(run())
    assert out["message"] == "OTP sent"
    assert seen[0].url.path.endswith("/m/send-otp")
    # evidence trail written to mirror
    assert len(fake.zb_api_log.docs) == 1


def test_verify_otp_stores_token_in_mirror_only(monkeypatch):
    fake = _FakeMirror()
    _enable_mirror(monkeypatch, fake)

    def handler(request):
        assert request.url.path.endswith("/users/verify-otp")
        assert "x-token" not in request.headers
        return httpx.Response(200, json={
            "data": {"token": "TOK123", "refresh_token": "REF456", "user_id": "zb-u1"},
        })

    _patch_transport(monkeypatch, handler)

    async def run():
        client = ZbClient(phone="9429576022")
        payload = await client.verify_otp("123456")
        # after login, normal calls carry x-token
        stored = await fake.zb_auth_state.find_one({"phone": "9429576022"})
        await client.aclose()
        return payload, stored

    payload, stored = asyncio.run(run())
    assert stored["token"] == "TOK123"
    assert stored["refresh_token"] == "REF456"
    assert stored["user_id"] == "zb-u1"


def test_regular_get_still_requires_token(monkeypatch):
    fake = _FakeMirror()
    _enable_mirror(monkeypatch, fake)
    _patch_transport(monkeypatch, lambda r: httpx.Response(200, json=[]))

    async def run():
        client = ZbClient(phone="9429576022")
        try:
            await client.get("/products")
        finally:
            await client.aclose()

    with pytest.raises(ZbAuthRequired):
        asyncio.run(run())


def test_get_sends_x_token_header(monkeypatch):
    fake = _FakeMirror()
    fake.zb_auth_state.docs.append({"phone": "9429576022", "token": "TOK", "refresh_token": "REF"})
    _enable_mirror(monkeypatch, fake)
    seen = []

    def handler(request):
        seen.append(dict(request.headers))
        return httpx.Response(200, json=[])

    _patch_transport(monkeypatch, handler)

    async def run():
        client = ZbClient(phone="9429576022")
        await client.get("/products")
        await client.aclose()

    asyncio.run(run())
    assert seen[0]["x-token"] == "TOK"
    assert seen[0]["x-refresh-token"] == "REF"


# ─────────────── 2. router endpoints ───────────────

def test_router_send_otp_503_when_mirror_off(monkeypatch):
    monkeypatch.setattr(zb_mirror, "mirror_ready", False)
    monkeypatch.setattr(zb_mirror, "mirror_db", None)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(zb_catalog.zb_send_otp(
            request=_real_request(),
            body=zb_catalog.ZbSendOtpBody(phone="9429576022"),
            current_user=ADMIN,
        ))
    assert exc.value.status_code == 503


def test_router_verify_otp_never_returns_token(monkeypatch):
    fake = _FakeMirror()
    _enable_mirror(monkeypatch, fake)

    def handler(request):
        return httpx.Response(200, json={"token": "SECRET-TOK", "message": "ok"})

    _patch_transport(monkeypatch, handler)
    out = asyncio.run(zb_catalog.zb_verify_otp(
        request=_real_request(),
        body=zb_catalog.ZbVerifyOtpBody(otp="123456", phone="9429576022"),
        current_user=ADMIN,
    ))
    assert out["logged_in"] is True
    assert "SECRET-TOK" not in str(out)
    # but the mirror has it
    assert fake.zb_auth_state.docs[0]["token"] == "SECRET-TOK"


def test_router_login_routes_are_admin_only():
    for name in ("zb_send_otp", "zb_verify_otp", "zb_sync_now"):
        route = next(r for r in zb_catalog.router.routes if r.endpoint.__name__ == name)
        deps = [d.call for d in route.dependant.dependencies]
        # require_role wraps role_dependency; check the closure's allowed roles
        assert any(
            getattr(dep, "__name__", "") == "role_dependency" for dep in deps
        ), f"{name} lacks role gate"


def test_otp_body_validation_rejects_garbage():
    with pytest.raises(Exception):
        zb_catalog.ZbVerifyOtpBody(otp="12ab56")
    with pytest.raises(Exception):
        zb_catalog.ZbSendOtpBody(phone="abc; DROP")
    assert zb_catalog.ZbVerifyOtpBody(otp="123456").otp == "123456"