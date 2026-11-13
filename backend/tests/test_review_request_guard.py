import asyncio
import os
from types import SimpleNamespace

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import pytest
from fastapi import HTTPException

from app.routers import billing


class Coll:
    def __init__(self, doc=None):
        self.doc = doc
        self.queries = []

    async def find_one(self, query, projection=None):
        self.queries.append(query)
        return self.doc

    async def replace_one(self, *args, **kwargs):
        return SimpleNamespace(matched_count=1)


def run(monkeypatch, already_asked):
    invoice = SimpleNamespace(
        get=lambda key, default=None: {
            "id": "inv-1",
            "firm_id": "NJ",
            "status": "Finalized",
            "invoice_number": "NJ/1/INV/0123",
            "customer_name": "Mahek Khokhar",
            "customer_whatsapp": "9898235406",
        }.get(key, default)
    )
    invoices = Coll(invoice)
    reviews = Coll({"sent_at": "2026-10-23T21:00:00+05:30"} if already_asked else None)
    # is_opted_out reads whatsapp_optouts on every send. The stub predates that
    # check, so the fake DB must provide it or the test fails on an AttributeError
    # that has nothing to do with what it is testing. None means "not opted out".
    optouts = Coll(None)
    monkeypatch.setattr(
        billing.database,
        "db",
        SimpleNamespace(invoices=invoices, review_requests=reviews, whatsapp_optouts=optouts),
    )
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm_id, request: firm_id)
    monkeypatch.setattr(billing, "create_audit_log", lambda **kwargs: asyncio.sleep(0))

    calls = []

    async def fake_send(**kwargs):
        calls.append(kwargs)
        return {"campaign": "GOOGLE MAP REVIEWS GUJARATI", "message_id": "abc"}

    # This suite guards the AiSensy lane. Pin the sender so the ambient
    # REVIEW_SENDER (wacrm on the VPS) cannot route the send elsewhere.
    from app.config import Config
    monkeypatch.setattr(Config, "REVIEW_SENDER", "aisensy")

    import app.services.aisensy_service as svc
    monkeypatch.setattr(svc, "send_review_request", fake_send)

    def call():
        return asyncio.run(billing.request_invoice_review(
            invoice_id="inv-1",
            body=billing.ReviewRequest(language="gujarati"),
            request=None,
            current_user={"username": "vraj", "role": "admin"},
        ))

    return call, calls, reviews


def test_second_ask_within_24h_is_refused_before_paying_meta(monkeypatch):
    call, calls, _ = run(monkeypatch, already_asked=True)

    with pytest.raises(HTTPException) as exc:
        call()

    assert exc.value.status_code == 429
    assert "one marketing template per customer per day" in exc.value.detail
    assert calls == []


def test_first_ask_of_the_day_goes_through(monkeypatch):
    call, calls, _ = run(monkeypatch, already_asked=False)

    result = call()

    assert result["sent"] is True
    assert len(calls) == 1
