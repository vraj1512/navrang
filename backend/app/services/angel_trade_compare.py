"""Join GEV/public-feed macro signals to the family's ACTUAL exposure.

Pure helpers + one gather function. Answers "which world signal touches
which commodity we hold, in which accounts, worth how much" — for MCX
commodities and, when a signal names an equity symbol, for shares too.
Advisory colour only; no price forecasts, no orders.
"""

from typing import Optional

from app.utils.datetime_utils import get_ist_now_isoformat

# MCX commodity roots we track world signals for. Longest first so
# NATURALGAS wins over GAS, CRUDEOIL over CRUDE, etc.
COMMODITY_ROOTS = ("NATURALGAS", "CRUDEOIL", "SILVERMIC", "SILVERM", "GOLDPETAL",
                   "GOLDGUINEA", "GOLDM", "GOLD", "SILVER", "COPPER", "ZINC",
                   "LEAD", "NICKEL", "ALUMINIUM", "ALUMINI", "COTTON", "MENTHAOIL",
                   "CASTORSEED", "CARDAMOM", "JEERA", "TURMERIC", "KAPAS", "GUARSEED")
# Signal symbol -> commodity roots it speaks about (GOLD colour covers silver).
SIGNAL_ALIASES = {
    "GOLD": ("GOLD", "GOLDM", "GOLDPETAL", "GOLDGUINEA", "SILVER", "SILVERM", "SILVERMIC"),
    "SILVER": ("SILVER", "SILVERM", "SILVERMIC"),
    "CRUDEOIL": ("CRUDEOIL",),
    "NATURALGAS": ("NATURALGAS",),
    "COPPER": ("COPPER",),
}


def _num(value, default=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def commodity_root(tradingsymbol: str, exchange: str = "") -> Optional[str]:
    """MCX instrument -> commodity root (GOLDM24DECFUT -> GOLDM). Equity
    symbols return None unless the exchange says MCX."""
    sym = str(tradingsymbol or "").upper()
    if not sym:
        return None
    is_mcx = str(exchange or "").upper() == "MCX"
    if not is_mcx and sym.endswith("-EQ"):
        return None
    for root in COMMODITY_ROOTS:
        if sym.startswith(root):
            # Require an expiry digit (or exact match) so equity names like
            # GOLDBEES (ETF) don't masquerade as MCX GOLD.
            rest = sym[len(root):]
            if is_mcx or rest == "" or (rest and rest[0].isdigit()):
                return root
    return None


def equity_symbol(tradingsymbol: str, exchange: str = "") -> Optional[str]:
    """NSE/BSE share -> base name (RELIANCE-EQ -> RELIANCE). None otherwise."""
    sym = str(tradingsymbol or "").upper()
    ex = str(exchange or "").upper()
    if sym.endswith("-EQ") and ex in ("", "NSE", "BSE"):
        return sym[:-3] or None
    return None


def build_exposure(snapshots: dict, accounts_by_id: dict) -> list:
    """Pure: cached snapshots -> per-symbol family exposure rows.
    `snapshots` maps account id -> snapshot doc; `accounts_by_id` maps id ->
    public account dict (label). Commodities grouped by root, shares by
    name; holdings and open positions both counted."""
    rows = {}
    for account_id, snapshot in (snapshots or {}).items():
        label = (accounts_by_id.get(account_id) or {}).get("label") or account_id
        for h in (snapshot or {}).get("holdings") or []:
            root = commodity_root(h.get("tradingsymbol"), h.get("exchange"))
            kind = "commodity"
            if not root:
                root = equity_symbol(h.get("tradingsymbol"), h.get("exchange"))
                kind = "equity"
            if not root:
                continue
            row = rows.setdefault(root, {"symbol": root, "kind": kind,
                                         "market_value": 0.0, "unrealised": 0.0,
                                         "accounts": [], "positions": 0, "holdings": 0})
            row["market_value"] += _num(h.get("ltp")) * abs(_num(h.get("quantity")))
            row["unrealised"] += _num(h.get("profitandloss"))
            row["holdings"] += 1
            if label not in row["accounts"]:
                row["accounts"].append(label)
        for p in (snapshot or {}).get("positions") or []:
            if _num(p.get("netqty")) == 0:
                continue
            root = commodity_root(p.get("tradingsymbol"), p.get("exchange"))
            kind = "commodity"
            if not root:
                root = equity_symbol(p.get("tradingsymbol"), p.get("exchange"))
                kind = "equity"
            if not root:
                continue
            row = rows.setdefault(root, {"symbol": root, "kind": kind,
                                         "market_value": 0.0, "unrealised": 0.0,
                                         "accounts": [], "positions": 0, "holdings": 0})
            row["unrealised"] += _num(p.get("unrealised")) + _num(p.get("realised"))
            row["positions"] += 1
            if label not in row["accounts"]:
                row["accounts"].append(label)
    out = []
    for row in rows.values():
        row["market_value"] = round(row["market_value"], 2)
        row["unrealised"] = round(row["unrealised"], 2)
        out.append(row)
    out.sort(key=lambda r: r["market_value"], reverse=True)
    return out


def link_signals(signals: list, exposure: list) -> tuple:
    """Pure: (links, uncovered_symbols). A signal links to every exposure
    row whose root it speaks about; equity signals match share names
    exactly. uncovered = held symbols with no fresh world signal."""
    links = []
    covered = set()
    by_root = {r["symbol"]: r for r in exposure}
    for signal in signals or []:
        sig_sym = str(signal.get("symbol") or "").upper()
        roots = SIGNAL_ALIASES.get(sig_sym, (sig_sym,))
        exposed = []
        for root in roots:
            row = by_root.get(root)
            if row:
                exposed.append({"symbol": row["symbol"],
                                "market_value": row["market_value"],
                                "accounts": row["accounts"]})
                covered.add(root)
        links.append({"signal": signal, "exposed": exposed,
                      "covered": bool(exposed)})
    uncovered = sorted(set(by_root) - covered)
    return links, uncovered


async def macro_compare() -> dict:
    """One-call compare for the portal World tab and external agents.
    Cached snapshots only — never calls the broker."""
    from app.services.angel_one_service import angel_one_monitor
    from app.services import angel_trade_ai

    summary = await angel_one_monitor.summary()
    snapshots, accounts_by_id = {}, {}
    for card in summary.get("accounts", []):
        account = card.get("account") or {}
        account_id = account.get("id")
        if not account_id:
            continue
        accounts_by_id[account_id] = account
        snapshot = await angel_one_monitor.get_cached_snapshot(account_id)
        if snapshot:
            snapshots[account_id] = snapshot
    exposure = build_exposure(snapshots, accounts_by_id)
    macro = await angel_trade_ai.get_fresh_macro()
    links, uncovered = link_signals((macro or {}).get("signals") or [], exposure)
    return {
        "macro": macro,
        "exposure": exposure,
        "links": links,
        "uncovered_symbols": uncovered,
        "generated_at": get_ist_now_isoformat(),
    }