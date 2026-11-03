"""Approvals must be actionable from the IE1 owner-wide view.

The approvals list uses the same firm scope as the supplier books: IE1 includes
NJ rows. Live incident: an admin looking at that view saw a pending NJ entry,
clicked Approve, and got 404 "Not found" from the cross-firm write guard, so the
entry could never be cleared. The guard now carries the same admin-only
cross-firm exception as settlements, jewellery entries and supplier returns.
"""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import dependencies as deps
from app.routers import approvals as approvals_router


class _Collection:
    def __init__(self, doc):
        self.doc = doc

    async def find_one(self, query):
        return self.doc


class _DB:
    def __init__(self, doc):
        self.pending_approvals = _Collection(doc)


def _request():
    return SimpleNamespace(
        headers={},
        query_params={"firm_id": "IE1"},
        path_params={"approval_id": "appr-1"},
        state=SimpleNamespace(),
        method="POST",
        url=SimpleNamespace(path="/api/approvals/appr-1/approve"),
    )


@pytest.fixture
def approval_env(monkeypatch):
    doc = {"id": "appr-1", "firm_id": "NJ", "status": "pending", "type": "settlement"}
    monkeypatch.setattr(deps, "get_database", lambda: _DB(doc))
    monkeypatch.setattr(deps, "request_firm", lambda request: "IE1")
    return doc


def test_admin_in_ie1_can_approve_an_nj_entry(approval_env):
    request = _request()

    asyncio.run(
        approvals_router._approval_guard(
            request, current_user={"role": "admin", "username": "owner"}
        )
    )

    assert request.state.cross_firm_write == {
        "document_firm": "NJ",
        "request_firm": "IE1",
        "collection": "pending_approvals",
        "document_id": "appr-1",
        "actor": "owner",
    }


@pytest.mark.parametrize("role", ["staff", "manager", "karigar"])
def test_non_admin_still_cannot_approve_the_other_firms_entry(approval_env, role):
    request = _request()

    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            approvals_router._approval_guard(
                request, current_user={"role": role, "username": "x"}
            )
        )

    assert exc.value.status_code == 404
    assert exc.value.detail == "Not found"
    assert not hasattr(request.state, "cross_firm_write")


def test_same_firm_approval_records_no_cross_firm_write(approval_env, monkeypatch):
    monkeypatch.setattr(deps, "request_firm", lambda request: "NJ")
    request = _request()
    request.query_params = {"firm_id": "NJ"}

    asyncio.run(
        approvals_router._approval_guard(
            request, current_user={"role": "admin", "username": "owner"}
        )
    )

    assert not hasattr(request.state, "cross_firm_write")