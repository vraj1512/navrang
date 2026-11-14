"""
AI Voice Transcription Service

Supports multiple providers:
- OpenAI Whisper
- Google Speech-to-Text

Auto-extracts order data from Gujarati/Hindi/English voice input.
"""

import logging
import tempfile
import os
from typing import Optional, Dict
from fastapi import UploadFile, HTTPException

from app.config.ai_config import ai_config, AIProvider


async def transcribe_audio(
    audio_file: UploadFile,
    language: str = "gujarati",
    provider: Optional[str] = None
) -> Dict:
    """
    Transcribe audio to text using OpenAI Whisper or Google Speech-to-Text.

    Args:
        audio_file: Audio file (mp3, wav, m4a, webm, ogg)
        language: Language code (gujarati, hindi, english)
        provider: Force specific provider (openai or google), or auto-select

    Returns:
        {
            "transcription": "રાકેશભાઈ માટે 22K ના 50 ગ્રામ મંગળસૂત્ર બનાવવાનું છે",
            "language": "gujarati",
            "provider": "openai",
            "duration_seconds": 12.5
        }
    """
    # Select provider
    active_provider = provider or ai_config.get_active_voice_provider()

    if not active_provider:
        raise HTTPException(
            status_code=500,
            detail="No AI voice provider configured. Set OPENAI_API_KEY or GOOGLE_APPLICATION_CREDENTIALS"
        )

    # Validate file size
    file_size = 0
    contents = await audio_file.read()
    file_size = len(contents) / (1024 * 1024)  # Convert to MB

    if file_size > ai_config.MAX_AUDIO_SIZE_MB:
        raise HTTPException(
            status_code=400,
            detail=f"Audio file too large. Max size: {ai_config.MAX_AUDIO_SIZE_MB}MB"
        )

    # Save to temporary file
    suffix = os.path.splitext(audio_file.filename)[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp_file:
        tmp_file.write(contents)
        tmp_path = tmp_file.name

    try:
        if active_provider == AIProvider.OPENAI:
            result = await _transcribe_openai_whisper(tmp_path, language)
        elif active_provider == AIProvider.GOOGLE:
            result = await _transcribe_google_speech(tmp_path, language)
        else:
            raise HTTPException(status_code=500, detail=f"Unknown provider: {active_provider}")

        result["provider"] = active_provider
        result["language"] = language

        logging.info(f"✅ Audio transcribed via {active_provider}: {len(result['transcription'])} chars")
        return result

    finally:
        # Cleanup temp file
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


async def _transcribe_openai_whisper(audio_path: str, language: str) -> Dict:
    """Transcribe using OpenAI Whisper API"""
    import asyncio
    from openai import OpenAI

    client = OpenAI(**ai_config.openai_client_kwargs())

    # Map language to OpenAI language code
    lang_code = ai_config.SUPPORTED_LANGUAGES.get(language, "en")[:2]  # "gu", "hi", "en"

    # The sync SDK call blocks; run it in a worker thread so one customer's
    # voice note never stalls every other request on this event loop.
    def _call() -> object:
        with open(audio_path, "rb") as audio_file:
            return client.audio.transcriptions.create(
                model=ai_config.OPENAI_WHISPER_MODEL,
                file=audio_file,
                language=lang_code,
                response_format="verbose_json"
            )

    response = await asyncio.to_thread(_call)

    return {
        "transcription": response.text,
        "duration_seconds": getattr(response, 'duration', None)
    }


async def _transcribe_google_speech(audio_path: str, language: str) -> Dict:
    """Transcribe using Google Speech-to-Text API"""
    from google.cloud import speech_v1p1beta1 as speech

    client = speech.SpeechClient()

    # Read audio file
    with open(audio_path, "rb") as audio_file:
        content = audio_file.read()

    audio = speech.RecognitionAudio(content=content)

    # Configure recognition
    lang_code = ai_config.SUPPORTED_LANGUAGES.get(language, "en-IN")

    config = speech.RecognitionConfig(
        encoding=speech.RecognitionConfig.AudioEncoding.ENCODING_UNSPECIFIED,
        sample_rate_hertz=16000,
        language_code=lang_code,
        enable_automatic_punctuation=True,
        model=ai_config.GOOGLE_SPEECH_MODEL
    )

    # Perform transcription
    response = client.recognize(config=config, audio=audio)

    # Extract transcription
    transcription = ""
    for result in response.results:
        transcription += result.alternatives[0].transcript

    return {
        "transcription": transcription.strip(),
        "duration_seconds": None  # Google doesn't return duration in basic API
    }


async def extract_order_data_from_voice(transcription: str, language: str = "gujarati") -> Dict:
    """
    Extract structured order data from voice transcription using AI.

    Uses GPT-4 or Gemini to parse Gujarati/Hindi/English voice input into structured data.

    Args:
        transcription: Voice transcription text
        language: Language of transcription

    Returns:
        {
            "customer_name": "રાકેશભાઈ પટેલ",
            "customer_phone": "9876543210",
            "items": [
                {
                    "item_type": "mangalsutra",
                    "purity": "22K",
                    "estimated_weight_grams": 50,
                    "description": "Traditional design"
                }
            ],
            "delivery_date": "2025-01-15",
            "special_instructions": "Customer wants matte finish",
            "confidence": 0.85
        }
    """
    provider = ai_config.get_active_vision_provider()  # Use same provider as vision

    if not provider:
        raise HTTPException(
            status_code=500,
            detail="No AI completion provider configured"
        )

    # System prompt for data extraction
    system_prompt = """You are a jewellery order assistant for Navrang Jewellers in Junagadh, Gujarat, India.

Extract structured order data from voice transcriptions in Gujarati, Hindi, or English.

Return ONLY valid JSON with this structure:
{
  "customer_name": "Full name if mentioned, else null",
  "customer_phone": "10-digit phone if mentioned, else null",
  "items": [
    {
      "item_type": "ring/necklace/bracelet/earrings/mangalsutra/chain/bangle/pendant/custom",
      "purity": "24K/22K/20K/18K/14K",
      "estimated_weight_grams": 50.0,
      "description": "Brief description in English",
      "quantity": 1
    }
  ],
  "delivery_date": "YYYY-MM-DD if mentioned, else null",
  "special_instructions": "Any special requests",
  "confidence": 0.0-1.0
}

Important:
- Convert Gujarati/Hindi item names to English (e.g., "મંગળસૂત્ર" → "mangalsutra")
- Extract weight in grams (convert તોલા if needed: 1 તોલા = 11.664 grams)
- Default purity to 22K if not mentioned
- Set confidence based on clarity of information"""

    user_prompt = f"""Voice transcription ({language}):
"{transcription}"

Extract order data as JSON:"""

    if provider == AIProvider.OPENAI:
        result = await _extract_via_openai(system_prompt, user_prompt)
    elif provider == AIProvider.GOOGLE:
        result = await _extract_via_google(system_prompt, user_prompt)
    else:
        raise HTTPException(status_code=500, detail=f"Unknown provider: {provider}")

    logging.info(f"✅ Order data extracted from voice: {result.get('customer_name', 'N/A')}")
    return result


async def _extract_via_openai(system_prompt: str, user_prompt: str) -> Dict:
    """Extract data using OpenAI GPT-4"""
    from openai import OpenAI
    import json

    client = OpenAI(**ai_config.openai_client_kwargs())

    response = client.chat.completions.create(
        model=ai_config.OPENAI_COMPLETION_MODEL,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt}
        ],
        response_format={"type": "json_object"},
        temperature=0.3
    )

    result = json.loads(response.choices[0].message.content)
    return result


async def _extract_via_google(system_prompt: str, user_prompt: str) -> Dict:
    """Extract data using Google Gemini"""
    import google.generativeai as genai
    import json

    genai.configure(api_key=os.getenv("GOOGLE_API_KEY"))

    model = genai.GenerativeModel('gemini-1.5-flash')

    prompt = f"{system_prompt}\n\n{user_prompt}"

    response = model.generate_content(
        prompt,
        generation_config={
            "temperature": 0.3,
            "response_mime_type": "application/json"
        }
    )

    result = json.loads(response.text)
    return result
