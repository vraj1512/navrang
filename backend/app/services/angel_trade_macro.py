"""Macro intelligence for the family trade portal (gods-eye-view bridge).

Feeds the AI manager advisory world signals that matter for MCX commodities:

- CRUDEOIL / NATURALGAS: tanker traffic through the Strait of Hormuz
  (GEV AIS) and physical-conflict news coverage around the Gulf (GDELT
  DOC 2.0 article API, English, last 24h).
- COPPER: strong earthquakes near the Chile/Peru mining belt (USGS).
- GOLD / SILVER: broad Middle-East conflict escalation count (GDELT) as
  safe-haven colour only. No feed predicts prices; this is context, not advice.

Two sources, tried in order every watch cycle:
1. GEV MCP (stateless JSON-RPC at ``GEV_MCP_URL``, default
   http://localhost:4173/mcp) — tools ``vessels_in_area`` and
   ``get_earthquakes``. GEV must be running on the same host
   (see deploy/gev/SETUP.md); loopback only by design.
2. Direct public feeds (keyless USGS + GDELT) when GEV is absent, so the
   bridge degrades instead of going dark. AIS tanker counts need GEV
   (AISStream requires a key); without it the crude signal is conflict-only.

Everything here never raises into the scheduler. Payloads conform to the
router's MacroContext contract (source/signals/note) and are stored through
angel_trade_ai.save_macro_context with its 6h freshness TTL.
"""

import logging
import os
import ipaddress
import re
from typing import Optional
from urllib.parse import urlsplit

import httpx

GEV_MCP_URL = os.getenv("GEV_MCP_URL", "http://localhost:4173/mcp")
USGS_DAY_URL = ("https://earthquake.usgs.gov/earthquakes/feed/v1.0/"
                "summary/4.5_day.geojson")
GDELT_DOC_URL = "https://api.gdeltproject.org/api/v2/doc/doc"
# Gulf physical-conflict coverage, last 24h. The GEO 2.0 map endpoint is
# retired (404); the DOC 2.0 article API is the supported keyless path.
# GDELT asks for <=1 request per 5s; the 30-min watch cycle is far below that.
GDELT_QUERY = ('("strait of hormuz" OR iran OR gulf) '
               '(attack OR strike OR missile OR tanker) sourcelang:eng')

FETCH_TIMEOUT_SECONDS = 12.0

# Strait of Hormuz bbox [west, south, east, north] — GEV area argument.
HORMUZ_BBOX = [55.0, 24.0, 60.5, 27.5]
# Chile/Peru copper belt: quakes M>=5.5 within this box can disrupt supply.
COPPER_BBOX = [-74.0, -35.0, -66.0, -14.0]
COPPER_MIN_MAG = 5.5
GULF_ESCALATION_ARTICLES = 20   # GDELT article count treated as "elevated"
MAX_SIGNALS = 20


def _num(value, default=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _signal(symbol: str, kind: str, headline: str, *, metric: str = None,
            severity: str = "info", url: str = None) -> dict:
    """One MacroSignal, clamped to the router's field limits."""
    out = {"symbol": symbol[:40], "kind": kind[:40],
           "headline": headline[:300], "severity": severity}
    if metric:
        out["metric"] = str(metric)[:120]
    if url:
        out["url"] = str(url)[:500]
    return out


def _in_bbox(lon: float, lat: float, bbox: list) -> bool:
    west, south, east, north = bbox
    return west <= lon <= east and south <= lat <= north


# ---------------------------------------------------------------- GEV MCP

async def _gev_call(client: httpx.AsyncClient, tool: str, args: dict) -> Optional[dict]:
    """One stateless MCP tools/call. Returns structuredContent or None."""
    token = os.getenv("GEV_BRIDGE_TOKEN", "").strip()
    headers = {"Accept": "application/json, text/event-stream"}
    if token:
        # Never send the bridge secret to a DNS name, public host, redirect,
        # or arbitrary path. The host bridge listens on an RFC1918 IPv4.
        try:
            url = urlsplit(GEV_MCP_URL)
            ip = ipaddress.IPv4Address(url.hostname or "")
            private = any(ip in ipaddress.IPv4Network(network) for network in (
                "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
            if (url.scheme != "http" or not private or url.username is not None
                    or url.password is not None or url.path != "/mcp"
                    or url.query or url.fragment or url.port is None
                    or not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", token)):
                raise ValueError
        except ValueError:
            raise ValueError("Invalid private GEV bridge configuration") from None
        headers["Authorization"] = f"Bearer {token}"
    resp = await client.post(GEV_MCP_URL, json={
        "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": {"name": tool, "arguments": args},
    }, headers=headers, follow_redirects=False)
    resp.raise_for_status()
    body = resp.json()
    result = body.get("result") or {}
    if result.get("isError"):
        return None
    data = result.get("structuredContent")
    return data if isinstance(data, dict) else None


def signals_from_gev(vessels: Optional[dict], quakes: Optional[dict]) -> list:
    """Pure: GEV tool results -> MacroSignals. Tolerates missing sections."""
    signals = []
    if vessels:
        data = vessels.get("data") or vessels
        # The MCP call filters type=tanker, so total counts every match even
        # when the returned rows are truncated. Unknown/stale AIS is not zero.
        if data.get("freshness") == "current" and isinstance(data.get("total"), int):
            tankers = data["total"]
            severity = "high" if tankers < 5 else ("medium" if tankers < 12 else "info")
            signals.append(_signal(
                "CRUDEOIL", "hormuz_tanker_traffic",
                f"{tankers} AIS-reported tankers in the Strait of Hormuz area",
                metric=f"tankers={tankers}", severity=severity))
    if quakes:
        data = quakes.get("data") or quakes
        rows = data.get("earthquakes") or data.get("rows") or []
        strong = [q for q in rows
                  if _num(q.get("mag") or q.get("magnitude")) >= COPPER_MIN_MAG
                  and _in_bbox(_num(q.get("lon") or q.get("longitude")),
                               _num(q.get("lat") or q.get("latitude")), COPPER_BBOX)]
        if strong:
            top = max(strong, key=lambda q: _num(q.get("mag") or q.get("magnitude")))
            mag = _num(top.get("mag") or top.get("magnitude"))
            signals.append(_signal(
                "COPPER", "mining_belt_earthquake",
                f"M{mag:.1f} earthquake in the Chile/Peru copper belt "
                f"({len(strong)} events M{COPPER_MIN_MAG}+ in 24h)",
                metric=f"max_mag={mag:.1f} events={len(strong)}",
                severity="high" if mag >= 6.5 else "medium",
                url=top.get("url")))
    return signals


async def fetch_gev_signals(transport: Optional[httpx.AsyncBaseTransport] = None) -> dict:
    """Return signals and per-feed availability, including valid empty feeds."""
    try:
        async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SECONDS, trust_env=False,
                                     transport=transport) as client:
            results = []
            for tool, args in (
                ("vessels_in_area", {"area": {"bbox": HORMUZ_BBOX}, "type": "tanker"}),
                ("get_earthquakes", {"area": {"bbox": COPPER_BBOX},
                                     "min_magnitude": COPPER_MIN_MAG, "limit": 200}),
            ):
                try:
                    results.append(await _gev_call(client, tool, args))
                except Exception as exc:
                    logging.info("[AngelMacro] GEV %s unavailable: %s", tool, exc)
                    results.append(None)
            vessels, quakes = results
        vessel_data = (vessels or {}).get("data") or vessels or {}
        quake_data = (quakes or {}).get("data") or quakes or {}
        vessels_ok = (isinstance(vessel_data, dict)
                      and vessel_data.get("freshness") == "current"
                      and type(vessel_data.get("total")) is int
                      and vessel_data["total"] >= 0)
        quakes_ok = isinstance(quake_data, dict) and isinstance(quake_data.get("rows"), list)
        return {"signals": signals_from_gev(vessels if vessels_ok else None,
                                            quakes if quakes_ok else None),
                "vessels_ok": vessels_ok, "quakes_ok": quakes_ok}
    except Exception as exc:
        logging.info("[AngelMacro] GEV MCP unavailable (%s); using direct feeds", exc)
        return {"signals": [], "vessels_ok": False, "quakes_ok": False}


# ------------------------------------------------------------ direct feeds

def signals_from_usgs(geojson: dict) -> list:
    """Pure: USGS 4.5_day GeoJSON -> copper-belt quake signal (or none)."""
    strong = []
    for feature in (geojson or {}).get("features") or []:
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or [0, 0, 0]
        mag = _num(props.get("mag"))
        if mag >= COPPER_MIN_MAG and _in_bbox(_num(coords[0]), _num(coords[1]), COPPER_BBOX):
            strong.append({"mag": mag, "place": props.get("place") or "Chile/Peru region",
                           "url": props.get("url")})
    if not strong:
        return []
    top = max(strong, key=lambda q: q["mag"])
    return [_signal(
        "COPPER", "mining_belt_earthquake",
        f"M{top['mag']:.1f} earthquake near {top['place']} "
        f"({len(strong)} events M{COPPER_MIN_MAG}+ in 24h)",
        metric=f"max_mag={top['mag']:.1f} events={len(strong)}",
        severity="high" if top["mag"] >= 6.5 else "medium", url=top["url"])]


def signals_from_gdelt(payload: dict) -> list:
    """Pure: GDELT DOC article feed for the Gulf -> crude + safe-haven colour."""
    articles = (payload or {}).get("articles") or []
    count = len(articles)
    if not count:
        return []
    titles = [str(a.get("title") or "") for a in articles]
    sample = "; ".join(t for t in titles[:2] if t)[:180]
    severity = "high" if count >= GULF_ESCALATION_ARTICLES * 2 else (
        "medium" if count >= GULF_ESCALATION_ARTICLES else "info")
    headline = (f"{count} Gulf conflict-related news articles in the last 24h"
                + (f" (e.g. {sample})" if sample else ""))
    top_url = articles[0].get("url")
    signals = [_signal("CRUDEOIL", "gulf_conflict_coverage", headline,
                       metric=f"articles_24h={count}", severity=severity,
                       url=top_url)]
    if severity != "info":
        signals.append(_signal(
            "GOLD", "safe_haven_conflict_colour",
            f"Elevated Gulf conflict coverage ({count} GDELT articles/24h); "
            "safe-haven demand colour for gold/silver, not a price forecast",
            metric=f"articles_24h={count}", severity=severity))
    return signals


async def fetch_direct_signals(transport: Optional[httpx.AsyncBaseTransport] = None,
                               *, usgs: bool = True, gdelt: bool = True) -> list:
    """Keyless USGS + GDELT fallback. Each feed fails independently."""
    signals = []
    async with httpx.AsyncClient(timeout=FETCH_TIMEOUT_SECONDS,
                                 transport=transport,
                                 follow_redirects=True) as client:
        try:
            if usgs:
                resp = await client.get(USGS_DAY_URL)
                resp.raise_for_status()
                signals.extend(signals_from_usgs(resp.json()))
        except Exception as exc:
            logging.info("[AngelMacro] USGS feed skipped: %s", exc)
        try:
            if gdelt:
                resp = await client.get(GDELT_DOC_URL, params={
                    "query": GDELT_QUERY, "mode": "artlist", "format": "json",
                    "maxrecords": "50", "timespan": "1d", "sort": "datedesc",
                })
                resp.raise_for_status()
                signals.extend(signals_from_gdelt(resp.json()))
        except Exception as exc:
            logging.info("[AngelMacro] GDELT feed skipped: %s", exc)
    return signals


# ------------------------------------------------------------------ bridge

async def run_macro_bridge(transport: Optional[httpx.AsyncBaseTransport] = None) -> dict:
    """One bridge cycle: GEV first, direct feeds as fallback, save if any
    signals. Never raises. Returns a small status dict for the watch job."""
    from app.services import angel_trade_ai

    status = {"source": None, "signals": 0, "saved": False}
    try:
        gev = await fetch_gev_signals(transport=transport)
        signals = gev["signals"]
        missing_vessels = not gev["vessels_ok"]
        missing_quakes = not gev["quakes_ok"]
        source = "gev"
        if missing_vessels or missing_quakes:
            signals += await fetch_direct_signals(transport=transport,
                                                  usgs=missing_quakes,
                                                  gdelt=missing_vessels)
            source = "direct-feeds" if missing_vessels and missing_quakes else "gev+direct-feeds"
        signals = (signals or [])[:MAX_SIGNALS]
        status.update(source=source, signals=len(signals))
        if signals:
            await angel_trade_ai.save_macro_context({
                "source": source,
                "signals": signals,
                "note": "Advisory macro colour from public feeds "
                        "(gods-eye-view bridge). Not a trade instruction.",
            })
            status["saved"] = True
        return status
    except Exception as exc:
        logging.warning("[AngelMacro] bridge cycle skipped: %s", exc)
        return status
