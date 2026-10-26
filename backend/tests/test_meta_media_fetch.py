"""Cloud API media fetch: both hops must carry the bearer token.

Real incident: every inbound photo silently failed because the second hop
(the download URL returned by /{media-id}) was fetched WITHOUT the
Authorization header. Meta answers that hop with 401, the background task
swallowed it, and the inbox showed only the "Photo" label. Aman's October 24
photo was the first real one and became the bug report.
"""
import asyncio

import httpx

from app.services import meta_whatsapp_service as svc


def test_download_hop_carries_the_token(monkeypatch):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(
            (str(request.url), request.headers.get("authorization"))
        )
        if request.url.path.endswith("/MEDIA42"):
            return httpx.Response(
                200,
                json={"url": "https://lookaside.example/media/xyz", "mime_type": "image/jpeg"},
            )
        if str(request.url) == "https://lookaside.example/media/xyz":
            return httpx.Response(200, content=b"\xff\xd8REALJPEG", headers={"Content-Type": "image/jpeg"})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)

    real_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        kwargs["transport"] = transport
        return real_client(*args, **kwargs)

    monkeypatch.setattr(svc.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(svc, "meta_configured", lambda: True)
    monkeypatch.setattr(svc.Config, "META_ACCESS_TOKEN", "TOKEN123")

    fetched = asyncio.run(svc.fetch_inbound_media("MEDIA42"))
    assert fetched is not None
    content, mime, ext = fetched
    assert content == b"\xff\xd8REALJPEG"
    assert mime == "image/jpeg"
    assert ext == "jpg"
    # Both hops must send the token; the download hop is the one that 401s
    # without it.
    assert len(calls) == 2
    assert calls[0][1] == "Bearer TOKEN123"
    assert calls[1][1] == "Bearer TOKEN123"


def test_download_401_is_reported_not_swallowed_silently(monkeypatch, caplog):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/MEDIA9"):
            return httpx.Response(
                200, json={"url": "https://lookaside.example/nope", "mime_type": "image/png"}
            )
        return httpx.Response(401)

    real_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(svc.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(svc, "meta_configured", lambda: True)
    monkeypatch.setattr(svc.Config, "META_ACCESS_TOKEN", "TOKEN123")

    with caplog.at_level("WARNING"):
        assert asyncio.run(svc.fetch_inbound_media("MEDIA9")) is None
    assert any("media download failed" in r.message or "media download failed" in str(r.msg) for r in caplog.records)
