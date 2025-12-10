"""
Core API Routes
Root endpoint and health check
"""
from fastapi import APIRouter, HTTPException
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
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
        return {
            "status": "ok",
            "timestamp": get_ist_now_isoformat()
        }
    except Exception as e:
        logging.error(f"Health check failed: {str(e)}")
        raise HTTPException(status_code=503, detail="Service unavailable")
