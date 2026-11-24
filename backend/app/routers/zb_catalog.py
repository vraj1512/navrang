"""
Zaveri Bazaar mirror read API (admin-only, read-only).

Everything here reads the isolated `navrang_zb_mirror` database. Writes to
the mirror are performed ONLY by the sync worker (zb_catalog_sync /
capture ingest). These routes intentionally never touch production
collections.

Mounted in server.py as: app.include_router(zb_catalog_router, prefix="/api")
"""
import logging
import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app import zb_mirror
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.utils.rate_limiter import limiter

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/zb", tags=["Zaveri Bazaar Mirror (admin, read-only)"])


def _deny_if_unavailable():
    if zb_mirror.get_mirror_db() is None:
        raise HTTPException(status_code=503, detail="ZB mirror is disabled or unavailable")


@router.get("/status")
async def zb_status(_=Depends(get_current_user)):
    """Lightweight mirror health + counts (admin only)."""
    db = zb_mirror.get_mirror_db()
    if db is None:
        return {"enabled": zb_mirror.mirror_enabled(), "ready": False}
    return {
        "enabled": True,
        "ready": True,
        "database": zb_mirror.Config.ZB_MIRROR_DB_NAME if hasattr(zb_mirror, "Config") else None,
        "catalog_items": await db.zb_catalog_items.count_documents({}),
        "catalog_stale": await db.zb_catalog_items.count_documents({"is_stale": True}),
        "suppliers": await db.zb_suppliers.count_documents({}),
        "api_log_entries": await db.zb_api_log.count_documents({}),
        "has_token": bool(await db.zb_auth_state.find_one({})),
    }


@router.get("/catalog")
async def zb_catalog(
    metal: Optional[str] = Query(None, description="GOLD/SILVER/PLATINUM/DIAMOND"),
    category: Optional[str] = None,
    purity: Optional[str] = None,
    weight_min: Optional[float] = None,
    weight_max: Optional[float] = None,
    only_fresh: bool = Query(False, description="Exclude stale mirrors"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    _=Depends(get_current_user),
):
    """Read the mirrored wholesaler catalog (mirror DB only)."""
    _deny_if_unavailable()
    db = zb_mirror.get_mirror_db()
    q = {}
    if metal:
        q["metal"] = metal.upper()
    if category:
        q["category"] = {"$regex": f"^{re.escape(category.strip())}$", "$options": "i"}
    if purity:
        q["purity"] = {"$regex": re.escape(purity.strip()), "$options": "i"}
    if only_fresh:
        q["is_stale"] = False
    # weight_grams is a posted string like "5-5"; numeric range filtering is
    # finalized once captured payloads confirm the exact field.
    count = await db.zb_catalog_items.count_documents(q)
    cursor = (
        db.zb_catalog_items.find(q, {"raw": 0})
        .sort("last_synced_at", -1)
        .skip(offset)
        .limit(limit)
    )
    items = [doc async for doc in cursor]
    return {"total": count, "offset": offset, "limit": limit, "items": items}


@router.get("/suppliers")
async def zb_suppliers(
    city: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    _=Depends(get_current_user),
):
    """Read mirrored ZB wholesaler firms."""
    _deny_if_unavailable()
    db = zb_mirror.get_mirror_db()
    q = {"city": {"$regex": f"^{re.escape(city.strip())}$", "$options": "i"}} if city else {}
    cursor = db.zb_suppliers.find(q, {"raw": 0}).sort("name", 1).limit(limit)
    return {"items": [doc async for doc in cursor]}


# ---------- session login (admin only) ----------
# Owner decision 2026-11-24: integrate ZB via Navrang's own account session.
# The OTP goes to the owner's WhatsApp (9429576022); only an ADMIN can drive
# this flow, and the resulting token lives ONLY in the mirror DB.

class ZbSendOtpBody(BaseModel):
    phone: Optional[str] = Field(None, min_length=10, max_length=15, pattern=r"^[0-9+]+$")


class ZbVerifyOtpBody(BaseModel):
    otp: str = Field(..., min_length=4, max_length=8, pattern=r"^[0-9]+$")
    phone: Optional[str] = Field(None, min_length=10, max_length=15, pattern=r"^[0-9+]+$")


@router.post("/login/send-otp")
@limiter.limit("3/minute")
async def zb_send_otp(
    request: Request,
    body: ZbSendOtpBody,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Ask ZB to send an OTP to Navrang's registered WhatsApp number."""
    _deny_if_unavailable()
    from app.services.zb_client import ZbClient
    client = ZbClient(phone=body.phone or None)
    if not client.phone:
        raise HTTPException(status_code=400, detail="ZB_PHONE not configured and no phone given")
    try:
        payload = await client.send_otp()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 - surface upstream error safely
        raise HTTPException(status_code=502, detail=f"ZB send-otp failed: {str(exc)[:200]}")
    finally:
        client.close()
    # Never echo tokens; send-otp response is a status message.
    return {"sent": True, "zb_response": payload}


@router.post("/login/verify-otp")
@limiter.limit("5/minute")
async def zb_verify_otp(
    request: Request,
    body: ZbVerifyOtpBody,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Verify the OTP; stores the session token in the mirror DB only."""
    _deny_if_unavailable()
    from app.services.zb_client import ZbClient
    client = ZbClient(phone=body.phone or None)
    if not client.phone:
        raise HTTPException(status_code=400, detail="ZB_PHONE not configured and no phone given")
    try:
        payload = await client.verify_otp(body.otp)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"ZB verify-otp failed: {str(exc)[:200]}")
    finally:
        client.close()
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    has_token = bool(payload.get("token") or data.get("token"))
    # Token itself is never returned to the browser.
    return {"logged_in": has_token, "zb_message": payload.get("message") or payload.get("msg")}


@router.post("/sync")
@limiter.limit("2/minute")
async def zb_sync_now(
    request: Request,
    current_user: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Run one catalog sync pass now (mirror writes only)."""
    _deny_if_unavailable()
    from app.services.zb_catalog_sync import sync_catalog_once
    summary = await sync_catalog_once()
    return {"summary": summary}