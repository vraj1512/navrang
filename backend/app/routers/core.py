"""
Core API Routes
Root endpoint and health check
"""
from fastapi import APIRouter, HTTPException
from datetime import datetime, timezone
import logging

from app.database import db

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
        await db.command('ping')
        return {
            "status": "ok",
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
    except Exception as e:
        logging.error(f"Health check failed: {str(e)}")
        raise HTTPException(status_code=503, detail="Service unavailable")
