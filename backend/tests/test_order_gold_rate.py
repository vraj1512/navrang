import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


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

from app.models.order import normalize_purity
from app.routers import orders


@pytest.mark.parametrize("purity", ["20K", "20", "833"])
def test_order_20k_aliases_use_saved_20k_rate(monkeypatch, purity):
    gold_rates = SimpleNamespace(find_one=AsyncMock(return_value={
        "rate_24k": 14426.70,
        "rate_22k": 13272.56,
        "rate_20k": 12839.76,
    }))
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(gold_rates=gold_rates))

    result = asyncio.run(orders.get_rate_for_purity(purity))

    assert result == 12839.76


@pytest.mark.parametrize("purity", ["20K", "20", "833"])
def test_order_20k_aliases_fallback_to_24k_cash_times_89_percent(monkeypatch, purity):
    gold_rates = SimpleNamespace(find_one=AsyncMock(return_value={
        "rate_24k": 14426.70,
        "rate_22k": 13272.56,
        "rate_20k": None,
    }))
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(gold_rates=gold_rates))

    result = asyncio.run(orders.get_rate_for_purity(purity))

    assert result == 12839.76


def test_order_model_normalizes_833_as_20k():
    assert normalize_purity("833") == "20K"


def test_order_rate_lookup_excludes_deleted_rates(monkeypatch):
    gold_rates = SimpleNamespace(find_one=AsyncMock(return_value={
        "rate_24k": 14426.70,
        "rate_22k": 13272.56,
    }))
    monkeypatch.setattr(orders.database, "db", SimpleNamespace(gold_rates=gold_rates))

    asyncio.run(orders.get_rate_for_purity("916"))

    gold_rates.find_one.assert_awaited_once_with(
        {"deleted_at": None},
        sort=[("rate_date", -1)],
    )
