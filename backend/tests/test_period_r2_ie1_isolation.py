"""L13 (isolation audit 2026-11-23): admin cross-reads with IE1 refs.

- GET /gold-purchase/periods/{id}/invoices fetched {"id": {"$in": base|extra}}
  with NO firm filter. The snapshot builders are NJ-only (GST reconciliation
  is NJ by design), but extra_invoice_ids can hold IE1 ids from old writes,
  which would surface IE1 invoice numbers/customers/amounts in the period
  view. The listing now applies the same NJ filter.

- GET /files/r2-images (admin R2 manager) built its linkage map from ALL
  invoices, so IE1/xxxx numbers appeared in NJ. Linkage is firm-scoped now;
  orphan classification still walks every firm (an IE1 bill photo must not
  be flagged deletable-orphan in NJ), and DELETE refuses to hard-delete a
  photo any invoice still references unless force=true.
"""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers import gold_purchase, files
from app.utils.security import create_access_token

ADMIN = {"id": "u1", "username": "owner", "role": "admin"}
NJ_SCOPE_OR = [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]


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


class FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *a, **k):
        return self

    async def to_list(self, length=None):
        return self._docs

    def __aiter__(self):
        async def gen():
            for d in self._docs:
                yield d
        return gen()


def _matches_nj_scope(doc):
    return doc.get("firm_id") in (None, "NJ")


class FakeColl:
    def __init__(self, docs=None, nj_aware=False):
        self.docs = list(docs or [])
        self.queries = []
        self._nj_aware = nj_aware

    def _filter(self, query):
        docs = self.docs
        if self._nj_aware and query.get("$or") == NJ_SCOPE_OR:
            docs = [d for d in docs if _matches_nj_scope(d)]
        if "id" in query and isinstance(query["id"], dict) and "$in" in query["id"]:
            wanted = set(query["id"]["$in"])
            docs = [d for d in docs if d.get("id") in wanted]
        return docs

    def find(self, query, *a, **k):
        self.queries.append(query)
        return FakeCursor(self._filter(query))

    def find_one(self, query, *a, **k):
        self.queries.append(query)
        docs = self._filter(query)

        async def coro():
            return docs[0] if docs else None
        return coro()

    def delete_one(self, *a, **k):
        async def coro():
            return SimpleNamespace(deleted_count=1)
        return coro()


# ---------------------------------------------------------------------------
# GET /gold-purchase/periods/{id}/invoices
# ---------------------------------------------------------------------------

def _wire_period(monkeypatch, invoices):
    period = {
        "id": "p1",
        "snapshot": {"invoice_ids": ["nj-1"]},
        "extra_invoice_ids": ["ie1-1"],
        "excluded_invoice_ids": [],
    }
    colls = SimpleNamespace(
        reconciliation_periods=FakeColl([period]),
        invoices=FakeColl(invoices, nj_aware=True),
    )
    monkeypatch.setattr(gold_purchase.database, "db", colls, raising=False)
    return colls


def _inv(id, number, firm):
    return {"id": id, "invoice_number": number, "firm_id": firm,
            "customer_name": "Some One", "grand_total": 1000.0,
            "created_at": "2026-10-01", "payments": []}


def test_period_invoices_query_is_nj_scoped(monkeypatch):
    colls = _wire_period(monkeypatch, [_inv("nj-1", "NJ/1/INV/0001", "NJ"), _inv("ie1-1", "IE1/0167", "IE1")])
    out = asyncio.run(gold_purchase.get_period_invoices("p1", _=ADMIN))
    numbers = [i["invoice_number"] for i in out["invoices"]]
    assert numbers == ["NJ/1/INV/0001"]
    assert colls.invoices.queries[0]["$or"] == NJ_SCOPE_OR


def test_period_invoices_ie1_extra_id_hidden(monkeypatch):
    _wire_period(monkeypatch, [_inv("ie1-1", "IE1/0167", "IE1")])
    out = asyncio.run(gold_purchase.get_period_invoices("p1", _=ADMIN))
    assert out["invoices"] == []


def test_period_invoices_legacy_untagged_still_shown(monkeypatch):
    _wire_period(monkeypatch, [_inv("nj-1", "NJ/1/INV/0001", None)])
    out = asyncio.run(gold_purchase.get_period_invoices("p1", _=ADMIN))
    assert len(out["invoices"]) == 1


# ---------------------------------------------------------------------------
# GET /files/r2-images linkage scoping
# ---------------------------------------------------------------------------

class _FakeR2:
    def __init__(self, keys):
        self._keys = keys
        self.deleted = []

    def list_objects_v2(self, Bucket=None, MaxKeys=None):
        return {"Contents": [
            {"Key": k, "Size": 1024, "LastModified": datetime(2026, 10, 1, tzinfo=timezone.utc)}
            for k in self._keys
        ]}

    def delete_object(self, Bucket=None, Key=None):
        self.deleted.append(Key)


def _wire_files(monkeypatch, keys, invoices, entries=None, settlements=None):
    colls = SimpleNamespace(
        jewellery_entries=FakeColl(entries or []),
        settlements=FakeColl(settlements or []),
        invoices=FakeColl(invoices),
        file_uploads=FakeColl([]),
    )
    monkeypatch.setattr(files.database, "db", colls, raising=False)
    r2 = _FakeR2(keys)
    monkeypatch.setattr(files, "get_r2_client", lambda: r2)
    return colls, r2


def _photo_invoice(id, number, firm, key):
    return {"id": id, "invoice_number": number, "firm_id": firm,
            "created_at": "2026-10-01",
            "items": [{"item_image": f"https://r2.example/{key}", "item_name": "Ring"}]}


def test_r2_linkage_nj_hides_ie1_invoice_numbers(monkeypatch):
    _wire_files(
        monkeypatch,
        keys=["nj-photo.jpg", "ie1-photo.jpg"],
        invoices=[
            _photo_invoice("nj-1", "NJ/1/INV/0001", "NJ", "nj-photo.jpg"),
            _photo_invoice("ie1-1", "IE1/0167", "IE1", "ie1-photo.jpg"),
        ],
    )
    out = asyncio.run(files.list_r2_images(_Req(), firm_id="NJ", _=ADMIN))
    by_key = {img["key"]: img for img in out["images"]}
    assert by_key["nj-photo.jpg"]["linked_entries"][0]["invoice_number"] == "NJ/1/INV/0001"
    # IE1 photo: no linkage info, and NOT flagged orphan (still referenced).
    assert by_key["ie1-photo.jpg"]["linked_entries"] == []
    assert by_key["ie1-photo.jpg"]["is_orphaned"] is False


def test_r2_linkage_ie1_token_owner_wide(monkeypatch):
    _wire_files(
        monkeypatch,
        keys=["nj-photo.jpg", "ie1-photo.jpg"],
        invoices=[
            _photo_invoice("nj-1", "NJ/1/INV/0001", "NJ", "nj-photo.jpg"),
            _photo_invoice("ie1-1", "IE1/0167", "IE1", "ie1-photo.jpg"),
        ],
    )
    out = asyncio.run(files.list_r2_images(_ie1_request(), firm_id="IE1", _=ADMIN))
    by_key = {img["key"]: img for img in out["images"]}
    assert by_key["ie1-photo.jpg"]["linked_entries"][0]["invoice_number"] == "IE1/0167"
    assert by_key["nj-photo.jpg"]["linked_entries"][0]["invoice_number"] == "NJ/1/INV/0001"


def test_r2_true_orphan_still_orphan(monkeypatch):
    _wire_files(monkeypatch, keys=["lonely.jpg"], invoices=[])
    out = asyncio.run(files.list_r2_images(_Req(), firm_id="NJ", _=ADMIN))
    assert out["images"][0]["is_orphaned"] is True


def test_r2_ie1_without_token_denied(monkeypatch):
    _wire_files(monkeypatch, keys=[], invoices=[])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(files.list_r2_images(_Req(), firm_id="IE1", _=ADMIN))
    assert denied.value.status_code == 403


def test_r2_ie1_voucher_linkage_hidden_in_nj(monkeypatch):
    _wire_files(
        monkeypatch,
        keys=["ie1-voucher.jpg"],
        invoices=[],
        entries=[{"id": "je-1", "firm_id": "IE1", "created_at": "2026-10-01",
                  "voucher_image": "https://r2.example/ie1-voucher.jpg"}],
    )
    out = asyncio.run(files.list_r2_images(_Req(), firm_id="NJ", _=ADMIN))
    img = out["images"][0]
    assert img["linked_entries"] == []
    assert img["is_orphaned"] is False


# ---------------------------------------------------------------------------
# DELETE /files/r2-images/{key}: IE1 bill photos are not deletable orphans
# ---------------------------------------------------------------------------

def test_delete_refuses_invoice_referenced_photo_without_force(monkeypatch):
    colls, r2 = _wire_files(
        monkeypatch, keys=["ie1-photo.jpg"],
        invoices=[_photo_invoice("ie1-1", "IE1/0167", "IE1", "ie1-photo.jpg")],
    )

    async def referenced(key):
        return key == "ie1-photo.jpg"
    monkeypatch.setattr(files, "_is_referenced_by_invoice", referenced)

    out = asyncio.run(files.delete_r2_image("ie1-photo.jpg", force=False, _=ADMIN))
    assert out["success"] is False
    assert r2.deleted == []  # nothing deleted


def test_delete_force_still_works(monkeypatch):
    colls, r2 = _wire_files(
        monkeypatch, keys=["ie1-photo.jpg"],
        invoices=[_photo_invoice("ie1-1", "IE1/0167", "IE1", "ie1-photo.jpg")],
    )

    async def referenced(key):
        return True
    monkeypatch.setattr(files, "_is_referenced_by_invoice", referenced)

    out = asyncio.run(files.delete_r2_image("ie1-photo.jpg", force=True, _=ADMIN))
    assert out["success"] is True
    assert r2.deleted == ["ie1-photo.jpg"]