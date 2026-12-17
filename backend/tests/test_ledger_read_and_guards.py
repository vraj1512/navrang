"""Supplier Ledger 2.0 — read shape, date guards and access control.

These cover the pieces the first backend test file did not: what the ledger
GET actually puts on the wire, what the settlement date endpoint does with a
locked or concurrently-edited record, and who is allowed to call the new write
endpoints at all.
"""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException


# ── stubs ────────────────────────────────────────────────────────────────────

class _Cursor:
    def __init__(self, rows):
        self._rows = rows

    def sort(self, *_args, **_kwargs):
        return self

    async def to_list(self, *args, **kwargs):
        return [dict(r) for r in self._rows]


def _query_id(query):
    """Pull the id out of a filter, including Mongo's `$and: [{...}, {id: ...}]`."""
    if not isinstance(query, dict):
        return None
    if query.get("id"):
        return query["id"]
    for clause in query.get("$and") or []:
        found = _query_id(clause)
        if found:
            return found
    return None


class FakeCollection:
    def __init__(self, rows):
        self.rows = rows
        self.writes = []

    def find(self, query=None, projection=None):
        return _Cursor(self.rows)

    async def find_one(self, query):
        wanted = _query_id(query)
        for row in self.rows:
            if row.get("id") == wanted:
                return dict(row)
        return None

    async def find_one_and_update(self, query, update, return_document=None):
        self.writes.append((query, update))
        for row in self.rows:
            if row.get("id") != query.get("id"):
                continue
            for key, expected in query.items():
                if key in ("id", "$or"):
                    continue
                if row.get(key) != expected:
                    return None
            for key, value in update.get("$set", {}).items():
                row[key] = value
            for key, amount in update.get("$inc", {}).items():
                row[key] = row.get(key, 0) + amount
            return dict(row)
        return None


class FakeDB:
    def __init__(self, collections):
        self._collections = collections

    def __getitem__(self, name):
        return self._collections.setdefault(name, FakeCollection([]))

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return self.__getitem__(name)


def _collection(rows):
    return FakeCollection(rows)


# ── V5: the ledger GET must carry display_order ──────────────────────────────

@pytest.fixture
def ledger_get(monkeypatch):
    from app.routers import ledger as router_module
    from app import database

    collections = {
        "suppliers": _collection(
            [{"id": "sup-1", "name": "Mehta Gold Traders", "contact": "98250 44117"}]
        ),
        "jewellery_entries": _collection(
            [
                {
                    "id": "entry-1",
                    "entry_date": "2026-10-18",
                    "status": "approved",
                    "display_order": 7,
                    "items": [
                        {
                            "supplier_id": "sup-1",
                            "fine_payable": 10.5,
                            "extra_charges": 100,
                        }
                    ],
                }
            ]
        ),
        "settlements": _collection(
            [
                {
                    "id": "set-1",
                    "supplier_id": "sup-1",
                    "settlement_date": "2026-10-17",
                    "settlement_type": "fine_metal",
                    "amount": 5.0,
                    "firm_id": "IE1",
                    "deleted_at": None,
                    "display_order": 3,
                }
            ]
        ),
        "supplier_returns": _collection(
            [
                {
                    "id": "ret-1",
                    "supplier_id": "sup-1",
                    "return_date": "2026-10-16",
                    "fine_metal_returned": 1.5,
                    "deleted_at": None,
                    "display_order": 1,
                }
            ]
        ),
    }

    monkeypatch.setattr(database, "db", FakeDB(collections))
    monkeypatch.setattr(router_module, "verify_firm_access", lambda firm, request: "NJ")

    async def no_cache(*_a, **_k):
        return None

    async def no_store(*_a, **_k):
        return None

    async def no_audit(**_k):
        return None

    monkeypatch.setattr(router_module, "get_cached", no_cache)
    monkeypatch.setattr(router_module, "set_cached", no_store)
    monkeypatch.setattr(router_module, "create_audit_log", no_audit)

    return router_module


def test_ledger_get_returns_display_order_on_every_row(ledger_get):
    result = asyncio.run(
        ledger_get.get_supplier_ledger(
            "sup-1",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )

    assert result["entries"][0]["display_order"] == 7
    assert result["settlements"][0]["display_order"] == 3
    assert result["returns"][0]["display_order"] == 1


def test_every_row_reports_its_firm(ledger_get):
    """IE1 is an owner-wide READ. Mutations stay firm-locked, so the UI needs to
    know which firm owns each row or it offers actions that can only 404."""
    result = asyncio.run(
        ledger_get.get_supplier_ledger(
            "sup-1",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )
    # legacy rows with no firm_id belong to NJ
    assert result["entries"][0]["firm_id"] == "NJ"
    assert result["returns"][0]["firm_id"] == "NJ"
    # a labelled row keeps its label
    assert result["settlements"][0]["firm_id"] == "IE1"


def test_ledger_get_still_computes_the_balance(ledger_get):
    result = asyncio.run(
        ledger_get.get_supplier_ledger(
            "sup-1",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )
    # 10.5 entered, 5.0 paid as metal, 1.5 returned
    assert result["total_fine_pending"] == pytest.approx(4.0, abs=1e-9)
    assert result["total_cash_pending"] == pytest.approx(100.0, abs=1e-9)


def test_a_row_without_display_order_reads_as_none(ledger_get, monkeypatch):
    from app import database

    database.db.settlements.rows[0].pop("display_order", None)
    result = asyncio.run(
        ledger_get.get_supplier_ledger(
            "sup-1",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )
    assert result["settlements"][0]["display_order"] is None


# ── V6: settlement date endpoint guards ─────────────────────────────────────

@pytest.fixture
def settlements_router(monkeypatch):
    from app.routers import settlements as router_module
    from app import database

    db = FakeDB(
        {
            "settlements": _collection(
                [
                    {
                        "id": "set-1",
                        "supplier_id": "sup-1",
                        "firm_id": "NJ",
                        "settlement_date": "2026-10-02T15:30:00+05:30",
                        "is_locked": False,
                        "version": 1,
                    }
                ]
            )
        }
    )
    monkeypatch.setattr(database, "db", db)

    calls = {"invalidated": [], "audited": []}

    async def fake_invalidate(key):
        calls["invalidated"].append(key)

    async def fake_audit(**kwargs):
        calls["audited"].append(kwargs)

    monkeypatch.setattr(router_module, "invalidate_cache", fake_invalidate)
    monkeypatch.setattr(router_module, "create_audit_log", fake_audit)

    return SimpleNamespace(module=router_module, db=db, calls=calls)


def _set_date(router, settlement_id, iso, user=None):
    payload = router.SettlementDateUpdate(date=iso)
    return asyncio.run(
        router.update_settlement_date(
            settlement_id,
            payload,
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            current_user=user or {"role": "admin", "username": "tester"},
            _=None,
        )
    )


def test_date_moves_a_settlement(settlements_router):
    r = settlements_router
    result = _set_date(r.module, "set-1", "2026-10-09")

    assert result["changed"] is True
    assert result["settlement_date"] == "2026-10-09T15:30:00+05:30"
    assert result["previous_date"] == "2026-10-02T15:30:00+05:30"
    assert r.db.settlements.rows[0]["settlement_date"] == "2026-10-09T15:30:00+05:30"
    assert r.db.settlements.rows[0]["version"] == 2


def test_saving_the_same_date_is_a_no_op(settlements_router):
    r = settlements_router
    result = _set_date(r.module, "set-1", "2026-10-02")
    assert result["changed"] is False
    assert r.db.settlements.writes == []
    assert r.calls["audited"] == []


def test_a_locked_settlement_cannot_be_moved(settlements_router):
    r = settlements_router
    r.db.settlements.rows[0]["is_locked"] = True
    with pytest.raises(HTTPException) as exc:
        _set_date(r.module, "set-1", "2026-10-09")
    assert exc.value.status_code == 403
    assert "locked" in exc.value.detail.lower()
    assert r.db.settlements.writes == []


def test_a_concurrent_edit_is_reported_not_overwritten(settlements_router, monkeypatch):
    r = settlements_router

    async def always_lose(query, update, return_document=None):
        return None

    monkeypatch.setattr(r.db.settlements, "find_one_and_update", always_lose)
    with pytest.raises(HTTPException) as exc:
        _set_date(r.module, "set-1", "2026-10-09")
    assert exc.value.status_code == 409


def test_a_missing_settlement_is_404(settlements_router):
    r = settlements_router
    with pytest.raises(HTTPException) as exc:
        _set_date(r.module, "nope", "2026-10-09")
    assert exc.value.status_code == 404


def test_moving_a_date_invalidates_the_ledger_cache(settlements_router):
    r = settlements_router
    _set_date(r.module, "set-1", "2026-10-09")
    assert any("ledger:supplier:sup-1" in key for key in r.calls["invalidated"])
    assert "ledger:*" in r.calls["invalidated"]


def test_moving_a_date_is_audit_logged_with_both_values(settlements_router):
    r = settlements_router
    _set_date(r.module, "set-1", "2026-10-09")
    entry = r.calls["audited"][0]
    assert entry["action"] == "settlement_date_corrected"
    assert entry["details"]["old_date"] == "2026-10-02T15:30:00+05:30"
    assert entry["details"]["new_date"] == "2026-10-09T15:30:00+05:30"


# ── V7: who may call the new write endpoints ───────────────────────────────

def _role_dependency():
    from app.dependencies import require_role
    from app.models.user import UserRole

    return require_role([UserRole.ADMIN])


@pytest.mark.parametrize("role", ["staff", "manager", "karigar"])
def test_non_admin_is_refused(role):
    dep = _role_dependency()
    with pytest.raises(HTTPException) as exc:
        asyncio.run(dep(current_user={"role": role}, request=None))
    assert exc.value.status_code == 403


def test_admin_is_allowed():
    dep = _role_dependency()
    user = asyncio.run(dep(current_user={"role": "admin", "username": "owner"}, request=None))
    assert user["username"] == "owner"


def test_the_new_routes_are_registered_under_the_expected_paths():
    from app.routers.ledger import router as ledger_router
    from app.routers.settlements import router as settlements_router

    ledger_paths = {r.path for r in ledger_router.routes}
    settlement_paths = {r.path for r in settlements_router.routes}

    assert "/ledger/supplier/{supplier_id}/order" in ledger_paths
    assert "/settlements/{settlement_id}/date" in settlement_paths


# ── V11: a date fix must not rewrite the items ─────────────────────────────
#
# PUT /jewellery-entries/{id} rebuilds `items` from JewelleryEntryCreate, and
# JewelleryItem models only a subset of what is stored (item_type, box_number,
# melting_percent and per-item notes are unmodelled and the model is
# extra="ignore"). Correcting a date through PUT therefore deletes those
# fields. The date endpoint exists so that cannot happen.

ITEM_ON_DISK = {
    "supplier_id": "sup-1",
    "supplier_name": "Mehta Gold Traders",
    "purity": 92,
    "gross_weight": 10.0,
    "net_weight": 9.5,
    "wastage_percent": 4.0,
    "ghat_weight": 0.0,
    "fine_payable": 9.12,
    "extra_charges": 0,
    # The fields the item model does not know about:
    "item_type": "Chain",
    "box_number": "BX-114",
    "melting_percent": 91.5,
    "notes": "hallmarked",
}


@pytest.fixture
def jewellery_router(monkeypatch):
    from app.routers import jewellery as router_module
    from app import database

    db = FakeDB(
        {
            "jewellery_entries": _collection(
                [
                    {
                        "id": "entry-1",
                        "firm_id": "NJ",
                        "entry_date": "2026-10-01T10:00:00+05:30",
                        "status": "approved",
                        "created_at": "2026-10-01T10:00:00+05:30",
                        "updated_at": "2026-10-01T10:00:00+05:30",
                        "items": [dict(ITEM_ON_DISK)],
                    }
                ]
            )
        }
    )
    monkeypatch.setattr(database, "db", db)

    calls = {"invalidated": [], "audited": []}

    async def fake_invalidate(key):
        calls["invalidated"].append(key)

    async def fake_audit(**kwargs):
        calls["audited"].append(kwargs)

    monkeypatch.setattr(router_module, "invalidate_cache", fake_invalidate)
    monkeypatch.setattr(router_module, "create_audit_log", fake_audit)

    return SimpleNamespace(module=router_module, db=db, calls=calls)


def _set_entry_date(router, entry_id, iso):
    return asyncio.run(
        router.update_entry_date(
            entry_id,
            router.EntryDateUpdate(date=iso),
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            current_user={"role": "admin", "username": "tester"},
            _=None,
        )
    )


def test_entry_date_changes_the_day_and_nothing_else(jewellery_router):
    r = jewellery_router
    before = dict(r.db.jewellery_entries.rows[0]["items"][0])

    result = _set_entry_date(r.module, "entry-1", "2026-10-09")

    assert result["changed"] is True
    assert result["entry_date"] == "2026-10-09T10:00:00+05:30"
    assert r.db.jewellery_entries.rows[0]["items"][0] == before


def test_entry_date_preserves_fields_the_item_model_does_not_know(jewellery_router):
    r = jewellery_router
    _set_entry_date(r.module, "entry-1", "2026-10-09")

    item = r.db.jewellery_entries.rows[0]["items"][0]
    assert item["item_type"] == "Chain"
    assert item["box_number"] == "BX-114"
    assert item["melting_percent"] == 91.5
    assert item["notes"] == "hallmarked"


def test_entry_date_rejects_the_future(jewellery_router):
    r = jewellery_router
    with pytest.raises(HTTPException) as exc:
        _set_entry_date(r.module, "entry-1", "2999-01-01")
    assert exc.value.status_code == 400
    assert r.db.jewellery_entries.writes == []


@pytest.mark.parametrize("junk", ["", "nope", "2026-99-99"])
def test_entry_date_rejects_junk(jewellery_router, junk):
    """Short or malformed dates are refused before anything is written.

    A too-short string is rejected by the request model (FastAPI turns that into
    a 422 in production); a well-shaped but impossible date is rejected by the
    handler with 400. Either way the row must not move.
    """
    from pydantic import ValidationError

    r = jewellery_router
    with pytest.raises((HTTPException, ValidationError)):
        _set_entry_date(r.module, "entry-1", junk)
    assert r.db.jewellery_entries.writes == []
    assert r.db.jewellery_entries.rows[0]["entry_date"] == "2026-10-01T10:00:00+05:30"


def test_entry_date_same_day_is_a_no_op(jewellery_router):
    r = jewellery_router
    result = _set_entry_date(r.module, "entry-1", "2026-10-01")
    assert result["changed"] is False
    assert r.calls["audited"] == []


def test_entry_date_missing_entry_is_404(jewellery_router):
    r = jewellery_router
    with pytest.raises(HTTPException) as exc:
        _set_entry_date(r.module, "ghost", "2026-10-09")
    assert exc.value.status_code == 404


def test_entry_date_concurrent_edit_is_409(jewellery_router, monkeypatch):
    r = jewellery_router

    async def always_lose(query, update, return_document=None):
        return None

    monkeypatch.setattr(r.db.jewellery_entries, "find_one_and_update", always_lose)
    with pytest.raises(HTTPException) as exc:
        _set_entry_date(r.module, "entry-1", "2026-10-09")
    assert exc.value.status_code == 409


def test_entry_date_invalidates_every_affected_supplier(jewellery_router):
    r = jewellery_router
    _set_entry_date(r.module, "entry-1", "2026-10-09")
    assert "ledger:supplier:sup-1" in r.calls["invalidated"]
    assert "ledger:*" in r.calls["invalidated"]


def test_entry_date_is_registered(jewellery_router):
    paths = {route.path for route in jewellery_router.module.router.routes}
    assert "/jewellery-entries/{entry_id}/date" in paths


def test_the_page_uses_the_date_endpoint_not_a_full_put():
    """Source guard: a full PUT here would delete unmodelled item fields."""
    import pathlib

    # parents[2] assumes the repo layout backend/tests/x.py; inside the backend
    # image tests live at /app/tests and there is no frontend at all, so walk up
    # until the page is found and skip honestly when it cannot be.
    import pytest

    page = next(
        (root / "frontend/src/pages/LedgerViewV2.js"
         for root in pathlib.Path(__file__).resolve().parents
         if (root / "frontend/src/pages/LedgerViewV2.js").exists()),
        None,
    )
    if page is None:
        pytest.skip("frontend sources not present in this layout")
    source = page.read_text()
    start = source.index("const saveEntryDate")
    end = source.index("const saveSettlementDate")
    body = source[start:end]
    assert "/date" in body
    assert "apiClient.put" not in body


# ── V12: a full edit must not delete unmodelled item fields ────────────────

def test_entry_put_preserves_unmodelled_item_fields(jewellery_router):
    """Calls the real PUT handler, not a copy of its logic.

    Sends the twelve fields JewelleryEntryCreate knows about, changes one, and
    asserts the four fields it does not know about are still on the document.
    """
    from app.models.jewellery import JewelleryEntryCreate

    r = jewellery_router
    r.db._collections["suppliers"] = _collection(
        [{"id": "sup-1", "name": "Mehta Gold Traders"}]
    )

    payload = JewelleryEntryCreate(
        items=[
            {
                "supplier_id": "sup-1",
                "supplier_name": "Mehta Gold Traders",
                "purity": 92,
                "gross_weight": 10.0,
                "net_weight": 9.0,          # the edit
                "wastage_percent": 4.0,
                "ghat_weight": 0.0,
                "fine_payable": 8.64,
                "extra_charges": 0,
            }
        ],
        voucher_image="voucher.jpg",
        notes=None,
        entry_date="2026-10-01",
    )

    asyncio.run(
        r.module.update_jewellery_entry(
            "entry-1",
            payload,
            current_user={"role": "admin", "username": "tester"},
            request=None,
            firm_id="NJ",
        )
    )

    item = r.db.jewellery_entries.rows[0]["items"][0]
    # the edit landed
    assert item["net_weight"] == 9.0
    assert item["fine_payable"] == 8.64
    # and nothing unmodelled was destroyed
    assert item["item_type"] == "Chain"
    assert item["box_number"] == "BX-114"
    assert item["melting_percent"] == 91.5
    assert item["notes"] == "hallmarked"


def test_entry_put_preserves_the_firm_stamp(jewellery_router):
    """A PUT must never un-stamp firm_id.

    JewelleryEntryCreate carries no firm_id, so the reconstructed JewelleryEntry
    had firm_id=None and $set-ing it dropped an NJ entry out of the NJ ledger on
    its first edit (production: entries dated 2026-12-10 with null firm_id).
    """
    from app.models.jewellery import JewelleryEntryCreate

    r = jewellery_router
    r.db._collections["suppliers"] = _collection(
        [{"id": "sup-1", "name": "Mehta Gold Traders"}]
    )
    payload = JewelleryEntryCreate(
        items=[{
            "supplier_id": "sup-1",
            "supplier_name": "Mehta Gold Traders",
            "purity": 92,
            "gross_weight": 10.0,
            "net_weight": 9.0,
            "wastage_percent": 4.0,
            "ghat_weight": 0.0,
            "fine_payable": 8.64,
            "extra_charges": 0,
        }],
        voucher_image="voucher.jpg",
        notes=None,
        entry_date="2026-10-01",
    )

    asyncio.run(
        r.module.update_jewellery_entry(
            "entry-1",
            payload,
            current_user={"role": "admin", "username": "tester"},
            request=None,
            firm_id="NJ",
        )
    )

    assert r.db.jewellery_entries.rows[0]["firm_id"] == "NJ"


def test_entry_put_keeps_display_order_and_voucher_pages(jewellery_router):
    """The same wipe hits display_order and omitted voucher_images.

    display_order is owned by the ledger reorder PATCH and voucher_images by
    the attach-images flow; a full PUT from a client that carries neither must
    not blank them.
    """
    from app.config import Config
    from app.models.jewellery import JewelleryEntryCreate

    r = jewellery_router
    stored = r.db.jewellery_entries.rows[0]
    stored["display_order"] = 7
    stored["voucher_images"] = ["page1.jpg", "page2.jpg"]
    r.db._collections["suppliers"] = _collection(
        [{"id": "sup-1", "name": "Mehta Gold Traders"}]
    )
    payload = JewelleryEntryCreate(
        items=[{
            "supplier_id": "sup-1",
            "supplier_name": "Mehta Gold Traders",
            "purity": 92,
            "gross_weight": 10.0,
            "net_weight": 9.0,
            "wastage_percent": 4.0,
            "ghat_weight": 0.0,
            "fine_payable": 8.64,
            "extra_charges": 0,
        }],
        voucher_image=None,
        voucher_images=None,
        notes=None,
        entry_date="2026-10-01",
    )

    asyncio.run(
        r.module.update_jewellery_entry(
            "entry-1",
            payload,
            current_user={"role": "admin", "username": Config.OWNER_USERNAME},
            request=None,
            firm_id="NJ",
        )
    )

    assert stored["display_order"] == 7
    assert stored["voucher_images"] == ["page1.jpg", "page2.jpg"]


def test_the_put_merge_is_actually_in_the_router():
    import pathlib

    source = pathlib.Path(__file__).resolve().parents[1] / "app/routers/jewellery.py"
    body = source.read_text()
    assert "_known_item_fields = set(JewelleryItem.model_fields.keys())" in body


# ── owner decision 2026-11-25: cash paid ahead is business, not an error ─────

def test_paying_a_supplier_more_cash_than_owed_records_an_advance(monkeypatch):
    """Haydar was refused for ₹4,610 paid ahead. The surplus is cash he now
    holds for us, so the ledger must report a negative cash payable instead of
    the write being blocked."""
    from app.routers import ledger as router_module
    from app import database

    collections = {
        "suppliers": _collection([{"id": "sup-h", "name": "Haydarbhai Nang"}]),
        "jewellery_entries": _collection(
            [
                {
                    "id": "entry-h",
                    "entry_date": "2026-11-20",
                    "status": "approved",
                    "items": [{"supplier_id": "sup-h", "fine_payable": 0, "extra_charges": 0}],
                }
            ]
        ),
        "settlements": _collection(
            [
                {
                    "id": "set-h",
                    "supplier_id": "sup-h",
                    "settlement_date": "2026-11-24",
                    "settlement_type": "money",
                    "amount": 4610.0,
                    "cash_paid": 4610.0,
                    "deleted_at": None,
                }
            ]
        ),
        "supplier_returns": _collection([]),
    }

    monkeypatch.setattr(database, "db", FakeDB(collections))
    monkeypatch.setattr(router_module, "verify_firm_access", lambda firm, request: "NJ")

    from app.routers.ledger import get_supplier_ledger

    result = asyncio.run(
        get_supplier_ledger(
            "sup-h",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )
    # 0 owed, 4,610 paid -> the supplier holds 4,610 of our cash
    assert result["total_cash_pending"] == pytest.approx(-4610.0, abs=1e-9)


# ── owner decision 2026-12-08: metal cut above what is owed is advance metal ──

def test_a_rate_cut_above_fine_payable_records_advance_metal(monkeypatch):
    """A supplier's card read 28.972g fine payable and the form refused any
    rate cut larger than that. But he had already been advanced metal, so the
    true amount owed is not what the card shows. Cutting more than the payable
    must leave a negative fine balance (he holds our metal), not be rejected."""
    from app.routers import ledger as router_module
    from app import database

    collections = {
        "suppliers": _collection([{"id": "sup-r", "name": "Karigar R"}]),
        "jewellery_entries": _collection(
            [
                {
                    "id": "entry-r",
                    "entry_date": "2026-12-01",
                    "status": "approved",
                    # 28.972g of fine owed by this entry.
                    "items": [{"supplier_id": "sup-r", "fine_payable": 28.972, "extra_charges": 0}],
                }
            ]
        ),
        "settlements": _collection(
            [
                {
                    "id": "set-r1",
                    "supplier_id": "sup-r",
                    "settlement_date": "2026-12-05",
                    "settlement_type": "fine_metal",
                    # Metal already advanced to him before the ledger caught up.
                    "amount": 28.972,
                    "deleted_at": None,
                },
                {
                    "id": "set-r2",
                    "supplier_id": "sup-r",
                    "settlement_date": "2026-12-08",
                    "settlement_type": "rate_cut",
                    "amount": 28.972,
                    "rate_per_gram": 7000.0,
                    "cash_paid": None,
                    "deleted_at": None,
                },
            ]
        ),
        "supplier_returns": _collection([]),
    }

    monkeypatch.setattr(database, "db", FakeDB(collections))
    monkeypatch.setattr(router_module, "verify_firm_access", lambda firm, request: "NJ")

    from app.routers.ledger import get_supplier_ledger

    result = asyncio.run(
        get_supplier_ledger(
            "sup-r",
            request=SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
            firm_id="NJ",
            _=None,
        )
    )
    # 28.972g earned - 28.972g fine metal - 28.972g rate cut = -28.972g held
    # with the supplier. The backend never clamps this at zero.
    assert result["total_fine_pending"] == pytest.approx(-28.972, abs=1e-9)
    # The rate cut still converts to a real cash obligation at the agreed rate.
    assert result["total_cash_pending"] == pytest.approx(28.972 * 7000.0, abs=1e-6)
