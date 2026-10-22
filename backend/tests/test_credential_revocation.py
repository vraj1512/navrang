"""A password change must not leave a biometric shortcut behind.

WebAuthn login never checked credentials_invalidated_at, so an authenticator
enrolled before a reset kept working after the password was changed.
"""
import asyncio
from types import SimpleNamespace

from app.routers import users


class _Recorder:
    def __init__(self, name, sink):
        self.name = name
        self.sink = sink

    async def update_many(self, flt, update):
        self.sink[self.name] = (flt, update)

    async def delete_many(self, flt):
        self.sink[self.name] = flt

    async def update_one(self, flt, update):
        self.sink[self.name] = (flt, update)


def _fake_database(sink):
    return SimpleNamespace(db=SimpleNamespace(
        sessions=_Recorder("sessions", sink),
        webauthn_credentials=_Recorder("webauthn", sink),
        users=_Recorder("users", sink),
    ))


def test_password_change_drops_biometric_credentials(monkeypatch):
    sink = {}
    monkeypatch.setattr(users, "database", _fake_database(sink))

    asyncio.run(users._revoke_login_credentials("u1", "password_changed"))

    sessions_filter, sessions_update = sink["sessions"]
    assert sessions_filter == {"user_id": "u1", "is_active": True}
    assert sessions_update["$set"]["revoke_reason"] == "password_changed"
    assert sessions_update["$set"]["revoked"] is True

    assert sink["webauthn"] == {"user_id": "u1"}

    users_filter, users_update = sink["users"]
    assert users_filter == {"id": "u1"}
    assert users_update["$set"] == {"webauthn_credentials": [], "biometric_enabled": False}
