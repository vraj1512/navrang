"""Family trade portal alert engine (Angel One accounts).

Pure rule evaluation over account snapshots + a deduped delivery layer.
Alerts go to every active admin through the existing notify_admins helper
(in-app bell feed + web push), so no new notification plumbing is needed.

Rules (all configurable in `angel_trade_settings`, single doc _id="default"):
  day_loss_limit       per-account day P&L (positions) below -X rupees
  day_profit_target    per-account day P&L above +X rupees (celebration alert)
  low_cash_below       per-account available cash below X rupees
  margin_used_above    per-account margin utilisation above X% of net
  holding_drop_percent per-holding P&L below -X% of invested value
  login_failed         account last_login_status == "error"
  order_rejected       any order with status "rejected" in today's book

Dedupe: one alert per (rule, account, subject) per cooldown window
(default 6h), stored in `angel_trade_alerts`. The alert history is also the
portal's alert feed. Evaluation never raises into the refresh job.
"""

from __future__ import annotations

import logging
import time
import uuid
from typing import Optional

from app.utils.datetime_utils import get_ist_now_isoformat

logger = logging.getLogger(__name__)

SETTINGS_COLLECTION = "angel_trade_settings"
ALERTS_COLLECTION = "angel_trade_alerts"
SETTINGS_ID = "default"

DEFAULT_COOLDOWN_SECONDS = 6 * 3600
ALERT_HISTORY_LIMIT = 200

DEFAULT_RULES = {
    "day_loss_limit": 5000.0,        # rupees; alert when day P&L <= -5000
    "day_profit_target": 10000.0,    # rupees; alert when day P&L >= +10000
    "low_cash_below": 1000.0,        # rupees
    "margin_used_above": 80.0,       # percent of net
    "holding_drop_percent": 15.0,    # percent loss on a single holding
    "login_failed": True,
    "order_rejected": True,
    "cooldown_hours": 6.0,
    "ai_watch": True,             # AI commentary attached when alerts fire
}

SEVERITY = {
    "day_loss": "high", "low_cash": "high", "margin_high": "high",
    "login_failed": "high", "order_rejected": "high",
    "holding_drop": "medium", "day_profit": "info",
}


def _num(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _db():
    from app import database
    if database.db is None:
        raise RuntimeError("Database not available")
    return database.db


def evaluate_rules(account: dict, snapshot: Optional[dict], rules: dict) -> list:
    """Pure: return candidate alerts [{rule, subject, title, body, severity}].

    `account` is the public account view, `snapshot` the stored snapshot
    (may be None). No I/O so tests can drive every branch directly.
    """
    out = []
    label = account.get("label") or account.get("client_code")
    code = account.get("client_code")

    if account.get("enabled") and account.get("last_login_status") == "error" and rules.get("login_failed"):
        out.append({
            "rule": "login_failed", "subject": code,
            "title": f"Angel One login failed: {label}",
            "body": f"{code}: {account.get('last_error') or 'login error'}. Check PIN/TOTP in the trade portal.",
        })

    if not snapshot:
        return out
    summary = snapshot.get("summary") or {}

    loss_limit = _num(rules.get("day_loss_limit"))
    day_pnl = _num(summary.get("day_pnl"))
    if loss_limit > 0 and day_pnl <= -loss_limit:
        out.append({
            "rule": "day_loss", "subject": code,
            "title": f"Day loss limit hit: {label}",
            "body": f"{code} day P&L is ₹{day_pnl:,.0f} (limit -₹{loss_limit:,.0f}). Review positions.",
        })

    profit_target = _num(rules.get("day_profit_target"))
    if profit_target > 0 and day_pnl >= profit_target:
        out.append({
            "rule": "day_profit", "subject": code,
            "title": f"Day profit target reached: {label} 🎉",
            "body": f"{code} day P&L is +₹{day_pnl:,.0f} (target ₹{profit_target:,.0f}).",
        })

    low_cash = _num(rules.get("low_cash_below"))
    cash = _num(summary.get("available_cash"))
    if low_cash > 0 and snapshot.get("funds") and cash < low_cash:
        out.append({
            "rule": "low_cash", "subject": code,
            "title": f"Low cash: {label}",
            "body": f"{code} available cash ₹{cash:,.0f} is below ₹{low_cash:,.0f}.",
        })

    margin_pct = _num(rules.get("margin_used_above"))
    net = _num(summary.get("net"))
    used_margin = _num(summary.get("used_margin"))
    if margin_pct > 0 and net > 0:
        used_pct = used_margin / net * 100.0
        if used_pct >= margin_pct:
            out.append({
                "rule": "margin_high", "subject": code,
                "title": f"Margin utilisation high: {label}",
                "body": f"{code} is using {used_pct:.0f}% of net funds as margin (alert at {margin_pct:.0f}%).",
            })

    drop_pct = _num(rules.get("holding_drop_percent"))
    if drop_pct > 0:
        for holding in snapshot.get("holdings") or []:
            invested = _num(holding.get("averageprice")) * abs(_num(holding.get("quantity")))
            pnl = _num(holding.get("profitandloss"))
            if invested > 0 and pnl < 0 and (-pnl / invested * 100.0) >= drop_pct:
                symbol = holding.get("tradingsymbol") or "?"
                out.append({
                    "rule": "holding_drop", "subject": f"{code}:{symbol}",
                    "title": f"{symbol} down {(-pnl / invested * 100.0):.0f}% ({label})",
                    "body": f"{code} holding {symbol}: ₹{pnl:,.0f} on ₹{invested:,.0f} invested.",
                })

    if rules.get("order_rejected"):
        for order in snapshot.get("orders") or []:
            if str(order.get("status") or "").lower() == "rejected":
                order_id = str(order.get("orderid") or "?")
                symbol = order.get("tradingsymbol") or "?"
                out.append({
                    "rule": "order_rejected", "subject": f"{code}:{order_id}",
                    "title": f"Order rejected: {symbol} ({label})",
                    "body": f"{code} order {order_id} for {symbol} was rejected: {order.get('text') or order.get('rejectreason') or 'see order book'}.",
                })

    for alert in out:
        alert["severity"] = SEVERITY.get(alert["rule"], "medium")
        alert["client_code"] = code
        alert["account_label"] = label
    return out


async def get_settings() -> dict:
    doc = await getattr(_db(), SETTINGS_COLLECTION).find_one({"_id": SETTINGS_ID})
    rules = dict(DEFAULT_RULES)
    if doc:
        rules.update({k: v for k, v in (doc.get("rules") or {}).items() if k in DEFAULT_RULES})
    return {"rules": rules, "updated_at": (doc or {}).get("updated_at")}


async def save_settings(rules: dict) -> dict:
    current = (await get_settings())["rules"]
    for key, value in (rules or {}).items():
        if key not in DEFAULT_RULES:
            raise ValueError(f"Unknown rule: {key}")
        if isinstance(DEFAULT_RULES[key], bool):
            current[key] = bool(value)
        else:
            number = _num(value)
            if number < 0:
                raise ValueError(f"{key} cannot be negative")
            current[key] = number
    await getattr(_db(), SETTINGS_COLLECTION).update_one(
        {"_id": SETTINGS_ID},
        {"$set": {"rules": current, "updated_at": get_ist_now_isoformat()}},
        upsert=True,
    )
    return {"rules": current}


async def _recently_alerted(key: str, cooldown_seconds: float) -> bool:
    doc = await getattr(_db(), ALERTS_COLLECTION).find_one({"dedupe_key": key})
    if not doc:
        return False
    return (time.time() - float(doc.get("created_at_epoch") or 0)) < cooldown_seconds


async def process_alerts(accounts_with_snapshots: list, rules: Optional[dict] = None) -> dict:
    """Evaluate every account, dedupe, persist history and notify admins.

    accounts_with_snapshots: [{account: public_view, snapshot: dict|None}]
    Never raises: an alert failure must not disturb the refresh job.
    """
    from app.utils.notify import notify_admins

    if rules is None:
        rules = (await get_settings())["rules"]
    cooldown = _num(rules.get("cooldown_hours")) * 3600.0 or DEFAULT_COOLDOWN_SECONDS
    fired = skipped = 0
    for entry in accounts_with_snapshots:
        account = entry.get("account") or {}
        try:
            candidates = evaluate_rules(account, entry.get("snapshot"), rules)
        except Exception as exc:
            logger.warning("[AngelTrade] rule evaluation failed for %s: %s",
                           account.get("client_code"), exc)
            continue
        for alert in candidates:
            key = f"{alert['rule']}:{alert['subject']}"
            try:
                if await _recently_alerted(key, cooldown):
                    skipped += 1
                    continue
                doc = {
                    "dedupe_key": key,
                    **alert,
                    "created_at": get_ist_now_isoformat(),
                    "created_at_epoch": time.time(),
                    "delivery": None,
                }
                # Upsert on dedupe_key: the newest alert replaces the old one
                # so the feed shows the latest state, not a growing pile.
                await getattr(_db(), ALERTS_COLLECTION).update_one(
                    {"dedupe_key": key},
                    {"$set": doc, "$setOnInsert": {"_id": uuid.uuid4().hex}},
                    upsert=True)
                delivery = await notify_admins(
                    alert["title"], alert["body"], url="/trade",
                    ntype="angel_trade", tag=key,
                )
                if isinstance(delivery, dict):
                    await getattr(_db(), ALERTS_COLLECTION).update_one(
                        {"dedupe_key": key}, {"$set": {"delivery": delivery}})
                    if not delivery.get("push_accepted"):
                        logger.warning("[AngelTrade] no push service accepted alert %s (admins=%s, in_app=%s)",
                                       key, delivery.get("admins", 0), delivery.get("in_app", 0))
                fired += 1
            except Exception as exc:
                logger.warning("[AngelTrade] alert delivery failed (%s): %s", key, exc)
    return {"fired": fired, "deduped": skipped}


async def alert_feed(limit: int = 50) -> list:
    docs = await getattr(_db(), ALERTS_COLLECTION).find({}).sort(
        "created_at_epoch", -1).to_list(length=min(limit, ALERT_HISTORY_LIMIT))
    for doc in docs:
        doc.pop("dedupe_key", None)
    return docs


async def run_alert_sweep() -> dict:
    """Called by the refresh job after snapshots: load everything and process."""
    from app.services.angel_one_service import angel_one_monitor
    summary = await angel_one_monitor.summary()
    accounts = []
    for card in summary.get("accounts", []):
        account = card.get("account") or {}
        snapshot = await angel_one_monitor.get_cached_snapshot(account["id"]) if account.get("id") else None
        accounts.append({"account": account, "snapshot": snapshot})
    return await process_alerts(accounts)
