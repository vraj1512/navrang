"""Ledger entry delete must keep the jewellery photos.

Owner rule: deleting one entry removes the ledger row and its voucher images,
but the item photos are copied to the supplier's permanent gallery first. A
copy failure aborts before anything is deleted, so a photo can never be lost.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import jewellery as jw


class FakeR2:
    def __init__(self, fail_copy=False):
        self.copies = []
        self.deletes = []
        self.fail_copy = fail_copy

    def copy_object(self, Bucket=None, CopySource=None, Key=None, **kw):
        if self.fail_copy:
            raise RuntimeError("injected copy failure")
        self.copies.append((CopySource["Key"], Key))

    def delete_object(self, Bucket=None, Key=None, **kw):
        self.deletes.append(Key)


class FakeEntries:
    def __init__(self, entry):
        self.entry = entry
        self.updated = None

    async def find_one(self, query):
        return self.entry if self.entry.get("status") != "deleted" else None

    async def update_one(self, query, update):
        self.updated = update
        self.entry.update(update.get("$set", {}))
        return SimpleNamespace(modified_count=1)


class FakeDb:
    def __init__(self, entry):
        self.jewellery_entries = FakeEntries(entry)


def _entry():
    return {
        "id": "e1",
        "status": "active",
        "items": [
            {
                "supplier_id": "sup1",
                "jewellery_image": "a.jpg",
                "jewellery_images": ["b.jpg", "a.jpg"],
            },
            {"supplier_id": "sup1", "jewellery_image": "c.jpg"},
        ],
        "voucher_images": ["v1.jpg"],
        "voucher_image": "v2.jpg",
    }


def _install(monkeypatch, entry, r2):
    db = FakeDb(entry)
    monkeypatch.setattr(jw.database, "db", db)
    monkeypatch.setattr(jw, "get_r2_client", lambda: r2)

    async def noop(*_a, **_k):
        return None

    monkeypatch.setattr(jw, "invalidate_cache", noop)
    monkeypatch.setattr(jw, "create_audit_log", noop)
    return db


def _delete():
    return asyncio.run(jw.delete_jewellery_entry(
        entry_id="e1",
        current_user={"username": "Vraj"},
        request=None,
        firm_id="NJ",
        _=None,
    ))


def test_jewellery_photos_are_copied_and_only_vouchers_deleted(monkeypatch):
    entry = _entry()
    r2 = FakeR2()
    db = _install(monkeypatch, entry, r2)

    result = _delete()

    assert sorted(r2.copies) == [
        ("a.jpg", "supplier-galleries/sup1/a.jpg"),
        ("b.jpg", "supplier-galleries/sup1/b.jpg"),
        ("c.jpg", "supplier-galleries/sup1/c.jpg"),
    ]
    assert sorted(r2.deletes) == ["v1.jpg", "v2.jpg"]
    assert not {"a.jpg", "b.jpg", "c.jpg"} & set(r2.deletes)
    assert result["jewellery_images_saved"] == 3
    assert db.jewellery_entries.updated["$set"]["status"] == "deleted"


def test_copy_failure_aborts_before_the_entry_is_deleted(monkeypatch):
    entry = _entry()
    r2 = FakeR2(fail_copy=True)
    db = _install(monkeypatch, entry, r2)

    with pytest.raises(HTTPException) as exc:
        _delete()

    assert exc.value.status_code == 503
    assert "Nothing was deleted" in exc.value.detail
    assert db.jewellery_entries.updated is None
    assert entry["status"] == "active"
    assert r2.deletes == []