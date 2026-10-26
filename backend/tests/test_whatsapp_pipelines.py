"""Deal pipeline arithmetic and guards.

A pipeline is only as honest as its validator and its totals. A column total
that disagrees with the cards under it, or a stage the board cannot draw, is the
kind of bug that survives a demo and embarrasses a shopkeeper in front of a
customer. So the maths, the stage set, and the phone normalisation are pinned
with an in-process Mongo stand-in rather than a live database.
"""

import asyncio
import os
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_pipelines_service import (
    NOTES_MAX,
    STAGES,
    TITLE_MAX,
    validate_deal,
)


# ── an in-process Mongo stand-in ────────────────────────────────────────────

def _matches(doc, query):
    for key, condition in (query or {}).items():
        if doc.get(key) != condition:
            return False
    return True


class _Cursor:
    def __init__(self, docs):
        self._docs = [dict(d) for d in docs]

    def sort(self, key, direction=1):
        self._docs.sort(key=lambda d: d.get(key) or "", reverse=direction == -1)
        return self

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for doc in self._docs:
            yield doc


class Result:
    def __init__(self, matched=0, modified=0, deleted=0):
        self.matched_count = matched
        self.modified_count = modified
        self.deleted_count = deleted


class FakeCollection:
    """Behaves like the couple of Motor calls the pipelines service makes."""

    def __init__(self, docs=None):
        self.docs = [dict(d) for d in (docs or [])]

    def find(self, query=None, projection=None):  # noqa: ARG002 - projection ignored
        return _Cursor([d for d in self.docs if _matches(d, query or {})])

    async def find_one(self, query=None, projection=None):  # noqa: ARG002
        for d in self.docs:
            if _matches(d, query or {}):
                return dict(d)
        return None

    async def insert_one(self, doc):
        self.docs.append(dict(doc))
        return Result(matched=1)

    async def update_one(self, query, update, **kwargs):  # noqa: ARG002
        for d in self.docs:
            if _matches(d, query or {}):
                for key, value in (update.get("$set") or {}).items():
                    d[key] = value
                return Result(matched=1, modified=1)
        return Result()

    async def delete_one(self, query, **kwargs):  # noqa: ARG002
        for index, d in enumerate(self.docs):
            if _matches(d, query or {}):
                self.docs.pop(index)
                return Result(deleted=1)
        return Result()


def _service():
    from app.services import whatsapp_pipelines_service as svc

    return svc


@pytest.fixture
def store(monkeypatch):
    """A fake database wired into the service, so nothing touches Mongo."""
    svc = _service()
    collection = FakeCollection()
    monkeypatch.setattr(
        svc, "database", SimpleNamespace(db=SimpleNamespace(whatsapp_deals=collection))
    )
    return collection


# ── validation ──────────────────────────────────────────────────────────────

def test_title_is_required():
    with pytest.raises(ValueError):
        validate_deal({"title": ""})
    with pytest.raises(ValueError):
        validate_deal({"title": "   "})
    with pytest.raises(ValueError):
        validate_deal({})


def test_title_length_boundary():
    accepted = validate_deal({"title": "x" * TITLE_MAX})
    assert len(accepted["title"]) == TITLE_MAX
    with pytest.raises(ValueError):
        validate_deal({"title": "x" * (TITLE_MAX + 1)})


def test_unknown_stage_is_rejected():
    for bad in ("won maybe", "Closed", "", "new"):
        with pytest.raises(ValueError):
            validate_deal({"title": "Ring", "stage": bad})


def test_every_board_stage_is_accepted():
    for stage in STAGES:
        assert validate_deal({"title": "Ring", "stage": stage})["stage"] == stage


def test_negative_value_is_rejected():
    with pytest.raises(ValueError):
        validate_deal({"title": "Ring", "value": -1})


def test_non_numeric_value_is_rejected():
    with pytest.raises(ValueError):
        validate_deal({"title": "Ring", "value": "about fifty"})


def test_numeric_string_is_coerced_to_float():
    assert validate_deal({"title": "Ring", "value": "1500.5"})["value"] == 1500.5


def test_notes_length_boundary():
    accepted = validate_deal({"title": "Ring", "notes": "n" * NOTES_MAX})
    assert len(accepted["notes"]) == NOTES_MAX
    with pytest.raises(ValueError):
        validate_deal({"title": "Ring", "notes": "n" * (NOTES_MAX + 1)})


def test_phone_is_normalised_to_digits():
    assert validate_deal({"title": "Ring", "phone": "+91 94291 59819"})["phone"] == "9429159819"
    assert validate_deal({"title": "Ring", "phone": "09429159819"})["phone"] == "9429159819"
    assert validate_deal({"title": "Ring", "phone": "919429159819"})["phone"] == "9429159819"


def test_phone_may_be_empty():
    assert validate_deal({"title": "Ring", "phone": ""})["phone"] == ""
    assert validate_deal({"title": "Ring"})["phone"] == ""


def test_partial_validation_only_checks_present_fields():
    cleaned = validate_deal({"stage": "Won"}, partial=True)
    assert cleaned == {"stage": "Won"}


def test_partial_validation_still_rejects_a_bad_stage():
    with pytest.raises(ValueError):
        validate_deal({"stage": "Nope"}, partial=True)


def test_create_defaults_stage_and_value():
    cleaned = validate_deal({"title": "Ring"})
    assert cleaned["stage"] == "New"
    assert cleaned["value"] == 0.0
    assert cleaned["notes"] == ""


# ── create and read ─────────────────────────────────────────────────────────

def test_create_stores_uuid_author_and_ist_timestamps(store):
    svc = _service()
    deal = asyncio.run(
        svc.create_deal({"title": "Ring order", "value": 25000}, {"username": "boss"})
    )
    uuid.UUID(deal["id"])  # raises if it is not a uuid
    assert deal["created_by"] == "boss"
    assert deal["created_at"] == deal["updated_at"]
    offset = datetime.fromisoformat(deal["created_at"]).utcoffset()
    assert offset == timedelta(hours=5, minutes=30)
    assert store.docs[0]["id"] == deal["id"]


def test_list_groups_by_stage_in_board_order(store):
    svc = _service()
    asyncio.run(svc.create_deal({"title": "A", "stage": "New", "value": 100}))
    asyncio.run(svc.create_deal({"title": "B", "stage": "Won", "value": 250}))
    asyncio.run(svc.create_deal({"title": "C", "stage": "New", "value": 50}))
    result = asyncio.run(svc.list_deals())

    assert result["stages"] == STAGES
    assert [d["title"] for d in result["deals"]["New"]] == ["A", "C"]
    assert [d["title"] for d in result["deals"]["Won"]] == ["B"]
    assert result["totals_by_stage"]["New"] == 150.0
    assert result["totals_by_stage"]["Won"] == 250.0
    assert result["totals_by_stage"]["Lost"] == 0.0
    assert result["total_value"] == 400.0


def test_list_on_empty_collection_still_draws_every_stage(store):
    svc = _service()
    result = asyncio.run(svc.list_deals())
    assert list(result["deals"].keys()) == STAGES
    assert all(value == 0.0 for value in result["totals_by_stage"].values())
    assert result["total_value"] == 0.0


def test_list_folds_an_unexpected_stage_into_the_first_column(store):
    store.docs.append({"id": "legacy", "title": "Old", "stage": "Archived", "value": 10})
    svc = _service()
    result = asyncio.run(svc.list_deals())
    assert result["deals"]["New"][0]["title"] == "Old"
    assert result["total_value"] == 10.0


# ── patch ───────────────────────────────────────────────────────────────────

def test_patch_moves_stage_and_preserves_the_other_fields(store):
    svc = _service()
    deal = asyncio.run(
        svc.create_deal(
            {
                "title": "Ring order",
                "phone": "9429159819",
                "stage": "New",
                "value": 25000,
                "notes": "wants hallmark",
            }
        )
    )
    moved = asyncio.run(svc.update_deal(deal["id"], {"stage": "Negotiation"}))

    assert moved["stage"] == "Negotiation"
    assert moved["title"] == "Ring order"
    assert moved["phone"] == "9429159819"
    assert moved["value"] == 25000.0
    assert moved["notes"] == "wants hallmark"
    assert moved["id"] == deal["id"]
    assert moved["created_at"] == deal["created_at"]


def test_patch_can_change_several_fields_at_once(store):
    svc = _service()
    deal = asyncio.run(svc.create_deal({"title": "Ring", "value": 100}))
    updated = asyncio.run(
        svc.update_deal(deal["id"], {"title": "Ring set", "value": 900, "phone": "9123456789"})
    )
    assert updated["title"] == "Ring set"
    assert updated["value"] == 900.0
    assert updated["phone"] == "9123456789"


def test_patch_a_missing_deal_returns_none(store):
    svc = _service()
    assert asyncio.run(svc.update_deal("no-such-id", {"stage": "Won"})) is None


def test_patch_with_a_bad_stage_still_raises(store):
    svc = _service()
    deal = asyncio.run(svc.create_deal({"title": "Ring"}))
    with pytest.raises(ValueError):
        asyncio.run(svc.update_deal(deal["id"], {"stage": "Nope"}))


# ── delete ──────────────────────────────────────────────────────────────────

def test_delete_removes_then_reports_absent(store):
    svc = _service()
    deal = asyncio.run(svc.create_deal({"title": "Ring"}))
    assert asyncio.run(svc.delete_deal(deal["id"])) is True
    assert asyncio.run(svc.delete_deal(deal["id"])) is False
    assert store.docs == []


# ── router HTTP mapping ─────────────────────────────────────────────────────

def _router():
    from app.routers import whatsapp_pipelines as router

    return router


def test_router_create_returns_400_with_the_service_message(store):
    router = _router()
    spec = router.DealSpec(title="Ring", stage="Nope")
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router.create_pipeline_deal(spec, current_user={"username": "boss"}))
    assert caught.value.status_code == 400
    assert "Stage must be one of" in caught.value.detail


def test_router_create_rejects_an_empty_title_with_400(store):
    router = _router()
    spec = router.DealSpec(title="   ")
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router.create_pipeline_deal(spec, current_user={"username": "boss"}))
    assert caught.value.status_code == 400


def test_router_patch_missing_deal_is_404(store):
    router = _router()
    spec = router.DealPatch(stage="Won")
    with pytest.raises(HTTPException) as caught:
        asyncio.run(
            router.update_pipeline_deal("missing", spec, current_user={"username": "boss"})
        )
    assert caught.value.status_code == 404


def test_router_patch_bad_stage_is_400(store):
    router = _router()
    svc = _service()
    deal = asyncio.run(svc.create_deal({"title": "Ring"}))
    spec = router.DealPatch(stage="Nope")
    with pytest.raises(HTTPException) as caught:
        asyncio.run(
            router.update_pipeline_deal(deal["id"], spec, current_user={"username": "boss"})
        )
    assert caught.value.status_code == 400


def test_router_delete_missing_deal_is_404(store):
    router = _router()
    with pytest.raises(HTTPException) as caught:
        asyncio.run(router.delete_pipeline_deal("missing", current_user={"username": "boss"}))
    assert caught.value.status_code == 404


def test_router_delete_existing_deal_is_ok(store):
    router = _router()
    svc = _service()
    deal = asyncio.run(svc.create_deal({"title": "Ring"}))
    result = asyncio.run(
        router.delete_pipeline_deal(deal["id"], current_user={"username": "boss"})
    )
    assert result == {"deleted": True, "deal_id": deal["id"]}


def test_router_get_groups_the_board(store):
    router = _router()
    svc = _service()
    asyncio.run(svc.create_deal({"title": "A", "stage": "Quoted", "value": 300}))
    result = asyncio.run(router.get_pipelines(current_user={"username": "viewer"}))
    assert result["stages"] == STAGES
    assert result["totals_by_stage"]["Quoted"] == 300.0
    assert result["total_value"] == 300.0
