"""
Per-Route Latency Metrics Middleware

Pure-ASGI middleware that accumulates a Prometheus-style histogram of request
latencies per (method, route template). A rollup service periodically drains
the in-memory registry via ``snapshot_delta()`` and persists the deltas to
MongoDB so p50/p95/p99 can be computed over days/weeks.

Design notes:
- Pure ASGI (no BaseHTTPMiddleware buffering): wraps ``send`` only to observe
  the response status; every message passes through unchanged.
- Bounded memory: a fixed bucket layout and one registry entry per
  (method, route template). Unmatched requests are bucketed as "unmatched",
  NEVER by raw URL path, so scanners cannot grow the registry.
- Near-zero overhead: no per-request logging (debug only when an anomaly is
  detected) and one lock acquisition per completed request.
"""

import bisect
import logging
import threading
import time
from typing import Optional

logger = logging.getLogger(__name__)

# Ascending upper bounds in milliseconds. Bucket i covers durations <= edge[i];
# durations above the last edge go to the overflow bucket index len(edges).
LATENCY_BUCKET_EDGES_MS: tuple[float, ...] = (
    1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 30, 40, 50, 65, 80, 100, 130,
    160, 200, 250, 300, 400, 500, 650, 800, 1000, 1300, 1600, 2000, 2500,
    3000, 4000, 5000, 6500, 8000, 10000, 15000, 20000, 30000, 60000,
)

_OVERFLOW_BUCKET = len(LATENCY_BUCKET_EDGES_MS)

_lock = threading.Lock()
_entries: dict[tuple[str, str], dict] = {}


def bucket_index(duration_ms: float) -> int:
    """Return the histogram bucket index for a duration in milliseconds."""
    return bisect.bisect_left(LATENCY_BUCKET_EDGES_MS, duration_ms)


def record_request(
    method: str,
    route: str,
    duration_ms: float,
    status_code: Optional[int] = None,
) -> None:
    """Accumulate one completed request into the in-memory registry."""
    duration_ms = float(duration_ms)
    with _lock:
        key = (method, route)
        entry = _entries.get(key)
        if entry is None:
            entry = {
                "count": 0,
                "sum_ms": 0.0,
                "max_ms": 0.0,
                "errors": 0,
                "buckets": {},
            }
            _entries[key] = entry
        entry["count"] += 1
        entry["sum_ms"] += duration_ms
        if duration_ms > entry["max_ms"]:
            entry["max_ms"] = duration_ms
        if status_code is not None and status_code >= 500:
            entry["errors"] += 1
        bucket = bucket_index(duration_ms)
        entry["buckets"][bucket] = entry["buckets"].get(bucket, 0) + 1


def snapshot_delta() -> list[dict]:
    """Atomically take and clear all accumulated counts since the last call."""
    global _entries
    with _lock:
        if not _entries:
            return []
        entries = _entries
        _entries = {}

    snapshot = []
    for (method, route) in sorted(entries):
        entry = entries[(method, route)]
        snapshot.append(
            {
                "method": method,
                "route": route,
                "count": entry["count"],
                "sum_ms": round(entry["sum_ms"], 3),
                "max_ms": round(entry["max_ms"], 3),
                "errors": entry["errors"],
                "buckets": [
                    [idx, count] for idx, count in sorted(entry["buckets"].items())
                ],
            }
        )
    return snapshot


def reset_latency_metrics() -> None:
    """Clear the in-memory registry (tests / process reset)."""
    global _entries
    with _lock:
        _entries = {}


class LatencyMetricsMiddleware:
    """Pure-ASGI middleware recording per-route latency histograms."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        status_code: Optional[int] = None

        async def send_wrapper(message):
            nonlocal status_code
            if status_code is None and message.get("type") == "http.response.start":
                status_code = message.get("status")
            await send(message)

        start = time.perf_counter()
        try:
            await self.app(scope, receive, send_wrapper)
        except Exception:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            record_request(
                scope.get("method", "?"),
                self._route_label(scope),
                elapsed_ms,
                500,
            )
            raise

        elapsed_ms = (time.perf_counter() - start) * 1000.0
        record_request(
            scope.get("method", "?"),
            self._route_label(scope),
            elapsed_ms,
            status_code,
        )

    @staticmethod
    def _route_label(scope) -> str:
        return getattr(scope.get("route"), "path", None) or "unmatched"
