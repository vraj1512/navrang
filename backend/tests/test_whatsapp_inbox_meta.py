"""Conversation meta: assignment, status and internal notes.

The inbox already shows what the customer said. This lane is about what the shop
knows about the conversation: who owns it, where it stands, and the internal
notes that never leave the building. The tests below use the repo's fake
collection style and call the router coroutines directly, matching the rest of
the WhatsApp suite.
"""

import os

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from fastapi import HTTPException

from app.routers import whatsapp_inbox as inbox

ADMIN = {"username": "admin", "full_name": "Admin"}


def _match(doc, query):
    for key, value in query.items():
        if isinstance(value, dict):
            continue
        if doc.get(key) != value:
            return False
    return True


class FakeResult:
    def __init__(self, deleted_count=0):
        self.deleted_count = deleted_count


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *args, **kwargs):
        return self

    async def to_list(self, length=None):
        return [dict(row) for row in self.rows]

    def __aiter__(self):
        async def gen():
            for row in self.rows:
                yield dict(row)

        return gen()


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = [dict(doc) for doc in (docs or [])]

    async def find_one(self, query, projection=None):
        for doc in self.docs:
            if _match(doc, query):
                return dict(doc)
        return None

    def find(self, query, projection=None):
        return FakeCursor([doc for doc in self.docs if _match(doc, query)])

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _match(doc, query):
                doc.update(update.get("$set", {}))
                return FakeResult(1)
        if upsert:
            new = {}
            for key, value in update.get("$setOnInsert", {}).items():
                new[key] = value
            for key, value in update.get("$set", {}).items():
                new[key] = value
            for key, value in query.items():
                if not isinstance(value, dict):
                    new.setdefault(key, value)
            self.docs.append(new)
            return FakeResult(1)
        return FakeResult(0)

    async def insert_one(self, doc):
        stored = dict(doc)
        stored.setdefault("_id", "fake-id")
        self.docs.append(stored)
        return FakeResult(1)

    async def delete_one(self, query):
        before = len(self.docs)
        self.docs[:] = [doc for doc in self.docs if not _match(doc, query)]
        return FakeResult(before - len(self.docs))


class FakeDb:
    def __init__(self, users=None, meta=None, notes=None):
        self.users = FakeCollection(users or [])
        self.whatsapp_conversation_meta = FakeCollection(meta or [])
        self.whatsapp_notes = FakeCollection(notes or [])


class FakeDatabase:
    def __init__(self, **kwargs):
        self.db = FakeDb(**kwargs)


def _wire(monkeypatch, **kwargs):
    fake = FakeDatabase(**kwargs)
    monkeypatch.setattr(inbox, "database", fake)
    return fake.db


def _seed_meta(db, **over):
    base = {
        "phone": "9429159819",
        "assigned_to": "admin",
        "status": "open",
        "updated_at": "2026-01-01T00:00:00+00:00",
    }
    base.update(over)
    db.whatsapp_conversation_meta.docs.append(base)


def _add_note(db, phone="9429159819", body="Called about the quote."):
    import asyncio

    spec = inbox.MetaNoteSpec(body=body)
    return asyncio.run(inbox.add_conversation_note(phone, spec, ADMIN))


def test_meta_defaults_to_open_when_no_row_exists(monkeypatch):
    import asyncio

    db = _wire(monkeypatch)
    out = asyncio.run(inbox.get_conversation_meta("9429159819", ADMIN))
    assert out == {"assigned_to": None, "status": "open", "notes": []}
    assert db.whatsapp_conversation_meta.docs == []


def test_assign_rejects_a_user_that_does_not_exist(monkeypatch):
    import asyncio

    _wire(monkeypatch, users=[{"username": "priya", "full_name": "Priya"}])
    spec = inbox.MetaAssignSpec(assignee="nobody")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(inbox.assign_conversation("9429159819", spec, ADMIN))
    assert exc.value.status_code == 400
    assert "does not exist" in exc.value.detail


def test_assign_accepts_an_existing_user(monkeypatch):
    import asyncio

    db = _wire(monkeypatch, users=[{"username": "priya", "full_name": "Priya"}])
    spec = inbox.MetaAssignSpec(assignee="priya")
    out = asyncio.run(inbox.assign_conversation("9429159819", spec, ADMIN))
    assert out == {"assigned_to": "priya"}
    assert db.whatsapp_conversation_meta.docs[0]["assigned_to"] == "priya"


def test_assign_null_clears_the_assignment(monkeypatch):
    import asyncio

    db = _wire(monkeypatch)
    _seed_meta(db)
    spec = inbox.MetaAssignSpec(assignee=None)
    out = asyncio.run(inbox.assign_conversation("9429159819", spec, ADMIN))
    assert out == {"assigned_to": None}
    assert db.whatsapp_conversation_meta.docs[0]["assigned_to"] is None


def test_bad_status_is_rejected(monkeypatch):
    import asyncio

    _wire(monkeypatch)
    spec = inbox.MetaStatusSpec(status="waiting")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(inbox.set_conversation_status("9429159819", spec, ADMIN))
    assert exc.value.status_code == 400


def test_status_accepts_pending_and_closed(monkeypatch):
    import asyncio

    db = _wire(monkeypatch)
    for value in ("pending", "closed"):
        spec = inbox.MetaStatusSpec(status=value)
        out = asyncio.run(inbox.set_conversation_status("9429159819", spec, ADMIN))
        assert out == {"status": value}
    assert db.whatsapp_conversation_meta.docs[0]["status"] == "closed"


def test_note_add_list_and_delete_round_trip(monkeypatch):
    import asyncio

    db = _wire(monkeypatch)
    note = _add_note(db)
    assert note["body"] == "Called about the quote."
    assert note["author"] == "admin"
    assert len(note["id"]) == 36

    meta = asyncio.run(inbox.get_conversation_meta("9429159819", ADMIN))
    assert [n["id"] for n in meta["notes"]] == [note["id"]]

    out = asyncio.run(inbox.delete_conversation_note("9429159819", note["id"], ADMIN))
    assert out == {"deleted": True, "id": note["id"]}
    assert db.whatsapp_notes.docs == []


def test_notes_are_returned_newest_first(monkeypatch):
    import asyncio

    db = _wire(monkeypatch)
    _add_note(db, body="First")
    _add_note(db, body="Second")
    meta = asyncio.run(inbox.get_conversation_meta("9429159819", ADMIN))
    assert [n["body"] for n in meta["notes"]] == ["Second", "First"]


def test_empty_note_is_rejected(monkeypatch):
    import asyncio

    _wire(monkeypatch)
    spec = inbox.MetaNoteSpec(body="   ")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(inbox.add_conversation_note("9429159819", spec, ADMIN))
    assert exc.value.status_code == 400


def test_over_long_note_is_rejected(monkeypatch):
    import asyncio

    _wire(monkeypatch)
    spec = inbox.MetaNoteSpec(body="x" * 2001)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(inbox.add_conversation_note("9429159819", spec, ADMIN))
    assert exc.value.status_code == 400


def test_delete_missing_note_is_404(monkeypatch):
    import asyncio

    _wire(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(inbox.delete_conversation_note("9429159819", "missing", ADMIN))
    assert exc.value.status_code == 404


def test_assignees_lists_active_users(monkeypatch):
    import asyncio

    _wire(
        monkeypatch,
        users=[
            {"username": "admin", "full_name": "Admin", "is_active": True, "deleted_at": None},
            {"username": "priya", "full_name": "Priya", "is_active": True, "deleted_at": None},
        ],
    )
    out = asyncio.run(inbox.list_assignees(ADMIN))
    assert out == [
        {"username": "admin", "full_name": "Admin"},
        {"username": "priya", "full_name": "Priya"},
    ]
