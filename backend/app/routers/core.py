"""
Core API Routes
Root endpoint and health check
"""
from fastapi import APIRouter, HTTPException
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
from app.services import cache_service
import logging

from app import database



router = APIRouter()
@router.get("/")
async def root():
    """Public API root - returns minimal info to avoid information disclosure"""
    return {"status": "ok", "service": "Navrang API"}
@router.get("/health")
async def health_check():
    """Public health check - returns minimal status info to avoid information disclosure"""
    try:
        # Check database connection
        await database.db.command('ping')
    except Exception as e:
        logging.error(f"Health check failed: {str(e)}")
        raise HTTPException(status_code=503, detail="Service unavailable")

    # Scheduler freshness (review #6): the core /health route shadows
    # routers/health.py's richer version, so surface scheduler staleness here
    # too - uptime monitors pinging /health should see a dead scheduler worker
    # without auth. "unknown" (no Redis / fresh deploy) never degrades status.
    # NOTE: read redis_client as a module ATTRIBUTE at request time; a
    # `from ... import redis_client` binding would still hold the startup-era
    # None because connect_redis() reassigns the module attribute later.
    scheduler_status = "unknown"
    stale_jobs = []
    try:
        from app.scheduler.heartbeat import build_scheduler_health

        report = await build_scheduler_health(cache_service.redis_client)
        scheduler_status = report.get("status", "unknown")
        stale_jobs = report.get("stale_jobs", [])
    except Exception as e:
        logging.warning(f"Scheduler health check failed: {e}")

    return {
        "status": "degraded" if scheduler_status == "stale" else "ok",
        "timestamp": get_ist_now_isoformat(),
        "scheduler": scheduler_status,
        **({"stale_jobs": stale_jobs} if stale_jobs else {}),
    }