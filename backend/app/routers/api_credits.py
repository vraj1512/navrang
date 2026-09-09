"""AI provider credit viewer with manual project attribution.

The module has no background polling and no model/completion calls. The provider
key stays on the backend; explicit admin refreshes may save provider deltas by
IST day, project, and model for future attribution.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import logging
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.config import Config
from app.database import get_database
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



router = APIRouter(prefix="/api-credits", tags=["API Credits"])
log = logging.getLogger(__name__)

LEGACY_COLLECTIONS = ("tuftech_state", "tuftech_snapshots")
TRACKER_COLLECTION = "api_credit_project_tracker"
TRACKER_ID = "singleton"


def _utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def _ist_day() -> str:
    return dt.datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()


def _project_name(value: Any) -> str:
    cleaned = " ".join(str(value or "").split()).strip()
    return cleaned[:60] or "general"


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


def _decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _usd(value: Any, places: int = 6) -> float | None:
    amount = _decimal(value)
    unit = _decimal(Config.API_CREDITS_PROVIDER_UNIT_USD)
    if amount is None or unit is None:
        return None
    quantizer = Decimal("1").scaleb(-places)
    return float((amount * unit).quantize(quantizer, rounding=ROUND_HALF_UP))


def _cash_equivalent(api_credit_usd: float | None, places: int = 6) -> float | None:
    credit_bundle = _decimal(Config.API_CREDITS_PACKAGE_CREDIT_USD)
    cash_bundle = _decimal(Config.API_CREDITS_PACKAGE_CASH_USD)
    credit_amount = _decimal(api_credit_usd)
    if not credit_bundle or credit_bundle <= 0 or cash_bundle is None or credit_amount is None:
        return None
    quantizer = Decimal("1").scaleb(-places)
    return float((credit_amount * cash_bundle / credit_bundle).quantize(quantizer, rounding=ROUND_HALF_UP))


def _money_summary(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict):
        return {"unit_usd": _usd(1), "api_credit_usd": {}, "cash_equivalent_usd": {}}

    def first_value(*keys: str) -> Any:
        for key in keys:
            value = data.get(key)
            if value is not None:
                return value
        return None

    values = {
        "total_usage": first_value("total_usage", "usage", "spent"),
        "remaining": first_value("remaining", "remaining_credit", "balance", "credits"),
        "total_quota": first_value("total_quota", "limit"),
    }
    api_credit_usd = {key: _usd(value) for key, value in values.items() if value is not None}
    return {
        "unit_usd": _usd(1),
        "api_credit_usd": api_credit_usd,
        "cash_equivalent_usd": {
            key: _cash_equivalent(value) for key, value in api_credit_usd.items()
        },
        "package": {
            "api_credit_usd": Config.API_CREDITS_PACKAGE_CREDIT_USD,
            "cash_usd": Config.API_CREDITS_PACKAGE_CASH_USD,
        },
    }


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
        api_credit_usd = _usd(item.get("usage"))
        tokens = item.get("tokens")
        token_count = _decimal(tokens)
        request_count = _decimal(item.get("count"))
        rows.append(
            {
                "model_name": str(name),
                "usage": item.get("usage"),
                "count": item.get("count"),
                "tokens": tokens,
                "api_credit_usd": api_credit_usd,
                "cash_equivalent_usd": _cash_equivalent(api_credit_usd),
                "cost_per_request_usd": (
                    round(api_credit_usd / float(request_count), 6)
                    if api_credit_usd is not None and request_count is not None and request_count > 0
                    else None
                ),
                "effective_cost_per_million_tokens_usd": (
                    round(api_credit_usd / float(token_count) * 1_000_000, 6)
                    if api_credit_usd is not None and token_count is not None and token_count > 0
                    else None
                ),
            }
        )

    return sorted(rows, key=lambda row: float(row.get("usage") or 0), reverse=True)


def _provider_model_usage(data: Any) -> dict[str, Decimal]:
    if not isinstance(data, dict) or not isinstance(data.get("model_usage"), list):
        return {}
    values: dict[str, Decimal] = {}
    for item in data["model_usage"]:
        if not isinstance(item, dict):
            continue
        name = item.get("model_name") or item.get("model") or item.get("id")
        usage = _decimal(item.get("usage"))
        if name and usage is not None:
            values[str(name)] = usage
    return values


def _new_tracker_state() -> dict[str, Any]:
    return {
        "_id": TRACKER_ID,
        "active_project": "general",
        "baseline_total_usage": None,
        "baseline_models": [],
        "projects": [],
        "daily": [],
        "updated_at": _utc_now(),
    }


def _usage_record_payload(record: dict[str, Any], *, include_date: bool = False) -> dict[str, Any]:
    if include_date:
        projects = [
            _usage_record_payload(project)
            for project in sorted(
                [project for project in record.get("projects") or [] if isinstance(project, dict) and project.get("name")],
                key=lambda project: float(project.get("usage") or 0),
                reverse=True,
            )
        ]
        total_usage = sum(Decimal(str(project["usage"])) for project in projects)
        return {
            "date": record["date"],
            "usage": float(total_usage),
            "api_credit_usd": _usd(total_usage),
            "cash_equivalent_usd": _cash_equivalent(_usd(total_usage)),
            "projects": projects,
            "updated_at": record.get("updated_at"),
        }

    models = sorted(
        [model for model in record.get("models") or [] if isinstance(model, dict) and model.get("model_name")],
        key=lambda model: float(model.get("usage") or 0),
        reverse=True,
    )
    payload = {
        "name": record["name"],
        "usage": float(record.get("usage") or 0),
        "api_credit_usd": _usd(record.get("usage")),
        "cash_equivalent_usd": _cash_equivalent(_usd(record.get("usage"))),
        "models": [
            {
                "model_name": model["model_name"],
                "usage": float(model.get("usage") or 0),
                "api_credit_usd": _usd(model.get("usage")),
                "cash_equivalent_usd": _cash_equivalent(_usd(model.get("usage"))),
            }
            for model in models
        ],
        "updated_at": record.get("updated_at"),
    }
    return payload


def _add_usage_delta(record: dict[str, Any], delta: Decimal, model_deltas: dict[str, Decimal], now: str) -> None:
    record["usage"] = float((_decimal(record.get("usage")) or Decimal("0")) + delta)
    model_records = {
        item.get("model_name"): item
        for item in record.get("models") or []
        if isinstance(item, dict) and item.get("model_name")
    }
    for name, model_delta in model_deltas.items():
        model = model_records.get(name)
        if model is None:
            model = {"model_name": name, "usage": 0.0}
            record.setdefault("models", []).append(model)
        model["usage"] = float((_decimal(model.get("usage")) or Decimal("0")) + model_delta)
    record["updated_at"] = now


def _tracker_payload(state: dict[str, Any], *, last_delta: Decimal | None = None, baseline_set: bool = False) -> dict[str, Any]:
    projects = sorted(
        [_usage_record_payload(project) for project in state.get("projects") or [] if isinstance(project, dict) and project.get("name")],
        key=lambda project: project["usage"],
        reverse=True,
    )
    daily = sorted(
        [_usage_record_payload(day, include_date=True) for day in state.get("daily") or [] if isinstance(day, dict) and day.get("date")],
        key=lambda day: day["date"],
        reverse=True,
    )
    return {
        "enabled": True,
        "active_project": _project_name(state.get("active_project")),
        "baseline_ready": state.get("baseline_total_usage") is not None,
        "last_refresh_delta": float(last_delta or 0),
        "last_refresh_api_credit_usd": _usd(last_delta or 0),
        "baseline_set": baseline_set,
        "projects": projects,
        "daily": daily,
    }


async def _get_tracker_state() -> tuple[Any, dict[str, Any]]:
    db = get_database()
    if db is None:
        return None, _new_tracker_state()
    state = await db[TRACKER_COLLECTION].find_one({"_id": TRACKER_ID})
    return db, state or _new_tracker_state()


async def _track_project_delta(data: Any) -> dict[str, Any]:
    db, state = await _get_tracker_state()
    if db is None:
        return {"enabled": False, "error": "Database is not connected", "projects": []}

    total_usage = _decimal(data.get("total_usage")) if isinstance(data, dict) else None
    if total_usage is None:
        return _tracker_payload(state)

    models = _provider_model_usage(data)
    previous_total = _decimal(state.get("baseline_total_usage"))
    now = _utc_now()

    if previous_total is None or total_usage < previous_total:
        state["baseline_total_usage"] = float(total_usage)
        state["baseline_models"] = [
            {"model_name": name, "usage": float(usage)} for name, usage in sorted(models.items())
        ]
        state["updated_at"] = now
        await db[TRACKER_COLLECTION].replace_one({"_id": TRACKER_ID}, state, upsert=True)
        return _tracker_payload(state, baseline_set=True)

    delta = total_usage - previous_total
    previous_models = {
        str(item.get("model_name")): _decimal(item.get("usage")) or Decimal("0")
        for item in state.get("baseline_models") or []
        if isinstance(item, dict) and item.get("model_name")
    }
    model_deltas = {
        name: usage - previous_models.get(name, Decimal("0"))
        for name, usage in models.items()
        if usage > previous_models.get(name, Decimal("0"))
    }

    if delta > 0:
        active_project = _project_name(state.get("active_project"))
        projects = state.setdefault("projects", [])
        project = next((item for item in projects if item.get("name") == active_project), None)
        if project is None:
            project = {"name": active_project, "usage": 0.0, "models": [], "updated_at": now}
            projects.append(project)
        _add_usage_delta(project, delta, model_deltas, now)

        day_name = _ist_day()
        daily = state.setdefault("daily", [])
        day = next((item for item in daily if item.get("date") == day_name), None)
        if day is None:
            day = {"date": day_name, "projects": [], "updated_at": now}
            daily.append(day)
        day_projects = day.setdefault("projects", [])
        day_project = next((item for item in day_projects if item.get("name") == active_project), None)
        if day_project is None:
            day_project = {"name": active_project, "usage": 0.0, "models": [], "updated_at": now}
            day_projects.append(day_project)
        _add_usage_delta(day_project, delta, model_deltas, now)
        day["updated_at"] = now

    state["baseline_total_usage"] = float(total_usage)
    state["baseline_models"] = [
        {"model_name": name, "usage": float(usage)} for name, usage in sorted(models.items())
    ]
    state["updated_at"] = now
    await db[TRACKER_COLLECTION].replace_one({"_id": TRACKER_ID}, state, upsert=True)
    return _tracker_payload(state, last_delta=delta)


async def _fetch_provider(path: str) -> dict[str, Any]:
    key = Config.API_CREDITS_API_KEY or Config.OPENAI_API_KEY
    if not key:
        return {"ok": False, "status_code": 503, "error": "Provider key is not configured"}

    try:
        url = _build_provider_url(path)
        async with httpx.AsyncClient(timeout=Config.API_CREDITS_TIMEOUT_SECONDS) as client:
            response = await client.get(
                url,
                headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
            )
    except HTTPException as exc:
        return {"ok": False, "status_code": exc.status_code, "error": str(exc.detail)}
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


@limiter.limit("60/minute")


@router.get("/summary")
async def api_credit_summary(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Return provider status and record an explicit-refresh project delta."""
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

    tracking = await _track_project_delta(usage_result.get("data")) if usage_result.get("ok") else {
        "enabled": False,
        "error": "Usage was not available for project tracking",
        "projects": [],
    }

    return {
        "enabled": True,
        "provider_host": _safe_provider_host(),
        "fetched_at": _utc_now(),
        "usage": {
            **usage_result,
            "metrics": _extract_usage_metrics(usage_result.get("data")),
            "money": _money_summary(usage_result.get("data")),
            "model_usage": _extract_model_usage(usage_result.get("data")),
        },
        "models": {
            **models_result,
            "summary": _extract_model_summary(models_result.get("data")),
        },
        "legacy_counts": legacy_counts,
        "tracking": tracking,
        "security": {
            "server_side_key_only": True,
            "background_poller": False,
            "stores_usage_history": True,
            "stores_project_totals": True,
            "calls_model_endpoints": False,
        },
    }


class ProjectBody(BaseModel):
    name: str


@limiter.limit("60/minute")


@router.put("/project")
async def set_active_project(
    body: ProjectBody,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    """Set the project used for future explicit-refresh provider deltas."""
    db, state = await _get_tracker_state()
    if db is None:
        raise HTTPException(503, "Database is not connected")
    state["active_project"] = _project_name(body.name)
    state["updated_at"] = _utc_now()
    await db[TRACKER_COLLECTION].replace_one({"_id": TRACKER_ID}, state, upsert=True)
    return _tracker_payload(state)


@limiter.limit("60/minute")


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