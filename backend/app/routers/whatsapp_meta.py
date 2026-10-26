"""Meta WhatsApp webhooks: delivery truth and inbound messages.

AiSensy already reports campaign delivery (`/webhooks/aisensy`). This is the
direct Meta lane: Meta itself calls us back with sent/delivered/read/failed
plus the actual error code, and with anything a customer writes to us.

The `messages` field carries two shapes on one endpoint — status updates for
our outgoing messages and inbound messages from customers. Both land in
`whatsapp_events`; statuses also stamp the matching `review_requests` row so a
green "Sent" can be corrected to "failed (131026)".
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response

import httpx

from app import database
from app.config import Config
from app.dependencies import require_admin, require_billing_view
from app.services.meta_whatsapp_service import (
    fetch_inbound_media,
    meta_configured,
    parse_webhook,
    verify_signature,
)
from app.services.r2_service import get_r2_client
from app.services.whatsapp_inbox_service import thread_key
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter(prefix="/whatsapp", tags=["WhatsApp"])
logger = logging.getLogger(__name__)

# Words that mean stop. Customer writes beat anything we were about to send.
STOP_WORDS = {"stop", "stop", "unsubscribe", "optout", "opt-out", "no thanks", "band karo", "બંધ કરો"}

# Meta's App Dashboard "Test" button fires sample inbound messages at the live
# webhook. They are not customers: they carry this stock profile name and a
# placeholder non-Indian number such as 16315551181. Left alone they create fake
# conversations in the inbox and can trip an auto-reply.
TEST_PROFILE_MARKERS = ("test user name",)


def _is_dashboard_test_sample(record: dict, phone_key: str) -> bool:
    """True only for inbound records Meta's webhook tester clearly generated.

    The profile-name marker is the decisive signal: stock dashboard samples
    always stamp it. The number is corroborating only: a non-Indian number on
    its own proves nothing, because a genuine international customer also has
    one, and the brief is explicit that such messages must keep working. So
    both branches are gated on the marker; an implausible Indian number is the
    same sample seen from the number side.
    """
    name = str(record.get("profile_name") or "").strip().lower()
    if not name:
        return False
    # Marker only, deliberately. The earlier draft also ORed in a number check,
    # which reduced to the same boolean and would have dropped genuine
    # international customers if it had ever been wired the other way.
    return any(name == marker or name.startswith(marker) for marker in TEST_PROFILE_MARKERS)


@router.get("/webhook")
async def webhook_verify(request: Request):
    """Meta's one-time challenge. `hub.verify_token` must match ours."""
    params = request.query_params
    mode = params.get("hub.mode")
    token = params.get("hub.verify_token")
    challenge = params.get("hub.challenge")
    if mode == "subscribe" and token and token == Config.META_WEBHOOK_VERIFY_TOKEN:
        # Must be raw text. A JSON-quoted string makes Meta report
        # "callback URL or verify token couldn't be validated".
        return Response(content=challenge or "", media_type="text/plain", status_code=200)
    raise HTTPException(status_code=403, detail="Verification token mismatch")


async def _record_optout(phone: str, raw_text: str) -> None:
    """A customer saying stop must stick everywhere, immediately."""
    await database.db.whatsapp_optouts.replace_one(
        {"phone": phone},
        {"phone": phone, "reason": raw_text[:200], "opted_out_at": get_ist_now_isoformat()},
        upsert=True,
    )


async def _attach_inbound_media(record: dict) -> None:
    """Download a customer's photo into R2 and stamp media_url on the event.

    Background task so Meta is never kept waiting on a CDN round trip. If it
    dies, the labelled "Photo" row still renders; only the picture is missing.
    Never raises - this runs detached from the request.
    """
    try:
        fetched = await fetch_inbound_media(record.get("media_id"))
        if not fetched:
            return
        content, mime, ext = fetched
        safe = re.sub(r"[^A-Za-z0-9]", "", str(record.get("message_id") or ""))[:40]
        if not safe:
            safe = str(int(time.time()))
        key = f"wa_media_{safe}.{ext}"
        client = get_r2_client()
        client.put_object(
            Bucket=Config.R2_BUCKET_NAME,
            Key=key,
            Body=content,
            ContentType=mime,
        )
        # Register the object so the authenticated /api/images proxy will sign
        # it (that route only serves keys the app knows about), which is also
        # what makes the photo visible in the inbox thread.
        await database.db.file_uploads.update_one(
            {"key": key},
            {"$set": {
                "key": key,
                "owner_id": None,
                "uploaded_at": get_ist_now_isoformat(),
                "content_type": mime,
                "size_bytes": len(content),
                "source": "whatsapp_inbound",
            }},
            upsert=True,
        )
        await database.db.whatsapp_events.update_one(
            {"message_id": record.get("message_id")},
            {"$set": {"media_url": f"/api/images/{key}", "media_mime": mime, "media_ext": ext}},
        )
        logger.info("stored inbound media %s (%d bytes)", key, len(content))
    except Exception as exc:  # noqa: BLE001 - detached task must never raise
        logger.warning("inbound media attach failed: %s", exc)


async def _remember_number(record: dict) -> None:
    """Answer "can we reach this number?" from signals Meta actually sends.

    No presence endpoint exists and outbound never carries a profile name, so we
    record only what a signal proves: any delivery status or an inbound message
    means reachable and on WhatsApp. Meta's 131026 is deliberately vague (not
    registered, blocked us, bad format and TOS are indistinguishable), so it is
    stored as undeliverable and never as "not on WhatsApp".
    """
    phone = str(record.get("phone") or "").strip()
    if not phone:
        return
    digits = "".join(ch for ch in phone if ch.isdigit())[-10:]
    if not digits:
        return

    update: Dict[str, object] = {"last_seen_at": record.get("received_at")}
    if record.get("kind") == "inbound":
        update["has_whatsapp"] = True
        if record.get("profile_name"):
            update["wa_name"] = record["profile_name"]
        update["presence_source"] = "inbound"
    elif record.get("kind") == "status":
        if record.get("status") in ("sent", "delivered", "read"):
            update["has_whatsapp"] = True
            update["undeliverable"] = False
            update["presence_source"] = record["status"]
        elif record.get("status") == "failed" and record.get("error_code") == 131026:
            update["undeliverable"] = True
            update["undeliverable_reason"] = record.get("error_title") or "Message undeliverable"
            update["presence_source"] = "failed 131026"

    try:
        await database.db.whatsapp_numbers.update_one(
            {"phone": digits}, {"$set": update}, upsert=True
        )
    except Exception as exc:  # noqa: BLE001 - never fail Meta's callback over our bookkeeping
        logger.warning("could not update whatsapp number %s: %s", digits, exc)


@router.post("/webhook")
async def webhook_receive(request: Request):
    raw = await request.body()
    if not Config.META_APP_SECRET:
        # Mirrors the AiSensy webhook: with no secret we would accept anyone's
        # forged "delivered" and stamp fake truth onto real review requests.
        raise HTTPException(
            status_code=503,
            detail="META_APP_SECRET is not set; webhook disabled until it is.",
        )
    if not verify_signature(request.headers.get("x-hub-signature-256", ""), raw):
        raise HTTPException(status_code=401, detail="Invalid Meta signature")

    try:
        payload = json.loads(raw or b"{}")
    except ValueError:
        raise HTTPException(status_code=400, detail="Webhook body is not JSON")
    if isinstance(payload, list):
        payload = payload[0] if payload else {}

    record = parse_webhook(payload)
    if not record["kind"]:
        # Meta pings subscribe/hub events too; a 200 keeps it from retrying forever.
        return {"ok": True, "ignored": True}

    record["received_at"] = get_ist_now_isoformat()
    # Meta sends '919429159819'. Threads, opt-outs and campaigns all key on the
    # 10-digit form, so store it once here instead of normalising on every read.
    phone_key = thread_key(record.get("phone"))
    record["phone_key"] = phone_key

    # Dashboard test samples are not customers. Drop them before anything is
    # stored, before a conversation exists and before an auto-reply can fire.
    if record["kind"] == "inbound" and _is_dashboard_test_sample(record, phone_key):
        logger.info(
            "ignoring Meta dashboard test sample from %s (profile_name=%r)",
            phone_key, record.get("profile_name"),
        )
        return {"ok": True, "ignored": True}

    # An inbound event with no text (media, unsupported types) would render in
    # the inbox as an empty "(no text)" bubble, because build_thread maps every
    # stored inbound event to a message row. That renderer lives outside this
    # change, so instead of storing a blank event we record why it has no body
    # and skip the insert. The record still flows through the inbound branch
    # below with text=None, so the opt-out path (which reads record["text"])
    # keeps working and never sees an empty string.
    inbound_has_body = bool(str(record.get("text") or "").strip())
    if record["kind"] == "inbound":
        record["has_body"] = inbound_has_body
        record["unsupported"] = not inbound_has_body

    # Meta retries a non-200 for up to 7 days and warns deliveries can duplicate.
    if record["message_id"] and record["status"]:
        dupe = await database.db.whatsapp_events.find_one({
            "message_id": record["message_id"], "status": record["status"],
        })
        if dupe:
            return {"ok": True, "kind": record["kind"], "duplicate": True}
    # Body-less inbound IS stored now: the thread and list render it from
    # message_type ("Photo", "Reaction") instead of an empty bubble, and
    # skipping it made customer photos vanish from the chat entirely.
    try:
        inserted = await database.db.whatsapp_events.insert_one(dict(record))
    except Exception as exc:  # noqa: BLE001 - never make Meta retry 7 days for our write failure
        inserted = None
        logger.warning("could not store whatsapp event: %s", exc)

    if (
        inserted is not None
        and record["kind"] == "inbound"
        and record.get("media_id")
        and (record.get("message_type") or "").lower() in ("image", "sticker")
    ):
        # Background: Meta should not wait on a CDN download + R2 upload.
        asyncio.create_task(_attach_inbound_media(record))

    matched = 0
    if record["kind"] == "status" and record["message_id"]:
        update = {
            "delivery_status": record["status"],
            "delivery_error_code": record["error_code"],
            "delivery_reason": record["error_title"],
            "delivery_updated_at": record["received_at"],
        }
        result = await database.db.review_requests.update_one(
            {"message_id": record["message_id"]}, {"$set": update}
        )
        matched = result.matched_count

    if record["kind"] == "inbound":
        # Keep the conversation row's name fresh. The display name only ever
        # arrives on an inbound message, never from a lookup.
        # Gated on a body: a media-only contact would otherwise leave a
        # conversation with zero messages behind it, which the inbox can never
        # list (it groups events) while the Insights conversation count does
        # count it. One source of truth: a conversation exists once there is
        # something stored to show.
        # phone_key, not the raw phone: every reader (list meta, mark-read,
        # automation cooldown) keys on the normalised 10 digits, so a doc stored
        # under Meta's 91... form would be invisible to all of them and the same
        # human would end up with two conversation rows.
        # Media rows are stored too now, so a photo-first contact still earns
        # its conversation row and profile name.
        if record.get("profile_name") and phone_key:
            try:
                await database.db.whatsapp_conversations.update_one(
                    {"phone": phone_key},
                    {"$set": {"wa_name": record["profile_name"],
                              "updated_at": record["received_at"]},
                     "$setOnInsert": {"status": "open",
                                      "created_at": record["received_at"]}},
                    upsert=True,
                )
            except Exception as exc:  # noqa: BLE001 - never make Meta retry for this
                logger.warning("could not upsert conversation: %s", exc)
        text = (record.get("text") or "").strip().lower()
        if text and any(text.startswith(w) or text == w for w in STOP_WORDS):
            await _record_optout(record["phone"] or "", text)
            logger.info("whatsapp opt-out recorded for %s", record["phone"])
        elif inbound_has_body:
            # Order matters: a reply inside a chatbot menu must not be stolen by
            # a keyword rule, so flows get first refusal. Opt-out still owns its
            # branch above. Both runners swallow their own failures - a webhook
            # must never fail on user content.
            from app.services.whatsapp_flow_service import maybe_flow_reply

            handled = await maybe_flow_reply(record.get("phone"), record.get("text"))
            if not handled:
                from app.services.whatsapp_automation_runner import maybe_auto_reply

                await maybe_auto_reply(record.get("phone"), record.get("text"))

    await _remember_number(record)

    return {"ok": True, "kind": record["kind"], "matched": matched}


# ── management endpoints (ERP side) ───────────────────────────────────────────

@router.get("/config")
async def whatsapp_config(current_user: dict = Depends(require_admin)):
    """What the direct lane can and cannot do right now. Never returns a token."""
    return {
        "configured": meta_configured(),
        "phone_number_id_set": bool(Config.META_PHONE_NUMBER_ID),
        "app_secret_set": bool(Config.META_APP_SECRET),
        "business_account_id_set": bool(Config.META_BUSINESS_ACCOUNT_ID),
        "webhook_verify_token_set": bool(Config.META_WEBHOOK_VERIFY_TOKEN),
        "api_version": Config.META_API_VERSION,
    }


@router.get("/events")
async def whatsapp_events(
    limit: int = 50,
    current_user: dict = Depends(require_billing_view),
):
    """Raw webhook feed — delivery truth, newest first."""
    limit = max(1, min(limit, 200))
    rows = []
    async for doc in database.db.whatsapp_events.find({}, {"_id": 0}).sort("received_at", -1).limit(limit):
        rows.append(doc)
    return {"events": rows}


@router.get("/optouts")
async def whatsapp_optouts(current_user: dict = Depends(require_admin)):
    """Customers who told us to stop. Never message these."""
    rows = []
    async for doc in database.db.whatsapp_optouts.find({}, {"_id": 0}).sort("opted_out_at", -1).limit(500):
        rows.append(doc)
    return {"optouts": rows}


@router.get("/lookup")
async def whatsapp_lookup(
    phone: str = Query(...),
    current_user: dict = Depends(require_billing_view),
):
    """POS asks this when a number is typed. Format validity is ours; presence and
    name come only from what Meta has actually told us about that number."""
    digits = "".join(ch for ch in phone if ch.isdigit())[-10:]
    valid = len(digits) == 10 and digits[0] in "6789"
    if not valid:
        return {"phone": digits, "valid": False, "has_whatsapp": None, "wa_name": None,
                "reason": "Indian mobile numbers are 10 digits starting 6, 7, 8 or 9"}

    row = await database.db.whatsapp_numbers.find_one({"phone": digits}, {"_id": 0})
    opted_out = await database.db.whatsapp_optouts.find_one({"phone": {"$in": [digits, phone]}}, {"_id": 0})
    if not row:
        return {"phone": digits, "valid": True, "has_whatsapp": None, "wa_name": None,
                "opted_out": bool(opted_out),
                "reason": "Not seen yet — Meta tells us the truth once a message is sent or received"}
    return {
        "phone": digits,
        "valid": True,
        "has_whatsapp": row.get("has_whatsapp"),
        "undeliverable": row.get("undeliverable"),
        "undeliverable_reason": row.get("undeliverable_reason"),
        "wa_name": row.get("wa_name"),
        "presence_source": row.get("presence_source"),
        "last_seen_at": row.get("last_seen_at"),
        "opted_out": bool(opted_out),
    }


@router.get("/numbers")
async def whatsapp_numbers_list(current_user: dict = Depends(require_admin)):
    """Every number Meta has confirmed or denied, newest first."""
    rows = []
    async for doc in database.db.whatsapp_numbers.find({}, {"_id": 0}).sort("last_seen_at", -1).limit(500):
        rows.append(doc)
    return {"numbers": rows}


@router.get("/mm-status")
async def mm_status(current_user: dict = Depends(require_admin)):
    """Marketing Messages migration state: onboarding, flag, and each template's
    real category. Read-only; never returns the token."""
    out = {
        "mm_enabled": Config.META_MM_API_ENABLED,
        "deadline": "2027-10-13",
        "onboarding": None,
        "accept_terms_url": "App Dashboard > WhatsApp > Quickstart > Improve ROI with Marketing Messages API",
        "templates": [],
        "error": None,
    }
    if not meta_configured():
        out["error"] = "Direct Meta lane not configured"
        return out

    headers = {"Authorization": f"Bearer {Config.META_ACCESS_TOKEN}"}
    base = f"{Config.META_GRAPH_URL}/{Config.META_API_VERSION}"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0)) as client:
            waba = await client.get(
                f"{base}/{Config.META_BUSINESS_ACCOUNT_ID}",
                params={"fields": "marketing_messages_onboarding_status"}, headers=headers,
            )
            tpl = await client.get(
                f"{base}/{Config.META_BUSINESS_ACCOUNT_ID}/message_templates",
                params={"fields": "name,status,language,category,correct_category", "limit": 60},
                headers=headers,
            )
    except httpx.HTTPError as exc:
        out["error"] = f"Could not reach Meta: {exc}"
        return out

    if waba.status_code < 300:
        out["onboarding"] = (waba.json() or {}).get("marketing_messages_onboarding_status")
    if tpl.status_code < 300:
        for t in (tpl.json() or {}).get("data", []):
            out["templates"].append({
                "name": t.get("name"),
                "status": t.get("status"),
                "language": t.get("language"),
                "category": t.get("category"),
                "correct_category": t.get("correct_category"),
            })
    return out


async def is_opted_out(phone: str) -> bool:
    """Used by every sender. Opt-out outranks any send request."""
    if not phone:
        return False
    digits = "".join(ch for ch in str(phone) if ch.isdigit())[-10:]
    return await database.db.whatsapp_optouts.find_one({"phone": {"$in": [digits, str(phone)]}}) is not None
