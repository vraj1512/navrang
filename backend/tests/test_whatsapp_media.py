"""Inbound media serving: R2 copy first, Meta fallback, honest 404.

The user-facing bug that prompted these tests: Aman's photo from Oct 24 was
stored as message_type "image" but without a media id (it arrived before media
saving was enabled), and even media that WAS saved could not be served because
the authenticated image proxy only signs keys registered in file_uploads.
"""
import asyncio


import pytest
from fastapi import HTTPException

from app.routers import whatsapp_inbox as inbox


class FakeEvents:
    def __init__(self, doc):
        self.doc = doc

    async def find_one(self, query, projection=None):
        return self.doc


class FakeDb:
    def __init__(self, doc):
        self.whatsapp_events = FakeEvents(doc)


class FakeDatabase:
    def __init__(self, doc):
        self.db = FakeDb(doc)


def run(coro):
    return asyncio.run(coro)


def call(download=0):
    return inbox.get_inbound_media(
        message_id="wamid.TEST", download=download, current_user={"username": "t"}
    )


def _body(response):
    async def collect():
        chunks = []
        async for chunk in response.body_iterator:
            chunks.append(chunk)
        return b"".join(chunks)

    return asyncio.run(collect())


@pytest.fixture
def r2_present(monkeypatch):
    class FakeBody:
        def __init__(self, data):
            self._data = data

        def read(self):
            return self._data

    class FakeClient:
        def get_object(self, **kwargs):
            return {"Body": FakeBody(b"\xff\xd8JPEG"), "ContentType": "image/jpeg"}

    monkeypatch.setattr("app.services.r2_service.get_r2_client", lambda: FakeClient())


def test_serves_the_r2_copy_inline(monkeypatch, r2_present):
    doc = {"message_id": "wamid.TEST", "media_url": "/api/images/wa_media_x.jpg"}
    monkeypatch.setattr(inbox, "database", FakeDatabase(doc))
    response = run(call())
    assert response.media_type == "image/jpeg"
    assert response.headers["content-disposition"] == "inline"
    assert _body(response) == b"\xff\xd8JPEG"


def test_download_sets_an_attachment_filename(monkeypatch, r2_present):
    doc = {"message_id": "wamid.TEST", "media_url": "/api/images/wa_media_x.jpg"}
    monkeypatch.setattr(inbox, "database", FakeDatabase(doc))
    response = run(call(download=1))
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert disposition.endswith('.jpg"')
    assert "whatsapp-" in disposition


def test_falls_back_to_meta_when_r2_fails(monkeypatch):
    def broken_client():
        raise RuntimeError("r2 down")

    monkeypatch.setattr("app.services.r2_service.get_r2_client", broken_client)

    async def fake_fetch(media_id):
        assert media_id == "media-123"
        return b"PNGDATA", "image/png", "png"

    monkeypatch.setattr("app.services.meta_whatsapp_service.fetch_inbound_media", fake_fetch)
    doc = {"message_id": "wamid.TEST", "media_url": "/api/images/wa_media_x.png", "media_id": "media-123"}
    monkeypatch.setattr(inbox, "database", FakeDatabase(doc))
    response = run(call())
    assert response.media_type == "image/png"
    assert _body(response) == b"PNGDATA"


def test_unsaved_legacy_media_is_an_honest_404(monkeypatch):
    doc = {"message_id": "wamid.TEST", "message_type": "image"}
    monkeypatch.setattr(inbox, "database", FakeDatabase(doc))
    with pytest.raises(HTTPException) as exc:
        run(call())
    assert exc.value.status_code == 404
    assert "not saved" in exc.value.detail


def test_unknown_message_is_404(monkeypatch):
    monkeypatch.setattr(inbox, "database", FakeDatabase(None))
    with pytest.raises(HTTPException) as exc:
        run(call())
    assert exc.value.status_code == 404
    assert exc.value.detail == "Message not found."
