"""Admin latency rollup query endpoint."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.services.latency_rollups import aggregate_latency

router = APIRouter(tags=["System Ops"])


@router.get("/perf/latency")
async def get_route_latency(
    hours: int = Query(24, ge=1, le=336),
    min_count: int = Query(1, ge=1),
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    try:
        rows = await aggregate_latency(database.db, hours=hours, min_count=min_count)
    except Exception as exc:
        logging.warning("Latency rollup query failed: %s", exc)
        raise HTTPException(status_code=503, detail="Latency rollups unavailable")
    return {"window_hours": hours, "routes": rows}
