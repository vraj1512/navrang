"""L8 (isolation audit 2026-11-23): HUID notes must not name IE1 sales in NJ.

IE1 finalize/melt moves HUIDs into the shared HUID Manager with notes like
"Auto-added from sale IE1/0205" or "Auto-added from IE1 melt · tag …". The
frontend hid those notes in NJ but the API shipped them: any NJ user with
the HUID module could read IE1 invoice numbers. The HUID codes themselves
are shared-pool artifacts (owner ruling) and stay visible; only the note
naming the IE1 sale/melt is blanked, server-side, on every entry-returning
read (list, groups, create, update). IE1 token = owner-wide, unchanged.
"""
import asyncio
from types import SimpleNamespace

import pytest

import app.dependencies as deps
from app.routers import huid
from app.utils.security import create_access_token

ADMIN = {"id": "u1", "username": "owner", "role": "admin"}


class _Req:
    def __init__(self, headers=None, cookies=None):
        self.headers = headers or {}
        self.cookies = cookies or {}
        self.query_params = {}
        self.client = None


def _ie1_request():
    firm_token = create_access_token({
        "sub": "firm_access", "type": "firm_access",
        "firm_id": "IE1", "firm_username": "owner",
    })
    session = create_access_token({"sub": "owner"})
    return _Req(headers={"X-Firm-Token": firm_token}, cookies={"access_token": session})


def _entry(huid="ABC123", notes=None):
    return {
        "id": "e-" + huid, "huid": huid, "weight_grams": 3.5,
        "purity": "22K", "category": "Ring", "centre": "VAB",
        "issue_date": "2026-10-01", "notes": notes,
        "created_at": "2026-10-01T10:00:00", "deleted_at": None,
    }


# ---------------------------------------------------------------------------
# Pure redaction helper
# ---------------------------------------------------------------------------

def test_ie1_sale_note_blanked():
    entries = [_entry(notes="Auto-added from sale IE1/0205")]
    deps.redact_huid_notes_for_nj(entries, set())
    assert entries[0]["notes"] is None
    assert entries[0]["huid"] == "ABC123"  # shared-pool code stays


def test_ie1_linked_sale_note_blanked():
    entries = [_entry(notes="Auto-added from linked sale IE1/0167")]
    deps.redact_huid_notes_for_nj(entries, set())
    assert entries[0]["notes"] is None


def test_ie1_melt_note_blanked():
    entries = [_entry(notes="Auto-added from IE1 melt · tag 14820 · 2026-10-01")]
    deps.redact_huid_notes_for_nj(entries, set())
    assert entries[0]["notes"] is None


def test_uuid_ref_blanked_when_ie1():
    entries = [_entry(notes="Auto-added from sale uuid-ie1-1")]
    deps.redact_huid_notes_for_nj(entries, {"uuid-ie1-1", "IE1/0205"})
    assert entries[0]["notes"] is None


def test_nj_sale_note_kept():
    entries = [_entry(notes="Auto-added from sale NJ/1/INV/0108")]
    deps.redact_huid_notes_for_nj(entries, {"uuid-ie1-1", "IE1/0205"})
    assert entries[0]["notes"] == "Auto-added from sale NJ/1/INV/0108"


def test_manual_note_kept_even_with_ie1_text():
    # Only the auto-provenance prefix is touched; user-authored notes are data.
    entries = [_entry(notes="Customer asked about IE1-style finish")]
    deps.redact_huid_notes_for_nj(entries, set())
    assert entries[0]["notes"] == "Customer asked about IE1-style finish"


def test_none_note_survives():
    entries = [_entry(notes=None)]
    deps.redact_huid_notes_for_nj(entries, set())
    assert entries[0]["notes"] is None


# ---------------------------------------------------------------------------
# GET /huid list
# ---------------------------------------------------------------------------

class FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *a, **k):
        return self

    def skip(self, *a, **k):
        return self

    def limit(self, *a, **k):
        return self

    async def to_list(self, length=None):
        return self._docs

    def __aiter__(self):
        async def gen():
            for d in self._docs:
                yield d
        return gen()


class FakeColl:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, query, *a, **k):
        return FakeCursor(self.docs)

    def find_one(self, query, *a, **k):
        async def coro():
            return self.docs[0] if self.docs else None
        return coro()


def _wire(monkeypatch, entry_docs, invoice_docs=None):
    colls = SimpleNamespace(
        huid_entries=FakeColl(entry_docs),
        huid_verifications=FakeColl([]),
        invoices=FakeColl(invoice_docs or []),
    )
    monkeypatch.setattr(huid.database, "db", colls, raising=False)
    monkeypatch.setattr(deps, "get_database", lambda: colls)

    async def fake_paginate(**kwargs):
        return {"items": entry_docs, "total": len(entry_docs),
                "page": 1, "page_size": 20, "total_pages": 1}
    monkeypatch.setattr(huid, "paginate_results", fake_paginate)
    return colls


def _list_kwargs():
    # Direct handler call: pass every Query default explicitly.
    return dict(page=1, page_size=20, purity=None, category=None, centre=None,
                search=None, weight_grams=None, weight_operator=None,
                sort_by="issue_date", sort_order=-1)


def test_list_nj_blanks_ie1_notes(monkeypatch):
    docs = [
        _entry("AAA111", notes="Auto-added from sale IE1/0205"),
        _entry("BBB222", notes="Auto-added from sale NJ/1/INV/0108"),
    ]
    _wire(monkeypatch, docs)
    out = asyncio.run(huid.list_huid_entries(_Req(), **_list_kwargs(), current_user=ADMIN))
    by_huid = {e["huid"]: e for e in out["entries"]}
    assert by_huid["AAA111"]["notes"] is None
    assert by_huid["BBB222"]["notes"] == "Auto-added from sale NJ/1/INV/0108"
    assert out["total"] == 2  # entries stay, only notes redacted


def test_list_ie1_token_keeps_notes(monkeypatch):
    docs = [_entry("AAA111", notes="Auto-added from sale IE1/0205")]
    _wire(monkeypatch, docs)
    out = asyncio.run(huid.list_huid_entries(_ie1_request(), **_list_kwargs(), current_user=ADMIN))
    assert out["entries"][0]["notes"] == "Auto-added from sale IE1/0205"


def test_list_uuid_note_blanked_via_invoice_refs(monkeypatch):
    docs = [_entry("AAA111", notes="Auto-added from sale uuid-ie1-1")]
    _wire(monkeypatch, docs, invoice_docs=[
        {"id": "uuid-ie1-1", "invoice_number": "IE1/0205", "firm_id": "IE1"},
    ])
    out = asyncio.run(huid.list_huid_entries(_Req(), **_list_kwargs(), current_user=ADMIN))
    assert out["entries"][0]["notes"] is None


# ---------------------------------------------------------------------------
# GET /huid/groups
# ---------------------------------------------------------------------------

class _AggColl(FakeColl):
    def __init__(self, entries):
        super().__init__(entries)
        self._entries = entries

    def aggregate(self, pipeline, *a, **k):
        return FakeCursor([{
            "metadata": [{"total": len(self._entries), "total_groups": 1}],
            "groups": [{
                "_id": {"category": "Ring", "purity": "22K", "centre": "VAB"},
                "category": "Ring", "count": len(self._entries),
                "entries": self._entries,
            }],
        }])


def test_groups_nj_blanks_ie1_notes(monkeypatch):
    colls = _wire(monkeypatch, [_entry("AAA111", notes="Auto-added from IE1 melt · tag 14820 · 2026-10-01")])
    colls.huid_entries = _AggColl([_entry("AAA111", notes="Auto-added from IE1 melt · tag 14820 · 2026-10-01")])
    out = asyncio.run(huid.list_huid_entry_groups(
        _Req(), page=1, page_size=8, purity=None, category=None, centre=None,
        search=None, weight_grams=None, weight_operator=None,
        sort_by="weight_grams", sort_order=1, current_user=ADMIN,
    ))
    assert out["groups"][0]["entries"][0]["notes"] is None
    assert out["groups"][0]["entries"][0]["huid"] == "AAA111"


def test_groups_ie1_token_keeps_notes(monkeypatch):
    colls = _wire(monkeypatch, [])
    colls.huid_entries = _AggColl([_entry("AAA111", notes="Auto-added from sale IE1/0205")])
    out = asyncio.run(huid.list_huid_entry_groups(
        _ie1_request(), page=1, page_size=8, purity=None, category=None, centre=None,
        search=None, weight_grams=None, weight_operator=None,
        sort_by="weight_grams", sort_order=1, current_user=ADMIN,
    ))
    assert out["groups"][0]["entries"][0]["notes"] == "Auto-added from sale IE1/0205"


# ---------------------------------------------------------------------------
# Source guards: every entry-returning read passes through the redactor
# ---------------------------------------------------------------------------

def test_all_entry_returns_redacted():
    from pathlib import Path
    src = Path(huid.__file__).read_text()
    assert "await _redact_ie1_notes(entries, request)" in src          # list
    assert "entries\": await _redact_ie1_notes(" in src                # groups
    assert src.count("_redact_ie1_notes([sanitize_doc(") == 2          # create + update