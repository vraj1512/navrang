import pytest
"""A body firm_id must not bypass the IE1 firm token.

The IE1 middleware only inspects the QUERY string. create_order and
create_draft_invoice took firm_id from the request BODY, so a raw API call
could write into the IE1 firm with no firm token at all. Both now route the
body value through verify_firm_access.

The order-creation case is verified against the live server instead of here:
that endpoint opens a Mongo transaction, and the test client has no database,
so it fails on the transaction rather than on the guard. Same one-line
guard in both handlers.
"""
import os

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")

ADMIN = {"id": "t", "username": "t", "role": "admin",
         "allowed_modules": ["*"], "requires_approval": False}


@pytest.fixture()
def client(monkeypatch):
    import app.dependencies as deps
    import app.middleware.auth_middleware as amw
    from server import app

    async def _fake(token):
        return ADMIN

    monkeypatch.setattr(amw, "validate_authenticated_token", _fake)
    monkeypatch.setattr(deps, "validate_authenticated_token", _fake)
    for name in ("require_order_access", "require_billing_create", "require_billing_view"):
        if hasattr(deps, name):
            app.dependency_overrides[getattr(deps, name)] = lambda: ADMIN

    # The lifespan opens a real MongoDB connection. Outside the container suite
    # (bare local checkout) there is no server, so skip rather than error.
    import pymongo

    probe = pymongo.MongoClient(os.environ.get("MONGO_URL"), serverSelectionTimeoutMS=600)
    try:
        probe.admin.command("ping")
    except Exception:
        pytest.skip("no MongoDB reachable outside the container suite")
    finally:
        probe.close()

    with TestClient(app, cookies={"access_token": "t"}) as c:
        yield c
    app.dependency_overrides.clear()


H = {"X-Requested-With": "XMLHttpRequest"}


def test_creating_an_ie1_draft_invoice_needs_a_firm_token(client):
    r = client.post(
        "/api/invoices/draft",
        json={"firm_id": "IE1", "customer_name": "Test Customer", "items": []},
        headers=H,
    )
    assert r.status_code == 403, r.text
    assert "firm" in r.text.lower()
