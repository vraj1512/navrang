"""Merge history: recording, listing, and undoing a customer merge."""

import asyncio
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from app import database  # noqa: E402
from app.routers import customer_merge_history as history_router  # noqa: E402
from app.routers import customers as customers_router  # noqa: E402
from app.services.customer_directory import REFERENCE_COLLECTIONS, merge_update  # noqa: E402
from app.services import merge_undo  # noqa: E402


class FakeResult:
    def __init__(self, modified_count=0):
        self.modified_count = modified_count


def _matches(row, query):
    for key, value in (query or {}).items():
        if isinstance(value, dict) and "$in" in value:
            if row.get(key) not in value["$in"]:
                return False
        elif row.get(key) != value:
            return False
    return True


class FakeCursor:
    def __init__(self, rows):
        self.rows = list(rows)

    def sort(self, field, direction=-1):
        self.rows.sort(key=lambda row: str(row.get(field) or ""), reverse=direction < 0)
        return self

    def limit(self, limit):
        self.rows = self.rows[:limit]
        return self

    def __aiter__(self):
        async def gen():
            for row in self.rows:
                yield row

        return gen()


class FakeCollection:
    def __init__(self, rows=None):
        self.rows = [dict(row) for row in (rows or [])]
        self.inserted = []
        self.updates = []
        self.many_updates = []
        self.find_projections = []

    async def insert_one(self, doc, **kwargs):
        self.inserted.append(doc)
        self.rows.append(dict(doc))

    async def find_one(self, query, projection=None, **kwargs):
        for row in self.rows:
            if _matches(row, query):
                return dict(row)
        return None

    def find(self, query=None, projection=None):
        self.find_projections.append(projection)
        return FakeCursor([dict(row) for row in self.rows if _matches(row, query)])

    def _apply(self, row, update):
        row.update((update or {}).get("$set") or {})
        for key in (update or {}).get("$unset") or {}:
            row.pop(key, None)

    async def update_one(self, query, update, **kwargs):
        self.updates.append((dict(query), update))
        for row in self.rows:
            if _matches(row, query):
                self._apply(row, update)
                return FakeResult(1)
        return FakeResult(0)

    async def update_many(self, query, update, **kwargs):
        self.many_updates.append((dict(query), update))
        count = 0
        for row in self.rows:
            if _matches(row, query):
                self._apply(row, update)
                count += 1
        return FakeResult(count)


class FakeDB:
    """Mapping + attribute access, matching AsyncIOMotorDatabase."""

    def __init__(self, collections):
        self._collections = collections

    def __getitem__(self, name):
        return self._collections[name]

    def __getattr__(self, name):
        try:
            return self._collections[name]
        except KeyError:
            raise AttributeError(name) from None


def _db(**collections):
    collections.setdefault("audit_logs", FakeCollection())
    database.db = FakeDB(collections)
    return database.db


KEEPER = {"id": "k1", "name": "Keeper"}
DUPLICATE = {
    "id": "d1",
    "name": "Duplicate",
    "contact": "9876543210",
    "deleted_at": None,
    "city": "Junagadh",
}


def test_record_and_list_merges():
    undo_rows = FakeCollection()
    _db(customer_merge_undo=undo_rows)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE],
        {"d1": {"invoices": ["i1", "i2"], "orders": ["o1"]}},
        {"id": "u1", "username": "admin"},
    ))

    assert record["keeper_id"] == "k1"
    assert record["keeper_name"] == "Keeper"
    assert record["created_by"] == "u1"
    assert record["undone_at"] is None
    entry = record["duplicates"][0]
    assert entry["id"] == "d1"
    assert entry["snapshot"]["name"] == "Duplicate"
    assert entry["moved"] == {"invoices": ["i1", "i2"], "orders": ["o1"]}
    assert record["moved_counts"] == {"invoices": 2, "orders": 1}
    assert undo_rows.inserted == [record]

    # A second, newer merge sorts first in the history list.
    undo_rows.rows[0]["created_at"] = "2026-01-01T10:00:00+05:30"
    asyncio.run(merge_undo.record_merge(
        KEEPER, [{"id": "d2", "name": "Later"}], {}, {"id": "u1", "username": "admin"}
    ))
    undo_rows.rows[1]["created_at"] = "2026-02-01T10:00:00+05:30"

    listed = asyncio.run(merge_undo.list_merges(limit=50))
    assert [row["keeper_id"] for row in listed] == ["k1", "k1"]
    assert listed[0]["id"] == undo_rows.rows[1]["id"]
    assert listed[0]["moved_total"] == 0
    assert listed[1]["moved_total"] == 3
    assert listed[1]["undone"] is False


def test_undo_restores_duplicate_and_only_recorded_ids():
    undo_rows = FakeCollection([{
        "id": "m1",
        "keeper_id": "k1",
        "keeper_name": "Keeper",
        "duplicates": [{
            "id": "d1",
            "name": "Duplicate",
            "snapshot": dict(DUPLICATE),
            "moved": {"invoices": ["i1"]},
            "moved_counts": {"invoices": 1},
        }],
        "moved": {"invoices": ["i1"]},
        "moved_counts": {"invoices": 1},
        "created_at": "2026-01-01T10:00:00+05:30",
        "undone_at": None,
    }])
    customers = FakeCollection([{
        "id": "d1", "name": "Duplicate", "deleted_at": "2026-01-02",
        "merged_into": "k1", "source_note": "Merged into Keeper (k1)",
    }])
    invoices = FakeCollection([
        {"id": "i1", "customer_id": "k1"},  # recorded: moves back
        {"id": "i2", "customer_id": "k1"},  # never recorded: stays with keeper
        {"id": "i3", "customer_id": "other"},  # belongs elsewhere: untouched
    ])
    _db(customer_merge_undo=undo_rows, customers=customers, invoices=invoices)

    summary = asyncio.run(merge_undo.undo_merge(
        "m1", {"id": "u1", "username": "admin"}
    ))

    restored = customers.rows[0]
    assert restored["name"] == "Duplicate"
    assert restored["city"] == "Junagadh"
    assert "deleted_at" not in restored
    assert "merged_into" not in restored
    assert "_id" not in restored

    owners = {row["id"]: row["customer_id"] for row in invoices.rows}
    assert owners == {"i1": "d1", "i2": "k1", "i3": "other"}
    assert summary["restored"] == ["d1"]
    assert summary["moved_back"] == {"invoices": 1}
    assert summary["undone_at"]

    record = undo_rows.rows[0]
    assert record["undone_at"] == summary["undone_at"]
    assert record["undone_by"] == "u1"


def test_undo_missing_and_second_undo_conflicts_via_router():
    undo_rows = FakeCollection([{
        "id": "m1",
        "keeper_id": "k1",
        "keeper_name": "Keeper",
        "duplicates": [{"id": "d1", "name": "Duplicate", "snapshot": {"id": "d1"}, "moved": {}}],
        "moved": {},
        "created_at": "2026-01-01T10:00:00+05:30",
        "undone_at": None,
    }])
    _db(customer_merge_undo=undo_rows, customers=FakeCollection([{"id": "d1"}]))

    asyncio.run(history_router.undo_customer_merge("m1", {"id": "u1", "username": "admin"}))

    with pytest.raises(HTTPException) as already:
        asyncio.run(history_router.undo_customer_merge("m1", {"id": "u1", "username": "admin"}))
    assert already.value.status_code == 409

    with pytest.raises(HTTPException) as missing:
        asyncio.run(history_router.undo_customer_merge("nope", {"id": "u1", "username": "admin"}))
    assert missing.value.status_code == 404


def test_list_merges_endpoint_shape():
    undo_rows = FakeCollection([{
        "id": "m1", "keeper_id": "k1", "keeper_name": "Keeper",
        "duplicates": [], "moved": {}, "moved_counts": {"invoices": 2},
        "created_at": "2026-01-01T10:00:00+05:30", "undone_at": None,
    }])
    _db(customer_merge_undo=undo_rows)

    payload = asyncio.run(history_router.list_customer_merges(limit=50, _={"id": "u1"}))
    assert payload["count"] == 1
    assert payload["items"][0]["keeper_name"] == "Keeper"
    assert payload["items"][0]["moved_total"] == 2

def test_merge_customers_records_move_ids_and_snapshot(monkeypatch):
    """The live merge path must record the exact rows it repointed."""
    docs = [
        {"id": "k1", "name": "Aminbhai Ladak", "contact": "9825846588",
         "city": "Junagadh", "created_at": "2025-11-01T10:00:00+05:30"},
        {"id": "d1", "name": "Aminbhai Ladak", "contact": "9825846588",
         "city": "Junagadh", "created_at": "2025-12-01T10:00:00+05:30"},
    ]
    collections = {name: FakeCollection() for name in REFERENCE_COLLECTIONS}
    collections["invoices"] = FakeCollection([
        {"id": "i1", "customer_id": "d1"},
        {"id": "i2", "customer_id": "d1"},
        {"id": "i3", "customer_id": "someone-else"},
    ])
    undo_rows = FakeCollection()
    db = _db(
        customer_merge_undo=undo_rows,
        customers=FakeCollection(docs),
        **collections,
    )
    monkeypatch.setattr(customers_router.database, "get_mongo_client", lambda: None)

    result = asyncio.run(customers_router.merge_customers(
        request=SimpleNamespace(client=None),
        payload={"keeper_id": "k1", "duplicate_ids": ["d1"]},
        current_user={"id": "u1", "username": "admin"},
    ))

    assert result["merged"] == 1
    duplicate = next(row for row in db["customers"].rows if row["id"] == "d1")
    assert duplicate["merged_into"] == "k1"
    assert duplicate["deleted_at"]

    assert len(undo_rows.inserted) == 1
    record = undo_rows.inserted[0]
    assert record["keeper_id"] == "k1"
    entry = record["duplicates"][0]
    assert entry["id"] == "d1"
    assert entry["snapshot"]["contact"] == "9825846588"
    assert "merged_into" not in entry["snapshot"]
    assert entry["moved"] == {"invoices": ["i1", "i2"]}
    assert record["moved_counts"] == {"invoices": 2}


def test_undo_restores_invoice_phone_snapshot():
    undo_rows = FakeCollection()
    customers = FakeCollection([dict(DUPLICATE)])
    invoices = FakeCollection([
        {"id": "i1", "customer_id": "k1", "customer_phone": "9999999999", "customer_whatsapp": "9999999999"},
    ])
    _db(customer_merge_undo=undo_rows, customers=customers, invoices=invoices)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE],
        {"d1": {"invoices": ["i1"]}},
        {"id": "u1", "username": "admin"},
        moved_phones={"d1": {"i1": {"customer_phone": "9876543210", "customer_whatsapp": "9876543210"}}},
    ))
    asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    row = asyncio.run(invoices.find_one({"id": "i1"}))
    assert row["customer_id"] == "d1"
    assert row["customer_phone"] == "9876543210"
    assert row["customer_whatsapp"] == "9876543210"


def test_undo_refuses_when_a_duplicate_was_hard_deleted():
    undo_rows = FakeCollection()
    customers = FakeCollection([])  # duplicate d1 no longer exists
    invoices = FakeCollection([{"id": "i1", "customer_id": "k1"}])
    _db(customer_merge_undo=undo_rows, customers=customers, invoices=invoices)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE],
        {"d1": {"invoices": ["i1"]}},
        {"id": "u1", "username": "admin"},
    ))
    with pytest.raises(merge_undo.MergeUndoConflict):
        asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    assert asyncio.run(invoices.find_one({"id": "i1"}))["customer_id"] == "k1"


def test_undo_handles_multiple_duplicates_and_restores_each_reference():
    undo_rows = FakeCollection()
    customers = FakeCollection([dict(DUPLICATE), {**DUPLICATE, "id": "d2", "name": "Duplicate Two"}])
    invoices = FakeCollection([
        {"id": "i1", "customer_id": "k1", "customer_phone": "k-phone"},
        {"id": "i2", "customer_id": "k1", "customer_phone": "k-phone"},
    ])
    _db(customer_merge_undo=undo_rows, customers=customers, invoices=invoices)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE, {**DUPLICATE, "id": "d2", "name": "Duplicate Two"}],
        {"d1": {"invoices": ["i1"]}, "d2": {"invoices": ["i2"]}},
        {"id": "u1", "username": "admin"},
        moved_phones={
            "d1": {"i1": {"customer_phone": "p1", "customer_whatsapp": "p1"}},
            "d2": {"i2": {"customer_phone": "p2", "customer_whatsapp": "p2"}},
        },
    ))
    summary = asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    assert sorted(summary["restored"]) == ["d1", "d2"]
    assert asyncio.run(invoices.find_one({"id": "i1"}))["customer_id"] == "d1"
    assert asyncio.run(invoices.find_one({"id": "i1"}))["customer_phone"] == "p1"
    assert asyncio.run(invoices.find_one({"id": "i2"}))["customer_id"] == "d2"
    assert asyncio.run(invoices.find_one({"id": "i2"}))["customer_phone"] == "p2"


def test_undo_does_not_steal_a_reference_already_reassigned():
    undo_rows = FakeCollection()
    customers = FakeCollection([dict(DUPLICATE)])
    invoices = FakeCollection([{"id": "i1", "customer_id": "someone-else"}])
    _db(customer_merge_undo=undo_rows, customers=customers, invoices=invoices)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE],
        {"d1": {"invoices": ["i1"]}},
        {"id": "u1", "username": "admin"},
    ))
    asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    assert asyncio.run(invoices.find_one({"id": "i1"}))["customer_id"] == "someone-else"


def test_merge_list_does_not_expose_invoice_phone_snapshots():
    undo_rows = FakeCollection()
    _db(customer_merge_undo=undo_rows)
    asyncio.run(merge_undo.record_merge(
        KEEPER,
        [DUPLICATE],
        {"d1": {"invoices": ["i1"]}},
        {"id": "u1", "username": "admin"},
        moved_phones={"d1": {"i1": {"customer_phone": "p1"}}},
    ))

    rows = asyncio.run(merge_undo.list_merges())
    assert rows
    projection = undo_rows.find_projections[-1] or {}
    assert projection.get("duplicates.phone_snapshot") == 0
    assert projection.get("duplicates.snapshot") == 0


def test_undo_removes_the_merge_note_when_the_duplicate_had_none():
    undo_rows = FakeCollection()
    customers = FakeCollection([dict(DUPLICATE)])
    _db(customer_merge_undo=undo_rows, customers=customers)

    record = asyncio.run(merge_undo.record_merge(
        KEEPER, [DUPLICATE], {}, {"id": "u1", "username": "admin"},
    ))
    # What the real merge writes onto the duplicate after recording.
    customers.rows[0]["source_note"] = "Merged into Keeper (k1)"
    asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    assert "source_note" not in customers.rows[0]


def test_undo_restores_keeper_totals_and_inherited_fields():
    undo_rows = FakeCollection()
    keeper = {**KEEPER, "legacy_total_spend": 0, "legacy_invoice_count": 0, "merged_count": None}
    duplicate = {
        **DUPLICATE,
        "legacy_total_spend": 500,
        "legacy_invoice_count": 2,
        "family_id": "f1",
    }
    merged = {**keeper, **merge_update(keeper, duplicate)}
    customers = FakeCollection([merged, dict(duplicate)])
    _db(customer_merge_undo=undo_rows, customers=customers)

    record = asyncio.run(merge_undo.record_merge(
        keeper, [duplicate], {}, {"id": "u1", "username": "admin"}, keeper_after=merged,
    ))
    asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    row = asyncio.run(customers.find_one({"id": "k1"}))
    assert row["legacy_total_spend"] == 0
    assert row["legacy_invoice_count"] == 0
    assert "contact" not in row
    assert "family_id" not in row
    assert "merged_count" not in row


def test_undo_keeps_a_keeper_field_edited_after_the_merge():
    undo_rows = FakeCollection()
    keeper = {**KEEPER, "merged_count": None}
    merged = {**keeper, **merge_update(keeper, DUPLICATE)}
    customers = FakeCollection([merged, dict(DUPLICATE)])
    _db(customer_merge_undo=undo_rows, customers=customers)

    record = asyncio.run(merge_undo.record_merge(
        keeper, [DUPLICATE], {}, {"id": "u1", "username": "admin"}, keeper_after=merged,
    ))
    customers.rows[0]["contact"] = "9000000000"  # edited after the merge
    summary = asyncio.run(merge_undo.undo_merge(record["id"], {"id": "u1", "username": "admin"}))

    assert customers.rows[0]["contact"] == "9000000000"
    assert "contact" in summary["keeper_fields_kept"]
