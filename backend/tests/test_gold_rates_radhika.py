import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pymongo.errors import DuplicateKeyError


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

from app.routers import gold_rates
from app.models.gold_rate import TodayRateResponse
from app.services.radhika_rate_service import RadhikaRates


def test_radhika_sync_saves_cash_gst_916_and_20k_rates(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:40:50 AM",
        fetched_at="2026-07-22T06:11:00+00:00",
    )
    saved = {
        "id": "rate-1",
        "rate_date": "2026-07-22",
        "cash_10g": live.cash_10g,
        "gst_10g": live.gst_10g,
        "rate_24k": live.rate_24k_cash,
        "rate_24k_gst": live.rate_24k_gst,
        "rate_22k": live.rate_22k,
        "rate_20k": live.rate_20k,
        "rate_18k": round(live.rate_24k_cash * 0.75, 2),
        "rate_14k": round(live.rate_24k_cash * 0.585, 2),
        "source": "radhika_api",
        "source_updated_at": live.source_updated_at,
        "market_name": "Radhika Live",
        "created_by": "admin-1",
        "created_at": "2026-07-22T11:42:00+05:30",
        "updated_at": "2026-07-22T11:42:00+05:30",
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        find_one_and_update=AsyncMock(return_value=saved),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:42:00+05:30")
    monkeypatch.setattr(gold_rates, "invalidate_cache", AsyncMock())
    monkeypatch.setattr(gold_rates, "create_audit_log", AsyncMock())

    result = asyncio.run(gold_rates.sync_radhika_rates(
        {"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert result.rate_24k == 14426.70
    assert result.rate_24k_gst == 14978.70
    assert result.cash_10g == 144267
    assert result.gst_10g == 149787
    assert result.rate_22k == 13272.56
    assert result.rate_20k == 12839.76
    update = collection.find_one_and_update.await_args.args[1]
    write_filter = collection.find_one_and_update.await_args.args[0]
    assert write_filter == {"rate_date": "2026-07-22", "deleted_at": None}
    assert update["$set"]["source"] == "radhika_api"
    assert update["$set"]["cash_10g"] == 144267
    assert update["$set"]["gst_10g"] == 149787
    assert update["$set"]["rate_22k"] == round(update["$set"]["rate_24k"] * 0.92, 2)
    assert update["$set"]["rate_20k"] == round(update["$set"]["rate_24k"] * 0.89, 2)


def test_unchanged_radhika_rates_only_update_check_time(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    existing = {
        "id": "rate-1",
        "rate_date": "2026-07-22",
        "cash_10g": live.cash_10g,
        "gst_10g": live.gst_10g,
        "rate_24k": live.rate_24k_cash,
        "rate_24k_gst": live.rate_24k_gst,
        "rate_22k": live.rate_22k,
        "rate_20k": live.rate_20k,
        "rate_18k": 10820.03,
        "rate_14k": 8439.62,
        "source": "radhika_api",
        "created_by": "admin-1",
        "created_at": "2026-07-22T11:40:00+05:30",
        "updated_at": "2026-07-22T11:40:00+05:30",
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[
            existing,
            existing,
            {**existing, "updated_at": "2026-07-22T11:45:00+05:30"},
        ]),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")
    invalidate = AsyncMock()
    audit = AsyncMock()
    monkeypatch.setattr(gold_rates, "invalidate_cache", invalidate)
    monkeypatch.setattr(gold_rates, "create_audit_log", audit)

    result = asyncio.run(gold_rates.sync_radhika_rates(
        {"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert result.rate_24k == live.rate_24k_cash
    collection.update_one.assert_awaited_once()
    collection.find_one_and_update.assert_not_awaited()


def test_radhika_sync_rejects_extreme_candidate_before_any_database_write(monkeypatch):
    live = RadhikaRates(
        cash_10g=2_000_000,
        gst_10g=2_050_000,
        rate_24k_cash=200_000,
        rate_24k_gst=205_000,
        rate_22k=184_000,
        rate_20k=178_000,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    collection = SimpleNamespace(
        find_one=AsyncMock(),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")

    with pytest.raises(gold_rates.HTTPException) as raised:
        asyncio.run(gold_rates.sync_radhika_rates(
            {"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert raised.value.status_code == 502
    collection.find_one.assert_not_awaited()
    collection.update_one.assert_not_awaited()
    collection.find_one_and_update.assert_not_awaited()


def test_radhika_sync_accepts_normal_change_against_recent_baseline(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    baseline = {
        "rate_date": "2026-07-21",
        "rate_24k": 14000,
        "deleted_at": None,
    }
    saved = {
        "id": "rate-2",
        "rate_date": "2026-07-22",
        "rate_24k": live.rate_24k_cash,
        "rate_24k_gst": live.rate_24k_gst,
        "rate_22k": live.rate_22k,
        "rate_20k": live.rate_20k,
        "rate_18k": round(live.rate_24k_cash * 0.75, 2),
        "rate_14k": round(live.rate_24k_cash * 0.585, 2),
        "source": "radhika_api",
        "market_name": "Radhika Live",
        "created_by": "admin-1",
        "created_at": "2026-07-22T11:45:00+05:30",
        "updated_at": "2026-07-22T11:45:00+05:30",
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, baseline, None]),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(return_value=saved),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")
    monkeypatch.setattr(gold_rates, "invalidate_cache", AsyncMock())
    monkeypatch.setattr(gold_rates, "create_audit_log", AsyncMock())

    result = asyncio.run(gold_rates.sync_radhika_rates(
        {"id": "admin-1", "username": "vraj", "role": "admin"},
    ))

    assert result.rate_24k == live.rate_24k_cash
    collection.find_one_and_update.assert_awaited_once()


def test_radhika_sync_rejects_over_20_percent_anomaly_without_write(monkeypatch):
    live = RadhikaRates(
        cash_10g=180000,
        gst_10g=185000,
        rate_24k_cash=18000,
        rate_24k_gst=18500,
        rate_22k=16560,
        rate_20k=16020,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    baseline = {
        "rate_date": "2026-07-21",
        "rate_24k": 14000,
        "deleted_at": None,
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, baseline]),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")

    with pytest.raises(gold_rates.HTTPException) as raised:
        asyncio.run(gold_rates.sync_radhika_rates(
            {"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert raised.value.status_code == 409
    collection.update_one.assert_not_awaited()
    collection.find_one_and_update.assert_not_awaited()


def test_radhika_sync_delete_race_returns_conflict_without_restoring_rate(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    baseline = {
        "rate_date": "2026-07-21",
        "rate_24k": 14000,
        "deleted_at": None,
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, baseline, None]),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(side_effect=DuplicateKeyError("rate_date conflict")),
    )
    invalidate = AsyncMock()
    audit = AsyncMock()
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")
    monkeypatch.setattr(gold_rates, "invalidate_cache", invalidate)
    monkeypatch.setattr(gold_rates, "create_audit_log", audit)

    with pytest.raises(gold_rates.HTTPException) as raised:
        asyncio.run(gold_rates.sync_radhika_rates(
            {"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert raised.value.status_code == 409
    write_filter = collection.find_one_and_update.await_args.args[0]
    assert write_filter == {"rate_date": "2026-07-22", "deleted_at": None}
    invalidate.assert_not_awaited()
    audit.assert_not_awaited()


def test_radhika_sync_never_restores_a_deleted_daily_rate(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value={"rate_date": "2026-07-22", "deleted_at": "deleted"}),
        update_one=AsyncMock(),
        find_one_and_update=AsyncMock(),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(gold_rates, "get_ist_now", lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)))

    try:
        asyncio.run(gold_rates.sync_radhika_rates(
            {"id": "admin-1", "username": "vraj", "role": "admin"},
        ))
        assert False, "deleted rate should block automatic restoration"
    except gold_rates.HTTPException as exc:
        assert exc.status_code == 409

    collection.update_one.assert_not_awaited()
    collection.find_one_and_update.assert_not_awaited()


def test_today_rate_helper_uses_saved_20k_then_cash_89_percent_fallback():
    response = TodayRateResponse(
        date="2026-07-22",
        rate_24k=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        market_name="Radhika Live",
        last_updated="2026-07-22T11:42:00+05:30",
        source="radhika_api",
    )

    assert response.get_rate("21K") == 12623.36
    assert response.get_rate("875") == 12623.36
    assert response.get_rate("87.5") == 12623.36
    assert response.get_rate("20K") == 12839.76
    assert response.get_rate("833") == 12839.76

    response.rate_20k = None
    assert response.get_rate("20") == 12839.76


def test_public_833_lookup_uses_ist_today_and_saved_20k(monkeypatch):
    collection = SimpleNamespace(find_one=AsyncMock(return_value={
        "rate_date": "2026-07-23",
        "rate_24k": 14426.70,
        "rate_22k": 13272.56,
        "rate_20k": 12839.76,
        "source": "radhika_api",
        "market_name": "Radhika Live",
    }))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(
        gold_rates,
        "get_ist_now",
        lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 23)),
    )

    result = asyncio.run(gold_rates.get_rate_for_purity("833", None, {}))

    assert result["purity"] == "20K"
    assert result["rate_per_gram"] == 12839.76
    collection.find_one.assert_awaited_once_with({
        "rate_date": "2026-07-23",
        "deleted_at": None,
    })


def test_public_875_lookup_derives_rounded_21k_rate(monkeypatch):
    collection = SimpleNamespace(find_one=AsyncMock(return_value={
        "rate_date": "2026-07-23",
        "rate_24k": 14426.70,
        "rate_22k": 13272.56,
        "rate_20k": 12839.76,
        "source": "radhika_api",
        "market_name": "Radhika Live",
    }))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(
        gold_rates,
        "get_ist_now",
        lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 23)),
    )

    result = asyncio.run(gold_rates.get_rate_for_purity("875", None, {}))

    assert result["purity"] == "21K"
    assert result["rate_per_gram"] == 12623.36


def test_manual_sync_skips_when_five_minute_worker_holds_lock(monkeypatch):
    redis = SimpleNamespace(
        set=AsyncMock(return_value=False),
        eval=AsyncMock(),
    )
    sync = AsyncMock()
    monkeypatch.setattr(gold_rates.cache_service, "redis_client", redis)
    monkeypatch.setattr(gold_rates, "sync_radhika_rates", sync)

    with pytest.raises(gold_rates.HTTPException) as raised:
        asyncio.run(gold_rates.sync_radhika_live_rates.__wrapped__(
            request=None,
            current_user={"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert raised.value.status_code == 409
    sync.assert_not_awaited()
    redis.eval.assert_not_awaited()


def test_existing_rate_sync_uses_observed_revision(monkeypatch):
    live = RadhikaRates(
        cash_10g=144267,
        gst_10g=149787,
        rate_24k_cash=14426.70,
        rate_24k_gst=14978.70,
        rate_22k=13272.56,
        rate_20k=12839.76,
        source_updated_at="7/22/2026 11:45:50 AM",
        fetched_at="2026-07-22T06:15:00+00:00",
    )
    existing = {
        "id": "rate-1",
        "rate_date": "2026-07-22",
        "rate_24k": 14000,
        "rate_24k_gst": 14500,
        "rate_22k": 12880,
        "rate_20k": 12460,
        "updated_at": "2026-07-22T11:40:00+05:30",
        "deleted_at": None,
    }
    collection = SimpleNamespace(
        find_one=AsyncMock(side_effect=[existing, None, None]),
        find_one_and_update=AsyncMock(return_value=None),
    )
    monkeypatch.setattr(gold_rates, "_load_radhika_live_rates", AsyncMock(return_value=live))
    monkeypatch.setattr(gold_rates.database, "db", SimpleNamespace(gold_rates=collection))
    monkeypatch.setattr(
        gold_rates,
        "get_ist_now",
        lambda: SimpleNamespace(date=lambda: __import__("datetime").date(2026, 7, 22)),
    )
    monkeypatch.setattr(gold_rates, "get_ist_now_isoformat", lambda: "2026-07-22T11:45:00+05:30")

    with pytest.raises(gold_rates.HTTPException) as raised:
        asyncio.run(gold_rates.sync_radhika_rates(
            {"id": "admin-1", "username": "vraj", "role": "admin"},
        ))

    assert raised.value.status_code == 409
    write_filter = collection.find_one_and_update.await_args.args[0]
    assert write_filter == {
        "rate_date": "2026-07-22",
        "deleted_at": None,
        "id": "rate-1",
        "updated_at": "2026-07-22T11:40:00+05:30",
    }
    assert collection.find_one_and_update.await_args.kwargs["upsert"] is False
