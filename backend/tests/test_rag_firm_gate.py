import pytest
from starlette.requests import Request

from app.routers import rag


def _request() -> Request:
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/rag/ask",
        "query_string": b"",
        "headers": [],
    })


def test_rag_body_firm_id_still_needs_the_firm_token():
    with pytest.raises(rag.HTTPException) as denied:
        rag.verify_firm_access("IE1", _request())

    assert denied.value.status_code == 403


def test_rag_nj_requests_pass_without_a_firm_token():
    assert rag.verify_firm_access("NJ", _request()) == "NJ"
