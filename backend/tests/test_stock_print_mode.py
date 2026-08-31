import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import stock


def test_print_mode_update_accepts_json_payload(monkeypatch):
    settings = SimpleNamespace(update_one=AsyncMock())
    monkeypatch.setattr(stock.database, "db", SimpleNamespace(settings=settings))
    audit = AsyncMock()
    monkeypatch.setattr(stock, "create_audit_log", audit)
    monkeypatch.setattr(stock, "get_ist_now_isoformat", lambda: "2026-08-29T18:00:00+05:30")
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))

    result = asyncio.run(
        stock.update_print_mode_setting(
            stock.PrintModeUpdate(enabled=False),
            request,
            current_user={"id": "admin-1", "username": "vraj"},
        )
    )

    assert result["print_mode_enabled"] is False
    settings.update_one.assert_awaited_once_with(
        {"key": "print_mode_enabled"},
        {"$set": {"value": False, "updated_by": "vraj", "updated_at": "2026-08-29T18:00:00+05:30"}},
        upsert=True,
    )
    audit.assert_awaited_once()


def test_print_mode_update_signature_uses_typed_payload():
    import inspect

    parameter = inspect.signature(stock.update_print_mode_setting).parameters["payload"]

    assert parameter.annotation is stock.PrintModeUpdate
