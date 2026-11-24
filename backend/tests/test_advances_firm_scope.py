"""L1 (isolation audit 2026-11-23): advances reads must follow the session firm.

GET /advances was firm-agnostic "on purpose", conflating cross-firm advance
*usage* (owner decision, kept) with NJ *visibility* (leak: 12 live IE1
advances incl. ₹10,00,000 shown to any NJ finance user). Customer-360's
advances block and the RAG structured advances search had the same hole.
"""
import asyncio
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import advance
from app.services import rag_service
from app.utils.security import create_access_token

ADVANCE_SRC = Path(advance.__file__).read_text()
CUSTOMERS_SRC = (Path(__file__).resolve().parents[1] / "app" / "routers" / "customers.py").read_text()


class _Req:
    def __init__(self, headers=None, cookies=None):
        self.headers = headers or {}
        self.cookies = cookies or {}
        self.query_params = {}


def _ie1_request():
    """A real signed IE1 firm token + matching session cookie (owner flow)."""
    firm_token = create_access_token({
        "sub": "firm_access", "type": "firm_access",
        "firm_id": "IE1", "firm_username": "owner",
    })
    session = create_access_token({"sub": "owner"})
    return _Req(headers={"X-Firm-Token": firm_token}, cookies={"access_token": session})


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *a, **k):
        return self

    def skip(self, *a, **k):
        return self

    def limit(self, *a, **k):
        return self

    def __aiter__(self):
        async def gen():
            for d in self._docs:
                yield d
        return gen()


class FakeAdvances:
    def __init__(self):
        self.queries = []

    def find(self, query, *a, **k):
        self.queries.append(query)
        return FakeCursor([])

    async def count_documents(self, query):
        self.queries.append(query)
        return 0


def _run_list(monkeypatch, firm_id, token_firm="NJ"):
    coll = FakeAdvances()
    monkeypatch.setattr(advance.database, "db", SimpleNamespace(advances=coll), raising=False)
    req = _ie1_request() if token_firm == "IE1" else _Req()
    asyncio.run(advance.list_advances(
        request=req, firm_id=firm_id,
        customer_id=None, status=None, include_archived=False,
        page=1, page_size=50,
        current_user={"id": "u1", "role": "admin"},
    ))
    return coll.queries[0]


def test_nj_list_query_excludes_ie1(monkeypatch):
    q = _run_list(monkeypatch, "NJ")
    assert {"firm_id": "IE1"} not in q["$and"]
    assert {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]} in q["$and"]


def test_ie1_with_token_still_owner_wide(monkeypatch):
    q = _run_list(monkeypatch, "IE1", token_firm="IE1")
    scope = {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
    assert scope in q["$and"]


def test_ie1_session_without_param_stays_ie1(monkeypatch):
    q = _run_list(monkeypatch, None, token_firm="IE1")
    assert "'firm_id': 'IE1'" in str(q)


def test_ie1_without_token_is_denied(monkeypatch):
    with pytest.raises(HTTPException) as denied:
        _run_list(monkeypatch, "IE1", token_firm="NJ")
    assert denied.value.status_code == 403


def test_customer_360_advances_are_firm_scoped():
    # The advances cursor must carry the canonical firm filter, not the old
    # "NOT firm-scoped on purpose" unscoped query.
    assert "NOT firm-scoped on purpose" not in CUSTOMERS_SRC
    m = re.search(r"database\.db\.advances\.find\(\s*\{\"\$and\": \[\{\"customer_id\": customer_id, \"archived_at\"[^\n]*firm_scope_filter\(firm_id\)", CUSTOMERS_SRC)
    assert m, "Customer-360 advances query must combine customer match with firm_scope_filter"


class FakeRagAdvances:
    def __init__(self):
        self.queries = []

    def find(self, query, *a, **k):
        self.queries.append(query)
        return FakeCursor([])


def _rag_advances_query(firm_id):
    coll = FakeRagAdvances()
    import app.database as database_module
    orig = rag_service.get_database
    rag_service.get_database = lambda: SimpleNamespace(advances=coll)
    try:
        asyncio.run(rag_service._structured_search_advances({}, firm_id, 5))
    finally:
        rag_service.get_database = orig
    return coll.queries[0]


def test_rag_nj_advances_search_is_scoped():
    q = _rag_advances_query("NJ")
    assert q == {"$and": [{"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}]}


def test_rag_ie1_and_both_stay_unfiltered():
    # IE1 owner-wide and BOTH (token-gated at the router) keep full visibility.
    assert _rag_advances_query("IE1") == {}
    assert _rag_advances_query("BOTH") == {}


def test_rag_dispatch_passes_the_firm():
    src = Path(rag_service.__file__).read_text()
    assert "_structured_search_advances(intent, firm_id, top_k)" in src