"""The card share and the photo download both need image bytes.

/api/images/{key} answers with a 307 to a presigned R2 URL and the bucket sends
no Access-Control-Allow-Origin, so browser code can paint the photo but can
never read it. /api/images/{key}/file streams the same object from our origin.
These tests pin the route's guards and that it really streams the object.
"""
import asyncio
import os
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException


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

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.routers import files


class FakeBody:
    def __init__(self, data: bytes):
        self.data = data

    def iter_chunks(self, chunk_size=65536):
        for start in range(0, len(self.data), chunk_size):
            yield self.data[start:start + chunk_size]


class FakeClient:
    def __init__(self, data: bytes, content_type: str = "image/jpeg"):
        self.data = data
        self.content_type = content_type

    def get_object(self, Bucket, Key):  # noqa: N803 - boto3 keyword names
        return {"Body": FakeBody(self.data), "ContentType": self.content_type}


@pytest.fixture()
def known_object(monkeypatch):
    monkeypatch.setattr(files, "_is_known_object", AsyncMock(return_value=True))


def test_traversal_keys_are_rejected():
    for key in ("..%2Fsecret.jpg", "%2Fetc%2Fpasswd", "a%00b"):
        with pytest.raises(HTTPException) as exc_info:
            asyncio.run(files.stream_image_file(key, current_user={"username": "admin"}))
        assert exc_info.value.status_code == 400


def test_unknown_object_is_not_streamed(monkeypatch):
    monkeypatch.setattr(files, "_is_known_object", AsyncMock(return_value=False))

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(files.stream_image_file("untracked.jpg", current_user={"username": "admin"}))

    assert exc_info.value.status_code == 404


def test_known_object_streams_bytes_with_its_content_type(known_object, monkeypatch):
    payload = b"\xff\xd8\xff" + b"jpeg-body" * 100
    monkeypatch.setattr(files, "get_r2_client", lambda: FakeClient(payload, "image/jpeg"))

    response = asyncio.run(
        files.stream_image_file("20260902_161738_photo.jpg", current_user={"username": "admin"})
    )

    async def collect():
        return b"".join([chunk async for chunk in response.body_iterator])

    assert response.media_type == "image/jpeg"
    assert asyncio.run(collect()) == payload


def test_storage_failure_is_a_404_not_a_500(known_object, monkeypatch):
    class BrokenClient:
        def get_object(self, Bucket, Key):  # noqa: N803
            raise RuntimeError("bucket down")

    monkeypatch.setattr(files, "get_r2_client", lambda: BrokenClient())

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(files.stream_image_file("photo.jpg", current_user={"username": "admin"}))

    assert exc_info.value.status_code == 404
