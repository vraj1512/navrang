"""
OneSignal Push Notification Service

Sends push notifications to users via OneSignal API.
"""

import logging
import httpx
from typing import Optional
from collections import defaultdict
from threading import Lock
from datetime import datetime, timedelta

from ..config import Config


# ============================================================================
# RATE LIMITING: Prevent notification spam
# ============================================================================
# Track notifications sent per user tag combination
# Structure: {user_key: {"count": int, "window_start": datetime}}
_notification_rate_tracker = defaultdict(lambda: {"count": 0, "window_start": None})
_notification_lock = Lock()

# Rate limit configuration
MAX_NOTIFICATIONS_PER_HOUR_PER_USER = 10
NOTIFICATION_WINDOW_MINUTES = 60


def _check_notification_rate_limit(user_key: str) -> tuple[bool, str]:
    """
    Check if user has exceeded notification rate limit.

    Args:
        user_key: Unique identifier for the user/target (e.g., tag combination)

    Returns:
        (True, "") if within rate limit
        (False, error_message) if limit exceeded
    """
    now = datetime.now()
    user_data = _notification_rate_tracker[user_key]

    with _notification_lock:
        # Reset window if expired
        if user_data["window_start"] is None:
            user_data["window_start"] = now
            user_data["count"] = 0
        else:
            window_age = (now - user_data["window_start"]).total_seconds() / 60
            if window_age >= NOTIFICATION_WINDOW_MINUTES:
                # Window expired, reset
                user_data["window_start"] = now
                user_data["count"] = 0

        # Check limit
        if user_data["count"] >= MAX_NOTIFICATIONS_PER_HOUR_PER_USER:
            logging.warning(
                f"⚠️ Notification rate limit exceeded for {user_key}: "
                f"{user_data['count']}/{MAX_NOTIFICATIONS_PER_HOUR_PER_USER}"
            )
            return False, f"Rate limit exceeded: maximum {MAX_NOTIFICATIONS_PER_HOUR_PER_USER} notifications per hour"

        # Increment counter
        user_data["count"] += 1
        return True, ""


def get_notification_rate_limit_status(user_key: str) -> dict:
    """
    Get current rate limit status for a user.

    Returns:
        Dict with current usage and limits
    """
    user_data = _notification_rate_tracker[user_key]
    return {
        "user": user_key,
        "count": user_data["count"],
        "max": MAX_NOTIFICATIONS_PER_HOUR_PER_USER,
        "window_start": user_data["window_start"],
        "remaining": max(0, MAX_NOTIFICATIONS_PER_HOUR_PER_USER - user_data["count"])
    }


async def send_onesignal_notification(
    title: str,
    message: str,
    user_tags: Optional[dict] = None,
    data: Optional[dict] = None,
    skip_rate_limit: bool = False
) -> bool:
    """
    Send push notification via OneSignal REST API

    Args:
        title: Notification title
        message: Notification message body
        user_tags: Optional user tags for targeting (e.g., {"role": "admin"})
                  If None, sends to all subscribed users
        data: Optional additional data to include in notification
        skip_rate_limit: If True, bypass rate limit checks (use sparingly)

    Returns:
        bool: True if notification sent successfully, False otherwise

    Example:
        success = await send_onesignal_notification(
            title="Payment Reminder",
            message="Customer ABC has a payment due today",
            user_tags={"role": "admin"},
            data={"customer_id": "123", "amount": 5000}
        )
    """
    if not Config.ONESIGNAL_ENABLED:
        logging.warning("OneSignal not configured - notification not sent")
        return False

    # RATE LIMIT CHECK: Create user key from tags for tracking
    if not skip_rate_limit:
        if user_tags:
            # Sort tags for consistent key generation
            user_key = ":".join(f"{k}={v}" for k, v in sorted(user_tags.items()))
        else:
            user_key = "all_subscribed_users"

        within_limit, error_msg = _check_notification_rate_limit(user_key)
        if not within_limit:
            logging.warning(f"OneSignal notification blocked by rate limit for {user_key}: {error_msg}")
            return False

    try:
        # Build notification payload
        payload = {
            "app_id": Config.ONESIGNAL_APP_ID,
            "headings": {"en": title},
            "contents": {"en": message},
        }

        # Target specific users or all subscribers
        if user_tags:
            payload["filters"] = [
                {"field": "tag", "key": key, "relation": "=", "value": value}
                for key, value in user_tags.items()
            ]
        else:
            # Send to all subscribed users
            payload["included_segments"] = ["Subscribed Users"]

        # Add custom data if provided
        if data:
            payload["data"] = data

        # Send notification via OneSignal REST API
        async with httpx.AsyncClient() as client:
            response = await client.post(
                "https://onesignal.com/api/v1/notifications",
                json=payload,
                headers={
                    "Authorization": f"Basic {Config.ONESIGNAL_REST_API_KEY}",
                    "Content-Type": "application/json"
                },
                timeout=10.0
            )

            if response.status_code == 200:
                result = response.json()
                logging.info(f"✅ OneSignal notification sent: {title} (recipients: {result.get('recipients', 0)})")
                return True
            else:
                logging.error(f"❌ OneSignal API error ({response.status_code}): {response.text}")
                return False

    except Exception as e:
        logging.error(f"❌ Failed to send OneSignal notification: {e}")
        return False
