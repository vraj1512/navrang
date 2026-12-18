"""
Gold Rate Management API Routes

Manual gold rate entry for daily rates.
Rate locking for orders (22K, 18K, etc.)
Historical rate lookup.
Future: Radhika API integration.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from datetime import date, timedelta
from decimal import Decimal
from typing import Optional, List
import logging
import math
import uuid

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app import database
from app.config import Config
from app.utils.gold_rates import HALLMARK_RATE_PER_PIECE
from app.models.gold_rate import (
    GoldRate, GoldRateCreate, GoldRateUpdate,
    GoldRateHistory, TodayRateResponse
)
from app.models.user import UserRole
from app.dependencies import require_role
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from app.utils.audit import create_audit_log
from app.utils.gold_rates import gold_21k_rate_rounded
from app.services.cache_service import invalidate_cache
from app.services import cache_service
from app.services.rate_profiles import PROFILE_IDS, get_rate_profile
from app.services.radhika_rate_service import (
    MAX_GOLD_RATE_PER_GRAM,
    RadhikaRateError,
    acquire_radhika_sync_lock,
    fetch_radhika_rates,
    release_radhika_sync_lock,
)

from slowapi import Limiter
from slowapi.util import get_remote_address

from app.utils.money_utils import money_round, to_decimal


def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"


router = APIRouter(tags=["Gold Rates"])


def _round_rate(value):
    """Rates are money: Decimal HALF-UP to paise, never banker's round().

    Audit F2: round(108722.265, 2) == 108722.26 underquoted the billing rate
    for the whole day. Shop rule §1.1 requires 108722.27.
    """
    return float(money_round(value)) if value is not None else None


def _rate_pct(base, percent):
    """Derive a purity rate with exact Decimal math, then HALF-UP to paise."""
    if base is None:
        return None
    return float(money_round(to_decimal(base) * to_decimal(percent) / Decimal("100")))


def _profile_rate_values(rate_obj: GoldRate, profile: dict) -> dict:
    """Derive per-gram rates from a billing rate profile.

    The profile stores percentages of a 24K base plus the plan that selects
    which stored 10g figure (cash or GST) acts as that base. ``both`` uses
    cash here because POS bills on the cash plan by default.
    """
    # Audit F2: keep the 10g → per-gram division and every percentage product
    # in Decimal so exact half-paise ties (108722.265) round HALF-UP, not down.
    cash_base = to_decimal(rate_obj.cash_10g) / 10 if rate_obj.cash_10g else None
    gst_base = to_decimal(rate_obj.gst_10g) / 10 if rate_obj.gst_10g else None
    plan = profile.get("plan") or "cash"

    if plan == "gst":
        base = gst_base or rate_obj.rate_24k_gst or cash_base or rate_obj.rate_24k
    else:
        base = cash_base or rate_obj.rate_24k or gst_base or rate_obj.rate_24k_gst
    gst_24k = gst_base or rate_obj.rate_24k_gst or base

    def pct(field: str) -> Decimal:
        return to_decimal(profile.get(field) or 0)

    return {
        "rate_24k": _round_rate(base),
        "rate_24k_gst": _round_rate(gst_24k),
        "rate_22k": _rate_pct(base, pct("pct_22k")),
        "rate_22k_gst": _rate_pct(gst_24k, pct("pct_22k")),
        "rate_20k": _rate_pct(base, pct("pct_20k")),
        "rate_18k": _rate_pct(base, pct("pct_18k")),
        "rate_14k": _rate_pct(base, Decimal("58.5")),
    }


# ============== TODAY'S RATE ==============

@router.get("/gold-rates/today", response_model=TodayRateResponse)
async def get_today_rate(
    request: Request,
    profile: Optional[str] = Query(
        None,
        description="Optional rate profile id (for example 'billing'). "
        "When set, the response rates are derived from that profile instead of the stored columns.",
    ),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """
    Get today's gold rate.

    Returns the most recent rate entry (today or latest available).
    Used for new orders and general reference.
    """
    today_date = get_ist_now().date()
    today = today_date.isoformat()

    # First try to get today's rate (exclude soft-deleted)
    rate = await database.db.gold_rates.find_one({"rate_date": today, "deleted_at": None})

    if not rate:
        # Get most recent rate (exclude soft-deleted)
        rate = await database.db.gold_rates.find_one(
            {"deleted_at": None},
            sort=[("rate_date", -1)]
        )

    if not rate:
        raise HTTPException(
            status_code=404,
            detail="No gold rate found. Please enter today's rate."
        )

    rate_obj = GoldRate(**rate)

    profile_id = None
    profile_data = None
    if profile is not None:
        profile_id = profile.strip().lower()
        if profile_id not in PROFILE_IDS:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Unknown rate profile '{profile}'. "
                    f"Expected one of: {', '.join(PROFILE_IDS)}"
                ),
            )
        profile_data = await get_rate_profile(profile_id)

    # Calculate trend if we have yesterday's rate
    yesterday = (today_date - timedelta(days=1)).isoformat()
    yesterday_rate = await database.db.gold_rates.find_one({"rate_date": yesterday, "deleted_at": None})

    trend = None
    change = None
    if yesterday_rate:
        diff = rate_obj.rate_22k - yesterday_rate["rate_22k"]
        if diff > 0:
            trend = "up"
        elif diff < 0:
            trend = "down"
        else:
            trend = "stable"
        change = float(money_round(diff))

    if profile_data:
        derived = _profile_rate_values(rate_obj, profile_data)
        rate_24k = derived["rate_24k"]
        rate_24k_gst = derived["rate_24k_gst"]
        rate_22k = derived["rate_22k"]
        rate_22k_gst = derived["rate_22k_gst"]
        rate_20k = derived["rate_20k"]
        rate_18k = derived["rate_18k"]
        rate_14k = derived["rate_14k"]
    else:
        rate_24k = rate_obj.rate_24k
        rate_24k_gst = rate_obj.rate_24k_gst
        rate_22k = rate_obj.rate_22k
        rate_22k_gst = rate_obj.rate_22k_gst or _rate_pct(rate_obj.rate_24k_gst, Decimal("92"))
        rate_20k = rate_obj.rate_20k
        rate_18k = rate_obj.rate_18k
        rate_14k = rate_obj.rate_14k

    return TodayRateResponse(
        date=rate_obj.rate_date,
        rate_24k=rate_24k,
        rate_24k_gst=rate_24k_gst,
        rate_22k_gst=rate_22k_gst,
        cash_10g=rate_obj.cash_10g,
        gst_10g=rate_obj.gst_10g,
        rate_22k=rate_22k,
        rate_20k=rate_20k,
        rate_18k=rate_18k,
        rate_14k=rate_14k,
        silver_rate=rate_obj.silver_rate,
        market_name=rate_obj.market_name or "Ahmedabad",
        trend=trend,
        change_from_yesterday=change,
        last_updated=rate_obj.updated_at or rate_obj.created_at,
        source=rate_obj.source,
        source_updated_at=rate_obj.source_updated_at,
        profile=profile_id,
        profile_plan=profile_data["plan"] if profile_data else None,
    )


@router.get("/gold-rates/for-date/{rate_date}", response_model=TodayRateResponse)
async def get_rate_for_date(
    rate_date: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get gold rate for a specific date.

    Used for rate lock reference and historical orders.
    """
    rate = await database.db.gold_rates.find_one({"rate_date": rate_date, "deleted_at": None})

    if not rate:
        # Try to find closest rate before this date (exclude soft-deleted)
        rate = await database.db.gold_rates.find_one(
            {"rate_date": {"$lte": rate_date}, "deleted_at": None},
            sort=[("rate_date", -1)]
        )

    if not rate:
        raise HTTPException(
            status_code=404,
            detail=f"No gold rate found for {rate_date} or earlier"
        )

    rate_obj = GoldRate(**rate)

    return TodayRateResponse(
        date=rate_obj.rate_date,
        rate_24k=rate_obj.rate_24k,
        rate_24k_gst=rate_obj.rate_24k_gst,
        rate_22k_gst=rate_obj.rate_22k_gst or _rate_pct(rate_obj.rate_24k_gst, Decimal("92")),
        cash_10g=rate_obj.cash_10g,
        gst_10g=rate_obj.gst_10g,
        rate_22k=rate_obj.rate_22k,
        rate_20k=rate_obj.rate_20k,
        rate_18k=rate_obj.rate_18k,
        rate_14k=rate_obj.rate_14k,
        silver_rate=rate_obj.silver_rate,
        market_name=rate_obj.market_name or "Ahmedabad",
        trend=rate_obj.trend,
        change_from_yesterday=rate_obj.change_from_yesterday,
        last_updated=rate_obj.updated_at or rate_obj.created_at,
        source=rate_obj.source,
        source_updated_at=rate_obj.source_updated_at,
    )


# ============== RADHIKA LIVE RATES ==============

async def _load_radhika_live_rates():
    try:
        return await fetch_radhika_rates(
            Config.RADHIKA_RATE_URL,
            timeout_seconds=Config.RADHIKA_RATE_TIMEOUT_SECONDS,
        )
    except RadhikaRateError as exc:
        logging.warning("Radhika live-rate fetch failed: %s", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _radhika_values_changed(existing: Optional[dict], rates) -> bool:
    if not existing:
        return True
    expected = {
        "cash_10g": rates.cash_10g,
        "gst_10g": rates.gst_10g,
        "rate_24k": rates.rate_24k_cash,
        "rate_24k_gst": rates.rate_24k_gst,
        "rate_22k": rates.rate_22k,
        "rate_20k": rates.rate_20k,
    }
    return any(
        abs(float(existing.get(field) or 0) - float(value)) > 0.001
        for field, value in expected.items()
    )


def _validate_radhika_candidate(rates, rate_date: str, current_user: dict, now: str) -> None:
    """Reject unsafe upstream values before any Mongo mutation can occur."""
    try:
        rate_24k_cash = float(rates.rate_24k_cash)
        candidate_rates = {
            "rate_24k": rate_24k_cash,
            "rate_24k_gst": float(rates.rate_24k_gst),
            "rate_22k": float(rates.rate_22k),
            "rate_20k": float(rates.rate_20k),
            "rate_18k": _rate_pct(rate_24k_cash, Decimal("75")),
            "rate_14k": _rate_pct(rate_24k_cash, Decimal("58.5")),
        }
        unsafe_rate = any(
            not math.isfinite(value) or not 0 < value <= MAX_GOLD_RATE_PER_GRAM
            for value in candidate_rates.values()
        )
    except (TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Radhika returned a gold rate outside ERP safety limits.",
        ) from exc
    if unsafe_rate:
        raise HTTPException(
            status_code=502,
            detail="Radhika returned a gold rate outside ERP safety limits.",
        )

    try:
        GoldRate(
            rate_date=rate_date,
            **candidate_rates,
            source="radhika_api",
            market_name="Radhika Live",
            created_by=current_user["id"],
            created_by_name=current_user.get("username"),
            created_at=now,
            updated_at=now,
        )
    except (TypeError, ValueError, OverflowError) as exc:
        logging.warning("Radhika candidate validation failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Radhika returned a gold rate outside ERP safety limits.",
        ) from exc


async def _guard_radhika_rate_change(
    rate_date: str,
    candidate_24k: float,
    existing: Optional[dict] = None,
) -> None:
    """Refuse a >20% jump versus a stable prior-day or existing baseline."""
    baseline_start = (date.fromisoformat(rate_date) - timedelta(days=7)).isoformat()
    baseline = await database.db.gold_rates.find_one(
        {
            "rate_date": {"$gte": baseline_start, "$lt": rate_date},
            "rate_24k": {"$gt": 0},
            "deleted_at": None,
        },
        sort=[("rate_date", -1), ("updated_at", -1)],
    )
    if not baseline and existing and not existing.get("deleted_at"):
        baseline = existing
    if not baseline:
        return

    try:
        baseline_24k = float(baseline["rate_24k"])
    except (KeyError, TypeError, ValueError, OverflowError) as exc:
        raise HTTPException(
            status_code=503,
            detail="Recent saved gold rate is invalid; Radhika sync was stopped.",
        ) from exc
    if not math.isfinite(baseline_24k) or baseline_24k <= 0:
        raise HTTPException(
            status_code=503,
            detail="Recent saved gold rate is invalid; Radhika sync was stopped.",
        )

    change_ratio = abs(float(candidate_24k) - baseline_24k) / baseline_24k
    if change_ratio > 0.20:
        raise HTTPException(
            status_code=409,
            detail="Radhika 24K Cash rate changed by more than 20% from the recent saved rate; sync was stopped for safety.",
        )


async def sync_radhika_rates(current_user: dict) -> GoldRate:
    """Fetch and safely upsert today's rate for HTTP and scheduler callers."""
    rates = await _load_radhika_live_rates()
    rate_date = get_ist_now().date().isoformat()
    now = get_ist_now_isoformat()
    _validate_radhika_candidate(rates, rate_date, current_user, now)

    existing = await database.db.gold_rates.find_one({"rate_date": rate_date})
    if existing and existing.get("deleted_at"):
        raise HTTPException(
            status_code=409,
            detail="Today's gold rate is in Trash. Restore or permanently remove it before syncing Radhika.",
        )

    await _guard_radhika_rate_change(rate_date, rates.rate_24k_cash, existing)

    changed = _radhika_values_changed(existing, rates)
    if not changed:
        await database.db.gold_rates.update_one(
            {"rate_date": rate_date, "deleted_at": None},
            {"$set": {
                "source_checked_at": now,
                "source_updated_at": rates.source_updated_at,
                "updated_at": now,
            }},
        )
        refreshed = await database.db.gold_rates.find_one({
            "rate_date": rate_date,
            "deleted_at": None,
        })
        if not refreshed:
            raise HTTPException(
                status_code=409,
                detail="Today's gold rate changed during Radhika sync; please try again.",
            )
        return GoldRate(**refreshed)

    yesterday = (date.fromisoformat(rate_date) - timedelta(days=1)).isoformat()
    yesterday_rate = await database.db.gold_rates.find_one({
        "rate_date": yesterday,
        "deleted_at": None,
    })
    change = None
    trend = None
    if yesterday_rate and yesterday_rate.get("rate_22k") is not None:
        change = float(money_round(to_decimal(rates.rate_22k) - to_decimal(yesterday_rate["rate_22k"])))
        trend = "up" if change > 0 else "down" if change < 0 else "stable"

    values = {
        "cash_10g": rates.cash_10g,
        "gst_10g": rates.gst_10g,
        "rate_24k": rates.rate_24k_cash,
        "rate_24k_gst": rates.rate_24k_gst,
        "rate_22k_gst": _rate_pct(rates.rate_24k_gst, Decimal("92")),
        "rate_22k": rates.rate_22k,
        "rate_20k": rates.rate_20k,
        "rate_18k": _rate_pct(rates.rate_24k_cash, Decimal("75")),
        "rate_14k": _rate_pct(rates.rate_24k_cash, Decimal("58.5")),
        "source": "radhika_api",
        "source_reference": Config.RADHIKA_RATE_URL,
        "source_checked_at": now,
        "source_updated_at": rates.source_updated_at,
        "market_name": "Radhika Live",
        "trend": trend,
        "change_from_yesterday": change,
        "notes": (
            f"Radhika cash 10g {rates.cash_10g:g}; GST 10g {rates.gst_10g:g}; "
            "916 = cash x 92%; 20K = cash x 89%"
        ),
        "updated_at": now,
        "deleted_at": None,
    }
    write_filter = {"rate_date": rate_date, "deleted_at": None}
    upsert = existing is None
    if existing:
        write_filter.update({
            "id": existing["id"],
            "updated_at": existing.get("updated_at"),
        })

    try:
        saved = await database.db.gold_rates.find_one_and_update(
            write_filter,
            {
                "$set": values,
                "$setOnInsert": {
                    "id": str(uuid.uuid4()),
                    "rate_date": rate_date,
                    "created_by": current_user["id"],
                    "created_by_name": current_user.get("username"),
                    "created_at": now,
                },
            },
            upsert=upsert,
            return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=409,
            detail="Today's gold rate changed during Radhika sync; a trashed rate was not restored.",
        ) from exc
    if not saved:
        raise HTTPException(
            status_code=409,
            detail="Today's gold rate changed during Radhika sync; the newer change was kept.",
        )

    await invalidate_cache("gold_rate:*")
    await invalidate_cache("dashboard:*")
    await create_audit_log(
        action="gold_rate_radhika_sync",
        resource_type="gold_rate",
        resource_id=saved["id"],
        user=current_user,
        details={
            "rate_date": rate_date,
            "cash_10g": rates.cash_10g,
            "gst_10g": rates.gst_10g,
            "rate_24k": rates.rate_24k_cash,
            "rate_24k_gst": rates.rate_24k_gst,
            "rate_22k": rates.rate_22k,
            "rate_20k": rates.rate_20k,
        },
    )
    return GoldRate(**saved)


@router.get("/gold-rates/radhika/live")
async def get_radhika_live_rates(
    request: Request,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Preview Radhika rates without changing the saved ERP rate."""
    del request, _
    rates = await _load_radhika_live_rates()
    return rates.as_dict()


@router.post("/gold-rates/radhika/sync", response_model=GoldRate)
async def sync_radhika_live_rates(
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Fetch Radhika and idempotently save today's cash-derived ERP rates."""
    del request
    redis = cache_service.redis_client
    if redis is None:
        raise HTTPException(
            status_code=503,
            detail="Rate sync is temporarily unavailable; the previous saved rate is still active.",
        )
    try:
        lock_value = await acquire_radhika_sync_lock(redis)
    except Exception as exc:
        logging.warning("Manual Radhika sync lock failed: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="Rate sync is temporarily unavailable; the previous saved rate is still active.",
        ) from exc
    if not lock_value:
        raise HTTPException(status_code=409, detail="A rate refresh is already running.")
    try:
        return await sync_radhika_rates(current_user)
    finally:
        try:
            await release_radhika_sync_lock(redis, lock_value)
        except Exception as exc:
            logging.warning("Manual Radhika sync lock cleanup failed: %s", exc)


# ============== RATE ENTRY ==============

@router.post("/gold-rates", response_model=GoldRate)
async def create_gold_rate(
    rate_data: GoldRateCreate,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Enter today's gold rate manually.

    Admin only — staff/karigar can read rates but cannot set them.
    Usually done once per day in the morning.
    If rate already exists for this date, returns error (use PUT to update).
    """
    rate_date = rate_data.rate_date

    # Check if rate already exists for this date (ignore soft-deleted records)
    existing = await database.db.gold_rates.find_one({"rate_date": rate_date, "deleted_at": None})
    if existing:
        raise HTTPException(
            status_code=400,
            detail=f"Rate already exists for {rate_date}. Use PUT /gold-rates/{existing['id']} to update."
        )

    # Calculate trend from yesterday
    yesterday = (date.fromisoformat(rate_date) - timedelta(days=1)).isoformat()
    yesterday_rate = await database.db.gold_rates.find_one({"rate_date": yesterday})

    trend = None
    change = None
    if yesterday_rate:
        diff = rate_data.rate_22k - yesterday_rate["rate_22k"]
        if diff > 0:
            trend = "up"
        elif diff < 0:
            trend = "down"
        else:
            trend = "stable"
        change = float(money_round(diff))

    gold_rate = GoldRate(
        rate_date=rate_date,
        rate_24k=rate_data.rate_24k,
        rate_24k_gst=rate_data.rate_24k_gst,
        rate_22k_gst=_rate_pct(rate_data.rate_24k_gst, Decimal("92")) if rate_data.rate_24k_gst else None,
        rate_22k=rate_data.rate_22k,
        rate_20k=rate_data.rate_20k,
        rate_18k=rate_data.rate_18k,
        rate_14k=rate_data.rate_14k,
        silver_rate=rate_data.silver_rate,
        source="manual",
        market_name=rate_data.market_name,
        trend=trend,
        change_from_yesterday=change,
        notes=rate_data.notes,
        created_by=current_user["id"],
        created_by_name=current_user.get("username")
    )

    await database.db.gold_rates.insert_one(gold_rate.model_dump())

    # Notify all staff of the new gold rate (in-app + push). Best-effort.
    try:
        from app.utils.notify import notify_roles
        await notify_roles(
            ["admin", "staff", "karigar"],
            title="Gold rate updated",
            body=f"22K ₹{gold_rate.rate_22k:,.0f} · 24K ₹{gold_rate.rate_24k:,.0f}",
            url="/gold-rates", ntype="gold_rate", tag="gold_rate",
        )
    except Exception as e:
        logging.warning(f"gold rate notify failed: {e}")

    await invalidate_cache("gold_rate:*")
    await invalidate_cache("dashboard:*")

    # AUDIT LOG
    await create_audit_log(
        action="gold_rate_create",
        resource_type="gold_rate",
        resource_id=gold_rate.id,
        user=current_user,
        details={
            "rate_date": rate_date,
            "rate_24k": rate_data.rate_24k,
            "rate_22k": rate_data.rate_22k,
            "rate_18k": rate_data.rate_18k,
            "trend": trend,
            "change_from_yesterday": change
        }
    )

    logging.info(f"Gold rate entered for {rate_date}: 22K=₹{rate_data.rate_22k}/g by {current_user.get('username')}")

    return gold_rate


@router.put("/gold-rates/{rate_id}", response_model=GoldRate)
async def update_gold_rate(
    rate_id: str,
    rate_data: GoldRateUpdate,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Update an existing gold rate entry.

    Admin only - rate corrections.
    """
    existing = await database.db.gold_rates.find_one({"id": rate_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Rate not found")

    update_dict = {k: v for k, v in rate_data.model_dump().items() if v is not None}
    update_dict["updated_at"] = get_ist_now_isoformat()

    await database.db.gold_rates.update_one(
        {"id": rate_id},
        {"$set": update_dict}
    )

    await invalidate_cache("gold_rate:*")
    await invalidate_cache("dashboard:*")

    # AUDIT LOG
    await create_audit_log(
        action="gold_rate_update",
        resource_type="gold_rate",
        resource_id=rate_id,
        user=current_user,
        details={
            "rate_date": existing.get("rate_date"),
            "changed_fields": list(update_dict.keys()),
            "new_values": {k: v for k, v in update_dict.items() if k != "updated_at"}
        }
    )

    updated = await database.db.gold_rates.find_one({"id": rate_id})
    return GoldRate(**updated)


# ============== RATE HISTORY ==============

@router.get("/gold-rates/history")
async def get_rate_history(
    request: Request,
    days: int = Query(730, ge=1, le=730),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get gold rate history for the last N days.

    Returns rates, averages, min/max for analytics.
    """
    end_date = get_ist_now().date()
    start_date = end_date - timedelta(days=days)

    rates = await database.db.gold_rates.find({
        "rate_date": {
            "$gte": start_date.isoformat(),
            "$lte": end_date.isoformat()
        },
        "deleted_at": None
    }).sort("rate_date", 1).to_list(None)

    if not rates:
        return {
            "rates": [],
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "average_24k": 0,
            "average_22k": 0,
            "min_24k": 0,
            "max_24k": 0,
            "min_22k": 0,
            "max_22k": 0
        }

    rate_objects = [GoldRate(**r) for r in rates]

    rates_24k = [r.rate_24k for r in rate_objects]
    rates_22k = [r.rate_22k for r in rate_objects]

    return GoldRateHistory(
        rates=rate_objects,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        average_24k=float(money_round(sum(to_decimal(r) for r in rates_24k) / len(rates_24k))),
        average_22k=float(money_round(sum(to_decimal(r) for r in rates_22k) / len(rates_22k))),
        min_24k=min(rates_24k),
        max_24k=max(rates_24k),
        min_22k=min(rates_22k),
        max_22k=max(rates_22k)
    )


@router.get("/gold-rates", response_model=List[GoldRate])
async def list_gold_rates(
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List all gold rate entries with pagination.

    Most recent first (excludes soft-deleted).
    """
    skip = (page - 1) * page_size

    rates = await database.db.gold_rates.find({"deleted_at": None}).sort(
        "rate_date", -1
    ).skip(skip).limit(page_size).to_list(page_size)

    return [GoldRate(**r) for r in rates]


# ============== RATE FOR PURITY ==============

@router.get("/gold-rates/rate-for-purity")
async def get_rate_for_purity(
    purity: str = Query(..., description="24K, 22K, legacy 21K/875, 20K, 18K, or 14K"),
    rate_date: Optional[str] = Query(None, description="Date in YYYY-MM-DD format"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """
    Get gold rate for a specific purity.

    Handles purity normalization (22K, 916, 22 all map to 22K).
    Returns calculated rate for purities not explicitly stored.
    """
    # Normalize purity
    purity = purity.upper().replace(' ', '').replace('KT', 'K')
    purity_map = {
        '24': '24K', '24K': '24K',
        '22': '22K', '22K': '22K', '916': '22K',
        '21': '21K', '21K': '21K', '875': '21K', '87.5': '21K',
        '20': '20K', '20K': '20K', '833': '20K',
        '18': '18K', '18K': '18K', '750': '18K',
        '14': '14K', '14K': '14K', '585': '14K',
    }
    normalized = purity_map.get(purity, purity)

    if normalized == "999":
        raise HTTPException(status_code=400, detail="999 gold rate is not available")

    # Get rate for date (exclude soft-deleted)
    if rate_date:
        rate = await database.db.gold_rates.find_one({"rate_date": rate_date, "deleted_at": None})
        if not rate:
            rate = await database.db.gold_rates.find_one(
                {"rate_date": {"$lte": rate_date}, "deleted_at": None},
                sort=[("rate_date", -1)]
            )
    else:
        # Today or latest (exclude soft-deleted)
        today = get_ist_now().date().isoformat()
        rate = await database.db.gold_rates.find_one({"rate_date": today, "deleted_at": None})
        if not rate:
            rate = await database.db.gold_rates.find_one({"deleted_at": None}, sort=[("rate_date", -1)])

    if not rate:
        raise HTTPException(status_code=404, detail="No gold rate found")

    # Get rate for purity
    rate_24k = rate["rate_24k"]
    rate_22k = rate["rate_22k"]
    rate_20k = rate.get("rate_20k")
    rate_18k = rate.get("rate_18k")
    rate_14k = rate.get("rate_14k")

    if normalized == "24K":
        final_rate = rate_24k
    elif normalized == "22K":
        final_rate = rate_22k
    elif normalized == "18K":
        final_rate = rate_18k if rate_18k else _rate_pct(rate_24k, Decimal("75"))
    elif normalized == "14K":
        final_rate = rate_14k if rate_14k else _rate_pct(rate_24k, Decimal("58.5"))
    elif normalized == "21K":
        final_rate = float(gold_21k_rate_rounded(rate_24k))
    elif normalized == "20K":
        final_rate = rate_20k if rate_20k else _rate_pct(rate_24k, Decimal("89"))
    else:
        # Default to 22K
        final_rate = rate_22k

    return {
        "purity": normalized,
        "rate_per_gram": final_rate,
        "rate_date": rate["rate_date"],
        "source": rate.get("source", "manual"),
        "market": rate.get("market_name", "Ahmedabad")
    }


# ============== TAX CONFIG ==============

@router.get("/config/tax-rates")
async def get_tax_rates(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR]))
):
    """
    Get current tax configuration for jewellery.
    
    Returns GST rates (CGST, SGST) and other tax-related settings.
    Frontend should fetch this instead of hardcoding rates.
    
    Note: GST rate for jewellery in India is currently 3% (1.5% CGST + 1.5% SGST)
    This endpoint allows centralized rate management if government changes rates.
    """
    return {
        "gst": {
            "cgst_rate": 0.015,
            "sgst_rate": 0.015,
            "total_rate": 0.03,
            "cgst_percent": 1.5,
            "sgst_percent": 1.5,
            "total_percent": 3.0
        },
        "hallmark": {
            # Single source of truth: app/utils/gold_rates.py. This used to say
            # 45 while stock entry charged 75.
            "default_charge_per_piece": HALLMARK_RATE_PER_PIECE
        },
        "effective_date": "2024-01-01",
        "notes": "GST rates for gold jewellery as per Indian tax law"
    }


# ============== DELETE RATE ==============

@router.delete("/gold-rates/{rate_id}")
async def delete_gold_rate(
    rate_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Soft-delete a gold rate entry (preserves historical data).

    Admin only. Rate is marked as deleted but remains in database
    for historical order calculations and audit trail.
    """
    existing = await database.db.gold_rates.find_one({"id": rate_id, "deleted_at": None})
    if not existing:
        raise HTTPException(status_code=404, detail="Rate not found or already deleted")

    await database.db.gold_rates.update_one(
        {"id": rate_id},
        {"$set": {
            "deleted_at": get_ist_now_isoformat(),
            "deleted_by": current_user.get("username")
        }}
    )

    # AUDIT LOG
    await create_audit_log(
        action="gold_rate_delete",
        resource_type="gold_rate",
        resource_id=rate_id,
        user=current_user,
        details={
            "rate_date": existing.get("rate_date"),
            "rate_22k": existing.get("rate_22k"),
            "soft_delete": True
        }
    )

    logging.warning(f"Gold rate {rate_id} soft-deleted by {current_user.get('username')}")

    return {"message": "Rate deleted (soft delete - historical data preserved)", "rate_date": existing["rate_date"]}
