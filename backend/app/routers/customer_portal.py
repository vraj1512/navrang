"""
Customer Portal Router - Phase 18

Self-service order tracking for customers:
- Track order status without login
- View order details and progress
- Check payment history
- Delivery date tracking

PUBLIC ENDPOINTS (No authentication required):
- POST /api/customer-portal/track - Lookup order by number + phone
- GET  /api/customer-portal/order/:token - View order details with secure token

Security:
- Rate limited to prevent abuse
- Requires order number + customer phone for verification
- Generates secure temporary tokens for access
- No sensitive admin data exposed
"""

from fastapi import APIRouter, HTTPException, Request
from typing import Optional
from pydantic import BaseModel, Field
from app import database
from app.config import Config
from app.services import altcha_service, turnstile_service
from app.utils.rate_limiter import limiter
import hashlib
import hmac
import logging

router = APIRouter(tags=["Customer Portal"])


class TrackOrderRequest(BaseModel):
    """Request to track an order"""
    order_number: str = Field(..., min_length=1, max_length=50)
    customer_phone: str = Field(..., min_length=10, max_length=15)
    # Required only when Turnstile is configured (TURNSTILE_SECRET_KEY set).
    turnstile_token: Optional[str] = Field(None, max_length=2048)
    # Required only when ALTCHA is configured (ALTCHA_HMAC_SECRET set).
    # Base64 JSON {challenge, solution} produced by the ALTCHA widget.
    altcha_payload: Optional[str] = Field(None, max_length=8192)

    class Config:
        extra = "ignore"


def generate_order_token(order_id: str, phone: str) -> str:
    """
    Generate secure token for order access

    Token = hash(order_id + phone + secret)
    Valid for current session only
    """
    from app.config import Config
    secret = Config.JWT_SECRET_KEY
    if not secret:
        raise ValueError("JWT_SECRET_KEY not configured - cannot generate secure tokens")
    token_string = f"{order_id}:{phone}:{secret}"
    return hashlib.sha256(token_string.encode()).hexdigest()[:32]


def verify_order_token(order_id: str, phone: str, token: str) -> bool:
    """Verify order access token using constant-time comparison (prevents timing attacks)"""
    expected_token = generate_order_token(order_id, phone)
    return hmac.compare_digest(token, expected_token)


def clean_phone_for_match(phone: str) -> list:
    """
    Generate possible phone variations for matching

    Returns list of possible formats:
    - 9876543210 (10 digits)
    - 919876543210 (with country code)
    - +919876543210 (with +)
    """
    # Remove all non-digits
    digits = ''.join(filter(str.isdigit, phone))

    # If 12 digits and starts with 91, also try 10 digits
    variations = [digits]

    if len(digits) == 12 and digits.startswith('91'):
        variations.append(digits[2:])  # Remove 91
    elif len(digits) == 10:
        variations.append('91' + digits)  # Add 91
        variations.append('+91' + digits)  # Add +91

    return variations


@router.get("/customer-portal/config")
async def get_portal_config():
    """
    Public portal configuration (no secrets).

    turnstile_site_key is non-null only when Turnstile is fully configured
    (both site and secret keys set); the frontend renders the CAPTCHA widget
    only in that case. The secret key is never exposed.

    altcha_enabled is true when the self-hosted ALTCHA proof-of-work CAPTCHA
    is configured (ALTCHA_HMAC_SECRET set); the frontend then renders
    <altcha-widget> pointed at /customer-portal/altcha/challenge. ALTCHA takes
    precedence over Turnstile in the UI when both are ever configured.
    """
    site_key = Config.TURNSTILE_SITE_KEY if turnstile_service.is_enabled() else None
    return {
        "turnstile_site_key": site_key,
        "altcha_enabled": altcha_service.is_enabled(),
    }


@router.get("/customer-portal/altcha/challenge")
@limiter.limit("30/minute")
async def get_altcha_challenge(request: Request):
    """
    Issue a signed, expiring ALTCHA proof-of-work challenge (PUBLIC).

    Cheap to create (RNG + HMAC); the client pays the PBKDF2 search cost.
    404 when ALTCHA is not configured so the endpoint stays invisible.
    """
    if not altcha_service.is_enabled():
        raise HTTPException(status_code=404, detail="Not found")
    return altcha_service.create_challenge()


@router.post("/customer-portal/track")
@limiter.limit("10/minute")
async def track_order(
    request: Request,
    track_request: TrackOrderRequest
):
    """
    Track order by number and phone (PUBLIC - No auth)

    Returns order summary with secure token for full details.

    Abuse protection (audit #3):
    - Strict per-IP limit of 10/minute always applies.
    - When ALTCHA_HMAC_SECRET is configured, a valid single-use altcha_payload
      is required (self-hosted proof-of-work, fail closed).
    - When TURNSTILE_SECRET_KEY is configured, a valid turnstile_token is
      additionally required (fail closed on missing/invalid tokens).
    """
    # ALTCHA gate: fail closed when configured and the payload is missing,
    # invalid, expired, or replayed.
    if altcha_service.is_enabled():
        payload_ok = await altcha_service.verify_payload(track_request.altcha_payload)
        if not payload_ok:
            raise HTTPException(
                status_code=403,
                detail="Verification failed. Please complete the security check and try again."
            )

    # Turnstile gate: fail closed when configured and the token is
    # missing or fails Cloudflare siteverify.
    if turnstile_service.is_enabled():
        remote_ip = request.client.host if getattr(request, "client", None) else None
        token_ok = await turnstile_service.verify_turnstile(
            track_request.turnstile_token, remote_ip
        )
        if not token_ok:
            raise HTTPException(
                status_code=403,
                detail="Verification failed. Please complete the security check and try again."
            )

    try:
        # Clean phone numbers for flexible matching
        phone_variations = clean_phone_for_match(track_request.customer_phone)

        # Find order
        order = await database.db.orders.find_one({
            "order_number": track_request.order_number.upper(),
            "customer_phone": {"$in": phone_variations},
            "deleted_at": None
        })

        if not order:
            # Don't reveal if order exists or phone is wrong (security)
            raise HTTPException(
                status_code=404,
                detail="Order not found. Please check order number and phone number."
            )

        # Generate secure token
        token = generate_order_token(order["id"], track_request.customer_phone)

        # Return summary
        return {
            "success": True,
            "order_found": True,
            "order_summary": {
                "order_number": order["order_number"],
                "customer_name": order["customer_name"],
                "status": order["status"],
                "total_amount": order.get("grand_total", 0),
                "advance_paid": order.get("advance_amount", 0),
                "balance_remaining": order.get("balance_remaining", 0),
                "expected_delivery_date": order.get("expected_delivery_date"),
                "created_at": order.get("created_at")
            },
            "access_token": token,
            "message": "Order found! Use the access token to view full details."
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error tracking order: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to track order")


class OrderDetailsRequest(BaseModel):
    order_number: str
    token: str
    customer_phone: str

@router.post("/customer-portal/order")
async def get_order_details_secure(
    request: Request,
    details_request: OrderDetailsRequest
):
    """
    Get full order details securely (POST)
    """
    try:
        # Find order
        order = await database.db.orders.find_one({
            "order_number": details_request.order_number.upper(),
            "deleted_at": None
        })

        if not order:
            raise HTTPException(status_code=404, detail="Order not found")

        # Verify token
        if not verify_order_token(order["id"], details_request.customer_phone, details_request.token):
            logging.warning(f"Invalid token attempt for order {details_request.order_number} from phone {details_request.customer_phone}")
            raise HTTPException(status_code=403, detail="Invalid access token")

        # Get payment history
        payments = await database.db.order_payments.find({
            "order_id": order["id"]
        }).sort("payment_date", -1).to_list(None)

        # Get change history
        changes = await database.db.order_changes.find({
            "order_id": order["id"]
        }).sort("change_date", -1).to_list(None)

        # Prepare customer-safe order data (exclude sensitive fields)
        customer_order = {
            "order_number": order["order_number"],
            "customer_name": order["customer_name"],
            "status": order["status"],
            "booked_date": order.get("booked_date"),
            "expected_delivery_date": order.get("expected_delivery_date"),

            # Items (exclude karigar details)
            "items": [
                {
                    "description": item.get("description"),
                    "description_english": item.get("description_english"),
                    "purity": item.get("purity"),
                    "estimated_weight_grams": item.get("estimated_weight_grams"),
                    "item_status": item.get("item_status"),
                    "design_images": item.get("design_images", []),
                }
                for item in order.get("items", [])
            ],

            # Amounts
            "total_amount": order.get("grand_total", 0),
            "advance_amount": order.get("advance_amount", 0),
            "balance_remaining": order.get("balance_remaining", 0),
            "payment_percentage": order.get("payment_percentage", 0),

            # Delivery
            "delivery_address": order.get("delivery_address"),
            "special_instructions": order.get("special_instructions"),

            # Payments
            "payments": [
                {
                    "amount": p.get("amount", 0),
                    "payment_method": p.get("payment_method"),
                    "payment_date": p.get("payment_date"),
                    "receipt_number": p.get("receipt_number"),
                    "notes": p.get("notes")
                }
                for p in payments
            ],

            # Changes (simplified)
            "changes": [
                {
                    "change_type": c.get("change_type"),
                    "description": c.get("description"),
                    "change_date": c.get("change_date")
                }
                for c in changes
            ]
        }

        return {
            "success": True,
            "order": customer_order
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error fetching order details: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch order details")


@router.get("/customer-portal/status-info")
async def get_status_info():
    """
    Get status descriptions for customer understanding (PUBLIC)

    Explains what each order status means
    """
    return {
        "success": True,
        "statuses": [
            {
                "status": "booked",
                "label": "Booked",
                "description": "Your order has been confirmed. Production will start soon.",
                "icon": "📝"
            },
            {
                "status": "in_progress",
                "label": "In Progress",
                "description": "Your jewellery is being crafted by our skilled artisans.",
                "icon": "⚒️"
            },
            {
                "status": "ready",
                "label": "Ready",
                "description": "Your jewellery is complete and ready for delivery!",
                "icon": "✅"
            },
            {
                "status": "delivered",
                "label": "Delivered",
                "description": "Order delivered successfully. Thank you!",
                "icon": "🎉"
            },
            {
                "status": "on_hold",
                "label": "On Hold",
                "description": "Production paused as per your request.",
                "icon": "⏸️"
            },
            {
                "status": "cancelled",
                "label": "Cancelled",
                "description": "Order has been cancelled.",
                "icon": "❌"
            }
        ]
    }
