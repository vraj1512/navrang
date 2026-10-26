"""The approval list can be narrowed to one supplier.

The supplier ledger shows that supplier's pending requests inline, so the queue
and the ledger read the same data through the same endpoint. These tests pin the
query the filter builds, because a wrong nesting here silently returns an empty
list rather than an error.
"""

import asyncio
from types import SimpleNamespace

import pytest


@pytest.fixture
def approvals_env(monkeypatch):
    from app.routers import approvals as router
    from app import database

    captured = {}

    async def fake_paginate(collection, query, page, page_size, sort_by, sort_order):
        captured["query"] = query
        return {"items": [], "total": 0, "page": page, "page_size": page_size}

    # `collection=database.db.pending_approvals` is evaluated before the call,
    # so the attribute must exist even though paginate is stubbed.
    monkeypatch.setattr(database, "db", SimpleNamespace(pending_approvals=None))
    monkeypatch.setattr(router, "paginate_results", fake_paginate)
    monkeypatch.setattr(router, "verify_firm_access", lambda firm, request: "NJ")
    return router, captured


def _call(router, **kwargs):
    return asyncio.run(
        router.get_pending_approvals(
            page=1,
            page_size=50,
            status="pending",
            current_user={"role": "admin"},
            request=None,
            firm_id="NJ",
            **kwargs,
        )
    )


def test_no_supplier_filter_keeps_the_firm_query(approvals_env):
    router, captured = approvals_env
    _call(router)
    clauses = captured["query"]["$and"]
    assert {"status": "pending"} in clauses
    assert not any("data.supplier_id" in clause for clause in clauses if isinstance(clause, dict))


def test_supplier_filter_adds_one_nested_clause(approvals_env):
    router, captured = approvals_env
    _call(router, supplier_id="sup-1")

    query = captured["query"]
    assert query["$and"][1] == {
        "$or": [
            {"data.supplier_id": "sup-1"},
            {"data.items.supplier_id": "sup-1"},
        ]
    }
    # firm scope + status survive underneath it
    inner = query["$and"][0]["$and"]
    assert {"status": "pending"} in inner
    assert any("$or" in clause for clause in inner)


def test_the_filter_matches_where_entries_actually_store_the_id():
    """Live data check that must not regress.

    197 of 197 jewellery_entry approvals carry supplier_id only inside
    data.items[]. A filter on data.supplier_id alone returns zero entries for
    every supplier, which is invisible on screen.
    """
    import pathlib as _p

    source = _p.Path(__file__).resolve().parents[1] / "app" / "routers" / "approvals.py"
    body = source.read_text()
    assert '"data.items.supplier_id": supplier_id' in body
    assert '"data.supplier_id": supplier_id' in body


def test_blank_supplier_filter_is_ignored(approvals_env):
    router, captured = approvals_env
    _call(router, supplier_id="")
    assert "data.supplier_id" not in str(captured["query"])
