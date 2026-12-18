"""Persistence and aggregation for per-route HTTP latency rollups."""

import logging
import math
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)

ROLLUP_COLLECTION = "perf_latency_rollups"
ROLLUP_WINDOW_SECONDS = 300
ROLLUP_TTL_SECONDS = 21 * 86400

_DEFAULT_BUCKET_EDGES_MS = (5.0, 10.0, 25.0, 50.0, 100.0, 250.0, 500.0, 1000.0, 2500.0, 5000.0, 10000.0)
_ttl_index_ensured = False


def _bucket_edges_ms():
    """Lazily resolve the bucket edges from the middleware module."""
    try:
        from app.middleware.latency_metrics import LATENCY_BUCKET_EDGES_MS
        return tuple(LATENCY_BUCKET_EDGES_MS)
    except Exception:
        return _DEFAULT_BUCKET_EDGES_MS


def latency_percentiles(buckets, count: int, max_ms: float) -> dict:
    """Nearest-rank percentiles from a cumulative histogram of duration buckets.

    Bucket i covers durations <= LATENCY_BUCKET_EDGES_MS[i]; the overflow
    bucket (index == len(edges)) is represented by max_ms.
    """
    if not buckets or not count or count <= 0:
        return {"p50_ms": 0.0, "p95_ms": 0.0, "p99_ms": 0.0}

    if isinstance(buckets, dict):
        items = list(buckets.items())
    else:
        items = list(buckets)

    merged: dict[int, int] = {}
    for pair in items:
        try:
            idx, cnt = int(pair[0]), int(pair[1])
        except (TypeError, ValueError, IndexError):
            continue
        if cnt <= 0:
            continue
        merged[idx] = merged.get(idx, 0) + cnt

    if not merged:
        return {"p50_ms": 0.0, "p95_ms": 0.0, "p99_ms": 0.0}

    edges = _bucket_edges_ms()
    ordered = sorted(merged.items())

    def representative(idx: int) -> float:
        if idx < len(edges):
            return float(edges[idx])
        return float(max_ms)

    def percentile(p: float) -> float:
        rank = max(1, math.ceil((p / 100.0) * count))
        cumulative = 0
        last_value = representative(ordered[-1][0])
        for idx, cnt in ordered:
            cumulative += cnt
            if cumulative >= rank:
                return representative(idx)
        return last_value

    return {
        "p50_ms": percentile(50),
        "p95_ms": percentile(95),
        "p99_ms": percentile(99),
    }


async def flush_latency_rollups(db) -> int:
    """Drain the middleware delta snapshot and persist one rollup document."""
    global _ttl_index_ensured

    try:
        from app.middleware.latency_metrics import snapshot_delta
    except Exception as exc:
        logger.debug("latency_metrics unavailable; skipping rollup flush: %s", exc)
        return 0

    try:
        snapshot = snapshot_delta()
    except Exception as exc:
        logger.warning("latency snapshot_delta failed: %s", exc)
        return 0

    if not snapshot:
        return 0

    collection = db[ROLLUP_COLLECTION]

    if not _ttl_index_ensured:
        try:
            await collection.create_index(
                "ts",
                expireAfterSeconds=ROLLUP_TTL_SECONDS,
                background=True,
            )
            _ttl_index_ensured = True
        except Exception as exc:
            logger.debug("Could not ensure latency rollup TTL index: %s", exc)

    doc = {
        "ts": datetime.now(timezone.utc),
        "window_seconds": ROLLUP_WINDOW_SECONDS,
        "routes": snapshot,
    }

    try:
        await collection.insert_one(doc)
    except Exception as exc:
        logger.warning("Failed to persist latency rollup: %s", exc)
        return 0

    return len(snapshot)


def _merge_buckets(target: dict[int, int], buckets) -> None:
    if not buckets:
        return
    pairs = list(buckets.items()) if isinstance(buckets, dict) else list(buckets)
    for pair in pairs:
        try:
            idx, cnt = int(pair[0]), int(pair[1])
        except (TypeError, ValueError, IndexError):
            continue
        if cnt <= 0:
            continue
        target[idx] = target.get(idx, 0) + cnt


async def aggregate_latency(db, hours: int = 24, min_count: int = 1) -> list[dict]:
    """Aggregate persisted rollups over the last `hours` into per-route stats."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
    docs = await db[ROLLUP_COLLECTION].find({"ts": {"$gte": cutoff}}).to_list(length=None)

    agg: dict[tuple[str, str], dict] = {}
    for doc in docs or []:
        for route_doc in doc.get("routes") or []:
            try:
                method = str(route_doc.get("method") or "")
                route = str(route_doc.get("route") or "")
                count = int(route_doc.get("count") or 0)
                sum_ms = float(route_doc.get("sum_ms") or 0.0)
                max_ms = float(route_doc.get("max_ms") or 0.0)
                errors = int(route_doc.get("errors") or 0)
            except (TypeError, ValueError):
                continue
            if count <= 0:
                continue

            key = (method, route)
            entry = agg.get(key)
            if entry is None:
                entry = {
                    "method": method,
                    "route": route,
                    "count": 0,
                    "sum_ms": 0.0,
                    "max_ms": 0.0,
                    "errors": 0,
                    "buckets": {},
                }
                agg[key] = entry

            entry["count"] += count
            entry["sum_ms"] += sum_ms
            entry["max_ms"] = max(entry["max_ms"], max_ms)
            entry["errors"] += errors
            _merge_buckets(entry["buckets"], route_doc.get("buckets"))

    results = []
    for entry in agg.values():
        count = entry["count"]
        if count < min_count:
            continue
        pct = latency_percentiles(entry["buckets"], count, entry["max_ms"])
        results.append({
            "method": entry["method"],
            "route": entry["route"],
            "count": count,
            "avg_ms": round(entry["sum_ms"] / count, 3),
            "max_ms": round(entry["max_ms"], 3),
            "p50_ms": round(pct["p50_ms"], 3),
            "p95_ms": round(pct["p95_ms"], 3),
            "p99_ms": round(pct["p99_ms"], 3),
            "errors": entry["errors"],
        })

    results.sort(key=lambda r: (-r["p95_ms"], r["route"]))
    return results
