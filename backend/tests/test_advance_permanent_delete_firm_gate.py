"""Permanent advance delete must clear the IE1 firm gate.

`permanently_delete_advance` stripped `firm_id` before comparing it to the
advance's firm, but the middleware gate compares the raw query value. So
`DELETE /advances/{id}/permanent?firm_id=%20IE1` skipped the gate (the value is
" IE1", not "IE1") and then matched the IE1 advance after the strip, letting an
NJ admin delete an IE1 advance with no firm token. The route now sends the
stripped value through verify_firm_access, which is the same check the rest of
the advance router uses.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import advance
from app.utils.security import create_access_token

ADMIN = {"id": "u1", "username": "owner", "role": "admin"}


class _Req:
    def __init__(self, query=None, headers=None, cookies=None):
        self.query_params = query or {}
        self.headers = headers or {}
        self.cookies = cookies or {}


def _session_request(query, firm_token=None, session_sub="owner"):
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


class _Advances:
    def __init__(self, doc):
        self.doc = doc
        self.deleted = []

    async def find_one(self, query):
        return dict(self.doc) if self.doc and query.get("id") == self.doc["id"] else None

    async def delete_one(self, query):
        self.deleted.append(query)
        return SimpleNamespace(deleted_count=1)


@pytest.fixture()
def store(monkeypatch):
    doc = {
        "id": "adv-1",
        "firm_id": "IE1",
        "customer_name": "IE1 Customer",
        "amount": 5000.0,
        "used_amount": 0.0,
        "remaining_amount": 5000.0,
        "used_in_invoices": [],
    }
    advances = _Advances(doc)
    monkeypatch.setattr(advance.database, "db", SimpleNamespace(advances=advances))

    async def _audit(**kwargs):
        return None

    monkeypatch.setattr(advance, "create_audit_log", _audit)
    return advances


def _delete(request, firm_id):
    return asyncio.run(advance.permanently_delete_advance(
        "adv-1",
        request,
        firm_id=firm_id,
        current_user=ADMIN,
    ))


def test_padded_ie1_without_a_token_is_refused(store):
    request = _session_request({"firm_id": " IE1"})
    with pytest.raises(HTTPException) as denied:
        _delete(request, " IE1")
    assert denied.value.status_code == 403
    assert store.deleted == []


def test_plain_ie1_without_a_token_is_refused(store):
    request = _session_request({"firm_id": "IE1"})
    with pytest.raises(HTTPException) as denied:
        _delete(request, "IE1")
    assert denied.value.status_code == 403
    assert store.deleted == []


def test_ie1_advance_hidden_from_an_nj_request(store):
    request = _session_request({"firm_id": "NJ"})
    with pytest.raises(HTTPException) as denied:
        _delete(request, "NJ")
    assert denied.value.status_code == 404
    assert store.deleted == []


def test_padded_ie1_with_a_valid_firm_token_deletes(store):
    request = _session_request({"firm_id": " IE1"}, firm_token=_firm_token())
    result = _delete(request, " IE1")
    assert result["deleted"] is True
    assert store.deleted == [{"id": "adv-1"}]


def test_firm_token_from_another_session_is_refused(store):
    request = _session_request(
        {"firm_id": " IE1"},
        firm_token=_firm_token(firm_username="someone-else"),
    )
    with pytest.raises(HTTPException) as denied:
        _delete(request, " IE1")
    assert denied.value.status_code == 403
    assert store.deleted == []
