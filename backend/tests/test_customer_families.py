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
from scripts.extract_munim_customers import read_tables  # noqa: E402
from scripts.import_munim_customers import clean_text, plan_import, same_person  # noqa: E402


def test_mysql_escapes_are_unescaped():
    assert clean_text('\\"Shivkrupa\\"') == '"Shivkrupa"'
    assert clean_text("a\\nb") == "a\nb"
    assert clean_text("plain") == "plain"


def test_extractor_unescapes_quotes_and_newlines():
    sql = (
        "CREATE TABLE `t` (\n  `a` varchar(20)\n) ENGINE=InnoDB;\n"
        "INSERT INTO `t` VALUES ('x\\\"y'),('a\\nb');\n"
    )
    _cols, rows = read_tables(sql, ["t"])["t"]
    assert rows == [['x"y'], ["a\nb"]]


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


def test_same_person_ignores_honorific_suffix():
    assert same_person("Hiteshkumar Devrajbhai Vasan", "Hiteshbhai Vasan")
    assert same_person("Akabarbhai Sulemanbhai Mori", "Akbar Mori")
    assert same_person("Rajubha Mangabhai Divraniya", "Rajubhai Divraniya")


def test_same_person_is_false_for_spouses_on_one_phone():
    assert not same_person("Daxaben Dhirajlal Tank", "Dhirubhai Tank")
    assert not same_person("Rakeshbhai Jayantibhai Rathod", "Pushpaben Rathod")
    assert not same_person("Deepa Patel", "Dudabhai Popaniya")


def test_import_keeps_two_people_on_one_phone_as_family():
    existing = [{"id": "e1", "munim_user_id": None, "name": "Dhirubhai Tank",
                 "contact": "8154903026", "city": "Junagadh", "legacy_invoice_count": 0}]
    by_phone = {"8154903026": existing}
    record = {
        "munim_user_id": "10999", "name": "Daxaben Dhirajlal Tank", "contact": "8154903026",
        "city": "Junagadh", "legacy_invoice_count": 0,
    }
    plan = plan_import([record], existing, {}, by_phone, {})
    assert plan[0]["action"] == "insert_family"
    assert plan[0]["shared_with_id"] == "e1"


def test_import_reviews_the_same_person_under_two_old_ids():
    existing = [{"id": "e1", "munim_user_id": "10002", "name": "Vraj",
                 "contact": "9429159819", "city": "Junagadh", "legacy_invoice_count": 0}]
    by_munim = {"10002": existing[0]}
    by_phone = {"9429159819": existing}
    record = {
        "munim_user_id": "10999", "name": "Vraj Anandpara", "contact": "9429159819",
        "city": "Junagadh", "legacy_invoice_count": 0,
    }
    plan = plan_import([record], existing, by_munim, by_phone, {})
    assert plan[0]["action"] == "review"
    assert "10002" in plan[0]["note"]


def test_import_skips_an_old_customer_that_was_merged_away():
    existing = [{
        "id": "e1", "munim_user_id": "10999", "name": "Prakashbhai Mevada",
        "contact": None, "city": "Junagadh", "deleted_at": "2026-10-25T14:00:00+05:30",
        "source_note": "Merged into Prakashbhai Mevada (keeper)",
    }]
    record = {
        "munim_user_id": "10999", "name": "Prakashbhai Mevada", "contact": "",
        "city": "Junagadh", "legacy_invoice_count": 0,
    }
    plan = plan_import([record], existing, {"10999": existing[0]}, {}, {})
    assert plan[0]["action"] == "skip"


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


# ── household group ─────────────────────────────────────────────────────────

import asyncio  # noqa: E402
from types import SimpleNamespace  # noqa: E402
from unittest.mock import AsyncMock  # noqa: E402

import pytest  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from app.routers import customers as customers_router  # noqa: E402


class FakeFamilyCustomers:
    def __init__(self, matched=2):
        self.matched = matched
        self.calls = []

    async def update_many(self, query, update):
        self.calls.append((query, update))
        return SimpleNamespace(matched_count=self.matched, modified_count=self.matched)


def test_household_group_agrees_case_insensitively():
    members = [
        {"religion": "Jain", "caste": "Vania"},
        {"religion": "jain", "caste": "vania"},
    ]
    assert customers_router._household_group(members) == ("Jain", "Vania", False)


def test_household_group_flags_members_who_disagree():
    members = [{"religion": "Jain"}, {"religion": "Hindu"}]
    religion, caste, mixed = customers_router._household_group(members)
    assert religion is None
    assert caste is None
    assert mixed is True


def test_household_group_ignores_blank_members():
    members = [{"religion": "", "caste": None}, {"religion": "Hindu", "caste": "Lohana"}]
    assert customers_router._household_group(members) == ("Hindu", "Lohana", False)


def test_family_group_endpoint_writes_every_member(monkeypatch):
    fake = FakeFamilyCustomers(matched=3)
    audit = AsyncMock()
    monkeypatch.setattr(customers_router.database, "db", SimpleNamespace(customers=fake))
    monkeypatch.setattr(customers_router, "create_audit_log", audit)

    result = asyncio.run(customers_router.set_family_group(
        {"family_id": "f1", "religion": "Jain", "caste": "Vania"},
        {"username": "tester"},
    ))

    assert result == {"family_id": "f1", "updated": 3, "religion": "Jain", "caste": "Vania"}
    query, update = fake.calls[0]
    assert query == {"family_id": "f1", "deleted_at": None}
    assert update["$set"]["religion"] == "Jain"
    assert update["$set"]["caste"] == "Vania"
    assert update["$set"]["updated_at"]
    audit.assert_awaited_once()


def test_family_group_endpoint_blank_fields_clear_the_group(monkeypatch):
    fake = FakeFamilyCustomers(matched=1)
    monkeypatch.setattr(customers_router.database, "db", SimpleNamespace(customers=fake))
    monkeypatch.setattr(customers_router, "create_audit_log", AsyncMock())

    asyncio.run(customers_router.set_family_group(
        {"family_id": "f1", "religion": "", "caste": "  "},
        {"username": "tester"},
    ))

    assert fake.calls[0][1]["$set"]["religion"] is None
    assert fake.calls[0][1]["$set"]["caste"] is None


def test_family_group_endpoint_rejects_a_missing_household(monkeypatch):
    fake = FakeFamilyCustomers(matched=0)
    monkeypatch.setattr(customers_router.database, "db", SimpleNamespace(customers=fake))
    monkeypatch.setattr(customers_router, "create_audit_log", AsyncMock())

    with pytest.raises(HTTPException) as error:
        asyncio.run(customers_router.set_family_group(
            {"family_id": "missing", "religion": "Jain"}, {"username": "tester"},
        ))
    assert error.value.status_code == 404


def test_same_person_accepts_transliteration_variants():
    from app.services.customer_families import same_person

    assert same_person("Mahammadbhai Mithubhai Solanki", "Mohmadbhai Solanki")
    assert same_person("Muhammad Ali", "Mohmad Ali")
    assert same_person("Mahammadbhai Solanki", "Mohmadbhai Patel") is False
    assert same_person("Ramesh Shah", "Suresh Shah") is False
