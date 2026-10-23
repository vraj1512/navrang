"""AiSensy delivery reports.

AiSensy accepts a send with HTTP 200 and Meta only decides delivery later, so a
review ask that looks "sent" in the ERP can still be refused ("not delivered to
maintain healthy ecosystem engagement"). This endpoint takes AiSensy's delivery
callback and stamps the verdict on the ask that produced it.
"""

import hmac
import json
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

from app import database
from app.config import Config
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(prefix="/webhooks", tags=["AiSensy Webhook"])
logger = logging.getLogger(__name__)

# AiSensy's callback field names vary by version, so accept the shapes seen in
# practice instead of pinning one vendor schema.
_ID_KEYS = ("messageId", "message_id", "submitted_message_id", "id")
_STATUS_KEYS = ("status", "event", "delivery_status", "message_status")
_REASON_KEYS = ("reason", "error", "errorMessage", "error_message", "message")


def _first(payload: dict, keys) -> Optional[str]:
    for key in keys:
        value = payload.get(key)
        if value not in (None, ""):
            return str(value)
    return None


def _address(payload: dict) -> str:
    raw = _first(payload, ("destination", "phone", "wa_id", "recipient", "mobile")) or ""
    digits = "".join(ch for ch in raw if ch.isdigit())
    return digits[-10:]


def extract_report(payload: dict) -> dict:
    """Flatten whatever shape AiSensy posted into one small record."""
    report = {
        "message_id": _first(payload, _ID_KEYS),
        "status": (_first(payload, _STATUS_KEYS) or "").strip().lower() or None,
        "reason": _first(payload, _REASON_KEYS),
        "phone": _address(payload),
    }
    return report


def _authorised(request: Request) -> bool:
    secret = Config.AISENSY_WEBHOOK_SECRET
    if not secret:
        return False
    sent = request.headers.get("x-aisensy-secret", "") or request.query_params.get("secret", "")
    return hmac.compare_digest(sent, secret)


@router.post("/aisensy")
async def aisensy_delivery(request: Request):
    if not Config.AISENSY_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="AISENSY_WEBHOOK_SECRET is not set; webhook disabled.")
    if not _authorised(request):
        raise HTTPException(status_code=401, detail="Invalid AiSensy webhook secret")

    raw = await request.body()
    try:
        payload = json.loads(raw or b"{}")
    except ValueError:
        raise HTTPException(status_code=400, detail="Webhook body is not JSON")
    if isinstance(payload, list):
        payload = payload[0] if payload else {}

    report = extract_report(payload)
    if not report["message_id"] and not report["phone"]:
        raise HTTPException(status_code=400, detail="No message id or destination in webhook")

    query = {"message_id": report["message_id"]} if report["message_id"] else {"phone": report["phone"]}
    update = {
        "delivery_status": report["status"] or "unknown",
        "delivery_reason": report["reason"],
        "delivery_updated_at": get_ist_now_isoformat(),
    }
    result = await database.db.review_requests.update_one(query, {"$set": update})

    if not result.matched_count:
        # Not a review ask (payment link or order update). Logged, not an error:
        # the sender treats a non-200 as "retry forever".
        logger.info("AiSensy webhook for unknown message: %s", report)
    return {"ok": True, "matched": bool(result.matched_count), "status": update["delivery_status"]}
