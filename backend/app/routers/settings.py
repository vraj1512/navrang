"""
App Settings Router
Manage app-wide settings like invoice theme preference.
"""
from fastapi import APIRouter, Depends, Query

from app import database
from app.dependencies import get_current_user, require_admin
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


router = APIRouter(tags=["Settings"])


@limiter.limit("60/minute")


@router.get("/settings/invoice-theme")
async def get_invoice_theme(
    current_user: dict = Depends(get_current_user)
):
    """Get the currently selected invoice theme (1=Editorial Luxury, 2=Modern Minimal, 3=Heritage Ledger)"""
    setting = await database.db.settings.find_one({"key": "invoice_theme"})
    return {"theme": setting.get("value", 1) if setting else 1}


@limiter.limit("60/minute")


@router.put("/settings/invoice-theme")
async def set_invoice_theme(
    theme: int = Query(..., ge=1, le=3),
    current_user: dict = Depends(require_admin)
):
    """Set the invoice theme. Admin only. 1=Editorial Luxury, 2=Modern Minimal, 3=Heritage Ledger"""
    await database.db.settings.update_one(
        {"key": "invoice_theme"},
        {"$set": {"key": "invoice_theme", "value": theme, "updated_by": current_user.get("username")}},
        upsert=True
    )
    theme_names = {1: "Editorial Luxury", 2: "Modern Minimal", 3: "Heritage Ledger"}
    return {
        "theme": theme,
        "theme_name": theme_names.get(theme, "Unknown"),
        "message": f"Invoice theme set to {theme_names.get(theme)}",
    }


@limiter.limit("60/minute")


@router.get("/settings/pos-gold-rate-source")
async def get_pos_gold_rate_source(current_user: dict = Depends(get_current_user)):
    setting = await database.db.settings.find_one({"key": "pos_gold_rate_source"})
    return {"source": setting.get("value", "cash") if setting else "cash"}


@limiter.limit("60/minute")


@router.put("/settings/pos-gold-rate-source")
async def set_pos_gold_rate_source(
    source: str = Query(..., pattern="^(cash|gst)$"),
    current_user: dict = Depends(require_admin),
):
    await database.db.settings.update_one(
        {"key": "pos_gold_rate_source"},
        {"$set": {"key": "pos_gold_rate_source", "value": source, "updated_by": current_user.get("username")}},
        upsert=True,
    )
    return {"source": source}