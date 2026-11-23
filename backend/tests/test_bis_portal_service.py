"""BIS Manak portal client: login flow (csrf/captcha/Jcrypt), voucher
table parsing, session-expiry retry, settings encryption, and the
completed-jobs date guard.

The portal is mocked with httpx.MockTransport using the HTML/JSON shapes
verified live on 2026-11-22. No real network calls anywhere: the captcha
solver is patched to a fixed string.
"""
import asyncio
import base64
import json
from datetime import date
from urllib.parse import parse_qs, quote

import httpx
import pytest

from app import database
from app.config import Config
from app.services import bis_portal_service as mod
from app.services.bis_portal_service import (
    COMPLETED_JOBS_URL,
    GET_CAPTCHA_URL,
    JCRYPT_URL,
    JEWELLER_HOME_URL,
    LOGIN_PAGE_URL,
    LOGIN_POST_URL,
    VOUCHER_URL,
    BisPortalAuthError,
    BisPortalService,
    BisPortalSessionExpired,
    b64_param,
    decode_captcha_body,
    decrypt_password,
    encrypt_password,
    extract_login_fields,
    get_portal_settings,
    js_encode,
    parse_voucher_page,
    save_portal_settings,
)

# ─────────────────────────── fixtures / fakes ───────────────────────────

# getCaptcha body: URL-encoded base64 PNG (verified live contract).
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"CAPTCHAPIXELS" * 128
CAPTCHA_BODY = quote(base64.b64encode(PNG_BYTES).decode("ascii"))


def login_html(csrf="TOKEN12345"):
    # No captcha in the HTML: captcha.js fetches it via POST getCaptcha.
    return f"""<html><body>
    <script src="js/captcha.js"></script>
    <form id="login_frm" action="login" method="post">
      <input type="hidden" id="csrf" name="csrf" value="{csrf}">
      <input type="hidden" id="count" name="count" value="">
      <input type="text" name="email" id="email">
      <input type="password" name="password" id="password">
      <img id="captchaImg" src="">
      <input type="text" id="captcha" name="captcha" maxlength="6">
      <span id="errormsg"></span>
    </form></body></html>"""


HOME_HTML = "<html><body><h1>JewellerHM</h1><a>View Jobs</a></body></html>"
FAILURE_HTML = login_html().replace(
    '<span id="errormsg"></span>',
    '<span id="errormsg">Incorrect Captcha</span>',
)


VOUCHER_HTML = """<html><body>
<table><tr><td>Some Other Table</td><td>No HUID here</td></tr></table>
<div>Delivery Voucher No: <b>2561789</b></div>
<div>Delivery Voucher Date: 17-11-2026 11:36:30</div>
<div>AHC Name : VAB HALLMARKING CENTRE&nbsp; GST No: 24AAAAA0000A1Z5</div>
<table class="table">
 <tr><th>S No.</th><th>Item Category</th><th>No Of Unit</th><th>HUID</th><th>Weight of Article(Gms)</th></tr>
 <tr><td>1</td><td>Mix Ornaments</td><td>1</td><td>FYLYX9</td><td>5.01</td></tr>
 <tr><td>2</td><td>Ring</td><td>1</td><td>ABC123</td><td>NA</td></tr>
 <tr><td>3</td><td>Chain</td><td>2</td><td>ZZZ999</td><td>0</td></tr>
</table>
</body></html>"""

JOBS_JSON = [{
    "dDate": "17/11/2026", "jobNo": "129381705", "jobDate": "16/11/2026",
    "EnrequestNo": b64_param("119828148"), "EnjobNo": b64_param("129381705"),
    "EmaterialCategory": b64_param("Gold"),
    "requestNo": "119828148", "materialCategory": "Gold",
}]


def make_transport(*, login_fail_times=0, first_voucher_expired=False,
                   always_expired=False, bad_job_no=None, expire_via_html=False):
    """Portal mock per the live-verified flow: csrf from eBISLogin HTML,
    captcha via POST getCaptcha (URL-encoded base64 body), login success
    = 200 + JewellerHM, dual-path `sid` cookies (stale "/" + real
    "/MANAK"), JewellerHM context page with "View Jobs".
    expire_via_html: expiry served as 200 login-page HTML instead of a
    sessionExpire redirect."""
    state = {"login_pages": 0, "login_posts": 0, "captchas": 0, "jcrypt": [],
             "vouchers": 0, "homes": 0, "jobs_posts": 0, "posts": [],
             "voucher_cookie_headers": []}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == LOGIN_PAGE_URL:
            state["login_pages"] += 1
            # Fresh csrf per page load; stale root-path sid set here.
            token = f"TOKEN{state['login_pages']}"
            return httpx.Response(200, text=login_html(token),
                                  headers={"content-type": "text/html",
                                           "set-cookie": "sid=STALE; Path=/"})
        if url == GET_CAPTCHA_URL:
            assert request.method == "POST"
            assert request.headers.get("x-requested-with") == "XMLHttpRequest"
            form = parse_qs(request.content.decode())
            assert form["token"] == [f"TOKEN{state['login_pages']}"], \
                "getCaptcha must use the current page's csrf"
            state["captchas"] += 1
            return httpx.Response(200, text=CAPTCHA_BODY)
        if url.startswith(JCRYPT_URL):
            st = request.url.params["stString_p"]
            state["jcrypt"].append(st)
            return httpx.Response(200, text=f"enc({st})")
        if url == LOGIN_POST_URL and request.method == "POST":
            state["login_posts"] += 1
            form = parse_qs(request.content.decode(), keep_blank_values=True)
            state["posts"].append(form)
            if state["login_posts"] <= login_fail_times:
                return httpx.Response(200, text=FAILURE_HTML,
                                      headers={"content-type": "text/html"})
            # 200, NOT a redirect. Real session sid on /MANAK, stale one
            # re-set on "/" (the live cookie quirk).
            return httpx.Response(
                200, text=HOME_HTML,
                headers=[("content-type", "text/html"),
                         ("set-cookie", "sid=STALE; Path=/"),
                         ("set-cookie", "sid=REAL; Path=/MANAK"),
                         ("set-cookie", "window_count_save=1; Path=/MANAK"),
                         ("set-cookie", "hit_count_save=1; Path=/MANAK")],
            )
        if url == JEWELLER_HOME_URL:
            state["homes"] += 1
            cookie = request.headers.get("cookie", "")
            assert "sid=REAL" in cookie and "STALE" not in cookie, \
                "cookie jar must keep only the /MANAK-path sid"
            assert not request.url.params, "JewellerHM needs no query params"
            return httpx.Response(200, text=HOME_HTML,
                                  headers={"content-type": "text/html"})
        if url.startswith(VOUCHER_URL):
            state["vouchers"] += 1
            cookie = request.headers.get("cookie", "")
            state["voucher_cookie_headers"].append(cookie)
            assert "sid=REAL" in cookie and "STALE" not in cookie, \
                "voucher fetch must send only the /MANAK-path sid"
            if always_expired or (first_voucher_expired and state["vouchers"] == 1):
                if expire_via_html:
                    return httpx.Response(200, text=login_html("EXPIRED"),
                                          headers={"content-type": "text/html"})
                return httpx.Response(
                    302, headers={"location": "/MANAK/sessionExpire"}, request=request)
            job_b64 = request.url.params["jobNo"]
            if bad_job_no and base64.b64decode(job_b64).decode() == bad_job_no:
                return httpx.Response(500, text="boom")
            return httpx.Response(200, text=VOUCHER_HTML,
                                  headers={"content-type": "text/html"})
        if url == COMPLETED_JOBS_URL:
            state["jobs_posts"] += 1
            form = parse_qs(request.content.decode())
            state["posts"].append(form)
            return httpx.Response(200, json=JOBS_JSON)
        if request.url.path == "/MANAK/sessionExpire":
            return httpx.Response(302, headers={"location": "/MANAK/eBISLogin"},
                                  request=request)
        raise AssertionError(f"unexpected URL {url}")

    return httpx.MockTransport(handler), state


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


class FakeSettingsCollection:
    """Minimal async stand-in for db.bis_portal_settings (single doc)."""

    def __init__(self):
        self.docs = {}

    async def find_one(self, query, projection=None):
        doc = self.docs.get(query.get("_id"))
        return dict(doc) if doc else None

    async def update_one(self, query, update, upsert=False):
        key = query.get("_id")
        doc = self.docs.setdefault(key, {"_id": key}) if upsert else self.docs.get(key)
        if doc is None:
            return None
        doc.update(update.get("$set") or {})
        return None


class FakeVouchersCollection:
    """Minimal async stand-in for db.bis_vouchers ($setOnInsert upserts)."""

    def __init__(self):
        self.docs = {}

    async def find_one(self, query, projection=None):
        doc = self.docs.get(query.get("_id"))
        return dict(doc) if doc else None

    async def update_one(self, query, update, upsert=False):
        key = query.get("_id")
        if key not in self.docs:
            if not upsert:
                return None
            self.docs[key] = dict(update.get("$setOnInsert") or {})
        # $setOnInsert never touches an existing doc.
        return None


@pytest.fixture
def portal_env(monkeypatch):
    """DB-backed settings + patched captcha solver + env fallback cleared."""
    settings_col = FakeSettingsCollection()
    vouchers_col = FakeVouchersCollection()

    class Db:
        bis_portal_settings = settings_col
        bis_vouchers = vouchers_col

        def __getitem__(self, name):
            return getattr(self, name)

    monkeypatch.setattr(database, "db", Db())
    monkeypatch.setattr(Config, "BIS_PORTAL_USERNAME", "")
    monkeypatch.setattr(Config, "BIS_PORTAL_PASSWORD", "")

    async def fake_solver(png_bytes):
        assert png_bytes == PNG_BYTES, "solver must receive the decoded captcha PNG"
        return "ab12cd"

    monkeypatch.setattr(mod, "_solve_captcha", fake_solver)
    run(save_portal_settings("navrang@test", "s3cret!", "7817084", "9703", True, "tester"))
    return {"settings": settings_col, "vouchers": vouchers_col}


# ─────────────────────────── pure helpers ───────────────────────────

def test_js_encode_inserts_B_after_two_chars():
    assert js_encode("abcd") == "YW" + "B" + "JjZA=="
    b = base64.b64encode(b"navrang@test").decode()
    assert js_encode("navrang@test") == b[:2] + "B" + b[2:]
    # Round trip: removing the inserted B recovers the original value.
    encoded = js_encode("P@ss w0rd!")
    assert base64.b64decode(encoded[:2] + encoded[3:]).decode() == "P@ss w0rd!"


def test_b64_param_padded_ascii():
    assert b64_param("Gold") == "R29sZA=="
    assert b64_param("129381705") == base64.b64encode(b"129381705").decode()


def test_captcha_from_text_shapes():
    f = mod._captcha_from_text
    assert f('{"captcha": "ab3x9z"}') == "ab3x9z"
    assert f('```json\n{"captcha": "ab3x9z"}\n```') == "ab3x9z"
    assert f('Sure! Here you go: {"captcha": "ab3x9z"} hope that helps') == "ab3x9z"
    assert f('ab3x9z') == "ab3x9z"
    assert f('AB3X9Z') == "ab3x9z"
    assert f('a b 3 x 9 z') == "ab3x9z"
    assert f('The characters are "sj d4 9 h" in blue.') == "sjd49h"
    # Markdown-wrapped answers from live vision replies (2026-11-23).
    assert f('Reading the blue characters left-to-right: **q38kf8**') == "q38kf8"
    assert f('Reading left to right: **4x x 9h8**') == "4xx9h8"
    assert f('**nkm<d t**\n\nReading left to right: `nkm<dt`') == "nkmdt"
    # Trailing standalone token after prose (live haiku reply 2026-11-23).
    assert f('Reading left to right by horizontal position:\n\n4da9a9') == "4da9a9"
    assert f('The captcha reads: ab12cd') == "ab12cd"
    assert f('I cannot read this image.') is None  # last token 'image' has no digit
    assert f('The characters are unclear') is None
    assert f('') is None
    assert f(None) is None
    assert f('I cannot read this image, sorry.') is None
    assert f('{"captcha": "toolong99"}') is None  # 9 chars, too long
    assert f('{"captcha": "ab1"}') is None  # 3 chars, too short
    assert f('{"captcha": "dtqh2"}') == "dtqh2"  # live portal serves 5-char captchas too


def test_decode_captcha_body_url_encoded_base64():
    assert decode_captcha_body(CAPTCHA_BODY) == PNG_BYTES
    assert decode_captcha_body(base64.b64encode(PNG_BYTES).decode()) == PNG_BYTES
    assert decode_captcha_body("not base64 !!!") is None
    assert decode_captcha_body("") is None


def test_extract_login_fields_csrf_and_captcha_name():
    fields = extract_login_fields(login_html("TOK99"))
    assert fields == {"csrf": "TOK99", "count": "", "captcha_name": "captcha"}
    # No id=captcha input -> default name.
    fields = extract_login_fields('<input id="csrf" name="csrf" value="T">')
    assert fields["captcha_name"] == "captcha"


def test_parse_voucher_page_metadata_and_rows():
    voucher = parse_voucher_page(VOUCHER_HTML)
    assert voucher["voucher_no"] == "2561789"
    assert voucher["voucher_date"] == "17-11-2026 11:36:30"
    assert voucher["ahc_name"] == "VAB HALLMARKING CENTRE"
    assert len(voucher["rows"]) == 3
    assert voucher["rows"][0] == {
        "huid": "FYLYX9", "weight_grams": 5.01,
        "item_category": "Mix Ornaments", "units": 1,
    }


def test_parse_voucher_na_and_zero_weights_are_none():
    voucher = parse_voucher_page(VOUCHER_HTML)
    assert voucher["rows"][1]["weight_grams"] is None   # "NA"
    assert voucher["rows"][2]["weight_grams"] is None   # "0"


# ─────────────────────────── login flow ───────────────────────────

def test_login_flow_posts_encrypted_fields(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        await service.ensure_login()
        await service.logout()

    run(scenario())
    assert state["login_posts"] == 1
    assert state["captchas"] == 1, "captcha fetched via getCaptcha endpoint"
    assert state["homes"] == 1, "JewellerHM context established after login"
    form = state["posts"][0]
    assert form["email"] == [f"enc({js_encode('navrang@test')})"]
    assert form["password"] == [f"enc({js_encode('s3cret!')})"]
    assert form["csrf"] == ["TOKEN1"]
    assert form["count"] == [""]
    assert form["captcha"] == ["ab12cd"]
    assert state["jcrypt"] == [js_encode("navrang@test"), js_encode("s3cret!")]


def test_login_prunes_stale_root_path_sid(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        await service.ensure_login()
        client = service._get_client()
        cookies = [(c.name, c.value, c.path) for c in client.cookies.jar]
        await service.fetch_voucher("129381705", "119828148")
        await service.logout()
        return cookies

    cookies = run(scenario())
    assert ("sid", "REAL", "/MANAK") in cookies
    assert all(path.startswith("/MANAK") for _, _, path in cookies), \
        "stale root-path sid must be dropped or the server reads the wrong session"
    assert all("STALE" not in h for h in state["voucher_cookie_headers"])


def test_login_retries_with_fresh_captcha_then_succeeds(portal_env):
    transport, state = make_transport(login_fail_times=2)
    service = BisPortalService(transport=transport)

    async def scenario():
        await service.ensure_login()
        await service.logout()

    run(scenario())
    assert state["login_posts"] == 3
    assert state["login_pages"] == 3, "each attempt must fetch a fresh captcha"
    assert state["captchas"] == 3, "captcha is single-use: one getCaptcha per attempt"


def test_login_failure_after_max_attempts(portal_env):
    transport, state = make_transport(login_fail_times=99)
    service = BisPortalService(transport=transport)
    with pytest.raises(BisPortalAuthError):
        run(service.ensure_login())
    assert state["login_posts"] == mod.LOGIN_MAX_ATTEMPTS
    assert state["login_pages"] == mod.LOGIN_MAX_ATTEMPTS
    assert state["captchas"] == mod.LOGIN_MAX_ATTEMPTS


def test_login_not_configured_raises(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    monkeypatch.setattr(Config, "BIS_PORTAL_USERNAME", "")
    monkeypatch.setattr(Config, "BIS_PORTAL_PASSWORD", "")
    service = BisPortalService(transport=httpx.MockTransport(
        lambda r: pytest.fail("no network when not configured")))
    with pytest.raises(BisPortalAuthError, match="not configured"):
        run(service.ensure_login())


def test_captcha_solver_unavailable_fails_auth(portal_env, monkeypatch):
    async def no_solver(png):
        return None

    monkeypatch.setattr(mod, "_solve_captcha", no_solver)
    transport, state = make_transport()
    service = BisPortalService(transport=transport)
    with pytest.raises(BisPortalAuthError):
        run(service.ensure_login())
    assert state["login_posts"] == 0, "no POST without a solved captcha"
    # A broken solver fails identically every attempt: one captcha fetch,
    # not LOGIN_MAX_ATTEMPTS. Retrying burned ~30s inside user-facing HUID
    # verifies until the frontend timeout fired (live incident 2026-11-23).
    assert state["captchas"] == 1, "solver outage must fail fast, not retry"


# ─────────────────────────── voucher fetch ───────────────────────────

def test_fetch_voucher_params_and_parse(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        voucher = await service.fetch_voucher("129381705", "119828148")
        await service.logout()
        return voucher

    voucher = run(scenario())
    assert voucher["voucher_no"] == "2561789"
    assert voucher["rows"][0]["huid"] == "FYLYX9"
    assert state["login_posts"] == 1


def test_voucher_query_params_are_base64(portal_env):
    seen = {}

    transport, _ = make_transport()

    def handler(request):
        if str(request.url).startswith(VOUCHER_URL):
            seen.update(dict(request.url.params))
        return transport.handle_request(request)

    service = BisPortalService(transport=httpx.MockTransport(handler))

    async def scenario():
        await service.fetch_voucher("129381705", "119828148", "Silver")
        await service.logout()

    run(scenario())
    assert seen["jobNo"] == b64_param("129381705")
    assert seen["requestNo"] == b64_param("119828148")
    assert seen["material"] == b64_param("Silver")
    assert seen["Ecmlno"] == b64_param("7817084")
    assert seen["EoutletId"] == b64_param("9703")


def test_session_expiry_relogin_retry_once(portal_env):
    transport, state = make_transport(first_voucher_expired=True)
    service = BisPortalService(transport=transport)

    async def scenario():
        weights = await service.fetch_voucher_weights("129381705", "119828148")
        await service.logout()
        return weights

    weights = run(scenario())
    assert weights == {"FYLYX9": 5.01}, "NA/zero weights skipped"
    assert state["login_posts"] == 2, "one forced re-login"
    assert state["vouchers"] == 2


def test_session_expiry_html_login_page_retry(portal_env):
    # Expiry can also arrive as 200 login-page HTML (id="login_frm"),
    # not only a sessionExpire redirect.
    transport, state = make_transport(first_voucher_expired=True, expire_via_html=True)
    service = BisPortalService(transport=transport)

    async def scenario():
        weights = await service.fetch_voucher_weights("129381705", "119828148")
        await service.logout()
        return weights

    assert run(scenario()) == {"FYLYX9": 5.01}
    assert state["login_posts"] == 2
    assert state["vouchers"] == 2


def test_session_expiry_twice_raises(portal_env):
    transport, state = make_transport(always_expired=True)
    service = BisPortalService(transport=transport)
    with pytest.raises(BisPortalSessionExpired):
        run(service.fetch_voucher("129381705", "119828148"))
    assert state["vouchers"] == 2, "exactly one retry"


def test_voucher_weights_cached_24h(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        first = await service.fetch_voucher_weights("129381705", "119828148")
        second = await service.fetch_voucher_weights("129381705", "119828148")
        await service.logout()
        return first, second

    first, second = run(scenario())
    assert first == second == {"FYLYX9": 5.01}
    assert state["vouchers"] == 1, "20 pieces of one job must cost one fetch"
    assert state["login_posts"] == 1


def test_fetch_jobs_weights_bulk_errors_and_spacing(portal_env, monkeypatch):
    sleeps = []

    async def fake_sleep(seconds):
        sleeps.append(seconds)

    monkeypatch.setattr(mod.asyncio, "sleep", fake_sleep)
    transport, state = make_transport(bad_job_no="BADJOB")
    service = BisPortalService(transport=transport)

    async def scenario():
        result = await service.fetch_jobs_weights([
            {"job_no": "129381705", "request_no": "119828148"},
            {"job_no": "BADJOB", "request_no": "REQ2"},
            {"job_no": "129381706", "request_no": "REQ3", "material": "Silver"},
        ])
        await service.logout()
        return result

    result = run(scenario())
    assert result["weights"]["129381705"] == {"FYLYX9": 5.01}
    assert result["weights"]["129381706"] == {"FYLYX9": 5.01}
    assert len(result["errors"]) == 1
    assert result["errors"][0]["job_no"] == "BADJOB"
    assert sleeps == [0.4, 0.4], "rate discipline between fetches"


# ─────────────────────────── completed jobs ───────────────────────────

def test_list_completed_jobs_ok(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        jobs = await service.list_completed_jobs(date(2026, 11, 10), date(2026, 11, 20))
        await service.logout()
        return jobs

    jobs = run(scenario())
    assert jobs == JOBS_JSON
    form = state["posts"][-1]
    assert form["fromDate"] == ["2026-11-10"]
    assert form["toDate"] == ["2026-11-20"]


def test_list_completed_jobs_15_day_guard(portal_env):
    service = BisPortalService(transport=httpx.MockTransport(
        lambda r: pytest.fail("guard must reject before any network call")))
    with pytest.raises(ValueError):
        run(service.list_completed_jobs("2026-11-01", "2026-11-17"))  # 16 days
    with pytest.raises(ValueError):
        run(service.list_completed_jobs("2026-11-10", "2026-11-01"))  # reversed
    # Exactly 15 days is allowed (hits the mock, returns the job list).
    transport, _ = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        jobs = await service.list_completed_jobs("2026-11-01", "2026-11-16")
        await service.logout()
        return jobs

    assert run(scenario()) == JOBS_JSON


# ─────────────────────────── settings ───────────────────────────

def test_settings_encrypt_decrypt_roundtrip(portal_env):
    token = portal_env["settings"].docs["default"]["password_enc"]
    assert token != "s3cret!", "password must not be stored in plaintext"
    assert decrypt_password(token) == "s3cret!"
    settings = run(get_portal_settings())
    assert settings["username"] == "navrang@test"
    assert settings["password"] == "s3cret!"
    assert settings["cml_no"] == "7817084"
    assert settings["outlet_id"] == "9703"
    assert settings["enabled"] is True
    assert settings["source"] == "db"


def test_settings_save_none_password_keeps_existing(portal_env):
    before = portal_env["settings"].docs["default"]["password_enc"]
    result = run(save_portal_settings("navrang@test", None, "7817084", "9703", False, "tester"))
    assert portal_env["settings"].docs["default"]["password_enc"] == before
    assert "password_enc" not in result, "never return the encrypted password"
    settings = run(get_portal_settings())
    assert settings["password"] == "s3cret!"
    assert settings["enabled"] is False


def test_settings_doc_wins_over_env(portal_env, monkeypatch):
    monkeypatch.setattr(Config, "BIS_PORTAL_USERNAME", "env-user")
    monkeypatch.setattr(Config, "BIS_PORTAL_PASSWORD", "env-pass")
    settings = run(get_portal_settings())
    assert settings["username"] == "navrang@test"
    assert settings["source"] == "db"


def test_settings_env_fallback(monkeypatch):
    monkeypatch.setattr(database, "db", None)
    monkeypatch.setattr(Config, "BIS_PORTAL_USERNAME", "env-user")
    monkeypatch.setattr(Config, "BIS_PORTAL_PASSWORD", "env-pass")
    settings = run(get_portal_settings())
    assert settings["username"] == "env-user"
    assert settings["password"] == "env-pass"
    assert settings["enabled"] is True
    assert settings["source"] == "env"


def test_fernet_key_prefers_portal_secret(monkeypatch):
    monkeypatch.setattr(Config, "BIS_PORTAL_SECRET", "dedicated-portal-secret")
    token = encrypt_password("hello")
    assert decrypt_password(token) == "hello"
    # Changing the secret invalidates old tokens (no cross-key reuse).
    monkeypatch.setattr(Config, "BIS_PORTAL_SECRET", "another-secret")
    assert decrypt_password(token) is None
    # Empty secret falls back to JWT_SECRET_KEY, not the gallery key.
    monkeypatch.setattr(Config, "BIS_PORTAL_SECRET", "")
    fallback_token = encrypt_password("hello")
    assert decrypt_password(fallback_token) == "hello"


def test_status_never_returns_password(portal_env):
    transport, _ = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        before = await service.status()
        await service.ensure_login()
        after = await service.status()
        await service.logout()
        return before, after

    before, after = run(scenario())
    assert before == {"configured": True, "enabled": True, "logged_in": False,
                      "last_login_at": None, "username": "navrang@test"}
    assert after["logged_in"] is True
    assert after["last_login_at"]
    assert "password" not in json.dumps(after)


# ───────────────────── permanent voucher archive ─────────────────────

def test_fetch_voucher_saves_permanent_archive(portal_env):
    transport, state = make_transport()
    service = BisPortalService(transport=transport)

    async def scenario():
        voucher = await service.fetch_voucher("129381705", "119828148")
        await service.logout()
        return voucher

    voucher = run(scenario())
    docs = portal_env["vouchers"].docs
    assert len(docs) == 1
    saved = next(iter(docs.values()))
    assert saved["job_no"] == "129381705"
    assert saved["request_no"] == "119828148"
    assert saved["rows"] == voucher["rows"]
    assert saved["fetched_at"]


def test_archived_voucher_never_hits_portal_again(portal_env):
    # First service fetches live (1 login + 1 voucher) and archives it.
    transport, state = make_transport()
    first = BisPortalService(transport=transport)

    async def seed():
        weights = await first.fetch_voucher_weights("129381705", "119828148")
        await first.logout()
        return weights

    assert run(seed()) == {"FYLYX9": 5.01}
    assert state["login_posts"] == 1 and state["vouchers"] == 1

    # A brand-new service (fresh memory cache, e.g. after restart) must be
    # served entirely from Mongo: zero logins, zero voucher fetches.
    transport2, state2 = make_transport()
    second = BisPortalService(transport=transport2)

    async def from_archive():
        return await second.fetch_voucher_weights("129381705", "119828148")

    assert run(from_archive()) == {"FYLYX9": 5.01}
    assert state2["login_posts"] == 0, "archive hit must not log in"
    assert state2["vouchers"] == 0, "archive hit must not fetch the voucher"


def test_archive_is_immutable_and_best_effort(portal_env, monkeypatch):
    async def scenario():
        v1 = {"voucher_no": "V1", "rows": [{"huid": "AAA111", "weight_grams": 2.0}]}
        v2 = {"voucher_no": "V2", "rows": [{"huid": "AAA111", "weight_grams": 9.0}]}
        await mod.save_voucher_archive("J1", "R1", "Gold", v1)
        await mod.save_voucher_archive("J1", "R1", "Gold", v2)  # must not overwrite
        doc = await mod.load_voucher_archive("J1", "R1", "Gold")
        assert doc["voucher_no"] == "V1"
        assert await mod.load_voucher_archive("J1", "R1", "Silver") is None
        await mod.save_voucher_archive("J1", "R2", "Gold", {})  # empty: no-op
        assert await mod.load_voucher_archive("J1", "R2", "Gold") is None

    run(scenario())

    # DB down: save/load fail soft, live fetch path unaffected.
    monkeypatch.setattr(database, "db", None)

    async def no_db():
        await mod.save_voucher_archive("J9", "R9", "Gold", {"rows": []})
        assert await mod.load_voucher_archive("J9", "R9", "Gold") is None

    run(no_db())