"""Regression: a supplier-side write made from the owner-wide IE1 view must be
stamped with the firm whose book it settles, not with IE1.

Production evidence (2026-12): 10 NJ settlements were stored with firm_id="IE1"
and disappeared from the NJ ledger, e.g. Astmangal NJ/151226/004 (15 g rate
cut). cause: the IE1 session is a combined view (firm_scope_filter includes NJ),
so the owner settles NJ suppliers while it is active, and the create endpoint
wrote the session firm onto the row. Settlement voucher numbers were also
hardcoded to the NJ/ prefix regardless of firm.
"""
import asyncio

import pytest

from app import dependencies
from app.routers import settlements


class _FakeColl:
    """Just enough Mongo for firm_for_supplier_write: firm_id equality + $in."""

    def __init__(self, docs):
        self.docs = docs
        self.queries = []

    async def find_one(self, query, projection=None):
        self.queries.append(query)
        for doc in self.docs:
            if all(_matches(doc, k, v) for k, v in query.items()):
                return doc
        return None


def _get(doc, path):
    value = doc
    for part in path.split("."):
        if isinstance(value, list):
            return [item.get(part) for item in value if isinstance(item, dict)]
        if not isinstance(value, dict):
            return None
        value = value.get(part)
    return value


def _matches(doc, key, cond):
    actual = _get(doc, key)
    if isinstance(cond, dict) and "$in" in cond:
        if isinstance(actual, list):
            return any(item in cond["$in"] for item in actual)
        return actual in cond["$in"]
    return actual == cond


class _FakeDB:
    def __init__(self, jewellery_entries=(), settlement_docs=()):
        self.jewellery_entries = _FakeColl(list(jewellery_entries))
        self.settlements = _FakeColl(list(settlement_docs))


def _patch_db(monkeypatch, db):
    monkeypatch.setattr(dependencies, "get_database", lambda: db)


def test_nj_session_write_keeps_nj_and_never_reads_the_database(monkeypatch):
    db = _FakeDB()
    _patch_db(monkeypatch, db)

    assert asyncio.run(dependencies.firm_for_supplier_write("NJ", ["sup-1"])) == "NJ"
    assert db.jewellery_entries.queries == []
    assert db.settlements.queries == []


def test_ie1_view_write_for_nj_only_supplier_is_stamped_nj(monkeypatch):
    _patch_db(monkeypatch, _FakeDB())

    assert asyncio.run(dependencies.firm_for_supplier_write("IE1", ["sup-astmangal"])) == "NJ"


def test_ie1_view_write_for_supplier_with_nj_history_stays_nj(monkeypatch):
    db = _FakeDB(jewellery_entries=[{
        "firm_id": "NJ",
        "items": [{"supplier_id": "sup-nj"}],
    }])
    _patch_db(monkeypatch, db)

    assert asyncio.run(dependencies.firm_for_supplier_write("IE1", ["sup-nj"])) == "NJ"


def test_ie1_view_write_for_supplier_with_ie1_jewellery_keeps_ie1(monkeypatch):
    db = _FakeDB(jewellery_entries=[{
        "firm_id": "IE1",
        "items": [{"supplier_id": "sup-ie1"}],
    }])
    _patch_db(monkeypatch, db)

    assert asyncio.run(dependencies.firm_for_supplier_write("IE1", ["sup-ie1"])) == "IE1"


def test_ie1_view_write_for_supplier_with_ie1_settlement_keeps_ie1(monkeypatch):
    db = _FakeDB(settlement_docs=[{"firm_id": "IE1", "supplier_id": "sup-ie1"}])
    _patch_db(monkeypatch, db)

    assert asyncio.run(dependencies.firm_for_supplier_write("IE1", ["sup-ie1"])) == "IE1"


def test_ie1_view_write_with_no_supplier_keeps_requested_firm(monkeypatch):
    db = _FakeDB()
    _patch_db(monkeypatch, db)

    assert asyncio.run(dependencies.firm_for_supplier_write("IE1", [])) == "IE1"
    assert db.jewellery_entries.queries == []


class _Counters:
    def __init__(self):
        self.calls = []
        self.sequence = {}

    async def find_one_and_update(self, query, update, upsert=False, return_document=False):
        self.calls.append(query["_id"])
        seq = self.sequence.get(query["_id"], 0) + update["$inc"]["sequence"]
        self.sequence[query["_id"]] = seq
        return {"_id": query["_id"], "sequence": seq}


@pytest.fixture()
def counters(monkeypatch):
    holder = _Counters()
    monkeypatch.setattr(settlements, "database", type("DB", (), {
        "db": type("Db", (), {"counters": holder})(),
    }))
    return holder


def test_settlement_voucher_number_uses_ie1_prefix_and_its_own_counter(counters):
    voucher = asyncio.run(settlements.generate_voucher_number("IE1"))

    date_code = settlements.get_date_code()
    assert voucher == f"IE1/{date_code}/001"
    assert counters.calls == [f"voucher_ie1_{date_code}"]


def test_settlement_voucher_number_defaults_to_nj_counter(counters):
    voucher = asyncio.run(settlements.generate_voucher_number())

    date_code = settlements.get_date_code()
    assert voucher == f"NJ/{date_code}/001"
    assert counters.calls == [f"voucher_nj_{date_code}"]
