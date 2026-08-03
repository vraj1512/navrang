"""
AI Service Configuration

Supports multiple AI providers:
- OpenAI (Whisper for voice, GPT-4 Vision for images)
- Google (Speech-to-Text, Gemini Vision)

Toggle between providers via environment variables.
"""

import os
from enum import Enum


class AIProvider(str, Enum):
    OPENAI = "openai"
    GOOGLE = "google"


class AIConfig:
    """AI service configuration"""

    # === PROVIDER SELECTION ===
    # Set via environment: AI_VOICE_PROVIDER=openai or AI_VOICE_PROVIDER=google
    VOICE_PROVIDER = os.getenv("AI_VOICE_PROVIDER", AIProvider.OPENAI)
    VISION_PROVIDER = os.getenv("AI_VISION_PROVIDER", AIProvider.OPENAI)

    # === OPENAI CONFIGURATION ===
    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
    OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL")
    OPENAI_COMPATIBLE_BASE_URL_ENABLED = os.getenv(
        "OPENAI_COMPATIBLE_BASE_URL_ENABLED", "false"
    ).lower() in ("true", "1", "yes")
    OPENAI_WHISPER_MODEL = os.getenv("OPENAI_WHISPER_MODEL", "whisper-1")
    OPENAI_VISION_MODEL = os.getenv("OPENAI_VISION_MODEL", "gpt-4o")  # gpt-4o has vision
    OPENAI_COMPLETION_MODEL = os.getenv("OPENAI_COMPLETION_MODEL", "gpt-4o-mini")

    # === GOOGLE CONFIGURATION ===
    GOOGLE_APPLICATION_CREDENTIALS = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
    GOOGLE_PROJECT_ID = os.getenv("GOOGLE_PROJECT_ID")
    GOOGLE_SPEECH_MODEL = os.getenv("GOOGLE_SPEECH_MODEL", "latest_long")
    GOOGLE_VISION_MODEL = os.getenv("GOOGLE_VISION_MODEL", "gemini-1.5-flash")

    # === SUPPORTED LANGUAGES ===
    SUPPORTED_LANGUAGES = {
        "gujarati": "gu-IN",  # Gujarati (India)
        "hindi": "hi-IN",     # Hindi (India)
        "english": "en-IN"    # English (India)
    }

    # === VOICE SETTINGS ===
    MAX_AUDIO_SIZE_MB = 25  # Max 25MB for audio files
    SUPPORTED_AUDIO_FORMATS = ["mp3", "wav", "m4a", "webm", "ogg"]

    # === VISION SETTINGS ===
    MAX_IMAGE_SIZE_MB = 20  # Max 20MB for images
    SUPPORTED_IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp"]

    # 🚨 CRITICAL FIX #17: Timeout settings to prevent DoS
    # AI API calls without timeout can hang indefinitely
    API_TIMEOUT_SECONDS = int(os.getenv("AI_API_TIMEOUT_SECONDS", "30"))  # 30 second default
    MAX_PROMPT_LENGTH = 5000  # Max characters in prompts to prevent resource exhaustion

    @classmethod
    def is_openai_configured(cls) -> bool:
        """Check if OpenAI is properly configured"""
        return bool(cls.OPENAI_API_KEY)

    @classmethod
    def openai_client_kwargs(cls) -> dict:
        """Build client options without silently routing a key through a proxy."""
        kwargs = {"api_key": cls.OPENAI_API_KEY}
        if cls.OPENAI_COMPATIBLE_BASE_URL_ENABLED and cls.OPENAI_BASE_URL:
            kwargs["base_url"] = cls.OPENAI_BASE_URL
        return kwargs

    @classmethod
    def is_google_configured(cls) -> bool:
        """Check if Google is properly configured"""
        return bool(cls.GOOGLE_APPLICATION_CREDENTIALS and cls.GOOGLE_PROJECT_ID)

    @classmethod
    def get_active_voice_provider(cls) -> str:
        """Get the currently active voice provider"""
        if cls.VOICE_PROVIDER == AIProvider.OPENAI and cls.is_openai_configured():
            return AIProvider.OPENAI
        elif cls.VOICE_PROVIDER == AIProvider.GOOGLE and cls.is_google_configured():
            return AIProvider.GOOGLE
        elif cls.is_openai_configured():
            return AIProvider.OPENAI
        elif cls.is_google_configured():
            return AIProvider.GOOGLE
        return None

    @classmethod
    def get_active_vision_provider(cls) -> str:
        """Get the currently active vision provider"""
        if cls.VISION_PROVIDER == AIProvider.OPENAI and cls.is_openai_configured():
            return AIProvider.OPENAI
        elif cls.VISION_PROVIDER == AIProvider.GOOGLE and cls.is_google_configured():
            return AIProvider.GOOGLE
        elif cls.is_openai_configured():
            return AIProvider.OPENAI
        elif cls.is_google_configured():
            return AIProvider.GOOGLE
        return None


# Export singleton instance
ai_config = AIConfig()
