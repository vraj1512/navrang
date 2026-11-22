"""End-to-end wiring check against the REAL FastAPI app (server.app).

Why this exists: the first version of this feature declared GET /label-profiles
*after* GET /{tag_number}, so the int-typed route swallowed it and the settings
page got a 422. Unit tests could not see that. These tests drive the production
app through its own middleware, router registration and serialisation, so a
regression of that class fails here immediately.

Only three things are substituted: the auth token validation, the permission
dependencies, and the Mongo database.
"""
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = docs or []

    async def find_one(self, query, *args, **kwargs):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                return doc
        return None

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                doc.update(update.get("$set", {}))
                return
        if upsert:
            new_doc = dict(query)
            new_doc.update(update.get("$set", {}))
            self.docs.append(new_doc)


class _FakeDB:
    """Just enough Mongo for the label-profile routes and a stock-item 404."""

    def __init__(self):
        self.settings = _FakeCollection([])
        self.stock_items = _FakeCollection([])


@pytest.fixture(scope="module")
def app_client():
    import server
    import app.database as database
    import app.middleware.auth_middleware as auth_middleware
    from app.dependencies import require_admin, require_stock_print, require_stock_view
    from app.routers import stock

    fake_db = _FakeDB()

    with pytest.MonkeyPatch.context() as mp:
        # Keep the lifespan hermetic: no real Mongo/Redis is created.
        mp.setattr(server, "connect_to_mongodb", AsyncMock(return_value=None))
        mp.setattr(server, "close_mongodb_connection", AsyncMock(return_value=None))
        mp.setattr(server, "connect_redis", AsyncMock(return_value=None))
        mp.setattr(server, "close_redis", AsyncMock(return_value=None))
        mp.setattr(server, "_verify_mongodb_replica_set", AsyncMock(return_value=None))
        mp.setattr(database, "create_database_indexes", AsyncMock(return_value=None))
        mp.setattr(database, "init_default_users", AsyncMock(return_value=None))
        mp.setattr(database, "db", fake_db)

        # The global middleware authenticates before any dependency runs, so it
        # needs a passing token validator as well as the dependency overrides.
        mp.setattr(
            auth_middleware,
            "validate_authenticated_token",
            AsyncMock(return_value={"username": "vraj", "role": "admin"}),
        )
        mp.setattr(stock, "create_audit_log", AsyncMock(return_value=None))

        admin = {"username": "vraj", "role": "admin"}
        server.app.dependency_overrides[require_stock_view] = lambda: admin
        server.app.dependency_overrides[require_admin] = lambda: admin
        server.app.dependency_overrides[require_stock_print] = lambda: admin

        # The real app enforces CSRF on state-changing requests via
        # X-Requested-With. frontend/src/utils/api.js sets this by default
        # (line ~105), so the test client must match the browser.
        with TestClient(
            server.app,
            cookies={"access_token": "test-token"},
            headers={"X-Requested-With": "XMLHttpRequest"},
        ) as client:
            yield client

        server.app.dependency_overrides.clear()


def test_label_profiles_route_is_registered_before_the_tag_number_route(app_client):
    """Locks the fix for the shadowing bug at the production route table."""
    import server
    from route_utils import effective_api_routes

    paths = [route.path for route in effective_api_routes(server.app)]
    assert "/api/stock/label-profiles" in paths
    assert "/api/stock/{tag_number}" in paths
    assert paths.index("/api/stock/label-profiles") < paths.index("/api/stock/{tag_number}")


def test_production_app_serves_the_profile_list(app_client):
    """Would have been a 422 (int parsing of 'label-profiles') before the fix."""
    response = app_client.get("/api/stock/label-profiles")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["active"] == "srk_tags"
    profiles = {p["profile"]: p for p in body["profiles"]}
    assert {"srk_tags", "tagway"} <= set(profiles)
    assert profiles["srk_tags"]["size_mm"] == [103.0, 36.0]


def test_production_app_serves_the_active_profile_and_preview(app_client):
    active = app_client.get("/api/stock/label-profiles/active")
    assert active.status_code == 200, active.text
    assert active.json()["profile"] == "srk_tags"

    preview = app_client.post("/api/stock/label-profiles/srk_tags/preview", json={})
    assert preview.status_code == 200, preview.text
    assert preview.json()["rfid_epc"] == "4E4A00014001"
    assert "BITMAP" not in preview.json()["tspl"]


def test_production_app_activates_a_profile(app_client):
    response = app_client.put("/api/stock/label-profiles/active", json={"name": "tagway"})
    assert response.status_code == 200, response.text
    assert response.json()["profile"] == "tagway"

    # put it back so other checks in this module are unaffected
    app_client.put("/api/stock/label-profiles/active", json={"name": "srk_tags"})


def test_moving_the_route_did_not_break_the_tag_number_endpoint(app_client):
    """GET /api/stock/14001 must still resolve to the stock-item route."""
    response = app_client.get("/api/stock/14001")
    # the fake DB has no such item, so a resolved route yields 404
    assert response.status_code == 404


def test_unauthenticated_requests_are_still_rejected(app_client):
    """The middleware is untouched: no cookie -> 401 on a protected path."""
    import server

    with TestClient(server.app) as anonymous:
        response = anonymous.get("/api/stock/label-profiles")
    assert response.status_code == 401