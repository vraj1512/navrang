import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.routers import r2_images


def test_stock_photo_picker_requires_stock_create_permission():
    """Verify the endpoint's current_user dependency resolves to require_stock_create."""
    import inspect
    from app.dependencies import require_stock_create
    sig = inspect.signature(r2_images.list_stock_photo_picker)
    param = sig.parameters.get("current_user")
    assert param is not None, "current_user parameter must be present for auth"
    assert param.default.dependency is require_stock_create


def test_stock_photo_picker_returns_paginated_orphaned_images(monkeypatch):
    r2_objects = [
        {"key": "20260829_120000_new.jpg", "size": 100000, "last_modified": "2026-08-29T12:00:00Z"},
        {"key": "20260829_110000_old.jpg", "size": 50000, "last_modified": "2026-08-29T11:00:00Z"},
    ]
    referenced = set()

    async def mock_list_r2(): return r2_objects
    async def mock_references(): return referenced

    monkeypatch.setattr(r2_images, "list_r2_objects", mock_list_r2)
    monkeypatch.setattr(r2_images, "_collect_all_referenced_keys", mock_references)

    result = asyncio.run(r2_images.list_stock_photo_picker(
        page=1, page_size=20, search=None,
        current_user={"username": "staff", "role": "staff"}
    ))

    assert result["total"] == 2
    assert result["page"] == 1
    assert result["total_pages"] == 1
    assert len(result["items"]) == 2
    # Newest first
    assert result["items"][0]["key"] == "20260829_120000_new.jpg"
    assert result["items"][1]["key"] == "20260829_110000_old.jpg"


def test_stock_photo_picker_filters_by_search_term(monkeypatch):
    r2_objects = [
        {"key": "tops_photo.jpg", "size": 100000, "last_modified": "2026-08-29T12:00:00Z"},
        {"key": "ring_photo.jpg", "size": 50000, "last_modified": "2026-08-29T11:00:00Z"},
    ]
    referenced = set()

    async def mock_list_r2(): return r2_objects
    async def mock_references(): return referenced

    monkeypatch.setattr(r2_images, "list_r2_objects", mock_list_r2)
    monkeypatch.setattr(r2_images, "_collect_all_referenced_keys", mock_references)

    result = asyncio.run(r2_images.list_stock_photo_picker(
        page=1, page_size=20, search="tops",
        current_user={"username": "staff", "role": "staff"}
    ))

    assert result["total"] == 1
    assert result["items"][0]["key"] == "tops_photo.jpg"


def test_stock_photo_picker_paginates_results(monkeypatch):
    r2_objects = [{"key": f"photo_{i}.jpg", "size": 1000, "last_modified": "2026-08-29T12:00:00Z"} for i in range(50)]
    referenced = set()

    async def mock_list_r2(): return r2_objects
    async def mock_references(): return referenced

    monkeypatch.setattr(r2_images, "list_r2_objects", mock_list_r2)
    monkeypatch.setattr(r2_images, "_collect_all_referenced_keys", mock_references)

    page1 = asyncio.run(r2_images.list_stock_photo_picker(
        page=1, page_size=20, search=None,
        current_user={"username": "staff", "role": "staff"}
    ))
    page2 = asyncio.run(r2_images.list_stock_photo_picker(
        page=2, page_size=20, search=None,
        current_user={"username": "staff", "role": "staff"}
    ))

    assert page1["total"] == 50
    assert page1["total_pages"] == 3
    assert len(page1["items"]) == 20
    assert page1["has_next"] is True
    assert len(page2["items"]) == 20
    assert page2["page"] == 2
