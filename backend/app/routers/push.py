"""
Web Push subscriptions + in-app notification feed.

All endpoints are additive and touch only the new `push_subscriptions` and
`notifications` collections — never any financial record.

Paths (mounted under /api):
  GET  /push/vapid-public-key      -> public key for the browser to subscribe
  POST /push/subscribe             -> store this device's PushSubscription
  POST /push/unsubscribe           -> remove a device's subscription
  GET  /notifications/feed         -> this user's recent notifications
  GET  /notifications/feed/unread-count
  POST /notifications/feed/mark-read   (body: {ids: [...]} or {all: true})
"""
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import database
from app.config import Config
from app.dependencies import get_current_user
from app.utils.datetime_utils import get_ist_now_isoformat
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


class PushKeys(BaseModel):
    p256dh: str
    auth: str


class PushSubscriptionIn(BaseModel):
    endpoint: str
    keys: PushKeys


class MarkReadIn(BaseModel):
    ids: Optional[List[str]] = None
    all: bool = False


@limiter.limit("60/minute")


@router.get("/push/vapid-public-key")
async def get_vapid_public_key():
    """Public VAPID key for the browser's pushManager.subscribe(). Empty string
    if push is not configured — the frontend treats that as 'push disabled'."""
    return {"public_key": Config.VAPID_PUBLIC_KEY or ""}


@limiter.limit("60/minute")


@router.post("/push/subscribe")
async def subscribe(sub: PushSubscriptionIn, current_user: dict = Depends(get_current_user)):
    """Upsert this device's subscription, keyed by endpoint (idempotent)."""
    user_id = current_user.get("id")
    now = get_ist_now_isoformat()
    try:
        await database.db.push_subscriptions.update_one(
            {"endpoint": sub.endpoint},
            {"$set": {
                "endpoint": sub.endpoint,
                "user_id": user_id,
                "keys": {"p256dh": sub.keys.p256dh, "auth": sub.keys.auth},
                "updated_at": now,
            }, "$setOnInsert": {"created_at": now}},
            upsert=True,
        )
        return {"ok": True}
    except Exception as e:
        logging.error(f"push subscribe failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to save subscription")


@limiter.limit("60/minute")


@router.post("/push/unsubscribe")
async def unsubscribe(sub: dict, current_user: dict = Depends(get_current_user)):
    endpoint = sub.get("endpoint")
    if not endpoint:
        return {"ok": True}
    try:
        # Scope to the current user so one user can't delete another device's sub.
        await database.db.push_subscriptions.delete_one(
            {"endpoint": endpoint, "user_id": current_user.get("id")}
        )
    except Exception as e:
        logging.warning(f"push unsubscribe failed: {e}")
    return {"ok": True}


@limiter.limit("60/minute")


@router.get("/notifications/feed")
async def get_feed(limit: int = 30, current_user: dict = Depends(get_current_user)):
    """This user's recent notifications, newest first."""
    user_id = current_user.get("id")
    limit = max(1, min(limit, 100))
    try:
        docs = await database.db.notifications.find(
            {"user_id": user_id}, {"_id": 0}
        ).sort("created_at", -1).to_list(length=limit)
        return {"items": docs}
    except Exception as e:
        logging.error(f"notifications feed failed: {e}")
        return {"items": []}


@limiter.limit("60/minute")


@router.get("/notifications/feed/unread-count")
async def unread_count(current_user: dict = Depends(get_current_user)):
    user_id = current_user.get("id")
    try:
        count = await database.db.notifications.count_documents(
            {"user_id": user_id, "read": False}
        )
        return {"count": count}
    except Exception as e:
        logging.warning(f"unread-count failed: {e}")
        return {"count": 0}


@limiter.limit("60/minute")


@router.post("/notifications/feed/mark-read")
async def mark_read(payload: MarkReadIn, current_user: dict = Depends(get_current_user)):
    user_id = current_user.get("id")
    try:
        query = {"user_id": user_id, "read": False}
        if not payload.all:
            if not payload.ids:
                return {"updated": 0}
            query["id"] = {"$in": payload.ids}
        res = await database.db.notifications.update_many(query, {"$set": {"read": True}})
        return {"updated": res.modified_count}
    except Exception as e:
        logging.error(f"mark-read failed: {e}")
        return {"updated": 0}