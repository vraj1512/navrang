"""Receipt-number lookups must stay inside the caller's firm.

Receipt numbers are sequential (JC-2025-0001), so an unscoped lookup let one
firm enumerate the other firm's payments: amounts, customer names, phones.
"""
import asyncio
from types import SimpleNamespace

import pytest
from starlette.requests import Request

from app.routers import orders


def _matches(doc: dict, query: dict) -> bool:
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches(doc, clause) for clause in expected):
                return False
        elif isinstance(expected, dict) and "$exists" in expected:
            if (key in doc) is not expected["$exists"]:
                return False
        elif doc.get(key) != expected:
            return False
    return True


class FakeCollection:
    def __init__(self, document):
        self.document = document

    async def find_one(self, query):
        if self.document is None:
            return None
        return self.document if _matches(self.document, query) else None


PAYMENT = {
    "id": "p-1",
    "order_id": "o-1",
    "order_number": "ORD-001",
    "customer_name": "Test Customer",
    "customer_phone": "9999999999",
    "amount": 1000.0,
    "receipt_number": "JC-2025-0001",
    "order_total": 5000.0,
    "previous_paid": 0.0,
    "total_paid_after": 1000.0,
    "balance_after": 4000.0,
    "received_by": "staff",
}


def _request() -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "query_string": b"", "headers": []})


def _install(monkeypatch, order_document):
    fake_db = SimpleNamespace(
        order_payments=FakeCollection(PAYMENT),
        orders=FakeCollection(order_document),
    )
    monkeypatch.setattr(orders, "database", SimpleNamespace(db=fake_db))


def test_nj_session_cannot_read_an_ie1_payment(monkeypatch):
    _install(monkeypatch, {"id": "o-1", "firm_id": "IE1", "deleted_at": None})

    with pytest.raises(orders.HTTPException) as denied:
        asyncio.run(orders.get_payment_by_receipt("JC-2025-0001", _request(), "NJ", {}))

    assert denied.value.status_code == 404


def test_nj_session_reads_its_own_payment(monkeypatch):
    _install(monkeypatch, {"id": "o-1", "firm_id": "NJ", "deleted_at": None})

    result = asyncio.run(orders.get_payment_by_receipt("JC-2025-0001", _request(), "NJ", {}))

    assert result.receipt_number == "JC-2025-0001"


def test_payment_on_a_deleted_order_is_hidden(monkeypatch):
    _install(monkeypatch, {"id": "o-1", "firm_id": "NJ", "deleted_at": "2026-01-01T00:00:00"})

    with pytest.raises(orders.HTTPException) as denied:
        asyncio.run(orders.get_payment_by_receipt("JC-2025-0001", _request(), "NJ", {}))

    assert denied.value.status_code == 404
