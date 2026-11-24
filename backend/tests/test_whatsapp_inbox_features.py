"""Inbox search/filter, template sends, customer context, delivery receipts.

Four additions to the live-chat inbox, each guarding a failure that is invisible
until the moment someone is trying to answer a customer:

- Search plus filter chips narrow a list that is grouped from raw webhook
  events, so they must run after the merge or the grouping changes.
- A template is the only way to reach someone once the 24-hour window has shut,
  and Meta refuses a PENDING one, so approval is checked here.
- The customer panel must answer "who is this?" from our own invoices and never
  raise for a stranger.
- Sent is not delivered: the thread must show Meta's latest receipt.

Pure helpers carry the logic so the boundary cases are testable without a
database; the endpoint tests use small fakes.
"""

import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_inbox_service import (
    apply_delivery_receipts,
    build_thread,
    filter_conversations,
    latest_delivery_status,
    shape_conversation,
)

NOW = datetime(2026, 10, 24, 12, 0, tzinfo=timezone.utc)


def hours_ago(hours):
    return (NOW - timedelta(hours=hours)).isoformat()


def row(phone, name, *, last_at, unread, meta=None, now=NOW):
    return shape_conversation(
        phone=phone, last_text="hi", last_at=last_at, wa_name=name,
        unread=unread, meta=meta or {}, now=now,
    )


# ── search + filter ──────────────────────────────────────────────────────────

def sample_rows():
    """A recent unread thread, a closed old one, and a quiet open one."""
    return [
        row("9429159819", "Ramesh", last_at=hours_ago(1), unread=2),
        row("9000000001", "Sita", last_at=hours_ago(30), unread=0,
            meta={"status": "closed"}),
        row("9000000002", "Ramesh", last_at=hours_ago(30), unread=0),
    ]


def test_filter_all_keeps_legacy_status_behaviour():
    rows = sample_rows()
    open_rows = filter_conversations(rows, filter="all", status="open")
    assert {r["phone"] for r in open_rows} == {"9429159819", "9000000002"}
    closed_rows = filter_conversations(rows, filter="all", status="closed")
    assert {r["phone"] for r in closed_rows} == {"9000000001"}
    assert len(filter_conversations(rows, filter="all", status="all")) == 3


def test_filter_unread_keeps_only_threads_with_a_badge():
    rows = filter_conversations(sample_rows(), filter="unread", status="open")
    assert [r["phone"] for r in rows] == ["9429159819"]


def test_filter_repliable_keeps_only_open_windows():
    rows = filter_conversations(sample_rows(), filter="repliable", status="all")
    assert [r["phone"] for r in rows] == ["9429159819"]
    assert all(r["can_reply"] for r in rows)


def test_filter_closed_supersedes_status_without_needing_status_all():
    rows = filter_conversations(sample_rows(), filter="closed", status="open")
    assert [r["phone"] for r in rows] == ["9000000001"]
    assert rows[0]["status"] == "closed"


def test_search_matches_a_name_case_insensitively():
    rows = filter_conversations(sample_rows(), q="rAmEsH", filter="all", status="all")
    assert {r["phone"] for r in rows} == {"9429159819", "9000000002"}


def test_search_matches_a_partial_phone():
    rows = filter_conversations(sample_rows(), q="94291", filter="all", status="all")
    assert [r["phone"] for r in rows] == ["9429159819"]


def test_search_can_be_formatted_like_a_number():
    rows = filter_conversations(sample_rows(), q="+91 9429159819", filter="all", status="all")
    assert [r["phone"] for r in rows] == ["9429159819"]


def test_search_with_no_match_returns_nothing():
    assert filter_conversations(sample_rows(), q="nobody", filter="all", status="all") == []


# ── delivery receipts ────────────────────────────────────────────────────────

def test_receipt_upgrades_sent_to_read():
    built = build_thread(
        [],
        [{"direction": "out", "kind": "message", "text": "Yes", "status": "sent",
          "sent_at": "2026-10-24T10:00:00+05:30", "message_id": "m1"}],
        status_events=[
            {"message_id": "m1", "status": "sent", "received_at": "2026-10-24T10:00:30+05:30"},
            {"message_id": "m1", "status": "read", "received_at": "2026-10-24T10:05:00+05:30"},
        ],
    )
    assert built["messages"][0]["status"] == "read"


def test_latest_receipt_wins_regardless_of_input_order():
    latest = latest_delivery_status([
        {"message_id": "m1", "status": "delivered", "received_at": "2026-10-24T10:03:00+05:30"},
        {"message_id": "m1", "status": "sent", "received_at": "2026-10-24T10:01:00+05:30"},
    ])
    assert latest["m1"]["status"] == "delivered"


def test_failed_receipt_carries_the_error_code():
    built = build_thread(
        [],
        [{"direction": "out", "text": "hi", "status": "sent",
          "sent_at": "2026-10-24T10:00:00+05:30", "message_id": "m1"}],
        status_events=[
            {"message_id": "m1", "status": "failed", "error_code": 131026,
             "error_title": "Message undeliverable", "received_at": "2026-10-24T10:05:00+05:30"},
        ],
    )
    assert built["messages"][0]["status"] == "failed"
    assert built["messages"][0]["error_code"] == 131026


def test_rows_without_a_receipt_keep_their_status():
    built = build_thread(
        [],
        [{"direction": "out", "text": "hi", "status": "sent",
          "sent_at": "2026-10-24T10:00:00+05:30", "message_id": "m1"}],
        status_events=[{"message_id": "other", "status": "read"}],
    )
    assert built["messages"][0]["status"] == "sent"


def test_inbound_rows_never_take_a_receipt_status():
    rows = [{"direction": "in", "message_id": "m1", "status": None}]
    apply_delivery_receipts(rows, [{"message_id": "m1", "status": "read"}])
    assert rows[0]["status"] is None


# ── router: template send ────────────────────────────────────────────────────

def _template(name="order_ready", status="APPROVED", language="en", category="UTILITY"):
    return {
        "name": name, "language": language, "status": status, "category": category,
        "components": [{"type": "BODY", "text": "Your order is ready."}],
    }


def _patch_inbox_db(monkeypatch, wbox, *, optout=None, templates=None, events=None,
                    message_store=None):
    import types

    class FakeOptouts:
        async def find_one(self, *a, **k):
            return optout

    class FakeEvents:
        async def find_one(self, *a, **k):
            return events if events is not None else {
                "received_at": datetime.now(timezone.utc).isoformat()
            }

    class FakeMessages:
        def __init__(self):
            self.docs = []

        async def insert_one(self, doc):
            self.docs.append(doc)

    class FakeConvos:
        async def update_one(self, *a, **k):
            return None

    store = message_store if message_store is not None else FakeMessages()
    db = types.SimpleNamespace(
        whatsapp_optouts=FakeOptouts(),
        whatsapp_events=FakeEvents(),
        whatsapp_messages=store,
        whatsapp_conversations=FakeConvos(),
    )
    monkeypatch.setattr(wbox, "database", types.SimpleNamespace(db=db))
    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    async def fake_list(limit=200):
        return list(templates or [])

    monkeypatch.setattr(wbox, "list_templates", fake_list)
    return store


def _run(coro):
    import asyncio
    return asyncio.run(coro)


def test_template_refused_when_not_approved(monkeypatch):
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    _patch_inbox_db(monkeypatch, wbox, templates=[_template(status="PENDING")])

    with pytest.raises(HTTPException) as exc:
        _run(wbox.send_template(
            "9429159819",
            wbox.TemplateSpec(template_name="order_ready", language="en"),
            {"username": "t"},
        ))
    assert exc.value.status_code == 400
    assert "APPROVED" in str(exc.value.detail)


def test_template_refused_when_missing(monkeypatch):
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    _patch_inbox_db(monkeypatch, wbox, templates=[_template(name="something_else")])

    with pytest.raises(HTTPException) as exc:
        _run(wbox.send_template(
            "9429159819",
            wbox.TemplateSpec(template_name="order_ready", language="en"),
            {"username": "t"},
        ))
    assert exc.value.status_code == 404


def test_template_refused_when_opted_out(monkeypatch):
    from fastapi import HTTPException
    from app.routers import whatsapp_inbox as wbox

    async def boom(limit=200):
        raise AssertionError("must not reach Meta for an opt-out")

    store = _patch_inbox_db(
        monkeypatch, wbox, optout={"phone": "9429159819", "reason": "stop"},
    )
    monkeypatch.setattr(wbox, "list_templates", boom)

    with pytest.raises(HTTPException) as exc:
        _run(wbox.send_template(
            "9429159819",
            wbox.TemplateSpec(template_name="order_ready", language="en"),
            {"username": "t"},
        ))
    assert exc.value.status_code == 400
    assert "opt-out" in str(exc.value.detail).lower()
    assert store.docs == []


def test_approved_template_is_sent_and_stored(monkeypatch):
    from app.routers import whatsapp_inbox as wbox

    store = _patch_inbox_db(
        monkeypatch, wbox, templates=[_template(category="UTILITY")],
    )
    captured = {}

    async def fake_send(payload, tags=None, category=None):
        captured["payload"] = payload
        captured["category"] = category
        return {"message_id": "wamid.TEST"}

    monkeypatch.setattr(wbox, "send", fake_send)

    result = _run(wbox.send_template(
        "9429159819",
        wbox.TemplateSpec(
            template_name="order_ready", language="en", parameters=["Ramesh"],
        ),
        {"username": "tester"},
    ))

    assert result["sent"] is True
    assert result["message_id"] == "wamid.TEST"
    assert captured["category"] == "UTILITY"
    assert captured["payload"]["template"]["name"] == "order_ready"
    assert store.docs[0]["direction"] == "out"
    assert store.docs[0]["kind"] == "message"
    assert store.docs[0]["status"] == "sent"
    assert store.docs[0]["staff"] == "tester"
    assert store.docs[0]["message_id"] == "wamid.TEST"


# ── router: customer context ─────────────────────────────────────────────────

class _FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *a, **k):
        return self

    def __aiter__(self):
        async def gen():
            for doc in self._docs:
                yield doc
        return gen()


def _patch_invoices(monkeypatch, wbox, docs):
    import types

    def _match(doc, query):
        for key, cond in query.items():
            if key == "$and":
                if not all(_match(doc, sub) for sub in cond):
                    return False
            elif key == "$or":
                if not any(_match(doc, sub) for sub in cond):
                    return False
            elif isinstance(cond, dict):
                for op, val in cond.items():
                    if op == "$in":
                        if doc.get(key) not in val:
                            return False
                    elif op == "$exists":
                        if (key in doc) != bool(val):
                            return False
                    elif op == "$ne":
                        if doc.get(key) == val:
                            return False
                    else:
                        raise AssertionError(f"unsupported op {op}")
            else:
                if doc.get(key) != cond:
                    return False
        return True

    class FakeInvoices:
        def find(self, query=None, *a, **k):
            docs_hit = [d for d in docs if query is None or _match(d, query)]
            return _FakeCursor(docs_hit)

    monkeypatch.setattr(
        wbox, "database", types.SimpleNamespace(db=types.SimpleNamespace(invoices=FakeInvoices()))
    )


def _ctx_request(firm_token=None):
    """L5: get_context resolves the session firm from the request."""
    from types import SimpleNamespace
    headers = {"X-Firm-Token": firm_token} if firm_token else {}
    cookies = {}
    if firm_token:
        from app.utils.security import create_access_token
        cookies["access_token"] = create_access_token({"sub": "owner"})
    return SimpleNamespace(headers=headers, cookies=cookies, query_params={})


def _ie1_ctx_request():
    from app.utils.security import create_access_token
    token = create_access_token({
        "sub": "firm_access", "type": "firm_access",
        "firm_id": "IE1", "firm_username": "owner",
    })
    return _ctx_request(firm_token=token)


def test_context_zeroes_for_an_unknown_number(monkeypatch):
    from app.routers import whatsapp_inbox as wbox

    _patch_invoices(monkeypatch, wbox, [])

    result = _run(wbox.get_context("9429159819", request=_ctx_request(), firm_id="NJ",
                                   current_user={"username": "t"}))
    customer = result["customer"]
    assert customer["invoice_count"] == 0
    assert customer["total_spend"] == 0
    # L5: NJ responses carry no firm_ids key at all.
    assert "firm_ids" not in customer
    assert customer["last_invoice_at"] is None
    assert customer["name"] == ""
    assert customer["city"] == ""


def test_context_nj_sees_only_nj_and_legacy_invoices(monkeypatch):
    """L5: the shared WhatsApp number must not disclose IE1 spend."""
    from app.routers import whatsapp_inbox as wbox

    _patch_invoices(monkeypatch, wbox, [
        {"customer_whatsapp": "9429159819", "customer_name": "Ramesh", "customer_city": "Rajkot",
         "grand_total": 1200.5, "created_at": "2026-10-20T10:00:00+05:30", "firm_id": "NJ"},
        {"customer_whatsapp": "9429159819", "customer_name": "Ramesh", "customer_city": "Rajkot",
         "grand_total": 800, "created_at": "2026-10-24T10:00:00+05:30", "firm_id": "IE1"},
        {"customer_whatsapp": "9429159819", "customer_name": "Ramesh", "customer_city": "Rajkot",
         "grand_total": 100, "created_at": "2026-09-01T10:00:00+05:30"},
    ])

    customer = _run(wbox.get_context("9429159819", request=_ctx_request(), firm_id="NJ",
                                     current_user={"username": "t"}))["customer"]
    assert customer["invoice_count"] == 2  # NJ + legacy untagged
    assert customer["total_spend"] == 1300.5
    assert customer["last_invoice_at"] == "2026-10-20T10:00:00+05:30"
    assert "firm_ids" not in customer
    assert customer["name"] == "Ramesh"


def test_context_ie1_owner_view_sums_invoices_across_firms(monkeypatch):
    from app.routers import whatsapp_inbox as wbox

    _patch_invoices(monkeypatch, wbox, [
        {"customer_whatsapp": "9429159819", "customer_name": "Ramesh", "customer_city": "Rajkot",
         "grand_total": 1200.5, "created_at": "2026-10-20T10:00:00+05:30", "firm_id": "NJ"},
        {"customer_whatsapp": "9429159819", "customer_name": "Ramesh", "customer_city": "Rajkot",
         "grand_total": 800, "created_at": "2026-10-24T10:00:00+05:30", "firm_id": "IE1"},
    ])

    customer = _run(wbox.get_context("9429159819", request=_ie1_ctx_request(), firm_id="IE1",
                                     current_user={"username": "t"}))["customer"]
    assert customer["invoice_count"] == 2
    assert customer["total_spend"] == 2000.5
    assert customer["last_invoice_at"] == "2026-10-24T10:00:00+05:30"
    assert set(customer["firm_ids"]) == {"NJ", "IE1"}
    assert customer["name"] == "Ramesh"
    assert customer["city"] == "Rajkot"


def test_context_never_raises_when_the_query_fails(monkeypatch):
    import types
    from app.routers import whatsapp_inbox as wbox

    class ExplodingInvoices:
        def find(self, *a, **k):
            raise RuntimeError("db down")

    monkeypatch.setattr(
        wbox, "database", types.SimpleNamespace(db=types.SimpleNamespace(invoices=ExplodingInvoices()))
    )

    customer = _run(wbox.get_context("9429159819", request=_ctx_request(), firm_id="NJ",
                                     current_user={"username": "t"}))["customer"]
    assert customer["invoice_count"] == 0
    assert customer["total_spend"] == 0


def test_template_text_fill_matches_what_meta_delivered():
    """Our thread must read like the customer's message, not like template
    source: raw {{1}} in a stored bubble was shown to staff."""
    from app.services.whatsapp_inbox_service import render_template_text

    body = r"Namaskar {{1}}, then {{ 2 }} then {{1}} again"
    filled = render_template_text(body, ["Vraj", "Surat"])
    assert "Namaskar Vraj" in filled
    assert "then Surat then" in filled
    assert "Vraj again" in filled
    assert "{{" not in filled


def test_template_text_without_parameters_is_the_body_verbatim():
    from app.services.whatsapp_inbox_service import render_template_text

    assert render_template_text("Plain body", []) == "Plain body"
    assert render_template_text(None, ["x"]) == ""


# ── AI draft (wacrm parity): drafted, never auto-sent, capped ────────────────

def test_build_draft_prompt_is_a_labelled_transcript():
    from app.services.whatsapp_inbox_service import build_draft_prompt

    prompt = build_draft_prompt(
        [
            {"direction": "in", "text": "22K chain price?"},
            {"direction": "out", "text": "Visit us!"},
        ],
        wa_name="Ramesh",
    )
    assert "Customer: 22K chain price?" in prompt
    assert "Shop: Visit us!" in prompt
    assert "Ramesh" in prompt


def test_build_draft_prompt_skips_media_rows_without_text():
    from app.services.whatsapp_inbox_service import build_draft_prompt

    prompt = build_draft_prompt([{"direction": "in", "text": "", "message_type": "image"}])
    assert "Customer:" not in prompt
    assert "(no messages yet)" in prompt


class _Cursor:
    """find().sort().limit() chain with async iteration, like motor."""

    def __init__(self, rows):
        self._rows = rows

    def sort(self, *a, **k):
        return self

    def limit(self, n):
        self._rows = self._rows[:n]
        return self

    def __aiter__(self):
        async def gen():
            for row in self._rows:
                yield row
        return gen()


class _Coll:
    def __init__(self, one=None, rows=None, count=0):
        self.one, self.rows, self.count = one, rows or [], count
        self.inserted = []

    async def find_one(self, *a, **k):
        return self.one

    def find(self, *a, **k):
        return _Cursor(self.rows)

    async def count_documents(self, *a, **k):
        return self.count

    async def insert_one(self, doc):
        self.inserted.append(doc)


def _run_draft(monkeypatch, *, opted_out=None, recent=0, ai_reply="Namaste!", ai_raises=False):
    import asyncio
    from app.routers import whatsapp_inbox as wbox

    class _Db:
        pass

    db = _Db()
    db.whatsapp_optouts = _Coll(one=opted_out)
    db.whatsapp_ai_drafts = _Coll(count=recent)
    db.whatsapp_events = _Coll(rows=[{"text": "hello", "message_type": "text",
                                      "received_at": "2026-10-26T10:00:00+05:30"}])
    db.whatsapp_messages = _Coll(rows=[])
    db.whatsapp_conversations = _Coll(one={"wa_name": "Ramesh"})

    class _Database:
        pass

    fake_database = _Database()
    fake_database.db = db
    monkeypatch.setattr(wbox, "database", fake_database)
    monkeypatch.setattr(wbox, "meta_configured", lambda: True)

    import app.services.rag_service as rag

    if ai_raises:
        def boom(**kw):
            raise RuntimeError("provider down")
        monkeypatch.setattr(rag, "_openai_text", boom)
    else:
        async def ok(**kw):
            return ai_reply
        monkeypatch.setattr(rag, "_openai_text", ok)

    result = asyncio.run(wbox.draft_reply("9429159819", {"username": "t"}))
    return result, db


def test_draft_returns_the_ai_text_and_logs_the_use(monkeypatch):
    result, db = _run_draft(monkeypatch)
    assert result["draft"] == "Namaste!"
    assert len(db.whatsapp_ai_drafts.inserted) == 1


def test_draft_is_refused_for_opted_out_numbers(monkeypatch):
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _run_draft(monkeypatch, opted_out={"phone": "9429159819"})
    assert exc.value.status_code == 400


def test_draft_hourly_cap_blocks(monkeypatch):
    from app.routers.whatsapp_inbox import DRAFT_HOURLY_CAP
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _run_draft(monkeypatch, recent=DRAFT_HOURLY_CAP)
    assert exc.value.status_code == 429


def test_ai_failure_becomes_502_not_a_crash(monkeypatch):
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _run_draft(monkeypatch, ai_raises=True)
    assert exc.value.status_code == 502
