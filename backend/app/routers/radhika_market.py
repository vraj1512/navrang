"""Radhika Market Data API Routes."""

from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Optional
import logging
import json

from app import database
from app.models.user import UserRole
from app.dependencies import require_role
from app.services.radhika_market_service import (
    fetch_radhika_table,
    snapshot_radhika,
    RadhikaMarketError,
)
from app.services import cache_service
from app.utils.datetime_utils import get_ist_now


router = APIRouter(tags=["Radhika Market"])

CACHE_KEY = "radhika:full:v1"
CACHE_TTL = 60  # 1 minute


@router.get("/radhika/rates")
async def get_radhika_rates(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF, UserRole.KARIGAR])),
):
    """
    Get current Radhika market rates (cached, 60s TTL).
    
    Returns all items with their latest market data.
    """
    # Try cache first
    if cache_service.redis_client:
        try:
            cached = await cache_service.redis_client.get(CACHE_KEY)
            if cached:
                data = json.loads(cached)
                data["stale"] = False
                return data
        except Exception as e:
            logging.warning(f"Cache read failed: {e}")
    
    # Fetch live data
    try:
        items = await fetch_radhika_table()
    except RadhikaMarketError as exc:
        logging.warning(f"Radhika fetch failed: {exc}")
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    
    now = get_ist_now()
    response = {
        "date": now.date().isoformat(),
        "updated_at": now.isoformat(),
        "stale": False,
        "items": items,
    }
    
    # Cache the response
    if cache_service.redis_client:
        try:
            await cache_service.redis_client.setex(
                CACHE_KEY,
                CACHE_TTL,
                json.dumps(response, default=str),
            )
        except Exception as e:
            logging.warning(f"Cache write failed: {e}")
    
    return response


@router.get("/radhika/history")
async def get_radhika_history(
    limit: int = Query(default=365, ge=1, le=1000),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF])),
):
    """
    Get historical Radhika snapshots (oldest to newest).
    """
    snapshots = await database.db.radhika_snapshots.find(
        {},
        {"_id": 0, "date": 1, "items": 1, "updated_at": 1, "fetch_count": 1}
    ).sort("date", 1).limit(limit).to_list(length=limit)
    
    return {"snapshots": snapshots}


@router.post("/radhika/snapshot")
async def force_radhika_snapshot(
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """
    Force a Radhika snapshot (admin only).
    
    Creates/updates today's snapshot immediately.
    """
    try:
        snapshot = await snapshot_radhika(database.db)
        
        # Invalidate cache
        if cache_service.redis_client:
            try:
                await cache_service.redis_client.delete(CACHE_KEY)
            except Exception as e:
                logging.warning(f"Cache invalidation failed: {e}")
        
        return {
            "success": True,
            "date": snapshot["date"],
            "item_count": len(snapshot.get("items", {})),
            "fetch_count": snapshot.get("fetch_count", 1),
        }
    except RadhikaMarketError as exc:
        logging.error(f"Snapshot failed: {exc}")
        raise HTTPException(status_code=502, detail=str(exc)) from exc
