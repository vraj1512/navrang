"""Contacts depth: tags, custom fields and the CSV-style import.

Lane B adds the parts of a phone book that change daily. The rules that matter
are arithmetic (dedupe, caps, the three import counters), so most of this file
tests the pure helpers directly. The endpoint wrappers get a few fakes to pin
that a 400 comes out of a bad paste and that a good one actually writes.
"""

import asyncio
import os

import pytest
from fastapi import HTTPException

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app import database
from app.routers import whatsapp_contacts as contacts


# --------------------------------------------------------------------------
# A fake collection supporting exactly what the router calls: find_one, find
# (async cursor) and an upserting update_one. Docs are mutated in place so a
# later find_one sees what update_one wrote, which is the whole point.
# --------------------------------------------------------------------------
class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for doc in self._docs:
            yield doc


def _matches(doc, query):
    for key, value in (query or {}).items():
        if doc.get(key) != value:
            return False
    return True


class _Collection:
    def __init__(self, docs=None):
        self.docs = [dict(doc) for doc in (docs or [])]

    async def find_one(self, query, projection=None):  # noqa: ARG002
        for doc in self.docs:
            if _matches(doc, query):
                return dict(doc)
        return None

    def find(self, query=None, projection=None):  # noqa: ARG002
        return _Cursor([doc for doc in self.docs if _matches(doc, query or {})])

    async def update_one(self, query, update, upsert=False):
        payload = update.get("$set", {})
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(payload)
                return None
        if upsert:
            doc = dict(query)
            doc.update(payload)
            self.docs.append(doc)
        return None


class _Db:
    def __init__(self, docs=None):
        self.whatsapp_contact_meta = _Collection(docs)

    def __getitem__(self, name):
        return getattr(self, name)


@pytest.fixture
def meta(monkeypatch):
    """A fake database whose meta collection starts empty."""
    db = _Db()
    monkeypatch.setattr(database, "db", db)
    return contacts


def _rows(*specs):
    return [contacts.ImportRow(phone=p, name=n, tags=t) for p, n, t in specs]


# --------------------------------------------------------------------------
# shape / defaults
# --------------------------------------------------------------------------
def test_missing_meta_reads_as_empty():
    shaped = contacts.shape_meta("9429159819", None)
    assert shaped == {"phone": "9429159819", "tags": [], "custom": {}, "display_name": ""}


def test_meta_endpoint_returns_empty_defaults(meta):
    out = asyncio.run(meta.get_contact_meta("9429159819", {"username": "t"}))
    assert out["tags"] == []
    assert out["custom"] == {}
    assert out["display_name"] == ""


def test_meta_endpoint_normalises_the_path_phone(meta):
    out = asyncio.run(meta.get_contact_meta("+91 94291 59819", {"username": "t"}))
    assert out["phone"] == "9429159819"


def test_bad_path_phone_is_rejected(meta):
    with pytest.raises(HTTPException) as exc:
        asyncio.run(meta.get_contact_meta("123", {"username": "t"}))
    assert exc.value.status_code == 400


# --------------------------------------------------------------------------
# tags: replace, dedupe, limits
# --------------------------------------------------------------------------
def test_tag_list_trims_dedupes_and_drops_blanks():
    assert contacts.clean_tag_list([" vip ", "", "VIP", None, "Gold"]) == ["vip", "Gold"]


def test_tag_list_is_capped_at_twenty():
    with pytest.raises(ValueError):
        contacts.clean_tag_list([f"tag{i}" for i in range(contacts.MAX_TAGS + 1)])


def test_tag_longer_than_32_chars_is_rejected():
    with pytest.raises(ValueError):
        contacts.clean_tag_list(["x" * (contacts.MAX_TAG_CHARS + 1)])


def test_tags_endpoint_replaces_the_whole_set(meta):
    asyncio.run(meta.replace_contact_tags(
        "9429159819", meta.TagsSpec(tags=["vip", "gold"]), {"username": "t"}
    ))
    out = asyncio.run(meta.replace_contact_tags(
        "9429159819", meta.TagsSpec(tags=["Gold", "wholesale"]), {"username": "t"}
    ))
    assert out["tags"] == ["Gold", "wholesale"]


def test_tags_endpoint_rejects_over_limit(meta):
    with pytest.raises(HTTPException) as exc:
        asyncio.run(meta.replace_contact_tags(
            "9429159819",
            meta.TagsSpec(tags=[f"t{i}" for i in range(contacts.MAX_TAGS + 1)]),
            {"username": "t"},
        ))
    assert exc.value.status_code == 400


def test_aggregate_tags_counts_and_orders():
    docs = [
        {"tags": ["VIP", "Gold"]},
        {"tags": ["vip"]},
        {"tags": ["gold", "VIP"]},
        {"tags": []},
    ]
    assert contacts.aggregate_tags(docs) == [
        {"tag": "VIP", "count": 3},
        {"tag": "Gold", "count": 2},
    ]


def test_tags_endpoint_aggregates_from_the_collection(meta):
    docs = [
        {"phone": "9429159819", "tags": ["vip"]},
        {"phone": "9123456789", "tags": ["vip", "gold"]},
    ]
    database.db.whatsapp_contact_meta.docs = docs
    out = asyncio.run(meta.list_contact_tags({"username": "t"}))
    assert out[0] == {"tag": "vip", "count": 2}


# --------------------------------------------------------------------------
# custom fields: upsert / remove / limits
# --------------------------------------------------------------------------
def test_custom_upsert_adds_a_key():
    assert contacts.apply_custom({}, "GST", "24ABCDE") == {"GST": "24ABCDE"}


def test_custom_empty_value_removes_the_key():
    assert contacts.apply_custom({"GST": "24ABCDE", "City": "Surat"}, "City", None) == {
        "GST": "24ABCDE"
    }
    assert contacts.apply_custom({"GST": "24ABCDE"}, "GST", "") == {}


def test_custom_is_capped_at_ten_keys():
    existing = {f"k{i}": "v" for i in range(contacts.MAX_CUSTOM_KEYS)}
    with pytest.raises(ValueError):
        contacts.apply_custom(existing, "one_more", "v")


def test_editing_an_existing_key_at_the_cap_still_works():
    existing = {f"k{i}": "v" for i in range(contacts.MAX_CUSTOM_KEYS)}
    out = contacts.apply_custom(existing, "k0", "changed")
    assert out["k0"] == "changed"


def test_custom_key_longer_than_40_chars_is_rejected():
    with pytest.raises(ValueError):
        contacts.apply_custom({}, "k" * (contacts.MAX_CUSTOM_KEY_CHARS + 1), "v")


def test_custom_blank_key_is_rejected():
    with pytest.raises(ValueError):
        contacts.apply_custom({}, "   ", "v")


def test_custom_endpoint_persists_and_removes(meta):
    asyncio.run(meta.set_contact_custom(
        "9429159819", meta.CustomSpec(key="GST", value="24ABCDE"), {"username": "t"}
    ))
    out = asyncio.run(meta.set_contact_custom(
        "9429159819", meta.CustomSpec(key="GST", value=""), {"username": "t"}
    ))
    assert out["custom"] == {}


# --------------------------------------------------------------------------
# import: normalisation, dedupe, counters
# --------------------------------------------------------------------------
def test_import_new_rows_are_counted_as_imported():
    plan = contacts.plan_contacts_import(
        _rows(("9429159819", "Ramesh", ["vip"]), ("9123456789", "", [])),
        {},
    )
    assert plan["imported"] == 2
    assert plan["merged"] == 0
    assert plan["invalid"] == 0


def test_import_existing_rows_are_counted_as_merged():
    plan = contacts.plan_contacts_import(
        _rows(("9429159819", "", ["gold"])),
        {"9429159819": {"phone": "9429159819", "tags": ["vip"]}},
    )
    assert plan["merged"] == 1
    assert plan["imported"] == 0
    assert plan["updates"][0]["tags"] == ["vip", "gold"]


def test_import_invalid_phone_is_counted():
    plan = contacts.plan_contacts_import(_rows(("123", "Nobody", [])), {})
    assert plan["invalid"] == 1
    assert plan["updates"] == []


def test_import_duplicate_phone_merges_tags():
    plan = contacts.plan_contacts_import(
        _rows(("9429159819", "Ramesh", ["vip"]), ("+919429159819", "", ["gold"])),
        {},
    )
    assert plan["imported"] == 1
    assert plan["skipped"] == 0
    assert plan["updates"][0]["tags"] == ["vip", "gold"]


def test_import_exact_duplicate_row_is_skipped():
    plan = contacts.plan_contacts_import(
        _rows(("9429159819", "Ramesh", ["vip"]), ("9429159819", "Ramesh", ["vip"])),
        {},
    )
    assert plan["imported"] == 1
    assert plan["skipped"] == 1


def test_import_existing_row_with_no_new_tags_is_skipped():
    plan = contacts.plan_contacts_import(
        _rows(("9429159819", "Ramesh", ["vip"])),
        {"9429159819": {"phone": "9429159819", "tags": ["vip"], "display_name": "Ramesh"}},
    )
    assert plan["merged"] == 0
    assert plan["imported"] == 0
    assert plan["skipped"] == 1
    assert plan["updates"] == []


def test_import_normalises_91_and_0_prefixes():
    plan = contacts.plan_contacts_import(
        _rows(("919429159819", "Ramesh", []), ("09429159819", "", ["vip"])),
        {},
    )
    assert plan["imported"] == 1
    updates = plan["updates"]
    assert updates[0]["display_name"] == "Ramesh"
    assert updates[0]["tags"] == ["vip"]


def test_import_endpoint_rejects_more_than_5000_rows(meta):
    rows = [meta.ImportRow(phone="9429159819") for _ in range(contacts.MAX_IMPORT_ROWS + 1)]
    with pytest.raises(HTTPException) as exc:
        asyncio.run(meta.import_contacts(meta.ImportSpec(rows=rows), {"username": "t"}))
    assert exc.value.status_code == 400


def test_import_endpoint_writes_meta_and_reports(meta):
    database.db.whatsapp_contact_meta.docs = [
        {"phone": "9429159819", "tags": ["vip"], "custom": {}, "display_name": ""}
    ]
    out = asyncio.run(meta.import_contacts(
        meta.ImportSpec(rows=_rows(
            ("9429159819", "", ["gold"]),
            ("9123456789", "Sita", ["new"]),
            ("123", "bad", []),
        )),
        {"username": "t"},
    ))
    assert out == {"imported": 1, "merged": 1, "skipped": 0, "invalid": 1}

    stored = {doc["phone"]: doc for doc in database.db.whatsapp_contact_meta.docs}
    assert stored["9429159819"]["tags"] == ["vip", "gold"]
    assert stored["9123456789"]["display_name"] == "Sita"
    assert stored["9123456789"]["tags"] == ["new"]


def test_import_endpoint_dedupes_across_the_same_phone(meta):
    out = asyncio.run(meta.import_contacts(
        meta.ImportSpec(rows=_rows(
            ("9429159819", "Ramesh", ["vip"]),
            ("+919429159819", "", ["gold"]),
        )),
        {"username": "t"},
    ))
    assert out["imported"] == 1
    assert out["skipped"] == 0
    stored = database.db.whatsapp_contact_meta.docs[0]
    assert stored["tags"] == ["vip", "gold"]
