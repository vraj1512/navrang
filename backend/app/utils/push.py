"""
Web Push (VAPID) sender — self-hosted PWA push, no third party.

Design goals (live financial app):
  - Completely INERT until VAPID keys are configured. If keys are unset, or the
    `pywebpush` library is not installed, every call is a safe no-op.
  - Never raises into the caller. A push failure must never break the business
    write (invoice/approval/order) that triggered it — callers also wrap in
    try/except, and this module swallows everything.
  - Auto-prunes dead subscriptions (HTTP 404/410) so stale device tokens don't
    accumulate.
"""
import json
import logging

from starlette.concurrency import run_in_threadpool

from app import database
from app.config import Config

# HTTP statuses that mean "this subscription is gone — delete it".
_DEAD_STATUS = {404, 410}


def _push_enabled() -> bool:
    return bool(Config.VAPID_PUBLIC_KEY and Config.VAPID_PRIVATE_KEY)


def _send_one(subscription_info: dict, payload: str):
    """Blocking single send — runs in a threadpool. Imports pywebpush lazily so
    a missing library never crashes app startup."""
    from pywebpush import webpush  # lazy import
    webpush(
        subscription_info=subscription_info,
        data=payload,
        vapid_private_key=Config.VAPID_PRIVATE_KEY,
        vapid_claims={"sub": Config.VAPID_SUBJECT},
        timeout=10,
    )


async def send_web_push_to_user(user_id: str, title: str, body: str,
                                url: str = "/", tag: str = "") -> int:
    """
    Send a web-push notification to all of a user's subscribed devices.
    Returns the number of successful sends. Always safe to call — no-ops if push
    is not configured, never raises.
    """
    if not _push_enabled() or not user_id:
        return 0

    try:
        subs = await database.db.push_subscriptions.find(
            {"user_id": user_id}
        ).to_list(length=200)
    except Exception as e:
        logging.warning(f"push: failed to load subscriptions: {e}")
        return 0

    if not subs:
        return 0

    payload = json.dumps({"title": title, "body": body, "url": url, "tag": tag})
    sent = 0
    dead_endpoints = []

    for sub in subs:
        endpoint = sub.get("endpoint")
        keys = sub.get("keys") or {}
        if not endpoint or not keys:
            continue
        sub_info = {"endpoint": endpoint, "keys": keys}
        try:
            await run_in_threadpool(_send_one, sub_info, payload)
            sent += 1
        except Exception as e:
            # Detect dead-subscription HTTP codes from pywebpush's WebPushException.
            status = getattr(getattr(e, "response", None), "status_code", None)
            if status in _DEAD_STATUS:
                dead_endpoints.append(endpoint)
            else:
                logging.warning(f"push: send failed ({status}): {e}")

    if dead_endpoints:
        try:
            await database.db.push_subscriptions.delete_many(
                {"endpoint": {"$in": dead_endpoints}}
            )
            logging.info(f"push: pruned {len(dead_endpoints)} dead subscriptions")
        except Exception as e:
            logging.warning(f"push: prune failed: {e}")

    return sent
