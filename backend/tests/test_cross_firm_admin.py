"""Admin cross-firm writes on the supplier books.

CLAUDE.md keeps mutations firm-locked, with one deliberate exception: an admin
working in the IE1 owner-wide view may correct an NJ row in the supplier books
(settlements, jewellery entries, supplier returns) without switching firm. These
tests pin both halves of that: the admin is allowed and the write is recorded;
everyone else still gets 404.
"""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException


class _Collection:
    def __init__(self, doc):
        self.doc = doc
        self.calls = 0

    async def find_one(self, query):
        self.calls += 1
        return self.doc


class _DB:
    def __init__(self, doc):
        self.collection = _Collection(doc)

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return self.collection


def _request(firm_state):
    req = SimpleNamespace(
        headers={},
        query_params={},
        path_params={"settlement_id": "set-1"},
        state=SimpleNamespace(),
        method="DELETE",
        url=SimpleNamespace(path="/api/settlements/set-1"),
    )
    return req


@pytest.fixture
def guard_env(monkeypatch):
    from app import dependencies as deps

    doc = {"id": "set-1", "firm_id": None}  # legacy row => NJ
    monkeypatch.setattr(deps, "get_database", lambda: _DB(doc))
    monkeypatch.setattr(deps, "request_firm", lambda request: "IE1")
    return deps, doc


def test_admin_in_ie1_may_write_an_nj_row(guard_env):
    deps, _ = guard_env
    guard = deps.firm_document_guard(
        "settlements", "settlement_id", allow_admin_cross_firm=True
    )
    request = _request("IE1")

    asyncio.run(guard(request, current_user={"role": "admin", "username": "owner"}))

    assert request.state.cross_firm_write == {
        "document_firm": "NJ",
        "request_firm": "IE1",
        "collection": "settlements",
        "document_id": "set-1",
        "actor": "owner",
    }


@pytest.mark.parametrize("role", ["staff", "manager", "karigar"])
def test_non_admin_in_ie1_still_gets_404(guard_env, role):
    deps, _ = guard_env
    guard = deps.firm_document_guard(
        "settlements", "settlement_id", allow_admin_cross_firm=True
    )
    request = _request("IE1")

    with pytest.raises(HTTPException) as exc:
        asyncio.run(guard(request, current_user={"role": role, "username": "x"}))
    assert exc.value.status_code == 404
    assert not hasattr(request.state, "cross_firm_write")


def test_admin_without_the_opt_in_is_still_blocked(guard_env):
    """Invoices and advances do not opt in, so the rule stays strict there."""
    deps, _ = guard_env
    guard = deps.firm_document_guard("settlements", "settlement_id")

    with pytest.raises(HTTPException) as exc:
        asyncio.run(guard(_request("IE1"), current_user={"role": "admin"}))
    assert exc.value.status_code == 404


def test_same_firm_write_records_nothing(guard_env, monkeypatch):
    deps, _ = guard_env
    monkeypatch.setattr(deps, "request_firm", lambda request: "NJ")
    guard = deps.firm_document_guard(
        "settlements", "settlement_id", allow_admin_cross_firm=True
    )
    request = _request("NJ")

    asyncio.run(guard(request, current_user={"role": "admin"}))
    assert not hasattr(request.state, "cross_firm_write")


def test_missing_document_is_left_to_the_endpoint(guard_env, monkeypatch):
    """The guard does not invent a 404 for a row that may not exist yet: the
    endpoint owns that response and its message."""
    deps, _ = guard_env
    from app import dependencies

    class _Empty:
        async def find_one(self, query):
            return None

    class _EmptyDB:
        def __getattr__(self, name):
            if name.startswith("_"):
                raise AttributeError(name)
            return _Empty()

    monkeypatch.setattr(dependencies, "get_database", lambda: _EmptyDB())
    guard = dependencies.firm_document_guard(
        "settlements", "settlement_id", allow_admin_cross_firm=True
    )
    asyncio.run(guard(_request("IE1"), current_user={"role": "admin"}))


def test_cross_firm_note_reaches_the_audit_details():
    from app.dependencies import cross_firm_write_note

    request = SimpleNamespace(
        state=SimpleNamespace(
            cross_firm_write={"document_firm": "NJ", "request_firm": "IE1"}
        )
    )
    assert cross_firm_write_note(request) == {
        "cross_firm_write": {"document_firm": "NJ", "request_firm": "IE1"}
    }
    assert cross_firm_write_note(None) == {}
    assert cross_firm_write_note(SimpleNamespace(state=SimpleNamespace())) == {}


def test_only_the_supplier_books_and_approvals_opt_in():
    """A structural guard: if someone opts invoices in later, this fails.

    Approvals joined the list because the IE1 owner-wide view lists NJ pending
    entries; without the exception they were visible but every approve/reject
    returned 404. Invoices and advances stay strict.
    """
    import pathlib

    root = pathlib.Path(__file__).resolve().parents[1]
    opted = []
    for path in (root / "app" / "routers").glob("*.py"):
        text = path.read_text()
        if "allow_admin_cross_firm=True" in text:
            opted.append(path.name)

    assert sorted(opted) == [
        "approvals.py",
        "jewellery.py",
        "settlements.py",
        "supplier_returns.py",
    ]
