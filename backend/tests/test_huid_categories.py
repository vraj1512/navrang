"""Regression coverage for the shared HUID category catalog."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock


from app.utils.huid_categories import (
    merge_huid_categories,
    register_huid_categories,
    stock_huid_categories,
)


HUID_PATH = Path(__file__).resolve().parents[1] / "app" / "routers" / "huid.py"
HUID_SPEC = importlib.util.spec_from_file_location("huid_categories_router", HUID_PATH)
huid = importlib.util.module_from_spec(HUID_SPEC)
HUID_SPEC.loader.exec_module(huid)


def test_category_helpers_normalize_whitespace_and_case_insensitive_duplicates():
    categories = merge_huid_categories([" Ring ", "RING", "Ladies   Ring", ""])

    assert categories == ["Ladies Ring", "Ring"]
    assert stock_huid_categories([
        {"category": " Tops "},
        SimpleNamespace(category="TOPS"),
        {"category": "Pendant Set"},
    ]) == ["Pendant Set", "Tops"]


def test_register_categories_upserts_each_normalized_value_once():
    collection = SimpleNamespace(update_one=AsyncMock())

    saved = asyncio.run(register_huid_categories(
        collection,
        [" Ring ", "RING", "Ladies Ring", ""],
        {"username": "vivek", "full_name": "Vivek Shah"},
    ))

    assert saved == ["Ladies Ring", "Ring"]
    assert collection.update_one.await_count == 2
    first_filter, first_update = collection.update_one.await_args_list[0].args
    assert first_filter == {"category_key": "ladies ring"}
    assert first_update["$setOnInsert"]["category"] == "Ladies Ring"
    assert first_update["$setOnInsert"]["created_by"] == "vivek"
    assert collection.update_one.await_args_list[0].kwargs == {"upsert": True}


def test_categories_endpoint_combines_catalog_and_existing_huid_categories(monkeypatch):
    catalog = SimpleNamespace(distinct=AsyncMock(return_value=["Ring", "TOPS"]))
    entries = SimpleNamespace(distinct=AsyncMock(return_value=[" ring ", "Pendant Set", ""]))
    monkeypatch.setattr(huid.database, "db", SimpleNamespace(
        huid_categories=catalog,
        huid_entries=entries,
    ))

    result = asyncio.run(huid.list_categories(current_user={"role": "admin"}))

    assert result == ["Pendant Set", "Ring", "TOPS"]
    catalog.distinct.assert_awaited_once_with("category")
    entries.distinct.assert_awaited_once_with("category", {"deleted_at": None})


def test_huid_list_supports_manager_search_centre_weight_and_sort_filters(monkeypatch):
    paginate = AsyncMock(return_value={
        "items": [],
        "total": 0,
        "page": 1,
        "page_size": 20,
        "total_pages": 0,
    })
    monkeypatch.setattr(huid.limiter, "enabled", False)
    monkeypatch.setattr(huid, "paginate_results", paginate)
    monkeypatch.setattr(huid.database, "db", SimpleNamespace(huid_entries=object()))

    asyncio.run(huid.list_huid_entries(
        request=SimpleNamespace(),
        page=1,
        page_size=20,
        purity="916",
        category="Ring",
        centre="VAB",
        search="ab.12",
        weight_grams=5.125,
        weight_operator="eq",
        sort_by="weight_grams",
        sort_order=1,
        current_user={"role": "admin"},
    ))

    assert paginate.await_args.kwargs["query"] == {
        "deleted_at": None,
        "purity": "916",
        "category": {
            "$regex": r"^\s*Ring\s*$",
            "$options": "i",
        },
        "centre": "VAB",
        "huid": {"$regex": "AB\\.12", "$options": "i"},
        "weight_grams": {"$gt": 5.124, "$lt": 5.126},
    }
    assert paginate.await_args.kwargs["sort_by"] == "weight_grams"
    assert paginate.await_args.kwargs["sort_order"] == 1


def test_huid_group_list_applies_filters_before_grouping_and_returns_complete_groups(monkeypatch):
    class AggregateCursor:
        async def to_list(self, _length=None, **_kwargs):
            return [{
                "metadata": [{"total": 3, "total_groups": 1}],
                "groups": [{
                    "_id": {"category": "ring", "purity": "916", "centre": "VAB"},
                    "category": " Ring ",
                    "count": 3,
                    "min_weight": 2.04,
                    "max_weight": 8.0,
                    "oldest_issue_date": "2025-05-29",
                    "newest_issue_date": "2026-02-26",
                    "entries": [
                        {"id": "one", "huid": "AB12CD", "weight_grams": 2.04},
                        {"id": "two", "huid": "EF34GH", "weight_grams": 5.0},
                        {"id": "three", "huid": "IJ56KL", "weight_grams": 8.0},
                    ],
                }],
            }]

    aggregate = MagicMock(return_value=AggregateCursor())
    monkeypatch.setattr(huid.limiter, "enabled", False)
    monkeypatch.setattr(huid.database, "db", SimpleNamespace(
        huid_entries=SimpleNamespace(aggregate=aggregate),
    ))

    result = asyncio.run(huid.list_huid_entry_groups(
        request=SimpleNamespace(),
        page=1,
        page_size=8,
        purity="916",
        category="ring",
        centre="VAB",
        search="ab",
        weight_grams=5,
        weight_operator="gt",
        sort_by="weight_grams",
        sort_order=1,
        current_user={"role": "admin"},
    ))

    assert result["total"] == 3
    assert result["total_groups"] == 1
    assert result["total_pages"] == 1
    assert result["groups"][0]["category"] == "Ring"
    assert len(result["groups"][0]["entries"]) == 3

    pipeline = aggregate.call_args.args[0]
    assert pipeline[0]["$match"] == {
        "deleted_at": None,
        "purity": "916",
        "category": {"$regex": r"^\s*ring\s*$", "$options": "i"},
        "centre": "VAB",
        "huid": {"$regex": "AB", "$options": "i"},
        "weight_grams": {"$gt": 5},
    }
    assert "$facet" in pipeline[-1]
    assert pipeline[-1]["$facet"]["groups"] == [{"$skip": 0}, {"$limit": 8}]
