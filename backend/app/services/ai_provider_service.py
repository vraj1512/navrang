"""Effective AI provider resolution for any OpenAI-compatible endpoint.

Settings saved from the UI (db.settings key 'ai_provider') take precedence over
environment variables, so the owner can switch providers/models without a
redeploy. A tiny in-process cache avoids a Mongo read on every AI call.

Used by rag_service and the AI endpoints via effective_provider().
"""

from __future__ import annotations

import logging
import time
from typing import Optional

from app import database
from app.config import Config

_SETTINGS_KEY = "ai_provider"
_CACHE_TTL_SECONDS = 30

_cache: dict = {"at": 0.0, "value": None}


def invalidate_ai_provider_cache() -> None:
    """Force the next effective_provider() call to re-read settings."""
    _cache["at"] = 0.0
    _cache["value"] = None


def _normalize_base_url(url: Optional[str]) -> str:
    """Return an /v1 root from a bare host or a full endpoint URL."""
    value = (url or "").strip().rstrip("/")
    if not value:
        return ""
    for suffix in ("/chat/completions", "/models"):
        if value.endswith(suffix):
            value = value[: -len(suffix)]
    if not value.endswith("/v1"):
        value = f"{value}/v1"
    return value


async def effective_provider() -> dict:
    """Return {'api_key', 'base_url', 'model', 'source'} honouring DB over env."""
    now = time.time()
    cached = _cache.get("value")
    if cached and (now - float(_cache.get("at") or 0)) < _CACHE_TTL_SECONDS:
        return cached

    stored: dict = {}
    try:
        if database.db is not None:
            doc = await database.db.settings.find_one({"key": _SETTINGS_KEY})
            stored = (doc or {}).get("value") or {}
    except Exception as exc:  # never let settings lookup break an AI call
        logging.warning("AI provider settings read failed: %s", exc)
        stored = {}

    db_key = (stored.get("api_key") or "").strip()
    api_key = db_key or (Config.OPENAI_API_KEY or "")
    if stored.get("base_url"):
        # A URL saved in Settings is an explicit user opt-in.
        base_url = _normalize_base_url(stored.get("base_url"))
    elif Config.OPENAI_COMPATIBLE_BASE_URL_ENABLED:
        base_url = _normalize_base_url(Config.OPENAI_BASE_URL or "")
    else:
        # Without the explicit opt-in, an env OPENAI_BASE_URL must not capture
        # RAG traffic: this is the same guard AIConfig.openai_client_kwargs
        # applies to vision, voice, OCR and chat. The provider refactor had
        # dropped it for RAG, which left a stale proxy URL in .env routing API
        # keys through it with the flag off.
        base_url = ""
    model = (stored.get("model") or "").strip() or Config.OPENAI_RAG_FAST_MODEL

    value = {
        "api_key": api_key,
        "base_url": base_url,
        "model": model,
        "source": "settings" if db_key else ("env" if Config.OPENAI_API_KEY else "none"),
        "configured": bool(api_key and base_url),
    }
    _cache["at"] = now
    _cache["value"] = value
    return value
