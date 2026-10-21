import asyncio
from types import SimpleNamespace

import pytest
from starlette.requests import Request

from app import dependencies


class FakeCollection:
    def __init__(self, document):
        self.document = document

    async def find_one(self, _query):
        return self.document


def _request() -> Request:
    return Request({
        "type": "http",
        "method": "DELETE",
        "path": "/api/settlements/s-1",
        "query_string": b"",
        "headers": [],
        "path_params": {"settlement_id": "s-1"},
    })


def _guard(document, monkeypatch):
    monkeypatch.setattr(
        dependencies, "get_database",
        lambda: SimpleNamespace(settlements=FakeCollection(document)),
    )
    return dependencies.firm_document_guard("settlements", "settlement_id")


def test_nj_cannot_touch_an_ie1_document(monkeypatch):
    guard = _guard({"id": "s-1", "firm_id": "IE1"}, monkeypatch)

    with pytest.raises(dependencies.HTTPException) as denied:
        asyncio.run(guard(_request()))

    assert denied.value.status_code == 404


def test_nj_can_touch_its_own_document(monkeypatch):
    guard = _guard({"id": "s-1", "firm_id": None}, monkeypatch)

    asyncio.run(guard(_request()))
