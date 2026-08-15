"""Regression coverage for the shared HUID category catalog."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock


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
        "category": "Ring",
        "centre": "VAB",
        "huid": {"$regex": "AB\\.12", "$options": "i"},
        "weight_grams": {"$gt": 5.124, "$lt": 5.126},
    }
    assert paginate.await_args.kwargs["sort_by"] == "weight_grams"
    assert paginate.await_args.kwargs["sort_order"] == 1
