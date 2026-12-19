"""Append-only broker history for the family trade portal.

The live snapshot (angel_one_snapshots) only ever holds the LATEST state and
Angel One's order book only covers today. This module keeps the full story
in MongoDB so the AI manager can learn from what actually happened:

  angel_trade_history   one compact doc per 30-min watch cycle per account
                        (funds + holdings + open positions + day summary)
  angel_trade_orders    every order the book ever showed, upserted by
                        (account, orderid) so status transitions survive
  angel_trade_trades    every executed fill (getTradeBook), upserted by
                        (account, orderid, filltime, fillsize, fillprice)

Everything here is read-only against the broker: the SmartAPI service
allowlist guarantees no order can ever be placed. Writes only ever touch
the three angel_trade_* history collections above.
"""
from __future__ import annotations

import logging
import time
from decimal import Decimal, InvalidOperation
from typing import Optional

from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)

HISTORY_COLLECTION = "angel_trade_history"
ORDERS_COLLECTION = "angel_trade_orders"
TRADES_COLLECTION = "angel_trade_trades"

# Retention: ~48 docs/day/account → ~17.5k/year/account. Keep two years of
# 30-minute history; orders and fills are kept forever (they are small and
# they are the actual trading record the family wants to learn from).
HISTORY_TTL_SECONDS = 730 * 24 * 3600

MAX_SERIES_POINTS = 2000       # ~6 weeks of 30-min cycles in one API call
MAX_ORDER_ROWS = 500
MAX_TRADE_ROWS = 500

# AI context budget: compact daily roll-ups, never raw dumps.
DIGEST_DAYS = 14
DIGEST_RECENT_ORDERS = 25
DIGEST_RECENT_FILLS = 25


def _db():
    from app import database
    if database.db is None:
        raise RuntimeError("Database not available")
    return database.db


def _num(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _identity_str(value) -> str:
    """Canonical string for fill identity fields.

    Stored documents and the upsert filter must agree, otherwise a numeric
    broker value (10 / 10.0) is stored as a number while the next run filters
    on the string form and inserts a duplicate. Integral floats collapse to
    the plain integer spelling so 10, 10.0 and "10" share one identity.
    """
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _fill_number_str(value) -> str:
    """Canonical decimal spelling for fillsize/fillprice identities.

    Numeric and string spellings of the same amount (10, 10.0, "10.00",
    "2485.50") collapse to one value so a redelivered fill matches the
    already-stored row.
    """
    text = _identity_str(value).strip()
    if not text:
        return ""
    try:
        dec = Decimal(text)
    except (InvalidOperation, ValueError):
        return text
    if not dec.is_finite():
        return text
    if dec == 0:
        return "0"
    return format(dec.normalize(), "f")


def _legacy_fill_keys(account_id: str, fill: dict, key: dict) -> list:
    """Queries for fill rows written before identity canonicalization.

    Older rows kept the broker's raw fillsize/fillprice/filltime values while
    the upsert filter used their string forms. Match those shapes once so the
    first run after upgrade updates the existing row instead of inserting a
    duplicate beside it.
    """
    combinations = [{"account_id": account_id}]
    for field in ("orderid", "filltime", "fillsize", "fillprice"):
        raw = fill.get(field)
        choices = [key[field]]
        for candidate in (raw, "" if raw is None else str(raw)):
            if candidate not in choices:
                choices.append(candidate)
        combinations = [
            {**base, field: candidate}
            for base in combinations
            for candidate in choices
        ]
    return [query for query in combinations if query != key]


def _position_avgs(p: dict) -> tuple:
    # Lazy import: angel_one_service imports this module inside functions.
    from app.services.angel_one_service import position_avgs
    return position_avgs(p)


def _epoch(iso: Optional[str]) -> float:
    """Best-effort ISO→epoch for broker timestamps; 0 when unparseable."""
    if not iso:
        return 0.0
    try:
        from datetime import datetime
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except (ValueError, TypeError):
        return 0.0


# ─────────────────────────── writers ───────────────────────────

async def record_snapshot(account_id: str, client_code: str, label: str,
                          snapshot: dict) -> None:
    """Append one history point for a fresh snapshot. Never raises: history
    must not break the live monitor if Mongo hiccups."""
    try:
        funds = snapshot.get("funds") or {}
        holdings = snapshot.get("holdings") or []
        positions = snapshot.get("positions") or []
        doc = {
            "account_id": account_id,
            "client_code": client_code,
            "label": label,
            "fetched_at": snapshot.get("fetched_at"),
            "fetched_at_epoch": float(snapshot.get("fetched_at_epoch") or time.time()),
            "summary": snapshot.get("summary") or {},
            "funds": {k: _num(funds.get(k)) for k in (
                "availablecash", "net", "utiliseddebits", "utilisedpayout",
                "collateral", "availablelimitmargin",
                "m2munrealized", "m2mrealized")},
            "holdings": [
                {k: h.get(k) for k in ("tradingsymbol", "exchange", "quantity",
                                       "averageprice", "ltp", "profitandloss")}
                for h in holdings if isinstance(h, dict)
            ],
            "positions": [
                dict({k: p.get(k) for k in ("tradingsymbol", "exchange", "netqty",
                                            "ltp", "expirydate", "producttype",
                                            "lotsize", "unrealised", "realised")},
                     buyavgprice=_position_avgs(p)[0],
                     sellavgprice=_position_avgs(p)[1])
                for p in positions if isinstance(p, dict)
                and _num(p.get("netqty")) != 0
            ],
            "errors": snapshot.get("errors") or {},
        }
        # Idempotent per (account, fetch): re-running a refresh in the same
        # second cannot duplicate a point.
        await getattr(_db(), HISTORY_COLLECTION).update_one(
            {"account_id": account_id,
             "fetched_at_epoch": doc["fetched_at_epoch"]},
            {"$set": doc}, upsert=True)
        await record_orders(account_id, client_code, label,
                            snapshot.get("orders") or [])
    except Exception as exc:  # noqa: BLE001 — history is best-effort
        logger.warning("[AngelTrade] history snapshot write failed: %s", exc)


async def record_orders(account_id: str, client_code: str, label: str,
                        orders: list) -> int:
    """Upsert every order-book row; latest status wins, first_seen kept."""
    written = 0
    try:
        col = getattr(_db(), ORDERS_COLLECTION)
        now = time.time()
        for order in orders or []:
            if not isinstance(order, dict):
                continue
            order_id = str(order.get("orderid") or "").strip()
            if not order_id:
                continue
            doc = {
                "account_id": account_id,
                "client_code": client_code,
                "account_label": label,
                "orderid": order_id,
                "tradingsymbol": order.get("tradingsymbol"),
                "exchange": order.get("exchange"),
                "transactiontype": order.get("transactiontype"),
                "quantity": order.get("quantity"),
                "price": order.get("price"),
                "averageprice": order.get("averageprice"),
                "status": order.get("status"),
                "text": order.get("text"),
                "ordertime": order.get("ordertime"),
                "updatetime": order.get("updatetime"),
                "last_seen_epoch": now,
            }
            await col.update_one(
                {"account_id": account_id, "orderid": order_id},
                {"$set": doc, "$setOnInsert": {"first_seen_epoch": now}},
                upsert=True)
            written += 1
    except Exception as exc:  # noqa: BLE001
        logger.warning("[AngelTrade] order history write failed: %s", exc)
    return written


async def record_trades(account_id: str, client_code: str, label: str,
                        fills: list) -> int:
    """Upsert executed fills from getTradeBook. Deduped by fill identity."""
    written = 0
    try:
        col = getattr(_db(), TRADES_COLLECTION)
        now = time.time()
        for fill in fills or []:
            if not isinstance(fill, dict):
                continue
            key = {
                "account_id": account_id,
                "orderid": _identity_str(fill.get("orderid")),
                "filltime": _identity_str(fill.get("filltime")),
                "fillsize": _fill_number_str(fill.get("fillsize")),
                "fillprice": _fill_number_str(fill.get("fillprice")),
            }
            if not key["orderid"] and not key["filltime"]:
                continue
            doc = {
                **key,
                "client_code": client_code,
                "account_label": label,
                "tradingsymbol": fill.get("tradingsymbol"),
                "exchange": fill.get("exchange"),
                "transactiontype": fill.get("transactiontype"),
                "fill_epoch": _epoch(fill.get("filltime")),
                "last_seen_epoch": now,
            }
            legacy_match = None
            for legacy_query in _legacy_fill_keys(account_id, fill, key):
                legacy_match = await col.find_one(legacy_query)
                if legacy_match is not None:
                    break
            if legacy_match is not None:
                try:
                    await col.update_one(
                        {"_id": legacy_match["_id"]}, {"$set": doc})
                except DuplicateKeyError:
                    # A canonical row already won; refresh it without
                    # deleting either historical row.
                    try:
                        await col.update_one(key, {"$set": doc}, upsert=False)
                    except Exception as exc:  # noqa: BLE001
                        logger.warning(
                            "[AngelTrade] legacy fill migration failed: %s", exc)
                        continue
                except Exception as exc:  # noqa: BLE001
                    logger.warning(
                        "[AngelTrade] legacy fill migration failed: %s", exc)
                    continue
                written += 1
                continue
            try:
                await col.update_one(
                    key,
                    {"$set": doc, "$setOnInsert": {"first_seen_epoch": now}},
                    upsert=True)
            except DuplicateKeyError:
                # Concurrent writer inserted the same fill identity between
                # our match and insert. Update the winner's row in place; no
                # duplicate insert and no lost fill.
                try:
                    await col.update_one(key, {"$set": doc}, upsert=False)
                except Exception as exc:  # noqa: BLE001
                    logger.warning(
                        "[AngelTrade] trade dedupe race unresolved: %s", exc)
                    continue
            except Exception as exc:  # noqa: BLE001
                logger.warning("[AngelTrade] trade history write failed: %s", exc)
                continue
            written += 1
    except Exception as exc:  # noqa: BLE001
        logger.warning("[AngelTrade] trade history write failed: %s", exc)
    return written


async def purge_account(account_id: str) -> None:
    """Delete every history trace when an account is removed (matches the
    delete-account promise: credentials AND snapshots are deleted)."""
    for name in (HISTORY_COLLECTION, ORDERS_COLLECTION, TRADES_COLLECTION):
        try:
            await getattr(_db(), name).delete_many({"account_id": account_id})
        except Exception as exc:  # noqa: BLE001
            logger.warning("[AngelTrade] history purge failed (%s): %s", name, exc)


# ─────────────────────────── readers (portal) ───────────────────────────

async def history_feed(account_id: Optional[str] = None, *,
                       days: int = 30, limit: int = MAX_SERIES_POINTS) -> dict:
    """One call for the History tab: summary series + order log + fills."""
    days = max(1, min(int(days), 365))
    limit = max(1, min(int(limit), MAX_SERIES_POINTS))
    cutoff = time.time() - days * 24 * 3600
    query = {"fetched_at_epoch": {"$gte": cutoff}}
    if account_id:
        query["account_id"] = account_id
    series = await getattr(_db(), HISTORY_COLLECTION).find(query).sort(
        "fetched_at_epoch", -1).to_list(length=limit)
    series = [
        {"account_id": d.get("account_id"), "client_code": d.get("client_code"),
         "label": d.get("label"), "fetched_at": d.get("fetched_at"),
         "fetched_at_epoch": d.get("fetched_at_epoch"),
         "summary": d.get("summary") or {}, "errors": d.get("errors") or {}}
        for d in series
    ]
    series.reverse()  # oldest first for charting

    order_query = {"last_seen_epoch": {"$gte": cutoff}}
    trade_query = {"last_seen_epoch": {"$gte": cutoff}}
    if account_id:
        order_query["account_id"] = account_id
        trade_query["account_id"] = account_id
    orders = await getattr(_db(), ORDERS_COLLECTION).find(order_query).sort(
        "last_seen_epoch", -1).to_list(length=MAX_ORDER_ROWS)
    trades = await getattr(_db(), TRADES_COLLECTION).find(trade_query).sort(
        "last_seen_epoch", -1).to_list(length=MAX_TRADE_ROWS)
    for rows in (orders, trades):
        for row in rows:
            row.pop("_id", None)
            row.pop("first_seen_epoch", None)
            row.pop("last_seen_epoch", None)
    return {"days": days, "snapshots": series, "orders": orders, "trades": trades}


# ─────────────────────────── AI learning digest ───────────────────────────

def _ist_day(epoch: float) -> str:
    from datetime import datetime, timedelta, timezone
    ist = timezone(timedelta(hours=5, minutes=30))
    return datetime.fromtimestamp(epoch, ist).strftime("%Y-%m-%d")


def build_digest(series: list, orders: list, trades: list) -> dict:
    """Pure: compact daily roll-ups the AI can reason over. Groups the
    snapshot series by IST day (last point of day wins for net/holdings;
    day_pnl takes the day's last reading). Orders/fills counted per day."""
    by_day: dict = {}
    for point in series or []:
        epoch = float(point.get("fetched_at_epoch") or 0)
        if not epoch:
            continue
        day = _ist_day(epoch)
        bucket = by_day.setdefault(day, {"date": day, "_epoch": 0.0,
                                         "accounts": {}})
        account = str(point.get("client_code") or point.get("account_id") or "?")
        prev = bucket["accounts"].get(account)
        if prev is None or epoch >= prev["_epoch"]:
            summary = point.get("summary") or {}
            bucket["accounts"][account] = {
                "_epoch": epoch,
                "net": _num(summary.get("net")),
                "available_cash": _num(summary.get("available_cash")),
                "day_pnl": _num(summary.get("day_pnl")),
                "holdings_value": _num(summary.get("holdings_value")),
                "holdings_pnl": _num(summary.get("holdings_pnl")),
            }
        bucket["_epoch"] = max(bucket["_epoch"], epoch)
    daily = []
    for day in sorted(by_day)[-DIGEST_DAYS:]:
        bucket = by_day[day]
        accounts = {code: {k: v for k, v in vals.items() if k != "_epoch"}
                    for code, vals in bucket["accounts"].items()}
        daily.append({
            "date": day,
            "family_day_pnl": round(sum(a["day_pnl"] for a in accounts.values()), 2),
            "family_net": round(sum(a["net"] for a in accounts.values()), 2),
            "family_holdings_value": round(sum(a["holdings_value"] for a in accounts.values()), 2),
            "accounts": accounts,
        })

    fills_by_day: dict = {}
    for fill in trades or []:
        epoch = float(fill.get("fill_epoch") or 0) or _epoch(fill.get("filltime"))
        day = _ist_day(epoch) if epoch else "unknown"
        entry = fills_by_day.setdefault(day, {"fills": 0, "buy_value": 0.0, "sell_value": 0.0})
        entry["fills"] += 1
        value = _num(fill.get("fillsize")) * _num(fill.get("fillprice"))
        side = str(fill.get("transactiontype") or "").upper()
        if side == "BUY":
            entry["buy_value"] += value
        elif side == "SELL":
            entry["sell_value"] += value
    for entry in fills_by_day.values():
        entry["buy_value"] = round(entry["buy_value"], 2)
        entry["sell_value"] = round(entry["sell_value"], 2)

    order_status_counts: dict = {}
    for order in orders or []:
        status = str(order.get("status") or "unknown").lower()
        order_status_counts[status] = order_status_counts.get(status, 0) + 1

    def compact_order(o):
        return {k: o.get(k) for k in ("account_label", "tradingsymbol", "exchange",
                                      "transactiontype", "quantity", "price",
                                      "averageprice", "status", "ordertime", "text")
                if o.get(k) not in (None, "")}

    def compact_fill(f):
        return {k: f.get(k) for k in ("account_label", "tradingsymbol", "exchange",
                                      "transactiontype", "fillsize", "fillprice",
                                      "filltime")
                if f.get(k) not in (None, "")}

    return {
        "daily": daily,
        "fills_by_day": dict(sorted(fills_by_day.items())[-DIGEST_DAYS:]),
        "order_status_counts": order_status_counts,
        "recent_orders": [compact_order(o) for o in (orders or [])[:DIGEST_RECENT_ORDERS]],
        "recent_fills": [compact_fill(f) for f in (trades or [])[:DIGEST_RECENT_FILLS]],
    }


async def history_digest(days: int = DIGEST_DAYS) -> Optional[dict]:
    """Digest for the AI context. None when there is no history yet (the AI
    prompt must treat absence as 'no recorded history', never as a signal)."""
    try:
        cutoff = time.time() - max(1, days) * 24 * 3600
        series = await getattr(_db(), HISTORY_COLLECTION).find(
            {"fetched_at_epoch": {"$gte": cutoff}}).sort(
            "fetched_at_epoch", 1).to_list(length=MAX_SERIES_POINTS * 3)
        orders = await getattr(_db(), ORDERS_COLLECTION).find({}).sort(
            "last_seen_epoch", -1).to_list(length=MAX_ORDER_ROWS)
        trades = await getattr(_db(), TRADES_COLLECTION).find({}).sort(
            "last_seen_epoch", -1).to_list(length=MAX_TRADE_ROWS)
        if not series and not orders and not trades:
            return None
        digest = build_digest(series, orders, trades)
        digest["window_days"] = days
        return digest
    except Exception as exc:  # noqa: BLE001 — AI context must survive Mongo hiccups
        logger.warning("[AngelTrade] history digest failed: %s", exc)
        return None
