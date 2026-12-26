"""Body and receipt firm_id paths must clear the same IE1 gate as the query param.

The IE1 middleware only reads the query string, so two paths escaped it:

- `POST /rag/index-doc` took `firm_id` from the JSON body and wrote into the IE1
  RAG index with no `verify_firm_access` call.
- `GET /advances/{id}/receipt` read `firm_id` straight from the query string and
  relied on the middleware alone, with no strip, so a padded value reached the
  Mongo filter unverified at the route level.

Both now run the requested firm through `verify_firm_access`.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import advance, rag
from app.utils.security import create_access_token

ADMIN = {"id": "u1", "username": "owner", "role": "admin"}


class _Req:
    def __init__(self, query=None, headers=None, cookies=None):
        self.query_params = query or {}
        self.headers = headers or {}
        self.cookies = cookies or {}


def _session_request(query=None, firm_token=None, session_sub="owner"):
    session = create_access_token({"sub": session_sub})
    headers = {}
    if firm_token:
        headers["X-Firm-Token"] = firm_token
    return _Req(query=query, headers=headers, cookies={"access_token": session})


def _firm_token(firm_username="owner"):
    return create_access_token({
        "sub": "firm_access",
        "type": "firm_access",
        "firm_id": "IE1",
        "firm_username": firm_username,
    })


# ---------------------------------------------------------------- rag index-doc

def _index_doc(request, firm_id):
    body = rag.IndexDocRequest(
        collection="invoices",
        doc_id="inv-1",
        doc={"invoice_number": "NJ/2526/001"},
        firm_id=firm_id,
    )
    return asyncio.run(rag.index_single_doc(body, request, current_user=ADMIN))


@pytest.fixture()
def indexed(monkeypatch):
    calls = []

    async def _index_document(collection, doc_id, doc, firm_id):
        calls.append({"collection": collection, "doc_id": doc_id, "firm_id": firm_id})
        return True

    monkeypatch.setattr(rag.rag_service, "index_document", _index_document)
    return calls


def test_index_doc_body_ie1_without_a_token_is_refused(indexed):
    with pytest.raises(HTTPException) as denied:
        _index_doc(_session_request(), "IE1")
    assert denied.value.status_code == 403
    assert indexed == []


def test_index_doc_body_padded_ie1_without_a_token_is_refused(indexed):
    with pytest.raises(HTTPException) as denied:
        _index_doc(_session_request(), " IE1 ")
    assert denied.value.status_code == 403
    assert indexed == []


def test_index_doc_body_ie1_with_a_valid_firm_token_indexes(indexed):
    result = _index_doc(_session_request(firm_token=_firm_token()), " IE1 ")
    assert result["indexed"] is True
    assert indexed == [{"collection": "invoices", "doc_id": "inv-1", "firm_id": "IE1"}]


def test_index_doc_body_ie1_with_a_foreign_session_token_is_refused(indexed):
    request = _session_request(firm_token=_firm_token(firm_username="someone-else"))
    with pytest.raises(HTTPException) as denied:
        _index_doc(request, "IE1")
    assert denied.value.status_code == 403
    assert indexed == []


def test_index_doc_body_nj_needs_no_token(indexed):
    result = _index_doc(_session_request(), "NJ")
    assert result["indexed"] is True
    assert indexed == [{"collection": "invoices", "doc_id": "inv-1", "firm_id": "NJ"}]


# ------------------------------------------------------------ advance receipt

@pytest.fixture()
def advances(monkeypatch):
    class _Collection:
        def __init__(self):
            self.queries = []

        async def find_one(self, query):
            self.queries.append(query)
            return None

    collection = _Collection()
    monkeypatch.setattr(
        advance.database, "db", SimpleNamespace(advances=collection)
    )
    return collection


def _receipt(request):
    return asyncio.run(advance.advance_receipt_pdf(
        "adv-1", request, current_user=ADMIN
    ))


def test_receipt_padded_ie1_without_a_token_is_refused(advances):
    request = _session_request({"firm_id": " IE1"})
    with pytest.raises(HTTPException) as denied:
        _receipt(request)
    assert denied.value.status_code == 403
    assert advances.queries == []


def test_receipt_plain_ie1_without_a_token_is_refused(advances):
    request = _session_request({"firm_id": "IE1"})
    with pytest.raises(HTTPException) as denied:
        _receipt(request)
    assert denied.value.status_code == 403
    assert advances.queries == []


def test_receipt_nj_lookup_is_firm_scoped(advances):
    request = _session_request({"firm_id": "NJ"})
    with pytest.raises(HTTPException) as missing:
        _receipt(request)
    assert missing.value.status_code == 404
    query = advances.queries[0]
    assert query["id"] == "adv-1"
    assert {"firm_id": "IE1"} not in query["$or"]


def test_receipt_padded_ie1_with_a_valid_firm_token_reads_ie1(advances):
    request = _session_request({"firm_id": " IE1"}, firm_token=_firm_token())
    with pytest.raises(HTTPException) as missing:
        _receipt(request)
    assert missing.value.status_code == 404
    assert advances.queries[0]["firm_id"] == "IE1"
