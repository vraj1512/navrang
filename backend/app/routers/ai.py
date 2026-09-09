"""
AI Router - Voice & Vision Endpoints

Endpoints for:
- Voice order entry (Whisper / Google Speech-to-Text)
- Order form scanning (GPT-4 Vision / Gemini Vision)
- Jewelry detection from photos
"""

import logging
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends
from typing import Optional

from app.services.ai_voice_service import (
    transcribe_audio,
    extract_order_data_from_voice
)
from app.services.ai_vision_service import (
    scan_order_form,
    detect_jewelry_type
)
from app.config.ai_config import ai_config
from app.dependencies import require_role
from app.models.user import UserRole
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)



router = APIRouter(prefix="/ai", tags=["AI Services"])


# ==================== CONFIGURATION ====================

@limiter.limit("60/minute")

@router.get("/config")
async def get_ai_config(
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get current AI configuration and provider status.

    Returns active providers and configuration.
    """
    return {
        "voice_provider": ai_config.get_active_voice_provider(),
        "vision_provider": ai_config.get_active_vision_provider(),
        "openai_configured": ai_config.is_openai_configured(),
        "google_configured": ai_config.is_google_configured(),
        "supported_languages": list(ai_config.SUPPORTED_LANGUAGES.keys()),
        "max_audio_size_mb": ai_config.MAX_AUDIO_SIZE_MB,
        "max_image_size_mb": ai_config.MAX_IMAGE_SIZE_MB
    }


# ==================== VOICE TRANSCRIPTION ====================

@limiter.limit("60/minute")

@router.post("/voice/transcribe")
async def transcribe_voice(
    audio: UploadFile = File(..., description="Audio file (mp3, wav, m4a, webm, ogg)"),
    language: str = Form("gujarati", description="Language: gujarati, hindi, or english"),
    provider: Optional[str] = Form(None, description="Force provider: openai or google"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Transcribe audio to text using OpenAI Whisper or Google Speech-to-Text.

    **Phase 13: Voice Order Entry**

    Supports:
    - Gujarati (ગુજરાતી)
    - Hindi (हिन्दी)
    - English

    Returns transcription with metadata.
    """
    try:
        result = await transcribe_audio(audio, language, provider)
        return result
    except HTTPException as e:
        raise e
    except Exception as e:
        logging.error(f"❌ Transcription error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Transcription failed: {str(e)}")


@limiter.limit("60/minute")


@router.post("/voice/extract-order")
async def extract_order_from_voice(
    audio: UploadFile = File(..., description="Audio file with order details"),
    language: str = Form("gujarati", description="Language: gujarati, hindi, or english"),
    provider: Optional[str] = Form(None, description="Force provider: openai or google"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    **🎙️ PHASE 13: Full Voice Order Entry**

    Transcribe audio AND extract structured order data in one step.

    Example voice input (Gujarati):
    "રાકેશભાઈ પટેલ માટે 22K ના 50 ગ્રામ મંગળસૂત્ર બનાવવાનું છે.
    ફોન નંબર 98765 43210. 15 જાન્યુઆરી સુધીમાં તૈયાર કરવાનું."

    Returns:
    {
      "transcription": "...",
      "extracted_data": {
        "customer_name": "Rakesh Patel",
        "customer_phone": "9876543210",
        "items": [{...}],
        "delivery_date": "2025-01-15",
        ...
      }
    }
    """
    try:
        # Step 1: Transcribe audio
        transcription_result = await transcribe_audio(audio, language, provider)

        # Step 2: Extract structured data from transcription
        extracted_data = await extract_order_data_from_voice(
            transcription_result["transcription"],
            language
        )

        return {
            "success": True,
            "transcription": transcription_result["transcription"],
            "transcription_provider": transcription_result["provider"],
            "duration_seconds": transcription_result.get("duration_seconds"),
            "extracted_data": extracted_data
        }

    except HTTPException as e:
        raise e
    except Exception as e:
        logging.error(f"❌ Voice order extraction error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Voice order extraction failed: {str(e)}")


# ==================== VISION / OCR ====================

@limiter.limit("60/minute")

@router.post("/vision/scan-order-form")
async def scan_order_form_endpoint(
    image: UploadFile = File(..., description="Image of handwritten/printed order form"),
    provider: Optional[str] = Form(None, description="Force provider: openai or google"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    **📸 PHASE 14: Scan Order Form**

    Extract order data from scanned handwritten or printed order forms.

    Supports:
    - Handwritten forms (Gujarati/Hindi/English)
    - Printed receipts
    - Mixed language forms

    Uses GPT-4 Vision or Gemini Vision to extract:
    - Customer details
    - Item specifications
    - Delivery dates
    - Special instructions

    Returns structured order data ready to auto-fill OrderForm.
    """
    try:
        result = await scan_order_form(image, provider)
        return result
    except HTTPException as e:
        raise e
    except Exception as e:
        logging.error(f"❌ Order form scan error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Order form scan failed: {str(e)}")


@limiter.limit("60/minute")


@router.post("/vision/detect-jewelry")
async def detect_jewelry_endpoint(
    image: UploadFile = File(..., description="Photo of jewelry item"),
    provider: Optional[str] = Form(None, description="Force provider: openai or google"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    **📸 PHASE 14: Jewelry Photo Detection**

    Detect jewelry type and estimate specifications from photo.

    AI will analyze:
    - Jewelry type (ring, necklace, mangalsutra, etc.)
    - Design style (Traditional, Modern, Antique)
    - Estimated weight based on size and thickness
    - Purity estimate based on gold color
    - Stone presence and type
    - Cultural/regional style

    Useful for:
    - Quick order entry from customer photos
    - Design reference documentation
    - Catalog creation
    """
    try:
        result = await detect_jewelry_type(image, provider)
        return result
    except HTTPException as e:
        raise e
    except Exception as e:
        logging.error(f"❌ Jewelry detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Jewelry detection failed: {str(e)}")


# ==================== TEXT EXTRACTION (BONUS) ====================

@limiter.limit("60/minute")

@router.post("/vision/extract-text")
async def extract_text_from_image(
    image: UploadFile = File(..., description="Image with text"),
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    **📝 Simple OCR: Extract raw text from image**

    Quick OCR for:
    - Customer addresses
    - Phone numbers
    - Notes and instructions
    - Any printed/handwritten text

    Returns plain text without structuring.
    """
    try:
        # Use Google Vision OCR or OpenAI Vision for basic text extraction
        provider = ai_config.get_active_vision_provider()

        if not provider:
            raise HTTPException(status_code=500, detail="No vision provider configured")

        contents = await image.read()

        if provider == "openai":
            from openai import OpenAI
            import base64

            client = OpenAI(**ai_config.openai_client_kwargs())
            image_base64 = base64.b64encode(contents).decode('utf-8')

            response = client.chat.completions.create(
                model=ai_config.OPENAI_VISION_MODEL,
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "text",
                                "text": "Extract ALL text from this image. Return only the raw text, maintaining line breaks."
                            },
                            {
                                "type": "image_url",
                                "image_url": {
                                    "url": f"data:image/jpeg;base64,{image_base64}"
                                }
                            }
                        ]
                    }
                ],
                max_tokens=1000
            )

            # CRITICAL FIX: Validate response structure before accessing
            if not response or not hasattr(response, 'choices') or not response.choices:
                raise ValueError("Empty or invalid response from OpenAI API")
            
            text = response.choices[0].message.content

        else:  # Google
            import google.generativeai as genai
            from PIL import Image
            import io
            import os

            genai.configure(api_key=os.getenv("GOOGLE_API_KEY"))
            model = genai.GenerativeModel('gemini-1.5-flash')

            image_obj = Image.open(io.BytesIO(contents))

            response = model.generate_content([
                "Extract ALL text from this image. Return only the raw text, maintaining line breaks.",
                image_obj
            ])

            text = response.text

        return {
            "text": text.strip(),
            "provider": provider
        }

    except Exception as e:
        logging.error(f"❌ Text extraction error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Text extraction failed: {str(e)}")