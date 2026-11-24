"""L7 (isolation audit 2026-11-23): stock sold-history side doors.

The NJ stock LIST filter is correct, but GET /stock/{tag} returned the full
StockItem including an IE1 invoice number/uuid, sale_price, customer_id and
invoice_date; _attach_invoice_photos merged photos from IE1 bills into
NJ-visible items; the four einvoice handlers had no firm gate (an NJ admin
with an IE1 UUID could read buyer GSTIN or write IRN fields); and
insights data-health counted IE1 invoices in NJ totals.

Fix: NJ keeps the shared tag (owner ruling: one inventory pool) but the IE1
sale linkage fields are blanked; IE1 token = owner-wide unchanged. Photo
merge is firm-scoped for NJ. E-invoice handlers require the invoice firm's
token. Data-health invoice counts are firm-scoped and IE1-sold tags are not
counted as NJ orphans.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.models.stock import StockItem
from app.routers import stock, einvoice, insights
from app.utils.security import create_access_token

ADMIN = {"id": "u1", "username": "owner", "role": "admin"}
NJ_SCOPE = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}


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
    def __init__(self, docs=None, match=None):
        self.docs = list(docs or [])
        self.queries = []
        self._match = match  # optional predicate for find filtering

    def find(self, query, *a, **k):
        self.queries.append(query)
        docs = self.docs
        if self._match:
            docs = [d for d in docs if self._match(d, query)]
        return FakeCursor(docs)

    def find_one(self, query, *a, **k):
        self.queries.append(query)
        docs = self.docs
        if self._match:
            docs = [d for d in docs if self._match(d, query)]

        async def coro():
            return docs[0] if docs else None
        return coro()

    def count_documents(self, query, *a, **k):
        self.queries.append(query)

        async def coro():
            return len(self.docs)
        return coro()

    def update_one(self, *a, **k):
        async def coro():
            return SimpleNamespace(matched_count=1, modified_count=1)
        return coro()


def _stock_doc(tag=14001, **overrides):
    values = {
        "id": str(tag), "tag_number": tag,
        "item_name": "Test Ring", "category": "Ring",
        "purity": "22K", "touch": "916",
        "gross_weight_grams": 5.125, "net_weight_grams": 5.125,
        "making_code": "AJ9.5", "entered_by": "tester",
    }
    values.update(overrides)
    return StockItem(**values).model_dump()


def _ie1_sale_doc(tag=14001, ref="IE1/0167"):
    return _stock_doc(
        tag=tag, status="sold", invoice_id=ref,
        invoice_date="2026-10-01", customer_id="c-ie1", sale_price=52000.0,
    )


def _wire_stock(monkeypatch, item_docs, invoice_docs=None):
    def inv_match(doc, query):
        # only the {"firm_id": "IE1"} lookup used by _ie1_sold_refs
        return doc.get("firm_id") == query.get("firm_id")

    colls = SimpleNamespace(
        stock_items=FakeColl(item_docs, match=lambda d, q: d.get("tag_number") == q.get("tag_number")),
        invoices=FakeColl(invoice_docs or [], match=inv_match),
    )
    monkeypatch.setattr(stock.database, "db", colls, raising=False)
    return colls


# ---------------------------------------------------------------------------
# GET /stock/{tag}: NJ sees the tag but not the IE1 sale
# ---------------------------------------------------------------------------

def test_nj_by_tag_blanks_ie1_number_linkage(monkeypatch):
    _wire_stock(monkeypatch, [_ie1_sale_doc()])
    got = asyncio.run(stock.get_stock_item(14001, _Req(), current_user=ADMIN))
    assert got.tag_number == 14001          # shared pool stays visible
    assert got.invoice_id is None
    assert got.sale_price is None
    assert got.customer_id is None
    assert got.invoice_date is None


def test_nj_by_tag_blanks_ie1_uuid_linkage(monkeypatch):
    _wire_stock(
        monkeypatch,
        [_ie1_sale_doc(ref="uuid-ie1-1")],
        invoice_docs=[{"id": "uuid-ie1-1", "invoice_number": "IE1/0167", "firm_id": "IE1"}],
    )
    got = asyncio.run(stock.get_stock_item(14001, _Req(), current_user=ADMIN))
    assert got.invoice_id is None and got.sale_price is None


def test_nj_by_tag_keeps_nj_sale(monkeypatch):
    _wire_stock(monkeypatch, [_ie1_sale_doc(ref="NJ/1/INV/0108")])
    got = asyncio.run(stock.get_stock_item(14001, _Req(), current_user=ADMIN))
    assert got.invoice_id == "NJ/1/INV/0108"
    assert got.sale_price == 52000.0


def test_ie1_token_by_tag_keeps_full_ie1_sale(monkeypatch):
    _wire_stock(monkeypatch, [_ie1_sale_doc()])
    got = asyncio.run(stock.get_stock_item(14001, _ie1_request(), current_user=ADMIN))
    assert got.invoice_id == "IE1/0167"
    assert got.sale_price == 52000.0
    assert got.customer_id == "c-ie1"


def test_unsold_tag_untouched(monkeypatch):
    _wire_stock(monkeypatch, [_stock_doc()])
    got = asyncio.run(stock.get_stock_item(14001, _Req(), current_user=ADMIN))
    assert got.invoice_id is None


def test_ie1_token_by_tag_keeps_nj_sale_too(monkeypatch):
    # IE1 is owner-wide: NJ-sold tags keep their linkage in the IE1 view.
    _wire_stock(monkeypatch, [_ie1_sale_doc(ref="NJ/1/INV/0108")])
    got = asyncio.run(stock.get_stock_item(14001, _ie1_request(), current_user=ADMIN))
    assert got.invoice_id == "NJ/1/INV/0108"


# ---------------------------------------------------------------------------
# _attach_invoice_photos: firm-scoped for NJ
# ---------------------------------------------------------------------------

def _photo_item(tag):
    return SimpleNamespace(tag_number=tag, image_urls=[])


def test_photo_merge_nj_query_is_firm_scoped(monkeypatch):
    colls = _wire_stock(monkeypatch, [])
    asyncio.run(stock._attach_invoice_photos([_photo_item(14001)], _Req()))
    q = colls.invoices.queries[0]
    assert NJ_SCOPE in q["$and"]


def test_photo_merge_ie1_token_unscoped(monkeypatch):
    colls = _wire_stock(monkeypatch, [])
    asyncio.run(stock._attach_invoice_photos([_photo_item(14001)], _ie1_request()))
    q = colls.invoices.queries[0]
    assert "$and" not in q


def test_photo_merge_without_request_stays_unscoped(monkeypatch):
    # Back-compat for internal callers that pass no request.
    colls = _wire_stock(monkeypatch, [])
    asyncio.run(stock._attach_invoice_photos([_photo_item(14001)]))
    assert "$and" not in colls.invoices.queries[0]


def test_stock_list_passes_request_to_photo_merge():
    from pathlib import Path
    src = Path(stock.__file__).read_text()
    assert "_attach_invoice_photos(items, request)" in src


# ---------------------------------------------------------------------------
# E-invoice handlers: firm token gate
# ---------------------------------------------------------------------------

def _wire_einvoice(monkeypatch, invoice):
    colls = SimpleNamespace(invoices=FakeColl([invoice] if invoice else []))
    monkeypatch.setattr(einvoice.database, "db", colls, raising=False)

    async def fake_audit(**kwargs):
        return None
    monkeypatch.setattr(einvoice, "create_audit_log", fake_audit)
    return colls


def _ie1_invoice():
    return {
        "id": "inv-ie1", "invoice_number": "IE1/0167", "firm_id": "IE1",
        "status": "Finalized", "customer_gstin": "24ABCDE1234F1Z5",
        "items": [], "grand_total": 52000.0,
    }


def test_nj_admin_cannot_generate_ie1_einvoice_json(monkeypatch):
    _wire_einvoice(monkeypatch, _ie1_invoice())
    with pytest.raises(HTTPException) as denied:
        asyncio.run(einvoice.generate_einvoice_json("inv-ie1", _Req(), download=False, current_user=ADMIN))
    assert denied.value.status_code == 403


def test_nj_admin_cannot_submit_irn_on_ie1_invoice(monkeypatch):
    _wire_einvoice(monkeypatch, _ie1_invoice())
    submission = einvoice.IRNSubmission(irn="a" * 64, ack_no="123", ack_date="01/10/2026 10:00:00")
    with pytest.raises(HTTPException) as denied:
        asyncio.run(einvoice.save_irn_response("inv-ie1", submission, _Req(), current_user=ADMIN))
    assert denied.value.status_code == 403


def test_nj_admin_cannot_cancel_ie1_einvoice(monkeypatch):
    _wire_einvoice(monkeypatch, _ie1_invoice())
    with pytest.raises(HTTPException) as denied:
        asyncio.run(einvoice.mark_einvoice_cancelled("inv-ie1", _Req(), reason="Other", current_user=ADMIN))
    assert denied.value.status_code == 403


def test_ie1_token_passes_einvoice_firm_gate(monkeypatch):
    # With the token the firm gate passes; the next guard (no IRN) fires,
    # proving the request was not blocked at the firm check.
    _wire_einvoice(monkeypatch, _ie1_invoice())
    with pytest.raises(HTTPException) as exc:
        asyncio.run(einvoice.mark_einvoice_cancelled("inv-ie1", _ie1_request(), reason="Other", current_user=ADMIN))
    assert exc.value.status_code == 400
    assert "no IRN" in exc.value.detail


def test_nj_invoice_einvoice_still_works_without_token(monkeypatch):
    inv = _ie1_invoice()
    inv.update({"id": "inv-nj", "invoice_number": "NJ/1/INV/0108", "firm_id": "NJ"})
    _wire_einvoice(monkeypatch, inv)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(einvoice.mark_einvoice_cancelled("inv-nj", _Req(), reason="Other", current_user=ADMIN))
    assert exc.value.status_code == 400  # reached the no-IRN guard, not 403


# ---------------------------------------------------------------------------
# Insights data-health: firm-scoped counts, IE1 refs are not NJ orphans
# ---------------------------------------------------------------------------

def _wire_health(monkeypatch, invoices_docs, sold_items):
    def inv_match(doc, query):
        # crude matcher for the queries data-health issues
        if query.get("firm_id") == "IE1":
            return doc.get("firm_id") == "IE1"
        if "$and" in query:
            for clause in query["$and"]:
                if clause.get("firm_id") == "IE1":
                    return doc.get("firm_id") == "IE1"
                if "$or" in clause and "firm_id" in str(clause):
                    f = doc.get("firm_id")
                    if f == "IE1":
                        return False
        return True

    colls = SimpleNamespace(
        system_consistency_checks=FakeColl([]),
        rag_embeddings=FakeColl([{}]),
        customers=FakeColl([]),
        suppliers=FakeColl([]),
        invoices=FakeColl(invoices_docs, match=inv_match),
        stock_items=FakeColl(sold_items),
        audit_logs=FakeColl([]),
    )
    monkeypatch.setattr(insights.database, "db", colls, raising=False)
    return colls


def test_data_health_nj_counts_are_firm_scoped(monkeypatch):
    colls = _wire_health(
        monkeypatch,
        invoices_docs=[
            {"id": "n1", "invoice_number": "NJ/1", "firm_id": "NJ", "status": "Finalized", "deleted_at": None},
            {"id": "i1", "invoice_number": "IE1/0167", "firm_id": "IE1", "status": "Finalized", "deleted_at": None},
        ],
        sold_items=[],
    )
    out = asyncio.run(insights.data_health(_Req(), firm_id="NJ", current_user=ADMIN))
    finalized_queries = [q for q in colls.invoices.queries if isinstance(q, dict) and "$and" in q
                         and any(c.get("status") == "Finalized" for c in q["$and"] if isinstance(c, dict))]
    assert finalized_queries, "finalized count must be a composed firm-scoped query"
    assert any(NJ_SCOPE in q["$and"] for q in finalized_queries)


def test_data_health_nj_does_not_count_ie1_sold_tags_as_orphans(monkeypatch):
    _wire_health(
        monkeypatch,
        invoices_docs=[{"id": "i1", "invoice_number": "IE1/0167", "firm_id": "IE1", "deleted_at": None}],
        sold_items=[{"status": "sold", "deleted_at": None, "invoice_id": "IE1/0167"}],
    )
    out = asyncio.run(insights.data_health(_Req(), firm_id="NJ", current_user=ADMIN))
    assert out["counts"]["orphaned_sold_stock"] == 0


def test_data_health_ie1_token_without_param_denied(monkeypatch):
    _wire_health(monkeypatch, [], [])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(insights.data_health(_Req(), firm_id="IE1", current_user=ADMIN))
    assert denied.value.status_code == 403