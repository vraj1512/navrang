"""
Tuftech API Credits Dashboard — admin-only proxy + persistent tracking.
Proxies billing/usage and models endpoints server-side so the key never reaches
the browser. Background asyncio task polls every 60s and folds deltas into
MongoDB. All endpoints require admin role.
"""
import asyncio
import logging
import time
import datetime
import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.config import Config
from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.utils.datetime_utils import get_ist_now_isoformat, get_ist_now

router = APIRouter(tags=["Tuftech Credits"])
log = logging.getLogger(__name__)

UPSTREAM = "https://api.tuftech.org"
USAGE_PATH = "/dashboard/billing/usage"
MODELS_PATH = "/v1/models"
POLL_SECONDS = 60
SNAPSHOT_CAP = 3000
CREDIT_TO_USD = 0.01

_poller_task: asyncio.Task | None = None


# ─── upstream proxy ────────────────────────────────────────────────────────────

async def _fetch_upstream(path: str) -> dict:
    key = Config.TUFTECH_API_KEY
    if not key:
        raise HTTPException(503, "TUFTECH_API_KEY not configured on server")
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            r = await client.get(
                UPSTREAM + path,
                headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
            )
            r.raise_for_status()
            return r.json()
    except httpx.HTTPStatusError as e:
        raise HTTPException(e.response.status_code, f"Upstream error: {e.response.text[:200]}")
    except Exception as e:
        raise HTTPException(502, f"Upstream unreachable: {e}")


# ─── MongoDB tracking helpers ──────────────────────────────────────────────────

async def _get_state() -> dict:
    doc = await database.db.tuftech_state.find_one({"_id": "singleton"})
    if doc is None:
        doc = {
            "_id": "singleton",
            "first_ts": None,
            "first_total": None,
            "last_total": None,
            "last_ts": None,
            "current_project": "general",
            "models_last": {},
            "models_total": {},
            "projects": {},
            "daily": {},
        }
        await database.db.tuftech_state.insert_one(doc)
    return doc


async def record_sample(usage: dict) -> None:
    total = usage.get("total_usage")
    if total is None:
        return
    now = time.time()
    today = get_ist_now().date().isoformat()
    models = {m["model_name"]: float(m.get("usage") or 0.0)
              for m in usage.get("model_usage", []) if m.get("model_name")}
    try:
        state = await _get_state()
        if state["first_total"] is None:
            await database.db.tuftech_state.update_one(
                {"_id": "singleton"},
                {"$set": {
                    "first_ts": now, "first_total": total,
                    "last_total": total, "last_ts": now,
                    "models_last": models,
                }},
            )
            await database.db.tuftech_snapshots.insert_one({"ts": now, "total": total})
            return

        delta = total - (state["last_total"] or total)
        if delta < 0:
            delta = 0.0
            await database.db.tuftech_state.update_one(
                {"_id": "singleton"}, {"$set": {"first_total": total}}
            )

        set_fields: dict = {"last_total": total, "last_ts": now}
        inc_fields: dict = {}

        if delta > 0:
            proj = state.get("current_project") or "general"
            day_credits_key = f"daily.{today}.credits"
            day_proj_key = f"daily.{today}.by_project.{proj}"
            inc_fields[day_credits_key] = delta
            inc_fields[day_proj_key] = delta
            inc_fields[f"projects.{proj}"] = delta

            for name, cur in models.items():
                base = state.get("models_last", {}).get(name)
                if base is None:
                    continue
                dm = cur - base
                if dm > 0:
                    inc_fields[f"daily.{today}.by_model.{name}"] = dm
                    inc_fields[f"models_total.{name}"] = dm

        for name, cur in models.items():
            set_fields[f"models_last.{name}"] = cur

        update: dict = {"$set": set_fields}
        if inc_fields:
            update["$inc"] = inc_fields
        await database.db.tuftech_state.update_one({"_id": "singleton"}, update)

        last_snap = await database.db.tuftech_snapshots.find_one(
            sort=[("ts", -1)]
        )
        should_store = (
            delta > 0
            or last_snap is None
            or (now - last_snap["ts"]) >= 300
        )
        if should_store:
            await database.db.tuftech_snapshots.insert_one({"ts": now, "total": total})
            count = await database.db.tuftech_snapshots.count_documents({})
            if count > SNAPSHOT_CAP:
                oldest = await database.db.tuftech_snapshots.find_one(sort=[("ts", 1)])
                if oldest:
                    await database.db.tuftech_snapshots.delete_one({"_id": oldest["_id"]})
    except Exception as exc:
        log.warning("tuftech tracking error: %s", exc)


async def history_payload() -> dict:
    state = await _get_state()
    snaps_raw = await database.db.tuftech_snapshots.find(
        {}, {"_id": 0, "ts": 1, "total": 1}, sort=[("ts", 1)]
    ).to_list(SNAPSHOT_CAP)
    first = state.get("first_total")
    last = state.get("last_total")
    return {
        "first_ts": state.get("first_ts"),
        "last_ts": state.get("last_ts"),
        "current_project": state.get("current_project") or "general",
        "since_tracked_credits": (last - first) if (first and last) else 0.0,
        "snapshots": [[s["ts"], s["total"]] for s in snaps_raw],
        "daily": state.get("daily") or {},
        "projects": state.get("projects") or {},
        "models_total": state.get("models_total") or {},
    }


# ─── background poller ─────────────────────────────────────────────────────────

async def _poller_loop() -> None:
    await asyncio.sleep(5)
    while True:
        try:
            key = Config.TUFTECH_API_KEY
            if key:
                async with httpx.AsyncClient(timeout=30.0) as client:
                    r = await client.get(
                        UPSTREAM + USAGE_PATH,
                        headers={"Authorization": f"Bearer {key}"},
                    )
                    if r.status_code == 200:
                        await record_sample(r.json())
        except Exception as exc:
            log.debug("tuftech poller tick error: %s", exc)
        await asyncio.sleep(POLL_SECONDS)


def start_poller() -> None:
    global _poller_task
    if Config.TUFTECH_API_KEY and _poller_task is None:
        _poller_task = asyncio.create_task(_poller_loop())
        log.info("tuftech credit poller started (every %ss)", POLL_SECONDS)


# ─── endpoints ────────────────────────────────────────────────────────────────

class ProjectBody(BaseModel):
    label: str


@router.get("/tuftech/usage")
async def tuftech_usage(_: dict = Depends(require_role([UserRole.ADMIN]))):
    return await _fetch_upstream(USAGE_PATH)


@router.get("/tuftech/models")
async def tuftech_models(_: dict = Depends(require_role([UserRole.ADMIN]))):
    return await _fetch_upstream(MODELS_PATH)


@router.get("/tuftech/history")
async def tuftech_history(_: dict = Depends(require_role([UserRole.ADMIN]))):
    return await history_payload()


@router.post("/tuftech/project")
async def tuftech_set_project(
    body: ProjectBody,
    _: dict = Depends(require_role([UserRole.ADMIN])),
):
    label = (body.label or "").strip()[:40] or "general"
    await database.db.tuftech_state.update_one(
        {"_id": "singleton"},
        {"$set": {"current_project": label}},
        upsert=True,
    )
    return {"ok": True, "current_project": label}
