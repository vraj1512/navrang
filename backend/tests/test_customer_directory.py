"""Customer directory rules: source tags, duplicate evidence, merge safety."""

import os
import sys
import asyncio
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from app.services.customer_directory import (  # noqa: E402
    duplicate_groups,
    merge_check,
    merge_update,
    normalize_tag,
    normalize_tags,
    source_tags,
)


def _customer(**overrides):
    base = {
        "id": "c1", "name": "A", "father_name": None, "contact": None,
        "address": None, "city": "Junagadh", "village": None,
        "family_id": None, "munim_user_id": None, "created_at": "2025-11-01",
        "legacy_invoice_count": 0, "legacy_total_spend": 0.0,
        "legacy_last_invoice_date": None, "tags": None,
    }
    base.update(overrides)
    return base


def test_source_tags_old_new_both():
    old = _customer(munim_user_id="10002", created_at="2026-10-25T10:00:00+05:30")
    new = _customer(munim_user_id=None, created_at="2025-11-01T10:00:00+05:30")
    both = _customer(munim_user_id="10002", created_at="2025-11-01T10:00:00+05:30")
    assert source_tags(old) == ["old-erp"]
    assert source_tags(new) == ["new-erp"]
    assert source_tags(both) == ["old-erp", "new-erp"]
    assert source_tags(_customer(merged_count=1)) == ["new-erp", "merged"]


def test_tag_normalisation_blocks_reserved_and_bad_shapes():
    assert normalize_tag("VIP") == "vip"
    assert normalize_tag("follow-up") == "follow-up"
    assert normalize_tag("old-erp") is None
    assert normalize_tag("duplicate") is None
    assert normalize_tag("x") is None
    assert normalize_tag("has space") is None
    assert normalize_tags(["VIP", "vip", "bridal", "a"]) == ["vip", "bridal"]


def test_duplicate_requires_corroboration():
    a = _customer(id="a", name="Prakashbhai Mevada", father_name="Jagdishbhai", contact="9727317798")
    b = _customer(id="b", name="Prakashbhai Mevada", father_name="Jagdishbhai", contact=None)
    groups = duplicate_groups([a, b])
    assert len(groups) == 1
    assert groups[0]["confidence"] == "high"
    assert "same father name" in groups[0]["reasons"]


def test_duplicate_never_suggests_different_fathers():
    a = _customer(id="a", name="Rajubhai Divraniya", father_name="Mangabhai", contact="9925156957")
    b = _customer(id="b", name="Rajubhai Divraniya", father_name="Parbatbhai", contact="9724033108")
    assert duplicate_groups([a, b]) == []


def test_duplicate_never_suggests_siblings():
    a = _customer(id="a", name="Amit Divraniya", father_name="Nikesh", contact="9000000001")
    b = _customer(id="b", name="Bhavin Divraniya", father_name="Nikesh", contact="9000000002")
    assert duplicate_groups([a, b]) == []


def test_duplicate_needs_more_than_a_common_name():
    a = _customer(id="a", name="Khimabhai Gareja", contact="9825786760")
    b = _customer(id="b", name="Khimabhai Gareja", contact="7600003038")
    assert duplicate_groups([a, b]) == []


def test_duplicate_uses_middle_name_when_corroborated():
    a = _customer(
        id="a", name="Manishaben Prakashbhai Basiya",
        father_name="Prakashbhai", contact="7878482888", city="Junagadh",
    )
    b = _customer(
        id="b", name="Manishaben Basiya",
        father_name="Prakashbhai", contact=None, city="Junagadh",
    )
    groups = duplicate_groups([a, b])
    assert len(groups) == 1
    assert "middle name on one record only" in groups[0]["reasons"]
    assert groups[0]["confidence"] == "medium"


def test_duplicate_matches_spelled_out_middle_name():
    a = _customer(
        id="a", name="Manishaben Prakashbhai Basiya",
        father_name="Prakashbhai", contact="7878482888", city="Junagadh",
    )
    b = _customer(
        id="b", name="Manishaben Prakashbhai Basiya",
        father_name="Prakashbhai", contact="9000000000", city="Junagadh",
    )
    groups = duplicate_groups([a, b])
    assert len(groups) == 1
    assert "same middle name" in groups[0]["reasons"]
    assert groups[0]["confidence"] == "high"


def test_duplicate_ignores_different_middle_names_without_other_evidence():
    a = _customer(id="a", name="Amit Rajeshbhai Patel", city="Junagadh")
    b = _customer(id="b", name="Amit Sureshbhai Patel", city="Junagadh")
    assert duplicate_groups([a, b]) == []


def test_duplicate_accepts_a_close_address_spelling():
    a = _customer(
        id="a", name="Khimabhai Gareja",
        address="Sudama, Chaya Ratanpar Road, Hanuman Mandir ni bajuma",
        city="Junagadh",
    )
    b = _customer(
        id="b", name="Khimabhai Gareja",
        address="Sudama Chaya Ratanpar Road Hanuman Mandir",
        city="Junagadh",
    )
    groups = duplicate_groups([a, b])
    assert len(groups) == 1
    assert "similar address" in groups[0]["reasons"]


def test_merge_check_blocks_different_people_and_phones():
    keeper = _customer(id="k", name="Prakashbhai Mevada", father_name="Jagdishbhai", contact="9727317798")
    same = _customer(id="d", name="Prakashbhai Mevada", father_name="Jagdishbhai", contact=None)

    ok, _ = merge_check(keeper, same, False)
    assert ok

    different_phone = _customer(id="d2", name="Prakashbhai Mevada", father_name="Jagdishbhai", contact="9000000000")
    ok, reason = merge_check(keeper, different_phone, False)
    assert not ok and "different phone" in reason
    ok, _ = merge_check(keeper, different_phone, True)
    assert ok

    different_name = _customer(id="d3", name="Daxaben Tank", father_name="Jagdishbhai", contact=None)
    ok, reason = merge_check(keeper, different_name, True)
    assert not ok and "names" in reason

    different_father = _customer(id="d4", name="Prakashbhai Mevada", father_name="Mohanbhai", contact=None)
    ok, reason = merge_check(keeper, different_father, True)
    assert not ok and "father" in reason

    bare = _customer(id="d5", name="Prakashbhai Mevada", father_name=None, contact=None)
    ok, reason = merge_check(keeper, bare, False)
    assert not ok and "evidence" in reason


def test_weak_pair_is_refused_by_default():
    """Same name and city, but nothing that corroborates the identity."""
    keeper = _customer(id="k", name="Prakashbhai Mevada", city="Junagadh")
    weak = _customer(id="d", name="Prakashbhai Mevada", city="Junagadh")

    ok, reason = merge_check(keeper, weak, False)
    assert not ok
    assert "not enough matching evidence" in reason


def test_weak_pair_is_allowed_when_weak_match_is_allowed():
    keeper = _customer(id="k", name="Prakashbhai Mevada", city="Junagadh")
    weak = _customer(id="d", name="Prakashbhai Mevada", city="Junagadh")

    ok, reason = merge_check(keeper, weak, False, allow_weak_match=True)
    assert ok and reason == ""


def test_weak_match_override_still_blocks_conflicting_father_names():
    keeper = _customer(id="k", name="Prakashbhai Mevada", father_name="Jagdishbhai")
    other = _customer(id="d", name="Prakashbhai Mevada", father_name="Mohanbhai")

    ok, reason = merge_check(keeper, other, True, allow_weak_match=True)
    assert not ok and "father" in reason


def test_weak_match_override_still_blocks_different_names():
    keeper = _customer(id="k", name="Prakashbhai Mevada")
    other = _customer(id="d", name="Daxaben Tank")

    ok, reason = merge_check(keeper, other, True, allow_weak_match=True)
    assert not ok and "names" in reason


def test_merge_router_requires_admin_for_weak_match(monkeypatch):
    from app.routers import customers as customers_router

    # The gate fires before the database is touched, so no fake db is needed.
    monkeypatch.setattr(
        customers_router.database, "db", SimpleNamespace(customers=object())
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            customers_router.merge_customers(
                request=SimpleNamespace(client=None),
                payload={"keeper_id": "k", "duplicate_ids": ["d"], "allow_weak_match": True},
                current_user={"id": "u1", "role": "staff"},
            )
        )

    assert error.value.status_code == 403
    assert error.value.detail == "Only an admin can merge records without matching evidence"


def test_merge_update_sums_history_and_keeps_existing_fields():
    keeper = _customer(
        id="k", name="Aminbhai Ladak", contact="9825846588", address="Shapur",
        legacy_invoice_count=0, legacy_total_spend=0.0, tags=["vip"],
    )
    duplicate = _customer(
        id="d", name="Aminbhai Ladak", contact=None, address="Other address",
        legacy_invoice_count=1, legacy_total_spend=115509.9,
        legacy_last_invoice_date="2024-11-30", tags=["bridal"], munim_user_id="10764",
    )
    update = merge_update(keeper, duplicate)
    assert "address" not in update  # never overwrite a filled field
    assert update["legacy_invoice_count"] == 1
    assert update["legacy_total_spend"] == 115509.9
    assert update["legacy_last_invoice_date"] == "2024-11-30"
    assert update["tags"] == ["vip", "bridal"]
    assert update["munim_user_id"] == "10764"
    assert update["merged_count"] == 1


def test_merge_update_keeps_the_only_phone_number():
    keeper = _customer(id="k", name="Aminbhai Ladak", contact=None)
    duplicate = _customer(id="d", name="Aminbhai Ladak", contact="9825846588")
    update = merge_update(keeper, duplicate)
    assert update["contact"] == "9825846588"


def test_merge_update_never_overwrites_the_keepers_phone():
    keeper = _customer(id="k", name="Aminbhai Ladak", contact="9825846588")
    duplicate = _customer(id="d", name="Aminbhai Ladak", contact="9000000000")
    update = merge_update(keeper, duplicate)
    assert "contact" not in update
