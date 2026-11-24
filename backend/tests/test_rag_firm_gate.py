import pytest
from starlette.requests import Request

from app.routers import rag
from app.utils.security import create_access_token


def _request() -> Request:
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/rag/ask",
        "query_string": b"",
        "headers": [],
    })


def _ie1_request() -> Request:
    firm_token = create_access_token({
        "sub": "firm_access", "type": "firm_access",
        "firm_id": "IE1", "firm_username": "owner",
    })
    session = create_access_token({"sub": "owner"})
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/rag/ask",
        "query_string": b"",
        "headers": [
            (b"x-firm-token", firm_token.encode()),
            (b"cookie", f"access_token={session}".encode()),
        ],
    })


def test_rag_body_firm_id_still_needs_the_firm_token():
    with pytest.raises(rag.HTTPException) as denied:
        rag.verify_firm_access("IE1", _request())

    assert denied.value.status_code == 403


def test_rag_nj_requests_pass_without_a_firm_token():
    assert rag.verify_firm_access("NJ", _request()) == "NJ"


# L12 (isolation audit 2026-11-23): BOTH reads NJ + IE1 together, so it must
# clear the same firm-token gate as IE1. It used to pass through unverified,
# letting an NJ admin search IE1 invoices/advances via the client cheat code.

def test_rag_both_requires_the_firm_token():
    with pytest.raises(rag.HTTPException) as denied:
        rag.verify_firm_access("BOTH", _request())
    assert denied.value.status_code == 403


def test_rag_both_with_ie1_token_passes():
    assert rag.verify_firm_access("BOTH", _ie1_request()) == "BOTH"


def test_rag_ie1_with_token_passes():
    assert rag.verify_firm_access("IE1", _ie1_request()) == "IE1"


def test_middleware_gates_both_query_param():
    from pathlib import Path
    import server
    src = Path(server.__file__).read_text()
    assert 'if firm_id in ("IE1", "BOTH"):' in src
