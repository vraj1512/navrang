"""Meta WhatsApp Cloud API — direct lane alongside AiSensy.

AiSensy stays the sender for approved campaign templates. This module covers
what AiSensy cannot do: delivery-truth webhooks, free-form service messages
inside the 24-hour customer service window, interactive buttons/lists, and
account analytics.

Docs: developers.facebook.com/docs/whatsapp/cloud-api (updated Aug 2026).

Everything is inert until META_ACCESS_TOKEN and META_PHONE_NUMBER_ID are set.
The payload builders are pure functions on purpose — they are asserted against
Meta's documented request shape in tests, so nothing here is a guess that only
fails on a live customer.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import time
from typing import Any, Dict, List, Optional

import httpx

from app.config import Config

logger = logging.getLogger(__name__)

# Meta: 1 message per 6 seconds per recipient, else error 131056.
PAIR_LIMIT_SECONDS = 6.0


def meta_configured() -> bool:
    """True only when both credential halves are present."""
    return bool(Config.META_ACCESS_TOKEN and Config.META_PHONE_NUMBER_ID)


def _not_configured() -> str:
    return (
        "Direct Meta lane is not configured. Set META_ACCESS_TOKEN (system-user "
        "token, not the 24-hour dashboard token) and META_PHONE_NUMBER_ID."
    )


def to_e164(phone: str) -> str:
    """+91 for 10 digits. Meta prepends our own country code when the plus is
    missing, which silently misroutes — so always emit a plus. A number that is
    already 12 digits already carries its country code, so never strip it."""
    digits = "".join(ch for ch in str(phone or "") if ch.isdigit())
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return f"+91{digits}"
    return f"+{digits}" if digits else ""


def base_payload(to: str, message_type: str) -> Dict[str, Any]:
    return {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": to_e164(to),
        "type": message_type,
    }


def text_payload(to: str, body: str, preview_url: bool = False) -> Dict[str, Any]:
    payload = base_payload(to, "text")
    payload["text"] = {"preview_url": preview_url, "body": body}
    return payload


def template_payload(to: str, name: str, language: str = "hi", parameters: Optional[List[str]] = None) -> Dict[str, Any]:
    payload = base_payload(to, "template")
    payload["template"] = {"name": name, "language": {"code": language}}
    if parameters:
        payload["template"]["components"] = [
            {"type": "body", "parameters": [{"type": "text", "text": str(p)} for p in parameters]}
        ]
    return payload


def cta_url_payload(to: str, body: str, button_text: str, url: str) -> Dict[str, Any]:
    """One button that opens a URL — no raw link in the body."""
    payload = base_payload(to, "interactive")
    payload["interactive"] = {
        "type": "cta_url",
        "body": {"text": body},
        "action": {
            "name": "cta_url",
            "display_text": button_text,
            "url": url,
        },
    }
    return payload


def reply_buttons_payload(to: str, body: str, buttons: List[Dict[str, str]]) -> Dict[str, Any]:
    """Up to 3 replies. Each: {"id": "...", "title": "..."}."""
    payload = base_payload(to, "interactive")
    payload["interactive"] = {
        "type": "button",
        "body": {"text": body},
        "action": {
            "type": "button",
            "buttons": [{"type": "reply", "id": b["id"], "title": b["title"]} for b in buttons[:3]],
        },
    }
    return payload


def list_payload(to: str, body: str, button_text: str, sections: List[Dict[str, Any]]) -> Dict[str, Any]:
    payload = base_payload(to, "interactive")
    payload["interactive"] = {
        "type": "list",
        "body": {"text": body},
        "action": {"button": button_text, "sections": sections},
    }
    return payload


def image_payload(to: str, link: str, caption: str = "") -> Dict[str, Any]:
    payload = base_payload(to, "image")
    payload["image"] = {"link": link}
    if caption:
        payload["image"]["caption"] = caption
    return payload


def document_payload(to: str, link: str, filename: str, caption: str = "") -> Dict[str, Any]:
    payload = base_payload(to, "document")
    payload["document"] = {"link": link, "filename": filename}
    if caption:
        payload["document"]["caption"] = caption
    return payload


def location_payload(to: str, latitude: float, longitude: float, name: str, address: str) -> Dict[str, Any]:
    payload = base_payload(to, "location")
    payload["location"] = {"latitude": latitude, "longitude": longitude, "name": name, "address": address}
    return payload


def flow_payload(to: str, body: str, flow_id: str, flow_data: Optional[dict] = None) -> Dict[str, Any]:
    payload = base_payload(to, "interactive")
    payload["interactive"] = {
        "type": "flow",
        "header": {"type": "text", "text": body[:60]},
        "body": {"text": body},
        "action": {"name": "flow", "flow_id": flow_id},
    }
    if flow_data:
        payload["interactive"]["action"]["flow_data"] = flow_data
    return payload


# ── send ──────────────────────────────────────────────────────────────────────

_send_lock = asyncio.Lock()
_last_send_at = 0.0


async def _pair_pace() -> float:
    """Meta's real rule: 1 message per 6 seconds per number."""
    global _last_send_at
    async with _send_lock:
        wait = PAIR_LIMIT_SECONDS - (time.monotonic() - _last_send_at)
        if wait > 0:
            await asyncio.sleep(wait)
        _last_send_at = time.monotonic()
        return max(0.0, wait)


async def send(
    payload: Dict[str, Any],
    tags: Optional[List[str]] = None,
    category: Optional[str] = None,
) -> Dict[str, Any]:
    """POST one message. Returns Meta's accept response, not delivery proof.

    Routing is per-template category, not a per-send flag: marketing templates go
    to /marketing_messages once the MM API terms are accepted, everything else
    stays on /messages. META_MM_API_ENABLED guards it because sending marketing
    there before acceptance is rejected with 131063.
    """
    if not meta_configured():
        raise ValueError(_not_configured())

    path = "messages"
    if category == "marketing" and Config.META_MM_API_ENABLED:
        path = "marketing_messages"

    body = dict(payload)
    if tags:
        body["tags"] = tags

    await _pair_pace()
    url = f"{Config.META_GRAPH_URL}/{Config.META_API_VERSION}/{Config.META_PHONE_NUMBER_ID}/{path}"
    headers = {
        "Authorization": f"Bearer {Config.META_ACCESS_TOKEN}",
        "Content-Type": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=10.0)) as client:
            response = await client.post(url, json=body, headers=headers)
    except httpx.HTTPError as exc:
        raise ValueError(f"Could not reach Meta: {exc}") from exc

    text = (response.text or "").strip()
    if not 200 <= response.status_code < 300:
        # Meta's body carries an error code; keep it, never the token.
        logger.warning("Meta send failed status=%s body=%s", response.status_code, text[:300])
        raise ValueError(f"Meta rejected the message (HTTP {response.status_code}): {text[:300]}")

    import json as _json
    try:
        data = _json.loads(text)
    except ValueError:
        data = {"raw": text}

    message_id = ((data.get("messages") or [{}])[0]).get("id")
    wa_id = ((data.get("contacts") or [{}])[0]).get("wa_id")
    return {"accepted": True, "message_id": message_id, "wa_id": wa_id, "raw": data}


# Media a customer sent: download from Meta's CDN (the opaque URL never
# receives our access token - tokens only ever go to graph.facebook.com) and
# hand back bytes plus a renderable extension.
MEDIA_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}


async def fetch_inbound_media(media_id: str) -> Optional[tuple]:
    """Return (bytes, mime_type, extension) for a Cloud API media id, or None."""
    if not meta_configured() or not media_id:
        return None
    lookup_url = f"{Config.META_GRAPH_URL}/{Config.META_API_VERSION}/{media_id}"
    headers = {"Authorization": f"Bearer {Config.META_ACCESS_TOKEN}"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0)) as client:
            meta = await client.get(lookup_url, headers=headers)
            if meta.status_code != 200:
                logger.warning("media lookup failed %s: %s", media_id, meta.status_code)
                return None
            media_url = (meta.json() or {}).get("url")
            mime = (meta.json() or {}).get("mime_type") or "image/jpeg"
            if not media_url:
                return None
            # The download URL is a Cloud API endpoint too: Meta requires the
            # same bearer token on this hop (401 otherwise, which is exactly how
            # every real photo silently failed before).
            blob = await client.get(media_url, headers=headers)
            if blob.status_code != 200 or not blob.content:
                logger.warning("media download failed %s: %s", media_id, blob.status_code)
                return None
        ext = MEDIA_EXTENSIONS.get(mime.split(";")[0].strip().lower())
        if ext is None:
            ext = (mime.split("/")[-1].split("+")[0] or "bin").lower()
        return blob.content, mime, ext
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        logger.warning("media fetch error for %s: %s", media_id, exc)
        return None


# ── webhook verification + parsing ────────────────────────────────────────────

def verify_signature(header_value: str, raw_body: bytes) -> bool:
    """X-Hub-Signature-256 = sha256=hex(hmac_sha256(app_secret, body))."""
    secret = Config.META_APP_SECRET
    if not secret:
        # Fail closed: without a secret no signature can be trusted. The
        # webhook route already 503s when META_APP_SECRET is unset; returning
        # True here would silently accept forged payloads for any other caller.
        return False
    if not header_value or not header_value.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header_value[len("sha256="):])


def parse_webhook(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Flatten Meta's entry/changes envelope into one small record.

    Handles both shapes Meta sends on the `messages` field: inbound messages
    and outbound status updates (sent/delivered/read/failed).
    """
    record: Dict[str, Any] = {
        "kind": None,
        "message_id": None,
        "status": None,
        "phone": None,
        "text": None,
        "message_type": None,
        "profile_name": None,
        "error_code": None,
        "error_title": None,
        "timestamp": None,
        "waba_id": None,
    }
    if payload.get("object") != "whatsapp_business_account":
        return record

    for entry in payload.get("entry") or []:
        record["waba_id"] = entry.get("id") or record["waba_id"]
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            metadata = value.get("metadata") or {}
            for contact in value.get("contacts") or []:
                record["phone"] = str(contact.get("wa_id") or record["phone"] or "")
                record["profile_name"] = (contact.get("profile") or {}).get("name") or record["profile_name"]

            for message in value.get("messages") or []:
                record["kind"] = "inbound"
                record["message_id"] = message.get("id")
                record["message_type"] = message.get("type")
                record["timestamp"] = message.get("timestamp")
                body = message.get(message.get("type") or "", {})
                if isinstance(body, dict):
                    # text=body for text; media types carry their caption here,
                    # and a captioned photo is real conversation content.
                    record["text"] = (
                        body.get("body") or body.get("caption")
                        or body.get("title") or body.get("name")
                    )
                    if not record["text"] and isinstance(body.get("media"), dict):
                        record["text"] = body["media"].get("caption")
                    # Media id for photos/stickers so the webhook can fetch the
                    # bytes in the background and show the actual picture.
                    if body.get("id"):
                        record["media_id"] = body["id"]
                record["phone"] = str(message.get("from") or record["phone"] or "")

            for status in value.get("statuses") or []:
                record["kind"] = "status"
                record["message_id"] = status.get("id")
                record["status"] = status.get("status")
                record["timestamp"] = status.get("timestamp")
                record["phone"] = str(status.get("recipient_id") or record["phone"] or "")
                errors = status.get("errors") or []
                if errors:
                    record["error_code"] = errors[0].get("code")
                    record["error_title"] = errors[0].get("title")
            if not record["kind"] and change.get("field") in (
                "message_template_status_update",
                "template_category_update",
                "message_template_quality_update",
            ):
                # Template lifecycle notices carry no phone; without this they
                # landed as "unhandled / No number / Unknown" noise rows.
                detail = change.get("value") or {}
                name = str(detail.get("message_template_name") or "")
                lang = str(detail.get("message_template_language") or "")
                event = str(detail.get("event") or "")
                reason = str(detail.get("reason") or "")
                record["kind"] = "template_status"
                record["message_type"] = "template_status"
                record["status"] = event or None
                label = " ".join(part for part in (name, lang) if part)
                record["text"] = (label + (": " if label else "") + event +
                                  (f" ({reason})" if reason else "")).strip()
            if not record["kind"] and metadata.get("phone_number_id"):
                record["kind"] = "unhandled"
    return record
