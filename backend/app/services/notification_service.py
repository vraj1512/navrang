"""
OneSignal Push Notification Service

Sends push notifications to users via OneSignal API.
"""

import logging
import httpx
from typing import Optional

from ..config import Config


async def send_onesignal_notification(
    title: str,
    message: str,
    user_tags: Optional[dict] = None,
    data: Optional[dict] = None
) -> bool:
    """
    Send push notification via OneSignal REST API

    Args:
        title: Notification title
        message: Notification message body
        user_tags: Optional user tags for targeting (e.g., {"role": "admin"})
                  If None, sends to all subscribed users
        data: Optional additional data to include in notification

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
