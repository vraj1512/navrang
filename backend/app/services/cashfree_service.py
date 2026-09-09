"""Cashfree Payments API client, token helpers and webhook verification."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from typing import Any, Optional

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.config import Config


class CashfreeAPIError(RuntimeError):
    def __init__(self, message: str, *, status_code: int = 502, payload: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.payload = payload


def cashfree_base_url() -> str:
    return (
        "https://api.cashfree.com/pg"
        if Config.CASHFREE_ENV == "production"
        else "https://sandbox.cashfree.com/pg"
    )


def cashfree_mode() -> str:
    return "production" if Config.CASHFREE_ENV == "production" else "sandbox"


def require_cashfree_enabled() -> None:
    if not Config.CASHFREE_ENABLED:
        raise CashfreeAPIError("Online payments are not enabled yet", status_code=503)
    if not Config.CASHFREE_CLIENT_ID or not Config.CASHFREE_CLIENT_SECRET:
        raise CashfreeAPIError("Online payment credentials are not configured", status_code=503)


def _fernet() -> Fernet:
    digest = hashlib.sha256(
        f"{Config.JWT_SECRET_KEY}|cashfree-public-token".encode("utf-8")
    ).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def issue_public_token() -> str:
    return secrets.token_urlsafe(32)


def hash_public_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def encrypt_public_token(token: str) -> str:
    return _fernet().encrypt(token.encode("utf-8")).decode("ascii")


def decrypt_public_token(ciphertext: str) -> Optional[str]:
    try:
        return _fernet().decrypt(ciphertext.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError, TypeError):
        return None


def verify_webhook_signature(raw_body: bytes, timestamp: str, signature: str) -> bool:
    """Verify Cashfree's base64 HMAC-SHA256(timestamp + raw body) signature."""
    if not timestamp or not signature or not Config.CASHFREE_CLIENT_SECRET:
        return False
    try:
        numeric_timestamp = int(timestamp)
        timestamp_seconds = numeric_timestamp / 1000 if numeric_timestamp > 10_000_000_000 else numeric_timestamp
    except (TypeError, ValueError):
        return False

    # SECURITY FIX: Cap webhook tolerance to prevent replay of old signed events.
    configured_tolerance = max(0, int(Config.CASHFREE_WEBHOOK_TOLERANCE_SECONDS or 0))
    tolerance = min(configured_tolerance, 300)  # never allow more than 5 minutes
    if tolerance and abs(time.time() - timestamp_seconds) > tolerance:
        return False

    signed_payload = timestamp.encode("utf-8") + raw_body
    expected = base64.b64encode(
        hmac.new(
            Config.CASHFREE_CLIENT_SECRET.encode("utf-8"),
            signed_payload,
            hashlib.sha256,
        ).digest()
    ).decode("ascii")
    return hmac.compare_digest(expected, signature.strip())


def webhook_event_hash(raw_body: bytes, timestamp: str, idempotency_key: str = "") -> str:
    stable_key = str(idempotency_key or "").strip()
    if stable_key:
        return hashlib.sha256(f"cashfree-webhook:{stable_key}".encode("utf-8")).hexdigest()
    return hashlib.sha256(timestamp.encode("utf-8") + b":" + raw_body).hexdigest()


class CashfreeClient:
    def __init__(self, *, transport: Optional[httpx.AsyncBaseTransport] = None):
        self.transport = transport

    def _headers(self, *, idempotency_key: Optional[str] = None) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "x-client-id": Config.CASHFREE_CLIENT_ID,
            "x-client-secret": Config.CASHFREE_CLIENT_SECRET,
            "x-api-version": Config.CASHFREE_API_VERSION,
            "x-request-id": str(uuid.uuid4()),
        }
        if idempotency_key:
            headers["x-idempotency-key"] = idempotency_key
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        payload: Optional[dict] = None,
        idempotency_key: Optional[str] = None,
    ) -> Any:
        require_cashfree_enabled()
        try:
            async with httpx.AsyncClient(
                base_url=cashfree_base_url(),
                timeout=httpx.Timeout(25.0, connect=10.0),
                transport=self.transport,
            ) as client:
                response = await client.request(
                    method,
                    path,
                    headers=self._headers(idempotency_key=idempotency_key),
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise CashfreeAPIError("Cashfree could not be reached") from exc

        try:
            data = response.json()
        except (json.JSONDecodeError, ValueError):
            data = None
        if response.is_error:
            message = "Cashfree rejected the request"
            if isinstance(data, dict):
                message = str(data.get("message") or data.get("type") or message)
            raise CashfreeAPIError(message, status_code=502, payload=data)
        return data

    async def create_order(self, payload: dict, *, idempotency_key: str) -> dict:
        return await self._request(
            "POST", "/orders", payload=payload, idempotency_key=idempotency_key
        )

    async def get_order(self, order_id: str) -> dict:
        return await self._request("GET", f"/orders/{order_id}")

    async def get_order_payments(self, order_id: str) -> list[dict]:
        data = await self._request("GET", f"/orders/{order_id}/payments")
        return data if isinstance(data, list) else []

    async def terminate_order(self, order_id: str) -> dict:
        return await self._request(
            "PATCH",
            f"/orders/{order_id}",
            payload={"order_status": "TERMINATED"},
            idempotency_key=str(uuid.uuid5(uuid.NAMESPACE_URL, f"cashfree:terminate:{order_id}")),
        )

    async def create_refund(
        self,
        order_id: str,
        payload: dict,
        *,
        idempotency_key: str,
    ) -> dict:
        return await self._request(
            "POST",
            f"/orders/{order_id}/refunds",
            payload=payload,
            idempotency_key=idempotency_key,
        )

    async def get_refund(self, order_id: str, refund_id: str) -> dict:
        return await self._request("GET", f"/orders/{order_id}/refunds/{refund_id}")

    async def get_order_settlements(self, order_id: str) -> Any:
        return await self._request("GET", f"/orders/{order_id}/settlements")

    async def get_settlements(
        self,
        *,
        start_date: str,
        end_date: str,
        cursor: Optional[str] = None,
        limit: int = 100,
    ) -> Any:
        return await self._request(
            "POST",
            "/settlements",
            payload={
                "pagination": {"limit": min(max(limit, 1), 100), "cursor": cursor},
                "filters": {"start_date": start_date, "end_date": end_date},
            },
        )
