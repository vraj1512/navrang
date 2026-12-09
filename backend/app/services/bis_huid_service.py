"""BIS HUID live verification service.

Contract reverse-engineered from the BIS Care Android app (com.bis.bisapp)
and verified live on 2026-11-20 (see Plans/HUID_BIS_VERIFICATION_PLAN.md):

  POST https://apis.bis.gov.in/apipool/ecomm/api/login
       {"email": ..., "password": ...} -> {"token": <JWT, 1h TTL>}
  POST https://apis.bis.gov.in/apipool/ecomm/HUID/getHUID
       Authorization: Bearer <token>, {"uid": "XXXXXX"}
       -> 200 {"message": ..., "data": [ {...} ]}

Quirks handled here:
  * "not found" is HTTP 200 with data == [{"Status": "false"}].
  * Expired token is HTTP 401 -> clear cache, re-login, retry once.
  * weight can be "NA"/"N/A"/"0"/"unknown" for pre photo-capture articles.
  * hallmark_date is "YYYY-MM-DD HH:MM:SS.S" (sometimes plain date).
"""

import asyncio
import logging
import re
import time
from typing import Optional

import httpx

from app.config import Config

logger = logging.getLogger(__name__)

BIS_LOGIN_URL = "https://apis.bis.gov.in/apipool/ecomm/api/login"
BIS_VERIFY_URL = "https://apis.bis.gov.in/apipool/ecomm/HUID/getHUID"
BIS_IMAGE_BASE_URL = "https://mobile.manakonline.in/MANAK"

# Public credentials embedded in every BIS Care APK install. Overridable via
# env so BIS can issue dedicated credentials later without a code change.
_DEFAULT_EMAIL = "***REMOVED***"
_DEFAULT_PASSWORD = "***REMOVED***"

HUID_PATTERN = re.compile(r"^[A-Z0-9]{6}$")
TOKEN_TTL_SECONDS = 55 * 60          # BIS JWT lives 60 min; refresh at 55
VERIFY_CACHE_SECONDS = 24 * 3600     # per-HUID fresh window (rate discipline)
STALE_RECHECK_SECONDS = 7 * 24 * 3600
BULK_MAX = 25
BULK_SPACING_SECONDS = 0.3
NIGHTLY_MAX = 50

# Our weight may differ from BIS by this much before it counts as a mismatch.
WEIGHT_TOLERANCE_GRAMS = 0.01

# BIS statuses that mean the piece should no longer be sitting in our stock.
ALERT_STATUSES = {"sold", "melted", "damaged", "melted/damaged"}


class BisHuidError(RuntimeError):
    """BIS upstream unreachable or misbehaving (not a 'not found' result)."""


def normalize_huid(value: str) -> str:
    return str(value or "").strip().upper()


def is_valid_huid(value: str) -> bool:
    return bool(HUID_PATTERN.match(normalize_huid(value)))


def _parse_weight(raw) -> Optional[float]:
    text = str(raw or "").strip()
    if not text or text.lower() in {"na", "n/a", "unknown"}:
        return None
    try:
        value = float(text)
    except ValueError:
        return None
    return value if value > 0 else None


def _parse_touch(raw_purity: str) -> Optional[str]:
    """'22K916' -> '916', '18KT750' -> '750', '916' -> '916'."""
    match = re.search(r"(\d{3})\s*$", str(raw_purity or "").strip())
    return match.group(1) if match else None


def _parse_date(raw) -> Optional[str]:
    text = str(raw or "").strip()
    match = re.match(r"^(\d{4}-\d{2}-\d{2})", text)
    return match.group(1) if match else None


def _parse_centre(ahc_name: str) -> Optional[str]:
    """Owner's mapping: VAB / Padmani -> VAB, Shree / Shreeji -> SHREEJI,
    every other named centre -> OTHER."""
    upper = str(ahc_name or "").upper()
    if "VAB" in upper or "PADMANI" in upper:
        return "VAB"
    if "SHREEJI" in upper or "SHRIJI" in upper or "SHREE" in upper:
        return "SHREEJI"
    return "OTHER" if upper.strip() else None


# Public alias: routers re-map cached docs when the alias rules change.
parse_bis_centre = _parse_centre


def normalize_bis_record(raw: dict) -> dict:
    """Map the BIS getHUID payload to ERP-friendly fields."""
    ahc_name = str(raw.get("str_ahc_name") or "").strip()
    return {
        "huid": normalize_huid(raw.get("uid_id")),
        "purity_raw": str(raw.get("purity") or "").strip(),
        "touch": _parse_touch(raw.get("purity")),
        "material": str(raw.get("material") or "").strip(),
        "product": str(raw.get("product") or "").strip(),
        "weight_grams": _parse_weight(raw.get("weight")),
        "hallmark_date": _parse_date(raw.get("hallmark_date")),
        "jeweller_regno": str(raw.get("str_jwl_regno") or "").strip(),
        "jeweller_name": str(raw.get("hallmarked_by_name") or "").strip(),
        "outlet_name": str(raw.get("str_outlet_name") or "").strip(),
        "outlet_address": str(raw.get("str_address") or "").strip(),
        "outlet_pincode": str(raw.get("num_pin_code") or "").strip(),
        "ahc_name": ahc_name,
        "ahc_regno": str(raw.get("str_ahc_regno") or "").strip(),
        "centre": _parse_centre(ahc_name),
        "job_no": str(raw.get("job_no") or "").strip(),
        "request_no": str(raw.get("num_request_no") or "").strip(),
        "bis_status": str(raw.get("status") or "").strip(),
        "has_images": any(
            str(raw.get(key) or "").strip() for key in ("huidurl", "article", "article2")
        ),
        "image_paths": {
            key: str(raw.get(key) or "").strip()
            for key in ("huidurl", "article", "article2")
            if str(raw.get(key) or "").strip()
        },
    }


def compare_with_local(bis: dict, local: dict) -> list:
    """Field-level mismatches between a normalized BIS record and a local
    HUID entry / stock piece. Skips fields BIS does not carry (weight NA)."""
    mismatches = []

    local_touch = str(local.get("purity") or local.get("touch") or "").strip()
    if bis.get("touch") and local_touch and bis["touch"] != local_touch:
        mismatches.append({
            "field": "purity", "local": local_touch, "bis": bis["touch"],
        })

    local_weight = local.get("weight_grams")
    if bis.get("weight_grams") is not None and local_weight:
        try:
            # round() first: floats make abs(3.18 - 3.17) == 0.010000000000000231,
            # which would fail a bare > 0.01 test and flag an in-tolerance piece.
            if round(abs(float(local_weight) - bis["weight_grams"]), 6) > WEIGHT_TOLERANCE_GRAMS:
                mismatches.append({
                    "field": "weight_grams",
                    "local": round(float(local_weight), 3),
                    "bis": bis["weight_grams"],
                })
        except (TypeError, ValueError):
            pass

    local_date = _parse_date(local.get("issue_date"))
    if bis.get("hallmark_date") and local_date and bis["hallmark_date"] != local_date:
        mismatches.append({
            "field": "issue_date", "local": local_date, "bis": bis["hallmark_date"],
        })

    local_centre = str(local.get("centre") or "").strip().upper()
    if bis.get("centre") and local_centre and bis["centre"] != "OTHER" and local_centre != "OTHER":
        if bis["centre"] != local_centre:
            mismatches.append({
                "field": "centre", "local": local_centre, "bis": bis["centre"],
            })

    return mismatches


class BisHuidService:
    """Shared-token BIS client. One instance per process; token cached in
    memory (55 min) so bursts of verifies cost one login."""

    def __init__(self, *, transport: Optional[httpx.AsyncBaseTransport] = None):
        self._transport = transport
        self._token: Optional[str] = None
        self._token_fetched_at: float = 0.0
        self._login_lock = asyncio.Lock()

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=self._transport,
            timeout=httpx.Timeout(30.0, connect=10.0),
            headers={"Content-Type": "application/json; charset=utf-8"},
        )

    async def _login(self) -> str:
        email = getattr(Config, "BIS_API_EMAIL", "") or _DEFAULT_EMAIL
        password = getattr(Config, "BIS_API_PASSWORD", "") or _DEFAULT_PASSWORD
        async with self._client() as client:
            try:
                response = await client.post(
                    BIS_LOGIN_URL, json={"email": email, "password": password}
                )
            except httpx.HTTPError as exc:
                raise BisHuidError(f"BIS login unreachable: {exc}") from exc
        if response.status_code != 200:
            raise BisHuidError(f"BIS login HTTP {response.status_code}")
        try:
            token = response.json().get("token")
        except ValueError as exc:
            raise BisHuidError("BIS login returned non-JSON") from exc
        if not token:
            raise BisHuidError("BIS login response missing token")
        self._token = token
        self._token_fetched_at = time.monotonic()
        return token

    async def _get_token(self, *, force_refresh: bool = False) -> str:
        async with self._login_lock:
            fresh = (
                self._token
                and not force_refresh
                and (time.monotonic() - self._token_fetched_at) < TOKEN_TTL_SECONDS
            )
            if fresh:
                return self._token
            return await self._login()

    async def fetch_raw(self, huid: str) -> Optional[dict]:
        """Return the raw BIS record, or None when BIS says the HUID does not
        exist. Raises BisHuidError on upstream failure. Retries once on 401."""
        normalized = normalize_huid(huid)
        if not is_valid_huid(normalized):
            raise ValueError("HUID must be 6 alphanumeric characters")

        for attempt in (1, 2):
            token = await self._get_token(force_refresh=(attempt == 2))
            async with self._client() as client:
                try:
                    response = await client.post(
                        BIS_VERIFY_URL,
                        json={"uid": normalized},
                        headers={"Authorization": f"Bearer {token}"},
                    )
                except httpx.HTTPError as exc:
                    raise BisHuidError(f"BIS verify unreachable: {exc}") from exc
            if response.status_code == 401:
                logger.warning("BIS getHUID 401 (attempt %s), refreshing token", attempt)
                continue
            if response.status_code != 200:
                raise BisHuidError(f"BIS verify HTTP {response.status_code}")
            try:
                payload = response.json()
            except ValueError as exc:
                raise BisHuidError("BIS verify returned non-JSON") from exc
            data = payload.get("data") or []
            if not data:
                return None
            record = data[0]
            # BIS signals "not found" with a single {"Status": "false"} row.
            if len(record) == 1 and str(record.get("Status", "")).lower() == "false":
                return None
            return record
        raise BisHuidError("BIS verify failed after token refresh (401 twice)")

    async def verify(self, huid: str) -> dict:
        """Normalized verification result: {found, bis?, raw?}."""
        raw = await self.fetch_raw(huid)
        if raw is None:
            return {"found": False, "huid": normalize_huid(huid)}
        return {"found": True, "bis": normalize_bis_record(raw), "raw": raw}

    async def fetch_image(self, path: str) -> tuple:
        """Fetch a BIS article image by its relative path. Returns
        (content_bytes, content_type). Path must come from a stored BIS
        record, never from user input (SSRF guard in the router)."""
        token = await self._get_token()
        url = BIS_IMAGE_BASE_URL + path
        async with self._client() as client:
            try:
                response = await client.get(
                    url, headers={"Authorization": f"Bearer {token}"}
                )
            except httpx.HTTPError as exc:
                raise BisHuidError(f"BIS image unreachable: {exc}") from exc
        if response.status_code == 401:
            token = await self._get_token(force_refresh=True)
            async with self._client() as client:
                response = await client.get(
                    url, headers={"Authorization": f"Bearer {token}"}
                )
        if response.status_code != 200:
            raise BisHuidError(f"BIS image HTTP {response.status_code}")
        return response.content, response.headers.get("content-type", "image/jpeg")


# Process-wide shared instance (routers import this).
bis_huid_service = BisHuidService()