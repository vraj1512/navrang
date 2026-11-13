import asyncio
import os
from types import SimpleNamespace

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import pytest
from fastapi import HTTPException

from app.routers import billing


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def __aiter__(self):
        self._it = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class FakeCollection:
    def __init__(self, rows=None):
        self.rows = rows or []
        self.updates = []

    def find(self, query=None, *_args, **_kwargs):
        rows = self.rows
        # Honour the status filter the endpoint applies: cancelled invoices
        # release their serial, so they must not appear in the high-water mark.
        status_filter = (query or {}).get("status")
        if isinstance(status_filter, dict) and "$ne" in status_filter:
            rows = [r for r in rows if r.get("status") != status_filter["$ne"]]
        return Cursor(rows)

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update))

        class Result:
            matched_count = 1
            upserted_id = None

        return Result()

    async def insert_one(self, document):
        self.inserted = getattr(self, "inserted", [])
        self.inserted.append(document)

    async def find_one(self, *_args, **_kwargs):
        return getattr(self, "single", None)

    async def count_documents(self, *_args, **_kwargs):
        return 0


def install(monkeypatch, invoice_numbers):
    """`invoice_numbers` items are a number, or a (number, status) pair."""
    rows = []
    for entry in invoice_numbers:
        if isinstance(entry, tuple):
            number, status = entry
            rows.append({"invoice_number": number, "status": status})
        else:
            rows.append({"invoice_number": entry, "status": "Finalized"})

    invoices = FakeCollection(rows)
    counters = FakeCollection()
    audits = FakeCollection()
    monkeypatch.setattr(billing.database, "db", SimpleNamespace(
        invoices=invoices, counters=counters, audit_logs=audits
    ))
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, request: firm_id)
    monkeypatch.setattr(billing, "create_audit_log", lambda **kwargs: asyncio.sleep(0))
    return counters


def reset(new_start, force=False, firm_id="NJ"):
    return asyncio.run(billing.reset_invoice_counter(
        request=None, new_start=new_start, force=force, firm_id=firm_id,
        current_user={"username": "test", "role": "admin"},
    ))


def test_reset_past_finalized_invoices_to_the_next_unused_number(monkeypatch):
    counters = install(monkeypatch, ["NJ/1/INV/0122", "NJ/1/INV/0123"])

    result = reset(124)

    assert result["message"] == "Counter reset. Next invoice will be NJ/1/INV/0124"
    assert counters.updates[0][1]["$set"]["sequence_value"] == 123


def test_reset_still_refuses_to_reuse_an_issued_number(monkeypatch):
    install(monkeypatch, ["NJ/1/INV/0123"])

    with pytest.raises(HTTPException) as exc:
        reset(100)

    assert exc.value.status_code == 409
    assert "already used" in exc.value.detail


def test_force_allows_reusing_a_number(monkeypatch):
    counters = install(monkeypatch, ["NJ/1/INV/0123"])

    reset(100, force=True)

    assert counters.updates[0][1]["$set"]["sequence_value"] == 99


def test_cancelled_serial_still_blocks_its_number(monkeypatch):
    """A cancelled invoice keeps its number reserved.

    Production state on 2026-11-06: 0157 finalized, 0158 and 0160 cancelled.
    The allocator skips any serial an invoice already holds, so 0158 is not
    free. Resetting to it must be refused, and the message must name the number
    the allocator will actually take next.
    """
    install(
        monkeypatch,
        [
            ("NJ/1/INV/0157", "Finalized"),
            ("NJ/1/INV/0158", "Cancelled"),
            ("NJ/1/INV/0160", "Cancelled"),
        ],
    )

    with pytest.raises(HTTPException) as exc:
        reset(158)

    assert exc.value.status_code == 409
    assert "through 160 are already used" in exc.value.detail
    assert "next free number is NJ/1/INV/0161" in exc.value.detail


def test_repair_counter_counts_cancelled_serials(monkeypatch):
    """Repair must land on the highest occupied serial, cancelled included.

    Counting only live invoices left the counter at 157 while 0158 and 0160
    were still reserved, so the operator could not tell which number the next
    invoice would receive.
    """
    counters = install(
        monkeypatch,
        [
            ("NJ/1/INV/0157", "Finalized"),
            ("NJ/1/INV/0158", "Cancelled"),
            ("NJ/1/INV/0160", "Cancelled"),
        ],
    )
    counters.single = {"sequence_value": 150}

    result = asyncio.run(
        billing.repair_invoice_counter(
            request=None,
            firm_id="NJ",
            current_user={"username": "test", "role": "admin"},
        )
    )

    assert result["new_sequence"] == 160
    assert counters.updates[0][1]["$set"]["sequence_value"] == 160


def test_a_live_invoice_still_blocks_its_own_serial(monkeypatch):
    """Cancelled rows are ignored; live ones never are."""
    install(
        monkeypatch,
        [
            ("NJ/1/INV/0158", "Cancelled"),
            ("NJ/1/INV/0159", "Finalized"),
        ],
    )

    with pytest.raises(HTTPException) as exc:
        reset(159)

    assert exc.value.status_code == 409
    assert "through 159" in exc.value.detail
