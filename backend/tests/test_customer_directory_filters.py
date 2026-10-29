"""Directory quality views: blank address, PIN, religion and caste."""

import asyncio
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.routers import customers  # noqa: E402
from app.services.customer_directory_filters import (  # noqa: E402
    build_directory_query,
    no_address_query,
    no_group_query,
    no_pincode_query,
)


def test_no_address_needs_street_village_and_city_blank():
    query = no_address_query()
    assert query["$and"] == [
        {"address": {"$in": [None, "", "NA"]}},
        {"village": {"$in": [None, "", "NA"]}},
        {"city": {"$in": [None, "", "NA"]}},
    ]
    assert no_pincode_query() == {"pincode": {"$in": [None, "", "NA"]}}


def test_no_group_needs_both_religion_and_caste_blank():
    query = no_group_query()
    assert query["$and"][0] == {"religion": {"$in": [None, "", "NA"]}}
    assert query["$and"][1] == {"caste": {"$in": [None, "", "NA"]}}


def test_quality_view_combines_with_search_without_losing_clauses():
    query = build_directory_query(q="asha", view="no_address", city="Rajkot")
    assert query["deleted_at"] is None
    assert len(query["$and"]) == 3
    assert query["$and"][0] == no_address_query()
    # The search clause is still present, not overwritten by the view's $and.
    assert any("$or" in clause for clause in query["$and"])


def test_families_without_address_uses_distinct_members(monkeypatch):
    db = SimpleNamespace(
        customers=SimpleNamespace(
            distinct=AsyncMock(side_effect=[
                ["f1", "f2", "f3"],
                ["f2"],
            ]),
        ),
    )
    monkeypatch.setattr(customers.database, "db", db)

    result = asyncio.run(customers._families_without_address())

    assert result == ["f1", "f3"]
    assert db.customers.distinct.await_count == 2