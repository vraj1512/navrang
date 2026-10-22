"""Radhika market rates service - fetch and store complete market data."""

import logging
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Optional
import re

import httpx

from app.config import Config
from app.utils.datetime_utils import get_ist_now


class RadhikaMarketError(RuntimeError):
    pass


class _RadhikaTableParser(HTMLParser):
    """Parse the complete Radhika Table1 with all market items."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.hidden_fields: dict[str, str] = {}
        self.rows: list[list[str]] = []
        self._in_table = False
        self._in_row = False
        self._in_cell = False
        self._row: list[str] = []
        self._text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "input" and attributes.get("type") == "hidden":
            name = attributes.get("name")
            if name:
                self.hidden_fields[name] = attributes.get("value") or ""
        if tag == "table" and attributes.get("id") == "Table1":
            self._in_table = True
        elif self._in_table and tag == "tr":
            self._in_row = True
            self._row = []
        elif self._in_row and tag in {"td", "th"}:
            self._in_cell = True
            self._text = []

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in {"td", "th"} and self._in_cell:
            self._row.append(" ".join("".join(self._text).split()))
            self._in_cell = False
            self._text = []
        elif tag == "tr" and self._in_row:
            if self._row:
                self.rows.append(self._row)
            self._in_row = False
        elif tag == "table" and self._in_table:
            self._in_table = False


def _parse_float(value: str) -> float:
    """Parse a numeric string, returning 0.0 for empty/invalid values."""
    if not value or not value.strip():
        return 0.0
    normalized = re.sub(r"[^0-9.\-]", "", value)
    try:
        return float(normalized)
    except (ValueError, OverflowError):
        return 0.0


def _postback_fields(html: str) -> dict[str, str]:
    """Extract viewstate fields for POST requests."""
    parser = _RadhikaTableParser()
    parser.feed(html)
    viewstate = parser.hidden_fields.get("__VIEWSTATE")
    if not viewstate:
        raise RadhikaMarketError("Radhika page did not provide viewstate token")
    return {
        "__VIEWSTATE": viewstate,
        "__VIEWSTATEGENERATOR": parser.hidden_fields.get("__VIEWSTATEGENERATOR") or "",
    }


def parse_radhika_table(html: str) -> dict[str, dict[str, float]]:
    """
    Parse the complete Radhika Table1 into a dict of {item_name: {ltp, buy, sell, ...}}.
    
    Expected columns: ItemName, Ltp, BuyPrice, SellPrice, Low, High, Open, Close, NetChange
    """
    parser = _RadhikaTableParser()
    parser.feed(html)
    
    if not parser.rows:
        raise RadhikaMarketError("No data table found in Radhika response")
    
    # First row should be the header
    if len(parser.rows) < 2:
        raise RadhikaMarketError("Radhika table has no data rows")
    
    header = parser.rows[0]
    # Normalize header names for mapping
    header_map = {h.lower().replace(" ", "_"): i for i, h in enumerate(header)}
    
    # Expected columns (case-insensitive)
    item_col = header_map.get("itemname", 0)
    ltp_col = header_map.get("ltp", 1)
    buy_col = header_map.get("buyprice", 2)
    sell_col = header_map.get("sellprice", 3)
    low_col = header_map.get("low", 4)
    high_col = header_map.get("high", 5)
    open_col = header_map.get("open", 6)
    close_col = header_map.get("close", 7)
    net_col = header_map.get("netchange", 8)
    
    items = {}
    for row in parser.rows[1:]:  # Skip header
        if len(row) < 2:
            continue
        
        item_name = row[item_col].strip() if item_col < len(row) else ""
        if not item_name:
            continue
        
        items[item_name] = {
            "ltp": _parse_float(row[ltp_col] if ltp_col < len(row) else ""),
            "buy": _parse_float(row[buy_col] if buy_col < len(row) else ""),
            "sell": _parse_float(row[sell_col] if sell_col < len(row) else ""),
            "low": _parse_float(row[low_col] if low_col < len(row) else ""),
            "high": _parse_float(row[high_col] if high_col < len(row) else ""),
            "open": _parse_float(row[open_col] if open_col < len(row) else ""),
            "close": _parse_float(row[close_col] if close_col < len(row) else ""),
            "net_change": _parse_float(row[net_col] if net_col < len(row) else ""),
        }
    
    if not items:
        raise RadhikaMarketError("No valid items found in Radhika table")
    
    return items


async def fetch_radhika_table(
    url: Optional[str] = None,
    timeout_seconds: float = 15,
    max_retries: int = 3,
) -> dict[str, dict[str, float]]:
    """
    Fetch the complete Radhika market table.
    
    Returns:
        dict of {item_name: {ltp, buy, sell, low, high, open, close, net_change}}
    
    Raises:
        RadhikaMarketError: On fetch or parse failure after retries
    """
    url = url or Config.RADHIKA_RATE_URL
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
        ),
    }
    
    last_error = None
    for attempt in range(max_retries):
        try:
            async with httpx.AsyncClient(
                headers=headers,
                follow_redirects=True,
                timeout=httpx.Timeout(timeout_seconds),
            ) as client:
                # GET to retrieve viewstate
                initial_response = await client.get(url)
                initial_response.raise_for_status()
                
                # POST with cmdrefresh=Refresh
                refresh_form = {
                    **_postback_fields(initial_response.text),
                    "cmdrefresh": "Refresh",
                }
                live_response = await client.post(url, data=refresh_form)
                live_response.raise_for_status()
                
                return parse_radhika_table(live_response.text)
        
        except RadhikaMarketError:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            last_error = exc
            if attempt < max_retries - 1:
                logging.warning(f"Radhika fetch attempt {attempt + 1} failed: {exc}, retrying...")
                continue
    
    raise RadhikaMarketError(
        f"Failed to fetch Radhika market data after {max_retries} attempts"
    ) from last_error


async def snapshot_radhika(db) -> dict:
    """
    Fetch current Radhika data and upsert into radhika_snapshots collection.
    
    Creates one document per calendar day (IST), updating items and incrementing fetch_count.
    
    Returns:
        The snapshot document
    """
    items = await fetch_radhika_table()
    
    now = datetime.now(timezone.utc)
    today_ist = get_ist_now().date().isoformat()
    
    snapshot = await db.radhika_snapshots.find_one_and_update(
        {"date": today_ist},
        {
            "$set": {
                "items": items,
                "source": "radhika_live",
                "updated_at": now,
            },
            "$setOnInsert": {
                "first_seen_at": now,
            },
            "$inc": {"fetch_count": 1},
        },
        upsert=True,
        return_document=True,
    )
    
    logging.info(f"Radhika snapshot for {today_ist}: {len(items)} items, fetch #{snapshot.get('fetch_count', 1)}")
    return snapshot
