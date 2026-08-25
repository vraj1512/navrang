"""Fetch and parse the live Radhika gold-rate table."""

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from html.parser import HTMLParser
import re
import uuid

import httpx


MAX_GOLD_RATE_PER_GRAM = 100_000
MAX_RADHIKA_10G_RATE = MAX_GOLD_RATE_PER_GRAM * 10
RADHIKA_SYNC_LOCK_KEY = "job_lock:radhika_gold_rates"
RADHIKA_SYNC_LOCK_TTL_SECONDS = 120


class RadhikaRateError(RuntimeError):
    pass


async def acquire_radhika_sync_lock(redis_client) -> str | None:
    """Return an owner token, or None when another sync already holds the lock."""
    token = uuid.uuid4().hex
    acquired = await redis_client.set(
        RADHIKA_SYNC_LOCK_KEY,
        token,
        ex=RADHIKA_SYNC_LOCK_TTL_SECONDS,
        nx=True,
    )
    return token if acquired else None


async def release_radhika_sync_lock(redis_client, token: str) -> None:
    """Release only the lock owned by this caller."""
    await redis_client.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then "
        "return redis.call('del', KEYS[1]) else return 0 end",
        1,
        RADHIKA_SYNC_LOCK_KEY,
        token,
    )


@dataclass(frozen=True)
class RadhikaRates:
    cash_10g: float
    gst_10g: float
    rate_24k_cash: float
    rate_24k_gst: float
    rate_22k: float
    rate_20k: float
    source_updated_at: str | None
    fetched_at: str

    def as_dict(self) -> dict:
        return asdict(self)


class _RadhikaPageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.hidden_fields: dict[str, str] = {}
        self.rows: list[list[str]] = []
        self.source_updated_at: str | None = None
        self._in_table = False
        self._in_row = False
        self._in_cell = False
        self._in_timestamp = False
        self._row: list[str] = []
        self._text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "input" and attributes.get("type") == "hidden":
            name = attributes.get("name")
            if name:
                self.hidden_fields[name] = attributes.get("value") or ""
        if attributes.get("id") == "Label1":
            self._in_timestamp = True
            self._text = []
        if tag == "table" and attributes.get("id") == "Table1":
            self._in_table = True
        elif self._in_table and tag == "tr":
            self._in_row = True
            self._row = []
        elif self._in_row and tag in {"td", "th"}:
            self._in_cell = True
            self._text = []

    def handle_data(self, data: str) -> None:
        if self._in_cell or self._in_timestamp:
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
        if tag == "span" and self._in_timestamp:
            self.source_updated_at = " ".join("".join(self._text).split()) or None
            self._in_timestamp = False
            self._text = []


def _parse_number(value: str, label: str) -> float:
    normalized = re.sub(r"[^0-9.\-]", "", value)
    try:
        number = float(normalized)
    except ValueError as exc:
        raise RadhikaRateError(f"Radhika {label} rate is not numeric") from exc
    if not 10_000 <= number <= MAX_RADHIKA_10G_RATE:
        raise RadhikaRateError(f"Radhika {label} 10g rate is outside the safe range")
    return number


def parse_radhika_rates(html: str) -> RadhikaRates:
    parser = _RadhikaPageParser()
    parser.feed(html)
    named_rows = {
        row[0].strip().lower(): row
        for row in parser.rows
        if len(row) >= 2 and row[0].strip()
    }
    if "10g" not in named_rows or "gst" not in named_rows:
        raise RadhikaRateError("Radhika response did not contain both 10g and GST rows")

    cash_10g = _parse_number(named_rows["10g"][1], "cash")
    gst_10g = _parse_number(named_rows["gst"][1], "GST")
    rate_24k_cash = round(cash_10g / 10, 2)
    rate_24k_gst = round(gst_10g / 10, 2)
    return RadhikaRates(
        cash_10g=cash_10g,
        gst_10g=gst_10g,
        rate_24k_cash=rate_24k_cash,
        rate_24k_gst=rate_24k_gst,
        rate_22k=round(rate_24k_cash * 0.92, 2),
        rate_20k=round(rate_24k_cash * 0.89, 2),
        source_updated_at=parser.source_updated_at,
        fetched_at=datetime.now(timezone.utc).isoformat(),
    )


def _postback_fields(html: str) -> dict[str, str]:
    parser = _RadhikaPageParser()
    parser.feed(html)
    viewstate = parser.hidden_fields.get("__VIEWSTATE")
    if not viewstate:
        raise RadhikaRateError("Radhika page did not provide its refresh token")
    return {
        "__VIEWSTATE": viewstate,
        "__VIEWSTATEGENERATOR": parser.hidden_fields.get("__VIEWSTATEGENERATOR") or "",
    }


async def fetch_radhika_rates(
    url: str,
    timeout_seconds: float = 15,
    transport: httpx.AsyncBaseTransport | None = None,
) -> RadhikaRates:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
        ),
    }
    try:
        async with httpx.AsyncClient(
            headers=headers,
            follow_redirects=True,
            timeout=httpx.Timeout(timeout_seconds),
            transport=transport,
        ) as client:
            initial_response = await client.get(url)
            initial_response.raise_for_status()

            # The first timer postback initializes Radhika's server-side table state.
            timer_form = {
                **_postback_fields(initial_response.text),
                "__EVENTTARGET": "Timer1",
                "__EVENTARGUMENT": "",
            }
            timer_response = await client.post(url, data=timer_form)
            timer_response.raise_for_status()

            # Its visible Refresh action is a second postback. Parsing the timer response
            # directly returns an empty table even though the HTTP request succeeded.
            refresh_form = {
                **_postback_fields(timer_response.text),
                "cmdrefresh": "Refresh",
            }
            live_response = await client.post(url, data=refresh_form)
            live_response.raise_for_status()
            try:
                return parse_radhika_rates(live_response.text)
            except RadhikaRateError as live_error:
                # The vendor occasionally returns an empty refresh body even though
                # the immediately preceding timer response contains the live table.
                for fallback_html in (timer_response.text, initial_response.text):
                    try:
                        return parse_radhika_rates(fallback_html)
                    except RadhikaRateError:
                        continue
                raise live_error
    except RadhikaRateError:
        raise
    except (httpx.HTTPError, ValueError) as exc:
        raise RadhikaRateError("Radhika live rates are temporarily unavailable") from exc
