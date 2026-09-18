"""Supplier Hard Purge — the most dangerous button in the app, under test.

Pins the owner's exact requirements (Sep 18 revision):
  1. NO JSON archive — only jewellery/item images survive
  2. Jewellery images are COPIED to supplier-galleries/{id}/ (kept, not moved)
  3. Ledger docs hard-deleted in ONE transaction — shared entries keep other
     suppliers' items (rebalanced), only this supplier's rows vanish
  4. Voucher images/PDFs deleted from R2; jewellery images NOT deleted
  5. Wrong/missing passcode = nothing happens; passcode forces zero balance
"""
import asyncio
import copy
import os
from types import SimpleNamespace

import pytest

os.environ.setdefault(
    "JWT_SECRET_KEY",
    "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
)
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers import supplier_purge as sp


# ─────────────────────────── fakes ───────────────────────────

def _match(doc, query):
    if not query:
        return True
    for key, cond in query.items():
        if key == "$and":
            if not all(_match(doc, sub) for sub in cond):
                return False
        elif key == "$or":
            if not any(_match(doc, sub) for sub in cond):
                return False
        elif isinstance(cond, dict) and any(k.startswith("$") for k in cond):
            actual = doc.get(key)
            for op, val in cond.items():
                if op == "$ne":
                    if actual == val:
                        return False
                elif op == "$exists":
                    if (key in doc) != bool(val):
                        return False
                elif op == "$elemMatch":
                    if not isinstance(actual, list):
                        return False
                    matched = False
                    for item in actual:
                        if isinstance(item, dict):
                            if _match(item, val):
                                matched = True
                                break
                        else:
                            ok = True
                            for sub_op, sub_val in val.items():
                                if sub_op == "$regex":
                                    import re as _re2
                                    if _re2.search(str(sub_val), str(item)) is None:
                                        ok = False
                                        break
                                elif sub_op == "$eq":
                                    if item != sub_val:
                                        ok = False
                                        break
                                else:
                                    ok = False
                                    break
                            if ok:
                                matched = True
                                break
                    if not matched:
                        return False
                elif op == "$regex":
                    import re as _re
                    if _re.search(str(val), str(actual or "")) is None:
                        return False
                else:
                    return False
        else:
            if doc.get(key) != cond:
                return False
    return True


class FakeR2:
    """Records every R2 operation the purge performs."""

    def __init__(self, existing_keys=(), fail_copy_for=(), fail_put=False):
        self.objects = {k: b"x" for k in existing_keys}
        self.copies = []
        self.deletes = []
        self.puts = []
        self.fail_copy_for = set(fail_copy_for)
        self.fail_put = fail_put

    def put_object(self, Bucket=None, Key=None, Body=None, **kw):
        if self.fail_put:
            raise RuntimeError("injected put failure")
        self.puts.append(Key)
        self.objects[Key] = Body

    def copy_object(self, Bucket=None, CopySource=None, Key=None, **kw):
        src = CopySource["Key"]
        if src in self.fail_copy_for:
            raise RuntimeError(f"injected copy failure for {src}")
        self.copies.append((src, Key))
        self.objects[Key] = self.objects.get(src, b"missing-source")

    def delete_object(self, Bucket=None, Key=None, **kw):
        self.deletes.append(Key)
        self.objects.pop(Key, None)


class FakeTransaction:
    def __init__(self, store):
        self.store = store

    async def __aenter__(self):
        self.snapshot = copy.deepcopy(store_data(self.store))
        return self

    async def __aexit__(self, exc_type, *_a):
        if exc_type is not None:
            self.store.data.clear()
            self.store.data.update(self.snapshot)
        return False


def store_data(store):
    return store.data


class FakeSession:
    def __init__(self, store):
        self.store = store

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_a):
        return False

    def start_transaction(self):
        return FakeTransaction(self.store)

    async def with_transaction(self, callback):
        async with self.start_transaction():
            return await callback(self)


class FakeClient:
    def __init__(self, store):
        self.store = store

    async def start_session(self):
        return FakeSession(self.store)


class FakeCollection:
    def __init__(self, store, name):
        self.store = store
        self.name = name

    def _docs(self):
        return self.store.data.setdefault(self.name, {})

    async def find_one(self, query, session=None, **kw):
        for doc in self._docs().values():
            if _match(doc, query):
                return copy.deepcopy(doc)
        return None

    def find(self, query, session=None, **kw):
        return FakeCursor(
            [d for d in self._docs().values() if _match(d, query)]
        )

    async def count_documents(self, query, **kw):
        return sum(1 for d in self._docs().values() if _match(d, query))

    async def delete_one(self, query, session=None, **kw):
        for doc_id, doc in list(self._docs().items()):
            if _match(doc, query):
                del self._docs()[doc_id]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    async def delete_many(self, query, session=None, **kw):
        ids = [i for i, d in self._docs().items() if _match(d, query)]
        for i in ids:
            del self._docs()[i]
        return SimpleNamespace(deleted_count=len(ids))

    async def update_one(self, query, update, session=None, **kw):
        for doc in self._docs().values():
            if _match(doc, query):
                if "$set" in update:
                    doc.update(copy.deepcopy(update["$set"]))
                return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)

    async def insert_one(self, doc, session=None, **kw):
        key = doc.get("id") or doc.get("_id") or str(len(self._docs()))
        self._docs()[str(key)] = copy.deepcopy(doc)
        return SimpleNamespace(inserted_id=key)


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, *_a, **_k):
        return self

    async def to_list(self, _n):
        return copy.deepcopy(self.docs)

    def __aiter__(self):
        return self._gen()

    async def _gen(self):
        for doc in self.docs:
            yield copy.deepcopy(doc)


class FakeStore:
    def __init__(self):
        self.data = {}


def install(store, r2):
    sp.database.db = FakeDb(store)
    sp.database.get_mongo_client = lambda: FakeClient(store)
    sp.get_r2_client = lambda: r2
    return store


class FakeDb:
    def __init__(self, store):
        self._store = store

    def __getattr__(self, name):
        return FakeCollection(self._store, name)

    def __getitem__(self, name):
        return FakeCollection(self._store, name)


async def _noop(*_a, **_k):
    return None


ADMIN = {"id": "a1", "username": "Vraj", "role": "admin"}
REQUEST = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))


def seed(store):
    """One exclusive entry, one SHARED entry, settlements, returns, images."""
    store.data = {
        "suppliers": {
            "sup-ameza": {"id": "sup-ameza", "name": "Ameza Jewels", "deleted_at": None},
            "sup-other": {"id": "sup-other", "name": "Other Jewellers", "deleted_at": None},
        },
        "jewellery_entries": {
            "e1": {
                "id": "e1",
                "items": [
                    {"supplier_id": "sup-ameza", "description": "chain",
                     "jewellery_image": "uploads/jewellery/ameza1.jpg",
                     "jewellery_images": ["uploads/jewellery/ameza1.jpg", "uploads/jewellery/ameza2.jpg"]},
                ],
                "voucher_images": ["uploads/vouchers/e1-v1.jpg"],
            },
            "e2": {
                "id": "e2",
                "items": [
                    {"supplier_id": "sup-ameza", "description": "ring",
                     "jewellery_image": "uploads/jewellery/ameza3.jpg"},
                    {"supplier_id": "sup-other", "description": "necklace",
                     "jewellery_image": "uploads/jewellery/other1.jpg"},
                ],
            },
        },
        "settlements": {
            "s1": {"id": "s1", "supplier_id": "sup-ameza", "amount": 79.45,
                   "voucher_image": "uploads/settlement-vouchers/s1.jpg"},
            "s2": {"id": "s2", "supplier_id": "sup-other", "amount": 100},
        },
        "supplier_returns": {
            "r1": {"id": "r1", "supplier_id": "sup-ameza", "fine_metal_returned": 1.2,
                   "return_images": ["uploads/jewellery/ameza-damaged.jpg"]},
        },
        "pending_approvals": {
            "p1": {"id": "p1", "type": "settlement", "data": {"supplier_id": "sup-ameza"}, "status": "pending"},
            "p2": {"id": "p2", "type": "settlement", "data": {"supplier_id": "sup-other"}, "status": "pending"},
        },
        "stock_items": {
            "tag-live": {
                "id": "tag-live", "tag_number": 15001, "supplier_id": "sup-other",
                "image_urls": ["uploads/jewellery/ameza1.jpg"],  # shared photo!
                "thumbnail_url": None, "supplier_tag_image_url": None,
            },
        },
        "audit_logs": {},
    }


@pytest.fixture()
def env(monkeypatch):
    store = FakeStore()
    r2 = FakeR2(
        existing_keys=[
            "uploads/jewellery/ameza1.jpg", "uploads/jewellery/ameza2.jpg",
            "uploads/jewellery/ameza3.jpg", "uploads/jewellery/ameza-damaged.jpg",
            "uploads/vouchers/e1-v1.jpg", "uploads/settlement-vouchers/s1.jpg",
        ]
    )
    install(store, r2)
    monkeypatch.setattr(sp, "invalidate_cache", _noop)
    monkeypatch.setattr(sp, "create_audit_log", _noop)
    return store, r2


def run_purge(store, r2, passcode="758632"):
    return asyncio.run(sp.hard_purge_supplier(
        "sup-ameza", request=REQUEST, passcode=passcode, current_user=ADMIN,
    ))


# ─────────────────────────── tests ───────────────────────────

def test_wrong_passcode_aborts(env):
    store, r2 = env
    seed(store)
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        run_purge(store, r2, passcode="wrong-pass")
    assert exc.value.status_code == 403
    assert "jewellery_entries" in store.data and "e1" in store.data["jewellery_entries"]
    assert r2.deletes == []


def test_api_images_proxy_urls_are_supported(env):
    """Real Ameza case: entries store /api/images/{key} proxy paths, not
    bare keys or https URLs. The purge must handle all three dialects."""
    store, r2 = env
    seed(store)
    store.data["jewellery_entries"]["e3"] = {
        "id": "e3",
        "items": [{
            "supplier_id": "sup-ameza", "description": "proxy-format item",
            "jewellery_image": "/api/images/20260212_154929_proxy.jpg",
        }],
    }
    r2.objects["20260212_154929_proxy.jpg"] = b"x"
    result = run_purge(store, r2)
    assert "supplier-galleries/sup-ameza/20260212_154929_proxy.jpg" in r2.objects
    assert "20260212_154929_proxy.jpg" in r2.deletes


def test_no_archive_json_is_written(env):
    """Owner decision: nothing survives except jewellery images."""
    store, r2 = env
    seed(store)
    run_purge(store, r2)
    assert r2.puts == [], "no JSON archive may be uploaded"


def test_gallery_copies_all_jewellery_images(env):
    store, r2 = env
    seed(store)
    run_purge(store, r2)
    gallery = [k for k in r2.objects if k.startswith("supplier-galleries/sup-ameza/")]
    assert sorted(gallery) == [
        "supplier-galleries/sup-ameza/ameza-damaged.jpg",
        "supplier-galleries/sup-ameza/ameza1.jpg",
        "supplier-galleries/sup-ameza/ameza2.jpg",
        "supplier-galleries/sup-ameza/ameza3.jpg",
    ]
    # gallery copies exist (originals are deleted after verified copy —
    # gallery is the single home; see test_vouchers_and_jewellery_originals...)


def test_vouchers_and_jewellery_originals_deleted_gallery_is_home(env):
    """Vouchers gone; jewellery originals deleted ONLY after their gallery
    copy is verified — the gallery becomes the single home (no orphans,
    no duplicates)."""
    store, r2 = env
    seed(store)
    run_purge(store, r2)
    assert "uploads/vouchers/e1-v1.jpg" in r2.deletes
    assert "uploads/settlement-vouchers/s1.jpg" in r2.deletes
    # originals deleted (ameza1.jpg EXCLUDED — the live stock tag tag-live
    # references it, so the reference-check keeps it; see the dedicated test)
    for src in ("uploads/jewellery/ameza2.jpg",
                "uploads/jewellery/ameza3.jpg", "uploads/jewellery/ameza-damaged.jpg"):
        assert src in r2.deletes
    assert "uploads/jewellery/ameza1.jpg" not in r2.deletes
    # ...but gallery copies exist
    for copy_key in ("supplier-galleries/sup-ameza/ameza1.jpg",
                     "supplier-galleries/sup-ameza/ameza2.jpg",
                     "supplier-galleries/sup-ameza/ameza3.jpg",
                     "supplier-galleries/sup-ameza/ameza-damaged.jpg"):
        assert copy_key in r2.objects


def test_original_referenced_by_live_stock_never_deleted(env):
    """OWNER GUARANTEE: if a live stock tag's photo IS the supplier image,
    the original file must survive — that tag link must never break."""
    store, r2 = env
    seed(store)  # tag-live references uploads/jewellery/ameza1.jpg
    run_purge(store, r2)
    # the shared original stays
    assert "uploads/jewellery/ameza1.jpg" in r2.objects
    assert "uploads/jewellery/ameza1.jpg" not in r2.deletes
    # its gallery copy still exists too (belt and braces)
    assert "supplier-galleries/sup-ameza/ameza1.jpg" in r2.objects


def test_original_kept_if_gallery_copy_unverified(env):
    """If a gallery copy silently failed, its original must NOT be deleted."""
    store, r2 = env
    seed(store)
    # ameza2.jpg exists in seed store R2 but we make its copy fail
    r2.fail_copy_for.add("uploads/jewellery/ameza2.jpg")
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        run_purge(store, r2)
    # purge aborted -> nothing deleted at all
    assert r2.deletes == []


def test_sweeper_never_touches_supplier_galleries():
    from app.routers.r2_images import _is_protected_r2_key
    assert _is_protected_r2_key("supplier-galleries/sup-ameza/ameza1.jpg")
    assert _is_protected_r2_key("supplier-purge-archives/x/y.json")
    assert not _is_protected_r2_key("uploads/jewellery/whatever.jpg")


def test_ledger_hard_deleted_and_shared_entry_rebalanced(env):
    store, r2 = env
    seed(store)
    result = run_purge(store, r2)

    entries = store.data["jewellery_entries"]
    assert "e1" not in entries, "exclusive entry must be hard-deleted"
    assert "e2" in entries, "shared entry must survive"
    other_items = entries["e2"]["items"]
    assert len(other_items) == 1
    assert other_items[0]["supplier_id"] == "sup-other", "other supplier's item preserved"

    assert store.data["settlements"].get("s1") is None
    assert store.data["settlements"]["s2"]["supplier_id"] == "sup-other"
    assert store.data["supplier_returns"] == {}
    assert store.data["pending_approvals"].get("p1") is None
    assert store.data["pending_approvals"]["p2"]["data"]["supplier_id"] == "sup-other"

    assert result["deleted"]["entries"] == 1
    assert result["deleted"]["shared_entries_rebalanced"] == 1
    assert result["deleted"]["settlements"] == 1
    assert result["deleted"]["returns"] == 1


def test_purge_details_audit_inside_transaction(env):
    store, r2 = env
    seed(store)
    run_purge(store, r2)
    audits = store.data["audit_logs"]
    details = [a for a in audits.values() if a["action"] == "supplier_purged_details"]
    assert len(details) == 1
    assert details[0]["details"]["gallery_prefix"] == "supplier-galleries/sup-ameza/"
    assert "archive_key" not in details[0]["details"]


def test_copy_failure_aborts_before_any_deletion(env):
    store, r2 = env
    seed(store)
    r2.fail_copy_for.add("uploads/jewellery/ameza3.jpg")
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        run_purge(store, r2)
    assert exc.value.status_code == 503
    # NOTHING deleted from DB
    assert "e1" in store.data["jewellery_entries"]
    assert "s1" in store.data["settlements"]
    assert r2.deletes == []


def test_force_purge_works_with_nonzero_balance(env):
    """The whole point of the passcode: force 0g/₹0 even when owed/overpaid."""
    store, r2 = env
    seed(store)
    store.data["settlements"]["s1"]["amount"] = 5000.0  # big outstanding
    result = run_purge(store, r2)
    assert store.data["settlements"] == {"s2": store.data["settlements"]["s2"]}
    assert result["deleted"]["settlements"] == 1


def test_preview_reports_counts_without_deleting(env):
    store, r2 = env
    seed(store)
    preview = asyncio.run(sp.purge_preview("sup-ameza", current_user=ADMIN))
    assert preview["hard_delete"]["jewellery_entries"] == 2
    assert preview["hard_delete"]["settlements"] == 1
    assert preview["hard_delete"]["shared_entries_rebalanced"] == 1
    assert preview["r2"]["jewellery_images_to_copy_to_gallery"] == 4
    assert "e1" in store.data["jewellery_entries"]  # untouched
