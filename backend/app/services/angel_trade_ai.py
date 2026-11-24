"""AI manager for the family trade portal.

Builds a compact, secret-free context of every Angel One account (funds,
holdings, positions, orders, recent alerts) and talks to the configured
OpenAI-compatible provider (ai_provider_service.effective_provider — the
same provider the ERP's RAG/AI stack uses, switchable in Settings).

Two surfaces:
  chat(messages)  — conversational manager over the live portfolio context.
  daily_brief()   — one-shot morning/evening briefing, also used by the
                    scheduler to push a summary notification to admins.

ADVISORY ONLY: the system prompt forbids trade execution and the underlying
SmartAPI service is a read-only allowlist, so nothing here can place orders.
Answers must be grounded in the supplied context; the model is told to say
when data is missing or stale instead of inventing numbers.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Optional

import httpx

from app.utils.datetime_utils import get_ist_now_isoformat
from app.services import angel_one_service as broker

logger = logging.getLogger(__name__)

CHAT_TIMEOUT = httpx.Timeout(60.0, connect=10.0)
MAX_HISTORY_MESSAGES = 12
MAX_CONTEXT_HOLDINGS = 60      # keep the prompt bounded on big portfolios
MAX_CONTEXT_ORDERS = 40
BRIEF_COLLECTION = "angel_trade_briefs"
MACRO_COLLECTION = "angel_trade_macro"
MACRO_ID = "latest"
MACRO_TTL_SECONDS = 6 * 3600
SNAPSHOT_STALE_SECONDS = 2 * 3600

SYSTEM_PROMPT = """You are the AI manager of a family's Angel One (Angel Broking) trading accounts in India, covering NSE/BSE equity and MCX commodities. You see a JSON context with every account's funds, holdings, positions, orders, today's executed fills (trades) and recent alerts.

Rules:
- You are ADVISORY ONLY. You cannot place, modify or cancel orders, and you must never pretend to. If asked to trade, explain what to do in the Angel One app instead.
- Ground every number in the context. If data is missing or a snapshot is stale, say so plainly.
- Amounts are Indian rupees. Use Indian formatting (lakhs/crores where natural).
- MCX symbols usually end in FUT/OPT or carry commodity names (GOLD, SILVER, CRUDEOIL, NATURALGAS, COPPER, ZINC); equity holdings usually end in -EQ. Commodity trading runs till 23:30 IST; equity closes 15:30 IST.
- Be concise and practical: highlight risks (losses, margin, low cash, rejected orders, failed logins) first, then opportunities. No generic disclaimers beyond one short line when giving an opinion.
- You manage the WHOLE family view: compare accounts, spot concentration (same symbol across accounts), and total exposure.
- If macro_context is present, treat it as advisory colour from external public feeds (tanker traffic, quakes, conflict news). Weigh it for commodity exposure but never treat it as a trade instruction or price forecast.
- If history is present, it is the family's RECORDED trading history: daily P&L/net roll-ups, executed fills per day, order outcome counts and recent orders/fills. Learn from it: spot recurring loss days, repeated rejected orders, symbols traded often, drift in margin/cash. Cite concrete dates/numbers from it. History only starts from when recording began — never claim longer coverage than the data shows, and absence of history is not a signal.
- When asked to compare or review, ALWAYS cover both sides: MCX commodities (gold/silver/crude/gas/copper) AND equity shares. For commodities, explicitly join macro_context signals to the family's actual holdings/positions (which account holds what, worth how much) and name held commodities with NO world signal. For equity, judge from the numbers (P&L, concentration, sector mix); world feeds rarely cover single shares, so say so rather than inventing macro links.
"""


def _truncate(items: list, limit: int) -> list:
    items = items or []
    return items[:limit]


def build_context(summary: dict, snapshots: dict, alerts: list,
                  macro: Optional[dict] = None,
                  history: Optional[dict] = None) -> dict:
    """Pure: compact JSON-safe context. `snapshots` maps account id -> full
    snapshot doc. Never includes credentials or tokens (summary/snapshots
    are already secret-free, this also strips raw noise)."""
    accounts = []
    now = time.time()
    for card in summary.get("accounts", []):
        account = card.get("account") or {}
        snapshot = snapshots.get(account.get("id")) or {}
        summary_block = snapshot.get("summary") or {}
        age = now - float(snapshot.get("fetched_at_epoch") or 0)
        accounts.append({
            "label": account.get("label"),
            "client_code": account.get("client_code"),
            "enabled": account.get("enabled"),
            "login_status": account.get("last_login_status"),
            "login_error": account.get("last_error"),
            "snapshot_age_minutes": round(age / 60.0) if snapshot else None,
            "snapshot_stale": bool(snapshot) and age > SNAPSHOT_STALE_SECONDS,
            "summary": summary_block,
            "holdings": [
                {k: h.get(k) for k in ("tradingsymbol", "quantity", "averageprice",
                                       "ltp", "profitandloss", "pnlpercentage", "exchange")}
                for h in _truncate(snapshot.get("holdings"), MAX_CONTEXT_HOLDINGS)
            ],
            "positions": [
                dict({k: p.get(k) for k in ("tradingsymbol", "netqty", "ltp",
                                            "expirydate", "producttype", "lotsize",
                                            "unrealised", "realised", "exchange")},
                     buyavgprice=broker.position_avgs(p)[0],
                     sellavgprice=broker.position_avgs(p)[1])
                for p in snapshot.get("positions") or []
                if str(p.get("netqty") or "0") not in ("0", "0.0", "")
            ],
            "orders": [
                {k: o.get(k) for k in ("tradingsymbol", "transactiontype", "quantity",
                                       "price", "status", "exchange", "ordertime")}
                for o in _truncate(snapshot.get("orders"), MAX_CONTEXT_ORDERS)
            ],
            "trades": [
                {k: t.get(k) for k in ("tradingsymbol", "transactiontype", "fillsize",
                                       "fillprice", "exchange", "filltime")}
                for t in _truncate(snapshot.get("trades"), MAX_CONTEXT_ORDERS)
            ],
            "section_errors": snapshot.get("errors") or {},
        })
    return {
        "generated_at": get_ist_now_isoformat(),
        "totals": summary.get("totals") or {},
        "accounts": accounts,
        "recent_alerts": [
            {k: a.get(k) for k in ("title", "body", "severity", "created_at")}
            for a in _truncate(alerts, 15)
        ],
        # Optional macro signals (GEV bridge / direct feeds). Present only
        # while fresh; briefs and chat behave identically when absent.
        **({"macro_context": macro} if macro else {}),
        # Recorded history digest (daily P&L trend, executed fills, order
        # outcomes). Present only once history exists; absence means "no
        # recorded history yet", never a market signal.
        **({"history": history} if history else {}),
    }


async def save_macro_context(payload: dict) -> dict:
    """Ingest external macro signals (gods-eye-view bridge or direct feeds).
    Size-capped upstream by the router; stored as one latest doc with TTL."""
    from app import database
    doc = {"_id": MACRO_ID, **payload,
           "received_at_epoch": time.time(),
           "received_at": get_ist_now_isoformat()}
    if database.db is not None:
        await database.db.angel_trade_macro.update_one(
            {"_id": MACRO_ID}, {"$set": doc}, upsert=True)
    return doc


async def get_fresh_macro() -> Optional[dict]:
    from app import database
    if database.db is None:
        return None
    doc = await database.db.angel_trade_macro.find_one({"_id": MACRO_ID})
    if not doc:
        return None
    if time.time() - float(doc.get("received_at_epoch") or 0) > MACRO_TTL_SECONDS:
        return None
    return {k: v for k, v in doc.items() if k not in ("_id", "received_at_epoch")}


async def gather_context() -> dict:
    from app.services.angel_one_service import angel_one_monitor
    from app.services import angel_trade_alerts

    summary = await angel_one_monitor.summary()
    snapshots = {}
    for card in summary.get("accounts", []):
        account_id = (card.get("account") or {}).get("id")
        if account_id:
            snapshot = await angel_one_monitor.get_cached_snapshot(account_id)
            if snapshot:
                snapshots[account_id] = snapshot
    alerts = await angel_trade_alerts.alert_feed(limit=15)
    macro = await get_fresh_macro()
    from app.services import angel_trade_history
    history = await angel_trade_history.history_digest()
    return build_context(summary, snapshots, alerts, macro=macro, history=history)


async def _trade_provider() -> dict:
    """Trade AI provider. Owner decision 2026-11-24: use the Alibaba token
    plan endpoint (same base URL jcode uses) via TRADE_AI_* env, falling
    back to the ERP's shared provider when unset."""
    base_url = (os.getenv("TRADE_AI_BASE_URL") or "").strip().rstrip("/")
    api_key = (os.getenv("TRADE_AI_API_KEY") or "").strip()
    if base_url and api_key:
        if not base_url.endswith("/v1"):
            base_url = f"{base_url}/v1"
        return {"api_key": api_key, "base_url": base_url,
                "model": (os.getenv("TRADE_AI_MODEL") or "deepseek-v4.1-flash").strip(),
                "source": "trade-env", "configured": True}
    from app.services.ai_provider_service import effective_provider
    return await effective_provider()


async def _complete(messages: list, *, max_tokens: int = 2400,
                    transport: Optional[httpx.AsyncBaseTransport] = None) -> str:
    provider = await _trade_provider()
    if not provider.get("configured"):
        raise RuntimeError("AI provider not configured. Set it in ERP Settings → AI provider.")
    # Reasoning models (deepseek v4.1) spend completion tokens on
    # reasoning_content before the visible answer; a tight cap returns an
    # empty reply. Give them headroom — callers' caps describe the ANSWER.
    # Observed in production 2026-11-24: a portfolio review burned ~1300
    # reasoning tokens; +1500 headroom still returned empty on bigger
    # contexts. 4000 covers reasoning while keeping the answer cap honest.
    request_cap = max_tokens
    if "deepseek" in provider["model"].lower():
        request_cap = max_tokens + 4000
    async with httpx.AsyncClient(timeout=CHAT_TIMEOUT, transport=transport) as client:
        response = await client.post(
            f"{provider['base_url']}/chat/completions",
            headers={"Authorization": f"Bearer {provider['api_key']}",
                     "Content-Type": "application/json"},
            json={"model": provider["model"], "messages": messages,
                  "max_tokens": request_cap, "temperature": 0.3},
        )
    if response.is_error:
        raise RuntimeError(f"AI provider error {response.status_code}: {response.text[:200]}")
    data = response.json()
    reply = ((data.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
    if not reply.strip():
        raise RuntimeError("AI provider returned an empty reply")
    return reply.strip()


async def chat(history: list, *, transport: Optional[httpx.AsyncBaseTransport] = None) -> dict:
    """history: [{role: user|assistant, content: str}] newest last."""
    import json

    cleaned = [
        {"role": m["role"], "content": str(m.get("content") or "")[:4000]}
        for m in (history or [])[-MAX_HISTORY_MESSAGES:]
        if m.get("role") in ("user", "assistant") and str(m.get("content") or "").strip()
    ]
    if not cleaned or cleaned[-1]["role"] != "user":
        raise ValueError("Last message must be from the user")
    context = await gather_context()
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "system", "content": "PORTFOLIO CONTEXT (JSON):\n" + json.dumps(context, ensure_ascii=False, default=str)},
        *cleaned,
    ]
    reply = await _complete(messages, transport=transport)
    return {"reply": reply, "context_at": context["generated_at"],
            "accounts_in_context": len(context["accounts"])}


async def daily_brief(*, kind: str = "morning",
                      transport: Optional[httpx.AsyncBaseTransport] = None) -> dict:
    """One-shot briefing. Persists the latest brief per kind for the portal."""
    context = await gather_context()
    if not context["accounts"]:
        return {"kind": kind, "brief": "No Angel One accounts are configured yet. Add them in the trade portal.",
                "generated_at": context["generated_at"], "skipped_ai": True}
    import json

    ask = (
        "Give the family's MORNING briefing before markets open: overnight risks, cash and margin readiness per account, positions to watch (equity and MCX), and anything needing action today. Max 180 words."
        if kind == "morning" else
        "Give the family's CLOSING briefing: day P&L per account and combined, what worked, what hurt, rejected orders or login problems, and what to watch for tomorrow (including MCX evening session). Max 180 words."
    )
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "system", "content": "PORTFOLIO CONTEXT (JSON):\n" + json.dumps(context, ensure_ascii=False, default=str)},
        {"role": "user", "content": ask},
    ]
    brief = await _complete(messages, max_tokens=500, transport=transport)
    doc = {"_id": kind, "kind": kind, "brief": brief,
           "generated_at": context["generated_at"], "generated_at_epoch": time.time()}
    from app import database
    if database.db is not None:
        await database.db.angel_trade_briefs.update_one({"_id": kind}, {"$set": doc}, upsert=True)
    return doc


async def watch_comment(*, transport: Optional[httpx.AsyncBaseTransport] = None) -> str:
    """Short advisory read pushed by the 24x7 watch job when alerts fire."""
    import json

    context = await gather_context()
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "system", "content": "PORTFOLIO CONTEXT (JSON):\n" + json.dumps(context, ensure_ascii=False, default=str)},
        {"role": "user", "content": (
            "Alerts just fired (see recent_alerts). In at most 90 words, tell the family "
            "what happened, how serious it is, and the single most useful next action "
            "per affected account. Advisory only."
        )},
    ]
    return await _complete(messages, max_tokens=300, transport=transport)


async def get_latest_briefs() -> list:
    from app import database
    if database.db is None:
        return []
    return await database.db.angel_trade_briefs.find({}).to_list(length=5)
