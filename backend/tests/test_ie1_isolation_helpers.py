"""Shared IE1 read guards (isolation audit 2026-11-23).

NJ sessions must not see or infer IE1 data even when historical rows were
mis-tagged firm_id=NJ, and IE1-only customer identities must stay out of NJ
directory reads. These helpers are the single source of truth for both rules.
"""
import asyncio
from types import SimpleNamespace

from app import dependencies
from app.dependencies import (
    IE1_REFERENCE_GUARD,
    audit_read_filter,
    firm_scope_filter,
    ie1_only_customer_guard,
    ie1_only_customer_ids,
)


def test_nj_audit_filter_drops_mistagged_ie1_rows():
    f = audit_read_filter("NJ")
    assert "$and" in f
    scope, guard = f["$and"]
    assert scope == firm_scope_filter("NJ")
    assert guard == IE1_REFERENCE_GUARD
    # The guard must reject an IE1 invoice number under any common details key.
    keys = {list(clause.keys())[0] for clause in guard["$nor"]}
    assert "details.invoice_number" in keys


def test_ie1_audit_filter_stays_owner_wide():
    # IE1 is the owner-wide view; no extra exclusion may hide NJ history.
    assert audit_read_filter("IE1") == firm_scope_filter("IE1")


def test_customer_guard_is_nin_and_noop_when_empty():
    assert ie1_only_customer_guard([]) == {}
    assert ie1_only_customer_guard(["c1", "c2"]) == {"id": {"$nin": ["c1", "c2"]}}


class _Invoices:
    def __init__(self, nj, ie1):
        self._nj = nj
        self._ie1 = ie1
        self.queries = []

    async def distinct(self, field, query):
        assert field == "customer_id"
        self.queries.append(query)
        if query == {"firm_id": "IE1"}:
            return self._ie1
        return self._nj


def test_ie1_only_ids_subtracts_nj_and_legacy(monkeypatch):
    invoices = _Invoices(nj=["both", "nj-only", None], ie1=["both", "ie1-only", None, ""])
    monkeypatch.setattr(
        dependencies, "get_database",
        lambda: SimpleNamespace(invoices=invoices), raising=False,
    )
    # The helper imports get_database from app.database at call time.
    import app.database as database_module
    monkeypatch.setattr(database_module, "get_database", lambda: SimpleNamespace(invoices=invoices))

    ids = asyncio.run(ie1_only_customer_ids())
    assert ids == ["ie1-only"]
    # NJ arm must include legacy untagged invoices, or legacy buyers would be
    # wrongly classified IE1-only and vanish from NJ.
    assert firm_scope_filter("NJ") in invoices.queries


def test_ie1_only_ids_empty_without_database(monkeypatch):
    import app.database as database_module
    monkeypatch.setattr(database_module, "get_database", lambda: None)
    assert asyncio.run(ie1_only_customer_ids()) == []