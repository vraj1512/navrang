"""L2/L4 (isolation audit 2026-11-23): firm-token verification + IE1-only
customer exclusion across the customer-adjacent read surface.

L2: ~a dozen handlers trusted ?firm_id with no verify_firm_access call, so
anyone holding a stale IE1 token could read IE1 data while the UI showed NJ,
and any middleware gap became a full bypass.

L4: 155 live customers transacted ONLY with IE1 but sat in the shared,
untagged customers collection — visible in NJ directory, families, mailing,
address queue, CRM segments and global search. Membership is derived from
invoices (the only firm-aware table), not from customers.firm_id.
"""
import asyncio
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import dependencies
from app.routers import (
    cash_flow,
    customer_address_queue,
    customer_crm,
    customer_household,
    customer_mailing,
    customers,
    debits,
    exports,
    insights,
    notifications,
    purge,
    whatsapp_campaigns,
    whatsapp_contacts,
    whatsapp_segments,
)
from app.utils.security import create_access_token

BACKEND = Path(__file__).resolve().parents[1]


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


# ---------------------------------------------------------------------------
# and_query composer: duplicate top-level keys must not clobber each other
# ---------------------------------------------------------------------------

def test_and_query_keeps_both_and_clauses():
    a = {"$and": [{"x": 1}]}
    b = {"$and": [{"y": 2}]}
    merged = dependencies.and_query(a, b)
    assert merged == {"$and": [a, b]}
    # Naive {**a, **b} would silently drop the x clause.
    assert a in merged["$and"] and b in merged["$and"]


def test_and_query_noops_and_passthrough():
    assert dependencies.and_query({}, {}) == {}
    assert dependencies.and_query({"x": 1}, {}) == {"x": 1}


# ---------------------------------------------------------------------------
# L2: NJ session asking ?firm_id=IE1 without a token gets 403, everywhere
# ---------------------------------------------------------------------------

def _run(coro):
    return asyncio.run(coro)


def test_cash_flow_entries_ie1_without_token_denied(monkeypatch):
    monkeypatch.setattr(cash_flow, "check_module_access", lambda user: _async_true())
    with pytest.raises(HTTPException) as denied:
        _run(cash_flow.list_cash_flow_entries(request=_Req(), firm_id="IE1",
                                              current_user={"role": "admin"}))
    assert denied.value.status_code == 403


async def _async_true():
    return True


def test_customer_360_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(customers.get_customer_360("c1", request=_Req(), firm_id="IE1",
                                        current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_customer_balance_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(customers.get_customer_balance("c1", request=_Req(), firm_id="IE1", _={}))
    assert denied.value.status_code == 403


def test_customer_debits_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(debits.get_customer_debits(request=_Req(), firm_id="IE1",
                                        current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_invoice_csv_export_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(exports.export_invoices_csv(request=_Req(), firm_id="IE1",
                                         current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_notifications_ie1_without_token_denied():
    # The verify must run OUTSIDE the try/except that turns errors into 500s.
    with pytest.raises(HTTPException) as denied:
        _run(notifications.get_all_notifications(request=_Req(), firm_id="IE1", _={}))
    assert denied.value.status_code == 403


def test_trash_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(purge.get_trash(request=_Req(), firm_id="IE1",
                             current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_whatsapp_contacts_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(whatsapp_contacts.list_contacts(request=_Req(), firm_id="IE1",
                                             current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_crm_segments_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(customer_crm.list_customer_segments(request=_Req(), firm_id="IE1",
                                                 current_user={"role": "admin"}))
    assert denied.value.status_code == 403


def test_household_ie1_without_token_denied():
    with pytest.raises(HTTPException) as denied:
        _run(customer_household.get_household("fam1", request=_Req(), firm_id="IE1", _={}))
    assert denied.value.status_code == 403


# ---------------------------------------------------------------------------
# L2 wiring guards: every swept handler resolves the firm before querying.
# Source-text assertions catch a handler reverting to `firm_id or "NJ"`.
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("relpath,needle,min_count", [
    ("app/routers/cash_flow.py", 'verify_firm_access(firm_id or "NJ", request)', 2),
    ("app/routers/debits.py", 'verify_firm_access(firm_id or "NJ", request)', 1),
    ("app/routers/exports.py", 'verify_firm_access(firm_id or "NJ", request)', 1),
    ("app/routers/notifications.py", 'verify_firm_access(firm_id or "NJ", request)', 1),
    ("app/routers/purge.py", 'verify_firm_access(firm_id or "NJ", request)', 1),
    ("app/routers/whatsapp_contacts.py", 'verify_firm_access(firm_id or "NJ", request)', 1),
    ("app/routers/whatsapp_campaigns.py", 'verify_firm_access(spec.firm_id or "NJ", request)', 2),
    ("app/routers/whatsapp_segments.py", 'verify_firm_access(spec.firm_id or "NJ", request)', 1),
    ("app/routers/customers.py", "session_firm(firm_id, request)", 4),
])
def test_firm_verify_wiring(relpath, needle, min_count):
    src = (BACKEND / relpath).read_text()
    assert src.count(needle) >= min_count, f"{relpath}: expected >={min_count}x {needle!r}"


def test_notifications_verify_is_outside_the_500_wrapper():
    src = (BACKEND / "app/routers/notifications.py").read_text()
    body = src.split("async def get_all_notifications", 1)[1]
    verify_at = body.index('verify_firm_access(firm_id or "NJ", request)')
    try_at = body.index("try:")
    assert verify_at < try_at
    assert "except HTTPException:" in body  # 403 must not become a 500


# ---------------------------------------------------------------------------
# L4: IE1-only customers excluded from NJ reads; IE1 sessions keep them
# ---------------------------------------------------------------------------

class _Cursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *a, **k):
        return self

    def limit(self, *a, **k):
        return self

    def skip(self, *a, **k):
        return self

    async def to_list(self, length=None):
        return list(self._docs)

    def __aiter__(self):
        async def gen():
            for d in self._docs:
                yield d
        return gen()


class _Customers:
    def __init__(self):
        self.queries = []

    def find(self, query, projection=None):
        self.queries.append(query)
        return _Cursor([])

    async def find_one(self, query, projection=None):
        self.queries.append(query)
        return None

    async def count_documents(self, query):
        self.queries.append(query)
        return 0

    async def distinct(self, field, query):
        self.queries.append(query)
        return []


def _ie1_only(monkeypatch, module, ids=("ie1-cust",)):
    async def fake():
        return list(ids)
    monkeypatch.setattr(module, "ie1_only_customer_ids", fake)


def _nin_present(query, cid="ie1-cust"):
    """True if the query excludes cid via $nin anywhere in its structure."""
    return bool(re.search(r"\$nin", str(query))) and cid in str(query)


def test_mailing_list_nj_excludes_ie1_only(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customer_mailing.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_mailing)
    _run(customer_mailing.customer_mailing_list(request=_Req(), fmt="json", _={}))
    assert _nin_present(coll.queries[0])


def test_mailing_list_ie1_session_keeps_everyone(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customer_mailing.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_mailing)
    _run(customer_mailing.customer_mailing_list(request=_ie1_request(), fmt="json", _={}))
    assert not _nin_present(coll.queries[0])


def test_address_queue_nj_excludes_ie1_only(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customer_address_queue.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_address_queue)
    _run(customer_address_queue.list_address_queue(request=_Req(), limit=300, _={}))
    assert coll.queries and all(_nin_present(q) for q in coll.queries)


def test_crm_segments_nj_excludes_ie1_only(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customer_crm.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_crm)
    _run(customer_crm.list_customer_segments(request=_Req(), segment=None, firm_id="NJ",
                                             current_user={"role": "admin"}))
    assert _nin_present(coll.queries[0])


def test_crm_get_customer_404s_ie1_only_in_nj(monkeypatch):
    coll = _Customers()
    async def found(query, projection=None):
        return {"id": "ie1-cust", "name": "IE1 Buyer"}
    coll.find_one = found
    monkeypatch.setattr(customer_crm.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_crm)
    with pytest.raises(HTTPException) as denied:
        _run(customer_crm._get_customer("ie1-cust", "NJ"))
    assert denied.value.status_code == 404
    # IE1 owner view still resolves the same customer.
    assert _run(customer_crm._get_customer("ie1-cust", "IE1"))["id"] == "ie1-cust"


def test_customers_360_404s_ie1_only_in_nj(monkeypatch):
    coll = _Customers()
    async def found(query, projection=None):
        return {"id": "ie1-cust", "name": "IE1 Buyer", "deleted_at": None}
    coll.find_one = found
    monkeypatch.setattr(customers.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customers)
    with pytest.raises(HTTPException) as denied:
        _run(customers.get_customer_360("ie1-cust", request=_Req(), firm_id="NJ",
                                        current_user={"role": "admin"}))
    assert denied.value.status_code == 404


def test_household_nj_hides_ie1_only_members(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customer_household.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customer_household)
    with pytest.raises(HTTPException) as denied:
        # Empty member list after the guard -> household existence stays private.
        _run(customer_household.get_household("fam1", request=_Req(), firm_id="NJ", _={}))
    assert denied.value.status_code == 404
    assert _nin_present(coll.queries[0])


def test_global_search_nj_customers_arm_excludes_ie1_only(monkeypatch):
    cust = _Customers()
    other = _Customers()
    db = SimpleNamespace(customers=cust, suppliers=other, invoices=other, stock=other, stock_items=other)
    monkeypatch.setattr(insights.database, "db", db)
    _ie1_only(monkeypatch, insights)
    _run(insights.global_search(request=_Req(), q="asha", limit=8, firm_id="NJ",
                                current_user={"role": "admin"}))
    assert _nin_present(cust.queries[0])


def test_families_list_nj_excludes_ie1_only(monkeypatch):
    coll = _Customers()
    monkeypatch.setattr(customers.database, "db", SimpleNamespace(customers=coll))
    _ie1_only(monkeypatch, customers)
    _run(customers.list_families(request=_Req(), family_id=None, _={}))
    assert _nin_present(coll.queries[0])


def test_directory_guard_reaches_rows_and_facets():
    # Wiring guard: the paged directory must compose the IE1 guard into the
    # row query AND every facet count, or facet totals still disclose volume.
    src = (BACKEND / "app/routers/customers.py").read_text()
    body = src.split("async def customer_directory", 1)[1].split("@router", 1)[0]
    assert "query = and_query(query, ie1_guard)" in body
    assert 'base = and_query({"deleted_at": None}, ie1_guard)' in body
    assert body.count("ie1_guard") >= 10


def test_whatsapp_audience_stays_invoice_derived():
    # L4 for WhatsApp is already correct via audience_filter (invoices, not
    # customers). Guard against a regression to the customers collection.
    src = (BACKEND / "app/services/whatsapp_campaigns.py").read_text()
    body = src.split("def audience_filter", 1)[1].split("\ndef ", 1)[0]
    # Code after the docstring: NJ = NJ+legacy, IE1 = exact tag. No customers read.
    code = body.split('"""', 2)[2]
    assert '{"firm_id": "NJ"}' in code
    assert '{"firm_id": firm_id}' in code
    assert "db.customers" not in code and "customers.find" not in code