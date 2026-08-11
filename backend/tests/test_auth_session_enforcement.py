import asyncio
import os
from datetime import datetime, timedelta, timezone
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

from app import dependencies
from app.utils.security import create_access_token, hash_string


def _token() -> str:
    return create_access_token({"sub": "staff"}, expires_delta=timedelta(minutes=30))


def _database(token: str, session: dict | None) -> SimpleNamespace:
    user = {
        "id": "user-1",
        "username": "staff",
        "full_name": "Staff User",
        "role": "staff",
        "is_active": True,
        "deleted_at": None,
    }
    users = SimpleNamespace(find_one=AsyncMock(return_value=user))
    sessions = SimpleNamespace(
        find_one=AsyncMock(return_value=session),
        update_one=AsyncMock(),
    )
    return SimpleNamespace(users=users, sessions=sessions)


def test_untracked_cookie_token_is_rejected(monkeypatch):
    token = _token()
    monkeypatch.setattr(dependencies, "get_database", lambda: _database(token, None))
    monkeypatch.setattr(dependencies, "is_token_blacklisted", AsyncMock(return_value=False))

    with pytest.raises(HTTPException, match="Session is no longer valid") as exc_info:
        asyncio.run(dependencies.validate_authenticated_token(token))

    assert exc_info.value.status_code == 401


def test_active_server_session_is_required_and_accepted(monkeypatch):
    token = _token()
    session = {
        "session_token": hash_string(token)[:16],
        "is_active": True,
        "revoked": False,
        "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=20)).isoformat(),
    }
    database = _database(token, session)
    monkeypatch.setattr(dependencies, "get_database", lambda: database)
    monkeypatch.setattr(dependencies, "is_token_blacklisted", AsyncMock(return_value=False))

    user = asyncio.run(dependencies.validate_authenticated_token(token))

    assert user["id"] == "user-1"
    assert database.sessions.find_one.await_args.args[0] == {
        "user_id": "user-1",
        "session_token": hash_string(token)[:16],
    }


def test_expired_server_session_is_revoked(monkeypatch):
    token = _token()
    session = {
        "session_token": hash_string(token)[:16],
        "is_active": True,
        "revoked": False,
        "expires_at": (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat(),
    }
    database = _database(token, session)
    monkeypatch.setattr(dependencies, "get_database", lambda: database)
    monkeypatch.setattr(dependencies, "is_token_blacklisted", AsyncMock(return_value=False))

    with pytest.raises(HTTPException, match="Session has expired"):
        asyncio.run(dependencies.validate_authenticated_token(token))

    database.sessions.update_one.assert_awaited_once()
