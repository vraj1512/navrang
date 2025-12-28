"""
📱 WhatsApp Web Management Router

Endpoints for managing WhatsApp Web connection:
- QR code generation
- Authentication status
- Manual message testing
- Connection management
"""

import logging
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
from app.services.whatsapp_web_client import whatsapp_web_client, send_whatsapp_web_message
from app.dependencies import require_role
from app.models.user import UserRole


router = APIRouter(prefix="/whatsapp-web", tags=["WhatsApp Web"])


class MessageRequest(BaseModel):
    """Request model for sending test message"""
    phone: str
    message: str


class ImageRequest(BaseModel):
    """Request model for sending image"""
    phone: str
    image_path: str
    caption: Optional[str] = ""


# ==================== ENDPOINTS ====================

@router.post("/initialize")
async def initialize_whatsapp_web(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Initialize WhatsApp Web client and get QR code for scanning.

    Steps:
    1. Call this endpoint
    2. Open returned QR code image
    3. Scan with your WhatsApp mobile app
    4. Wait for authentication
    """
    try:
        logging.info("🔄 Initializing WhatsApp Web client...")

        # Initialize driver
        if not whatsapp_web_client.initialize_driver():
            raise HTTPException(
                status_code=500,
                detail="Failed to initialize WhatsApp Web driver"
            )

        # Get QR code
        qr_code_base64 = whatsapp_web_client.get_qr_code()

        if not qr_code_base64:
            # Already authenticated or error
            is_auth = whatsapp_web_client.check_authentication()
            if is_auth:
                return {
                    "success": True,
                    "message": "Already authenticated!",
                    "is_authenticated": True,
                    "qr_code": None
                }
            else:
                raise HTTPException(
                    status_code=500,
                    detail="Failed to get QR code"
                )

        return {
            "success": True,
            "message": "QR code generated. Please scan with WhatsApp mobile app.",
            "qr_code": f"data:image/png;base64,{qr_code_base64}",
            "is_authenticated": False,
            "instructions": [
                "1. Open WhatsApp on your phone",
                "2. Tap Menu (⋮) → Linked devices",
                "3. Tap 'Link a device'",
                "4. Scan this QR code",
                "5. Wait for connection to establish"
            ]
        }

    except Exception as e:
        logging.error(f"❌ WhatsApp Web initialization error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/status")
async def get_whatsapp_web_status(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get current WhatsApp Web connection status.

    Returns:
    - is_authenticated: Whether WhatsApp is connected
    - driver_active: Whether Selenium driver is running
    - queue_length: Number of pending messages
    """
    try:
        # Check authentication
        is_auth = whatsapp_web_client.check_authentication()

        status = whatsapp_web_client.get_status()
        status["is_authenticated"] = is_auth

        return {
            "success": True,
            **status,
            "message": "✅ Connected and ready" if is_auth else "❌ Not connected. Please scan QR code."
        }

    except Exception as e:
        logging.error(f"❌ Status check error: {e}")
        return {
            "success": False,
            "error": str(e),
            "is_authenticated": False
        }


@router.post("/check-auth")
async def check_authentication(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Check if QR code has been scanned and authentication is complete.

    Call this repeatedly (every 2-3 seconds) after initializing
    to check if user has scanned the QR code.
    """
    try:
        is_auth = whatsapp_web_client.check_authentication()

        return {
            "success": True,
            "is_authenticated": is_auth,
            "message": "✅ Authentication successful!" if is_auth else "⏳ Waiting for QR code scan..."
        }

    except Exception as e:
        logging.error(f"❌ Auth check error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/send-test-message")
async def send_test_message(
    request: MessageRequest,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Send a test WhatsApp message.

    Use this to verify your WhatsApp Web connection is working.

    Example:
    {
        "phone": "+919876543210",
        "message": "Test message from Navrang Jewellers!"
    }
    """
    try:
        if not whatsapp_web_client.is_authenticated:
            raise HTTPException(
                status_code=401,
                detail="WhatsApp not authenticated. Please scan QR code first."
            )

        result = await send_whatsapp_web_message(request.phone, request.message)

        if result.get("success"):
            return {
                "success": True,
                "message": f"Test message sent to {request.phone}",
                **result
            }
        else:
            raise HTTPException(
                status_code=500,
                detail=result.get("error", "Failed to send message")
            )

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Send test message error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/send-image")
async def send_image(
    request: ImageRequest,
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Send an image via WhatsApp.

    Example:
    {
        "phone": "+919876543210",
        "image_path": "/path/to/image.jpg",
        "caption": "Your order receipt"
    }
    """
    try:
        if not whatsapp_web_client.is_authenticated:
            raise HTTPException(
                status_code=401,
                detail="WhatsApp not authenticated"
            )

        result = whatsapp_web_client.send_image(
            request.phone,
            request.image_path,
            request.caption or ""
        )

        if result.get("success"):
            return {
                "success": True,
                "message": f"Image sent to {request.phone}",
                **result
            }
        else:
            raise HTTPException(
                status_code=500,
                detail=result.get("error", "Failed to send image")
            )

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Send image error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/disconnect")
async def disconnect_whatsapp_web(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Disconnect WhatsApp Web and cleanup resources.

    Use this when you want to stop the WhatsApp Web session.
    You'll need to scan QR code again after disconnecting.
    """
    try:
        whatsapp_web_client.disconnect()

        return {
            "success": True,
            "message": "WhatsApp Web disconnected successfully"
        }

    except Exception as e:
        logging.error(f"❌ Disconnect error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/reconnect")
async def reconnect_whatsapp_web(
    _: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Reconnect to WhatsApp Web using saved session.

    If you've already authenticated before, this will try to
    reconnect without needing to scan QR code again.
    """
    try:
        # Try to reconnect with existing session
        whatsapp_web_client.initialize_driver()

        # Check if authenticated
        is_auth = whatsapp_web_client.check_authentication()

        if is_auth:
            return {
                "success": True,
                "message": "✅ Reconnected successfully!",
                "is_authenticated": True
            }
        else:
            # Session expired, need new QR code
            qr_code = whatsapp_web_client.get_qr_code()

            return {
                "success": False,
                "message": "Session expired. Please scan new QR code.",
                "is_authenticated": False,
                "qr_code": f"data:image/png;base64,{qr_code}" if qr_code else None
            }

    except Exception as e:
        logging.error(f"❌ Reconnect error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
