"""Audit #4 security regressions.

1. /insights/global-search must firm-scope ALL four collections, not just
   invoices: NJ staff could previously see IE1 customer/supplier names and
   IE1 stock tags through the search box.
2. ZB mirror read API must re.escape user input before $regex (category,
   purity, city), keeping the ^$ anchors where they existed.
3. Meta webhook verify_signature must fail CLOSED when META_APP_SECRET is
   unset (covered in test_meta_whatsapp.py::test_no_secret_fails_closed).
4. supplier_purge image-reference probes must escape the R2 key before
   $regex so dots/plus signs in keys cannot over-match.
5. R2 upload ContentType must come from magic bytes, not the client header.
"""
import asyncio
import copy
import os
import re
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

from app.dependencies import firm_scope_filter
from app.routers import insights
from app.routers import zb_catalog
from app.routers import supplier_purge as sp
from app.routers import files


# ─────────────────────── minimal mongo fakes ───────────────────────

def _match(doc, query):
    """Small query matcher: $and/$or/$or-nesting, $regex/$options, $exists, $ne."""
    for key, cond in query.items():
        if key == "$and":
            if not all(_match(doc, sub) for sub in cond):
                return False
        elif key == "$or":
            if not any(_match(doc, sub) for sub in cond):
                return False
        elif isinstance(cond, dict) and any(k.startswith("$") for k in cond):
            for op, val in cond.items():
                if op == "$exists":
                    if (key in doc) != bool(val):
                        return False
                elif op == "$ne":
                    if doc.get(key) == val:
                        return False
                elif op == "$regex":
                    flags = re.IGNORECASE if cond.get("$options") == "i" else 0
                    actual = doc.get(key)
                    if isinstance(actual, list):
                        if not any(re.search(val, str(v), flags) for v in actual):
                            return False
                    elif actual is None or re.search(val, str(actual), flags) is None:
                        return False
                elif op == "$options":
                    continue
                elif op == "$elemMatch":
                    actual = doc.get(key)
                    if not isinstance(actual, list):
                        return False
                    if not any(
                        _match(item, val) if isinstance(item, dict)
                        else _match({key: item}, {key: val})
                        for item in actual
                    ):
                        return False
                else:
                    raise AssertionError(f"unsupported op {op}")
        else:
            if doc.get(key) != cond:
                return False
    return True


class _Cursor:
    def __init__(self, docs):
        self.docs = docs

    def limit(self, n):
        self.docs = self.docs[:n]
        return self

    def sort(self, *_a, **_k):
        return self

    def skip(self, n):
        self.docs = self.docs[n:]
        return self

    def __aiter__(self):
        async def gen():
            for d in self.docs:
                yield copy.deepcopy(d)
        return gen()


class _Collection:
    def __init__(self, docs):
        self.docs = docs
        self.queries = []

    def find(self, query, projection=None):
        self.queries.append(query)
        return _Cursor([d for d in self.docs if _match(d, query)])

    async def find_one(self, query, projection=None, **kw):
        self.queries.append(query)
        for d in self.docs:
            if _match(d, query):
                return copy.deepcopy(d)
        return None

    async def count_documents(self, query, **kw):
        self.queries.append(query)
        return sum(1 for d in self.docs if _match(d, query))

    async def distinct(self, field, query=None):
        # L4 IE1-only derivation reads invoices.distinct; fixtures here carry
        # no customer_id on invoices, so the derived guard is a no-op. Not
        # recorded in self.queries: tests assert queries[0] is the read query.
        vals = {d[field] for d in self.docs if d.get(field) is not None
                and (query is None or _match(d, query))}
        return list(vals)


def _fake_db(**collections):
    return SimpleNamespace(**{name: _Collection(docs) for name, docs in collections.items()})


class _FakeRequest:
    headers = {}
    query_params = {}
    cookies = {}


# ─────────────── 1. global search firm isolation ───────────────

def _search_db():
    return _fake_db(
        customers=[
            {"id": "c-nj", "name": "Shared Name NJ", "contact": "1", "firm_id": "NJ"},
            {"id": "c-ie1", "name": "Shared Name IE1", "contact": "2", "firm_id": "IE1"},
            {"id": "c-legacy", "name": "Shared Name Legacy", "contact": "3"},
        ],
        suppliers=[
            {"id": "s-nj", "name": "Shared Name NJ Supplier", "firm_id": "NJ"},
            {"id": "s-ie1", "name": "Shared Name IE1 Supplier", "firm_id": "IE1"},
        ],
        invoices=[
            {"id": "i-nj", "invoice_number": "NJ-1", "customer_name": "Shared Name NJ", "firm_id": "NJ"},
            {"id": "i-ie1", "invoice_number": "IE1-1", "customer_name": "Shared Name IE1", "firm_id": "IE1"},
        ],
        stock_items=[
            {"id": "t-nj", "tag_number": 101, "item_name": "Shared Name bangle", "firm_id": "NJ"},
            {"id": "t-ie1", "tag_number": 202, "item_name": "Shared Name chain", "firm_id": "IE1"},
            {"id": "t-legacy", "tag_number": 303, "item_name": "Shared Name ring"},
        ],
    )


def test_global_search_nj_cannot_see_ie1_records(monkeypatch):
    db = _search_db()
    monkeypatch.setattr(insights.database, "db", db)
    out = asyncio.run(insights.global_search(
        request=_FakeRequest(), q="Shared Name", limit=8, firm_id="NJ",
        current_user={"id": "u"},
    ))
    assert {c["id"] for c in out["customers"]} == {"c-nj", "c-legacy"}
    assert {s["id"] for s in out["suppliers"]} == {"s-nj"}
    assert {i["id"] for i in out["invoices"]} == {"i-nj"}
    assert {t["id"] for t in out["stock"]} == {"t-nj", "t-legacy"}


def test_global_search_every_query_carries_the_firm_scope(monkeypatch):
    db = _search_db()
    monkeypatch.setattr(insights.database, "db", db)
    asyncio.run(insights.global_search(
        request=_FakeRequest(), q="Shared Name", limit=8, firm_id="NJ",
        current_user={"id": "u"},
    ))
    scope = firm_scope_filter("NJ")
    for coll in (db.customers, db.suppliers, db.invoices, db.stock_items):
        assert coll.queries, "collection was never queried"
        assert scope in coll.queries[0]["$and"], (
            f"firm scope missing from query: {coll.queries[0]}"
        )


def test_global_search_ie1_owner_view_still_sees_both_firms(monkeypatch):
    db = _search_db()
    monkeypatch.setattr(insights.database, "db", db)
    # verify_firm_access would demand a firm token for IE1; the token flow is
    # tested elsewhere. Here we pin only the scope semantics of the queries.
    monkeypatch.setattr(insights, "verify_firm_access", lambda firm_id, request: firm_id)
    out = asyncio.run(insights.global_search(
        request=_FakeRequest(), q="Shared Name", limit=8, firm_id="IE1",
        current_user={"id": "u"},
    ))
    assert {c["id"] for c in out["customers"]} == {"c-nj", "c-ie1", "c-legacy"}
    assert {s["id"] for s in out["suppliers"]} == {"s-nj", "s-ie1"}
    assert {t["id"] for t in out["stock"]} == {"t-nj", "t-ie1", "t-legacy"}


# ─────────────── 2. ZB catalog regex escaping ───────────────

def _zb_db():
    return _fake_db(
        zb_catalog_items=[
            {"id": "z1", "category": "Chain", "purity": "22K"},
            {"id": "z2", "category": "ChXain", "purity": "22XK"},
        ],
        zb_suppliers=[
            {"id": "w1", "city": "Mumbai"},
            {"id": "w2", "city": "MumXbai"},
        ],
    )


def _enable_mirror(monkeypatch, db):
    monkeypatch.setattr(zb_catalog.zb_mirror, "mirror_ready", True)
    monkeypatch.setattr(zb_catalog.zb_mirror, "mirror_db", db)


def test_zb_category_regex_metacharacters_are_literal(monkeypatch):
    db = _zb_db()
    _enable_mirror(monkeypatch, db)
    out = asyncio.run(zb_catalog.zb_catalog(
        metal=None, category="Cha.n", purity=None, weight_min=None,
        weight_max=None, only_fresh=False, limit=100, offset=0, _={"id": "u"},
    ))
    # "Cha.n" must be a literal string: neither Chain nor ChXain matches.
    assert out["items"] == []
    pattern = db.zb_catalog_items.queries[0]["category"]["$regex"]
    assert pattern == "^Cha\\.n$"


def test_zb_purity_regex_metacharacters_are_literal(monkeypatch):
    db = _zb_db()
    _enable_mirror(monkeypatch, db)
    out = asyncio.run(zb_catalog.zb_catalog(
        metal=None, category=None, purity="22.K", weight_min=None,
        weight_max=None, only_fresh=False, limit=100, offset=0, _={"id": "u"},
    ))
    assert out["items"] == []
    assert db.zb_catalog_items.queries[0]["purity"]["$regex"] == "22\\.K"


def test_zb_supplier_city_regex_metacharacters_are_literal(monkeypatch):
    db = _zb_db()
    _enable_mirror(monkeypatch, db)
    out = asyncio.run(zb_catalog.zb_suppliers(city="Mum.*", limit=100, _={"id": "u"}))
    assert out["items"] == []
    assert db.zb_suppliers.queries[0]["city"]["$regex"] == "^Mum\\.\\*$"


def test_zb_plain_filters_still_match(monkeypatch):
    db = _zb_db()
    _enable_mirror(monkeypatch, db)
    out = asyncio.run(zb_catalog.zb_catalog(
        metal=None, category="chain", purity="22K", weight_min=None,
        weight_max=None, only_fresh=False, limit=100, offset=0, _={"id": "u"},
    ))
    assert [i["id"] for i in out["items"]] == ["z1"]
    out = asyncio.run(zb_catalog.zb_suppliers(city="mumbai", limit=100, _={"id": "u"}))
    assert [i["id"] for i in out["items"]] == ["w1"]


# ─────────────── 4. supplier purge key escaping ───────────────

def test_purge_reference_probe_escapes_the_key(monkeypatch):
    # A key containing regex metacharacters must only match itself, not
    # lookalike keys ("a+b.jpg" must not match "aab.jpg").
    db = _fake_db(
        stock_items=[{"_id": "lookalike", "thumbnail_url": "https://cdn/aab.jpg"}],
        invoices=[],
        jewellery_entries=[],
    )
    monkeypatch.setattr(sp.database, "db", db)
    who = asyncio.run(sp._source_still_referenced_elsewhere("sup-1", "a+b.jpg"))
    assert who is None
    pattern = db.stock_items.queries[0]["$or"][1]["thumbnail_url"]["$regex"]
    assert pattern == re.escape("a+b.jpg")

    # And the real reference is still found.
    db2 = _fake_db(
        stock_items=[{"_id": "real", "thumbnail_url": "https://cdn/a+b.jpg"}],
        invoices=[],
        jewellery_entries=[],
    )
    monkeypatch.setattr(sp.database, "db", db2)
    assert asyncio.run(sp._source_still_referenced_elsewhere("sup-1", "a+b.jpg")) == "stock_item"


# ─────────────── 5. upload ContentType from magic bytes ───────────────

def test_sniffed_image_type_uses_magic_bytes():
    assert files._sniffed_image_type(b"\xFF\xD8\xFF\xe0rest") == "image/jpeg"
    assert files._sniffed_image_type(b"\x89PNG\r\n\x1a\nrest") == "image/png"
    assert files._sniffed_image_type(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "image/webp"
    # RIFF alone is not WebP (could be WAV/AVI); validated uploads are images,
    # so the JPEG fallback keeps the stored type inside the allowed set.
    assert files._sniffed_image_type(b"RIFF\x00\x00\x00\x00WAVE") == "image/jpeg"


def test_upload_stores_sniffed_content_type_not_client_claim(monkeypatch):
    import io
    from PIL import Image
    from starlette.datastructures import UploadFile, Headers

    # Real PNG bytes, but the client claims image/jpeg.
    buf = io.BytesIO()
    Image.new("RGB", (120, 120), (200, 30, 30)).save(buf, format="PNG")
    png_bytes = buf.getvalue()

    upload = UploadFile(
        filename="photo.jpg",
        file=io.BytesIO(png_bytes),
        headers=Headers({"content-type": "image/jpeg"}),
    )

    put_calls = []

    class FakeR2:
        def put_object(self, **kw):
            put_calls.append(kw)

    inserted = []
    uploads_coll = SimpleNamespace(insert_one=lambda doc: _async_return(inserted.append(doc)))
    monkeypatch.setattr(files, "get_r2_client", lambda: FakeR2())
    monkeypatch.setattr(files.database, "db", SimpleNamespace(file_uploads=uploads_coll))

    out = asyncio.run(files.upload_file(
        request=_FakeRequest(), file=upload, current_user={"id": "u"},
    ))
    assert put_calls, "put_object never called"
    assert put_calls[0]["ContentType"] == "image/png"
    assert inserted[0]["content_type"] == "image/png"
    assert out["url"].startswith("/api/images/")


async def _async_return(value):
    return value