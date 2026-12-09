"""Voucher-weight recovery: BIS Care returns weight=NA for old pieces, so the
exact weight is pulled from our own BIS portal delivery vouchers (warn-only).

Covers the _recover_voucher_weight helper (fill + mismatch recompute, backoff),
cached-path self-heal, the nightly sweep, and the admin portal endpoints.
The portal service is mocked with a stub module (AsyncMock); BIS Care is
mocked with httpx.MockTransport. No network anywhere.
"""
import asyncio
import re
import sys
import time
import types
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException
from starlette.routing import Match

from app import database
from app.models.user import UserRole
from app.routers import huid as huid_router
from app.services.bis_huid_service import (
    BIS_LOGIN_URL,
    BIS_VERIFY_URL,
    BisHuidService,
)
from app.utils.datetime_utils import get_ist_now

CML_NO = "7817084"

# Old piece: BIS carries job/request numbers but weight is NA.
NA_BIS_RECORD = {
    "uid_id": "5C4BZ2",
    "purity": "22K916",
    "material": "Gold",
    "product": "BANGLE",
    "weight": "NA",
    "hallmark_date": "2024-12-16 12:34:56.0",
    "str_jwl_regno": CML_NO,
    "hallmarked_by_name": "NAVRANG JEWELLERS",
    "str_ahc_name": "VAB HALLMARKING CENTRE",
    "job_no": "JOB123",
    "num_request_no": "REQ456",
    "status": "Available at Jeweller",
}

ADMIN = {"username": "boss", "role": "admin"}
STAFF = {"username": "counter", "role": "staff"}


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def make_na_transport():
    state = {"logins": 0, "verifies": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == BIS_LOGIN_URL:
            state["logins"] += 1
            return httpx.Response(200, json={"token": f"tok{state['logins']}"})
        if str(request.url) == BIS_VERIFY_URL:
            state["verifies"] += 1
            return httpx.Response(200, json={"message": "success", "data": [NA_BIS_RECORD]})
        raise AssertionError(f"unexpected URL {request.url}")

    return httpx.MockTransport(handler), state


def make_doc(huid, *, weight=None, job="JOB123", req="REQ456", regno=CML_NO,
             epoch=None, recovery=None, found=True):
    doc = {
        "huid": huid,
        "found": found,
        "bis": {
            "huid": huid, "weight_grams": weight, "job_no": job, "request_no": req,
            "jeweller_regno": regno, "material": "Gold", "touch": "916",
            "hallmark_date": "2024-12-16", "centre": "VAB",
            "bis_status": "Available at Jeweller",
        },
        "mismatches": [],
        "bis_status": "Available at Jeweller",
        "has_images": False,
        "checked_at": "2026-11-22T10:00:00+05:30",
        "checked_at_epoch": epoch if epoch is not None else time.time(),
        "checked_by": "tester",
    }
    if recovery is not None:
        doc["weight_recovery"] = recovery
    return doc


# ─────────────────────── fake mongo (extended) ───────────────────────

class _Result:
    def __init__(self, modified=1):
        self.matched_count = modified
        self.modified_count = modified


class FakeCollection:
    """Dict-backed collection supporting the query operators these paths use:
    $or, $in, $nin, $lt, $gt, $exists, $regex, dotted fields, sort + limit."""

    def __init__(self, docs=None, key="huid"):
        self.docs = {doc[key]: dict(doc) for doc in (docs or [])}
        self.key = key

    def _match_cond(self, value, cond, present):
        if isinstance(cond, dict) and any(k.startswith("$") for k in cond):
            for op, arg in cond.items():
                if op == "$in" and value not in arg:
                    return False
                if op == "$nin" and value in arg:
                    return False
                if op == "$exists" and present != bool(arg):
                    return False
                if op == "$lt" and not (value is not None and value < arg):
                    return False
                if op == "$gt" and not (value is not None and value > arg):
                    return False
                if op == "$regex":
                    flags = re.IGNORECASE if "i" in cond.get("$options", "") else 0
                    if not isinstance(value, str) or not re.search(arg, value, flags):
                        return False
            return True
        if cond is None:
            return value is None
        return value == cond

    def _match_field(self, container, parts, cond):
        head, rest = parts[0], parts[1:]
        if isinstance(container, list):
            return any(self._match_field(el, parts, cond)
                       for el in container if isinstance(el, dict))
        if not isinstance(container, dict):
            container = {}
        present = head in container
        value = container.get(head)
        if rest:
            if isinstance(value, list):
                return any(self._match_field(el, rest, cond) for el in value)
            return self._match_field(value if isinstance(value, dict) else {}, rest, cond)
        return self._match_cond(value, cond, present)

    def _match(self, doc, query):
        for field, cond in query.items():
            if field == "$or":
                if not any(self._match(doc, sub) for sub in cond):
                    return False
            elif field == "$and":
                if not all(self._match(doc, sub) for sub in cond):
                    return False
            elif not self._match_field(doc, field.split("."), cond):
                return False
        return True

    def _get(self, doc, field):
        value = doc
        for part in field.split("."):
            value = value.get(part) if isinstance(value, dict) else None
        return value

    async def find_one(self, query, projection=None, session=None):
        for doc in self.docs.values():
            if self._match(doc, query):
                return dict(doc)
        return None

    def find(self, query, projection=None):
        outer = self

        class Cursor:
            def __init__(self):
                self._sorts = []

            def sort(self, field, direction=1):
                self._sorts.append((field, direction))
                return self

            async def to_list(self, length=None):
                docs = [dict(d) for d in outer.docs.values() if outer._match(d, query)]
                for field, direction in reversed(self._sorts):
                    docs.sort(key=lambda d: (outer._get(d, field) is None,
                                             outer._get(d, field) or 0),
                              reverse=(direction == -1))
                return docs[:length] if length is not None else docs

        return Cursor()

    async def count_documents(self, query):
        return sum(1 for d in self.docs.values() if self._match(d, query))

    async def distinct(self, field, query):
        return [d.get(field) for d in self.docs.values() if self._match(d, query)]

    async def update_one(self, query, update, upsert=False, session=None):
        key_value = query.get(self.key)
        doc = self.docs.get(key_value)
        if doc is None:
            if not upsert:
                return _Result(0)
            doc = {self.key: key_value}
            self.docs[key_value] = doc
        for field, value in (update.get("$set") or {}).items():
            if "." in field:
                head, tail = field.split(".", 1)
                container = doc.setdefault(head, {})
                if isinstance(container, dict):
                    container[tail] = value
            else:
                doc[field] = value
        return _Result(1)


# ─────────────────────── fixtures ───────────────────────

@pytest.fixture
def portal(monkeypatch):
    """Stub app.services.bis_portal_service so tests are hermetic whether or
    not the real module (owned by another worker) has landed."""
    import app.services as services_pkg

    mod = types.ModuleType("app.services.bis_portal_service")

    class BisPortalError(RuntimeError):
        pass

    class BisPortalAuthError(BisPortalError):
        pass

    class BisPortalSessionExpired(BisPortalError):
        pass

    mod.BisPortalError = BisPortalError
    mod.BisPortalAuthError = BisPortalAuthError
    mod.BisPortalSessionExpired = BisPortalSessionExpired
    mod.bis_portal_service = SimpleNamespace(
        fetch_voucher_weights=AsyncMock(return_value={}),
        list_completed_jobs=AsyncMock(return_value=[]),
        fetch_jobs_weights=AsyncMock(return_value={"weights": {}, "errors": []}),
        status=AsyncMock(return_value={
            "configured": True, "enabled": True, "logged_in": True,
            "last_login_at": None, "username": "navrang",
        }),
    )
    mod.get_portal_settings = AsyncMock(return_value={"cml_no": CML_NO, "enabled": True})
    mod.save_portal_settings = AsyncMock(return_value=None)
    monkeypatch.setitem(sys.modules, "app.services.bis_portal_service", mod)
    monkeypatch.setattr(services_pkg, "bis_portal_service", mod, raising=False)
    return mod


@pytest.fixture
def env(monkeypatch, portal):
    entries = FakeCollection([
        {"huid": "5C4BZ2", "id": "e1", "purity": "916", "weight_grams": 4.0,
         "issue_date": "2024-12-16", "centre": "VAB", "deleted_at": None},
    ])
    verifications = FakeCollection()
    stock = FakeCollection([
        {"tag_number": 101, "item_name": "BANGLE", "status": "in_stock",
         "huids": [{"huid": "5C4BZ2", "weight_grams": 4.0}]},
    ], key="tag_number")
    audit_calls = []

    monkeypatch.setattr(database, "db", type("Db", (), {
        "huid_entries": entries,
        "huid_verifications": verifications,
        "stock_items": stock,
    }))

    async def fake_audit(**kwargs):
        audit_calls.append(kwargs)

    monkeypatch.setattr(huid_router, "create_audit_log", fake_audit)
    # The 403 gate audits via app.utils.audit directly; keep it off the network.
    import app.utils.audit as audit_module
    monkeypatch.setattr(audit_module, "create_audit_log", fake_audit)

    transport, state = make_na_transport()
    service = BisHuidService(transport=transport)
    monkeypatch.setattr(huid_router, "bis_huid_service", service)
    return {"entries": entries, "verifications": verifications, "stock": stock,
            "audit": audit_calls, "state": state, "service": service, "portal": portal}


# ─────────────────────── helper: recovery via verify ───────────────────────

def test_recovery_fills_weight_and_recomputes_mismatches(env):
    env["portal"].bis_portal_service.fetch_voucher_weights.return_value = {"5C4BZ2": 4.5}
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["found"] is True
    assert result["bis"]["weight_grams"] == 4.5
    assert result["bis"]["weight_source"] == "delivery_voucher"
    assert result["weight_source"] == "delivery_voucher"
    assert result["weight_recovery"]["status"] == "ok"
    # Local piece is 4.0g, voucher says 4.5g -> weight mismatch must appear.
    weight = next(m for m in result["mismatches"] if m["field"] == "weight_grams")
    assert weight["local"] == 4.0 and weight["bis"] == 4.5
    doc = env["verifications"].docs["5C4BZ2"]
    assert doc["bis"]["weight_grams"] == 4.5
    assert doc["bis"]["weight_source"] == "delivery_voucher"
    assert doc["weight_recovery"]["status"] == "ok"
    env["portal"].bis_portal_service.fetch_voucher_weights.assert_awaited_once_with(
        "JOB123", "REQ456", "Gold")


def test_not_on_voucher_backoff_survives_forced_reverify(env):
    env["portal"].bis_portal_service.fetch_voucher_weights.return_value = {}
    first = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert first["weight_recovery"]["status"] == "not_on_voucher"
    assert first["bis"]["weight_grams"] is None
    # Forced re-verify within 7 days must NOT hammer the portal again.
    second = run(huid_router.verify_huid("5C4BZ2", request=None, force=True, current_user=ADMIN))
    assert second["cached"] is False
    assert env["portal"].bis_portal_service.fetch_voucher_weights.await_count == 1
    assert env["verifications"].docs["5C4BZ2"]["weight_recovery"]["status"] == "not_on_voucher"


def test_unavailable_backoff_on_auth_error(env):
    env["portal"].bis_portal_service.fetch_voucher_weights.side_effect = \
        env["portal"].BisPortalAuthError("portal not configured")
    first = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert first["found"] is True  # verification itself never blocked
    assert first["weight_recovery"]["status"] == "unavailable"
    run(huid_router.verify_huid("5C4BZ2", request=None, force=True, current_user=ADMIN))
    assert env["portal"].bis_portal_service.fetch_voucher_weights.await_count == 1


def test_portal_error_marks_error_status(env):
    env["portal"].bis_portal_service.fetch_voucher_weights.side_effect = \
        env["portal"].BisPortalError("voucher page changed")
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["found"] is True
    assert result["weight_recovery"]["status"] == "error"
    assert "voucher page changed" in result["weight_recovery"]["error"]


def test_transient_failure_retries_after_one_hour(env):
    # Portal was down 2h ago: import-old-stock must self-heal on next verify,
    # not sit in the 7-day not_on_voucher backoff.
    old = time.time() - 2 * 3600
    env["verifications"].docs["5C4BZ2"] = make_doc(
        "5C4BZ2", recovery={"status": "unavailable", "attempted_at_epoch": old})
    env["portal"].bis_portal_service.fetch_voucher_weights.return_value = {"5C4BZ2": 4.5}
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["bis"]["weight_grams"] == 4.5
    assert result["weight_recovery"]["status"] == "ok"


def test_transient_failure_still_backs_off_within_the_hour(env):
    recent = time.time() - 60
    env["verifications"].docs["5C4BZ2"] = make_doc(
        "5C4BZ2", recovery={"status": "error", "attempted_at_epoch": recent})
    run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert env["portal"].bis_portal_service.fetch_voucher_weights.await_count == 0


def test_sweep_query_includes_recent_transient_failures():
    now = time.time()
    q = huid_router._weight_sweep_query("7817084", now)
    branches = q["$or"]
    transient = [b for b in branches if "weight_recovery.status" in b]
    assert len(transient) == 1
    assert transient[0]["weight_recovery.status"]["$in"] == ["unavailable", "error"]
    assert transient[0]["weight_recovery.attempted_at_epoch"]["$lt"] == now - 3600


def test_backoff_expires_after_seven_days(env):
    old = time.time() - 8 * 24 * 3600
    env["verifications"].docs["5C4BZ2"] = make_doc(
        "5C4BZ2", recovery={"status": "not_on_voucher", "attempted_at_epoch": old})
    env["portal"].bis_portal_service.fetch_voucher_weights.return_value = {"5C4BZ2": 4.5}
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["cached"] is True
    assert result["bis"]["weight_grams"] == 4.5
    assert result["weight_recovery"]["status"] == "ok"


def test_recovery_skips_other_jewellers_pieces(env):
    env["verifications"].docs["5C4BZ2"] = make_doc("5C4BZ2", regno="HM/C-9999999999")
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["cached"] is True
    assert result["bis"]["weight_grams"] is None
    assert result["weight_recovery"] is None
    env["portal"].bis_portal_service.fetch_voucher_weights.assert_not_awaited()


def test_cached_path_self_heals_without_bis_call(env):
    env["verifications"].docs["5C4BZ2"] = make_doc("5C4BZ2")  # fresh cache, weight NA
    env["portal"].bis_portal_service.fetch_voucher_weights.return_value = {"5C4BZ2": 4.5}
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["cached"] is True
    assert env["state"]["verifies"] == 0, "self-heal must not call BIS Care"
    assert result["bis"]["weight_grams"] == 4.5
    assert [m["field"] for m in result["mismatches"]] == ["weight_grams"]
    assert env["verifications"].docs["5C4BZ2"]["bis"]["weight_grams"] == 4.5


def test_cached_path_respects_recent_attempt(env):
    env["verifications"].docs["5C4BZ2"] = make_doc(
        "5C4BZ2", recovery={"status": "not_on_voucher", "attempted_at_epoch": time.time()})
    result = run(huid_router.verify_huid("5C4BZ2", request=None, force=False, current_user=ADMIN))
    assert result["cached"] is True
    env["portal"].bis_portal_service.fetch_voucher_weights.assert_not_awaited()


def test_summary_exposes_weight_source(env):
    bis_doc = make_doc("5C4BZ2", weight=2.673)
    assert huid_router._verification_summary(bis_doc)["weight_source"] == "bis"
    na_doc = make_doc("5C4BZ2")
    assert huid_router._verification_summary(na_doc)["weight_source"] is None
    assert huid_router._verification_summary(na_doc)["weight_recovery"] is None
    recovered = make_doc("5C4BZ2", weight=4.5,
                         recovery={"status": "ok", "attempted_at_epoch": time.time()})
    recovered["bis"]["weight_source"] = "delivery_voucher"
    summary = huid_router._verification_summary(recovered)
    assert summary["weight_source"] == "delivery_voucher"
    assert summary["weight_recovery"]["status"] == "ok"


# ─────────────────────── nightly sweep ───────────────────────

def test_nightly_sweep_counts(env, monkeypatch):
    from app.scheduler import jobs as scheduler_jobs
    import app.services.bis_huid_service as bis_module

    # Fresh checked_at_epoch -> the stale recheck loop finds nothing.
    env["verifications"].docs["AAAAA1"] = make_doc("AAAAA1")
    env["verifications"].docs["BBBBB2"] = make_doc("BBBBB2")
    env["verifications"].docs["CCCCC3"] = make_doc("CCCCC3", weight=7.0)  # has weight
    env["entries"].docs["AAAAA1"] = {"huid": "AAAAA1", "weight_grams": 4.0, "deleted_at": None}
    monkeypatch.setattr(bis_module, "bis_huid_service", env["service"])
    env["portal"].bis_portal_service.fetch_jobs_weights.return_value = {
        "weights": {"JOB123": {"AAAAA1": 4.5, "BBBBB2": 7.25}}, "errors": [],
    }

    result = run(scheduler_jobs.huid_nightly_recheck_job())
    assert result == {"checked": 0, "failed": 0, "alerts": 0,
                      "weights_recovered": 2, "weights_carried": 0,
                      "weight_jobs": 1}
    env["portal"].bis_portal_service.fetch_jobs_weights.assert_awaited_once_with(
        [{"job_no": "JOB123", "request_no": "REQ456", "material": "Gold"}])
    assert env["verifications"].docs["AAAAA1"]["bis"]["weight_grams"] == 4.5
    assert [m["field"] for m in env["verifications"].docs["AAAAA1"]["mismatches"]] == ["weight_grams"]
    assert env["verifications"].docs["BBBBB2"]["bis"]["weight_grams"] == 7.25
    assert env["verifications"].docs["CCCCC3"]["bis"]["weight_grams"] == 7.0


def test_nightly_sweep_portal_outage_never_breaks_job(env, monkeypatch):
    from app.scheduler import jobs as scheduler_jobs
    import app.services.bis_huid_service as bis_module

    env["verifications"].docs["AAAAA1"] = make_doc("AAAAA1")
    monkeypatch.setattr(bis_module, "bis_huid_service", env["service"])
    env["portal"].bis_portal_service.fetch_jobs_weights.side_effect = \
        env["portal"].BisPortalError("portal down")
    result = run(scheduler_jobs.huid_nightly_recheck_job())
    assert result["checked"] == 0
    assert result["weights_recovered"] == 0


def test_nightly_sweep_skips_when_not_configured(env, monkeypatch):
    from app.scheduler import jobs as scheduler_jobs
    import app.services.bis_huid_service as bis_module

    env["verifications"].docs["AAAAA1"] = make_doc("AAAAA1")
    monkeypatch.setattr(bis_module, "bis_huid_service", env["service"])
    env["portal"].bis_portal_service.status.return_value = {
        "configured": False, "enabled": False, "logged_in": False,
        "last_login_at": None, "username": None,
    }
    result = run(scheduler_jobs.huid_nightly_recheck_job())
    assert result["weights_recovered"] == 0
    env["portal"].bis_portal_service.fetch_jobs_weights.assert_not_awaited()


# ─────────────────────── float tolerance in compare ───────────────────────

def test_weight_tolerance_ignores_float_noise():
    """abs(3.18 - 3.17) == 0.010000000000000231 in float; a bare > 0.01 test
    would flag an in-tolerance piece as needing attention."""
    from app.services.bis_huid_service import compare_with_local
    assert compare_with_local({"weight_grams": 3.17}, {"weight_grams": 3.18}) == []
    # A real 0.05g gap is still flagged.
    out = compare_with_local({"weight_grams": 3.20}, {"weight_grams": 3.25})
    assert [m["field"] for m in out] == ["weight_grams"]


# ─────────────────────── voucher weight carry-forward ───────────────────────

def test_carry_forward_keeps_voucher_weight_when_bis_still_na():
    """Pure helper: old piece has a voucher-recovered weight, BIS still NA ->
    keep the recovered weight instead of blanking it."""
    from app.scheduler.jobs import _carry_forward_voucher_weight
    stored = {"bis": {"weight_grams": 4.5, "weight_source": "delivery_voucher"}}
    fresh = {"weight_grams": None, "job_no": "JOB123"}
    assert _carry_forward_voucher_weight(stored, fresh) is True
    assert fresh["weight_grams"] == 4.5
    assert fresh["weight_source"] == "delivery_voucher"


def test_carry_forward_yields_to_a_real_bis_weight():
    from app.scheduler.jobs import _carry_forward_voucher_weight
    stored = {"bis": {"weight_grams": 4.5, "weight_source": "delivery_voucher"}}
    fresh = {"weight_grams": 4.6}
    assert _carry_forward_voucher_weight(stored, fresh) is False
    assert fresh["weight_grams"] == 4.6
    assert "weight_source" not in fresh


def test_carry_forward_ignores_non_voucher_weights():
    from app.scheduler.jobs import _carry_forward_voucher_weight
    # weight came straight from BIS (no source) -> nothing to carry.
    stored = {"bis": {"weight_grams": 4.5}}
    fresh = {"weight_grams": None}
    assert _carry_forward_voucher_weight(stored, fresh) is False
    assert fresh["weight_grams"] is None


def test_nightly_recheck_carries_forward_voucher_weight(env, monkeypatch):
    """End-to-end: a stale doc whose weight was voucher-recovered keeps that
    weight when the nightly re-replace runs and BIS still returns NA. The
    7-day status=ok backoff means the sweep would not refill it otherwise."""
    from app.scheduler import jobs as scheduler_jobs
    import app.services.bis_huid_service as bis_module

    stale_epoch = time.time() - (8 * 24 * 3600)  # older than STALE_RECHECK_SECONDS
    doc = make_doc("5C4BZ2", weight=4.5, epoch=stale_epoch,
                   recovery={"status": "ok", "attempted_at_epoch": time.time()})
    doc["bis"]["weight_source"] = "delivery_voucher"
    env["verifications"].docs["5C4BZ2"] = doc
    env["entries"].docs["5C4BZ2"] = {
        "huid": "5C4BZ2", "weight_grams": 4.5, "purity": "916",
        "issue_date": "2024-12-16", "centre": "VAB", "deleted_at": None,
    }
    monkeypatch.setattr(bis_module, "bis_huid_service", env["service"])
    # BIS verify returns NA (the mock transport always does); sweep finds nothing.
    env["portal"].bis_portal_service.fetch_jobs_weights.return_value = {
        "weights": {}, "errors": [],
    }

    result = run(scheduler_jobs.huid_nightly_recheck_job())
    assert result["checked"] == 1
    assert result["weights_carried"] == 1
    stored = env["verifications"].docs["5C4BZ2"]
    assert stored["bis"]["weight_grams"] == 4.5
    assert stored["bis"]["weight_source"] == "delivery_voucher"
    # In-tolerance local (4.5) vs carried (4.5) -> no spurious mismatch.
    assert stored["mismatches"] == []


# ─────────────────────── admin portal endpoints ───────────────────────

def _route_role_dependency(path, method):
    for route in huid_router.router.routes:
        if route.path == path and method in route.methods:
            return route.dependant.dependencies[0].call
    raise AssertionError(f"route {method} {path} not registered")


def test_recover_weights_requires_admin(env):
    dependency = _route_role_dependency("/bis-portal/recover-weights", "POST")
    with pytest.raises(HTTPException) as exc:
        run(dependency(current_user=STAFF, request=None))
    assert exc.value.status_code == 403
    assert run(dependency(current_user=ADMIN, request=None)) == ADMIN


def test_recover_weights_happy_path(env):
    env["verifications"].docs["5C4BZ2"] = make_doc("5C4BZ2")
    env["verifications"].docs["AAAAA1"] = make_doc("AAAAA1")
    env["portal"].bis_portal_service.fetch_jobs_weights.return_value = {
        "weights": {"JOB123": {"5C4BZ2": 4.5}}, "errors": [],
    }
    payload = huid_router.PortalRecoverWeightsRequest(huids=["5c4bz2", "aaaaa1"])
    result = run(huid_router.portal_recover_weights(payload, current_user=ADMIN))
    assert result == {"recovered": 1, "not_on_voucher": 1, "errors": 0,
                      "attempted": 2, "weight_jobs": 1}
    assert env["verifications"].docs["5C4BZ2"]["bis"]["weight_grams"] == 4.5
    assert env["verifications"].docs["AAAAA1"]["weight_recovery"]["status"] == "not_on_voucher"
    assert env["audit"][-1]["action"] == "recover_weights"
    assert env["state"]["verifies"] == 0, "manual sweep must never call BIS Care"


def test_portal_status_counts(env):
    env["verifications"].docs["AAAAA1"] = make_doc("AAAAA1")
    recovered = make_doc("BBBBB2", weight=7.25)
    recovered["bis"]["weight_source"] = "delivery_voucher"
    env["verifications"].docs["BBBBB2"] = recovered
    result = run(huid_router.portal_status(current_user=ADMIN))
    assert result["configured"] is True
    assert result["missing_weight"] == 1
    assert result["recovered"] == 1
    assert result["cml_no"] == CML_NO  # flat settings merged for the UI
    assert result["enabled"] is True
    assert "password" not in result


def test_portal_settings_saves_and_never_echoes_password(env):
    payload = huid_router.PortalSettingsRequest(
        username="navrang", password="s3cret", cml_no=CML_NO, outlet_id="OUT1", enabled=True)
    result = run(huid_router.update_portal_settings(payload, current_user=ADMIN))
    env["portal"].save_portal_settings.assert_awaited_once_with(
        username="navrang", password="s3cret", cml_no=CML_NO,
        outlet_id="OUT1", enabled=True, user="boss")
    assert "password" not in result
    assert "s3cret" not in str(result)
    audit = env["audit"][-1]
    assert audit["action"] == "update"
    assert audit["resource_type"] == "bis_portal_settings"
    assert "s3cret" not in str(audit)
    assert audit["details"]["password_changed"] is True


def test_sync_recent_creates_minimal_docs_only_for_local_huids(env):
    env["verifications"].docs["5C4BZ2"] = make_doc("5C4BZ2")  # exists, weight NA -> update
    env["entries"].docs["AAAAA1"] = {"huid": "AAAAA1", "weight_grams": 3.0, "deleted_at": None}
    env["stock"].docs[202] = {"tag_number": 202, "item_name": "RING", "status": "in_stock",
                              "huids": [{"huid": "BBBBB2", "weight_grams": 2.0}]}
    # ZZZZZ9 is on the voucher but unknown locally -> must NOT be created.
    env["portal"].bis_portal_service.list_completed_jobs.return_value = [
        {"jobNo": "JOB9", "requestNo": "REQ9", "materialCategory": "Gold"},
    ]
    env["portal"].bis_portal_service.fetch_jobs_weights.return_value = {
        "weights": {"JOB9": {"5C4BZ2": 4.5, "AAAAA1": 3.5, "BBBBB2": 2.0, "ZZZZZ9": 9.9}},
        "errors": [],
    }
    result = run(huid_router.portal_sync_recent(
        huid_router.PortalSyncRecentRequest(days=15), current_user=ADMIN))
    assert result["jobs"] == 1
    assert result["voucher_huids"] == 4
    assert result["updated"] == 1
    assert result["created"] == 2
    assert result["synced"] == 3
    assert result["vouchers"] == 1
    assert "ZZZZZ9" not in env["verifications"].docs
    created = env["verifications"].docs["AAAAA1"]
    assert created["found"] is True
    assert created["checked_by"] == "portal-sync"
    assert created["bis"]["weight_grams"] == 3.5
    assert created["bis"]["weight_source"] == "delivery_voucher"
    assert created["bis"]["job_no"] == "JOB9"
    assert created["bis"]["request_no"] == "REQ9"
    assert created["bis"]["jeweller_regno"] == CML_NO
    assert [m["field"] for m in created["mismatches"]] == ["weight_grams"]  # 3.0 vs 3.5
    stock_created = env["verifications"].docs["BBBBB2"]
    assert stock_created["bis"]["weight_grams"] == 2.0
    assert stock_created["mismatches"] == []
    assert env["verifications"].docs["5C4BZ2"]["bis"]["weight_grams"] == 4.5
    assert env["state"]["verifies"] == 0, "sync must never call BIS Care"
    assert env["audit"][-1]["action"] == "sync_recent"
    today = get_ist_now().date()
    from_date, to_date = env["portal"].bis_portal_service.list_completed_jobs.await_args.args
    assert to_date == today.strftime("%Y-%m-%d")
    assert (today - __import__("datetime").date.fromisoformat(from_date)).days == 15


def test_portal_routes_not_shadowed_by_catch_alls():
    cases = [
        ("/bis-portal/status", "GET", huid_router.portal_status),
        ("/bis-portal/settings", "PUT", huid_router.update_portal_settings),
        ("/bis-portal/recover-weights", "POST", huid_router.portal_recover_weights),
        ("/bis-portal/sync-recent", "POST", huid_router.portal_sync_recent),
    ]
    for path, method, endpoint in cases:
        scope = {"type": "http", "method": method, "path": path, "root_path": "", "headers": []}
        matched = [r for r in huid_router.router.routes if r.matches(scope)[0] == Match.FULL]
        assert matched, f"{method} {path} matches no route"
        assert matched[0].endpoint is endpoint, f"{method} {path} shadowed by {matched[0].path}"


def test_request_bounds():
    with pytest.raises(ValueError):
        huid_router.PortalRecoverWeightsRequest(huids=["AAAAA1"] * 101)
    with pytest.raises(ValueError):
        huid_router.PortalRecoverWeightsRequest(limit=201)
    with pytest.raises(ValueError):
        huid_router.PortalSyncRecentRequest(days=16)