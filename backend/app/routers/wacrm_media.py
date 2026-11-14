"""WACRM media understanding: vision + voice for the WhatsApp bot.

The WhatsApp assistant (WACRM) receives customer photos and voice notes
but cannot read them itself. The ERP already owns the AI providers
(OpenAI Whisper + GPT-4o vision, configured and paid for here), so WACRM
sends the raw bytes and gets back text it can put in the transcript.

Auth: the same shared secret as the rate-profile push, checked per route
(`x-erp-secret` against WACRM_RATE_SYNC_SECRET). The path prefix is on
the middleware allowlist because, like /api/v1/, authentication happens
inside the route — there is no session cookie on a server-to-server call.

Both endpoints are strictly best-effort for the caller: WACRM treats any
non-200 as "media unreadable" and falls back to acknowledging + handing
off to a human. A failure here must never silence a customer thread.
"""

import hmac
import logging
import os
from typing import Optional

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile

from app.services.ai_vision_service import detect_jewelry_type
from app.services.ai_voice_service import transcribe_audio

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/wacrm-media", tags=["WACRM Media"])


def _require_shared_secret(x_erp_secret: Optional[str]) -> None:
    """Constant-time check of the WACRM<->ERP shared secret.

    Unset secret = feature disabled (503), never open access. This
    mirrors the rate-sync push: one secret, both directions.
    """
    expected = os.getenv("WACRM_RATE_SYNC_SECRET", "").strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="WACRM media integration is not configured",
        )
    if not x_erp_secret or not hmac.compare_digest(x_erp_secret, expected):
        raise HTTPException(status_code=401, detail="Invalid shared secret")


@router.post("/vision")
async def wacrm_vision(
    image: UploadFile = File(..., description="Customer photo (jpg/png/webp)"),
    x_erp_secret: Optional[str] = Header(None),
):
    """Describe a jewelry photo so the bot can answer about it.

    Returns the detect_jewelry_type result: item_type, description,
    estimated_weight_grams, purity_estimate, confidence, ...
    """
    _require_shared_secret(x_erp_secret)
    result = await detect_jewelry_type(image)
    return result


@router.post("/transcribe")
async def wacrm_transcribe(
    audio: UploadFile = File(..., description="Customer voice note (ogg/mp3/m4a/wav/webm)"),
    language: str = Form("gujarati", description="gujarati, hindi, or english"),
    x_erp_secret: Optional[str] = Header(None),
):
    """Transcribe a voice note (Whisper) so the bot can read it as text."""
    _require_shared_secret(x_erp_secret)
    if language not in ("gujarati", "hindi", "english"):
        language = "gujarati"
    result = await transcribe_audio(audio, language)
    return result
