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

    def find(self, *_args, **_kwargs):
        return Cursor(self.rows)

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update))


def install(monkeypatch, invoice_numbers):
    invoices = FakeCollection([{"invoice_number": n} for n in invoice_numbers])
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
