"""Signed R2 URLs must only cover keys the application knows about.

Without the allowlist these endpoints sign any object key a logged-in user
names, which turns them into a file-reading oracle for the bucket.
"""
import asyncio
from types import SimpleNamespace

import pytest

from app.routers import files


class _FileUploads:
    def __init__(self, keys):
        self.keys = keys

    async def find_one(self, query, _projection=None):
        return {"key": query["key"]} if query["key"] in self.keys else None


def _install(monkeypatch, keys):
    monkeypatch.setattr(
        files,
        "database",
        SimpleNamespace(db=SimpleNamespace(file_uploads=_FileUploads(keys))),
    )
    for name in (
        "_is_referenced_by_jewellery_entry",
        "_is_referenced_by_invoice",
        "_is_referenced_by_stock_item",
    ):
        async def _no(_key):
            return False

        monkeypatch.setattr(files, name, _no)


def test_registered_upload_is_known(monkeypatch):
    _install(monkeypatch, {"uploads/ring.jpg"})

    assert asyncio.run(files._is_known_object("uploads/ring.jpg")) is True


def test_unknown_key_is_not_known(monkeypatch):
    _install(monkeypatch, set())

    assert asyncio.run(files._is_known_object("uploads/never-registered.jpg")) is False


def test_referenced_by_invoice_is_known(monkeypatch):
    _install(monkeypatch, set())

    async def _yes(_key):
        return True

    monkeypatch.setattr(files, "_is_referenced_by_invoice", _yes)

    assert asyncio.run(files._is_known_object("uploads/legacy-invoice.jpg")) is True


def test_signed_url_refuses_an_unknown_key(monkeypatch):
    _install(monkeypatch, set())

    with pytest.raises(files.HTTPException) as refused:
        asyncio.run(files.get_signed_url("uploads/never-registered.jpg", 3600, {}))

    assert refused.value.status_code == 404


def test_batch_signed_urls_refuse_an_unknown_key(monkeypatch):
    _install(monkeypatch, set())

    with pytest.raises(files.HTTPException) as refused:
        asyncio.run(
            files.get_signed_urls_batch(["uploads/never-registered.jpg"], 3600, {})
        )

    assert refused.value.status_code == 404
