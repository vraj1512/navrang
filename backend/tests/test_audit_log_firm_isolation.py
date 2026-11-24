"""L3 (isolation audit 2026-11-23): audit-log firm isolation.

Two halves:
1. Reads: GET /users/{id}/activity was identity-only, so an NJ admin saw IE1
   events, including the 504 live rows mis-tagged firm_id=NJ whose details
   carry IE1/ invoice numbers. Both activity readers now use audit_read_filter
   (firm scope + IE1-reference guard).
2. Writes: create_audit_log defaults firm_id="NJ", and many invoice/advance
   write paths never passed the doc's firm, storing IE1 events as NJ. Those
   call sites now pass the real firm; cross-firm maintenance is tagged BOTH.

Historical-row repair (504 rows) is a separate owner decision — NOT done here.
"""
import asyncio
import re
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app import dependencies
from app.routers import insights, users
from app.utils.security import create_access_token

BACKEND = Path(__file__).resolve().parents[1]


def _run(coro):
    return asyncio.run(coro)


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
# Guard semantics
# ---------------------------------------------------------------------------

def test_nj_audit_filter_drops_mistagged_ie1_rows():
    f = dependencies.audit_read_filter("NJ")
    assert f["$and"][0] == dependencies.firm_scope_filter("NJ")
    assert f["$and"][1] == dependencies.IE1_REFERENCE_GUARD
    # The guard must cover every details field the write paths put IE1/ in.
    fields = {list(c.keys())[0] for c in dependencies.IE1_REFERENCE_GUARD["$nor"]}
    assert {"details.invoice_number", "details.invoice",
            "details.old_invoice_number", "details.new_invoice_number",
            "details.num_a", "details.num_b", "details.huid_note"} <= fields


def test_ie1_audit_filter_is_owner_wide():
    # IE1 = owner-wide view; no reference guard on the IE1 side.
    assert dependencies.audit_read_filter("IE1") == dependencies.firm_scope_filter("IE1")


# ---------------------------------------------------------------------------
# Users activity: every read is firm-guarded
# ---------------------------------------------------------------------------

class _Cursor:
    def sort(self, *a, **k):
        return self

    def skip(self, *a, **k):
        return self

    def limit(self, *a, **k):
        return self

    async def to_list(self, length=None):
        return []

    def __aiter__(self):
        async def gen():
            return
            yield  # pragma: no cover
        return gen()


class _AuditLogs:
    def __init__(self):
        self.queries = []

    def find(self, query, projection=None):
        self.queries.append(query)
        return _Cursor()

    async def find_one(self, query, projection=None, sort=None):
        self.queries.append(query)
        return None

    async def count_documents(self, query):
        self.queries.append(query)
        return 0

    def aggregate(self, pipeline):
        self.queries.append(pipeline[0]["$match"])
        return _Cursor()


def _fake_db(monkeypatch, module):
    audit = _AuditLogs()
    db = SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(return_value={"id": "u1", "username": "asha"})),
        audit_logs=audit,
        sessions=SimpleNamespace(count_documents=AsyncMock(return_value=0)),
    )
    monkeypatch.setattr(module.database, "db", db)
    return audit


def _deep_contains(obj, needle):
    if obj == needle:
        return True
    if isinstance(obj, dict):
        return any(_deep_contains(v, needle) for v in obj.values())
    if isinstance(obj, list):
        return any(_deep_contains(v, needle) for v in obj)
    return False


def test_activity_nj_every_query_carries_the_ie1_guard(monkeypatch):
    audit = _fake_db(monkeypatch, users)
    _run(users.get_user_activity("u1", request=_Req(), page=1, page_size=25,
                                 action=None, firm_id="NJ", _={"role": "admin"}))
    assert audit.queries, "no audit queries issued"
    for q in audit.queries:
        assert _deep_contains(q, dependencies.IE1_REFERENCE_GUARD), f"unguarded query: {q}"
        assert _deep_contains(q, dependencies.firm_scope_filter("NJ")), f"unscoped query: {q}"


def test_activity_with_action_filter_still_guarded(monkeypatch):
    audit = _fake_db(monkeypatch, users)
    _run(users.get_user_activity("u1", request=_Req(), page=1, page_size=25,
                                 action="update", firm_id="NJ", _={"role": "admin"}))
    assert _deep_contains(audit.queries[0], {"action": "update"})
    assert _deep_contains(audit.queries[0], dependencies.IE1_REFERENCE_GUARD)


def test_activity_ie1_token_owner_wide(monkeypatch):
    audit = _fake_db(monkeypatch, users)
    _run(users.get_user_activity("u1", request=_ie1_request(), page=1, page_size=25,
                                 action=None, firm_id="IE1", _={"role": "admin"}))
    for q in audit.queries:
        assert not _deep_contains(q, dependencies.IE1_REFERENCE_GUARD)


def test_activity_ie1_without_token_denied(monkeypatch):
    _fake_db(monkeypatch, users)
    with pytest.raises(HTTPException) as denied:
        _run(users.get_user_activity("u1", request=_Req(), page=1, page_size=25,
                                     action=None, firm_id="IE1", _={"role": "admin"}))
    assert denied.value.status_code == 403


# ---------------------------------------------------------------------------
# Insights audit-log reader
# ---------------------------------------------------------------------------

class _InsightsLogs:
    def __init__(self):
        self.queries = []

    def find(self, query, projection=None):
        self.queries.append(query)
        return _Cursor()


def test_insights_audit_log_nj_guarded(monkeypatch):
    logs = _InsightsLogs()
    monkeypatch.setattr(insights.database, "db", SimpleNamespace(audit_logs=logs))
    _run(insights.audit_log(request=_Req(), limit=50, action=None, resource_type=None,
                            firm_id="NJ", current_user={"role": "admin"}))
    assert _deep_contains(logs.queries[0], dependencies.IE1_REFERENCE_GUARD)


def test_insights_audit_log_filters_do_not_clobber_guard(monkeypatch):
    logs = _InsightsLogs()
    monkeypatch.setattr(insights.database, "db", SimpleNamespace(audit_logs=logs))
    _run(insights.audit_log(request=_Req(), limit=50, action="update", resource_type="invoice",
                            firm_id="NJ", current_user={"role": "admin"}))
    q = logs.queries[0]
    assert _deep_contains(q, dependencies.IE1_REFERENCE_GUARD)
    # action and resource_type land in one composed clause; check each key.
    assert _deep_contains(q, "update") and _deep_contains(q, "invoice")
    assert '"action"' in str(q) or "'action'" in str(q)
    assert "resource_type" in str(q)


# ---------------------------------------------------------------------------
# Write-path tagging: invoice/advance audit calls must pass the doc's firm.
# Source guards pin each fixed call site; a revert to the NJ default fails.
# ---------------------------------------------------------------------------

def _call_block(src, action):
    """Extract the create_audit_log(...) block for a given action string."""
    needle = f'action="{action}"'
    pos = src.find(needle)
    assert pos != -1, f"no audit action {action!r}"
    start = src.rindex("create_audit_log(", 0, pos)
    depth = 0
    for i in range(start + len("create_audit_log"), len(src)):
        if src[i] == "(":
            depth += 1
        elif src[i] == ")":
            depth -= 1
            if depth == 0:
                return src[start:i + 1]
    raise AssertionError("unterminated call")


@pytest.mark.parametrize("relpath,action,firm_expr", [
    ("app/routers/billing.py", "invoice_item_image_set", "firm_id=firm_id"),
    ("app/routers/billing.py", "review_request_sent", "firm_id=firm_id"),
    ("app/routers/billing.py", "blocked_grand_total_edit", "firm_id=firm_id"),
    ("app/routers/billing.py", "recover_relink", 'firm_id=inv.get("firm_id") or "NJ"'),
    ("app/routers/billing.py", "recover_recreate", 'firm_id=inv.get("firm_id") or "NJ"'),
    ("app/routers/billing.py", "repair_invoice_counter", "firm_id=firm_id"),
    ("app/routers/billing.py", "reset_invoice_counter", "firm_id=firm_id"),
    ("app/routers/billing.py", "reset_quotation_counter", "firm_id=firm_id"),
    ("app/routers/billing.py", "swap_invoice_numbers", "firm_id=firm_id"),
    ("app/routers/billing.py", "convert_to_estimate", "firm_id=firm_id"),
    ("app/routers/billing.py", "convert_firm", "firm_id=target_firm"),
    ("app/routers/billing.py", "restore", "firm_id=firm_id"),
    ("app/routers/billing.py", "backfill_customers", 'firm_id="BOTH"'),
    ("app/routers/billing.py", "recalculate_balances", 'firm_id=firm_id or "BOTH"'),
    ("app/routers/advance.py", "permanent_delete", "firm_id=advance_firm"),
    ("app/routers/einvoice.py", "einvoice_submitted", 'firm_id=invoice.get("firm_id") or "NJ"'),
    ("app/routers/einvoice.py", "einvoice_cancelled", 'firm_id=invoice.get("firm_id") or "NJ"'),
    ("app/routers/stock.py", "stock_invoice_link", 'firm_id=invoice.get("firm_id") or "NJ"'),
])
def test_audit_write_tags_the_real_firm(relpath, action, firm_expr):
    src = (BACKEND / relpath).read_text()
    block = _call_block(src, action)
    assert firm_expr in block, f"{relpath}:{action} missing {firm_expr}"


def test_billing_draft_create_and_update_tagged():
    src = (BACKEND / "app/routers/billing.py").read_text()
    assert 'firm_id=invoice_dict.get("firm_id") or "NJ"' in src  # draft create
    # update_draft_invoice: the update audit passes the verified firm
    body = src.split("async def update_draft_invoice", 1)[1].split("\n@router", 1)[0]
    update_block = _call_block(body, "update")
    assert "firm_id=firm_id" in update_block


def test_advance_create_and_use_tagged():
    src = (BACKEND / "app/routers/advance.py").read_text()
    create_block = _call_block(src.split("async def create_advance", 1)[1], "create")
    assert "firm_id=firm_id" in create_block
    use_block = _call_block(src, "use")
    assert 'firm_id=result.get("firm_id") or "NJ"' in use_block


def test_quotation_counter_verifies_firm_token():
    src = (BACKEND / "app/routers/billing.py").read_text()
    body = src.split("async def reset_quotation_counter", 1)[1].split("\n@router", 1)[0]
    assert 'verify_firm_access(firm_id or "NJ", request)' in body