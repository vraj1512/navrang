"""Payload shapes are asserted against Meta's documented request format.

These builders are pure functions so they can be verified without a token: a
wrong `type` or a missing `interactive.action` only ever fails on a live
customer otherwise.
"""

import hashlib
import hmac
import json

import pytest
import os

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.meta_whatsapp_service import (
    cta_url_payload,
    flow_payload,
    image_payload,
    list_payload,
    location_payload,
    meta_configured,
    parse_webhook,
    reply_buttons_payload,
    template_payload,
    text_payload,
    to_e164,
    verify_signature,
)


# ── phone format: Meta prepends our country code when + is missing ────────────

def test_ten_digit_indian_number_gets_plus_91():
    assert to_e164("9876543210") == "+919876543210"


def test_existing_country_code_is_not_doubled():
    assert to_e164("+919876543210") == "+919876543210"
    assert to_e164("919876543210") == "+919876543210"


def test_landline_style_zero_prefix_is_stripped():
    assert to_e164("09876543210") == "+919876543210"


# ── message payloads match Meta's documented body ─────────────────────────────

def test_text_payload_shape():
    p = text_payload("9876543210", "Hello", preview_url=True)
    assert p["messaging_product"] == "whatsapp"
    assert p["recipient_type"] == "individual"
    assert p["to"] == "+919876543210"
    assert p["type"] == "text"
    assert p["text"] == {"preview_url": True, "body": "Hello"}


def test_template_payload_with_parameters():
    p = template_payload("9876543210", "payment_link", "hi", ["Namaste", "1000"])
    assert p["type"] == "template"
    assert p["template"]["name"] == "payment_link"
    assert p["template"]["language"]["code"] == "hi"
    assert p["template"]["components"][0]["type"] == "body"
    assert [x["text"] for x in p["template"]["components"][0]["parameters"]] == ["Namaste", "1000"]


def test_cta_url_button_payload():
    p = cta_url_payload("9876543210", "Your bill is ready", "View bill", "https://x/b/1")
    assert p["type"] == "interactive"
    assert p["interactive"]["type"] == "cta_url"
    assert p["interactive"]["action"]["name"] == "cta_url"
    assert p["interactive"]["action"]["display_text"] == "View bill"
    assert p["interactive"]["action"]["url"] == "https://x/b/1"


def test_reply_buttons_cap_at_three_per_metas_rule():
    many = [{"id": f"b{i}", "title": f"T{i}"} for i in range(5)]
    p = reply_buttons_payload("9876543210", "Pay now?", many)
    buttons = p["interactive"]["action"]["buttons"]
    assert len(buttons) == 3
    assert buttons[0] == {"type": "reply", "id": "b0", "title": "T0"}


def test_list_payload_sections_survive_untouched():
    sections = [{"title": "Help", "rows": [{"id": "rate", "title": "Gold rate"}]}]
    p = list_payload("9876543210", "Pick one", "Menu", sections)
    assert p["interactive"]["type"] == "list"
    assert p["interactive"]["action"]["button"] == "Menu"
    assert p["interactive"]["action"]["sections"] == sections


def test_image_payload_uses_link_key():
    p = image_payload("9876543210", "https://cdn/x.jpg", "A ring")
    assert p["type"] == "image"
    assert p["image"] == {"link": "https://cdn/x.jpg", "caption": "A ring"}


def test_location_payload_coordinates():
    p = location_payload("9876543210", 23.0225, 72.5714, "Navrang", "Junagadh")
    assert p["location"] == {"latitude": 23.0225, "longitude": 72.5714,
                             "name": "Navrang", "address": "Junagadh"}


def test_flow_payload_keeps_flow_id():
    p = flow_payload("9876543210", "Book appointment", "flow-42")
    assert p["interactive"]["action"]["name"] == "flow"
    assert p["interactive"]["action"]["flow_id"] == "flow-42"


def test_payloads_serialize_to_json():
    for p in (text_payload("1", "x"), cta_url_payload("1", "b", "t", "u")):
        assert json.loads(json.dumps(p)) == p


# ── webhook signature (Meta: X-Hub-Signature-256) ─────────────────────────────

def test_signature_matches_meta_algorithm(monkeypatch):
    from app.config import Config
    monkeypatch.setattr(Config, "META_APP_SECRET", "shhh")
    body = b'{"object":"whatsapp_business_account"}'
    digest = hmac.new(b"shhh", body, hashlib.sha256).hexdigest()
    assert verify_signature(f"sha256={digest}", body) is True


def test_wrong_signature_is_rejected(monkeypatch):
    from app.config import Config
    monkeypatch.setattr(Config, "META_APP_SECRET", "shhh")
    assert verify_signature("sha256=deadbeef", b"{}") is False
    assert verify_signature("", b"{}") is False


def test_no_secret_fails_closed(monkeypatch):
    from app.config import Config
    monkeypatch.setattr(Config, "META_APP_SECRET", "")
    # Fail closed: an unset secret must never accept any signature. The
    # webhook route 503s before this is reached; other callers get False.
    assert verify_signature("sha256=nope", b"{}") is False
    assert verify_signature("", b"{}") is False


# ── webhook parsing: Meta sends two shapes on one field ───────────────────────

STATUS_PAYLOAD = {
    "object": "whatsapp_business_account",
    "entry": [{
        "id": "102290129340398",
        "changes": [{
            "field": "messages",
            "value": {
                "messaging_product": "whatsapp",
                "metadata": {"phone_number_id": "106540352242922"},
                "statuses": [{
                    "id": "wamid.HBgLMTY0Njcw",
                    "status": "failed",
                    "timestamp": "1749416383",
                    "recipient_id": "919876543210",
                    "errors": [{"code": 131026, "title": "Message undeliverable"}],
                }],
            },
        }],
    }],
}

INBOUND_PAYLOAD = {
    "object": "whatsapp_business_account",
    "entry": [{
        "id": "102290129340398",
        "changes": [{
            "field": "messages",
            "value": {
                "messaging_product": "whatsapp",
                "metadata": {"phone_number_id": "106540352242922"},
                "contacts": [{"profile": {"name": "Mahek Khokhar"}, "wa_id": "919876543210"}],
                "messages": [{
                    "from": "919876543210",
                    "id": "wamid.HBg1NjQ2",
                    "timestamp": "1749416383",
                    "type": "text",
                    "text": {"body": "STOP"},
                }],
            },
        }],
    }],
}


def test_status_payload_reports_the_failure_code_that_was_invisible_before():
    rec = parse_webhook(STATUS_PAYLOAD)
    assert rec["kind"] == "status"
    assert rec["status"] == "failed"
    assert rec["error_code"] == 131026
    assert rec["message_id"] == "wamid.HBgLMTY0Njcw"
    assert rec["phone"] == "919876543210"


def test_inbound_payload_carries_customer_text_and_name():
    rec = parse_webhook(INBOUND_PAYLOAD)
    assert rec["kind"] == "inbound"
    assert rec["text"] == "STOP"
    assert rec["profile_name"] == "Mahek Khokhar"
    assert rec["message_type"] == "text"


def test_unknown_object_is_ignored():
    assert parse_webhook({"object": "page"})["kind"] is None


# ── configuration gate ────────────────────────────────────────────────────────

def test_direct_lane_is_inert_until_both_credentials_exist(monkeypatch):
    from app.config import Config
    monkeypatch.setattr(Config, "META_ACCESS_TOKEN", "")
    monkeypatch.setattr(Config, "META_PHONE_NUMBER_ID", "")
    assert meta_configured() is False
    monkeypatch.setattr(Config, "META_ACCESS_TOKEN", "EAAabc")
    monkeypatch.setattr(Config, "META_PHONE_NUMBER_ID", "")
    assert meta_configured() is False
    monkeypatch.setattr(Config, "META_PHONE_NUMBER_ID", "12345")
    assert meta_configured() is True


def test_country_code_is_never_stripped():
    """Regression: a 12-digit number already carries 91 and must keep it."""
    assert to_e164("+919876543210") == "+919876543210"
    assert to_e164("919876543210") == "+919876543210"
    assert to_e164("9876543210") == "+919876543210"
    assert to_e164("09876543210") == "+919876543210"


def test_webhook_refuses_when_no_app_secret_is_configured(monkeypatch):
    """With no secret, anyone could post a fake 'delivered' and stamp it on a
    real review request. Refuse instead of guessing."""
    from fastapi import HTTPException
    from app.config import Config
    from app.routers import whatsapp_meta

    monkeypatch.setattr(Config, "META_APP_SECRET", "")
    monkeypatch.setattr(whatsapp_meta, "verify_signature", lambda *_: True)

    class FakeReq:
        async def body(self):
            return b"{}"

    import asyncio
    with pytest.raises(HTTPException) as exc:
        asyncio.run(whatsapp_meta.webhook_receive(FakeReq()))
    assert exc.value.status_code == 503


def test_webhook_rejects_a_bad_signature(monkeypatch):
    from fastapi import HTTPException
    from app.config import Config
    from app.routers import whatsapp_meta

    monkeypatch.setattr(Config, "META_APP_SECRET", "shhh")

    class FakeReq:
        headers = {"x-hub-signature-256": "sha256=bad"}
        async def body(self):
            return b"{}"

    import asyncio
    with pytest.raises(HTTPException) as exc:
        asyncio.run(whatsapp_meta.webhook_receive(FakeReq()))
    assert exc.value.status_code == 401


def test_webhook_verify_returns_raw_challenge_not_json(monkeypatch):
    """Meta refuses a JSON-quoted challenge: 'callback URL or verify token
    couldn't be validated'. It must be text/plain with the bare value."""
    import asyncio
    from app.config import Config
    from app.routers import whatsapp_meta

    monkeypatch.setattr(Config, "META_WEBHOOK_VERIFY_TOKEN", "s3cret")

    class FakeReq:
        query_params = {
            "hub.mode": "subscribe",
            "hub.verify_token": "s3cret",
            "hub.challenge": "1158201444",
        }

    resp = asyncio.run(whatsapp_meta.webhook_verify(FakeReq()))
    assert resp.status_code == 200
    assert resp.media_type == "text/plain"
    assert resp.body == b"1158201444"


def _registry_cases():
    """The only three signals that prove WhatsApp presence or its absence."""
    return [
        # inbound carries the profile name Meta never gives us outbound
        ("inbound with name", {"kind": "inbound", "profile_name": "Mahek Parmar",
                               "phone": "919429159819"}, True, "Mahek Parmar"),
        ("delivered proves presence", {"kind": "status", "status": "delivered",
                                       "phone": "919429159819"}, True, None),
        ("read proves presence", {"kind": "status", "status": "read",
                                  "phone": "919429159819"}, True, None),
        ("131026 = undeliverable, not absent", {"kind": "status", "status": "failed", "error_code": 131026,
                                      "phone": "919429159819"}, "undeliverable", None),
    ]


def test_presence_rules_are_narrow(monkeypatch):
    """Presence is only claimed from a signal that actually proves it."""
    from app.routers import whatsapp_meta

    stored = {}
    query = {}

    class FakeColl:
        async def update_one(self, q, update, **kw):
            query.clear()
            query.update(q)
            stored.clear()
            stored.update(update["$set"])

    monkeypatch.setattr(whatsapp_meta.database, "db",
                        type("D", (), {"whatsapp_numbers": FakeColl()})())

    # 131026 means unreachable; a different failure proves nothing at all
    for label, record, expect_presence, expect_name in _registry_cases():
        stored.clear()
        import asyncio as aio
        aio.run(whatsapp_meta._remember_number(record))
        if expect_presence == "undeliverable":
            # Meta keeps 131026 vague: blocked and unregistered look identical.
            assert "has_whatsapp" not in stored, label
            assert stored.get("undeliverable") is True, label
        else:
            assert stored.get("has_whatsapp") is expect_presence, label
        if expect_name:
            assert stored.get("wa_name") == expect_name, label
        # the phone is the lookup key, kept in the query not the update
        assert query["phone"] == "9429159819", label

    stored.clear()
    import asyncio as aio
    aio.run(whatsapp_meta._remember_number(
        {"kind": "status", "status": "failed", "error_code": 409, "phone": "919429159819"}))
    assert "has_whatsapp" not in stored, "an unrelated failure proves nothing about presence"
    assert "undeliverable" not in stored, "131026 is the only undeliverable code we know"


def test_lookup_rejects_bad_format_before_touching_meta(monkeypatch):
    import asyncio
    from app.routers import whatsapp_meta

    monkeypatch.setattr(whatsapp_meta, "require_billing_view", lambda: None)

    class Coll:
        async def find_one(self, *a, **k):
            raise AssertionError("must not query for an invalid number")

    monkeypatch.setattr(whatsapp_meta.database, "db",
                        type("D", (), {"whatsapp_numbers": Coll(), "whatsapp_optouts": Coll()})())

    out = asyncio.run(whatsapp_meta.whatsapp_lookup(phone="12345"))
    assert out["valid"] is False
    assert out["has_whatsapp"] is None


def test_marketing_routes_to_mm_only_when_enabled(monkeypatch):
    """Marketing goes to /marketing_messages only after the terms are accepted;
    sending there first is rejected by Meta with 131063."""
    from app.config import Config
    from app.services import meta_whatsapp_service as svc

    seen = {}

    class FakeResp:
        status_code = 200
        text = '{"messages":[{"id":"wamid.x"}],"contacts":[{"wa_id":"919429159819"}]}'

    class FakeClient:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, url, **k):
            seen["url"] = url
            return FakeResp()

    monkeypatch.setattr(svc, "meta_configured", lambda: True)
    monkeypatch.setattr(svc, "_pair_pace", lambda: _noop())
    monkeypatch.setattr(svc.httpx, "AsyncClient", FakeClient)

    import asyncio

    # flag OFF: even a marketing template must stay on /messages
    monkeypatch.setattr(Config, "META_MM_API_ENABLED", False)
    asyncio.run(svc.send({"type": "template"}, category="marketing"))
    assert seen["url"].endswith("/messages"), seen["url"]

    # flag ON: marketing moves, utility does not
    monkeypatch.setattr(Config, "META_MM_API_ENABLED", True)
    asyncio.run(svc.send({"type": "template"}, category="marketing"))
    assert seen["url"].endswith("/marketing_messages"), seen["url"]

    asyncio.run(svc.send({"type": "template"}, category="utility"))
    assert seen["url"].endswith("/messages"), seen["url"]

    # no category declared -> stays on /messages (safe default)
    asyncio.run(svc.send({"type": "text"}))
    assert seen["url"].endswith("/messages"), seen["url"]


async def _noop():
    return 0.0
