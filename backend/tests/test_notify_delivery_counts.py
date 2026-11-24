"""Admin notification delivery reports do not confuse storage with push."""
import asyncio
from types import SimpleNamespace

from app import database
from app.utils import notify


def test_admin_delivery_reports_in_app_and_push_separately(monkeypatch):
    class Users:
        def find(self, query, projection):
            assert query["role"] == "admin"
            class Cursor:
                async def to_list(self, length):
                    return [{"id": "owner"}, {"id": "other"}]
            return Cursor()

    monkeypatch.setattr(database, "db", SimpleNamespace(users=Users()))

    async def create(user_id, *args):
        return True

    async def push(user_id, *args, **kwargs):
        return 1 if user_id == "owner" else 0

    monkeypatch.setattr(notify, "create_notification", create)
    monkeypatch.setattr(notify, "send_web_push_to_user", push)
    result = asyncio.run(notify.notify_admins("Alert"))
    assert result == {"admins": 2, "in_app": 2, "push_accepted": 1}


def test_admin_delivery_handles_push_failure(monkeypatch):
    async def create(*args):
        return True

    async def push(*args, **kwargs):
        raise RuntimeError("offline")

    monkeypatch.setattr(notify, "create_notification", create)
    monkeypatch.setattr(notify, "send_web_push_to_user", push)
    assert asyncio.run(notify.notify_user("owner", "Alert")) == {
        "in_app": 1, "push_accepted": 0}
