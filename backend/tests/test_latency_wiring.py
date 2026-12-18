"""Wiring checks for Step 4 per-route latency metrics.

Confirms the middleware sits just inside RealIPMiddleware (which must stay
outermost), the admin metrics route is registered under /api, and the
background flush loop is a coroutine function.
"""

from server import app, _latency_rollup_loop
from app.middleware.latency_metrics import LatencyMetricsMiddleware
from app.middleware.real_ip import RealIPMiddleware
from route_utils import effective_api_routes


def test_latency_middleware_registered_just_inside_real_ip():
    classes = [m.cls for m in app.user_middleware]
    assert classes[0] is RealIPMiddleware
    # RealIP is index 0; latency must be the next layer down (outermost after RealIP)
    assert classes[1] is LatencyMetricsMiddleware


def test_perf_latency_route_registered_under_api():
    matches = [
        r for r in effective_api_routes(app)
        if getattr(r, "path", None) == "/api/perf/latency"
    ]
    assert matches, "GET /api/perf/latency is not registered"
    assert "GET" in matches[0].methods


def test_latency_rollup_loop_is_coroutine_function():
    import inspect
    assert inspect.iscoroutinefunction(_latency_rollup_loop)
