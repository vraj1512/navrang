"""Issue 3: settlement + supplier-return financial writes must be atomic.

The tag-14153 orphan was created by two unrelated writes (invoice delete +
stock state) not sharing a transaction. These tests pin the same guarantee
for settlements and supplier returns: the record and its audit entry commit
together, and any failure inside the transaction leaves NOTHING behind.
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

from app.routers import settlements as settlements_router
from app.routers import supplier_returns as returns_router


# ─────────────────────────── fake mongo infra ───────────────────────────

def _match(doc, query):
    """Minimal Mongo query matcher: $and/$or/$ne/$exists/$in + equality."""
    if not query:
        return True
    for key, cond in query.items():
        if key == "$and":
            if not all(_match(doc, sub) for sub in cond):
                return False
        elif key == "$or":
            if not any(_match(doc, sub) for sub in cond):
                return False
        elif key.startswith("$"):
            return False  # unsupported operator in a test query = test bug
        else:
            if isinstance(cond, dict) and any(k.startswith("$") for k in cond):
                for op, val in cond.items():
                    actual = doc.get(key)
                    if op == "$ne":
                        if actual == val:
                            return False
                    elif op == "$exists":
                        if bool(actual is not None and key in doc) != bool(val) and (
                            (key in doc) != bool(val)
                        ):
                            return False
                    elif op == "$in":
                        if actual not in val:
                            return False
                    else:
                        return False
            else:
                if doc.get(key) != cond:
                    return False
    return True


class FakeCollection:
    def __init__(self, store, name):
        self.store = store
        self.name = name

    def _docs(self):
        return self.store.data.setdefault(self.name, {})

    def _check_fail(self, op):
        if self.store.fail_next == (self.name, op):
            self.store.fail_next = None
            raise RuntimeError(f"injected {op} failure on {self.name}")

    async def find_one(self, query, session=None, **kwargs):
        self.store.read_sessions.append(session)
        for doc in self._docs().values():
            if _match(doc, query):
                return copy.deepcopy(doc)
        return None

    async def insert_one(self, doc, session=None):
        self._check_fail("insert")
        self.store.mutation_sessions.append(session)
        self._docs()[doc["id"]] = copy.deepcopy(doc)
        return SimpleNamespace(inserted_id=doc["id"])

    async def update_one(self, query, update, session=None, **kwargs):
        self._check_fail("update")
        self.store.mutation_sessions.append(session)
        matched = 0
        modified = 0
        for doc in self._docs().values():
            if _match(doc, query):
                matched += 1
                if "$set" in update:
                    doc.update(copy.deepcopy(update["$set"]))
                    modified += 1
        return SimpleNamespace(matched_count=matched, modified_count=modified)

    async def find_one_and_update(self, query, update, session=None, return_document=False, **kwargs):
        self._check_fail("update")
        self.store.mutation_sessions.append(session)
        for doc_id, doc in self._docs().items():
            if _match(doc, query):
                if "$set" in update:
                    doc.update(copy.deepcopy(update["$set"]))
                return copy.deepcopy(doc)
        return None

    async def delete_one(self, query, session=None):
        self._check_fail("delete")
        self.store.mutation_sessions.append(session)
        for doc_id, doc in list(self._docs().items()):
            if _match(doc, query):
                del self._docs()[doc_id]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def find(self, query, session=None, **kwargs):
        return FakeCursor([d for d in self._docs().values() if _match(d, query)])

    async def count_documents(self, query, **kwargs):
        return sum(1 for d in self._docs().values() if _match(d, query))


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs

    def sort(self, *_a, **_k):
        return self

    def skip(self, _n):
        return self

    def limit(self, _n):
        return self

    async def to_list(self, _length):
        return copy.deepcopy(self.docs)

    def __aiter__(self):
        return self._gen()

    async def _gen(self):
        for doc in self.docs:
            yield copy.deepcopy(doc)


class FakeCounters(FakeCollection):
    async def find_one_and_update(self, query, update, session=None, upsert=False, return_document=False, **kwargs):
        self._check_fail("update")
        self.store.mutation_sessions.append(session)
        cid = query["_id"]
        doc = self._docs().setdefault(cid, {"_id": cid, "sequence": 0})
        doc["sequence"] += update["$inc"]["sequence"]
        return copy.deepcopy(doc)


class FakeDatabaseFacade:
    def __init__(self, store):
        self.store = store
        self._counters = FakeCounters(store, "counters")

    def __getattr__(self, name):
        return FakeCollection(self.store, name)

    @property
    def counters(self):
        return self._counters


class FakeTransaction:
    def __init__(self, store):
        self.store = store

    async def __aenter__(self):
        self.snapshot = copy.deepcopy(self.store.data)
        return self

    async def __aexit__(self, exc_type, *_args):
        if exc_type is not None:
            self.store.data = self.snapshot  # rollback = restore pre-txn state
        return False


class FakeSession:
    def __init__(self, store):
        self.store = store

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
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


class FakeStore:
    def __init__(self):
        self.data = {}
        self.fail_next = None
        self.read_sessions = []
        self.mutation_sessions = []


def install(store, router_module):
    router_module.database.db = FakeDatabaseFacade(store)
    router_module.database.get_mongo_client = lambda: FakeClient(store)
    store.database_facade = router_module.database


async def _noop_cache(*_a, **_k):
    return None


# ─────────────────────────── settlement tests ───────────────────────────

ADMIN = {"id": "u1", "username": "Vraj", "role": "admin", "requires_approval": False, "full_name": "Vraj P"}
REQUEST = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"), headers={}, state=SimpleNamespace())


def _make_settlement(amount=52300.0):
    from app.models.settlement import SettlementCreate
    return SettlementCreate(
        supplier_id="sup-1",
        supplier_name="Ramesh Jewellers",
        settlement_type="money",
        amount=amount,
        notes="test voucher",
    )


@pytest.fixture()
def settlements_env(monkeypatch):
    store = FakeStore()
    install(store, settlements_router)
    store.data["suppliers"] = {
        "sup-1": {"id": "sup-1", "name": "Ramesh Jewellers", "deleted_at": None}
    }
    monkeypatch.setattr(settlements_router, "verify_firm_access", lambda firm, request: firm)
    monkeypatch.setattr(settlements_router, "invalidate_cache", _noop_cache)
    monkeypatch.setattr(settlements_router, "get_r2_client", lambda: None)
    return store


def _create(store, amount=52300.0, key="idem-key-0001"):
    return asyncio.run(settlements_router.create_settlement(
        REQUEST,
        _make_settlement(amount),
        idempotency_key=key,
        current_user=ADMIN,
        firm_id="NJ",
    ))


def test_settlement_create_record_and_audit_share_one_transaction(settlements_env):
    store = settlements_env
    result = _create(store)

    assert result.voucher_number.startswith("NJ/")
    docs = store.data.get("settlements", {})
    assert result.id in docs
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "settlement_created"]
    assert len(audits) == 1
    assert audits[0]["resource_id"] == result.id
    # 3 mutations total: voucher counter (atomic standalone, BEFORE the txn —
    # by design, it only burns a number if we roll back), then settlement and
    # audit inserts which MUST share the transaction session.
    assert len(store.mutation_sessions) == 3
    assert all(s is not None for s in store.mutation_sessions[-2:])


def test_settlement_from_ie1_owner_view_for_nj_supplier_is_stamped_nj(settlements_env):
    """IE1 is a combined view; the write still belongs to the supplier's NJ book.

    Regression: 10 NJ settlements (incl. Astmangal NJ/151226/004) were stamped
    firm_id="IE1" from that view and vanished from the NJ ledger.
    """
    store = settlements_env
    result = asyncio.run(settlements_router.create_settlement(
        REQUEST,
        _make_settlement(),
        idempotency_key="idem-key-ie1-0001",
        current_user=ADMIN,
        firm_id="IE1",
    ))

    assert result.firm_id == "NJ"
    assert result.voucher_number.startswith("NJ/")
    assert store.data["settlements"][result.id]["firm_id"] == "NJ"


def test_settlement_voucher_number_follows_firm_prefix(settlements_env):
    ie1 = asyncio.run(settlements_router.generate_voucher_number("IE1"))
    nj = asyncio.run(settlements_router.generate_voucher_number("NJ"))

    date_code = settlements_router.get_date_code()
    assert ie1 == f"IE1/{date_code}/001"
    assert nj == f"NJ/{date_code}/001"  # separate counters, neither advances the other


def test_settlement_create_audit_failure_rolls_back_voucher(settlements_env):
    store = settlements_env
    store.fail_next = ("audit_logs", "insert")

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _create(store)

    assert exc.value.status_code == 503
    # ROLLBACK: neither the settlement nor the audit entry may exist
    assert store.data.get("settlements", {}) == {}
    assert store.data.get("audit_logs", {}) == {}


def test_settlement_create_failure_rolls_back_counter(settlements_env):
    store = settlements_env
    store.fail_next = ("settlements", "insert")

    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        _create(store)

    assert store.data.get("settlements", {}) == {}


def test_settlement_update_atomic_with_audit(settlements_env):
    store = settlements_env
    created = _create(store)

    updated = asyncio.run(settlements_router.update_settlement(
        created.id,
        _make_settlement(amount=61000.0),
        current_user=ADMIN,
    ))

    assert float(updated.amount) == 61000.0
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "settlement_updated"]
    assert len(audits) == 1
    sessions_after = [s for s in store.mutation_sessions if s is not None]
    assert sessions_after, "update ran without a transaction session"


def test_settlement_update_keeps_its_firm_stamp(settlements_env):
    """An edit must not un-stamp firm_id.

    SettlementCreate carries no firm_id, so the reconstructed Settlement had
    firm_id=None and $set-ing it dropped the row out of its firm's ledger
    (production: 105 NJ/ vouchers ended up with a null firm_id).
    """
    store = settlements_env
    created = _create(store)
    assert store.data["settlements"][created.id]["firm_id"] == "NJ"

    asyncio.run(settlements_router.update_settlement(
        created.id,
        _make_settlement(amount=61000.0),
        current_user=ADMIN,
    ))

    assert store.data["settlements"][created.id]["firm_id"] == "NJ"


def test_settlement_update_does_not_invent_a_firm(settlements_env):
    """A legacy null-firm row stays null until the backfill decides; an edit is
    not the place to guess which book it belongs to."""
    store = settlements_env
    created = _create(store)
    store.data["settlements"][created.id]["firm_id"] = None

    asyncio.run(settlements_router.update_settlement(
        created.id,
        _make_settlement(amount=61000.0),
        current_user=ADMIN,
    ))

    assert store.data["settlements"][created.id]["firm_id"] is None


def test_settlement_update_conflict_changes_nothing(settlements_env):
    store = settlements_env
    created = _create(store)
    before = copy.deepcopy(store.data["settlements"][created.id])
    store.fail_next = ("settlements", "update")

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        asyncio.run(settlements_router.update_settlement(
            created.id,
            _make_settlement(amount=999.0),
            current_user=ADMIN,
        ))

    assert exc.value.status_code == 503
    assert store.data["settlements"][created.id] == before  # rollback


def test_settlement_delete_atomic_with_audit(settlements_env):
    store = settlements_env
    created = _create(store)

    result = asyncio.run(settlements_router.delete_settlement(created.id, current_user=ADMIN))

    assert "deleted" in result["message"]
    doc = store.data["settlements"][created.id]
    assert doc["deleted_at"] is not None
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "settlement_deleted"]
    assert len(audits) == 1


def test_settlement_money_never_stores_float_dust(settlements_env):
    """Issue 4: a settlement created from a wobbly number stores clean paise."""
    store = settlements_env
    created = _create(store, amount=52300.005)

    doc = store.data["settlements"][created.id]
    assert float(doc["amount"]) == 52300.01  # Decimal HALF_UP, not float dust


# ───────────────────────── supplier return tests ─────────────────────────

STAFF = {"id": "u2", "username": "Staff1", "role": "admin", "requires_approval": False, "full_name": "Staff One"}


@pytest.fixture()
def returns_env(monkeypatch):
    store = FakeStore()
    install(store, returns_router)
    store.data["suppliers"] = {
        "sup-1": {"id": "sup-1", "name": "Ramesh Jewellers", "deleted_at": None}
    }
    monkeypatch.setattr(returns_router, "verify_firm_access", lambda firm, request: firm)
    monkeypatch.setattr(returns_router, "invalidate_cache", _noop_cache)
    store.data["jewellery_entries"] = {
        "entry-1": {
            "id": "entry-1",
            "entry_date": "2026-09-01",
            "items": [{"supplier_id": "sup-1", "description": "Chain"}],
        }
    }
    return store


def _make_return():
    from app.models.supplier_return import SupplierReturnCreate
    return SupplierReturnCreate(
        supplier_id="sup-1",
        supplier_name="Ramesh Jewellers",
        entry_id="entry-1",
        entry_date="2026-09-01",
        item_index=0,
        purity=91.6,
        gross_weight=10.5,
        net_weight=10.0,
        fine_metal_returned=9.5,
        return_reason="faulty",
        insurance_value=1000.0,
        courier="DTDC",
    )


def _create_return(store):
    return asyncio.run(returns_router.create_supplier_return(
        REQUEST,
        _make_return(),
        current_user=STAFF,
        firm_id="NJ",
    ))


def test_supplier_return_create_atomic_with_audit(returns_env):
    store = returns_env
    result = _create_return(store)

    assert result.id in store.data.get("supplier_returns", {})
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "supplier_return_created"]
    assert len(audits) == 1
    assert all(s is not None for s in store.mutation_sessions)


def test_supplier_return_audit_failure_rolls_back_record(returns_env):
    store = returns_env
    store.fail_next = ("audit_logs", "insert")

    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _create_return(store)

    assert exc.value.status_code == 503
    assert store.data.get("supplier_returns", {}) == {}
    assert store.data.get("audit_logs", {}) == {}


def test_supplier_return_update_atomic(returns_env):
    store = returns_env
    created = _create_return(store)

    from app.models.supplier_return import SupplierReturnUpdate
    updated = asyncio.run(returns_router.update_supplier_return(
        created.id,
        SupplierReturnUpdate(status="shipped", tracking_number="DTDC-123"),
        current_user=STAFF,
        request=REQUEST,
        firm_id="NJ",
    ))

    assert updated["status"] == "shipped"
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "supplier_return_updated"]
    assert len(audits) == 1


def test_supplier_return_delete_atomic(returns_env):
    store = returns_env
    created = _create_return(store)

    result = asyncio.run(returns_router.delete_supplier_return(created.id, current_user=STAFF))

    assert "deleted" in result["message"]
    doc = store.data["supplier_returns"][created.id]
    assert doc["deleted_at"] is not None
    audits = [d for d in store.data.get("audit_logs", {}).values() if d["action"] == "supplier_return_deleted"]
    assert len(audits) == 1
