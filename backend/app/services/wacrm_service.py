"""Send approved review templates through WACRM's public API.

This is the replacement path for the ERP review button. It does not touch the
WhatsApp connection directly: WACRM owns the number, the template registry and
the delivery status. The ERP only supplies the destination, the approved
template name, the language and the greeting parameter.

Keep `REVIEW_SENDER=aisensy` until the WACRM template test passes. The old
AiSensy path remains the rollback.
"""

from __future__ import annotations

import logging

import httpx

from app.config import Config


class WacrmError(Exception):
    """Raised when WACRM rejects or cannot receive a review message."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def _e164(phone: str) -> str:
    """WACRM requires E.164. ERP often stores a 10-digit Indian number."""
    raw = str(phone or "").strip()
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 11 and digits.startswith("0"):
        return f"+91{digits[1:]}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    if raw.startswith("+") and len(digits) >= 10:
        return f"+{digits}"
    raise WacrmError("Customer phone is not a valid international number", 400)


def _template_for(language: str) -> tuple[str, str]:
    key = str(language or "gujarati").strip().lower()
    if key == "english":
        return (
            Config.WACRM_REVIEW_TEMPLATE_ENGLISH,
            Config.WACRM_REVIEW_LANGUAGE_ENGLISH,
        )
    return (
        Config.WACRM_REVIEW_TEMPLATE_GUJARATI,
        Config.WACRM_REVIEW_LANGUAGE_GUJARATI,
    )


async def send_review_template(
    *,
    destination: str,
    user_name: str,
    language: str = "gujarati",
) -> dict:
    """Send one approved review template through WACRM.

    Returns the same shape the old AiSensy path returned enough of:
    `sent`, `campaign`, `message_id` (Meta wamid), `provider_ref` (WACRM row id).
    """
    if Config.REVIEW_SENDER != "wacrm":
        raise WacrmError("WACRM review sending is not the active sender", 503)

    api_url = str(Config.WACRM_API_URL or "").strip().rstrip("/")
    api_key = str(Config.WACRM_API_KEY or "").strip()
    template, template_language = _template_for(language)

    if not api_url or not api_key:
        raise WacrmError("WACRM review sending is not configured", 503)
    if not template:
        raise WacrmError("WACRM review template is not configured", 503)

    payload = {
        "to": _e164(destination),
        "type": "template",
        "template": {
            "name": template,
            "language": template_language,
            "params": [user_name or "Customer"],
        },
    }

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=10.0)
        ) as client:
            response = await client.post(
                f"{api_url}/api/v1/messages",
                headers={"Authorization": f"Bearer {api_key}"},
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise WacrmError(f"Could not reach WACRM: {exc}", 502) from exc

    if response.status_code not in (200, 201):
        # Never log the key or the full response body. The body may contain
        # customer data or provider diagnostics.
        logging.warning(
            "WACRM review send failed status=%s template=%s",
            response.status_code,
            template,
        )
        raise WacrmError(
            f"WACRM rejected the review message (HTTP {response.status_code}).",
            502,
        )

    try:
        body = response.json() or {}
    except ValueError as exc:
        raise WacrmError("WACRM returned a non-JSON response", 502) from exc

    data = body.get("data") or {}
    whatsapp_message_id = data.get("whatsapp_message_id")
    if not whatsapp_message_id:
        raise WacrmError("WACRM did not return a WhatsApp message id", 502)

    return {
        "sent": True,
        "campaign": template,
        "message_id": whatsapp_message_id,
        "provider_ref": data.get("message_id"),
    }

async def send_payment_template(
    *,
    destination: str,
    customer_name: str,
    item_description: str,
    total_bill: str,
    amount_paid_today: str,
    balance_remaining: str,
) -> dict:
    """Send the approved `money_credited_balance` Utility template.

    Variables:
      {{1}} customer name
      {{2}} item or purchase description
      {{3}} total bill
      {{4}} amount paid today
      {{5}} balance remaining
    """
    if Config.PAYMENT_NOTIFY_SENDER != "wacrm":
        raise WacrmError("WACRM payment sending is not the active sender", 503)

    api_url = str(Config.WACRM_API_URL or "").strip().rstrip("/")
    api_key = str(Config.WACRM_API_KEY or "").strip()
    template = str(Config.WACRM_PAYMENT_TEMPLATE or "").strip()
    template_language = str(Config.WACRM_PAYMENT_LANGUAGE or "gu").strip()

    if not api_url or not api_key:
        raise WacrmError("WACRM payment sending is not configured", 503)
    if not template:
        raise WacrmError("WACRM payment template is not configured", 503)

    payload = {
        "to": _e164(destination),
        "type": "template",
        "template": {
            "name": template,
            "language": template_language,
            "params": [
                customer_name or "Customer",
                item_description or "Jewellery",
                total_bill,
                amount_paid_today,
                balance_remaining,
            ],
        },
    }

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=10.0)
        ) as client:
            response = await client.post(
                f"{api_url}/api/v1/messages",
                headers={"Authorization": f"Bearer {api_key}"},
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise WacrmError(f"Could not reach WACRM: {exc}", 502) from exc

    if response.status_code not in (200, 201):
        logging.warning(
            "WACRM payment send failed status=%s template=%s",
            response.status_code,
            template,
        )
        raise WacrmError(
            f"WACRM rejected the payment message (HTTP {response.status_code}).",
            502,
        )

    try:
        body = response.json() or {}
    except ValueError as exc:
        raise WacrmError("WACRM returned a non-JSON response", 502) from exc

    data = body.get("data") or {}
    whatsapp_message_id = data.get("whatsapp_message_id")
    if not whatsapp_message_id:
        raise WacrmError("WACRM did not return a WhatsApp message id", 502)

    return {
        "sent": True,
        "campaign": template,
        "message_id": whatsapp_message_id,
        "provider_ref": data.get("message_id"),
    }


async def send_invoice_event(
    *,
    invoice: dict,
    phone: str,
    message: str,
) -> dict:
    """Tell WACRM that an invoice was finalized.

    The customer already bought, so this is a thank-you, not marketing. It is
    sent as free-form text only when the customer's 24h WhatsApp window is
    open; otherwise WACRM records the event as skipped rather than inventing
    a template. Never raises: a CRM outage must not fail a finalised invoice.
    """
    try:
        api_url = str(Config.WACRM_API_URL or "").strip().rstrip("/")
        secret = str(getattr(Config, "WACRM_EVENT_SECRET", "") or "").strip()
        if not api_url or not secret:
            return {"sent": False, "reason": "wacrm_event_not_configured"}

        payload = {
            "event": "invoice_finalized",
            "invoice_number": str(invoice.get("invoice_number") or ""),
            "phone": _e164(phone),
            "contact_name": str(invoice.get("customer_name") or ""),
            "idempotency_key": f"invoice:{invoice.get('id')}",
            "message": message,
        }
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(8.0, connect=4.0)
        ) as client:
            response = await client.post(
                f"{api_url}/api/v1/events/invoice",
                headers={"x-erp-secret": secret},
                json=payload,
            )
        if response.status_code >= 400:
            logging.warning(
                "WACRM invoice event failed status=%s invoice=%s",
                response.status_code,
                invoice.get("invoice_number"),
            )
            return {"sent": False, "status": response.status_code}
        return {"sent": True, **(response.json() or {})}
    except Exception as exc:  # noqa: BLE001 - never break finalisation
        logging.warning("WACRM invoice event error: %s", exc)
        return {"sent": False, "reason": str(exc)}
