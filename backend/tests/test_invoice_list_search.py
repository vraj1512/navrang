import asyncio
import copy
from types import SimpleNamespace

import pytest

from app.routers import billing


class EmptyCursor:
    def sort(self, *_args):
        return self

    def skip(self, *_args):
        return self

    def limit(self, *_args):
        return self

    def __aiter__(self):
        return self

    async def __anext__(self):
        raise StopAsyncIteration


class QueryCapturingInvoices:
    def __init__(self):
        self.find_queries = []
        self.count_queries = []

    def find(self, query):
        self.find_queries.append(copy.deepcopy(query))
        return EmptyCursor()

    async def count_documents(self, query):
        self.count_queries.append(copy.deepcopy(query))
        return 0


async def _list_invoices_async(monkeypatch, *, search, firm_id):
    invoices = QueryCapturingInvoices()
    monkeypatch.setattr(
        billing.database,
        "db",
        SimpleNamespace(invoices=invoices),
    )
    # The IE1 case exists to prove the firm CLAUSE, not the token gate (which
    # needs a signed X-Firm-Token this unit cannot mint); bypass the guard.
    monkeypatch.setattr(billing, "verify_firm_access", lambda firm, _req: firm)

    result = await billing.list_invoices(
        # _session_firm reads the request; NJ short-circuits before any use.
        request=SimpleNamespace(headers={}, query_params={}, cookies={}),
        status=None,
        search=search,
        date_from=None,
        date_to=None,
        has_balance=False,
        missing_huid=False,
        limit=15,
        skip=0,
        sort_by="invoice_number",
        sort_order="desc",
        firm_id=firm_id,
        current_user={"id": "user-1", "role": "admin"},
    )

    assert result == {"invoices": [], "total": 0}
    assert invoices.find_queries == invoices.count_queries
    return invoices.find_queries[0]


def _list_invoices(monkeypatch, *, search, firm_id):
    return asyncio.run(_list_invoices_async(monkeypatch, search=search, firm_id=firm_id))


def _search_options(query):
    return query["$and"][1]["$or"]


def test_invoice_search_adds_gross_weight_without_removing_existing_fields(monkeypatch):
    query = _list_invoices(monkeypatch, search="5.125g", firm_id="NJ")
    options = _search_options(query)

    assert {"invoice_number": {"$regex": "5\\.125g", "$options": "i"}} in options
    assert {"customer_name": {"$regex": "5\\.125g", "$options": "i"}} in options
    assert {"customer_whatsapp": {"$regex": "5\\.125g", "$options": "i"}} in options
    assert {"items": {"$elemMatch": {"huid": {"$regex": "5\\.125g", "$options": "i"}}}} in options
    assert {"items": {"$elemMatch": {"description": {"$regex": "5\\.125g", "$options": "i"}}}} in options
    assert {"items": {"$elemMatch": {"gross_weight": {"$gte": 5.115, "$lte": 5.135}}}} in options
    assert {"items": {"$elemMatch": {"net_weight": {"$gte": 5.115, "$lte": 5.135}}}} in options


def test_invoice_search_matches_rounded_nearby_net_weight(monkeypatch):
    query = _list_invoices(monkeypatch, search="2.3g", firm_id="NJ")
    options = _search_options(query)

    assert {"items": {"$elemMatch": {"gross_weight": {"$gte": 2.29, "$lte": 2.31}}}} in options
    assert {"items": {"$elemMatch": {"net_weight": {"$gte": 2.29, "$lte": 2.31}}}} in options


@pytest.mark.parametrize(
    ("firm_id", "expected_firm_clause"),
    [
        (
            "NJ",
            {"$or": [{"firm_id": "NJ"}, {"firm_id": None}, {"firm_id": {"$exists": False}}]},
        ),
        ("IE1", {"firm_id": "IE1"}),
    ],
)
def test_invoice_weight_search_stays_inside_selected_firm(
    monkeypatch,
    firm_id,
    expected_firm_clause,
):
    query = _list_invoices(monkeypatch, search="5.125", firm_id=firm_id)

    assert query["$and"][2] == expected_firm_clause


def test_invoice_multi_huid_search_still_builds_one_clause_per_code(monkeypatch):
    query = _list_invoices(monkeypatch, search="YMWMGI, ZCRU7I", firm_id="NJ")
    options = _search_options(query)

    assert {"items": {"$elemMatch": {"huid": {"$regex": "YMWMGI", "$options": "i"}}}} in options
    assert {"items": {"$elemMatch": {"huid": {"$regex": "ZCRU7I", "$options": "i"}}}} in options
    assert not any(
        option.get("items", {}).get("$elemMatch", {}).get("gross_weight")
        for option in options
    )
