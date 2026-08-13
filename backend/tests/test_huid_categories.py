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
