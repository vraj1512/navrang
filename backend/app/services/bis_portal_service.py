"""BIS Manak jeweller portal client (huid.manakonline.in).

Fetches delivery-voucher weights for HUIDs whose public BIS Care lookup
returns no weight (pre photo-capture articles). Contract reverse-engineered
and verified live on 2026-11-22:

  GET  /MANAK/eBISLogin
       HTML login form#login_frm: hidden csrf input. The captcha is NOT
       in this HTML; captcha.js loads it separately (see getCaptcha).
  POST /MANAK/getCaptcha
       form token=<csrf>, header X-Requested-With: XMLHttpRequest.
       Body = URL-ENCODED base64 PNG (unquote, then b64decode). The
       captcha is single-use: every login attempt needs a fresh one
       (simplest: re-GET eBISLogin for a fresh csrf, then getCaptcha).
  GET  /MANAK/Jcrypt?stString_p=<s>
       Server-side credential encryption. s = b64(value) with a literal
       'B' inserted after the first two characters (JS encode()).
  POST /MANAK/login
       form: email=<encrypted>, password=<encrypted>, count="",
       csrf=<token>, captcha=<solved text>. Success = HTTP 200 (NOT a
       redirect) whose HTML contains "JewellerHM". Failure = HTML with
       id="errormsg" (e.g. "Incorrect Captcha") and id="login_frm".
       COOKIE QUIRK (verified live): the server sets cookie `sid` twice,
       path "/" (stale) and path "/MANAK" (the real session). httpx sends
       both and the server reads the wrong one, bouncing everything to
       sessionExpire. After a successful login we rebuild the cookie jar
       keeping ONLY cookies whose path starts with "/MANAK".
  GET  /MANAK/AHCDeliveryVoucherViewPage?requestNo=..&jobNo=..&material=..
       &Ecmlno=..&EoutletId=..   (every value standard base64, padded)
       HTML with the voucher table (header cell "HUID"; columns S No.,
       Item Category, No Of Unit, HUID, Weight of Article(Gms)) plus
       voucher number / date / AHC name metadata. Expired sessions
       redirect to /MANAK/sessionExpire or serve the login page HTML
       (id="login_frm").
  POST /MANAK/CompletedArticlesJewellerDate
       form fromDate/toDate YYYY-MM-DD, max 15-day span. JSON job list.

HTML parsing is stdlib-only (regex tables + html.unescape): the backend
has no bs4 dependency and we do not add one.

Settings live in Mongo collection ``bis_portal_settings`` (single doc
_id="default"); the password is Fernet-encrypted with a key derived from
Config.BIS_PORTAL_SECRET, or (documented fallback when that env var is
empty) from Config.JWT_SECRET_KEY. Deliberately NOT the gallery key.
Env vars BIS_PORTAL_USERNAME / BIS_PORTAL_PASSWORD / BIS_PORTAL_CML_NO /
BIS_PORTAL_OUTLET_ID are a fallback when no settings doc exists; the doc
always wins.

Captcha is solved with the existing AI vision stack (ai_config active
vision provider); login retries up to 3 times with a fresh captcha.
"""

import asyncio
import base64
import hashlib
import html
import logging
import re
import time
from datetime import date, datetime, timedelta
from typing import Optional
from urllib.parse import unquote

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.config import Config

logger = logging.getLogger(__name__)

PORTAL_BASE = "https://huid.manakonline.in/MANAK"
LOGIN_PAGE_URL = f"{PORTAL_BASE}/eBISLogin"
LOGIN_POST_URL = f"{PORTAL_BASE}/login"
GET_CAPTCHA_URL = f"{PORTAL_BASE}/getCaptcha"
JCRYPT_URL = f"{PORTAL_BASE}/Jcrypt"
VOUCHER_URL = f"{PORTAL_BASE}/AHCDeliveryVoucherViewPage"
JEWELLER_HOME_URL = f"{PORTAL_BASE}/JewellerHM"
COMPLETED_JOBS_URL = f"{PORTAL_BASE}/CompletedArticlesJewellerDate"
SESSION_EXPIRE_PATH = "/MANAK/sessionExpire"

LOGIN_MAX_ATTEMPTS = 5
SESSION_TTL_SECONDS = 20 * 60        # portal sessions die quickly; re-login proactively
VOUCHER_CACHE_SECONDS = 24 * 3600    # one fetch per job per day
BULK_SPACING_SECONDS = 0.4           # rate discipline between voucher fetches
COMPLETED_JOBS_MAX_DAYS = 15

SETTINGS_COLLECTION = "bis_portal_settings"
SETTINGS_ID = "default"
VOUCHERS_COLLECTION = "bis_vouchers"


class BisPortalError(RuntimeError):
    """Portal upstream unreachable or misbehaving."""


class BisPortalAuthError(BisPortalError):
    """Login/captcha/credential failure or portal not configured."""


class BisPortalSessionExpired(BisPortalError):
    """Session died and a forced re-login could not restore it."""


# ─────────────────────────── small pure helpers ───────────────────────────

def b64_param(value: str) -> str:
    """Standard base64 (with padding) of the ASCII string, as the portal
    expects for every voucher-page query parameter."""
    return base64.b64encode(str(value).encode("ascii")).decode("ascii")


def js_encode(value: str) -> str:
    """The portal's JS encode(): base64, then a literal 'B' after the first
    two characters. The result goes to /MANAK/Jcrypt for encryption."""
    b = base64.b64encode(str(value).encode("utf-8")).decode("ascii")
    return b[:2] + "B" + b[2:]


def _parse_weight(raw) -> Optional[float]:
    text = str(raw or "").strip()
    if not text or text.lower() in {"na", "n/a", "unknown", "-"}:
        return None
    try:
        value = float(text)
    except ValueError:
        return None
    return value if value > 0 else None


def _strip_cell(raw_html: str) -> str:
    text = re.sub(r"<[^>]+>", " ", raw_html)
    text = html.unescape(text).replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def decode_captcha_body(body: str) -> Optional[bytes]:
    """POST /MANAK/getCaptcha returns the PNG as URL-encoded base64 text
    (urllib.parse.unquote, then b64decode)."""
    try:
        png = base64.b64decode(unquote(body.strip()))
    except Exception:
        return None
    return png or None


def extract_login_fields(page_html: str) -> dict:
    """csrf token and hidden count value from the login HTML. The captcha
    form field is literally 'captcha' (verified live); we still honour a
    name attribute on an id="captcha" input if one ever appears."""
    fields = {"csrf": "", "count": "", "captcha_name": "captcha"}

    csrf_tag = re.search(r'<input[^>]*id="csrf"[^>]*>', page_html, re.I)
    if csrf_tag:
        m = re.search(r'value="([^"]*)"', csrf_tag.group(0))
        if m:
            fields["csrf"] = html.unescape(m.group(1))

    count_tag = re.search(r'<input[^>]*id="count"[^>]*>', page_html, re.I)
    if count_tag:
        m = re.search(r'value="([^"]*)"', count_tag.group(0))
        if m:
            fields["count"] = html.unescape(m.group(1))

    captcha_tag = re.search(r'<input[^>]*id="captcha"[^>]*>', page_html, re.I)
    if captcha_tag:
        m = re.search(r'name="([^"]*)"', captcha_tag.group(0))
        if m and m.group(1):
            fields["captcha_name"] = m.group(1)

    return fields


_TABLE_RE = re.compile(r"<table[^>]*>(.*?)</table>", re.I | re.S)
_ROW_RE = re.compile(r"<tr[^>]*>(.*?)</tr>", re.I | re.S)
_CELL_RE = re.compile(r"<t[dh][^>]*>(.*?)</t[dh]>", re.I | re.S)


def parse_html_tables(page_html: str) -> list:
    """Tolerant stdlib table parser: list of tables, each a list of rows,
    each a list of stripped cell texts."""
    tables = []
    for table_match in _TABLE_RE.finditer(page_html):
        rows = []
        for row_match in _ROW_RE.finditer(table_match.group(1)):
            cells = [_strip_cell(c) for c in _CELL_RE.findall(row_match.group(1))]
            if cells:
                rows.append(cells)
        if rows:
            tables.append(rows)
    return tables


def parse_voucher_page(page_html: str) -> dict:
    """Voucher metadata + HUID rows from AHCDeliveryVoucherViewPage HTML."""
    text = _strip_cell(page_html)

    voucher_no = None
    m = re.search(r"Delivery Voucher No\s*:?\s*(\d+)", text, re.I)
    if m:
        voucher_no = m.group(1)

    voucher_date = None
    m = re.search(
        r"Delivery Voucher Date\s*:?\s*(\d{2}-\d{2}-\d{4}(?:\s+\d{2}:\d{2}:\d{2})?)",
        text, re.I,
    )
    if m:
        voucher_date = m.group(1)

    ahc_name = None
    m = re.search(r"AHC Name\s*:\s*(.*?)\s*GST", text, re.I | re.S)
    if m:
        ahc_name = m.group(1).strip(" :") or None

    rows = []
    for table in parse_html_tables(page_html):
        header_idx = None
        huid_col = None
        for idx, row in enumerate(table):
            for col, cell in enumerate(row):
                if cell.strip().upper() == "HUID":
                    header_idx, huid_col = idx, col
                    break
            if header_idx is not None:
                break
        if header_idx is None:
            continue
        for row in table[header_idx + 1:]:
            if len(row) < 5:
                continue
            huid = row[huid_col].strip().upper()
            if not re.fullmatch(r"[A-Z0-9]{6}", huid):
                continue
            try:
                units = int(float(row[2]))
            except ValueError:
                units = None
            rows.append({
                "huid": huid,
                "weight_grams": _parse_weight(row[4]),
                "item_category": row[1],
                "units": units,
            })
        break  # first HUID table is the voucher table

    return {
        "voucher_no": voucher_no,
        "voucher_date": voucher_date,
        "ahc_name": ahc_name,
        "rows": rows,
    }


# ─────────────────────────── settings (encrypted) ───────────────────────────

def _fernet() -> Fernet:
    """Key derivation: sha256(BIS_PORTAL_SECRET) when set, otherwise
    sha256(JWT_SECRET_KEY) as a documented fallback so the feature works
    without a new env var. Never the gallery encryption key."""
    secret = getattr(Config, "BIS_PORTAL_SECRET", "") or Config.JWT_SECRET_KEY
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode("utf-8")).digest())
    return Fernet(key)


def encrypt_password(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_password(token: str) -> Optional[str]:
    try:
        return _fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, AttributeError):
        return None


async def get_portal_settings() -> Optional[dict]:
    """Settings doc (password decrypted) merged over env fallbacks.
    Returns None when neither source has credentials."""
    from app import database

    doc = None
    if database.db is not None:
        doc = await database.db.bis_portal_settings.find_one({"_id": SETTINGS_ID})

    if doc:
        password = decrypt_password(doc.get("password_enc") or "")
        if password is None and doc.get("password_enc"):
            logger.warning("bis_portal_settings password could not be decrypted (key changed?)")
        settings = {
            "username": doc.get("username") or "",
            "password": password or "",
            "cml_no": str(doc.get("cml_no") or Config.BIS_PORTAL_CML_NO),
            "outlet_id": str(doc.get("outlet_id") or Config.BIS_PORTAL_OUTLET_ID),
            "enabled": bool(doc.get("enabled")),
            "source": "db",
        }
    else:
        settings = {
            "username": Config.BIS_PORTAL_USERNAME or "",
            "password": Config.BIS_PORTAL_PASSWORD or "",
            "cml_no": Config.BIS_PORTAL_CML_NO,
            "outlet_id": Config.BIS_PORTAL_OUTLET_ID,
            "enabled": bool(Config.BIS_PORTAL_USERNAME and Config.BIS_PORTAL_PASSWORD),
            "source": "env",
        }

    if not settings["username"] and not settings["password"]:
        return None
    return settings


async def save_portal_settings(username: str, password: Optional[str], cml_no: str,
                               outlet_id: str, enabled: bool, user: str) -> dict:
    """Upsert the settings doc. password=None keeps the existing encrypted
    password (requires an existing doc with credentials)."""
    from app import database

    if database.db is None:
        raise BisPortalError("Database not available")

    existing = await database.db.bis_portal_settings.find_one({"_id": SETTINGS_ID})
    if password is not None:
        password_enc = encrypt_password(password)
    else:
        password_enc = (existing or {}).get("password_enc")
        if not password_enc:
            raise ValueError("No existing password to keep; provide one")

    update = {
        "username": str(username or "").strip(),
        "password_enc": password_enc,
        "cml_no": str(cml_no or Config.BIS_PORTAL_CML_NO),
        "outlet_id": str(outlet_id or Config.BIS_PORTAL_OUTLET_ID),
        "enabled": bool(enabled),
        "updated_at": datetime.utcnow().isoformat(),
        "updated_by": user,
    }
    await database.db.bis_portal_settings.update_one(
        {"_id": SETTINGS_ID}, {"$set": update}, upsert=True
    )
    return {k: v for k, v in update.items() if k != "password_enc"}


# ─────────────────────── permanent voucher archive ───────────────────────
#
# Every voucher fetched from Manak is saved once, forever, keyed by
# (job_no, request_no, material). Later weight lookups (old-stock import,
# nightly sweep, manual recovery) read Mongo first: no portal login, no
# AI captcha credits, no rate-limit risk. Vouchers are immutable history.

def _voucher_key(job_no: str, request_no: str, material: str) -> str:
    return f"{str(job_no).strip()}|{str(request_no).strip()}|{str(material or 'Gold').strip()}"


async def save_voucher_archive(job_no: str, request_no: str, material: str, voucher: dict) -> None:
    """Persist a parsed voucher permanently. Best-effort: an archive write
    failure must never break a live fetch. Never overwrites an existing doc
    (delivery vouchers are immutable once issued)."""
    from app import database

    if database.db is None or not voucher:
        return
    try:
        key = _voucher_key(job_no, request_no, material)
        await database.db[VOUCHERS_COLLECTION].update_one(
            {"_id": key},
            {"$setOnInsert": {
                "_id": key,
                "job_no": str(job_no).strip(),
                "request_no": str(request_no).strip(),
                "material": str(material or "Gold").strip(),
                "voucher_no": voucher.get("voucher_no"),
                "voucher_date": voucher.get("voucher_date"),
                "ahc_name": voucher.get("ahc_name"),
                "rows": voucher.get("rows") or [],
                "fetched_at": datetime.utcnow().isoformat(),
            }},
            upsert=True,
        )
    except Exception as exc:
        logger.warning("voucher archive save failed for job %s: %s", job_no, exc)


async def load_voucher_archive(job_no: str, request_no: str, material: str) -> Optional[dict]:
    """Saved voucher doc or None. Read failures fall through to a live fetch."""
    from app import database

    if database.db is None:
        return None
    try:
        return await database.db[VOUCHERS_COLLECTION].find_one(
            {"_id": _voucher_key(job_no, request_no, material)}
        )
    except Exception as exc:
        logger.warning("voucher archive read failed for job %s: %s", job_no, exc)
        return None


# ─────────────────────────── captcha solving ───────────────────────────

_CAPTCHA_PROMPT = (
    "Read the blue text in this image. The characters are scattered at "
    "different heights, sizes and angles. List them left-to-right by "
    "horizontal position, ignoring vertical position, size and tilt. "
    "Reply with only the characters, no spaces."
)


def _captcha_from_text(raw: str) -> Optional[str]:
    """Pull the captcha text out of a model reply: bare text, JSON, or
    JSON/prose mix. Returns lowercase alnum of 4-8 chars, else None."""
    text = (raw or "").strip()
    if not text:
        return None
    # JSON anywhere in the reply (possibly fenced or wrapped in prose).
    m = re.search(r'\{[^{}]*"captcha"[^{}]*\}', text, re.S)
    if m:
        try:
            import json as _json
            val = str(_json.loads(m.group(0)).get("captcha") or "")
            cleaned = re.sub(r"[^a-z0-9]", "", val.lower())
            if 4 <= len(cleaned) <= 8:
                return cleaned
        except ValueError:
            pass
        return None  # a captcha key was present but unusable; don't guess
    # Bare answer: the whole reply is just the characters (maybe spaced).
    cleaned = re.sub(r"[^a-z0-9]", "", text.lower())
    if 4 <= len(cleaned) <= 8:
        return cleaned
    # Quoted token inside prose, e.g. characters "sjd49h".
    for q in re.findall(r'["\u201c\u201d\']([A-Za-z0-9 ]{4,14})["\u201c\u201d\']', text):
        cand = re.sub(r"[^a-z0-9]", "", q.lower())
        if 4 <= len(cand) <= 8:
            return cand
    # Markdown-emphasized token: vision models often reply
    # "Reading left-to-right: **q38kf8**" or `nkm dt` (live 2026-11-23).
    for q in re.findall(r'\*\*([A-Za-z0-9 <]{4,16})\*\*|`([A-Za-z0-9 <]{4,16})`', text):
        cand = re.sub(r"[^a-z0-9]", "", (q[0] or q[1]).lower())
        if 4 <= len(cand) <= 8:
            return cand
    # Trailing standalone token after prose, e.g.
    # "Reading left to right by horizontal position:\n\n4da9a9" (live 2026-11-23).
    # Only the LAST whitespace-separated token qualifies, so words in the
    # prose itself ("position", "reading") are never mistaken for a captcha.
    last = text.split()[-1] if text.split() else ""
    cand = re.sub(r"[^a-z0-9]", "", last.lower())
    if 4 <= len(cand) <= 8 and re.search(r"[0-9]", cand):
        return cand
    return None


async def _solve_captcha(png_bytes: bytes) -> Optional[str]:
    """Solve the login captcha with the configured AI vision provider.
    Returns the lowercase alphanumeric text, or None when no provider is
    configured or the reply is unusable.

    Deliberately does NOT reuse the jewelry detector: its hardcoded
    "analyze this jewelry" user message and json_object response_format
    make gateway models refuse or return prose. This is a plain vision
    question with tolerant parsing instead."""
    from app.config.ai_config import ai_config

    provider = ai_config.get_active_vision_provider()
    if not provider:
        return None

    try:
        if provider == "openai":
            from openai import AsyncOpenAI

            image_b64 = base64.b64encode(png_bytes).decode("ascii")
            http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(ai_config.API_TIMEOUT_SECONDS, connect=10.0)
            )
            client = AsyncOpenAI(**{
                **ai_config.openai_client_kwargs(),
                "http_client": http_client,
            })
            try:
                response = await client.chat.completions.create(
                    model=ai_config.OPENAI_VISION_MODEL,
                    messages=[
                        {"role": "system", "content": _CAPTCHA_PROMPT},
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": "What are the characters in this image?"},
                                {
                                    "type": "image_url",
                                    "image_url": {
                                        "url": f"data:image/png;base64,{image_b64}",
                                        "detail": "high",
                                    },
                                },
                            ],
                        },
                    ],
                    max_tokens=1500,
                    temperature=0,
                )
                raw = response.choices[0].message.content or ""
            finally:
                await http_client.aclose()
        else:
            # Google variant consumes raw bytes, not base64.
            from app.services.ai_vision_service import _scan_via_google_vision
            result = await _scan_via_google_vision(png_bytes, _CAPTCHA_PROMPT)
            raw = str((result or {}).get("captcha") or "")
    except Exception as exc:
        logger.warning("Captcha vision call failed: %s", exc)
        return None

    solved = _captcha_from_text(raw)
    if not solved:
        logger.warning("Captcha vision reply unusable: %r", (raw or "")[:120])
    return solved


# ─────────────────────────── service ───────────────────────────

class BisPortalService:
    """Session-cookie BIS Manak portal client. One instance per process;
    cookies cached on a long-lived AsyncClient so bursts of voucher
    fetches cost one login. Voucher weights cached per job for 24h."""

    def __init__(self, *, transport: Optional[httpx.AsyncBaseTransport] = None):
        self._transport = transport
        self._client: Optional[httpx.AsyncClient] = None
        self._login_lock = asyncio.Lock()
        self._logged_in_at: float = 0.0
        self._username: str = ""
        self._voucher_cache: dict = {}  # (job_no, request_no, material) -> (ts, weights)

    # -- client / session plumbing -------------------------------------

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                transport=self._transport,
                timeout=httpx.Timeout(30.0, connect=10.0),
                follow_redirects=True,
                headers={"User-Agent": "Mozilla/5.0 (NavrangERP BIS portal client)"},
            )
        return self._client

    async def logout(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
        self._client = None
        self._logged_in_at = 0.0

    @staticmethod
    def _is_login_url(url) -> bool:
        path = str(url.path if hasattr(url, "path") else url)
        return "eBISLogin" in path or SESSION_EXPIRE_PATH in path

    @classmethod
    def _session_expired(cls, response: httpx.Response) -> bool:
        """Expiry = bounced to sessionExpire/eBISLogin, or served the
        login page HTML (id="login_frm") instead of the target page."""
        return cls._is_login_url(response.url) or 'id="login_frm"' in response.text

    async def ensure_login(self, *, force: bool = False) -> None:
        async with self._login_lock:
            fresh = (
                self._logged_in_at
                and not force
                and (time.monotonic() - self._logged_in_at) < SESSION_TTL_SECONDS
            )
            if fresh:
                return

            settings = await get_portal_settings()
            if not settings or not settings.get("enabled") \
                    or not settings.get("username") or not settings.get("password"):
                raise BisPortalAuthError("Portal login not configured")

            if force:
                await self.logout()
            client = self._get_client()

            last_reason = "unknown"
            for attempt in range(1, LOGIN_MAX_ATTEMPTS + 1):
                try:
                    page = await client.get(LOGIN_PAGE_URL)
                except httpx.HTTPError as exc:
                    raise BisPortalError(f"BIS portal unreachable: {exc}") from exc
                if page.status_code != 200:
                    raise BisPortalError(f"BIS portal login page HTTP {page.status_code}")

                fields = extract_login_fields(page.text)
                if not fields["csrf"]:
                    raise BisPortalError("BIS portal login page missing csrf token")

                # Captcha is single-use and NOT in the page HTML: fetch a
                # fresh one per attempt via captcha.js's own endpoint.
                try:
                    captcha_resp = await client.post(
                        GET_CAPTCHA_URL,
                        data={"token": fields["csrf"]},
                        headers={"X-Requested-With": "XMLHttpRequest"},
                    )
                except httpx.HTTPError as exc:
                    raise BisPortalError(f"BIS portal captcha unreachable: {exc}") from exc
                png = decode_captcha_body(captcha_resp.text) if captcha_resp.status_code == 200 else None
                if png is None:
                    raise BisPortalError("BIS portal getCaptcha returned no image")

                captcha_text = await _solve_captcha(png)
                if not captcha_text:
                    last_reason = "captcha solver unavailable"
                    logger.warning("Portal login attempt %s: %s", attempt, last_reason)
                    # A solver outage (bad vision model, gateway dropping the
                    # image) fails identically on every attempt. Retrying just
                    # burns ~6s per attempt inside a user-facing HUID verify
                    # until the frontend's 30s timeout fires. Fail fast; the
                    # hourly weight-recovery backoff retries later.
                    break

                try:
                    enc_user = await self._jcrypt(client, settings["username"])
                    enc_pass = await self._jcrypt(client, settings["password"])
                    response = await client.post(LOGIN_POST_URL, data={
                        "email": enc_user,
                        "password": enc_pass,
                        "count": fields["count"],
                        "csrf": fields["csrf"],
                        fields["captcha_name"]: captcha_text,
                    })
                except httpx.HTTPError as exc:
                    raise BisPortalError(f"BIS portal login unreachable: {exc}") from exc

                if self._login_succeeded(response):
                    self._prune_cookies(client)
                    # Establish outlet context: session holds it, no query
                    # params. Success page contains "View Jobs".
                    try:
                        home = await client.get(JEWELLER_HOME_URL)
                    except httpx.HTTPError as exc:
                        raise BisPortalError(f"BIS portal home unreachable: {exc}") from exc
                    if self._session_expired(home) or "View Jobs" not in home.text:
                        last_reason = "jeweller home context not established"
                        logger.warning("Portal login attempt %s: %s", attempt, last_reason)
                        continue
                    self._logged_in_at = time.monotonic()
                    self._username = settings["username"]
                    logger.info("BIS portal login OK (attempt %s)", attempt)
                    return

                last_reason = "invalid credentials/captcha"
                logger.warning("Portal login attempt %s failed (%s)", attempt, last_reason)

            raise BisPortalAuthError(
                f"Portal login failed after {LOGIN_MAX_ATTEMPTS} attempts ({last_reason})"
            )

    @staticmethod
    def _login_succeeded(response: httpx.Response) -> bool:
        # Verified live: success is HTTP 200 (not a redirect) with the
        # jeweller home HTML; failure keeps login_frm and shows errormsg.
        return response.status_code == 200 and "JewellerHM" in response.text

    @staticmethod
    def _prune_cookies(client: httpx.AsyncClient) -> None:
        """Keep only /MANAK-path cookies. The server sets `sid` twice
        (path "/" stale, path "/MANAK" real); sending both makes the
        server read the stale one and bounce us to sessionExpire."""
        jar = httpx.Cookies()
        for cookie in client.cookies.jar:
            if (cookie.path or "").startswith("/MANAK"):
                jar.set(cookie.name, cookie.value, domain=cookie.domain, path=cookie.path)
        client.cookies = jar

    @staticmethod
    async def _jcrypt(client: httpx.AsyncClient, value: str) -> str:
        response = await client.get(JCRYPT_URL, params={"stString_p": js_encode(value)})
        if response.status_code != 200 or not response.text.strip():
            raise BisPortalError(f"Jcrypt HTTP {response.status_code}")
        return response.text.strip()

    # -- voucher fetch ---------------------------------------------------

    def _voucher_params(self, job_no: str, request_no: str, material: str, settings: dict) -> dict:
        return {
            "requestNo": b64_param(request_no),
            "jobNo": b64_param(job_no),
            "material": b64_param(material),
            "Ecmlno": b64_param(settings["cml_no"]),
            "EoutletId": b64_param(settings["outlet_id"]),
        }

    async def fetch_voucher(self, job_no: str, request_no: str, material: str = "Gold") -> dict:
        """Parsed delivery voucher. Retries once through a forced re-login
        when the portal bounces us to the session-expiry/login page."""
        for attempt in (1, 2):
            await self.ensure_login(force=(attempt == 2))
            settings = await get_portal_settings()
            if not settings:
                raise BisPortalAuthError("Portal login not configured")
            client = self._get_client()
            try:
                response = await client.get(
                    VOUCHER_URL,
                    params=self._voucher_params(job_no, request_no, material, settings),
                )
            except httpx.HTTPError as exc:
                raise BisPortalError(f"BIS portal voucher unreachable: {exc}") from exc
            if self._session_expired(response):
                logger.warning("Portal voucher bounced to login (attempt %s)", attempt)
                continue
            if response.status_code != 200:
                raise BisPortalError(f"BIS portal voucher HTTP {response.status_code}")
            voucher = parse_voucher_page(response.text)
            await save_voucher_archive(job_no, request_no, material, voucher)
            return voucher
        raise BisPortalSessionExpired("Portal session expired after forced re-login")

    async def fetch_voucher_weights(self, job_no: str, request_no: str,
                                    material: str = "Gold") -> dict:
        """HUID -> weight map for one job (None weights skipped). Lookup order:
        24h memory cache -> permanent Mongo voucher archive -> live portal.
        An archived voucher never costs a portal login or AI captcha again."""
        key = (str(job_no), str(request_no), material)
        cached = self._voucher_cache.get(key)
        if cached and (time.monotonic() - cached[0]) < VOUCHER_CACHE_SECONDS:
            return dict(cached[1])
        archived = await load_voucher_archive(job_no, request_no, material)
        if archived is not None:
            weights = {
                row["huid"]: row["weight_grams"]
                for row in archived.get("rows") or []
                if row.get("weight_grams") is not None
            }
            self._voucher_cache[key] = (time.monotonic(), weights)
            return dict(weights)
        voucher = await self.fetch_voucher(job_no, request_no, material)
        weights = {
            row["huid"]: row["weight_grams"]
            for row in voucher["rows"]
            if row["weight_grams"] is not None
        }
        self._voucher_cache[key] = (time.monotonic(), weights)
        return dict(weights)

    async def fetch_jobs_weights(self, jobs: list) -> dict:
        """Bulk helper. jobs: [{job_no, request_no, material?}]. Returns
        {"weights": {job_no: {huid: weight}}, "errors": [{job_no, error}]}.
        Never raises for an individual job failure; 0.4s between fetches."""
        weights: dict = {}
        errors: list = []
        for idx, job in enumerate(jobs):
            if idx:
                await asyncio.sleep(BULK_SPACING_SECONDS)
            job_no = str(job.get("job_no") or "")
            try:
                weights[job_no] = await self.fetch_voucher_weights(
                    job_no, str(job.get("request_no") or ""),
                    job.get("material") or "Gold",
                )
            except Exception as exc:
                errors.append({"job_no": job_no, "error": str(exc)})
        return {"weights": weights, "errors": errors}

    # -- completed jobs ---------------------------------------------------

    async def list_completed_jobs(self, from_date, to_date) -> list:
        """Date-wise completed jobs JSON. Accepts date or 'YYYY-MM-DD'.
        Portal enforces a 15-day span; we enforce it here too."""
        start = from_date if isinstance(from_date, date) else date.fromisoformat(str(from_date))
        end = to_date if isinstance(to_date, date) else date.fromisoformat(str(to_date))
        if end < start:
            raise ValueError("to_date must not be before from_date")
        if (end - start).days > COMPLETED_JOBS_MAX_DAYS:
            raise ValueError(f"Date span must be at most {COMPLETED_JOBS_MAX_DAYS} days")

        await self.ensure_login()
        client = self._get_client()
        try:
            response = await client.post(COMPLETED_JOBS_URL, data={
                "fromDate": start.isoformat(),
                "toDate": end.isoformat(),
            })
        except httpx.HTTPError as exc:
            raise BisPortalError(f"BIS portal jobs unreachable: {exc}") from exc
        if self._session_expired(response):
            raise BisPortalSessionExpired("Portal session expired listing jobs")
        if response.status_code != 200:
            raise BisPortalError(f"BIS portal jobs HTTP {response.status_code}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise BisPortalError("BIS portal jobs returned non-JSON") from exc
        if not isinstance(payload, list):
            raise BisPortalError("BIS portal jobs payload is not a list")
        return payload

    # -- status for the settings UI ---------------------------------------

    async def status(self) -> dict:
        settings = await get_portal_settings()
        logged_in = bool(
            self._logged_in_at
            and (time.monotonic() - self._logged_in_at) < SESSION_TTL_SECONDS
        )
        last_login_at = None
        if self._logged_in_at:
            elapsed = time.monotonic() - self._logged_in_at
            last_login_at = datetime.utcfromtimestamp(time.time() - elapsed).isoformat()
        return {
            "configured": bool(settings and settings.get("username")),
            "enabled": bool(settings and settings.get("enabled")),
            "logged_in": logged_in,
            "last_login_at": last_login_at,
            "username": (settings or {}).get("username") or "",
        }


# Process-wide shared instance (routers import this).
bis_portal_service = BisPortalService()
