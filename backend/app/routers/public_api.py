"""The public API and the admin screen that mints its keys.

Two routers live here because they are two halves of one feature:

  - `router` (admin, session auth) lets a logged-in admin create, list and
    revoke keys. It sits under /whatsapp/api-keys next to the other WhatsApp
    screens.
  - `public_router` (key auth) is the read-only API itself, under /api/v1.
    A key is checked once, in `require_api_key`, and every handler behind it is
    a read: there is no send path here by design, so a leaked key can read the
    inbox but cannot message anyone.

Reads never 500 on an empty or missing collection. A public API that fails on a
fresh database is worse than one that answers with an empty list.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from app import database
from app.dependencies import require_admin, require_billing_view
from app.services import api_keys_service
from app.services.api_keys_service import KEY_NAME_MAX, create_key, list_keys, revoke_key
from app.services.whatsapp_inbox_service import thread_key

logger = logging.getLogger(__name__)

# Admin surface: create and revoke a key, see what exists.
router = APIRouter(prefix="/whatsapp/api-keys", tags=["WhatsApp API Keys"])

# Public surface: /api/v1, authenticated by the X-API-Key header.
public_router = APIRouter(prefix="/api/v1", tags=["Public API"])

# The API answers with at most this many rows, whatever is asked for.
LIMIT_MAX = 200


class KeyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=KEY_NAME_MAX)


async def _safe_find(collection: Any, query: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Find, but treat a dead or missing collection as an empty one.

    The public API reads collections it does not own. If one has not been
    created yet, the honest answer is "no rows", not a 500.
    """
    try:
        return [d async for d in collection.find(query)]
    except Exception:
        logger.warning("public API read failed; returning no rows", exc_info=True)
        return []


# ── admin: key management ───────────────────────────────────────────────────

@router.post("")
async def create_api_key(
    payload: KeyCreate,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Create a key. The full value is returned once and never stored."""
    try:
        return await create_key(payload.name, current_user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("")
async def list_api_keys(
    current_user: Dict[str, Any] = Depends(require_billing_view),
) -> Dict[str, Any]:
    """Masked list: names, prefixes and timestamps, never a key or a hash."""
    keys = await list_keys()
    return {"keys": keys, "total": len(keys)}


@router.delete("/{key_id}")
async def revoke_api_key(
    key_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Revoke a key. Unknown id is a 404, already-revoked is idempotent."""
    revoked = await revoke_key(key_id)
    if revoked is None:
        raise HTTPException(status_code=404, detail="API key not found.")
    return revoked


# ── public: key authentication ──────────────────────────────────────────────

async def require_api_key(
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
) -> Dict[str, Any]:
    """Resolve the X-API-Key header, or refuse the request.

    A missing, malformed, unknown or revoked key all get the same 401 and the
    same message, so the outside world learns nothing by probing.
    """
    record = await api_keys_service.authenticate(x_api_key)
    if record is None:
        raise HTTPException(status_code=401, detail="Invalid API key.")
    return record


# ── public: read-only endpoints ─────────────────────────────────────────────

@public_router.get("/ping")
async def ping(_key: Dict[str, Any] = Depends(require_api_key)) -> Dict[str, Any]:
    """Cheapest possible "is my key working" check."""
    return {"ok": True, "scope": "read"}


@public_router.get("/conversations")
async def public_conversations(
    limit: int = Query(50, ge=1, le=LIMIT_MAX),
    _key: Dict[str, Any] = Depends(require_api_key),
) -> List[Dict[str, Any]]:
    """One row per customer who has written to us, newest first.

    Built the same way the inbox builds its list: inbound events grouped by
    phone, the latest message deciding the preview. Grouping happens in Python
    rather than in an aggregation so it works on the plain find() the rest of
    this module uses.
    """
    events = await _safe_find(database.db.whatsapp_events, {"kind": "inbound"})

    merged: Dict[str, Dict[str, Any]] = {}
    for event in events:
        phone = thread_key(event.get("phone_key") or event.get("phone"))
        if not phone:
            continue
        at = event.get("received_at")
        existing = merged.get(phone)
        if existing is None or str(at or "") >= str(existing["last_at"] or ""):
            merged[phone] = {
                "phone": phone,
                "name": event.get("profile_name") or "",
                "last_at": at,
                "last_text": event.get("text") or "",
            }

    rows = sorted(merged.values(), key=lambda r: str(r["last_at"] or ""), reverse=True)
    return rows[:limit]


@public_router.get("/messages")
async def public_messages(
    phone: str = Query(..., min_length=1),
    limit: int = Query(50, ge=1, le=LIMIT_MAX),
    _key: Dict[str, Any] = Depends(require_api_key),
) -> List[Dict[str, Any]]:
    """One customer's messages, newest first, inbound and outbound merged.

    Inbound lives in whatsapp_events and outbound in whatsapp_messages, the
    same split the inbox reads, so a caller sees the whole thread rather than
    only one side of it.
    """
    key = thread_key(phone)
    if not key:
        return []

    # kind pins the events read to real inbound messages; the same collection
    # also carries delivery receipts (kind "status"), which are not messages.
    inbound_query = {"kind": "inbound", "$or": [{"phone_key": key}, {"phone": phone}]}
    outbound_query = {"$or": [{"phone_key": key}, {"phone": phone}]}
    inbound = await _safe_find(database.db.whatsapp_events, inbound_query)
    outbound = await _safe_find(database.db.whatsapp_messages, outbound_query)

    rows: List[Dict[str, Any]] = []
    for event in inbound:
        rows.append(
            {
                "direction": "in",
                "text": event.get("text") or "",
                "at": event.get("received_at"),
                "status": None,
            }
        )
    for message in outbound:
        rows.append(
            {
                "direction": message.get("direction") or "out",
                "text": message.get("text") or "",
                "at": message.get("sent_at") or message.get("created_at"),
                "status": message.get("status"),
            }
        )

    rows.sort(key=lambda r: str(r.get("at") or ""), reverse=True)
    return rows[:limit]
