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


def test_unknown_r2_key_is_not_signed(monkeypatch):
    uploads = SimpleNamespace(find_one=AsyncMock(return_value=None))
    monkeypatch.setattr(files.database, "db", SimpleNamespace(file_uploads=uploads))

    with pytest.raises(HTTPException, match="Image not found") as exc_info:
        asyncio.run(files.serve_image("untracked.jpg", current_user={"id": "user-1"}))

    assert exc_info.value.status_code == 404


def test_legacy_jewellery_image_without_upload_registry_is_signed(monkeypatch):
    uploads = SimpleNamespace(find_one=AsyncMock(return_value=None))
    entries = SimpleNamespace(find_one=AsyncMock(return_value={"_id": "entry-1"}))
    monkeypatch.setattr(
        files.database,
        "db",
        SimpleNamespace(file_uploads=uploads, jewellery_entries=entries),
    )
    monkeypatch.setattr(
        "app.utils.presigned_url_utils.get_presigned_url",
        lambda key, expiration_seconds: f"https://signed.example/{key}?ttl={expiration_seconds}",
    )

    response = asyncio.run(
        files.serve_image(
            "20260112_133642_legacy.jpg",
            current_user={"id": "user-1", "username": "admin"},
        )
    )

    assert response.status_code == 307
    assert response.headers["location"] == "https://signed.example/20260112_133642_legacy.jpg?ttl=300"
    entries.find_one.assert_awaited_once()
