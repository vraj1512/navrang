import asyncio
import os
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

from app.routers import files


def test_unknown_r2_key_is_not_signed(monkeypatch):
    uploads = SimpleNamespace(find_one=AsyncMock(return_value=None))
    monkeypatch.setattr(files.database, "db", SimpleNamespace(file_uploads=uploads))

    with pytest.raises(HTTPException, match="Image not found") as exc_info:
        asyncio.run(files.serve_image("untracked.jpg", current_user={"id": "user-1"}))

    assert exc_info.value.status_code == 404
