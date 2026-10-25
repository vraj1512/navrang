"""Household grouping and old-customer import matching."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.services.customer_families import (  # noqa: E402
    family_suggestions,
    normalize_father,
    normalize_phone,
    surname_of,
)
from app.services.whatsapp_campaigns import plan_audience  # noqa: E402
from scripts.import_munim_customers import plan_import  # noqa: E402


def test_normalize_phone_accepts_common_shapes():
    assert normalize_phone("+91 94291 59819") == "9429159819"
    assert normalize_phone("09429159819") == "9429159819"
    assert normalize_phone("9429159819") == "9429159819"
    assert normalize_phone("12345") == ""
    assert normalize_phone("5429159819") == ""
    assert normalize_phone(None) == ""


def test_father_prefix_only_stripped_for_relation_form():
    # Munim writes S/o as a capital prefix. A real name keeps its S.
    assert normalize_father("SNikesh") == "nikesh"
    assert normalize_father("Suresh") == "suresh"
    assert normalize_father("WYuvrajsinh") == "yuvrajsinh"
    assert normalize_father("S") == ""
    assert normalize_father("NULL") == ""


def test_surname_is_last_name_token():
    assert surname_of({"name": "Mahipatbhai Basiya"}) == "basiya"
    assert surname_of({"name": "Mr. Vraj Anandpara"}) == "anandpara"
    assert surname_of({"name": ""}) == ""


def _customer(**overrides):
    base = {
        "id": "c1", "name": "A", "contact": None, "father_name": None,
        "address": None, "city": "Junagadh", "family_id": None,
    }
    base.update(overrides)
    return base


def test_shared_phone_is_high_confidence_suggestion():
    a = _customer(id="a", name="Rameshbhai Patel", contact="9876543210")
    b = _customer(id="b", name="Sitaben Patel", contact="+91 98765 43210")
    suggestions = family_suggestions([a, b])
    assert suggestions[0]["reason"] == "shared_phone"
    assert suggestions[0]["confidence"] == "high"


def test_linked_family_is_not_suggested_again():
    a = _customer(id="a", name="Rameshbhai Patel", contact="9876543210", family_id="fam1")
    b = _customer(id="b", name="Sitaben Patel", contact="9876543210", family_id="fam1")
    assert family_suggestions([a, b]) == []


def test_same_father_suggestion():
    a = _customer(id="a", name="Amit Divraniya", father_name="SNikesh", contact="9000000001")
    b = _customer(id="b", name="Bhavin Divraniya", father_name="Nikesh", contact="9000000002")
    suggestions = family_suggestions([a, b])
    assert any(s["reason"] == "same_father" for s in suggestions)


def test_large_surname_address_cluster_is_not_suggested():
    people = [
        _customer(id="c%d" % i, name="Person%d Divraniya" % i,
                  address="Dhandhusar", contact="90000000%02d" % i)
        for i in range(8)
    ]
    assert family_suggestions(people, max_members=6) == []


def test_import_matches_existing_by_phone_and_fills_only_empty_fields():
    existing = [{
        "id": "e1", "munim_user_id": None, "name": "Vraj Anandpara",
        "contact": "9429159819", "address": None, "city": "Junagadh",
        "father_name": "Nikesh", "legacy_invoice_count": 0,
    }]
    by_phone = {"9429159819": existing}
    record = {
        "munim_user_id": "10002", "name": "Vraj Anandpara", "contact": "9429159819",
        "address": "Alkapuri", "city": "Junagadh", "father_name": "Other",
        "legacy_invoice_count": 4, "legacy_total_spend": 5000.0,
    }
    plan = plan_import([record], existing, {}, by_phone, {})
    assert plan[0]["action"] == "update"
    assert plan[0]["existing_id"] == "e1"


def test_import_never_merges_two_old_customers_into_one_phone_match():
    existing = [{"id": "e1", "munim_user_id": "10002", "name": "Vraj",
                 "contact": "9429159819", "city": "Junagadh", "legacy_invoice_count": 0}]
    by_munim = {"10002": existing[0]}
    by_phone = {"9429159819": existing}
    record = {
        "munim_user_id": "10999", "name": "Someone Else", "contact": "9429159819",
        "city": "Junagadh", "legacy_invoice_count": 0,
    }
    plan = plan_import([record], existing, by_munim, by_phone, {})
    assert plan[0]["action"] == "review"
    assert "10002" in plan[0]["note"]


def test_import_matches_name_and_city_only_when_no_phone_exists():
    existing = [{"id": "e1", "munim_user_id": None, "name": "Bhavika Bapodra",
                 "contact": None, "city": "Junagadh", "legacy_invoice_count": 0}]
    by_name_city = {("bhavika bapodra", "junagadh"): existing}
    record = {
        "munim_user_id": "10005", "name": "Bhavika Bapodra", "contact": "",
        "city": "Junagadh", "legacy_invoice_count": 0,
    }
    plan = plan_import([record], existing, {}, {}, by_name_city)
    assert plan[0]["action"] == "update"
    assert plan[0]["note"].startswith("matched by name")


def test_audience_sends_once_per_family():
    customers = [
        {"id": "1", "name": "Husband", "contact": "9876543210", "family_id": "fam"},
        {"id": "2", "name": "Wife", "contact": "9876543211", "family_id": "fam"},
        {"id": "3", "name": "Other", "contact": "9876543212", "family_id": None},
    ]
    plan = plan_audience(customers, set(), set(), 100)
    assert plan["total"] == 2
    assert plan["skipped"]["duplicate_family"] == 1


def test_audience_family_link_does_not_block_other_people():
    customers = [
        {"id": "1", "name": "A", "contact": "9876543210", "family_id": "fam1"},
        {"id": "2", "name": "B", "contact": "9876543211", "family_id": "fam2"},
    ]
    plan = plan_audience(customers, set(), set(), 100)
    assert plan["total"] == 2
