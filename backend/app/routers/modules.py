"""
Module Management API Routes
Module settings and enable/disable control
"""
from fastapi import APIRouter, Depends, HTTPException
from datetime import datetime, timezone
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now
import logging

# Import dependencies from app/
from app import database
from app.models.approval import ModuleSettings
from app.models.user import UserRole
from app.dependencies import get_current_user, require_role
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


@router.get("/modules/settings")
async def get_module_settings(current_user: dict = Depends(get_current_user)):
    """Get module enable/disable status"""
    settings = await database.db.module_settings.find().to_list(length=None)

    # Default modules if not configured
    default_modules = [
        {"module_id": "module1", "module_name": "Supplier Management", "is_enabled": True},
        {"module_id": "module2", "module_name": "Inventory Management", "is_enabled": True},
        {"module_id": "module3", "module_name": "Sales & Customer", "is_enabled": True},
        {"module_id": "module4", "module_name": "Reports & Analytics", "is_enabled": True},
        {"module_id": "module5", "module_name": "Staff Management", "is_enabled": True},
        {"module_id": "customers", "module_name": "Customer Sales", "is_enabled": True}
    ]

    if not settings:
        return default_modules

    return [ModuleSettings(**setting) for setting in settings]

@limiter.limit("60/minute")

@router.post("/modules/{module_id}/toggle")
async def toggle_module(
    module_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """Toggle module on/off (Admin only)"""
    existing = await database.db.module_settings.find_one({"module_id": module_id})

    if existing:
        new_status = not existing["is_enabled"]
        await database.db.module_settings.update_one(
            {"module_id": module_id},
            {
                "$set": {
                    "is_enabled": new_status,
                    "updated_by": current_user["username"],
                    "updated_at": get_ist_now_isoformat()
                }
            }
        )
    else:
        # Create new setting
        module_setting = ModuleSettings(
            module_id=module_id,
            module_name=f"Module {module_id}",
            is_enabled=False,
            updated_by=current_user["username"]
        )
        await database.db.module_settings.insert_one(module_setting.dict())
        new_status = False

    return {"module_id": module_id, "is_enabled": new_status}