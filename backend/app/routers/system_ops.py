"""
System Ops API — read-only server telemetry for the System Ops Portal.

Serves what collect_server_snapshot.sh gathers on the host (Docker state,
disk, memory, cron inventory, backup status). Admin-only. No mutations.

Issue 6 fix: backup health here is REAL — derived from last_backup.json
(written by backup_mongo.sh v2) plus the actual newest archive on disk.
"""
import json
import logging
import os
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from app.dependencies import require_role
from app.models.user import UserRole
from app.utils.datetime_utils import get_ist_now_isoformat

router = APIRouter()

SNAPSHOT_FILE = os.environ.get("OPS_SNAPSHOT_FILE", "/host-ops/server_snapshots/snapshot.json")
SNAPSHOT_RAW_FILE = os.environ.get("OPS_SNAPSHOT_RAW_FILE", "/host-ops/server_snapshots/snapshot.raw.txt")
BACKUP_STATUS_FILE = os.environ.get("OPS_BACKUP_STATUS_FILE", "/host-ops/backups/last_backup.json")
BACKUP_ROOT = os.environ.get("OPS_BACKUP_ROOT", "/host-ops/backups")
# A backup older than this many hours is treated as failing (cron runs daily)
STALE_BACKUP_HOURS = 26


def _read_json(path: str) -> Optional[dict]:
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return None
    except (json.JSONDecodeError, OSError) as e:
        logging.warning(f"system_ops: could not parse {path}: {e}")
        return None


def _parse_utc(ts: str) -> Optional[datetime]:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None


def _newest_archive_dir() -> Optional[str]:
    """Newest YYYYMMDD folder under BACKUP_ROOT that contains a real archive."""
    try:
        candidates = [
            d for d in os.listdir(BACKUP_ROOT)
            if len(d) == 8 and d.isdigit() and d.startswith("2026")
        ]
    except OSError:
        return None
    for d in sorted(candidates, reverse=True):
        try:
            for name in os.listdir(os.path.join(BACKUP_ROOT, d)):
                if name.endswith(".gz") and name.startswith("navrang-"):
                    return d
        except OSError:
            continue
    return None


def _backup_health() -> dict:
    """
    Single source of truth for backup health, used by /health-summary.
    Combines last_backup.json (script v2 status) with the newest archive on disk.
    """
    status_doc = _read_json(BACKUP_STATUS_FILE) or {}
    newest_dir = _newest_archive_dir()

    status = status_doc.get("status") or ("unknown" if not newest_dir else "unknown")
    ts = status_doc.get("timestamp")
    detail = status_doc.get("detail") or ""

    now = datetime.now(timezone.utc)
    age_hours: Optional[float] = None
    ref_ts = _parse_utc(ts)

    # Fall back to folder date (pre-v2 backups have no status file)
    if ref_ts is None and newest_dir:
        try:
            ref_ts = datetime.strptime(newest_dir, "%Y%m%d").replace(hour=20, minute=30, tzinfo=timezone.utc)
        except ValueError:
            ref_ts = None
    if ref_ts:
        age_hours = round((now - ref_ts).total_seconds() / 3600.0, 1)

    if status == "success" and age_hours is not None and age_hours <= STALE_BACKUP_HOURS:
        health = "ok"
    elif age_hours is not None and age_hours > STALE_BACKUP_HOURS:
        health = "stale"
    elif status == "failure":
        health = "failing"
    else:
        health = "unknown"

    return {
        "health": health,
        "last_status": status,
        "last_run_at": ts,
        "last_run_age_hours": age_hours,
        "newest_archive_day": newest_dir,
        "detail": detail[:300],
        "r2_uploaded": status_doc.get("r2_uploaded") == "true",
        "size_bytes": status_doc.get("size_bytes"),
    }


@router.get("/health-summary")
async def system_ops_health_summary(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """
    Real backup health + quick overall status. This endpoint cannot lie:
    it derives everything from last_backup.json and the newest archive on disk.
    """
    b = _backup_health()
    snap = _read_json(SNAPSHOT_FILE) or {}
    return {
        "checked_at": get_ist_now_isoformat(),
        "backup": b,
        "overall": "ok" if b["health"] == "ok" and (snap.get("docker_containers") is not None) else ("degraded" if b["health"] != "ok" else "unknown"),
        "snapshot_present": bool(snap),
    }


@router.get("/snapshot")
async def system_ops_snapshot(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Latest server snapshot: Docker containers, disk, memory, load, backups."""
    snap = _read_json(SNAPSHOT_FILE)
    if snap is None:
        raise HTTPException(
            status_code=404,
            detail="No server snapshot found. Ensure collect_server_snapshot.sh cron is installed on the host.",
        )
    snap["backup"] = _backup_health()
    return snap


@router.get("/cron")
async def system_ops_cron(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Active crontab lines (root + ubuntu). Secrets are never stored by the collector."""
    try:
        with open(SNAPSHOT_RAW_FILE) as f:
            raw = f.read()
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="snapshot.raw.txt not found (collector not installed?)")
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"could not read snapshot: {e}")

    sections = {"root": [], "ubuntu": []}
    current = None
    for line in raw.splitlines():
        s = line.strip()
        if s.startswith("# --- root"):
            current = "root"
            continue
        if s.startswith("# --- ubuntu"):
            current = "ubuntu"
            continue
        if s.startswith("#") or not s:
            continue
        if current:
            sections[current].append(s)
    snap = _read_json(SNAPSHOT_FILE) or {}
    return {"collected_at": snap.get("collected_at"), "cron": sections}


@router.get("/disk")
async def system_ops_disk(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Filesystem usage."""
    snap = _read_json(SNAPSHOT_FILE)
    if snap is None:
        raise HTTPException(status_code=404, detail="No server snapshot found.")
    return {"collected_at": snap.get("collected_at"), "filesystems": snap.get("disk", []), "memory": snap.get("memory"), "load_1m": snap.get("load_1m"), "uptime_seconds": snap.get("uptime_seconds")}


@router.get("/consistency")
async def system_ops_consistency(_: dict = Depends(require_role([UserRole.ADMIN]))):
    """Book-consistency results from the nightly scheduler job (Issue 3).

    Reads the newest system_consistency_checks document written by
    run_book_consistency_check. healthy=true means every sold stock item
    traces to a live invoice (or an audit-confirmed IE1 clear).
    """
    from app import database

    latest = await database.db.system_consistency_checks.find_one(
        sort=[("checked_at", -1)]
    )
    if latest is None:
        raise HTTPException(
            status_code=404,
            detail="No consistency check has run yet (nightly job at 03:30 IST).",
        )
    latest.pop("_id", None)
    return latest
