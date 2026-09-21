"""Regression: customers directory silently truncated at 100 rows.

The shared paginator capped page_size at 100. The Customers directory
requests page_size=500 (client-side search over the whole book), so every
customer alphabetically after row 100 was invisible in search — while POS
billing still found them via the separate search endpoint (Ramiz Chandi,
Sep 2026: position 198 with finalized bills, unsearchable in directory).

The customers endpoint now passes max_page_size=2000; other endpoints keep
the 100 default.
"""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.utils import pagination as pagination_mod
from app.utils.pagination import paginate_results


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *_a, **_k):
        return self

    def skip(self, n):
        self._docs = self._docs[n:]
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=None):
        return list(self._docs)


@pytest.mark.asyncio
async def test_page_size_capped_at_100_by_default():
    """Endpoints that don't opt out keep the safety cap of 100."""
    collection = MagicMock()
    collection.count_documents = AsyncMock(return_value=250)
    collection.find.return_value = FakeCursor(
        [{"name": f"c{i}"} for i in range(250)]
    )

    result = await paginate_results(
        collection=collection, page=1, page_size=500, sort_by="name"
    )
    assert len(result["items"]) == 100  # capped, not 500


@pytest.mark.asyncio
async def test_customers_page_size_500_honoured_with_override():
    """The directory opts into a bigger page — a 273-customer book loads fully."""
    collection = MagicMock()
    collection.count_documents = AsyncMock(return_value=273)
    collection.find.return_value = FakeCursor(
        [{"name": f"c{i}"} for i in range(273)]
    )

    result = await paginate_results(
        collection=collection, page=1, page_size=500,
        sort_by="name", max_page_size=2000,
    )
    assert len(result["items"]) == 273
    assert result["total_pages"] == 1
    names = [c["name"] for c in result["items"]]
    assert "c197" in names  # Ramiz-equivalent: alphabetically row 198


@pytest.mark.asyncio
async def test_override_cannot_exceed_configured_max():
    """Even with an override, the cap still bounds abusive page_size values."""
    collection = MagicMock()
    collection.count_documents = AsyncMock(return_value=5000)
    collection.find.return_value = FakeCursor([{"name": "x"} for _ in range(5000)])

    result = await paginate_results(
        collection=collection, page=1, page_size=100000,
        sort_by="name", max_page_size=2000,
    )
    assert len(result["items"]) == 2000
