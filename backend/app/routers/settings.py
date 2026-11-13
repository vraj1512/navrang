"""
App Settings Router
Manage app-wide settings like invoice theme preference.
"""
from decimal import Decimal
from typing import Any, Dict, Optional
import logging
import os

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app import database
from app.dependencies import get_current_user, require_admin
from app.services.ai_provider_service import invalidate_ai_provider_cache
from app.utils.audit import create_audit_log
from app.utils.datetime_utils import get_ist_now_isoformat
from app.services.rate_profiles import (
    PROFILE_IDS,
    get_rate_profile,
    get_rate_profiles,
    save_rate_profiles,
)



router = APIRouter(tags=["Settings"])


class RateProfilesUpdate(BaseModel):
    profiles: Dict[str, Any]


async def _sync_wacrm_rate_profile(profile: Dict[str, Any]) -> None:
    """Push the WACRM profile immediately; the 5-minute refresh is a fallback."""
    secret = os.getenv("WACRM_RATE_SYNC_SECRET", "").strip()
    if not secret:
        return
    url = os.getenv(
        "WACRM_RATE_SYNC_URL",
        "https://crm.strixlab.ai/api/internal/rate-profile-sync",
    )
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            response = await client.post(
                url,
                headers={"x-rate-sync-secret": secret},
                json={"profile": profile},
            )
            if response.status_code >= 400:
                logging.warning("WACRM rate-profile sync returned %s", response.status_code)
    except Exception as exc:  # noqa: BLE001 - save must not fail on CRM outage
        logging.warning("WACRM rate-profile sync failed: %s", exc)


@router.get("/settings/rate-profiles")
async def read_rate_profiles(current_user: dict = Depends(require_admin)):
    """All customer-facing rate profiles. Admin only."""
    return await get_rate_profiles()


@router.put("/settings/rate-profiles")
async def write_rate_profiles(
    body: RateProfilesUpdate,
    current_user: dict = Depends(require_admin),
):
    """Replace the WACRM, website, and billing rate profiles. Admin only."""
    result = await save_rate_profiles(body.profiles, current_user)
    await _sync_wacrm_rate_profile(result["profiles"]["wacrm"])
    await create_audit_log(
        action="rate_profiles_updated",
        resource_type="settings",
        resource_id="rate_profiles",
        user=current_user,
        details={"profiles": sorted(body.profiles.keys())},
    )
    return result


@router.get("/rate-profiles/{profile_id}")
async def read_rate_profile(profile_id: str):
    """Public read-only profile for WACRM, the website, and other consumers."""
    if profile_id not in PROFILE_IDS:
        raise HTTPException(status_code=404, detail="Unknown rate profile")
    try:
        return await get_rate_profile(profile_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unknown rate profile")


@router.get("/rate-profiles/{profile_id}/rates")
async def read_rate_profile_rates(profile_id: str):
    """Public read-only rate board for a profile, calculated by the ERP.

    Consumers (WACRM's WhatsApp assistant, the website) must quote these
    figures rather than re-deriving purities themselves. The ERP owns both
    the percentages and the arithmetic, so a WhatsApp quote, a POS bill and
    the rate card cannot drift apart.

    Two traps this endpoint exists to close:
      * The stored ``rate_22k_gst`` column is a flat 92% (the *billing*
        percentage). Publishing it as "the 22K rate" quotes the billing
        price to a customer instead of the profile's price.
      * Each profile has its own percentages. ``website`` pct_20k is 84.6
        while ``wacrm`` is 84.7, so borrowing another profile's numbers
        silently misquotes by ~₹140 per 10g.

    Rates come from ``_profile_rate_values`` — the same helper POS billing
    uses — so the Decimal HALF-UP money rule (audit F2) applies here too.
    """
    # Imported lazily: gold_rates imports the rate-profile service, and a
    # module-level import here would make the two routers circular.
    from app.models.gold_rate import GoldRate
    from app.routers.gold_rates import _profile_rate_values
    from app.utils.datetime_utils import get_ist_now
    from app.utils.money_utils import money_round, to_decimal

    if profile_id not in PROFILE_IDS:
        raise HTTPException(status_code=404, detail="Unknown rate profile")
    try:
        profile = await get_rate_profile(profile_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unknown rate profile")

    record = await database.db.gold_rates.find_one(
        {"deleted_at": None},
        sort=[("rate_date", -1), ("updated_at", -1)],
    )
    if not record:
        raise HTTPException(status_code=404, detail="No gold rate saved yet")

    derived = _profile_rate_values(GoldRate(**record), profile)

    def per_10g(field: str):
        value = derived.get(field)
        if value is None:
            return None
        # Per-gram is already HALF-UP to paise; scale exactly, never re-round
        # a float product.
        return float(money_round(to_decimal(value) * Decimal("10")))

    gold_per_gram = {
        "24k": derived.get("rate_24k"),
        "22k": derived.get("rate_22k"),
        "20k": derived.get("rate_20k"),
        "18k": derived.get("rate_18k"),
        "14k": derived.get("rate_14k"),
    }
    gold_per_10g = {
        "24k": per_10g("rate_24k"),
        "22k": per_10g("rate_22k"),
        "20k": per_10g("rate_20k"),
        "18k": per_10g("rate_18k"),
        "14k": per_10g("rate_14k"),
    }

    # Silver is per kg: the Radhika market figure plus this profile's rupee
    # markup, applied exactly once. Silver is optional context — a missing or
    # unreadable snapshot must never take the gold board down with it.
    silver_per_kg = {"chorsa": None, "999": None}
    silver_as_of = None
    try:
        snapshot = await database.db.radhika_snapshots.find_one(
            {}, sort=[("date", -1)]
        )
    except Exception as exc:  # noqa: BLE001 - gold must stay quotable
        logging.warning("rate board: silver snapshot unavailable: %s", exc)
        snapshot = None
    if snapshot:
        silver_as_of = snapshot.get("date")
        items = snapshot.get("items") or {}
        for key, item_key, markup_field in (
            ("chorsa", "1k-98.2", "silver_chorsa_markup"),
            ("999", "1k999", "silver_999_markup"),
        ):
            raw = (items.get(item_key) or {}).get("ltp")
            if raw in (None, ""):
                continue
            try:
                base = to_decimal(raw)
            except (ArithmeticError, TypeError, ValueError):
                continue
            if not base.is_finite() or base <= 0:
                continue
            total = base + to_decimal(profile.get(markup_field) or 0)
            silver_per_kg[key] = float(money_round(total))

    rate_date = record.get("rate_date")
    return {
        "profile": profile_id,
        "plan": profile.get("plan") or "cash",
        "rate_date": rate_date,
        "as_of": record.get("source_updated_at")
        or record.get("updated_at")
        or record.get("created_at"),
        # A rate saved on an earlier day is not today's price. Consumers must
        # not present it as current.
        "stale": rate_date != get_ist_now().date().isoformat(),
        "source": record.get("source") or "manual",
        "market": record.get("market_name") or "Ahmedabad",
        "cash_10g": record.get("cash_10g"),
        "gst_10g": record.get("gst_10g"),
        "gold_per_gram": gold_per_gram,
        "gold_per_10g": gold_per_10g,
        "silver_per_kg": silver_per_kg,
        "silver_as_of": silver_as_of,
        "percentages": {
            "pct_22k": profile.get("pct_22k"),
            "pct_20k": profile.get("pct_20k"),
            "pct_18k": profile.get("pct_18k"),
        },
    }


@router.get("/settings/login-geofence")
async def get_login_geofence(current_user: dict = Depends(require_admin)):
    """Read the login-location policy. Admin only — it exposes the shop centre."""
    from app.services.login_geofence_service import load_geofence_config

    return await load_geofence_config()


class LoginGeofenceUpdate(BaseModel):
    enabled: Optional[bool] = None
    center_lat: Optional[float] = Field(None, ge=-90, le=90)
    center_lng: Optional[float] = Field(None, ge=-180, le=180)
    radius_m: Optional[float] = Field(None, ge=50, le=5000)
    mode: Optional[str] = Field(None, pattern="^(warn|block)$")
    exempt_roles: Optional[list[str]] = None
    max_accuracy_m: Optional[float] = Field(None, ge=25, le=2000)


@router.put("/settings/login-geofence")
async def set_login_geofence(
    body: LoginGeofenceUpdate,
    current_user: dict = Depends(require_admin),
):
    """Update the login-location policy. Admin only.

    `warn` records every out-of-area attempt without blocking; `block` refuses
    the sign-in. Turning this on without first dropping the shop pin does
    nothing: an enabled fence with no centre is treated as disabled.
    """
    from app.services.login_geofence_service import save_geofence_config

    payload = body.model_dump(exclude_none=True)
    config = await save_geofence_config(payload, current_user)

    await create_audit_log(
        action="login_geofence_updated",
        resource_type="settings",
        resource_id="login_geofence",
        user=current_user,
        details={
            "enabled": config.get("enabled"),
            "mode": config.get("mode"),
            "radius_m": config.get("radius_m"),
            "exempt_roles": config.get("exempt_roles"),
            "has_center": config.get("center_lat") is not None,
            "changed": sorted(payload.keys()),
        },
    )
    return config


@router.get("/settings/invoice-theme")
async def get_invoice_theme(
    current_user: dict = Depends(get_current_user)
):
    """Get the currently selected invoice theme (1=Editorial Luxury, 2=Modern Minimal, 3=Heritage Ledger)"""
    setting = await database.db.settings.find_one({"key": "invoice_theme"})
    return {"theme": setting.get("value", 1) if setting else 1}
@router.put("/settings/invoice-theme")
async def set_invoice_theme(
    theme: int = Query(..., ge=1, le=3),
    current_user: dict = Depends(require_admin)
):
    """Set the invoice theme. Admin only. 1=Editorial Luxury, 2=Modern Minimal, 3=Heritage Ledger"""
    await database.db.settings.update_one(
        {"key": "invoice_theme"},
        {"$set": {"key": "invoice_theme", "value": theme, "updated_by": current_user.get("username")}},
        upsert=True
    )
    theme_names = {1: "Editorial Luxury", 2: "Modern Minimal", 3: "Heritage Ledger"}
    return {
        "theme": theme,
        "theme_name": theme_names.get(theme, "Unknown"),
        "message": f"Invoice theme set to {theme_names.get(theme)}",
    }
@router.get("/settings/pos-gold-rate-source")
async def get_pos_gold_rate_source(current_user: dict = Depends(get_current_user)):
    setting = await database.db.settings.find_one({"key": "pos_gold_rate_source"})
    return {"source": setting.get("value", "cash") if setting else "cash"}
@router.put("/settings/pos-gold-rate-source")
async def set_pos_gold_rate_source(
    source: str = Query(..., pattern="^(cash|gst)$"),
    current_user: dict = Depends(require_admin),
):
    await database.db.settings.update_one(
        {"key": "pos_gold_rate_source"},
        {"$set": {"key": "pos_gold_rate_source", "value": source, "updated_by": current_user.get("username")}},
        upsert=True,
    )
    return {"source": source}

# ==================== AI PROVIDER (OpenAI-compatible) ====================
# Lets the owner point the AI/RAG stack at ANY OpenAI-compatible provider
# (NousResearch, OpenAI, Groq, local vLLM, ...) from the UI: base URL + API
# key + model chosen from the provider's live /v1/models list.
_AI_PROVIDER_KEY = "ai_provider"


def _mask_secret(secret: str) -> str:
    if not secret:
        return ""
    if len(secret) <= 8:
        return "*" * len(secret)
    return f"{secret[:4]}{'*' * 8}{secret[-4:]}"


async def _stored_ai_provider() -> dict:
    doc = await database.db.settings.find_one({"key": _AI_PROVIDER_KEY})
    return (doc or {}).get("value") or {}


def _normalize_base_url(url: str) -> str:
    """Accept a bare host or a full endpoint and always return the /v1 root."""
    value = (url or "").strip().rstrip("/")
    if not value:
        return ""
    if value.endswith("/chat/completions"):
        value = value[: -len("/chat/completions")]
    if value.endswith("/models"):
        value = value[: -len("/models")]
    if not value.endswith("/v1"):
        value = f"{value}/v1"
    return value


@router.get("/settings/ai-provider")
async def get_ai_provider(current_user: dict = Depends(require_admin)):
    """Current AI provider settings. The API key is never returned in full."""
    stored = await _stored_ai_provider()
    from app.config import Config

    base_url = stored.get("base_url") or (Config.OPENAI_BASE_URL or "")
    model = stored.get("model") or Config.OPENAI_RAG_FAST_MODEL
    embedding_model = stored.get("embedding_model") or ""
    api_key = stored.get("api_key") or (Config.OPENAI_API_KEY or "")
    return {
        "base_url": base_url,
        "model": model,
        "embedding_model": embedding_model,
        "api_key_masked": _mask_secret(api_key),
        "api_key_set": bool(api_key),
        "source": "settings" if stored.get("api_key") else ("env" if Config.OPENAI_API_KEY else "none"),
        "configured": bool(api_key and base_url),
    }


@router.get("/settings/whatsapp")
async def get_whatsapp_status(current_user: dict = Depends(require_admin)):
    """AiSensy connection status. Never returns the API key."""
    from app.config import Config
    from app.services.aisensy_service import aisensy_configured, aisensy_order_configured, aisensy_reminder_configured

    return {
        "enabled": aisensy_configured(),
        "sender_name": Config.AISENSY_SENDER_NAME,
        "payment_link_campaign": Config.AISENSY_PAYMENT_LINK_CAMPAIGN if aisensy_configured() else None,
        "reminder_campaign": Config.AISENSY_REMINDER_CAMPAIGN or None,
        "reminders_ready": aisensy_reminder_configured(),
        "order_campaign": Config.AISENSY_ORDER_CAMPAIGN or None,
        "orders_ready": aisensy_order_configured(),
        "api_key_set": bool(Config.AISENSY_API_KEY),
    }


class AIProviderUpdate(BaseModel):
    base_url: Optional[str] = Field(None, max_length=300)
    model: Optional[str] = Field(None, max_length=200)
    embedding_model: Optional[str] = Field(None, max_length=200)
    api_key: Optional[str] = Field(None, max_length=400)


@router.put("/settings/ai-provider")
async def set_ai_provider(
    body: AIProviderUpdate,
    current_user: dict = Depends(require_admin),
):
    """Save base URL / model / API key. Send api_key="" to clear it."""
    stored = await _stored_ai_provider()
    if body.base_url is not None:
        stored["base_url"] = _normalize_base_url(body.base_url)
    if body.model is not None:
        stored["model"] = body.model.strip()
    if body.embedding_model is not None:
        stored["embedding_model"] = body.embedding_model.strip()
    if body.api_key is not None:
        stored["api_key"] = body.api_key.strip()
    stored["updated_by"] = current_user.get("username")
    stored["updated_at"] = get_ist_now_isoformat()

    await database.db.settings.update_one(
        {"key": _AI_PROVIDER_KEY},
        {"$set": {"key": _AI_PROVIDER_KEY, "value": stored, "updated_by": current_user.get("username")}},
        upsert=True,
    )
    invalidate_ai_provider_cache()
    return await get_ai_provider(current_user)


@router.post("/settings/ai-provider/models")
async def list_ai_provider_models(
    base_url: Optional[str] = Query(None, description="Override base URL (else uses saved)"),
    current_user: dict = Depends(require_admin),
):
    """Fetch the provider's live model list (works with NousResearch's 430+)."""
    stored = await _stored_ai_provider()
    from app.config import Config

    root = _normalize_base_url(base_url or stored.get("base_url") or Config.OPENAI_BASE_URL or "")
    api_key = stored.get("api_key") or Config.OPENAI_API_KEY or ""
    if not root:
        raise HTTPException(status_code=400, detail="Enter the API URL first (e.g. https://inference-api.nousresearch.com/v1)")
    if not api_key:
        raise HTTPException(status_code=400, detail="Enter the API key first")

    url = f"{root}/models"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            response = await client.get(url, headers={"Authorization": f"Bearer {api_key}"})
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach {url}: {exc}") from exc

    if response.status_code == 401:
        raise HTTPException(status_code=401, detail="Provider rejected the API key (401 Unauthorized)")
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"Provider returned {response.status_code} for {url}")

    try:
        payload = response.json()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="Provider did not return JSON") from exc

    raw = payload.get("data") if isinstance(payload, dict) else None
    if raw is None and isinstance(payload, list):
        raw = payload
    if not isinstance(raw, list):
        raise HTTPException(status_code=502, detail="Unexpected response shape from provider")

    models = []
    for entry in raw:
        if isinstance(entry, dict):
            model_id = entry.get("id") or entry.get("name")
        else:
            model_id = str(entry)
        if model_id:
            models.append({"id": str(model_id)})
    models.sort(key=lambda m: m["id"].lower())
    return {"base_url": root, "count": len(models), "models": models}


@router.post("/settings/ai-provider/test")
async def test_ai_provider(current_user: dict = Depends(require_admin)):
    """Send a tiny completion to confirm the provider + model actually work."""
    stored = await _stored_ai_provider()
    from app.config import Config

    root = _normalize_base_url(stored.get("base_url") or Config.OPENAI_BASE_URL or "")
    api_key = stored.get("api_key") or Config.OPENAI_API_KEY or ""
    model = stored.get("model") or Config.OPENAI_RAG_FAST_MODEL
    if not (root and api_key and model):
        raise HTTPException(status_code=400, detail="Set the URL, key and model before testing")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(45.0, connect=10.0)) as client:
            response = await client.post(
                f"{root}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": "Reply with the single word: ok"}],
                    "max_tokens": 5,
                },
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach provider: {exc}") from exc

    if response.status_code == 401:
        raise HTTPException(status_code=401, detail="Provider rejected the API key (401)")
    if response.is_error:
        detail = response.text[:200]
        raise HTTPException(status_code=502, detail=f"Provider error {response.status_code}: {detail}")

    try:
        data = response.json()
        reply = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
    except (ValueError, AttributeError, IndexError):
        reply = ""
    return {"ok": True, "model": model, "reply": (reply or "").strip()[:80]}
