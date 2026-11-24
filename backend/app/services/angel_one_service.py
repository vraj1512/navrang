"""Angel One (Angel Broking) SmartAPI multi-account monitor.

Official SmartAPI REST contract, verified against the vendor SDK
(angel-one/smartapi-python, SmartApi/smartConnect.py) on 2026-11-24:

  Base: https://apiconnect.angelone.in
  POST /rest/auth/angelbroking/user/v1/loginByPassword
       json {clientcode, password: <4-digit PIN>, totp: <6-digit code>}
       -> {status: true, data: {jwtToken, refreshToken, feedToken}}
  POST /rest/auth/angelbroking/jwt/v1/generateTokens
       json {refreshToken} -> fresh jwtToken/feedToken
  GET  /rest/secure/angelbroking/user/v1/getProfile
  GET  /rest/secure/angelbroking/user/v1/getRMS          (funds)
  GET  /rest/secure/angelbroking/portfolio/v1/getHolding
  GET  /rest/secure/angelbroking/portfolio/v1/getAllHolding
  GET  /rest/secure/angelbroking/order/v1/getPosition
  GET  /rest/secure/angelbroking/order/v1/getOrderBook

Every request must carry the SDK headers (X-PrivateKey = the app's
api_key, X-UserType USER, X-SourceID WEB, local/public IP, MAC) plus
Authorization: Bearer <jwtToken> for /rest/secure routes.

READ-ONLY BY DESIGN: this module only defines auth + portfolio/funds/order
READ routes. No placeOrder/modifyOrder/cancelOrder route exists here, and
_request rejects anything outside the allowlist. Monitoring must never be
able to move money.

Accounts live in Mongo collection ``angel_one_accounts``. The SmartAPI
api_key, trading PIN and TOTP seed are Fernet-encrypted with a key derived
from Config.ANGEL_ONE_SECRET, or (documented fallback when unset) from
Config.JWT_SECRET_KEY, mirroring bis_portal_service. Session tokens grant
trading access upstream, so jwt/refresh tokens are encrypted at rest too.
Secrets and tokens are NEVER returned by the API layer.

TOTP is stdlib RFC 6238 (SHA1, 6 digits, 30s) — no new dependency.
"""

import asyncio
import base64
import binascii
import hashlib
import hmac
import logging
import struct
import time
import uuid
from typing import Optional

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.config import Config

logger = logging.getLogger(__name__)

ANGEL_ROOT = "https://apiconnect.angelone.in"

ROUTE_LOGIN = "/rest/auth/angelbroking/user/v1/loginByPassword"
ROUTE_TOKENS = "/rest/auth/angelbroking/jwt/v1/generateTokens"
ROUTE_LOGOUT = "/rest/secure/angelbroking/user/v1/logout"
ROUTE_PROFILE = "/rest/secure/angelbroking/user/v1/getProfile"
ROUTE_RMS = "/rest/secure/angelbroking/user/v1/getRMS"
ROUTE_HOLDING = "/rest/secure/angelbroking/portfolio/v1/getHolding"
ROUTE_ALL_HOLDING = "/rest/secure/angelbroking/portfolio/v1/getAllHolding"
ROUTE_POSITION = "/rest/secure/angelbroking/order/v1/getPosition"
ROUTE_ORDER_BOOK = "/rest/secure/angelbroking/order/v1/getOrderBook"
ROUTE_TRADE_BOOK = "/rest/secure/angelbroking/order/v1/getTradeBook"

# The ONLY upstream routes this service may ever call. Order placement,
# modification, cancellation and GTT routes are deliberately absent.
ALLOWED_ROUTES = frozenset({
    ROUTE_LOGIN, ROUTE_TOKENS, ROUTE_LOGOUT, ROUTE_PROFILE, ROUTE_RMS,
    ROUTE_HOLDING, ROUTE_ALL_HOLDING, ROUTE_POSITION, ROUTE_ORDER_BOOK,
    ROUTE_TRADE_BOOK,
})
READ_ROUTES = frozenset({
    ROUTE_PROFILE, ROUTE_RMS, ROUTE_HOLDING, ROUTE_ALL_HOLDING,
    ROUTE_POSITION, ROUTE_ORDER_BOOK, ROUTE_TRADE_BOOK,
})

ACCOUNTS_COLLECTION = "angel_one_accounts"
SNAPSHOT_COLLECTION = "angel_one_snapshots"

ACCOUNT_SPACING_SECONDS = 0.5   # rate discipline in refresh-all
REQUEST_TIMEOUT = httpx.Timeout(20.0, connect=10.0)
SESSION_MAX_AGE_SECONDS = 12 * 3600  # jwt dies daily; re-login proactively


class AngelOneError(RuntimeError):
    """Upstream unreachable or misbehaving."""


class AngelOneAuthError(AngelOneError):
    """Login/credential/TOTP failure or account not configured."""


# ─────────────────────────── TOTP (RFC 6238) ───────────────────────────

def normalize_totp_secret(secret: str) -> str:
    """Uppercase, strip spaces/dashes; validate base32. Raises ValueError."""
    cleaned = "".join(str(secret or "").split()).replace("-", "").upper()
    if not cleaned:
        raise ValueError("TOTP secret is empty")
    padded = cleaned + "=" * ((8 - len(cleaned) % 8) % 8)
    try:
        raw = base64.b32decode(padded)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("TOTP secret is not valid base32") from exc
    if len(raw) < 10:
        raise ValueError("TOTP secret is too short")
    return cleaned


def generate_totp(secret: str, at: Optional[float] = None) -> str:
    """6-digit SHA1/30s TOTP for a base32 seed (Google Authenticator style)."""
    cleaned = normalize_totp_secret(secret)
    padded = cleaned + "=" * ((8 - len(cleaned) % 8) % 8)
    key = base64.b32decode(padded)
    counter = int((time.time() if at is None else at) // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{code % 1_000_000:06d}"


def totp_seconds_remaining(at: Optional[float] = None) -> float:
    now = time.time() if at is None else at
    return 30.0 - (now % 30.0)


# ─────────────────────────── encrypted storage ───────────────────────────

def _fernet() -> Fernet:
    """sha256(ANGEL_ONE_SECRET) when set, else sha256(JWT_SECRET_KEY) as a
    documented fallback so the feature works without a new env var.
    Never the gallery or BIS portal key."""
    secret = getattr(Config, "ANGEL_ONE_SECRET", "") or Config.JWT_SECRET_KEY
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode("utf-8")).digest())
    return Fernet(key)


def encrypt_secret(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_secret(token: str) -> Optional[str]:
    try:
        return _fernet().decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, AttributeError):
        return None


def _db():
    from app import database
    if database.db is None:
        raise AngelOneError("Database not available")
    return database.db


def _accounts_col():
    return getattr(_db(), ACCOUNTS_COLLECTION)


def _snapshots_col():
    return getattr(_db(), SNAPSHOT_COLLECTION)


def public_account(doc: dict) -> dict:
    """Sanitized account view. Never includes api_key/PIN/TOTP/tokens."""
    return {
        "id": doc.get("_id"),
        "label": doc.get("label") or doc.get("client_code"),
        "client_code": doc.get("client_code"),
        "enabled": bool(doc.get("enabled", True)),
        "has_session": bool(doc.get("jwt_enc")),
        "session_at": doc.get("session_at"),
        "last_login_status": doc.get("last_login_status"),
        "last_error": doc.get("last_error"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
    }


async def list_accounts() -> list:
    docs = await _accounts_col().find({}).to_list(length=200)
    return [public_account(d) for d in docs]


async def get_account(account_id: str) -> Optional[dict]:
    return await _accounts_col().find_one({"_id": account_id})


async def add_account(*, label: str, client_code: str, api_key: str,
                      pin: str, totp_secret: str, user: Optional[dict] = None) -> dict:
    client_code = str(client_code or "").strip().upper()
    api_key = str(api_key or "").strip()
    pin = str(pin or "").strip()
    label = " ".join(str(label or "").split()).strip()[:60] or client_code
    if not client_code:
        raise ValueError("Client code is required")
    if not api_key:
        raise ValueError("SmartAPI api_key is required (create an app at smartapi.angelbroking.com)")
    if not pin.isdigit() or not (4 <= len(pin) <= 6):
        raise ValueError("Trading PIN must be 4-6 digits")
    totp_secret = normalize_totp_secret(totp_secret)

    existing = await _accounts_col().find_one({"client_code": client_code})
    if existing:
        raise ValueError(f"Account {client_code} already exists")

    from app.utils.datetime_utils import get_ist_now_isoformat
    now = get_ist_now_isoformat()
    doc = {
        "_id": uuid.uuid4().hex,
        "label": label,
        "client_code": client_code,
        "api_key_enc": encrypt_secret(api_key),
        "pin_enc": encrypt_secret(pin),
        "totp_enc": encrypt_secret(totp_secret),
        "enabled": True,
        "jwt_enc": None,
        "refresh_enc": None,
        "session_at": None,
        "last_login_status": "never",
        "last_error": None,
        "created_by": (user or {}).get("username"),
        "created_at": now,
        "updated_at": now,
    }
    await _accounts_col().insert_one(doc)
    return public_account(doc)


async def update_account(account_id: str, *, label: Optional[str] = None,
                         enabled: Optional[bool] = None, api_key: Optional[str] = None,
                         pin: Optional[str] = None, totp_secret: Optional[str] = None) -> dict:
    doc = await get_account(account_id)
    if not doc:
        raise ValueError("Account not found")
    from app.utils.datetime_utils import get_ist_now_isoformat
    updates = {"updated_at": get_ist_now_isoformat()}
    if label is not None:
        updates["label"] = " ".join(str(label).split()).strip()[:60] or doc["client_code"]
    if enabled is not None:
        updates["enabled"] = bool(enabled)
    secrets_rotated = False
    if api_key:
        updates["api_key_enc"] = encrypt_secret(api_key.strip())
        secrets_rotated = True
    if pin:
        pin = pin.strip()
        if not pin.isdigit() or not (4 <= len(pin) <= 6):
            raise ValueError("Trading PIN must be 4-6 digits")
        updates["pin_enc"] = encrypt_secret(pin)
        secrets_rotated = True
    if totp_secret:
        updates["totp_enc"] = encrypt_secret(normalize_totp_secret(totp_secret))
        secrets_rotated = True
    if secrets_rotated:
        # Old session was minted with old credentials; drop it.
        updates.update({"jwt_enc": None, "refresh_enc": None, "session_at": None,
                        "last_login_status": "never", "last_error": None})
    await _accounts_col().update_one({"_id": account_id}, {"$set": updates})
    doc.update(updates)
    return public_account(doc)


async def delete_account(account_id: str) -> bool:
    result = await _accounts_col().delete_one({"_id": account_id})
    await _snapshots_col().delete_one({"_id": account_id})
    from app.services import angel_trade_history
    await angel_trade_history.purge_account(account_id)
    return bool(result.deleted_count)


async def _persist_session(account_id: str, *, jwt: Optional[str], refresh: Optional[str],
                           status: str, error: Optional[str] = None) -> None:
    from app.utils.datetime_utils import get_ist_now_isoformat
    updates = {
        "jwt_enc": encrypt_secret(jwt) if jwt else None,
        "refresh_enc": encrypt_secret(refresh) if refresh else None,
        "session_at": time.time() if jwt else None,
        "last_login_status": status,
        "last_error": error,
        "updated_at": get_ist_now_isoformat(),
    }
    await _accounts_col().update_one({"_id": account_id}, {"$set": updates})


# ─────────────────────────── SmartAPI session ───────────────────────────

def _headers(api_key: str, jwt: Optional[str] = None) -> dict:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-UserType": "USER",
        "X-SourceID": "WEB",
        "X-ClientLocalIP": "127.0.0.1",
        "X-ClientPublicIP": "127.0.0.1",
        "X-MACAddress": "00:00:00:00:00:00",
        "X-PrivateKey": api_key,
    }
    if jwt:
        headers["Authorization"] = f"Bearer {jwt}"
    return headers


class AngelOneSession:
    """One Angel One client session. Read-only against the allowlist."""

    def __init__(self, *, transport: Optional[httpx.AsyncBaseTransport] = None):
        self._transport = transport
        self._client: Optional[httpx.AsyncClient] = None
        self._lock = asyncio.Lock()
        self._api_key: str = ""
        self._jwt: Optional[str] = None
        self._refresh: Optional[str] = None
        self._client_code: str = ""

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=ANGEL_ROOT, transport=self._transport, timeout=REQUEST_TIMEOUT,
            )
        return self._client

    async def aclose(self):
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()

    async def _request(self, route: str, *, method: str = "GET",
                       payload: Optional[dict] = None) -> dict:
        if route not in ALLOWED_ROUTES:
            # Hard guarantee: this module can never place or change an order.
            raise AngelOneError(f"Route not allowed (read-only monitor): {route}")
        client = self._get_client()
        try:
            response = await client.request(
                method, route,
                json=payload if method == "POST" else None,
                headers=_headers(self._api_key, self._jwt),
            )
        except httpx.HTTPError as exc:
            raise AngelOneError(f"Angel One unreachable: {exc}") from exc
        try:
            data = response.json()
        except ValueError as exc:
            raise AngelOneError(f"Angel One returned non-JSON (HTTP {response.status_code})") from exc
        if not isinstance(data, dict):
            raise AngelOneError("Angel One returned an unexpected payload")
        if data.get("status") is False or data.get("error_type"):
            message = str(data.get("message") or "unknown error")
            if data.get("error_type") in {"TokenException", "InvalidTokenException"} or response.status_code in (401, 403):
                raise _SessionExpired(message)
            raise AngelOneAuthError(message)
        return data

    async def login(self, client_code: str, pin: str, totp: str) -> dict:
        data = await self._request(ROUTE_LOGIN, method="POST", payload={
            "clientcode": client_code, "password": pin, "totp": totp,
        })
        tokens = data.get("data") or {}
        self._jwt = tokens.get("jwtToken")
        self._refresh = tokens.get("refreshToken")
        self._client_code = client_code
        if not self._jwt:
            raise AngelOneAuthError("Login succeeded but no jwtToken returned")
        return tokens

    async def renew(self) -> bool:
        if not self._refresh:
            return False
        try:
            data = await self._request(ROUTE_TOKENS, method="POST",
                                       payload={"refreshToken": self._refresh})
        except AngelOneError:
            return False
        tokens = data.get("data") or {}
        if not tokens.get("jwtToken"):
            return False
        self._jwt = tokens["jwtToken"]
        if tokens.get("refreshToken"):
            self._refresh = tokens["refreshToken"]
        return True

    async def read(self, route: str) -> dict:
        """GET a read route, renewing/retrying once on token expiry."""
        if route not in READ_ROUTES:
            raise AngelOneError(f"Not a read route: {route}")
        try:
            return await self._request(route)
        except _SessionExpired:
            if await self.renew():
                return await self._request(route)
            raise


class _SessionExpired(AngelOneAuthError):
    """jwt died upstream; renew or full re-login needed."""


def _num(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def position_avgs(p: dict) -> tuple:
    """Effective (buy, sell) average prices. MCX CARRYFORWARD positions report
    buyavgprice/sellavgprice as 0 and keep the real basis in cfbuyavgprice/
    cfsellavgprice; fall back to those so carryforward lots are not shown at 0."""
    buy = _num(p.get("buyavgprice")) or _num(p.get("cfbuyavgprice"))
    sell = _num(p.get("sellavgprice")) or _num(p.get("cfsellavgprice"))
    return buy, sell


def summarize_snapshot(funds: Optional[dict], holdings: list, positions: list,
                       orders: list) -> dict:
    """Pure aggregation used by the dashboard's per-account card."""
    holdings = holdings or []
    positions = positions or []
    orders = orders or []
    funds = funds or {}
    holdings_value = sum(_num(h.get("ltp")) * abs(_num(h.get("quantity"))) for h in holdings)
    holdings_pnl = sum(_num(h.get("profitandloss")) for h in holdings)
    day_pnl = sum(_num(p.get("unrealised")) + _num(p.get("realised")) for p in positions)
    return {
        "available_cash": _num(funds.get("availablecash")),
        "net": _num(funds.get("net")),
        "used_margin": _num(funds.get("utiliseddebits")),
        "m2m_unrealised": _num(funds.get("m2munrealized")),
        "m2m_realised": _num(funds.get("m2mrealized")),
        "holdings_count": len(holdings),
        "holdings_value": round(holdings_value, 2),
        "holdings_pnl": round(holdings_pnl, 2),
        "positions_count": sum(1 for p in positions if _num(p.get("netqty")) != 0),
        "day_pnl": round(day_pnl, 2),
        "orders_count": len(orders),
        "open_orders_count": sum(
            1 for o in orders
            if str(o.get("status") or "").lower() in {"open", "trigger pending", "open pending", "validation pending"}
        ),
    }


class AngelOneMonitor:
    """Multi-account orchestration: sessions, snapshots, aggregation."""

    def __init__(self, *, transport: Optional[httpx.AsyncBaseTransport] = None):
        self._transport = transport
        self._sessions: dict = {}
        self._locks: dict = {}

    def _session(self, account_id: str) -> AngelOneSession:
        session = self._sessions.get(account_id)
        if session is None:
            session = AngelOneSession(transport=self._transport)
            self._sessions[account_id] = session
        return session

    def _account_lock(self, account_id: str) -> asyncio.Lock:
        return self._locks.setdefault(account_id, asyncio.Lock())

    async def ensure_login(self, doc: dict, *, force: bool = False) -> AngelOneSession:
        """Restore a stored session or log in with PIN+TOTP. Persists tokens."""
        account_id = doc["_id"]
        session = self._session(account_id)
        api_key = decrypt_secret(doc.get("api_key_enc") or "")
        pin = decrypt_secret(doc.get("pin_enc") or "")
        totp_seed = decrypt_secret(doc.get("totp_enc") or "")
        if not (api_key and pin and totp_seed):
            await _persist_session(account_id, jwt=None, refresh=None,
                                   status="error", error="Stored credentials unreadable (key changed?)")
            raise AngelOneAuthError("Stored credentials could not be decrypted; re-enter them")
        session._api_key = api_key

        if not force:
            jwt = decrypt_secret(doc.get("jwt_enc") or "") if doc.get("jwt_enc") else None
            refresh = decrypt_secret(doc.get("refresh_enc") or "") if doc.get("refresh_enc") else None
            age = time.time() - float(doc.get("session_at") or 0)
            if jwt and age < SESSION_MAX_AGE_SECONDS:
                session._jwt = jwt
                session._refresh = refresh
                session._client_code = doc["client_code"]
                return session
            if refresh:
                session._refresh = refresh
                if await session.renew():
                    await _persist_session(account_id, jwt=session._jwt,
                                           refresh=session._refresh, status="ok")
                    return session

        # Full login. If we are within the last 3s of a TOTP window the code
        # could expire in flight; wait for the next window instead.
        if totp_seconds_remaining() < 3:
            await asyncio.sleep(totp_seconds_remaining() + 0.1)
        try:
            await session.login(doc["client_code"], pin, generate_totp(totp_seed))
        except AngelOneAuthError as exc:
            await _persist_session(account_id, jwt=None, refresh=None,
                                   status="error", error=str(exc))
            raise
        await _persist_session(account_id, jwt=session._jwt,
                               refresh=session._refresh, status="ok")
        return session

    async def fetch_snapshot(self, account_id: str, *, force_login: bool = False) -> dict:
        doc = await get_account(account_id)
        if not doc:
            raise ValueError("Account not found")
        async with self._account_lock(account_id):
            session = await self.ensure_login(doc, force=force_login)
            try:
                return await self._fetch_and_store(doc, session)
            except _SessionExpired:
                # Stored jwt died mid-flight; one forced re-login, then give up.
                session = await self.ensure_login(doc, force=True)
                return await self._fetch_and_store(doc, session)

    async def _fetch_and_store(self, doc: dict, session: AngelOneSession) -> dict:
        account_id = doc["_id"]
        funds = holdings = positions = orders = trades = None
        errors = {}
        for key, route in (("funds", ROUTE_RMS), ("holdings", ROUTE_ALL_HOLDING),
                           ("positions", ROUTE_POSITION), ("orders", ROUTE_ORDER_BOOK),
                           ("trades", ROUTE_TRADE_BOOK)):
            try:
                data = (await session.read(route)).get("data")
            except _SessionExpired:
                raise
            except AngelOneError as exc:
                errors[key] = str(exc)
                data = None
            if key == "funds":
                funds = data if isinstance(data, dict) else None
            elif key == "holdings":
                holdings = (data or {}).get("holdings") if isinstance(data, dict) else data
            else:
                if key == "positions":
                    positions = data
                elif key == "orders":
                    orders = data
                else:
                    trades = data
        holdings = [h for h in (holdings or []) if isinstance(h, dict)]
        positions = [p for p in (positions or []) if isinstance(p, dict)]
        orders = [o for o in (orders or []) if isinstance(o, dict)]
        trades = [t for t in (trades or []) if isinstance(t, dict)]
        from app.utils.datetime_utils import get_ist_now_isoformat
        snapshot = {
            "_id": account_id,
            "client_code": doc["client_code"],
            "label": doc.get("label") or doc["client_code"],
            "fetched_at": get_ist_now_isoformat(),
            "fetched_at_epoch": time.time(),
            "funds": funds,
            "holdings": holdings,
            "positions": positions,
            "orders": orders,
            "trades": trades,
            "summary": summarize_snapshot(funds, holdings, positions, orders),
            "errors": errors,
        }
        await _snapshots_col().update_one(
            {"_id": account_id}, {"$set": snapshot}, upsert=True)
        # Persist history (best-effort, never breaks the live snapshot).
        from app.services import angel_trade_history
        await angel_trade_history.record_snapshot(
            account_id, doc["client_code"], snapshot["label"], snapshot)
        await angel_trade_history.record_trades(
            account_id, doc["client_code"], snapshot["label"], trades)
        return snapshot

    async def get_cached_snapshot(self, account_id: str) -> Optional[dict]:
        return await _snapshots_col().find_one({"_id": account_id})

    async def refresh_all(self) -> dict:
        """Login + snapshot every enabled account, spaced. Never raises for a
        single account failure; each result carries its own error."""
        docs = await _accounts_col().find({"enabled": True}).to_list(length=200)
        results = []
        for index, doc in enumerate(docs):
            if index:
                await asyncio.sleep(ACCOUNT_SPACING_SECONDS)
            try:
                snapshot = await self.fetch_snapshot(doc["_id"])
                results.append({"id": doc["_id"], "client_code": doc["client_code"],
                                "ok": True, "summary": snapshot["summary"]})
            except (AngelOneError, ValueError) as exc:
                logger.warning("[AngelOne] refresh failed for %s: %s", doc["client_code"], exc)
                results.append({"id": doc["_id"], "client_code": doc["client_code"],
                                "ok": False, "error": str(exc)})
        return {"accounts": results, "totals": aggregate_summaries(
            [r["summary"] for r in results if r.get("ok")])}

    async def summary(self) -> dict:
        """Dashboard payload from cached snapshots only (no upstream calls)."""
        accounts = await list_accounts()
        cards = []
        for account in accounts:
            snapshot = await self.get_cached_snapshot(account["id"])
            cards.append({
                "account": account,
                "snapshot": ({
                    "fetched_at": snapshot.get("fetched_at"),
                    "summary": snapshot.get("summary"),
                    "errors": snapshot.get("errors") or {},
                } if snapshot else None),
            })
        totals = aggregate_summaries([
            c["snapshot"]["summary"] for c in cards
            if c["snapshot"] and c["account"]["enabled"]
        ])
        return {"accounts": cards, "totals": totals}

    async def account_detail(self, account_id: str) -> dict:
        doc = await get_account(account_id)
        if not doc:
            raise ValueError("Account not found")
        snapshot = await self.get_cached_snapshot(account_id)
        return {"account": public_account(doc), "snapshot": snapshot}


def aggregate_summaries(summaries: list) -> dict:
    keys = ("available_cash", "net", "used_margin", "holdings_value",
            "holdings_pnl", "day_pnl", "holdings_count", "positions_count",
            "orders_count", "open_orders_count")
    totals = {k: round(sum(_num(s.get(k)) for s in summaries), 2) for k in keys}
    totals["accounts_count"] = len(summaries)
    return totals


angel_one_monitor = AngelOneMonitor()
