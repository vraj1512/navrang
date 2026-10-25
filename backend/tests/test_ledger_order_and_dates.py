"""Supplier Ledger 2.0 — backend validation.

Covers the two things the new endpoints can get wrong and that a build cannot
catch:

1. `_reanchor_settlement_date` must move the calendar day without shifting the
   clock time, must refuse the future, and must not crash on junk. Stored dates
   are ISO strings that are also sorted lexicographically, so a regression here
   silently reorders the ledger.
2. `update_ledger_order` must refuse a stale id set, refuse duplicates, and
   write `display_order` in exactly the submitted order across BOTH collections
   that make up the settled-out column.

No database is required: the collection surface the endpoint touches is stubbed.
"""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException


# ── stubs ────────────────────────────────────────────────────────────────────

class _Cursor:
    def __init__(self, rows):
        self._rows = rows

    async def to_list(self, _limit):
        return list(self._rows)


class FakeCollection:
    def __init__(self, rows):
        self.rows = rows
        self.bulk_calls = []

    def find(self, query, projection=None):
        return _Cursor(self.rows)

    async def find_one(self, query):
        for row in self.rows:
            if row.get("id") == query.get("id"):
                return row
        return None

    async def bulk_write(self, operations, ordered=False):
        self.bulk_calls.append(list(operations))
        return SimpleNamespace(modified_count=len(operations))

    async def update_many(self, query, update):
        ids = set((query.get("id") or {}).get("$in", []))
        touched = 0
        for row in self.rows:
            if row.get("id") in ids:
                for key in (update.get("$unset") or {}):
                    row.pop(key, None)
                for key, value in (update.get("$set") or {}).items():
                    row[key] = value
                touched += 1
        self.unset_calls = getattr(self, "unset_calls", [])
        self.unset_calls.append((query, update))
        return SimpleNamespace(modified_count=touched)


class FakeDB:
    def __init__(self, collections):
        self._collections = collections

    def __getitem__(self, name):
        return self._collections.setdefault(name, FakeCollection([]))

    def __getattr__(self, name):
        # The router reaches collections both ways: `db[name]` for the generic
        # loop, `db.suppliers` for the supplier lookup.
        if name.startswith('_'):
            raise AttributeError(name)
        return self.__getitem__(name)


def _entry(entry_id, display_order=None):
    return {
        "id": entry_id,
        "entry_date": "2026-10-01T10:00:00+05:30",
        "items": [{"supplier_id": "sup-1"}],
        "status": "approved",
        "display_order": display_order,
    }


def _settlement(settlement_id, display_order=None):
    return {
        "id": settlement_id,
        "supplier_id": "sup-1",
        "settlement_date": "2026-10-02T15:30:00+05:30",
        "settlement_type": "fine_metal",
        "amount": 10.0,
        "deleted_at": None,
        "display_order": display_order,
    }


def _return(return_id, display_order=None):
    return {
        "id": return_id,
        "supplier_id": "sup-1",
        "return_date": "2026-10-03T09:15:00+05:30",
        "fine_metal_returned": 2.0,
        "deleted_at": None,
        "display_order": display_order,
    }


@pytest.fixture
def ledger_router(monkeypatch):
    from app.routers import ledger as router_module
    from app import database

    supplier = {"id": "sup-1", "name": "Mehta Gold Traders"}
    collections = {
        "suppliers": FakeCollection([supplier]),
        "jewellery_entries": FakeCollection([_entry("e1"), _entry("e2"), _entry("e3")]),
        "settlements": FakeCollection([_settlement("s1"), _settlement("s2")]),
        "supplier_returns": FakeCollection([_return("r1")]),
    }
    fake_db = FakeDB(collections)

    monkeypatch.setattr(database, "db", fake_db)
    monkeypatch.setattr(router_module, "verify_firm_access", lambda firm, request: "NJ")

    invalidations = []
    audits = []

    async def fake_invalidate(key):
        invalidations.append(key)

    async def fake_audit(**kwargs):
        audits.append(kwargs)

    monkeypatch.setattr(router_module, "invalidate_cache", fake_invalidate)
    monkeypatch.setattr(router_module, "create_audit_log", fake_audit)

    return SimpleNamespace(
        module=router_module,
        collections=collections,
        invalidations=invalidations,
        audits=audits,
    )


def _order_clear(router_module, column):
    payload = router_module.LedgerOrderUpdate(column=column, clear=True)
    return asyncio.run(
        router_module.update_ledger_order(
            "sup-1",
            payload,
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            current_user={"role": "admin", "username": "tester"},
            _=None,
        )
    )


def _order(router_module, column, ids):
    payload = router_module.LedgerOrderUpdate(column=column, ordered_ids=ids)
    return asyncio.run(
        router_module.update_ledger_order(
            "sup-1",
            payload,
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            current_user={"role": "admin", "username": "tester"},
            _=None,
        )
    )


# ── ordering ─────────────────────────────────────────────────────────────────

def test_reorder_writes_the_submitted_order(ledger_router):
    r = ledger_router
    result = _order(r.module, "entries", ["e3", "e1", "e2"])

    assert result["updated"] == 3
    written = r.collections["jewellery_entries"].bulk_calls[0]
    positions = {op._filter["id"]: op._doc["$set"]["display_order"] for op in written}
    assert positions == {"e3": 0, "e1": 1, "e2": 2}


def test_reorder_rejects_a_stale_id_set(ledger_router):
    r = ledger_router
    with pytest.raises(HTTPException) as exc:
        _order(r.module, "entries", ["e1", "e2"])
    assert exc.value.status_code == 409
    assert "refresh" in exc.value.detail.lower()
    # Nothing may be written when the ledger moved underneath the client.
    assert r.collections["jewellery_entries"].bulk_calls == []


def test_reorder_rejects_an_unknown_id(ledger_router):
    r = ledger_router
    with pytest.raises(HTTPException) as exc:
        _order(r.module, "entries", ["e1", "e2", "ghost"])
    assert exc.value.status_code == 409


def test_reorder_rejects_duplicates(ledger_router):
    r = ledger_router
    with pytest.raises(HTTPException) as exc:
        _order(r.module, "entries", ["e1", "e1", "e3"])
    # e1/e1/e3 is both duplicate and missing e2; duplicates are checked after
    # the set comparison, so either 400 or 409 is a correct refusal.
    assert exc.value.status_code in (400, 409)


def test_settled_out_spans_both_collections_in_one_sequence(ledger_router):
    r = ledger_router
    result = _order(r.module, "settled_out", ["r1", "s1", "s2"])

    assert result["updated"] == 3
    settlement_ops = r.collections["settlements"].bulk_calls[0]
    return_ops = r.collections["supplier_returns"].bulk_calls[0]

    positions = {}
    for op in settlement_ops + return_ops:
        positions[op._filter["id"]] = op._doc["$set"]["display_order"]
    # The combined column keeps one global sequence so a return can sit
    # between two settlements on screen.
    assert positions == {"r1": 0, "s1": 1, "s2": 2}


def test_reorder_invalidates_the_supplier_ledger_cache(ledger_router):
    r = ledger_router
    _order(r.module, "entries", ["e1", "e2", "e3"])
    assert any("ledger:supplier:sup-1" in key for key in r.invalidations)
    assert "ledger:*" in r.invalidations


def test_reorder_is_audit_logged(ledger_router):
    r = ledger_router
    _order(r.module, "entries", ["e2", "e1", "e3"])
    assert r.audits and r.audits[0]["action"] == "ledger_reordered"
    assert r.audits[0]["details"]["column"] == "entries"


def test_reorder_rejects_an_unknown_column():
    from app.routers.ledger import LedgerOrderUpdate

    with pytest.raises(Exception):
        LedgerOrderUpdate(column="everything", ordered_ids=["a"])


# ── settlement date ──────────────────────────────────────────────────────────

def test_date_moves_the_day_and_keeps_the_clock_time():
    from app.routers.settlements import _reanchor_settlement_date

    moved = _reanchor_settlement_date("2026-10-02T15:30:00+05:30", "2026-10-09")
    assert moved == "2026-10-09T15:30:00+05:30"


def test_date_keeps_the_original_offset():
    from app.routers.settlements import _reanchor_settlement_date

    moved = _reanchor_settlement_date("2026-10-02T15:30:00+05:30", "2025-01-31")
    assert moved.endswith("+05:30")
    assert moved.startswith("2025-01-31T15:30")


def test_date_rejects_the_future():
    from app.routers.settlements import _reanchor_settlement_date

    with pytest.raises(HTTPException) as exc:
        _reanchor_settlement_date("2026-10-02T15:30:00+05:30", "2999-01-01")
    assert exc.value.status_code == 400
    assert "future" in exc.value.detail.lower()


@pytest.mark.parametrize("junk", ["", "not-a-date", "2026-13-40", "18/10/2026"])
def test_date_rejects_junk(junk):
    from app.routers.settlements import _reanchor_settlement_date

    with pytest.raises(HTTPException) as exc:
        _reanchor_settlement_date("2026-10-02T15:30:00+05:30", junk)
    assert exc.value.status_code == 400


def test_date_survives_an_unparseable_original():
    from app.routers.settlements import _reanchor_settlement_date

    moved = _reanchor_settlement_date("garbage", "2026-10-09")
    assert moved.startswith("2026-10-09T12:00")
    assert moved.endswith("+05:30")


def test_date_is_lexicographically_sortable():
    """Stored dates are sorted as strings by the ledger query.

    Uses fixed past dates so the test does not start failing as the clock moves.
    """
    from app.routers.settlements import _reanchor_settlement_date

    older = _reanchor_settlement_date("2020-01-02T15:30:00+05:30", "2020-01-10")
    newer = _reanchor_settlement_date("2020-01-02T15:30:00+05:30", "2020-06-20")
    assert older < newer


# ── clearing a manual order ──────────────────────────────────────────────────
#
# Rewriting display_order in date order is not the same as having no manual
# order: the client treats "any row has display_order" as "this column is
# manual", so a rewrite left the column pinned to manual mode after a reset.

def test_clear_unsets_display_order(ledger_router):
    r = ledger_router
    r.collections["jewellery_entries"].rows[0]["display_order"] = 4

    result = _order_clear(r.module, "entries")

    assert result["cleared"] is True
    assert result["updated"] == 3
    assert all("display_order" not in row for row in r.collections["jewellery_entries"].rows)


def test_clear_spans_both_settled_collections(ledger_router):
    r = ledger_router
    r.collections["settlements"].rows[0]["display_order"] = 0
    r.collections["supplier_returns"].rows[0]["display_order"] = 1

    result = _order_clear(r.module, "settled_out")

    assert result["updated"] == 3
    assert all("display_order" not in row for row in r.collections["settlements"].rows)
    assert all("display_order" not in row for row in r.collections["supplier_returns"].rows)


def test_clear_invalidates_and_audits(ledger_router):
    r = ledger_router
    _order_clear(r.module, "entries")
    assert "ledger:*" in r.invalidations
    assert r.audits and r.audits[0]["action"] == "ledger_order_cleared"


def test_clear_and_ids_together_are_rejected():
    from app.routers.ledger import LedgerOrderUpdate

    with pytest.raises(Exception):
        LedgerOrderUpdate(column="entries", ordered_ids=["a"], clear=True)


def test_neither_ids_nor_clear_is_rejected():
    from app.routers.ledger import LedgerOrderUpdate

    with pytest.raises(Exception):
        LedgerOrderUpdate(column="entries")
