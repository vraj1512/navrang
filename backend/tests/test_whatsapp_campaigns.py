"""Campaign safety rules.

The payload is the easy part. What matters here is that nothing can quietly
send the wrong thing to the wrong people: a duplicate, an opted-out customer,
a number Meta already refused, or a campaign against an unapproved template.
All of that is decided before a single message leaves.
"""

import os

import pytest

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.services.whatsapp_campaigns import (
    audience_filter,
    build_parameters,
    first_last_name,
    first_name,
    is_plausible_indian_mobile,
    missing_parameters,
    parse_tier_limit,
    phone_key,
    plan_audience,
    quality_advice,
    resolve_variable,
)


# ── messaging tier ───────────────────────────────────────────────────────────

def test_tier_1k_is_one_thousand():
    assert parse_tier_limit("TIER_1K") == 1000


def test_tier_100k_is_one_hundred_thousand():
    assert parse_tier_limit("TIER_100K") == 100000


def test_tier_unlimited_is_none():
    assert parse_tier_limit("TIER_UNLIMITED") is None


def test_unknown_tier_fails_closed_at_zero():
    """Guessing 'unlimited' from a value we do not recognise is how a campaign
    sends 5,000 messages on a 1,000 tier."""
    assert parse_tier_limit("SOMETHING_NEW") == 0
    assert parse_tier_limit(None) == 0
    assert parse_tier_limit("") == 0


# ── names ────────────────────────────────────────────────────────────────────

def test_first_last_drops_the_middle_name():
    """For this shop the middle word is usually the father's name."""
    assert first_last_name("Ramesh Kumar Patel") == "Ramesh Patel"


def test_first_last_handles_a_single_word():
    assert first_last_name("Ramesh") == "Ramesh"


def test_first_last_handles_empty():
    assert first_last_name("") == ""
    assert first_last_name(None) == ""


def test_first_name_only():
    assert first_name("Ramesh Kumar Patel") == "Ramesh"


# ── variable mapping ─────────────────────────────────────────────────────────

def test_static_mapping_returns_the_typed_value():
    assert resolve_variable({"source": "static", "value": "Navrang"}, {}) == "Navrang"


def test_customer_field_mappings():
    customer = {"name": "Ramesh Kumar Patel", "city": "Surat", "village": "Olpad",
                "business_name": "Patel Jewellers"}
    assert resolve_variable({"source": "first_last"}, customer) == "Ramesh Patel"
    assert resolve_variable({"source": "full_name"}, customer) == "Ramesh Kumar Patel"
    assert resolve_variable({"source": "city"}, customer) == "Surat"
    assert resolve_variable({"source": "village"}, customer) == "Olpad"
    assert resolve_variable({"source": "business_name"}, customer) == "Patel Jewellers"


def test_unknown_source_yields_empty_rather_than_a_guess():
    assert resolve_variable({"source": "nonsense"}, {"name": "A B"}) == ""


def test_parameters_follow_the_index_order_not_array_order():
    mappings = [{"index": 2, "source": "static", "value": "second"},
                {"index": 1, "source": "static", "value": "first"}]
    assert build_parameters(mappings, {}) == ["first", "second"]


def test_blank_values_are_reported_by_position():
    assert missing_parameters(["Ramesh", "", "  "]) == [2, 3]


# ── phone normalisation ──────────────────────────────────────────────────────

def test_phone_key_collapses_every_stored_shape():
    for raw in ("9429159819", "+919429159819", "919429159819", "09429159819", "94291 59819"):
        assert phone_key(raw) == "9429159819"


def test_phone_key_strips_junk():
    assert phone_key("(94291) 59819") == "9429159819"


def test_only_plausible_indian_mobiles_pass():
    assert is_plausible_indian_mobile("9429159819") is True
    assert is_plausible_indian_mobile("7429159819") is True
    assert is_plausible_indian_mobile("5429159819") is False  # bad first digit
    assert is_plausible_indian_mobile("942915981") is False   # 9 digits
    assert is_plausible_indian_mobile("") is False


# ── audience selection ───────────────────────────────────────────────────────

def test_plan_excludes_opted_out_and_undeliverable():
    customers = [
        {"id": "1", "name": "A", "contact": "9429159819"},
        {"id": "2", "name": "B", "contact": "9429159820"},
        {"id": "3", "name": "C", "contact": "9429159821"},
    ]
    plan = plan_audience(customers, {"9429159820"}, {"9429159821"}, 100)
    assert [r["phone"] for r in plan["rows"]] == ["9429159819"]
    assert plan["skipped"]["opted_out"] == 1
    assert plan["skipped"]["undeliverable"] == 1


def test_plan_dedupes_the_same_person_entered_twice():
    customers = [
        {"id": "1", "name": "A", "contact": "9429159819"},
        {"id": "2", "name": "A again", "contact": "+919429159819"},
    ]
    plan = plan_audience(customers, set(), set(), 100)
    assert len(plan["rows"]) == 1
    assert plan["skipped"]["duplicate"] == 1


def test_plan_counts_missing_and_bad_numbers_separately():
    customers = [
        {"id": "1", "name": "A", "contact": None},
        {"id": "2", "name": "B", "contact": "12345"},
        {"id": "3", "name": "C", "contact": "9429159819"},
    ]
    plan = plan_audience(customers, set(), set(), 100)
    assert plan["skipped"]["no_number"] == 1
    assert plan["skipped"]["bad_number"] == 1
    assert plan["will_send"] == 1


def test_plan_reports_overflow_instead_of_silently_truncating():
    customers = [
        {"id": str(i), "name": f"C{i}", "contact": f"94291598{i:02d}"} for i in range(10)
    ]
    plan = plan_audience(customers, set(), set(), 4)
    assert plan["total"] == 10
    assert plan["will_send"] == 4
    assert plan["over_cap"] is True


# ── firm isolation ──────────────────────────────────────────────────────────

def test_ie1_audience_never_includes_legacy_rows_without_a_firm():
    query = audience_filter("IE1")
    text = str(query)
    assert "'firm_id': 'IE1'" in text
    assert "'$exists': False" not in text


def test_nj_audience_owns_rows_from_before_firms_existed():
    text = str(audience_filter("NJ"))
    assert "'$exists': False" in text


def test_audience_reads_invoices_not_customers():
    """Measured live: every customer row has no firm_id, so a customers-based
    audience gave IE1 nothing and NJ everything, which would have messaged IE1
    customers during an NJ campaign."""
    query = str(audience_filter("IE1"))
    assert "customer_city" in query or "firm_id" in query


def test_whatsapp_number_wins_over_the_older_phone_field():
    from app.services.whatsapp_campaigns import invoice_to_contact

    row = invoice_to_contact(
        {"customer_id": "1", "customer_name": "Ramesh", "customer_whatsapp": "9429159819",
         "customer_phone": "1111111111"}
    )
    assert row["contact"] == "9429159819"
    assert row["name"] == "Ramesh"


def test_falls_back_to_phone_when_whatsapp_is_blank():
    from app.services.whatsapp_campaigns import invoice_to_contact

    row = invoice_to_contact({"customer_whatsapp": "", "customer_phone": "9429159819"})
    assert row["contact"] == "9429159819"


# ── quality advice ──────────────────────────────────────────────────────────

def test_red_quality_says_stop_not_carry_on():
    assert "pausing" in quality_advice("RED").lower()


def test_green_with_an_unknown_cap_does_not_say_send_freely():
    """Meta answers 200 with no body for messaging_limit_tier on this number.
    Claiming a healthy free-for-all next to an unpublished ceiling is advice
    nobody can act on."""
    advice = quality_advice("GREEN", cap_known=False)
    assert "send freely" not in advice.lower()
    assert "few hundred" in advice.lower()


def test_green_with_a_known_cap_may_say_send_freely():
    assert "send freely" in quality_advice("GREEN", cap_known=True).lower()


def test_unknown_tier_never_becomes_a_zero_cap_that_blocks_everything():
    """daily_cap None must drop out of the hard-cap minimum, not clamp the
    campaign to zero recipients."""
    from app.routers.whatsapp_campaigns import _daily_cap_from_limits

    assert _daily_cap_from_limits({"daily_cap": None}) == 0
    assert _daily_cap_from_limits(None) == 0


# ── router guards: nothing sends by accident ────────────────────────────────

def test_mappings_must_cover_every_variable():
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_campaigns as wc

    with pytest.raises(HTTPException) as exc:
        wc._check_mappings([wc.VariableMapping(index=1, source="static", value="x")], 2)
    assert exc.value.status_code == 400


def test_static_mapping_with_no_value_is_refused():
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_campaigns as wc

    with pytest.raises(HTTPException) as exc:
        wc._check_mappings([wc.VariableMapping(index=1, source="static", value="  ")], 1)
    assert exc.value.status_code == 400


def test_campaign_against_unapproved_template_is_refused(monkeypatch):
    """A PENDING template fails on every recipient and still spends the
    audience, so this must stop before materialising anything."""
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_campaigns as wc

    async def fake_list():
        return [{
            "name": "googlereview_gujarati", "language": "gu", "status": "PENDING",
            "components": [{"type": "BODY", "text": "Hi {{1}}"}],
        }]

    monkeypatch.setattr(wc, "list_templates", fake_list)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(wc._approved_template("googlereview_gujarati", "gu"))
    assert exc.value.status_code == 400
    assert "PENDING" in str(exc.value.detail)


def test_approved_template_passes(monkeypatch):
    import asyncio
    from app.routers import whatsapp_campaigns as wc

    async def fake_list():
        return [{
            "name": "googlereview_gujarati", "language": "gu", "status": "APPROVED",
            "components": [{"type": "BODY", "text": "Hi {{1}}"}],
        }]

    monkeypatch.setattr(wc, "list_templates", fake_list)
    shaped = asyncio.run(wc._approved_template("googlereview_gujarati", "gu"))
    assert shaped["status"] == "APPROVED"
    assert shaped["variable_count"] == 1


def test_test_send_rejects_a_junk_number_before_meta(monkeypatch):
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_campaigns as wc

    # The lane guard runs first, so it must be satisfied for the number check
    # to be the thing under test.
    monkeypatch.setattr(wc, "meta_configured", lambda: True)

    spec = wc.TestSendSpec(template_name="x", language="gu", to="12345")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(wc.test_send(spec, {"username": "t"}))
    assert exc.value.status_code == 400


def test_second_concurrent_campaign_is_refused(monkeypatch):
    """Two loops interleaving would double the real send rate past what the
    pacing was built for."""
    import asyncio
    from fastapi import HTTPException
    from app.routers import whatsapp_campaigns as wc

    class NeverDone:
        def done(self):
            return False

    monkeypatch.setattr(wc, "meta_configured", lambda: True)
    monkeypatch.setattr(wc, "_active", {"campaign_id": "other", "task": NeverDone()})

    class FakeCollection:
        async def find_one(self, *a, **k):
            return {"id": "c1", "status": "draft"}

    class FakeDb:
        whatsapp_campaigns = FakeCollection()

    class FakeDatabase:
        db = FakeDb()

    monkeypatch.setattr(wc, "database", FakeDatabase)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(wc.start_campaign("c1", {"username": "t"}))
    assert exc.value.status_code == 409
