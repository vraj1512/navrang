"""Household detail endpoint: consensus rules and one light endpoint check."""

import os
import sys
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.routers import customer_household as module  # noqa: E402


def _request():
    return SimpleNamespace(client=None, headers={}, cookies={}, query_params={})


async def _no_ie1_only():
    return []


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def __aiter__(self):
        self.iterator = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self.iterator)
        except StopIteration:
            raise StopAsyncIteration


class Customers:
    def __init__(self, rows):
        self.rows = rows
        self.last_query = None

    def find(self, query, projection):
        self.last_query = query
        assert projection["_id"] == 0
        assert projection["id"] == 1
        return Cursor(self.rows)


class Financial:
    def __init__(self, rows, expected_status):
        self.rows = rows
        self.expected_status = expected_status
        self.pipeline = None

    def aggregate(self, pipeline):
        self.pipeline = pipeline
        firm_filter, match = pipeline[0]["$match"]["$and"]
        assert firm_filter["$or"][0] == {"firm_id": "NJ"}
        assert match["deleted_at"] is None
        assert match["status"] == self.expected_status
        assert set(match["customer_id"]["$in"]) == {"a", "b"}
        return Cursor(self.rows)


def _member(**overrides):
    base = {
        "id": "a", "name": "Rameshbhai Patel", "contact": "9876543210",
        "father_name": "Suresh", "address": None, "village": None, "city": None,
        "state": None, "pincode": None, "religion": None, "caste": None,
        "family_id": "fam1", "munim_user_id": None, "legacy_total_spend": 0,
    }
    base.update(overrides)
    return base


def test_consistent_group_is_reported():
    result = module.household_consensus([
        _member(religion="Hindu", caste="Patel"),
        _member(id="b", religion="hindu", caste="patel"),
    ])
    assert result == {"religion": "Hindu", "caste": "Patel", "group_mixed": False}


def test_disagreeing_members_are_mixed_not_head_inherited():
    result = module.household_consensus([
        _member(religion="Hindu", caste="Patel"),
        _member(id="b", religion="Jain", caste="Patel"),
    ])
    assert result["religion"] is None
    assert result["caste"] == "Patel"
    assert result["group_mixed"] is True


def test_blank_labels_do_not_make_a_household_mixed():
    result = module.household_consensus([
        _member(religion="Jain"),
        _member(id="b", religion=""),
    ])
    assert result == {"religion": "Jain", "caste": None, "group_mixed": False}


def test_build_household_orders_by_legacy_spend_and_sums_money():
    result = module.build_household(
        "fam1",
        [
            _member(id="a", name="Small", legacy_total_spend=100, contact="9876543210"),
            _member(
                id="b", name="Head", legacy_total_spend=900, contact="9123456789",
                address="Main Road", religion="Hindu", caste="Patel",
            ),
        ],
        {"total": 2500.5, "count": 4, "last": "2026-01-02T10:00:00"},
        75.25,
    )
    assert result["name"] == "Head"
    assert result["member_count"] == 2
    assert [m["id"] for m in result["members"]] == ["b", "a"]
    assert result["contacts"] == ["9123456789", "9876543210"]
    assert result["total_legacy_spend"] == 1000
    assert result["total_purchases"] == 2500.5
    assert result["total_invoices"] == 4
    assert result["udhar_balance"] == 75.25
    assert result["last_purchase_at"] == "2026-01-02T10:00:00"
    assert result["has_address"] is True
    assert result["group_mixed"] is False


def test_legacy_invoice_date_is_the_fallback_last_purchase():
    result = module.build_household(
        "fam1",
        [
            _member(legacy_last_invoice_date="2023-05-01"),
            _member(id="b", legacy_last_invoice_date="2024-06-01"),
        ],
    )
    assert result["last_purchase_at"] == "2024-06-01"
    assert result["total_invoices"] == 0
    assert result["udhar_balance"] == 0


def test_household_without_any_address_is_flagged():
    result = module.build_household("fam1", [_member(), _member(id="b")])
    assert result["has_address"] is False


def test_a_city_or_village_alone_is_not_a_mailable_address():
    result = module.build_household(
        "fam1",
        [_member(city="Sihor"), _member(id="b", village="Budhel")],
    )
    assert result["has_address"] is False


@pytest.mark.asyncio
async def test_endpoint_rolls_up_members_and_money(monkeypatch):
    customers = Customers([
        _member(id="a", name="Rameshbhai Patel", legacy_total_spend=500, address="Main Road"),
        _member(id="b", name="Sitaben Patel", legacy_total_spend=100, address="Main Road"),
    ])
    invoices = Financial(
        [{"_id": None, "total": 1200, "count": 3, "last": "2026-02-01T09:00:00"}],
        "Finalized",
    )
    debits = Financial([{"_id": None, "total": 200}], {"$in": ["pending", "partial", "overdue"]})
    monkeypatch.setattr(module.database, "db", SimpleNamespace(
        customers=customers, invoices=invoices, customer_debits=debits,
    ))
    monkeypatch.setattr(module, "ie1_only_customer_ids", _no_ie1_only)

    result = await module.get_household("fam1", request=_request(), firm_id="NJ", _={})

    assert customers.last_query == {"family_id": "fam1", "deleted_at": None}
    assert result["family_id"] == "fam1"
    assert result["member_count"] == 2
    assert result["total_legacy_spend"] == 600
    assert result["total_purchases"] == 1200
    assert result["total_invoices"] == 3
    assert result["udhar_balance"] == 200
    assert result["last_purchase_at"] == "2026-02-01T09:00:00"


@pytest.mark.asyncio
async def test_endpoint_404_when_no_active_members(monkeypatch):
    monkeypatch.setattr(module.database, "db", SimpleNamespace(customers=Customers([])))
    monkeypatch.setattr(module, "ie1_only_customer_ids", _no_ie1_only)
    with pytest.raises(HTTPException) as error:
        await module.get_household("gone", request=_request(), firm_id="NJ", _={})
    assert error.value.status_code == 404