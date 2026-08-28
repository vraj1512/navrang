import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app import database
from app.routers.gold_purchase import _insert_deposit_and_cash_flow


def test_deposit_transaction_callback_writes_both_documents_with_session(monkeypatch):
    entries = SimpleNamespace(insert_one=AsyncMock())
    deposits = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(database, "db", SimpleNamespace(cash_flow_entries=entries, cash_deposits=deposits))

    asyncio.run(_insert_deposit_and_cash_flow("session-1", {"id": "cf-1"}, {"id": "dep-1"}))

    entries.insert_one.assert_awaited_once_with({"id": "cf-1"}, session="session-1")
    deposits.insert_one.assert_awaited_once_with({"id": "dep-1"}, session="session-1")


def test_deposit_transaction_callback_does_not_hide_ledger_failure(monkeypatch):
    entries = SimpleNamespace(insert_one=AsyncMock(side_effect=RuntimeError("ledger unavailable")))
    deposits = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(database, "db", SimpleNamespace(cash_flow_entries=entries, cash_deposits=deposits))

    with pytest.raises(RuntimeError, match="ledger unavailable"):
        asyncio.run(_insert_deposit_and_cash_flow("session-1", {"id": "cf-1"}, {"id": "dep-1"}))
    deposits.insert_one.assert_not_awaited()
