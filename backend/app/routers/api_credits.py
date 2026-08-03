"""Read-only AI provider credit viewer.

This module is intentionally pull-only: no background polling, no database spend
attribution, and no model/completion calls. The provider API key stays on the
backend and is only used for explicit admin refreshes.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException

from app.config import Config
from app.database import get_database
from app.dependencies import require_role
from app.models.user import UserRole


router = APIRouter(prefix="/api-credits", tags=["API Credits"])
log = logging.getLogger(__name__)

LEGACY_COLLECTIONS = ("tuftech_state", "tuftech_snapshots")


def _utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def _provider_root() -> str | None:
    raw = (Config.API_CREDITS_BASE_URL or "").strip()
    if not raw and Config.OPENAI_COMPATIBLE_BASE_URL_ENABLED:
        raw = (Config.OPENAI_BASE_URL or "").strip()
    if not raw:
        return None

    parsed = urlparse(raw)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None

    path = parsed.path.rstrip("/")
    if path.endswith("/v1"):
        path = path[:-3].rstrip("/")

    return parsed._replace(path=path, params="", query="", fragment="").geturl().rstrip("/")


def _safe_provider_host() -> str | None:
    root = _provider_root()
    if not root:
        return None
    parsed = urlparse(root)
    return parsed.netloc or None


def _build_provider_url(path: str) -> str:
    root = _provider_root()
    if not root:
        raise HTTPException(503, "API credit provider URL is not configured")

    clean_path = (path or "").strip()
    if not clean_path.startswith("/"):
        clean_path = "/" + clean_path
    return root + clean_path


def _redact(value: Any) -> Any:
    key = Config.API_CREDITS_API_KEY or Config.OPENAI_API_KEY or ""
    if isinstance(value, str):
        return value.replace(key, "[redacted]") if key else value
    if isinstance(value, list):
        return [_redact(item) for item in value]
    if isinstance(value, dict):
        return {k: _redact(v) for k, v in value.items() if "key" not in str(k).lower()}
    return value


def _extract_usage_metrics(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict):
        return {}
    candidates = {
        "total_usage": data.get("total_usage"),
        "usage": data.get("usage"),
        "balance": data.get("balance"),
        "remaining": data.get("remaining"),
        "remaining_credit": data.get("remaining_credit"),
        "credits": data.get("credits"),
        "spent": data.get("spent"),
        "limit": data.get("limit"),
        "total_quota": data.get("total_quota"),
    }
    return {key: value for key, value in candidates.items() if value is not None}


def _extract_model_summary(data: Any) -> dict[str, Any]:
    models = []
    if isinstance(data, dict):
        if isinstance(data.get("data"), list):
            models = data["data"]
        elif isinstance(data.get("models"), list):
            models = data["models"]
        elif isinstance(data.get("model_usage"), list):
            models = data["model_usage"]
    elif isinstance(data, list):
        models = data

    names = []
    for item in models:
        if isinstance(item, str):
            names.append(item)
        elif isinstance(item, dict):
            name = item.get("id") or item.get("model_name") or item.get("name")
            if name:
                names.append(str(name))
    unique_names = sorted(set(names))
    return {"count": len(unique_names), "names": unique_names}


def _extract_model_usage(data: Any) -> list[dict[str, Any]]:
    if not isinstance(data, dict) or not isinstance(data.get("model_usage"), list):
        return []

    rows: list[dict[str, Any]] = []
    for item in data["model_usage"]:
        if not isinstance(item, dict):
            continue
        name = item.get("model_name") or item.get("model") or item.get("id")
        if not name:
            continue
        rows.append(
            {
                "model_name": str(name),
                "usage": item.get("usage"),
                "count": item.get("count"),
                "tokens": item.get("tokens"),
            }
        )

    return sorted(rows, key=lambda row: float(row.get("usage") or 0), reverse=True)


async def _fetch_provider(path: str) -> dict[str, Any]:
    key = Config.API_CREDITS_API_KEY or Config.OPENAI_API_KEY
    if not key:
        raise HTTPException(503, "API credit provider key is not configured")

    url = _build_provider_url(path)
    try:
        async with httpx.AsyncClient(timeout=Config.API_CREDITS_TIMEOUT_SECONDS) as client:
            response = await client.get(
                url,
                headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
            )
    except Exception as exc:
        log.warning("API credits provider unreachable: %s", exc)
        return {"ok": False, "status_code": None, "error": "Provider unreachable"}

    if response.status_code >= 400:
        body = _redact(response.text[:300])
        return {
            "ok": False,
            "status_code": response.status_code,
            "error": "Provider returned an error",
            "detail": body,
        }

    try:
        data = response.json()
    except ValueError:
        return {"ok": False, "status_code": response.status_code, "error": "Provider returned non-JSON response"}

    return {"ok": True, "status_code": response.status_code, "data": _redact(data)}


async def _legacy_counts() -> dict[str, int]:
    db = get_database()
    if db is None:
        return {name: 0 for name in LEGACY_COLLECTIONS}
    counts: dict[str, int] = {}
    for name in LEGACY_COLLECTIONS:
        try:
            counts[name] = await db[name].count_documents({})
        except Exception:
            counts[name] = 0
    return counts


@router.get("/summary")
async def api_credit_summary(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Return current provider billing status without storing or attributing spend."""
    if not Config.API_CREDITS_ENABLED:
        return {
            "enabled": False,
            "provider_host": _safe_provider_host(),
            "fetched_at": _utc_now(),
            "usage": {"ok": False, "error": "API credit viewer is disabled"},
            "models": {"ok": False, "error": "API credit viewer is disabled"},
            "legacy_counts": await _legacy_counts(),
        }

    usage_result, models_result, legacy_counts = await asyncio.gather(
        _fetch_provider(Config.API_CREDITS_USAGE_PATH),
        _fetch_provider(Config.API_CREDITS_MODELS_PATH),
        _legacy_counts(),
    )

    return {
        "enabled": True,
        "provider_host": _safe_provider_host(),
        "fetched_at": _utc_now(),
        "usage": {
            **usage_result,
            "metrics": _extract_usage_metrics(usage_result.get("data")),
            "model_usage": _extract_model_usage(usage_result.get("data")),
        },
        "models": {
            **models_result,
            "summary": _extract_model_summary(models_result.get("data")),
        },
        "legacy_counts": legacy_counts,
        "security": {
            "server_side_key_only": True,
            "background_poller": False,
            "stores_usage_history": False,
            "calls_model_endpoints": False,
        },
    }


@router.delete("/legacy-data")
async def reset_legacy_credit_data(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Drop obsolete Tuftech tracker collections from the old credit module."""
    db = get_database()
    if db is None:
        raise HTTPException(503, "Database is not connected")

    before = await _legacy_counts()
    for name in LEGACY_COLLECTIONS:
        try:
            await db[name].drop()
        except Exception as exc:
            log.warning("Could not drop legacy API credit collection %s: %s", name, exc)
            raise HTTPException(500, "Could not reset legacy API credit data")
    return {"ok": True, "dropped": list(LEGACY_COLLECTIONS), "before": before, "after": await _legacy_counts()}
