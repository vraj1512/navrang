"""Bulk customer field edits: validation, overwrite, and fill-blank semantics."""

import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from app.routers import customer_bulk  # noqa: E402


class FakeCursor:
    def __init__(self, rows):
        self._rows = rows

    def __aiter__(self):
        self._iterator = iter(self._rows)
        return self

    async def __anext__(self):
        try:
            return next(self._iterator)
        except StopIteration:
            raise StopAsyncIteration


class FakeCollection:
    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.find_calls = []
        self.update_many_calls = []
        self.bulk_write_calls = []

    def find(self, query, projection=None):
        self.find_calls.append((query, projection))
        wanted = set(query.get("id", {}).get("$in", []))
        rows = [
            row
            for row in self.rows
            if row.get("id") in wanted and row.get("deleted_at") is None
        ]
        if projection:
            rows = [
                {key: row[key] for key in projection if key in row and key != "_id"}
                for row in rows
            ]
        return FakeCursor(rows)

    async def update_many(self, query, update):
        self.update_many_calls.append((query, update))
        wanted = set(query.get("id", {}).get("$in", []))
        matched = [
            row
            for row in self.rows
            if row.get("id") in wanted and row.get("deleted_at") is None
        ]
        for row in matched:
            row.update(update["$set"])
        return SimpleNamespace(modified_count=len(matched))

    async def bulk_write(self, operations, ordered=False):
        self.bulk_write_calls.append((operations, ordered))
        modified = 0
        for operation in operations:
            target = operation._filter
            for row in self.rows:
                if row.get("id") == target.get("id") and row.get("deleted_at") is None:
                    row.update(operation._doc["$set"])
                    modified += 1
                    break
        return SimpleNamespace(modified_count=modified)


@pytest.fixture
def store(monkeypatch):
    collection = FakeCollection()
    monkeypatch.setattr(
        customer_bulk.database, "db", SimpleNamespace(customers=collection)
    )
    return collection


@pytest.fixture
def audit(monkeypatch):
    calls = []

    async def fake_audit(**kwargs):
        calls.append(kwargs)

    monkeypatch.setattr(customer_bulk, "create_audit_log", fake_audit)
    return calls


def _rows(*rows):
    return list(rows)


def _customer(cid, **fields):
    row = {"id": cid, "deleted_at": None}
    row.update(fields)
    return row


async def _call(payload, user=None):
    return await customer_bulk.customer_bulk_update(payload, user or {"id": "u1"})


# ---------------------------------------------------------------- validation


@pytest.mark.asyncio
async def test_ids_are_required(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": [], "set": {"city": "Junagadh"}})
    assert exc.value.status_code == 400
    assert "customer_ids" in exc.value.detail


@pytest.mark.asyncio
async def test_too_many_customers_rejected(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call(
            {
                "customer_ids": [str(i) for i in range(2001)],
                "set": {"city": "Junagadh"},
            }
        )
    assert exc.value.status_code == 400
    assert "Too many" in exc.value.detail
    assert store.find_calls == []
    assert store.update_many_calls == []


@pytest.mark.asyncio
async def test_unknown_field_rejected(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": {"tags": "vip"}})
    assert exc.value.status_code == 400
    assert "Unsupported field" in exc.value.detail


@pytest.mark.asyncio
async def test_set_must_be_an_object(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": ["city"]})
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_blank_set_rejected(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": {"city": "   ", "address": None}})
    assert exc.value.status_code == 400
    assert "At least one" in exc.value.detail


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "field,value",
    [
        ("religion", "x" * 101),
        ("caste", "x" * 101),
        ("address", "x" * 501),
        ("village", "x" * 101),
        ("city", "x" * 101),
    ],
)
async def test_field_length_limits(store, audit, field, value):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": {field: value}})
    assert exc.value.status_code == 400
    assert field in exc.value.detail


@pytest.mark.asyncio
@pytest.mark.parametrize("pincode", ["12345", "1234567", "abcdef", "36 001"])
async def test_invalid_pincode_rejected(store, audit, pincode):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": {"pincode": pincode}})
    assert exc.value.status_code == 400
    assert "pincode" in exc.value.detail


@pytest.mark.asyncio
async def test_invalid_mode_rejected(store, audit):
    with pytest.raises(HTTPException) as exc:
        await _call({"customer_ids": ["c1"], "set": {"city": "A"}, "mode": "merge"})
    assert exc.value.status_code == 400
    assert "mode" in exc.value.detail


# ----------------------------------------------------------------- overwrite


@pytest.mark.asyncio
async def test_overwrite_sets_every_field_on_every_customer(store, audit):
    store.rows = _rows(
        _customer("c1", city="Old City", address="Old Road"),
        _customer("c2", city=None),
    )
    response = await _call(
        {
            "customer_ids": ["c1", "c2", "c2"],
            "set": {"city": "Junagadh", "pincode": "362001"},
            "mode": "overwrite",
        },
        user={"id": "u1", "username": "admin"},
    )

    assert response == {"updated": 2, "fields": ["city", "pincode"]}
    assert len(store.update_many_calls) == 1
    query, update = store.update_many_calls[0]
    assert query == {"id": {"$in": ["c1", "c2"]}, "deleted_at": None}
    assert update["$set"]["city"] == "Junagadh"
    assert update["$set"]["pincode"] == "362001"
    assert "updated_at" in update["$set"]
    # Overwrite replaces an existing value, unlike fill_blank.
    assert store.rows[0]["city"] == "Junagadh"
    assert store.rows[0]["address"] == "Old Road"
    # No fill-blank scan was needed.
    assert store.find_calls == []


@pytest.mark.asyncio
async def test_overwrite_audits_count_and_field_names_only(store, audit):
    store.rows = _rows(_customer("c1"))
    await _call(
        {
            "customer_ids": ["c1"],
            "set": {"religion": "Hindu", "caste": "Mer", "address": "12 Main Road"},
            "mode": "overwrite",
        },
        user={"id": "u1", "username": "admin"},
    )

    assert len(audit) == 1
    entry = audit[0]
    assert entry["action"] == "customer_bulk_update"
    assert entry["resource_type"] == "customer"
    assert entry["user"] == {"id": "u1", "username": "admin"}
    assert entry["details"]["updated"] == 1
    assert entry["details"]["fields"] == ["religion", "caste", "address"]
    assert entry["details"]["mode"] == "overwrite"
    serialized = str(entry)
    for value in ("Hindu", "Mer", "12 Main Road"):
        assert value not in serialized


# --------------------------------------------------------------- fill_blank


@pytest.mark.asyncio
async def test_fill_blank_only_writes_empty_fields(store, audit):
    store.rows = _rows(
        _customer("c1", city=None, address="Existing Road", pincode=""),
        _customer("c2", city="Rajkot", address="Second Road", pincode="360001"),
        _customer("c3", city="   ", address="   ", pincode=None),
    )
    response = await _call(
        {
            "customer_ids": ["c1", "c2", "c3"],
            "set": {"city": "Junagadh", "address": "New Road", "pincode": "362001"},
            "mode": "fill_blank",
        },
        user={"id": "u1"},
    )

    assert response == {
        "updated": 2,
        "fields": ["address", "city", "pincode"],
    }

    assert len(store.bulk_write_calls) == 1
    operations, ordered = store.bulk_write_calls[0]
    assert ordered is False
    by_id = {op._filter["id"]: op._doc["$set"] for op in operations}
    assert set(by_id) == {"c1", "c3"}

    # c1 had an existing address: it must be preserved.
    assert by_id["c1"]["city"] == "Junagadh"
    assert by_id["c1"]["pincode"] == "362001"
    assert "address" not in by_id["c1"]
    assert "updated_at" in by_id["c1"]

    # c2 already had every value: no write at all.
    assert "c2" not in by_id

    # c3 had whitespace-only values, treated as blank.
    assert by_id["c3"]["city"] == "Junagadh"
    assert by_id["c3"]["address"] == "New Road"
    assert by_id["c3"]["pincode"] == "362001"

    # Existing values on disk are untouched by fill_blank.
    assert store.rows[0]["address"] == "Existing Road"
    assert store.rows[1]["city"] == "Rajkot"


@pytest.mark.asyncio
async def test_fill_blank_with_nothing_to_fill_reports_zero(store, audit):
    store.rows = _rows(_customer("c1", city="Rajkot"))
    response = await _call(
        {"customer_ids": ["c1"], "set": {"city": "Junagadh"}, "mode": "fill_blank"}
    )

    assert response == {"updated": 0, "fields": ["city"]}
    assert store.find_calls, "fill_blank should scan the selected customers"
    assert store.bulk_write_calls == []
    assert audit[0]["details"]["updated"] == 0


@pytest.mark.asyncio
async def test_fill_blank_skips_deleted_customers(store, audit):
    store.rows = _rows(
        _customer("c1", city=None),
        {"id": "c2", "deleted_at": "2026-01-01T00:00:00+05:30", "city": None},
    )
    response = await _call(
        {"customer_ids": ["c1", "c2"], "set": {"city": "Junagadh"}, "mode": "fill_blank"}
    )

    assert response["updated"] == 1
    assert len(store.bulk_write_calls) == 1
    operations, _ = store.bulk_write_calls[0]
    assert [op._filter["id"] for op in operations] == ["c1"]
    assert store.rows[1]["city"] is None