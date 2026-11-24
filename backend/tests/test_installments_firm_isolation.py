"""L6 (isolation audit 2026-11-23): installments must follow the session firm.

installments.py declared firm_id "silently ignored" (gotcha #6 covers
cross-firm payment *usage*, not NJ *visibility*): plans/schedules/payments
were fetched by id or customer with no firm filter, while the customers.py
balance aggregation WAS firm-scoped. The first IE1 installment plan would
have appeared in NJ pages and NJ sessions could mutate it by id.

Fix: canonical firm_scope_filter on all reads (NJ = NJ+legacy, IE1 =
owner-wide), a firm-visible pre-guard on every plan/payment/schedule
mutation, and firm-tagged audit events at the source.
"""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.models.installment import (
    InstallmentPlanCreate,
    InstallmentPlanUpdate,
    InstallmentPaymentCreate,
)
from app.routers import installments
from app.utils.security import create_access_token

NJ_SCOPE = {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
IE1_SCOPE = {"$or": [{"firm_id": "IE1"}, {"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]}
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


def _matches(doc, query):
    """Small $and/$or/$in/$exists/$nin/$ne matcher (same style as L5 tests)."""
    if not query:
        return True
    for key, cond in query.items():
        if key == "$and":
            if not all(_matches(doc, c) for c in cond):
                return False
        elif key == "$or":
            if not any(_matches(doc, c) for c in cond):
                return False
        elif key == "$nor":
            if any(_matches(doc, c) for c in cond):
                return False
        elif isinstance(cond, dict):
            val = doc.get(key)
            for op, arg in cond.items():
                if op == "$exists" and (key in doc) != arg:
                    return False
                if op == "$in" and val not in arg:
                    return False
                if op == "$nin" and val in arg:
                    return False
                if op == "$ne" and val == arg:
                    return False
                if op == "$gt" and not (val is not None and val > arg):
                    return False
                if op == "$lt" and not (val is not None and val < arg):
                    return False
        elif doc.get(key) != cond:
            return False
    return True


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *a, **k):
        return self

    def skip(self, *a, **k):
        return self

    def limit(self, *a, **k):
        return self

    async def to_list(self, length=None):
        return self._docs if length is None else self._docs[:length]

    def __aiter__(self):
        async def gen():
            for d in self._docs:
                yield d
        return gen()


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])
        self.queries = []

    def find_one(self, query, *a, **k):
        self.queries.append(query)
        for d in self.docs:
            if _matches(d, query):
                return _async_val(d)
        return _async_val(None)

    def find(self, query, *a, **k):
        self.queries.append(query)
        return FakeCursor([d for d in self.docs if _matches(d, query)])

    def aggregate(self, pipeline, *a, **k):
        self.queries.append(pipeline)
        docs = self.docs
        for stage in pipeline:
            if "$match" in stage:
                docs = [d for d in docs if _matches(d, stage["$match"])]
        return FakeCursor(docs)

    def count_documents(self, query, *a, **k):
        self.queries.append(query)
        return _async_val(sum(1 for d in self.docs if _matches(d, query)))

    def update_one(self, *a, **k):
        return _async_val(SimpleNamespace(matched_count=1, modified_count=1))

    def update_many(self, *a, **k):
        return _async_val(SimpleNamespace(matched_count=0, modified_count=0))

    def delete_one(self, *a, **k):
        return _async_val(SimpleNamespace(deleted_count=1))

    def insert_one(self, *a, **k):
        return _async_val(SimpleNamespace(inserted_id="x"))


def _async_val(v):
    async def coro():
        return v
    return coro()


def _plan(plan_id="p-ie1", firm="IE1", customer="c1"):
    return {
        "id": plan_id, "customer_id": customer, "customer_name": "C",
        "total_amount": 12000.0, "installment_amount": 1000.0,
        "frequency": "monthly", "due_day": 5,
        "start_date": "2026-01-05", "created_by": "owner",
        "remaining_amount": 12000.0, "firm_id": firm, "version": 1,
    }


def _install_db(monkeypatch, plans, payments=None, schedules=None, customers=None):
    colls = SimpleNamespace(
        installment_plans=FakeCollection(plans),
        installment_payments=FakeCollection(payments or []),
        installment_schedules=FakeCollection(schedules or []),
        customers=FakeCollection(customers or []),
        customer_debits=FakeCollection([]),
        payment_reminders=FakeCollection([]),
    )
    monkeypatch.setattr(installments.database, "db", colls, raising=False)
    return colls


def _no_audit(monkeypatch):
    calls = []

    async def fake_audit(**kwargs):
        calls.append(kwargs)
    monkeypatch.setattr(installments, "create_audit_log", fake_audit)
    return calls


def _no_ie1_only(monkeypatch, ids=None):
    async def fake_ids():
        return list(ids or [])
    monkeypatch.setattr(installments, "ie1_only_customer_ids", fake_ids)


# ---------------------------------------------------------------------------
# Reads: NJ cannot see IE1 plans
# ---------------------------------------------------------------------------

def test_nj_get_plan_by_id_is_404_for_ie1_plan(monkeypatch):
    colls = _install_db(monkeypatch, [_plan()])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.get_installment_plan("p-ie1", _Req(), firm_id="NJ", _=ADMIN))
    assert denied.value.status_code == 404
    assert NJ_SCOPE in colls.installment_plans.queries[0]["$and"]


def test_ie1_token_get_plan_owner_wide(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    got = asyncio.run(installments.get_installment_plan("p-ie1", _ie1_request(), firm_id="IE1", _=ADMIN))
    assert got.id == "p-ie1"


def test_ie1_plan_visible_to_ie1_and_nj_plan_visible_to_nj(monkeypatch):
    _install_db(monkeypatch, [_plan(plan_id="p-nj", firm="NJ")])
    got = asyncio.run(installments.get_installment_plan("p-nj", _Req(), firm_id="NJ", _=ADMIN))
    assert got.id == "p-nj"


def test_nj_query_param_ie1_without_token_is_403(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.get_installment_plan("p-ie1", _Req(), firm_id="IE1", _=ADMIN))
    assert denied.value.status_code == 403


def test_legacy_plan_without_firm_still_visible_in_nj(monkeypatch):
    legacy = _plan(plan_id="p-legacy")
    del legacy["firm_id"]
    _install_db(monkeypatch, [legacy])
    got = asyncio.run(installments.get_installment_plan("p-legacy", _Req(), firm_id="NJ", _=ADMIN))
    assert got.id == "p-legacy"


def test_nj_schedule_read_is_404_for_ie1_plan(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.get_installment_schedule("p-ie1", _Req(), firm_id="NJ", _=ADMIN))
    assert denied.value.status_code == 404


def test_ie1_schedule_read_with_token_works(monkeypatch):
    sched = {
        "id": "s1", "plan_id": "p-ie1", "customer_id": "c1",
        "installment_number": 1, "due_date": "2099-01-05",
        "due_amount": 1000.0, "status": "pending",
    }
    _install_db(monkeypatch, [_plan()], schedules=[sched])
    got = asyncio.run(installments.get_installment_schedule("p-ie1", _ie1_request(), firm_id="IE1", _=ADMIN))
    assert len(got) == 1 and got[0].id == "s1"


def test_nj_customer_plans_query_is_firm_scoped(monkeypatch):
    colls = _install_db(monkeypatch, [_plan(), _plan(plan_id="p-nj", firm="NJ")])
    got = asyncio.run(installments.get_customer_installment_plans("c1", _Req(), firm_id="NJ", _=ADMIN))
    match = colls.installment_plans.queries[0][0]["$match"]
    assert NJ_SCOPE in match["$and"]
    assert [p.id for p in got] == ["p-nj"]


def test_ie1_customer_plans_owner_wide(monkeypatch):
    _install_db(monkeypatch, [_plan(), _plan(plan_id="p-nj", firm="NJ")])
    got = asyncio.run(installments.get_customer_installment_plans("c1", _ie1_request(), firm_id="IE1", _=ADMIN))
    assert {p.id for p in got} == {"p-ie1", "p-nj"}


def test_nj_payments_read_is_404_for_ie1_plan(monkeypatch):
    _install_db(monkeypatch, [_plan()], payments=[{
        "id": "pay1", "plan_id": "p-ie1", "customer_id": "c1",
        "amount": 1000.0, "payment_date": "2026-02-05",
    }])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.get_installment_payments("p-ie1", _Req(), firm_id="NJ", _=ADMIN))
    assert denied.value.status_code == 404


def test_ie1_payments_read_with_token_works(monkeypatch):
    _install_db(monkeypatch, [_plan()], payments=[{
        "id": "pay1", "plan_id": "p-ie1", "customer_id": "c1",
        "amount": 1000.0, "payment_date": "2026-02-05", "created_by": "owner",
    }])
    got = asyncio.run(installments.get_installment_payments("p-ie1", _ie1_request(), firm_id="IE1", _=ADMIN))
    assert got and got[0].id == "pay1"


# ---------------------------------------------------------------------------
# Mutations: NJ cannot edit/delete/pay an IE1 plan by id
# ---------------------------------------------------------------------------

def test_nj_update_ie1_plan_is_404(monkeypatch):
    colls = _install_db(monkeypatch, [_plan()])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.update_installment_plan(
            "p-ie1", InstallmentPlanUpdate(is_active=False), _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_nj_delete_ie1_plan_is_404(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.delete_installment_plan("p-ie1", _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_nj_record_payment_into_ie1_plan_is_404(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    payment = InstallmentPaymentCreate(plan_id="p-ie1", amount=1000.0, payment_date="2026-02-05")
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.record_installment_payment(_Req(), payment, current_user=ADMIN))
    assert denied.value.status_code == 404


def test_nj_update_payment_on_ie1_plan_is_404(monkeypatch):
    _install_db(monkeypatch, [_plan()], payments=[{
        "id": "pay1", "plan_id": "p-ie1", "customer_id": "c1",
        "amount": 1000.0, "payment_date": "2026-02-05",
    }])
    upd = InstallmentPaymentCreate(plan_id="p-ie1", amount=900.0, payment_date="2026-02-05")
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.update_installment_payment("pay1", upd, _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_nj_delete_payment_on_ie1_plan_is_404(monkeypatch):
    _install_db(monkeypatch, [_plan()], payments=[{
        "id": "pay1", "plan_id": "p-ie1", "customer_id": "c1",
        "amount": 1000.0, "payment_date": "2026-02-05",
    }])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.delete_installment_payment("pay1", _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_nj_delete_schedule_of_ie1_plan_is_404(monkeypatch):
    _install_db(monkeypatch, [_plan()], schedules=[{
        "id": "s1", "plan_id": "p-ie1", "customer_id": "c1",
        "installment_number": 1, "due_date": "2099-01-05",
        "due_amount": 1000.0, "status": "pending",
    }])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.delete_installment_schedule("s1", _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_ie1_delete_plan_with_token_works_and_audit_tagged(monkeypatch):
    _install_db(monkeypatch, [_plan()])
    audits = _no_audit(monkeypatch)
    out = asyncio.run(installments.delete_installment_plan("p-ie1", _ie1_request(), firm_id="IE1", current_user=ADMIN))
    assert out["message"]
    assert audits and audits[0]["firm_id"] == "IE1"


def test_nj_delete_nj_plan_audit_tagged_nj(monkeypatch):
    _install_db(monkeypatch, [_plan(plan_id="p-nj", firm="NJ")])
    audits = _no_audit(monkeypatch)
    asyncio.run(installments.delete_installment_plan("p-nj", _Req(), firm_id="NJ", current_user=ADMIN))
    assert audits and audits[0]["firm_id"] == "NJ"


# ---------------------------------------------------------------------------
# Create: firm verified, IE1-only customers hidden from NJ
# ---------------------------------------------------------------------------

def _create_payload(firm=None):
    return InstallmentPlanCreate(
        customer_id="c1", total_amount=6000.0, installment_amount=1000.0,
        frequency="monthly", due_day=5, start_date="2026-01-05",
        end_date="2026-06-05", firm_id=firm,
    )


def test_create_ie1_plan_without_token_is_403(monkeypatch):
    _install_db(monkeypatch, [], customers=[{"id": "c1", "name": "C", "deleted_at": None}])
    _no_ie1_only(monkeypatch)
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.create_installment_plan(
            _create_payload(firm="IE1"), _Req(), firm_id=None, current_user=ADMIN))
    assert denied.value.status_code == 403


def test_create_query_firm_ie1_without_token_is_403(monkeypatch):
    _install_db(monkeypatch, [], customers=[{"id": "c1", "name": "C", "deleted_at": None}])
    _no_ie1_only(monkeypatch)
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.create_installment_plan(
            _create_payload(), _Req(), firm_id="IE1", current_user=ADMIN))
    assert denied.value.status_code == 403


def test_create_for_ie1_only_customer_in_nj_is_404(monkeypatch):
    _install_db(monkeypatch, [], customers=[{"id": "c1", "name": "C", "deleted_at": None}])
    _no_ie1_only(monkeypatch, ids=["c1"])
    with pytest.raises(HTTPException) as denied:
        asyncio.run(installments.create_installment_plan(
            _create_payload(), _Req(), firm_id="NJ", current_user=ADMIN))
    assert denied.value.status_code == 404


def test_create_ie1_with_token_stores_ie1_and_tags_audit(monkeypatch):
    colls = _install_db(monkeypatch, [], customers=[{"id": "c1", "name": "C", "deleted_at": None}])
    _no_ie1_only(monkeypatch, ids=["c1"])  # IE1 view is not blocked by the guard
    audits = _no_audit(monkeypatch)

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def with_transaction(self, fn, *a, **k):
            return await fn(self)

    class FakeClient:
        def start_session(self):
            return _async_val(FakeSession())

    monkeypatch.setattr(installments.database, "get_mongo_client", lambda: FakeClient())

    async def insert_one(doc, session=None):
        colls.installment_plans.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["id"])

    async def insert_many(docs, session=None):
        colls.installment_schedules.docs.extend(docs)
        return SimpleNamespace(inserted_ids=[d["id"] for d in docs])

    colls.installment_plans.insert_one = insert_one
    colls.installment_schedules.insert_many = insert_many

    got = asyncio.run(installments.create_installment_plan(
        _create_payload(), _ie1_request(), firm_id="IE1", current_user=ADMIN))
    assert got.firm_id == "IE1"
    assert audits and audits[0]["firm_id"] == "IE1"


def test_create_nj_defaults_firm_and_tags_audit(monkeypatch):
    colls = _install_db(monkeypatch, [], customers=[{"id": "c1", "name": "C", "deleted_at": None}])
    _no_ie1_only(monkeypatch)
    audits = _no_audit(monkeypatch)

    class FakeSession:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def with_transaction(self, fn, *a, **k):
            return await fn(self)

    class FakeClient:
        def start_session(self):
            return _async_val(FakeSession())

    monkeypatch.setattr(installments.database, "get_mongo_client", lambda: FakeClient())

    async def insert_one(doc, session=None):
        colls.installment_plans.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["id"])

    async def insert_many(docs, session=None):
        colls.installment_schedules.docs.extend(docs)
        return SimpleNamespace(inserted_ids=[d["id"] for d in docs])

    colls.installment_plans.insert_one = insert_one
    colls.installment_schedules.insert_many = insert_many

    got = asyncio.run(installments.create_installment_plan(
        _create_payload(), _Req(), firm_id="NJ", current_user=ADMIN))
    assert got.firm_id == "NJ"
    assert audits and audits[0]["firm_id"] == "NJ"


# ---------------------------------------------------------------------------
# Customers list has_pending arm (customers.py) is firm-scoped too
# ---------------------------------------------------------------------------

def test_customers_has_pending_uses_firm_scope():
    from pathlib import Path
    from app.routers import customers as customers_router
    src = Path(customers_router.__file__).read_text()
    block = src.split("if has_pending:")[1].split("pending_filter =")[0]
    assert block.count("firm_scope_filter(firm_id)") == 2, (
        "Both installment_plans and customer_debits pending scans must be firm-scoped"
    )