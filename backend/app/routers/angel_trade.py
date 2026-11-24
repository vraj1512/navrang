"""Family trade portal API — alerts, rules, AI manager, agent feed.

Admin-only. Read-only against the broker (the SmartAPI service allowlist
guarantees no order can ever be placed). The AI surface is advisory.

`GET /angel-trade/agent-feed` is the stable, secret-free JSON contract for
external 24x7 agents (pi / Hermes / a gods-eye-view MCP bridge): portfolio
context + recent alerts + latest briefs in one call, so an outside agent
can monitor and suggest without touching credentials.
"""

from __future__ import annotations

import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from app.dependencies import require_role
from app.models.user import UserRole
from app.services import angel_one_service as broker
from app.services import angel_trade_ai as ai
from app.services import angel_trade_alerts as alerts_svc
from app.services import angel_trade_compare as compare_svc
from app.services import angel_trade_history as history_svc

router = APIRouter(prefix="/angel-trade", tags=["Family Trade Portal"])
log = logging.getLogger(__name__)

_admin = require_role([UserRole.ADMIN])


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    messages: List[ChatMessage] = Field(min_length=1, max_length=24)


class RulesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day_loss_limit: Optional[float] = Field(default=None, ge=0)
    day_profit_target: Optional[float] = Field(default=None, ge=0)
    low_cash_below: Optional[float] = Field(default=None, ge=0)
    margin_used_above: Optional[float] = Field(default=None, ge=0, le=100)
    holding_drop_percent: Optional[float] = Field(default=None, ge=0, le=100)
    login_failed: Optional[bool] = None
    order_rejected: Optional[bool] = None
    cooldown_hours: Optional[float] = Field(default=None, ge=0, le=168)
    ai_watch: Optional[bool] = None


class BriefRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: str = Field(default="morning", pattern="^(morning|closing)$")


class MacroSignal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=40)
    kind: str = Field(min_length=1, max_length=40)
    headline: str = Field(min_length=1, max_length=300)
    metric: Optional[str] = Field(default=None, max_length=120)
    severity: str = Field(default="info", pattern="^(info|medium|high)$")
    url: Optional[str] = Field(default=None, max_length=500)


class MacroContext(BaseModel):
    """External macro signals (gods-eye-view bridge or direct public feeds).
    Advisory colour for the AI manager, never a trade instruction."""
    model_config = ConfigDict(extra="forbid")
    source: str = Field(min_length=1, max_length=40)
    signals: List[MacroSignal] = Field(default_factory=list, max_length=20)
    note: Optional[str] = Field(default=None, max_length=500)


@router.get("/auth-verify")
async def auth_verify(_: dict = Depends(_admin)):
    """Cheap admin-session check for the Godview nginx front door.

    nginx `auth_request` calls this with the browser's access_token cookie;
    200 means the caller is an active ERP admin, anything else denies the
    Godview request before it is ever proxied. No portfolio data is returned.
    """
    return {"ok": True}


@router.get("/overview")
async def overview(_: dict = Depends(_admin)):
    """One call for the portal: accounts + totals + alert feed + briefs."""
    return {
        "portfolio": await broker.angel_one_monitor.summary(),
        "alerts": await alerts_svc.alert_feed(limit=50),
        "rules": (await alerts_svc.get_settings())["rules"],
        "briefs": await ai.get_latest_briefs(),
    }


@router.get("/rules")
async def get_rules(_: dict = Depends(_admin)):
    return await alerts_svc.get_settings()


@router.put("/rules")
async def put_rules(body: RulesUpdate, _: dict = Depends(_admin)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    try:
        return await alerts_svc.save_settings(updates)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/alerts")
async def get_alerts(_: dict = Depends(_admin)):
    return {"alerts": await alerts_svc.alert_feed(limit=100)}


@router.get("/history")
async def get_history(
    account_id: Optional[str] = Query(default=None, max_length=64),
    days: int = Query(default=30, ge=1, le=365),
    limit: int = Query(default=2000, ge=1, le=2000),
    _: dict = Depends(_admin),
):
    """Recorded history for the History tab: 30-min summary series + every
    order the book ever showed + executed fills. Read-only, admin-only."""
    return await history_svc.history_feed(account_id, days=days, limit=limit)


@router.post("/ai/chat")
async def ai_chat(body: ChatRequest, _: dict = Depends(_admin)):
    try:
        return await ai.chat([m.model_dump() for m in body.messages])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.post("/ai/brief")
async def ai_brief(body: BriefRequest, _: dict = Depends(_admin)):
    try:
        return await ai.daily_brief(kind=body.kind)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.post("/watch/run")
async def run_watch(_: dict = Depends(_admin)):
    """Manual watch cycle: refresh all accounts, sweep alerts, AI suggestion
    when something fired. Same path the 24x7 scheduler uses."""
    from app.scheduler.jobs import angel_trade_watch_cycle
    return await angel_trade_watch_cycle()


@router.post("/macro-context")
async def post_macro_context(body: MacroContext, _: dict = Depends(_admin)):
    """Ingest macro signals for the AI manager (TTL 6h, latest wins)."""
    doc = await ai.save_macro_context(body.model_dump(exclude_none=True))
    return {"ok": True, "received_at": doc["received_at"],
            "signals": len(body.signals)}


@router.get("/macro-compare")
async def macro_compare(_: dict = Depends(_admin)):
    """World signals joined to actual family exposure — MCX commodities
    and shares (World tab + external agents). Cached snapshots only;
    advisory colour."""
    return await compare_svc.macro_compare()


@router.get("/agent-feed")
async def agent_feed(_: dict = Depends(_admin)):
    """Stable contract for external monitoring agents (pi/Hermes/GEV MCP).
    Secret-free by construction: context is built from sanitized snapshots.
    recent_alerts is inside context; alerts also repeated top-level for
    agents that only want the feed."""
    return {
        "context": await ai.gather_context(),
        "alerts": await alerts_svc.alert_feed(limit=30),
        "briefs": await ai.get_latest_briefs(),
        "capabilities": {
            "read_only": True,
            "can_place_orders": False,
            "refresh_endpoint": "/api/angel-one/refresh-all",
            "chat_endpoint": "/api/angel-trade/ai/chat",
            "macro_ingest_endpoint": "/api/angel-trade/macro-context",
            "macro_compare_endpoint": "/api/angel-trade/macro-compare",
        },
    }
