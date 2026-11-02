"""Directory quality views: blank address, PIN, religion and caste."""

import asyncio
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.routers import customers  # noqa: E402
from app.services.customer_directory_filters import (  # noqa: E402
    blank_query,
    build_directory_query,
    has_street,
    is_blank,
    not_blank_query,
    no_address_query,
    no_group_query,
    no_pincode_query,
)


def test_no_address_needs_a_street_line():
    assert "$expr" in no_address_query()
    assert no_pincode_query() == blank_query("pincode")


def test_village_names_are_not_streets():
    assert has_street({"address": "Dhandhusar", "village": "Dhandhusar"}) is False
    assert has_street({"address": "dhandhusar", "city": "Junagadh"}) is False
    assert has_street({"address": "At Post Dhandhusar", "village": "Dhandhusar"}) is False
    assert has_street({"address": "Main Road", "city": "Junagadh"}) is True
    assert has_street({"address": "Plot 12, Dhandhusar", "village": "Dhandhusar"}) is True
    assert has_street({"address": "", "city": "Junagadh"}) is False


def test_blank_matches_every_legacy_placeholder_and_keeps_place_names():
    assert is_blank(None)
    assert is_blank("   ")
    assert is_blank("N/A")
    assert is_blank("-")
    assert is_blank("NULL")
    assert not is_blank("Dhandhusar")
    assert not is_blank("0")


def test_no_group_needs_both_religion_and_caste_blank():
    query = no_group_query()
    assert query["$and"][0] == blank_query("religion")
    assert query["$and"][1] == blank_query("caste")


def test_quality_view_combines_with_search_without_losing_clauses():
    query = build_directory_query(q="asha", view="no_address", city="Rajkot")
    assert query["deleted_at"] is None
    assert len(query["$and"]) == 3
    assert query["$and"][0] == no_address_query()
    # The search clause is still present, not overwritten by the view's $and.
    assert any("$or" in clause for clause in query["$and"])


def test_unknown_city_and_city_facets_use_the_shared_blank_rule():
    query = build_directory_query(view="all", city="__unknown__")
    clauses = query["$and"][0]["$or"]
    assert blank_query("city") in clauses
    assert blank_query("village") in clauses
    assert not_blank_query("city") == {"$nor": [blank_query("city")]}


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
    assert "$expr" in db.customers.distinct.call_args_list[1].args[1]

def test_family_address_requires_a_street_line():
    assert customers._family_has_address([{"city": "Sihor"}, {"village": "Budhel"}]) is False
    assert customers._family_has_address([{"city": "Sihor"}, {"address": "Main Road"}]) is True
