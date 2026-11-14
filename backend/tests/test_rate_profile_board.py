"""Public rate board endpoint: GET /api/rate-profiles/{id}/rates.

Why this file exists
--------------------
The WhatsApp assistant must quote the ERP's numbers, not its own arithmetic.
Before this endpoint, WACRM read the *website* feed, whose `gst_22k` is the
stored `rate_22k_gst` column — a flat 92%, i.e. the **billing** percentage.
That made the bot quote 129,315.20 per 10g when the `wacrm` profile price is
127,347.40: ₹1,967.80 too high on every 22K quote.

These tests pin the contract with the real production shape captured on
2026-11-14 (cash_10g 141205, gst_10g 140560, wacrm plan=gst 90.6/84.7/78.6).
They touch no database: `database.db` is replaced with a two-collection stub.
"""
import asyncio
import os
from decimal import Decimal
from types import SimpleNamespace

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

from fastapi import HTTPException

from app.routers import settings as settings_router
from app.utils.datetime_utils import get_ist_now


TODAY = get_ist_now().date().isoformat()

# Real production document shape (radhika_api sync, 2026-11-14).
RATE_DOC = {
    "id": "rate-1",
    "rate_date": TODAY,
    "deleted_at": None,
    "cash_10g": 141205.0,
    "gst_10g": 140560.0,
    "rate_24k": 14120.5,
    "rate_24k_gst": 14056.0,
    # Stored columns are the flat-92% BILLING figures. The endpoint must NOT
    # publish these as the profile's purity prices.
    "rate_22k": 12990.86,
    "rate_22k_gst": 12931.52,
    "rate_20k": 12567.25,
    "rate_18k": 10590.38,
    "source": "radhika_api",
    "market_name": "Ahmedabad",
    "created_by": "system:radhika-rates",
    "created_at": "2026-11-14T00:02:04.672617+05:30",
    "updated_at": "2026-11-14T04:46:47.156841+05:30",
    "source_updated_at": "2026-11-14T04:46:47.156841+05:30",
}

PROFILES = {
    "wacrm": {
        "plan": "gst",
        "pct_22k": 90.6,
        "pct_20k": 84.7,
        "pct_18k": 78.6,
        "silver_chorsa_markup": 2000.0,
        "silver_999_markup": 2000.0,
    },
    "website": {
        "plan": "gst",
        "pct_22k": 90.6,
        "pct_20k": 84.6,
        "pct_18k": 78.6,
        "silver_chorsa_markup": 2000.0,
        "silver_999_markup": 2000.0,
    },
    "billing": {
        "plan": "gst",
        "pct_22k": 92.0,
        "pct_20k": 88.5,
        "pct_18k": 86.0,
        "silver_chorsa_markup": 2000.0,
        "silver_999_markup": 2000.0,
    },
}

SNAPSHOT = {
    "date": TODAY,
    "items": {"1k-98.2": {"ltp": 178900.0}, "1k999": {"ltp": 183260.0}},
}


class _Collection:
    """Minimal find_one: returns the seeded doc, ignoring filter/sort."""

    def __init__(self, doc):
        self._doc = doc

    async def find_one(self, *args, **kwargs):
        return self._doc


def install(monkeypatch, *, rate=None, snapshot=SNAPSHOT, profiles=PROFILES):
    docs = {"gold_rates": RATE_DOC if rate is None else rate}
    if snapshot is not None:
        docs["radhika_snapshots"] = snapshot
    monkeypatch.setattr(
        settings_router.database,
        "db",
        SimpleNamespace(**{name: _Collection(doc) for name, doc in docs.items()}),
    )

    async def fake_get_rate_profile(profile_id):
        if profile_id not in profiles:
            raise KeyError(profile_id)
        return {**profiles[profile_id], "profile": profile_id}

    monkeypatch.setattr(settings_router, "get_rate_profile", fake_get_rate_profile)


def board(profile_id="wacrm"):
    return asyncio.run(settings_router.read_rate_profile_rates(profile_id))


def test_wacrm_board_is_the_erp_profile_price_not_the_billing_column(monkeypatch):
    install(monkeypatch)
    data = board("wacrm")

    assert data["profile"] == "wacrm"
    assert data["plan"] == "gst"
    # gst_10g 140560 / 10 = 14056 per gram; 90.6% = 12734.736 -> 12734.74
    assert data["gold_per_gram"]["22k"] == 12734.74
    assert data["gold_per_10g"]["22k"] == 127347.40
    # The bug: publishing the stored 92% column (the website feed's gst_22k).
    assert data["gold_per_10g"]["22k"] != 129315.20


def test_every_purity_is_present_for_the_wacrm_profile(monkeypatch):
    install(monkeypatch)
    gold = board("wacrm")["gold_per_10g"]

    assert gold["24k"] == 140560.00
    assert gold["22k"] == 127347.40
    assert gold["20k"] == 119054.30
    assert gold["18k"] == 110480.20
    assert None not in gold.values()


def test_wacrm_and_website_differ_only_where_the_percentages_differ(monkeypatch):
    install(monkeypatch)
    wacrm = board("wacrm")["gold_per_10g"]
    website = board("website")["gold_per_10g"]

    # pct_20k 84.7 vs 84.6 -> exactly ₹140.50 per 10g apart.
    assert wacrm["20k"] - website["20k"] == pytest.approx(140.50, abs=0.01)
    assert wacrm["22k"] == website["22k"]
    assert wacrm["18k"] == website["18k"]


def test_billing_profile_matches_the_stored_columns(monkeypatch):
    """The stored 92% columns ARE the billing prices — proof of the mix-up."""
    install(monkeypatch)
    billing = board("billing")["gold_per_10g"]

    assert billing["22k"] == 129315.20
    assert billing["22k"] == pytest.approx(RATE_DOC["rate_22k_gst"] * 10, abs=0.01)


def test_silver_markup_is_applied_exactly_once(monkeypatch):
    install(monkeypatch)
    silver = board("wacrm")["silver_per_kg"]

    assert silver["chorsa"] == 180900.00  # 178900 + 2000
    assert silver["999"] == 185260.00  # 183260 + 2000
    # Never the double-marked figure.
    assert silver["999"] != 187260.00


def test_per_10g_is_exact_decimal_scaling_not_float_noise(monkeypatch):
    install(monkeypatch)
    data = board("wacrm")
    for purity, per_gram in data["gold_per_gram"].items():
        expected = (Decimal(str(per_gram)) * Decimal("10")).quantize(Decimal("0.01"))
        assert Decimal(str(data["gold_per_10g"][purity])) == expected


def test_half_paise_tie_rounds_up(monkeypatch):
    """Audit F2 HALF-UP rule, on a value the GoldRate model accepts.

    The audit's example (cash_10g=1200025) exceeds the model's le=1000000
    bound, so this uses an in-range tie with the same shape:
    700025 / 10 = 70002.5; x 90.6% = 63422.265 -> .27, not banker's .26.
    """
    install(
        monkeypatch,
        rate={**RATE_DOC, "cash_10g": 700025.0, "gst_10g": None, "rate_24k_gst": None},
        profiles={
            **PROFILES,
            "wacrm": {**PROFILES["wacrm"], "plan": "cash"},
        },
    )
    data = board("wacrm")

    assert data["gold_per_gram"]["22k"] == 63422.27
    assert data["gold_per_gram"]["22k"] != 63422.26


def test_missing_silver_snapshot_leaves_silver_null_not_zero(monkeypatch):
    install(monkeypatch, snapshot=None)
    data = board("wacrm")

    assert data["silver_per_kg"] == {"chorsa": None, "999": None}
    # Gold must still be quotable when only silver is unavailable.
    assert data["gold_per_10g"]["22k"] == 127347.40


def test_unreadable_silver_collection_does_not_break_gold(monkeypatch):
    """A silver outage must never take the whole rate board down."""
    install(monkeypatch)

    class _Broken:
        async def find_one(self, *args, **kwargs):
            raise RuntimeError("mongo unavailable")

    monkeypatch.setattr(
        settings_router.database.db, "radhika_snapshots", _Broken(), raising=False
    )
    data = board("wacrm")

    assert data["gold_per_10g"]["22k"] == 127347.40
    assert data["silver_per_kg"] == {"chorsa": None, "999": None}


def test_yesterdays_rate_is_flagged_stale(monkeypatch):
    install(monkeypatch, rate={**RATE_DOC, "rate_date": "2020-01-01"})
    assert board("wacrm")["stale"] is True


def test_todays_rate_is_not_stale(monkeypatch):
    install(monkeypatch)
    assert board("wacrm")["stale"] is False


def test_unknown_profile_is_404(monkeypatch):
    install(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        board("does-not-exist")
    assert exc.value.status_code == 404


def test_no_saved_rate_is_404(monkeypatch):
    install(monkeypatch, rate=None)
    monkeypatch.setattr(
        settings_router.database, "db", SimpleNamespace(gold_rates=_Collection(None))
    )
    with pytest.raises(HTTPException) as exc:
        board("wacrm")
    assert exc.value.status_code == 404


def test_endpoint_is_public_and_registered_under_rate_profiles():
    """The auth middleware allow-lists the /api/rate-profiles/ prefix."""
    from app.middleware.auth_middleware import _is_public_path

    assert _is_public_path("/api/rate-profiles/wacrm/rates") is True
    paths = {route.path for route in settings_router.router.routes}
    assert "/rate-profiles/{profile_id}/rates" in paths


def test_percentages_are_echoed_for_transparency(monkeypatch):
    install(monkeypatch)
    assert board("wacrm")["percentages"] == {
        "pct_22k": 90.6,
        "pct_20k": 84.7,
        "pct_18k": 78.6,
    }