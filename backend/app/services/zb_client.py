"""
Zaveri Bazaar API client (server-side, Navrang's own account).

Holds Navrang's ZB credentials ONLY in the mirror DB (`zb_auth_state`).
The mobile apps never see a ZB token.

Auth model (from RE analysis): OTP login via /m/send-otp + /users/verify-otp;
subsequent calls use the custom `x-token` / `x-refresh-token` headers.
Exact payloads were still being captured when this was scaffolded; the
request/response shapes are finalized from the frozen fixtures in
zaveri-re/capture/flows/.
"""
import logging
import time
import httpx

from app.config import Config
from app import zb_mirror
from app.models.zb_mirror import ZbApiLog

logger = logging.getLogger(__name__)

TOKEN_HEADER = "x-token"
REFRESH_HEADER = "x-refresh-token"


class ZbAuthRequired(RuntimeError):
    """Raised when no valid ZB token is available for Navrang's account."""


class ZbClient:
    def __init__(self, base_url: str = None, phone: str = None):
        self.base_url = (base_url or Config.ZB_API_BASE_URL).rstrip("/")
        self.phone = phone or Config.ZB_PHONE
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            timeout=httpx.Timeout(30.0),
            follow_redirects=True,
        )

    # ---------- auth state (mirror DB) ----------
    async def _get_auth(self) -> dict:
        db = zb_mirror.get_mirror_db()
        if db is None or not self.phone:
            raise ZbAuthRequired("ZB mirror not ready or ZB_PHONE not set")
        doc = await db.zb_auth_state.find_one({"phone": self.phone})
        if not doc or not doc.get("token"):
            raise ZbAuthRequired(f"No ZB token stored for {self.phone}. Log in via /api/zb/login first.")
        return doc

    async def save_token(self, token: str, refresh_token: str = None, **extra) -> None:
        db = zb_mirror.get_mirror_db()
        if db is None:
            raise ZbAuthRequired("ZB mirror not ready")
        await db.zb_auth_state.update_one(
            {"phone": self.phone},
            {"$set": {
                "token": token,
                "refresh_token": refresh_token,
                **extra,
                "updated_at": __import__("app.utils.datetime_utils", fromlist=["get_ist_now_isoformat"]).get_ist_now_isoformat(),
            }, "$setOnInsert": {"created_at": __import__("app.utils.datetime_utils", fromlist=["get_ist_now_isoformat"]).get_ist_now_isoformat()}},
            upsert=True,
        )

    # ---------- core request ----------
    async def _request(self, method: str, path: str, **kwargs):
        db = zb_mirror.get_mirror_db()
        auth = await self._get_auth()
        headers = dict(kwargs.pop("headers", {}) or {})
        headers[TOKEN_HEADER] = auth["token"]
        if auth.get("refresh_token"):
            headers[REFRESH_HEADER] = auth["refresh_token"]

        url = f"{self.base_url}/{path.lstrip('/')}"
        started = time.monotonic()
        log_entry = ZbApiLog(method=method, url=url, request_headers=headers)
        try:
            resp = await self._client.request(method, url, headers=headers, **kwargs)
            latency_ms = int((time.monotonic() - started) * 1000)
            body = resp.text[:200_000]
            log_entry.status = resp.status_code
            log_entry.latency_ms = latency_ms
            log_entry.response_body = body
            if db is not None:
                await db.zb_api_log.insert_one(log_entry.model_dump())
            resp.raise_for_status()
            return resp
        except Exception as exc:
            latency_ms = int((time.monotonic() - started) * 1000)
            log_entry.status = getattr(exc, "response", None).status_code if getattr(exc, "response", None) is not None else None
            log_entry.latency_ms = latency_ms
            log_entry.error = str(exc)[:500]
            if db is not None:
                await db.zb_api_log.insert_one(log_entry.model_dump())
            raise

    async def get(self, path: str, params: dict = None) -> dict:
        resp = await self._request("GET", path, params=params or {})
        return resp.json()

    async def post(self, path: str, json: dict = None, data: dict = None) -> dict:
        resp = await self._request("POST", path, json=json, data=data)
        return resp.json()

    # ---------- auth flows ----------
    async def _unauth_post(self, path: str, json: dict) -> dict:
        """POST without a stored token (login endpoints). Still logged to the mirror.

        Sends both `phone` and `whatsapp_number`: the Dart pool shows
        whatsapp_number as the account key; exact OTP payload was never
        captured, so we send both spellings and let the server pick.
        """
        db = zb_mirror.get_mirror_db()
        url = f"{self.base_url}/{path.lstrip('/')}"
        started = time.monotonic()
        log_entry = ZbApiLog(method="POST", url=url, request_headers={})
        try:
            resp = await self._client.post(url, json=json)
            log_entry.status = resp.status_code
            log_entry.latency_ms = int((time.monotonic() - started) * 1000)
            log_entry.response_body = resp.text[:200_000]
            if db is not None:
                await db.zb_api_log.insert_one(log_entry.model_dump())
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            log_entry.status = getattr(getattr(exc, "response", None), "status_code", None)
            log_entry.latency_ms = int((time.monotonic() - started) * 1000)
            log_entry.error = str(exc)[:500]
            if db is not None:
                await db.zb_api_log.insert_one(log_entry.model_dump())
            raise

    async def send_otp(self, phone: str = None) -> dict:
        """Request an OTP for Navrang's ZB account. Returns whatever ZB sends."""
        phone = phone or self.phone
        return await self._unauth_post("/m/send-otp", {"phone": phone, "whatsapp_number": phone})

    async def verify_otp(self, otp: str, phone: str = None) -> dict:
        """Verify OTP and store the fresh token in the mirror DB. Sets self.phone too."""
        phone = phone or self.phone
        payload = await self._unauth_post("/users/verify-otp", {"phone": phone, "whatsapp_number": phone, "otp": otp})
        data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
        token = payload.get("token") or data.get("token")
        refresh = payload.get("refresh_token") or data.get("refresh_token")
        if token:
            self.phone = phone
            await self.save_token(token, refresh, phone=phone, user_id=payload.get("user_id") or data.get("user_id"))
            logger.info("✅ ZB token stored for %s", phone)
        return payload

    async def aclose(self):
        try:
            await self._client.aclose()
        except Exception:  # noqa: BLE001
            pass

    def close(self):
        import asyncio
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        if loop is not None:
            loop.create_task(self.aclose())
        else:
            asyncio.run(self.aclose())