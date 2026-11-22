"""Shared helper: enumerate the app's effective routes in registration order.

FastAPI >=0.160 stores included routers lazily as ``_IncludedRouter`` entries
in ``app.routes`` instead of copying flattened ``APIRoute`` objects with the
``include_router`` prefix baked in. Contract tests that inspect the route table
must expand those entries to see the real (method, path, handler) triples.

``effective_api_routes(app)`` yields simple records with ``path``, ``methods``,
``endpoint`` and ``body_field`` in the exact order FastAPI would match them.
On older FastAPI (flat ``app.routes``) it yields the APIRoute objects as-is.
"""
from types import SimpleNamespace

from fastapi.routing import APIRoute

try:  # FastAPI >=0.160 lazy router inclusion
    from fastapi.routing import _IncludedRouter
except ImportError:  # pragma: no cover - older FastAPI
    _IncludedRouter = None


def effective_api_routes(app):
    def walk(routes):
        for route in routes:
            if _IncludedRouter is not None and isinstance(route, _IncludedRouter):
                for candidate in route.effective_candidates():
                    if isinstance(candidate, _IncludedRouter):
                        yield from walk([candidate])
                    elif isinstance(candidate.original_route, APIRoute):
                        yield SimpleNamespace(
                            path=candidate.path,
                            methods=candidate.methods,
                            endpoint=candidate.endpoint,
                            body_field=candidate.body_field,
                        )
            elif isinstance(route, APIRoute):
                yield route

    yield from walk(app.routes)