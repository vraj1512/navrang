"""
WhatsApp Notification Service - Phase 15

Sends automated WhatsApp notifications for:
- Order confirmations
- Payment confirmations
- Delivery reminders
- Payment reminders
- Order ready notifications

Supports multiple providers:
- Twilio WhatsApp API (Recommended for production)
- WhatsApp Business API
- Local testing mode (logs only)
"""

import os
import logging
from typing import Optional, Dict
from datetime import datetime, timedelta
from enum import Enum
from collections import defaultdict
from threading import Lock


class WhatsAppProvider(str, Enum):
    TWILIO = "twilio"
    WHATSAPP_BUSINESS = "whatsapp_business"
    META_API = "meta_api"  # Meta WhatsApp Business API (Cloud API)
    TEST_MODE = "test_mode"


class NotificationType(str, Enum):
    ORDER_CONFIRMATION = "order_confirmation"
    PAYMENT_RECEIVED = "payment_received"
    DELIVERY_REMINDER = "delivery_reminder"
    PAYMENT_REMINDER = "payment_reminder"
    ORDER_READY = "order_ready"
    STATUS_UPDATE = "status_update"


# ============================================================================
# RATE LIMITING: Prevent WhatsApp message spam
# ============================================================================
# Track messages sent per phone number within time windows
# Structure: {phone: {"minute": {"count": int, "window_start": datetime}, "hour": {...}}}
_whatsapp_rate_tracker = defaultdict(lambda: {
    "minute": {"count": 0, "window_start": None},
    "hour": {"count": 0, "window_start": None}
})
_rate_limit_lock = Lock()

# Rate limit configuration (conservative defaults)
MAX_MESSAGES_PER_MINUTE = 30
MAX_MESSAGES_PER_HOUR = 200


def _check_whatsapp_rate_limit(phone: str) -> tuple[bool, str]:
    """
    Check if phone number has exceeded WhatsApp rate limits.

    Args:
        phone: Cleaned phone number (E.164 format)

    Returns:
        (True, "") if within rate limit
        (False, error_message) if limit exceeded
    """
    now = datetime.now()
    phone_data = _whatsapp_rate_tracker[phone]

    with _rate_limit_lock:
        # Check per-minute limit
        minute_data = phone_data["minute"]
        if minute_data["window_start"] is None:
            minute_data["window_start"] = now
            minute_data["count"] = 0
        else:
            # Check if minute window expired (60 seconds)
            window_age_seconds = (now - minute_data["window_start"]).total_seconds()
            if window_age_seconds >= 60:
                minute_data["window_start"] = now
                minute_data["count"] = 0

        if minute_data["count"] >= MAX_MESSAGES_PER_MINUTE:
            logging.warning(
                f"⚠️ WhatsApp rate limit (per-minute) exceeded for {phone}: "
                f"{minute_data['count']}/{MAX_MESSAGES_PER_MINUTE}"
            )
            return False, f"Rate limit exceeded: maximum {MAX_MESSAGES_PER_MINUTE} messages per minute"

        # Check per-hour limit
        hour_data = phone_data["hour"]
        if hour_data["window_start"] is None:
            hour_data["window_start"] = now
            hour_data["count"] = 0
        else:
            # Check if hour window expired (3600 seconds)
            window_age_seconds = (now - hour_data["window_start"]).total_seconds()
            if window_age_seconds >= 3600:
                hour_data["window_start"] = now
                hour_data["count"] = 0

        if hour_data["count"] >= MAX_MESSAGES_PER_HOUR:
            logging.warning(
                f"⚠️ WhatsApp rate limit (per-hour) exceeded for {phone}: "
                f"{hour_data['count']}/{MAX_MESSAGES_PER_HOUR}"
            )
            return False, f"Rate limit exceeded: maximum {MAX_MESSAGES_PER_HOUR} messages per hour"

        # Within limits - increment both counters
        minute_data["count"] += 1
        hour_data["count"] += 1
        return True, ""


def get_whatsapp_rate_limit_status(phone: str) -> dict:
    """
    Get current rate limit status for a phone number.

    Returns:
        Dict with current usage and limits
    """
    phone_data = _whatsapp_rate_tracker[phone]
    return {
        "phone": phone,
        "minute": {
            "count": phone_data["minute"]["count"],
            "max": MAX_MESSAGES_PER_MINUTE,
            "remaining": max(0, MAX_MESSAGES_PER_MINUTE - phone_data["minute"]["count"])
        },
        "hour": {
            "count": phone_data["hour"]["count"],
            "max": MAX_MESSAGES_PER_HOUR,
            "remaining": max(0, MAX_MESSAGES_PER_HOUR - phone_data["hour"]["count"])
        }
    }


class WhatsAppConfig:
    """WhatsApp notification configuration"""

    # Provider selection
    PROVIDER = os.getenv("WHATSAPP_PROVIDER", WhatsAppProvider.TEST_MODE)

    # Twilio Configuration
    TWILIO_ACCOUNT_SID = os.getenv("TWILIO_ACCOUNT_SID")
    TWILIO_AUTH_TOKEN = os.getenv("TWILIO_AUTH_TOKEN")
    TWILIO_WHATSAPP_NUMBER = os.getenv("TWILIO_WHATSAPP_NUMBER", "whatsapp:+14155238886")

    # WhatsApp Business API
    WHATSAPP_BUSINESS_PHONE_ID = os.getenv("WHATSAPP_BUSINESS_PHONE_ID")
    WHATSAPP_BUSINESS_TOKEN = os.getenv("WHATSAPP_BUSINESS_TOKEN")

    # Notification settings
    ENABLE_NOTIFICATIONS = os.getenv("ENABLE_WHATSAPP_NOTIFICATIONS", "true").lower() == "true"
    BUSINESS_NAME = os.getenv("BUSINESS_NAME", "Navrang Jewellers")
    BUSINESS_PHONE = os.getenv("BUSINESS_PHONE", "+91-XXXXXXXXXX")
    BUSINESS_ADDRESS = os.getenv("BUSINESS_ADDRESS", "Choksi Bazar, Junagadh")

    # Reminder timings
    DELIVERY_REMINDER_DAYS_BEFORE = int(os.getenv("DELIVERY_REMINDER_DAYS_BEFORE", "1"))
    PAYMENT_REMINDER_DAYS_AFTER = int(os.getenv("PAYMENT_REMINDER_DAYS_AFTER", "3"))

    @classmethod
    def is_twilio_configured(cls) -> bool:
        return bool(cls.TWILIO_ACCOUNT_SID and cls.TWILIO_AUTH_TOKEN)

    @classmethod
    def is_whatsapp_business_configured(cls) -> bool:
        return bool(cls.WHATSAPP_BUSINESS_PHONE_ID and cls.WHATSAPP_BUSINESS_TOKEN)


async def _send_via_twilio(phone: str, message: str, notification_type: NotificationType) -> Dict:
    """Send WhatsApp message via Twilio API"""
    try:
        from twilio.rest import Client

        client = Client(
            WhatsAppConfig.TWILIO_ACCOUNT_SID,
            WhatsAppConfig.TWILIO_AUTH_TOKEN
        )

        # Ensure phone has country code
        if not phone.startswith('+'):
            phone = f'+91{phone}'

        whatsapp_message = client.messages.create(
            from_=WhatsAppConfig.TWILIO_WHATSAPP_NUMBER,
            body=message,
            to=f'whatsapp:{phone}'
        )

        logging.info(f"✅ WhatsApp sent via Twilio: {whatsapp_message.sid} to {phone}")

        return {
            "success": True,
            "message_sid": whatsapp_message.sid,
            "provider": "twilio",
            "sent_at": datetime.now().isoformat(),
            "to": phone,
            "type": notification_type
        }

    except Exception as e:
        logging.error(f"❌ Twilio WhatsApp error: {e}")
        return {
            "success": False,
            "error": str(e),
            "provider": "twilio"
        }


async def _send_via_whatsapp_business(phone: str, message: str, notification_type: NotificationType) -> Dict:
    """Send WhatsApp message via WhatsApp Business API"""
    try:
        import httpx

        url = f"https://graph.facebook.com/v18.0/{WhatsAppConfig.WHATSAPP_BUSINESS_PHONE_ID}/messages"

        headers = {
            "Authorization": f"Bearer {WhatsAppConfig.WHATSAPP_BUSINESS_TOKEN}",
            "Content-Type": "application/json"
        }

        # Ensure phone has country code
        if not phone.startswith('+'):
            phone = f'91{phone}'
        else:
            phone = phone.replace('+', '')

        payload = {
            "messaging_product": "whatsapp",
            "to": phone,
            "type": "text",
            "text": {
                "body": message
            }
        }

        async with httpx.AsyncClient() as client:
            response = await client.post(url, headers=headers, json=payload)
            response.raise_for_status()
            result = response.json()

        logging.info(f"✅ WhatsApp sent via Business API to {phone}")

        # CRITICAL FIX: Safely extract message ID with proper validation
        messages = result.get("messages", [])
        message_id = messages[0].get("id") if messages and len(messages) > 0 else None
        
        return {
            "success": True,
            "message_id": message_id,
            "provider": "whatsapp_business",
            "sent_at": datetime.now().isoformat(),
            "to": phone,
            "type": notification_type
        }

    except Exception as e:
        logging.error(f"❌ WhatsApp Business API error: {e}")
        return {
            "success": False,
            "error": str(e),
            "provider": "whatsapp_business"
        }


def _send_test_mode(phone: str, message: str, notification_type: NotificationType) -> Dict:
    """Test mode - just log the message"""
    logging.info(f"""
    ════════════════════════════════════════
    📱 WhatsApp Message (TEST MODE)
    ════════════════════════════════════════
    To: {phone}
    Type: {notification_type}

    Message:
    {message}
    ════════════════════════════════════════
    """)

    return {
        "success": True,
        "message_id": f"test_{datetime.now().timestamp()}",
        "provider": "test_mode",
        "sent_at": datetime.now().isoformat(),
        "to": phone,
        "type": notification_type
    }


def clean_phone_number(phone: str) -> str:
    """Clean phone number (remove spaces, dashes, etc.)"""
    return ''.join(filter(str.isdigit, phone))


def validate_phone_number(phone: str) -> tuple[bool, str]:
    """
    Validate phone number for E.164 format and security.
    
    SECURITY FIX #15: Stricter validation to prevent number corruption
    
    Returns:
        (is_valid, error_message or cleaned_number)
    """
    if not phone:
        return False, "Phone number is required"
    
    cleaned = clean_phone_number(phone)
    
    if len(cleaned) < 10:
        return False, "Phone number too short (minimum 10 digits)"
    
    if len(cleaned) > 15:
        return False, "Phone number too long (maximum 15 digits for E.164)"
    
    premium_prefixes = ['190', '191', '192', '193', '194', '195', '1900', '1800', '800', '900']
    for prefix in premium_prefixes:
        if cleaned.startswith(prefix) or cleaned.startswith('91' + prefix):
            return False, f"Premium rate numbers not allowed: {prefix}"
    
    if len(cleaned) == 10:
        if not cleaned.startswith(('6', '7', '8', '9')):
            return False, "Invalid Indian mobile number (must start with 6-9)"
        cleaned = '91' + cleaned
    elif len(cleaned) == 11 and cleaned.startswith('0'):
        mobile_part = cleaned[1:]
        if not mobile_part.startswith(('6', '7', '8', '9')):
            return False, "Invalid Indian mobile number"
        cleaned = '91' + mobile_part
    elif len(cleaned) == 12 and cleaned.startswith('91'):
        if not cleaned[2:3] in '6789':
            return False, "Invalid Indian mobile number"
    elif len(cleaned) == 13 and cleaned.startswith('091'):
        mobile_part = cleaned[3:]
        if not mobile_part.startswith(('6', '7', '8', '9')):
            return False, "Invalid Indian mobile number"
        cleaned = '91' + mobile_part
    else:
        if not (len(cleaned) >= 10 and len(cleaned) <= 15):
            return False, "Invalid phone number format"
    
    return True, cleaned


async def send_whatsapp_message(
    phone: str,
    message: str,
    notification_type: NotificationType = NotificationType.ORDER_CONFIRMATION,
    skip_rate_limit: bool = False
) -> Dict:
    """
    Send WhatsApp message using configured provider.

    Args:
        phone: Customer phone number (with country code)
        message: Message text
        notification_type: Type of notification
        skip_rate_limit: If True, bypass rate limit checks (use sparingly for critical messages)

    Returns:
        {
            "success": True/False,
            "message_sid": "SM...",
            "provider": "twilio",
            "sent_at": "2025-01-15T10:30:00"
        }
    """
    if not WhatsAppConfig.ENABLE_NOTIFICATIONS:
        logging.info(f"WhatsApp notifications disabled. Would have sent: {message[:50]}...")
        return {
            "success": False,
            "error": "Notifications disabled",
            "provider": "none"
        }

    is_valid, result = validate_phone_number(phone)
    if not is_valid:
        logging.warning(f"Invalid phone number rejected: {phone} - {result}")
        return {
            "success": False,
            "error": f"Invalid phone number: {result}",
            "provider": "validation"
        }

    phone_cleaned = result

    # RATE LIMIT CHECK: Prevent message spam per phone number
    if not skip_rate_limit:
        within_limit, error_msg = _check_whatsapp_rate_limit(phone_cleaned)
        if not within_limit:
            logging.warning(f"Rate limit blocked message to {phone_cleaned}: {error_msg}")
            return {
                "success": False,
                "error": error_msg,
                "provider": "rate_limited",
                "rate_limit_status": get_whatsapp_rate_limit_status(phone_cleaned)
            }

    provider = WhatsAppConfig.PROVIDER

    if provider == WhatsAppProvider.TWILIO and WhatsAppConfig.is_twilio_configured():
        return await _send_via_twilio(phone_cleaned, message, notification_type)
    elif provider == WhatsAppProvider.WHATSAPP_BUSINESS and WhatsAppConfig.is_whatsapp_business_configured():
        return await _send_via_whatsapp_business(phone_cleaned, message, notification_type)
    elif provider == WhatsAppProvider.META_API and WhatsAppConfig.is_whatsapp_business_configured():
        return await _send_via_whatsapp_business(phone_cleaned, message, notification_type)
    else:
        return _send_test_mode(phone_cleaned, message, notification_type)


# ========== MESSAGE TEMPLATES ==========

def format_order_confirmation_message(order: dict) -> str:
    """Format order confirmation WhatsApp message"""
    customer_name = order.get("customer_name", "")
    order_number = order.get("order_number", "N/A")
    total_amount = order.get("grand_total", 0)
    items_count = len(order.get("items", []))
    delivery_date = order.get("expected_delivery_date", "").split('T')[0] if order.get("expected_delivery_date") else "TBD"

    # Format items
    items_text = ""
    for idx, item in enumerate(order.get("items", [])[:3], 1):
        items_text += f"\n{idx}. {item.get('item_type', 'Item').title()} - {item.get('purity', '22K')} ({item.get('estimated_weight_grams', 0)}g)"

    if len(order.get("items", [])) > 3:
        items_text += f"\n... and {len(order['items']) - 3} more items"

    message = f"""🎉 *Order Confirmed!*

नमस्ते {customer_name},

Your order has been confirmed at {WhatsAppConfig.BUSINESS_NAME}.

📋 *Order Details:*
Order No: {order_number}
Items: {items_count}
{items_text}

💰 *Amount:*
Total: ₹{total_amount:,.2f}
Paid: ₹{order.get('total_paid', 0):,.2f}
Balance: ₹{order.get('balance_remaining', 0):,.2f}

📅 *Expected Delivery:*
{delivery_date}

Thank you for choosing {WhatsAppConfig.BUSINESS_NAME}! We will keep you updated on your order progress.

📞 Contact: {WhatsAppConfig.BUSINESS_PHONE}
📍 {WhatsAppConfig.BUSINESS_ADDRESS}"""

    return message


def format_payment_confirmation_message(payment: dict, order: dict) -> str:
    """Format payment confirmation WhatsApp message"""
    customer_name = order.get("customer_name", "")
    receipt_number = payment.get("receipt_number", "N/A")
    amount = payment.get("amount", 0)
    payment_method = payment.get("payment_method", "cash").upper()
    balance = payment.get("balance_after", 0)

    message = f"""✅ *Payment Received!*

नमस्ते {customer_name},

We have received your payment.

🧾 *Receipt Details:*
Receipt No: {receipt_number}
Amount Paid: ₹{amount:,.2f}
Payment Mode: {payment_method}

💰 *Order Balance:*
Remaining: ₹{balance:,.2f}

Order No: {order.get('order_number', 'N/A')}

Thank you for your payment!

📞 {WhatsAppConfig.BUSINESS_NAME}
{WhatsAppConfig.BUSINESS_PHONE}"""

    return message


def format_delivery_reminder_message(order: dict) -> str:
    """Format delivery reminder WhatsApp message"""
    customer_name = order.get("customer_name", "")
    order_number = order.get("order_number", "N/A")
    delivery_date = order.get("expected_delivery_date", "").split('T')[0]
    balance = order.get("balance_remaining", 0)

    message = f"""🔔 *Delivery Reminder*

नमस्ते {customer_name},

Your order is ready for delivery tomorrow!

📋 Order No: {order_number}
📅 Delivery Date: {delivery_date}
💰 Balance: ₹{balance:,.2f}

{"⚠️ Please complete payment before pickup." if balance > 0 else "✅ Payment complete. Ready for pickup!"}

📞 Contact us: {WhatsAppConfig.BUSINESS_PHONE}
📍 {WhatsAppConfig.BUSINESS_ADDRESS}

See you soon!
{WhatsAppConfig.BUSINESS_NAME}"""

    return message


def format_payment_reminder_message(order: dict) -> str:
    """Format payment reminder WhatsApp message"""
    customer_name = order.get("customer_name", "")
    order_number = order.get("order_number", "N/A")
    balance = order.get("balance_remaining", 0)
    total = order.get("grand_total", 0)
    paid_percent = (order.get("total_paid", 0) / total * 100) if total > 0 else 0

    message = f"""💰 *Payment Reminder*

नमस्ते {customer_name},

Gentle reminder about pending payment for your order.

📋 Order No: {order_number}
💵 Total Amount: ₹{total:,.2f}
✅ Paid: ₹{order.get('total_paid', 0):,.2f} ({paid_percent:.0f}%)
⏳ Balance: ₹{balance:,.2f}

Please complete the payment at your earliest convenience.

Payment Methods:
• Cash
• Card
• UPI
• Bank Transfer

📞 Contact: {WhatsAppConfig.BUSINESS_PHONE}
📍 {WhatsAppConfig.BUSINESS_ADDRESS}

Thank you!
{WhatsAppConfig.BUSINESS_NAME}"""

    return message


def format_order_ready_message(order: dict) -> str:
    """Format order ready notification"""
    customer_name = order.get("customer_name", "")
    order_number = order.get("order_number", "N/A")
    balance = order.get("balance_remaining", 0)

    message = f"""✨ *Your Order is Ready!*

नमस्ते {customer_name},

Great news! Your order is ready for pickup.

📋 Order No: {order_number}
✅ Status: Ready for Delivery
💰 Balance: ₹{balance:,.2f}

{"⚠️ Please complete payment before pickup." if balance > 0 else "✅ Payment complete. Ready for pickup!"}

Please visit us at your convenience to collect your order.

📍 {WhatsAppConfig.BUSINESS_ADDRESS}
📞 {WhatsAppConfig.BUSINESS_PHONE}

We look forward to seeing you!
{WhatsAppConfig.BUSINESS_NAME}"""

    return message


def format_status_update_message(order: dict, old_status: str, new_status: str) -> str:
    """Format order status update message"""
    customer_name = order.get("customer_name", "")
    order_number = order.get("order_number", "N/A")

    status_display = {
        "booked": "Booked",
        "in_progress": "In Production",
        "ready": "Ready for Delivery",
        "delivered": "Delivered",
        "on_hold": "On Hold",
        "cancelled": "Cancelled"
    }

    message = f"""🔄 *Order Status Update*

नमस्ते {customer_name},

Your order status has been updated.

📋 Order No: {order_number}
📊 Status: {status_display.get(new_status, new_status.title())}

We will keep you updated on further progress.

📞 {WhatsAppConfig.BUSINESS_PHONE}

{WhatsAppConfig.BUSINESS_NAME}"""

    return message


# ============================================================================
# SECURITY FIX #5: WEBHOOK SIGNATURE VERIFICATION
# ============================================================================

def verify_webhook_signature(
    payload: bytes,
    signature: str,
    secret: str,
    provider: str = "meta"
) -> bool:
    """
    Verify webhook signature to prevent spoofed messages.
    
    SECURITY FIX #5: Always verify incoming webhook requests to prevent
    attackers from injecting fake "Payment Received" or order update messages.
    
    Args:
        payload: Raw request body bytes
        signature: X-Hub-Signature-256 header value (or equivalent)
        secret: Webhook secret/app secret from provider
        provider: "meta" for WhatsApp Business API, "twilio" for Twilio
        
    Returns:
        True if signature is valid, False otherwise
        
    Example:
        @router.post("/webhooks/whatsapp")
        async def whatsapp_webhook(request: Request):
            body = await request.body()
            signature = request.headers.get("X-Hub-Signature-256", "")
            
            if not verify_webhook_signature(body, signature, WEBHOOK_SECRET):
                raise HTTPException(status_code=401, detail="Invalid signature")
            
            # Process webhook safely...
    """
    import hmac
    import hashlib
    
    if not signature or not secret:
        logging.warning("Webhook verification failed: Missing signature or secret")
        return False
    
    try:
        if provider == "meta":
            # Meta/WhatsApp Business API uses sha256
            # Signature format: "sha256=abc123..."
            if signature.startswith("sha256="):
                signature = signature[7:]
            
            expected_signature = hmac.new(
                secret.encode('utf-8'),
                payload,
                hashlib.sha256
            ).hexdigest()
            
            return hmac.compare_digest(signature, expected_signature)
        
        elif provider == "twilio":
            # Twilio uses a different format
            # See: https://www.twilio.com/docs/usage/webhooks/webhooks-security
            from urllib.parse import urlencode
            
            expected_signature = hmac.new(
                secret.encode('utf-8'),
                payload,
                hashlib.sha1
            ).digest()
            
            import base64
            expected_b64 = base64.b64encode(expected_signature).decode()
            
            return hmac.compare_digest(signature, expected_b64)
        
        else:
            logging.error(f"Unknown webhook provider: {provider}")
            return False
            
    except Exception as e:
        logging.error(f"Webhook signature verification error: {e}")
        return False


def get_webhook_secret() -> str:
    """Get webhook verification secret from environment."""
    secret = os.getenv("WHATSAPP_WEBHOOK_SECRET", "")
    if not secret:
        logging.warning("WHATSAPP_WEBHOOK_SECRET not configured - webhooks will fail verification")
    return secret


# Export singleton config
whatsapp_config = WhatsAppConfig()
