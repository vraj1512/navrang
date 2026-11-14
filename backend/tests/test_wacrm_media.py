"""WACRM media endpoints: shared-secret auth + provider delegation.

The WhatsApp bot sends customer photos and voice notes here. Two
contracts matter and are pinned below:

  - AUTH: no secret / wrong secret must never reach the AI providers.
    An unset server secret disables the feature (503), it does not open
    it. This is a public-prefix route, so the per-route check IS the
    security boundary.
  - DELEGATION: the endpoints reuse detect_jewelry_type / transcribe_audio
    unchanged (the ERP owns the providers and their keys). The services
    are stubbed here; the live provider path is verified against the real
    API after deploy, not in unit tests.
"""
import io
import os
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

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

from app.routers import wacrm_media


SECRET = "test-shared-secret"


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("WACRM_RATE_SYNC_SECRET", SECRET)
    app = FastAPI()
    app.include_router(wacrm_media.router, prefix="/api")
    return TestClient(app)


def _png():
    return ("image", ("photo.jpg", io.BytesIO(b"\xff\xd8fake-jpeg"), "image/jpeg"))


def _ogg():
    return ("audio", ("voice.ogg", io.BytesIO(b"OggSfake-audio"), "audio/ogg"))


def test_vision_rejects_missing_secret(client, monkeypatch):
    spy = AsyncMock()
    monkeypatch.setattr(wacrm_media, "detect_jewelry_type", spy)
    res = client.post("/api/wacrm-media/vision", files=[_png()])
    assert res.status_code == 401
    spy.assert_not_awaited()


def test_vision_rejects_wrong_secret(client, monkeypatch):
    spy = AsyncMock()
    monkeypatch.setattr(wacrm_media, "detect_jewelry_type", spy)
    res = client.post(
        "/api/wacrm-media/vision",
        files=[_png()],
        headers={"x-erp-secret": "wrong"},
    )
    assert res.status_code == 401
    spy.assert_not_awaited()


def test_vision_disabled_when_server_secret_unset(client, monkeypatch):
    monkeypatch.delenv("WACRM_RATE_SYNC_SECRET", raising=False)
    spy = AsyncMock()
    monkeypatch.setattr(wacrm_media, "detect_jewelry_type", spy)
    res = client.post(
        "/api/wacrm-media/vision",
        files=[_png()],
        headers={"x-erp-secret": SECRET},
    )
    assert res.status_code == 503
    spy.assert_not_awaited()


def test_vision_delegates_to_detect_jewelry_type(client, monkeypatch):
    result = {
        "item_type": "mangalsutra",
        "description": "Black-bead chain with gold pendant",
        "estimated_weight_grams": 45.0,
        "purity_estimate": "22K",
        "confidence": 0.8,
        "provider": "openai",
    }
    spy = AsyncMock(return_value=result)
    monkeypatch.setattr(wacrm_media, "detect_jewelry_type", spy)
    res = client.post(
        "/api/wacrm-media/vision",
        files=[_png()],
        headers={"x-erp-secret": SECRET},
    )
    assert res.status_code == 200
    assert res.json() == result
    spy.assert_awaited_once()
    # The uploaded bytes reached the service as an UploadFile.
    upload = spy.await_args.args[0]
    assert upload.filename == "photo.jpg"


def test_transcribe_rejects_missing_secret(client, monkeypatch):
    spy = AsyncMock()
    monkeypatch.setattr(wacrm_media, "transcribe_audio", spy)
    res = client.post("/api/wacrm-media/transcribe", files=[_ogg()])
    assert res.status_code == 401
    spy.assert_not_awaited()


def test_transcribe_delegates_with_language(client, monkeypatch):
    result = {
        "transcription": "બાવન ગ્રામ ની ચેન જોઈએ છે",
        "language": "gujarati",
        "provider": "openai",
        "duration_seconds": 6.0,
    }
    spy = AsyncMock(return_value=result)
    monkeypatch.setattr(wacrm_media, "transcribe_audio", spy)
    res = client.post(
        "/api/wacrm-media/transcribe",
        files=[_ogg()],
        data={"language": "gujarati"},
        headers={"x-erp-secret": SECRET},
    )
    assert res.status_code == 200
    assert res.json() == result
    assert spy.await_args.args[1] == "gujarati"


def test_transcribe_defaults_unknown_language_to_gujarati(client, monkeypatch):
    spy = AsyncMock(return_value={"transcription": "ok"})
    monkeypatch.setattr(wacrm_media, "transcribe_audio", spy)
    res = client.post(
        "/api/wacrm-media/transcribe",
        files=[_ogg()],
        data={"language": "klingon"},
        headers={"x-erp-secret": SECRET},
    )
    assert res.status_code == 200
    assert spy.await_args.args[1] == "gujarati"


def test_middleware_allowlists_the_prefix():
    # The route checks the secret itself; the middleware must let the
    # request through to it (same pattern as /api/v1/).
    from app.middleware.auth_middleware import _is_public_path

    assert _is_public_path("/api/wacrm-media/vision")
    assert _is_public_path("/api/wacrm-media/transcribe")
