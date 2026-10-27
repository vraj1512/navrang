"""Contract tests for HTTP read routes.

A FastAPI decorator applies to the function directly below it. If a helper is
inserted between ``@router.get(...)`` and the real handler, FastAPI silently
publishes the helper as the endpoint. A helper like
``async def _attach_invoice_photos(items: list)`` then makes ``GET /api/stock``
require a JSON body and every stock-list request fails with 422.

These tests catch that class of mistake for the whole app, not just the one
route that broke, so a future edit cannot quietly detach a decorator again.
"""
from fastapi.routing import APIRoute

from server import app


READ_METHODS = {"GET", "DELETE", "HEAD"}


def _read_routes():
    return [
        route
        for route in app.routes
        if isinstance(route, APIRoute) and route.methods & READ_METHODS
    ]


def test_read_routes_do_not_require_a_request_body():
    offenders = [
        (route.path, sorted(route.methods), route.endpoint.__name__, route.body_field.name)
        for route in _read_routes()
        if getattr(route, "body_field", None)
    ]
    assert offenders == [], f"read routes unexpectedly require a body: {offenders}"


def test_stock_list_route_is_attached_to_its_handler():
    matches = [
        route
        for route in _read_routes()
        if route.path.rstrip("/") == "/api/stock" and "GET" in route.methods
    ]
    assert matches, "GET /api/stock is not registered"

    route = matches[0]
    assert route.endpoint.__name__ == "list_stock_items"
    assert route.body_field is None
