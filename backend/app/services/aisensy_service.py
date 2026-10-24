"""AiSensy WhatsApp campaign API client for payment-link delivery.

AiSensy exposes a single campaign endpoint (see
https://wiki.aisensy.com/en/articles/11501889-api-reference-docs):

    POST https://backend.aisensy.com/campaign/t1/api/v2
    {
      "apiKey": "...",
      "campaignName": "...",
      "destination": "+919876543210",
      "userName": "Ramesh",
      "templateParams": ["https://...", "INV-123", "1000"],
      "tags": ["cashfree-payment-link"],
      "attributes": {...}
    }

The endpoint returns HTTP 200 with a plain body on success. Templates are
approved inside the AiSensy dashboard (owner's job during onboarding); this
client fills `templateParams` as [payment link, invoice number, amount], which
matches the recommended template wording stored in the .env.example comment.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

import httpx

from app.config import Config


class AiSensyError(Exception):
    """Raised when a WhatsApp send cannot be completed."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def aisensy_configured() -> bool:
    """True only when an API key is set and the channel is switched on."""
    return bool(Config.AISENSY_ENABLED and Config.AISENSY_API_KEY)


def aisensy_reminder_configured() -> bool:
    """True when reminders have their own approved campaign as well."""
    return aisensy_configured() and bool(Config.AISENSY_REMINDER_CAMPAIGN)


def aisensy_order_configured() -> bool:
    """True when order updates have their own approved campaign."""
    return aisensy_configured() and bool(Config.AISENSY_ORDER_CAMPAIGN)


def aisensy_review_configured() -> bool:
    """True when the Google review campaigns are reachable."""
    return bool(
        aisensy_configured()
        and Config.AISENSY_REVIEW_ENGLISH_CAMPAIGN
        and Config.AISENSY_REVIEW_GUJARATI_CAMPAIGN
        and Config.AISENSY_REVIEW_LINK
    )


REVIEW_LANGUAGES = {"english": "ENGLISH", "gujarati": "GUJARATI"}


def review_greeting(customer_name: str) -> str:
    """First + last name only — the middle part is a father's name or initial.

    Real data: 156 of 161 IE1 customers are two words ('Samatbhai Parmar') and
    stay as they are. The five three-word ones ('Manishaben Prakashbhai Basiya',
    'Dhansukhbhai B Paghdal') drop the middle, matching how a person is greeted.
    """
    parts = str(customer_name or "").split()
    if len(parts) >= 3:
        parts = [parts[0], parts[-1]]
    return " ".join(parts) or "Customer"


def money(value: Any) -> str:
    try:
        amount = Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError):
        amount = Decimal("0.00")
    if amount == amount.to_integral_value():
        return f"₹{amount:,.0f}"
    return f"₹{amount:,.2f}"


def build_payment_link_text(
    *,
    customer_name: str,
    invoice_number: str,
    amount: Any,
    public_url: str,
) -> str:
    """Human-readable preview of the message the customer will receive.

    Keep this in sync with the approved WhatsApp template wording; the preview
    is shown to staff in the app and stored in the audit trail.
    """
    return (
        f"{Config.AISENSY_SENDER_NAME}\n"
        f"Hello {customer_name}, please pay {money(amount)} for invoice "
        f"{invoice_number} securely here: {public_url}"
    )


def _normalize_destination(phone: str) -> str:
    """E.164-ish for AiSensy: 10 digits mean India, anything longer keeps its country code."""
    raw = str(phone or "").strip()
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not raw.startswith("+") and len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 10:
        return f"+91{digits}"
    return f"+{digits}"


async def send_payment_link(
    *,
    destination: str,
    user_name: str,
    invoice_number: str,
    amount: Any,
    public_url: str,
) -> dict:
    """Send the approved utility template via the AiSensy campaign API.

    Returns dict with keys: sent (bool), status (int), provider_ref (str|None),
    message_preview (str). Raises AiSensyError on any failure.
    """
    if not aisensy_configured():
        raise AiSensyError(
            "WhatsApp sending is not configured yet. Add AISENSY_ENABLED=true and "
            "AISENSY_API_KEY to the backend environment after AiSensy onboarding.",
            status_code=503,
        )

    preview = build_payment_link_text(
        customer_name=user_name or "Customer",
        invoice_number=str(invoice_number or ""),
        amount=amount,
        public_url=public_url,
    )

    payload = {
        "apiKey": Config.AISENSY_API_KEY,
        "campaignName": Config.AISENSY_PAYMENT_LINK_CAMPAIGN,
        "destination": _normalize_destination(destination),
        "userName": user_name or "Customer",
        "source": "navrang-erp",
        "templateParams": [public_url, str(invoice_number or ""), money(amount)],
        "tags": ["cashfree-payment-link"],
        "attributes": {
            "last_payment_link": public_url,
            "last_payment_link_invoice": str(invoice_number or ""),
            "last_payment_link_amount": money(amount),
        },
    }

    result = await _post_campaign(payload)
    result["message_preview"] = preview
    return result


# Meta throttles bursts. 17 sends inside one hour at a 24-second gap got 13
# rejected with "not delivered to maintain healthy ecosystem engagement" — that
# is Meta's own ban-warning wording, not an AiSensy failure. Space sends out.
MIN_SEND_GAP_SECONDS = float(os.getenv("AISENSY_MIN_SEND_GAP_SECONDS", "180"))
_send_lock = asyncio.Lock()
_last_send_at = 0.0


async def _pacing_wait() -> float:
    """Block until this send is far enough after the previous one. Returns seconds waited."""
    global _last_send_at
    async with _send_lock:
        wait = MIN_SEND_GAP_SECONDS - (time.monotonic() - _last_send_at)
        if wait > 0:
            await asyncio.sleep(wait)
        _last_send_at = time.monotonic()
        return max(0.0, wait)


async def _post_campaign(payload: dict) -> dict:
    waited = await _pacing_wait()
    if waited > 0:
        logging.getLogger(__name__).info(
            "AiSensy pacing: waited %.0fs (campaign=%s)", waited, payload.get("campaignName")
        )
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
            response = await client.post(Config.AISENSY_BASE_URL, json=payload)
    except httpx.HTTPError as exc:
        raise AiSensyError(f"Could not reach AiSensy: {exc}", status_code=502) from exc

    body_text = (response.text or "").strip()
    if not 200 <= response.status_code < 300:
        safe_body = body_text.replace(Config.AISENSY_API_KEY, "***") if Config.AISENSY_API_KEY else body_text
        logging.getLogger(__name__).warning(
            "AiSensy send failed status=%s body=%s", response.status_code, safe_body[:200]
        )
        raise AiSensyError(
            f"AiSensy rejected the message (HTTP {response.status_code}). "
            "Check the campaign name, template approval, and API key.",
            status_code=502,
        )

    # AiSensy answers {"success":"true","submitted_message_id":"..."}; that id is
    # what its delivery webhook comes back with.
    message_id = None
    try:
        message_id = json.loads(body_text).get("submitted_message_id") or None
    except (ValueError, AttributeError):
        message_id = None

    return {
        "sent": True,
        "status": response.status_code,
        "message_id": message_id,
        "provider_ref": body_text[:200] or None,
    }


async def send_payment_reminder(
    *,
    destination: str,
    user_name: str,
    amount: Any,
    due_date: str,
) -> dict:
    """Send the approved reminder template: params [name, amount, due date]."""
    if not aisensy_reminder_configured():
        raise AiSensyError(
            "Reminder sending is not configured. Set AISENSY_REMINDER_CAMPAIGN "
            "after the reminder template is approved.",
            status_code=503,
        )

    payload = {
        "apiKey": Config.AISENSY_API_KEY,
        "campaignName": Config.AISENSY_REMINDER_CAMPAIGN,
        "destination": _normalize_destination(destination),
        "userName": user_name or "Customer",
        "source": "navrang-erp",
        "templateParams": [user_name or "Customer", money(amount), str(due_date or "")],
        "tags": ["payment-reminder"],
        "attributes": {
            "last_reminder_amount": money(amount),
            "last_reminder_due_date": str(due_date or ""),
        },
    }
    result = await _post_campaign(payload)
    result["message_preview"] = (
        f"{Config.AISENSY_SENDER_NAME}: payment reminder for {money(amount)} "
        f"due {due_date or 'soon'}"
    )
    return result


async def send_order_update(
    *,
    destination: str,
    user_name: str,
    order_number: str,
    status_text: str,
) -> dict:
    """Send the approved order template: params [name, order number, status]."""
    if not aisensy_order_configured():
        raise AiSensyError(
            "Order updates are not configured. Set AISENSY_ORDER_CAMPAIGN after the "
            "order template is approved.",
            status_code=503,
        )

    payload = {
        "apiKey": Config.AISENSY_API_KEY,
        "campaignName": Config.AISENSY_ORDER_CAMPAIGN,
        "destination": _normalize_destination(destination),
        "userName": user_name or "Customer",
        "source": "navrang-erp",
        "templateParams": [user_name or "Customer", str(order_number or ""), str(status_text or "")],
        "tags": ["order-update"],
        "attributes": {"last_order_number": str(order_number or "")},
    }
    result = await _post_campaign(payload)
    result["message_preview"] = f"{Config.AISENSY_SENDER_NAME}: order {order_number} — {status_text}"
    return result


async def send_review_request(
    *,
    destination: str,
    user_name: str,
    language: str = "english",
) -> dict:
    """Ask for a Google review: one param, the customer's first + last name.

    The template itself carries the review link, so templateParams is just the
    greeting — the approved template's single {{1}}.
    """
    if not aisensy_review_configured():
        raise AiSensyError(
            "Google review sending is not configured. Check AISENSY_ENABLED, the API "
            "key, and the two review campaign names.",
            status_code=503,
        )

    key = str(language or "english").strip().lower()
    suffix = REVIEW_LANGUAGES.get(key)
    if not suffix:
        raise AiSensyError(f"Unknown review language: {language}", status_code=400)
    campaign = getattr(Config, f"AISENSY_REVIEW_{suffix}_CAMPAIGN")
    greeting = review_greeting(user_name)

    payload = {
        "apiKey": Config.AISENSY_API_KEY,
        "campaignName": campaign,
        "destination": _normalize_destination(destination),
        "userName": greeting,
        "source": "navrang-erp",
        "templateParams": [greeting],
        "tags": ["google-review"],
        "attributes": {"review_language": key},
    }
    result = await _post_campaign(payload)
    result["message_preview"] = f"{greeting} — review request ({key})"
    result["campaign"] = campaign
    return result
