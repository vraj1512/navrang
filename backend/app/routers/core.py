"""
Core API Routes
Root endpoint and health check
"""
from fastapi import APIRouter, HTTPException
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging

from app import database
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter()


@limiter.limit("60/minute")


@router.get("/")
async def root():
    """Public API root - returns minimal info to avoid information disclosure"""
    return {"status": "ok", "service": "Navrang API"}


@limiter.limit("60/minute")


@router.get("/health")
async def health_check():
    """Public health check - returns minimal status info to avoid information disclosure"""
    try:
        # Check database connection
        await database.db.command('ping')
        return {
            "status": "ok",
            "timestamp": get_ist_now_isoformat()
        }
    except Exception as e:
        logging.error(f"Health check failed: {str(e)}")
        raise HTTPException(status_code=503, detail="Service unavailable")