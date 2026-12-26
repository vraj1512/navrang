"""The IE1 firm gate lives in middleware, so lock its behaviour here.

`IE1FirmAccessMiddleware` in server.py is the only server-side guard for the
routes that read `?firm_id=` without calling `verify_firm_access` themselves
(36 of them at the 2026-12-26 audit). A change to its matching rule would widen
IE1 data access silently, so the rule is pinned:

- no `firm_id`, or `firm_id=NJ`: pass through without a token
- `firm_id=IE1` or `firm_id=BOTH`: need an `X-Firm-Token` bound to the session
- duplicate params: Starlette resolves the LAST value, and both the middleware
  and the route read the same last value, so duplicates cannot split the gate
- a value that only looks like IE1 (`"IE1 "`, i.e. `?firm_id=%20IE1`) is
  stripped before the check, because routes strip firm_id and would otherwise
  reach IE1 rows with no token. Case still has to match: no route case-folds
  firm_id, so `?firm_id=ie1` reaches nothing
- `/api/delivery/`, `/api/auth/` and `/health` paths are exempt, and OPTIONS
  preflight is always passed to CORS.
"""
import pytest
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.utils.security import create_access_token

SESSION_USER = "owner"
SESSION_TOKEN = create_access_token({"sub": SESSION_USER})


def _firm_token(firm_username: str = SESSION_USER, firm_id: str = "IE1") -> str:
    return create_access_token({
        "sub": "firm_access",
        "type": "firm_access",
        "firm_id": firm_id,
        "firm_username": firm_username,
    })


def _request(query: str = "", path: str = "/api/analytics/pending-counts",
             method: str = "GET", headers=None, cookies=None) -> Request:
    raw_headers = []
    for name, value in (headers or []):
        raw_headers.append((name.lower().encode(), value.encode()))
    if cookies is not None:
        raw_headers.append((b"cookie", f"access_token={cookies}".encode()))
    return Request({
        "type": "http",
        "method": method,
        "path": path,
        "query_string": query.encode(),
        "headers": raw_headers,
    })


async def _run(request: Request):
    from server import IE1FirmAccessMiddleware

    middleware = IE1FirmAccessMiddleware(app=None)
    called = {"count": 0}

    async def call_next(scope_request):
        called["count"] += 1
        return JSONResponse({"reached": True})

    response = await middleware.dispatch(request, call_next)
    return response, called["count"]


def _status(response):
    if isinstance(response, JSONResponse):
        return response.status_code
    return getattr(response, "status_code", None)


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv(
        "JWT_SECRET_KEY",
        "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
    )


@pytest.mark.asyncio
async def test_nj_and_missing_firm_pass_without_a_token():
    for query in ("", "firm_id=NJ"):
        response, reached = await _run(_request(query))
        assert reached == 1
        assert _status(response) != 403


@pytest.mark.asyncio
async def test_ie1_and_both_need_a_firm_token():
    for query in ("firm_id=IE1", "firm_id=BOTH"):
        response, reached = await _run(_request(query))
        assert reached == 0
        assert _status(response) == 403
        assert "missing firm token" in response.body.decode()


@pytest.mark.asyncio
async def test_valid_firm_token_bound_to_the_session_passes():
    response, reached = await _run(_request(
        "firm_id=IE1",
        headers=[("X-Firm-Token", _firm_token())],
        cookies=SESSION_TOKEN,
    ))
    assert reached == 1
    assert _status(response) != 403


@pytest.mark.asyncio
async def test_firm_token_from_another_session_is_rejected():
    response, reached = await _run(_request(
        "firm_id=IE1",
        headers=[("X-Firm-Token", _firm_token(firm_username="someone-else"))],
        cookies=SESSION_TOKEN,
    ))
    assert reached == 0
    assert _status(response) == 403
    assert "invalid or expired firm token" in response.body.decode()


@pytest.mark.asyncio
async def test_nj_firm_token_does_not_open_ie1():
    response, reached = await _run(_request(
        "firm_id=IE1",
        headers=[("X-Firm-Token", _firm_token(firm_id="NJ"))],
        cookies=SESSION_TOKEN,
    ))
    assert reached == 0
    assert _status(response) == 403


@pytest.mark.asyncio
async def test_duplicate_params_use_the_last_value_everywhere():
    from starlette.datastructures import QueryParams

    # Starlette resolves the last value, and FastAPI Query dependencies read the
    # same QueryParams, so the middleware and the handler always agree.
    assert QueryParams("firm_id=IE1&firm_id=NJ").get("firm_id") == "NJ"

    blocked, reached = await _run(_request("firm_id=NJ&firm_id=IE1"))
    assert reached == 0
    assert _status(blocked) == 403

    allowed, reached = await _run(_request("firm_id=IE1&firm_id=NJ"))
    assert reached == 1
    assert _status(allowed) != 403
    # The handler sees NJ for that same request, so no IE1 rows are reachable.
    assert QueryParams("firm_id=IE1&firm_id=NJ").get("firm_id") == "NJ"


@pytest.mark.asyncio
async def test_padded_ie1_is_gated_and_lowercase_is_not():
    blocked, reached = await _run(_request("firm_id=%20IE1"))
    assert reached == 0
    assert _status(blocked) == 403

    # No route case-folds firm_id, so a lowercase value cannot reach IE1 rows.
    response, reached = await _run(_request("firm_id=ie1"))
    assert reached == 1
    assert _status(response) != 403


@pytest.mark.asyncio
async def test_preflight_is_passed_to_cors():
    response, reached = await _run(_request("firm_id=IE1", method="OPTIONS"))
    assert reached == 1
    assert _status(response) != 403


@pytest.mark.asyncio
async def test_exempt_prefixes_skip_the_gate():
    for path in ("/api/delivery/status", "/api/auth/verify-firm", "/health"):
        response, reached = await _run(_request("firm_id=IE1", path=path))
        assert reached == 1, path
        assert _status(response) != 403
