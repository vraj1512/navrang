"""
AI Vision Service for Order Scanning

Supports multiple providers:
- OpenAI GPT-4 Vision
- Google Gemini Vision

Extracts order data from:
- Handwritten order forms
- Printed receipts
- Photos of jewellery (for type detection)
"""

import logging
import base64
import tempfile
import os
from typing import Optional, Dict
from fastapi import UploadFile, HTTPException

from app.config.ai_config import ai_config, AIProvider


def _parse_json_content(raw: Optional[str]) -> Dict:
    """Parse a model's JSON reply, tolerating markdown code fences.

    OpenAI's json_object mode returns bare JSON, but OpenAI-compatible
    gateways that front Claude (the configured proxy) wrap it in
    ```json ... ``` even when asked for JSON only. Strip the fence before
    json.loads so a perfectly good description isn't thrown away.
    """
    import json
    import re

    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Some gateway models wrap the JSON in prose despite instructions.
        # Salvage the first {...} block rather than losing a usable reply.
        m = re.search(r"\{.*\}", text, re.S)
        if m:
            return json.loads(m.group(0))
        raise


async def scan_order_form(
    image_file: UploadFile,
    provider: Optional[str] = None
) -> Dict:
    """
    Extract order data from scanned handwritten or printed order form.

    Args:
        image_file: Image file (jpg, png, webp)
        provider: Force specific provider (openai or google), or auto-select

    Returns:
        {
            "customer_name": "Rakesh Patel",
            "customer_phone": "9876543210",
            "customer_address": "123 Street, Junagadh",
            "items": [...],
            "delivery_date": "2025-01-15",
            "special_instructions": "Matte finish",
            "provider": "openai",
            "confidence": 0.92
        }
    """
    # Select provider
    active_provider = provider or ai_config.get_active_vision_provider()

    if not active_provider:
        raise HTTPException(
            status_code=500,
            detail="No AI vision provider configured. Set OPENAI_API_KEY or GOOGLE_API_KEY"
        )

    # Validate file size
    contents = await image_file.read()
    file_size = len(contents) / (1024 * 1024)  # Convert to MB

    if file_size > ai_config.MAX_IMAGE_SIZE_MB:
        raise HTTPException(
            status_code=400,
            detail=f"Image too large. Max size: {ai_config.MAX_IMAGE_SIZE_MB}MB"
        )

    # Convert to base64
    image_base64 = base64.b64encode(contents).decode('utf-8')

    # System prompt for order form extraction
    system_prompt = """You are an AI assistant for Navrang Jewellers that extracts order data from scanned order forms.

Analyze the image (handwritten or printed order form) and extract ALL information.

Return ONLY valid JSON:
{
  "customer_name": "Full name",
  "customer_phone": "10-digit phone number",
  "customer_whatsapp": "WhatsApp number if different from phone",
  "customer_address": "Full address",
  "items": [
    {
      "item_type": "ring/necklace/bracelet/earrings/mangalsutra/chain/bangle/pendant/custom",
      "purity": "24K/22K/20K/18K/14K",
      "estimated_weight_grams": 50.0,
      "description": "Design description",
      "quantity": 1,
      "size": "Ring size if applicable",
      "has_stones": true/false,
      "stone_details": "Diamond/Ruby/etc if visible"
    }
  ],
  "delivery_date": "YYYY-MM-DD or null",
  "special_instructions": "Any notes or instructions",
  "advance_paid": 10000.0,
  "confidence": 0.0-1.0,
  "form_language": "gujarati/hindi/english"
}

Important:
- Extract handwritten text carefully (handle variations in handwriting)
- Convert Gujarati/Hindi text to English
- If weight is in તોલા, convert to grams (1 તોલા = 11.664g)
- Extract ALL items separately
- Set confidence based on image clarity and handwriting legibility"""

    try:
        if active_provider == AIProvider.OPENAI:
            result = await _scan_via_openai_vision(image_base64, system_prompt)
        elif active_provider == AIProvider.GOOGLE:
            result = await _scan_via_google_vision(contents, system_prompt)
        else:
            raise HTTPException(status_code=500, detail=f"Unknown provider: {active_provider}")

        result["provider"] = active_provider

        logging.info(f"✅ Order form scanned via {active_provider}: {result.get('customer_name', 'N/A')}")
        return result

    except Exception as e:
        logging.error(f"❌ Vision API error: {e}")
        raise HTTPException(status_code=500, detail=f"Vision API error: {str(e)}")


async def detect_jewelry_type(
    image_file: UploadFile,
    provider: Optional[str] = None
) -> Dict:
    """
    Detect jewelry type and estimate specs from photo.

    Args:
        image_file: Photo of jewelry item
        provider: Force specific provider or auto-select

    Returns:
        {
            "item_type": "mangalsutra",
            "estimated_weight_grams": 45.0,
            "description": "Traditional South Indian style with black beads",
            "purity_estimate": "22K",
            "design_style": "Traditional/Modern/Antique",
            "confidence": 0.75,
            "provider": "openai"
        }
    """
    active_provider = provider or ai_config.get_active_vision_provider()

    if not active_provider:
        raise HTTPException(
            status_code=500,
            detail="No AI vision provider configured"
        )

    # Read and encode image
    contents = await image_file.read()
    file_size = len(contents) / (1024 * 1024)

    if file_size > ai_config.MAX_IMAGE_SIZE_MB:
        raise HTTPException(
            status_code=400,
            detail=f"Image too large. Max size: {ai_config.MAX_IMAGE_SIZE_MB}MB"
        )

    image_base64 = base64.b64encode(contents).decode('utf-8')

    # System prompt for jewelry detection
    system_prompt = """You are a jewelry expert AI for Navrang Jewellers.

Analyze the jewelry image and provide detailed information.

Return ONLY valid JSON:
{
  "item_type": "ring/necklace/bracelet/earrings/mangalsutra/chain/bangle/pendant/custom",
  "estimated_weight_grams": 45.0,
  "description": "Detailed description of design, style, patterns",
  "purity_estimate": "22K/18K/14K based on color (yellowish = 22K, paler = 18K)",
  "design_style": "Traditional/Modern/Antique/Temple/Kundan/etc",
  "has_stones": true/false,
  "stone_type_guess": "Diamond/Ruby/Emerald/etc if visible",
  "suitable_occasions": ["Wedding", "Daily wear", etc],
  "confidence": 0.0-1.0
}

Important:
- Be specific about design elements (beads, patterns, chains, pendants)
- Estimate weight based on thickness and size
- Identify cultural/regional style (Gujarati, South Indian, etc)"""

    try:
        if active_provider == AIProvider.OPENAI:
            result = await _detect_via_openai_vision(image_base64, system_prompt)
        elif active_provider == AIProvider.GOOGLE:
            result = await _detect_via_google_vision(contents, system_prompt)
        else:
            raise HTTPException(status_code=500, detail=f"Unknown provider: {active_provider}")

        result["provider"] = active_provider

        logging.info(f"✅ Jewelry detected via {active_provider}: {result.get('item_type', 'N/A')}")
        return result

    except Exception as e:
        logging.error(f"❌ Vision API error: {e}")
        raise HTTPException(status_code=500, detail=f"Vision API error: {str(e)}")


async def _scan_via_openai_vision(image_base64: str, system_prompt: str) -> Dict:
    """
    🚨 CRITICAL FIX #17: Scan using OpenAI GPT-4 Vision with timeout protection.
    """
    from openai import AsyncOpenAI
    import json
    import httpx

    # Create HTTP client with timeout
    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(ai_config.API_TIMEOUT_SECONDS, connect=10.0)
    )

    # AsyncOpenAI pairs with httpx.AsyncClient (the sync OpenAI client
    # rejects an async http_client — that mismatch made every vision call
    # fail with "Expected an instance of httpx.Client"). Await the call so
    # the event loop is never blocked on the provider round trip.
    client = AsyncOpenAI(**{
        **ai_config.openai_client_kwargs(),
        "http_client": http_client,
    })

    try:
        response = await client.chat.completions.create(
            model=ai_config.OPENAI_VISION_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": system_prompt
                },
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Extract all order data from this image:"
                        },
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/jpeg;base64,{image_base64}",
                                "detail": "high"
                            }
                        }
                    ]
                }
            ],
            response_format={"type": "json_object"},
            max_tokens=2000,
            temperature=0.2
        )

        result = _parse_json_content(response.choices[0].message.content)
        return result
    finally:
        await http_client.aclose()


async def _detect_via_openai_vision(image_base64: str, system_prompt: str, *, media_type: str = "image/jpeg") -> Dict:
    """
    🚨 CRITICAL FIX #17: Detect jewelry using OpenAI GPT-4 Vision with timeout protection.

    media_type must match the actual bytes: Claude-backed gateways reject a
    PNG sent as image/jpeg (BIS portal captchas are PNG).
    """
    from openai import AsyncOpenAI
    import json
    import httpx

    # Create HTTP client with timeout
    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(ai_config.API_TIMEOUT_SECONDS, connect=10.0)
    )

    # AsyncOpenAI pairs with httpx.AsyncClient (the sync OpenAI client
    # rejects an async http_client — that mismatch made every vision call
    # fail with "Expected an instance of httpx.Client"). Await the call so
    # the event loop is never blocked on the provider round trip.
    client = AsyncOpenAI(**{
        **ai_config.openai_client_kwargs(),
        "http_client": http_client,
    })

    try:
        response = await client.chat.completions.create(
            model=ai_config.OPENAI_VISION_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": system_prompt
                },
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Analyze this jewelry and provide detailed specs:"
                        },
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:{media_type};base64,{image_base64}",
                                "detail": "high"
                            }
                        }
                    ]
                }
            ],
            response_format={"type": "json_object"},
            max_tokens=1500,
            temperature=0.3
        )

        result = _parse_json_content(response.choices[0].message.content)
        return result
    finally:
        await http_client.aclose()


async def _scan_via_google_vision(image_bytes: bytes, system_prompt: str) -> Dict:
    """Scan using Google Gemini Vision"""
    import google.generativeai as genai
    import json
    from PIL import Image
    import io

    genai.configure(api_key=os.getenv("GOOGLE_API_KEY"))

    model = genai.GenerativeModel(ai_config.GOOGLE_VISION_MODEL)

    # Load image
    image = Image.open(io.BytesIO(image_bytes))

    prompt = f"{system_prompt}\n\nExtract all order data from this image:"

    response = model.generate_content(
        [prompt, image],
        generation_config={
            "temperature": 0.2,
            "response_mime_type": "application/json"
        }
    )

    result = json.loads(response.text)
    return result


async def _detect_via_google_vision(image_bytes: bytes, system_prompt: str) -> Dict:
    """Detect jewelry using Google Gemini Vision"""
    import google.generativeai as genai
    import json
    from PIL import Image
    import io

    genai.configure(api_key=os.getenv("GOOGLE_API_KEY"))

    model = genai.GenerativeModel(ai_config.GOOGLE_VISION_MODEL)

    # Load image
    image = Image.open(io.BytesIO(image_bytes))

    prompt = f"{system_prompt}\n\nAnalyze this jewelry and provide detailed specs:"

    response = model.generate_content(
        [prompt, image],
        generation_config={
            "temperature": 0.3,
            "response_mime_type": "application/json"
        }
    )

    result = json.loads(response.text)
    return result
