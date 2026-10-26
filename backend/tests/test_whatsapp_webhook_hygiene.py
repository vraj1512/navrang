"""Webhook hygiene: junk in, junk never reaches the inbox.

Two real defects live here.

1. Meta's App Dashboard "Test" button posts sample inbound messages at the live
   webhook. Stored verbatim they appear as fake customers ("test user name",
   number 16315551181) in the shop's real inbox.
2. An inbound record whose text is empty (media or an unsupported type) used to
   be stored and rendered by `build_thread` as an empty "(no text)" bubble.

`parse_webhook` only recognises payloads whose `object` is
"whatsapp_business_account", so every builder below sets exactly that.
"""

import asyncio
import json
import os

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")


# ── fake Mongo surface: records what the handler tried to write ───────────────

class FakeResult:
    matched_count = 0


class FakeCollection:
    def __init__(self):
        self.inserted = []
        self.updates = []
        self.replaced = []

    async def insert_one(self, doc):
        self.inserted.append(dict(doc))
        return FakeResult()

    async def find_one(self, *args, **kwargs):
        return None

    async def update_one(self, query, update, **kwargs):
        self.updates.append((query, update, kwargs))
        return FakeResult()

    async def replace_one(self, query, doc, **kwargs):
        self.replaced.append((query, doc, kwargs))
        return FakeResult()


class FakeDB:
    def __init__(self):
        self.whatsapp_events = FakeCollection()
        self.review_requests = FakeCollection()
        self.whatsapp_conversations = FakeCollection()
        self.whatsapp_optouts = FakeCollection()
        self.whatsapp_numbers = FakeCollection()


class FakeReq:
    headers = {"x-hub-signature-256": "sha256=whatever"}

    def __init__(self, body):
        self._body = body

    async def body(self):
        return self._body


def inbound_payload(wa_id, name, *, msg_type="text", body=None, msg_id="wamid.hygiene.1"):
    """Meta's inbound envelope. `body=None` leaves the message without text."""
    message = {"from": wa_id, "id": msg_id, "timestamp": "1749416383", "type": msg_type}
    if body is not None:
        message[msg_type] = {"body": body}
    return {
        "object": "whatsapp_business_account",
        "entry": [{
            "id": "WABA",
            "changes": [{
                "field": "messages",
                "value": {
                    "messaging_product": "whatsapp",
                    "metadata": {"phone_number_id": "106540352242922"},
                    "contacts": [{"profile": {"name": name}, "wa_id": wa_id}],
                    "messages": [message],
                },
            }],
        }],
    }


def run_webhook(monkeypatch, payload):
    """Drive the real handler with signed-in test doubles."""
    from app.config import Config
    from app.routers import whatsapp_meta
    from app.services import whatsapp_automation_runner

    db = FakeDB()
    replies = []

    async def fake_reply(phone, text):
        replies.append((phone, text))

    monkeypatch.setattr(Config, "META_APP_SECRET", "shhh")
    monkeypatch.setattr(whatsapp_meta, "verify_signature", lambda *_: True)
    monkeypatch.setattr(whatsapp_meta.database, "db", db)
    # The handler imports maybe_auto_reply inside the function; patch the module
    # attribute it resolves at call time.
    monkeypatch.setattr(whatsapp_automation_runner, "maybe_auto_reply", fake_reply)

    result = asyncio.run(
        whatsapp_meta.webhook_receive(FakeReq(json.dumps(payload).encode()))
    )
    return result, db, replies


# ── BUG 1: dashboard test samples never reach the inbox ──────────────────────

def test_dashboard_test_sample_is_ignored_and_nothing_is_stored(monkeypatch):
    payload = inbound_payload("16315551181", "test user name", body="Hello")
    result, db, replies = run_webhook(monkeypatch, payload)

    assert result == {"ok": True, "ignored": True}
    assert db.whatsapp_events.inserted == [], "a test sample must not become an event"
    assert db.whatsapp_conversations.updates == [], "and must not create a conversation"
    assert db.whatsapp_optouts.replaced == []
    assert replies == [], "and must never trigger an auto-reply"
    assert result["ok"] is True


def test_test_profile_marker_is_case_insensitive(monkeypatch):
    payload = inbound_payload("16315551181", "Test User Name", body="hi")
    result, db, _ = run_webhook(monkeypatch, payload)

    assert result["ignored"] is True
    assert db.whatsapp_events.inserted == []


def test_real_indian_inbound_is_still_stored_with_phone_key(monkeypatch):
    payload = inbound_payload("919876543210", "Mahek Khokhar", body="rate please")
    result, db, replies = run_webhook(monkeypatch, payload)

    assert result["ok"] is True
    assert len(db.whatsapp_events.inserted) == 1
    doc = db.whatsapp_events.inserted[0]
    assert doc["phone_key"] == "9876543210"
    assert doc["text"] == "rate please"
    assert doc["message_type"] == "text"
    assert replies == [("919876543210", "rate please")]


def test_genuine_international_inbound_is_not_dropped(monkeypatch):
    """A non-Indian number with a real name is a customer, not a sample: only a
    test profile name may drop a message."""
    payload = inbound_payload("33612345678", "Jean Dupont", body="bonjour")
    result, db, _ = run_webhook(monkeypatch, payload)

    assert result["ok"] is True
    assert len(db.whatsapp_events.inserted) == 1
    assert db.whatsapp_events.inserted[0]["text"] == "bonjour"


# ── BUG 2: a blank inbound must not render as an empty bubble ────────────────

def test_blank_text_inbound_is_stored_and_never_reads_as_no_text(monkeypatch):
    """A body-less event is stored (nothing may vanish from a customer's chat)
    and the renderer describes it honestly instead of '(no text)'.

    Originally the fix was to skip storing, because build_thread made an empty
    bubble. The renderer now labels from message_type, so the store-and-label
    contract replaced the skip: media kept disappearing from live chats while
    AiSensy showed them.
    """
    from app.services.whatsapp_inbox_service import build_thread, message_type_label

    payload = inbound_payload("919876543210", "Mahek Khokhar", msg_type="text", body="")
    result, db, replies = run_webhook(monkeypatch, payload)

    assert result["ok"] is True
    assert len(db.whatsapp_events.inserted) == 1
    assert db.whatsapp_events.inserted[0]["has_body"] is False
    # No text to match, so automation stays out.
    assert replies == []
    # And whatever the renderer shows, it is never the bare "(no text)".
    built = build_thread(db.whatsapp_events.inserted, [])
    label = message_type_label(built["messages"][0]["message_type"])
    assert label != "(no text)"


def test_media_inbound_is_stored_with_its_type_and_labelled(monkeypatch):
    """A customer photo is real conversation content.

    This used to be skipped to avoid an empty bubble, but the owner's feedback
    was blunt: AiSensy shows images and ours showed NOTHING. The renderer now
    labels from message_type (Photo/Reaction) and shows media_url, so the row
    is stored with its flags instead of vanishing.
    """
    payload = inbound_payload("919876543210", "Mahek Khokhar", msg_type="image", body=None)
    result, db, replies = run_webhook(monkeypatch, payload)

    assert result["ok"] is True
    assert len(db.whatsapp_events.inserted) == 1, "the photo must appear in the chat"
    doc = db.whatsapp_events.inserted[0]
    assert doc["message_type"] == "image"
    assert doc["has_body"] is False
    assert doc["text"] in (None, "")
    # The profile name earns its conversation row now that the message exists.
    assert len(db.whatsapp_conversations.updates) == 1
    # No text, so no keyword rule can match: automation still must not run.
    assert replies == [], "no automation attempt for body-less inbound"


def test_media_label_says_what_it_was(monkeypatch):
    from app.services.whatsapp_inbox_service import build_thread, message_type_label

    assert message_type_label("image") == "Photo"
    built = build_thread(
        [{"text": None, "message_id": "m1", "message_type": "image",
          "received_at": "2026-10-26T10:00:00+05:30"}], [])
    assert built["messages"][0]["message_type"] == "image"


def test_text_inbound_does_create_the_conversation_row(monkeypatch):
    """Positive control for the body gate: a real text message still opens the
    conversation with the sender's profile name, otherwise the media fix would
    silently hide genuine customers too."""
    payload = inbound_payload("919876543210", "Mahek Khokhar", body="hello")
    _, db, _ = run_webhook(monkeypatch, payload)

    assert len(db.whatsapp_conversations.updates) == 1
    query, update, kwargs = db.whatsapp_conversations.updates[0]
    # Keyed on the normalised 10 digits: every inbox reader looks up thread_key,
    # so a raw 91... key would hide this doc from list, mark-read and cooldowns.
    assert query["phone"] == "9876543210"
    assert update["$set"]["wa_name"] == "Mahek Khokhar"
    assert kwargs.get("upsert") is True


def test_blank_inbound_presence_is_still_recorded(monkeypatch):
    """Skipping the bubble must not blind us to the fact the number wrote in."""
    payload = inbound_payload("919876543210", "Mahek Khokhar", msg_type="image", body=None)
    _, db, _ = run_webhook(monkeypatch, payload)

    assert db.whatsapp_numbers.updates, "presence bookkeeping still runs"
    query, update, _ = db.whatsapp_numbers.updates[0]
    assert query["phone"] == "9876543210"
    assert update["$set"]["has_whatsapp"] is True


def test_photo_attach_uploads_to_r2_and_stamps_media_url(monkeypatch):
    """The background task that makes an actual picture appear in the chat:
    fetch from Meta (fake here), put to R2, stamp media_url on the event.
    Never raises - it runs detached from the webhook request."""
    import asyncio
    from app.routers import whatsapp_meta

    uploads = {}
    stamps = {}
    registrations = []

    class FakeClient:
        def put_object(self, **kw):
            uploads.update(kw)

    async def fake_fetch(media_id):
        assert media_id == "MEDIA123"
        return b"jpegbytes", "image/jpeg", "jpg"

    class FakeEvents:
        async def update_one(self, q, u):
            stamps.update(u["$set"])

    class FakeFileUploads:
        async def update_one(self, q, u, upsert=False):
            registrations.append(u["$set"])

    monkeypatch.setattr(whatsapp_meta, "fetch_inbound_media", fake_fetch)
    monkeypatch.setattr(whatsapp_meta, "get_r2_client", lambda: FakeClient())

    class FakeDb:
        whatsapp_events = FakeEvents()
        file_uploads = FakeFileUploads()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(whatsapp_meta, "database", FakeDatabase)

    asyncio.run(whatsapp_meta._attach_inbound_media({
        "message_id": "wamid.ABC=+/123",
        "media_id": "MEDIA123",
    }))

    assert uploads["Body"] == b"jpegbytes"
    assert uploads["ContentType"] == "image/jpeg"
    # The key must be filesystem-safe even though message ids contain =+/.
    assert uploads["Key"].startswith("wa_media_")
    assert uploads["Key"].endswith(".jpg")
    assert set(uploads["Key"][9:-4]) <= set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789")
    assert stamps["media_url"] == f"/api/images/{uploads['Key']}"
    assert stamps["media_mime"] == "image/jpeg"
    assert stamps["media_ext"] == "jpg"
    # The upload must be registered: the authenticated /api/images proxy only
    # signs keys listed in file_uploads, which is what makes the photo visible.
    assert registrations and registrations[0]["key"] == uploads["Key"]
    assert registrations[0]["source"] == "whatsapp_inbound"
    assert registrations[0]["content_type"] == "image/jpeg"


def test_photo_attach_survives_a_failed_fetch(monkeypatch):
    import asyncio
    from app.routers import whatsapp_meta

    def exploding_fetch(media_id):
        raise RuntimeError("cdn unreachable")

    monkeypatch.setattr(whatsapp_meta, "fetch_inbound_media", exploding_fetch)
    # Even a synchronously exploding fetch must not escape the detached task.
    asyncio.run(whatsapp_meta._attach_inbound_media(
        {"message_id": "m1", "media_id": "X"}))


def test_status_update_never_reaches_the_inbound_branches(monkeypatch):
    """Regression guard: the hygiene logic is inbound-only; a delivery status
    still stores and still stamps the review request."""
    payload = {
        "object": "whatsapp_business_account",
        "entry": [{
            "id": "WABA",
            "changes": [{
                "field": "messages",
                "value": {
                    "messaging_product": "whatsapp",
                    "metadata": {"phone_number_id": "106540352242922"},
                    "statuses": [{
                        "id": "wamid.status.1",
                        "status": "delivered",
                        "timestamp": "1749416383",
                        "recipient_id": "919876543210",
                    }],
                },
            }],
        }],
    }
    result, db, _ = run_webhook(monkeypatch, payload)

    assert result["ok"] is True
    assert len(db.whatsapp_events.inserted) == 1
    assert db.whatsapp_events.inserted[0]["kind"] == "status"
    assert db.review_requests.updates, "status still stamps the review request"


# ── template lifecycle notices are parsed, not dumped as noise ──────────────

def test_template_status_update_becomes_a_readable_event():
    """Template approve/reject notices used to land as kind 'unhandled' with
    every field None, which rendered as 'No number / Unknown' rows in the
    Status tab's event list."""
    from app.services.meta_whatsapp_service import parse_webhook

    record = parse_webhook({
        "object": "whatsapp_business_account",
        "entry": [{
            "id": "4749047022007824",
            "changes": [{
                "field": "message_template_status_update",
                "value": {
                    "event": "APPROVED",
                    "message_template_name": "sharad_purnima_gu",
                    "message_template_language": "gu",
                    "message_template_id": 123,
                },
            }],
        }],
    })
    assert record["kind"] == "template_status"
    assert record["status"] == "APPROVED"
    assert "sharad_purnima_gu" in record["text"]
    assert "APPROVED" in record["text"]


def test_category_update_with_reason_is_readable():
    from app.services.meta_whatsapp_service import parse_webhook

    record = parse_webhook({
        "object": "whatsapp_business_account",
        "entry": [{
            "id": "4749047022007824",
            "changes": [{
                "field": "template_category_update",
                "value": {
                    "event": "CATEGORY_UPDATE",
                    "message_template_name": "diwali_gujarati",
                    "message_template_language": "gu",
                    "reason": "INCORRECT_CATEGORY",
                },
            }],
        }],
    })
    assert record["kind"] == "template_status"
    assert "INCORRECT_CATEGORY" in record["text"]


def test_genuinely_unknown_change_still_falls_back_to_unhandled():
    from app.services.meta_whatsapp_service import parse_webhook

    record = parse_webhook({
        "object": "whatsapp_business_account",
        "entry": [{
            "id": "4749047022007824",
            "changes": [{
                "field": "unknown_future_field",
                "value": {"metadata": {"phone_number_id": "1387066247820533"}},
            }],
        }],
    })
    assert record["kind"] == "unhandled"
