"""The supplier ledger and approval screens depend on these exact routes.

A route renamed on the backend is a 404 in a screen nobody re-tested. This test
is the contract between the two, in one place, so a rename fails here instead of
in production.

Only routes that the ledger or approval UI actually calls belong here. Add a
line when the UI starts calling a new one.
"""

from server import app

from route_utils import effective_api_routes


# (method, path) as registered, including the /api prefix from include_router.
UI_ROUTES = [
    # supplier ledger
    ("GET", "/api/ledger"),
    ("GET", "/api/ledger/supplier/{supplier_id}"),
    ("GET", "/api/ledger/supplier/{supplier_id}/statement.pdf"),
    ("PATCH", "/api/ledger/supplier/{supplier_id}/order"),
    # ledger rows
    ("PATCH", "/api/jewellery-entries/{entry_id}/date"),
    ("PATCH", "/api/settlements/{settlement_id}/date"),
    ("PUT", "/api/jewellery-entries/{entry_id}"),
    ("PUT", "/api/settlements/{settlement_id}"),
    ("PUT", "/api/supplier-returns/{return_id}"),
    ("DELETE", "/api/jewellery-entries/{entry_id}"),
    ("DELETE", "/api/settlements/{settlement_id}"),
    ("DELETE", "/api/supplier-returns/{return_id}"),
    ("POST", "/api/jewellery-entries/{entry_id}/attach-images"),
    ("POST", "/api/settlements/{settlement_id}/voucher-images"),
    ("POST", "/api/upload"),
    ("GET", "/api/supplier-returns/{return_id}/pdf"),
    # the voucher that goes out with the parcel (delivery QR inside it)
    ("GET", "/api/exports/settlement/{settlement_id}/pdf"),
    # approval queue and the ledger band
    ("GET", "/api/approvals"),
    ("GET", "/api/approvals/count"),
    ("POST", "/api/approvals/{approval_id}/approve"),
    ("POST", "/api/approvals/{approval_id}/reject"),
    ("POST", "/api/approvals/bulk-approve"),
    ("POST", "/api/approvals/{approval_id}/edit-and-approve"),
]


def _registered():
    found = set()
    for route in effective_api_routes(app):
        for method in getattr(route, "methods", None) or ():
            if method in ("HEAD", "OPTIONS"):
                continue
            found.add((method, route.path))
    return found


def test_every_route_the_ledger_and_approvals_call_is_registered():
    registered = _registered()
    missing = [f"{m} {p}" for m, p in UI_ROUTES if (m, p) not in registered]
    assert not missing, "route(s) the UI calls are no longer registered:\n" + "\n".join(missing)


def test_the_supplier_order_route_is_a_patch():
    """It used to be a POST in an earlier draft; the client sends PATCH."""
    paths = {p for m, p in _registered() if m == "PATCH"}
    assert "/api/ledger/supplier/{supplier_id}/order" in paths
