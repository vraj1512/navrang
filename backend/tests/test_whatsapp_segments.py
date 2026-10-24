"""Segment rules.

A saved audience is the one configuration mistake that messages the wrong people
repeatedly, so the rules are validated hard: an empty rule set is rejected rather
than quietly meaning "everyone", and a contradiction is caught before it is
stored instead of producing a campaign of zero.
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

from app.services.whatsapp_segments import (
    RuleError,
    build_clauses,
    describe,
    validate_rules,
)


def test_empty_rules_are_rejected():
    """An empty segment means 'everyone', which is the most dangerous default
    possible for a broadcast tool."""
    with pytest.raises(RuleError):
        validate_rules({})


def test_days_must_be_a_number():
    with pytest.raises(RuleError):
        validate_rules({"last_days": "ninety"})


def test_days_must_be_within_a_sane_range():
    with pytest.raises(RuleError):
        validate_rules({"last_days": 0})
    with pytest.raises(RuleError):
        validate_rules({"last_days": 4000})


def test_negative_spend_is_rejected():
    with pytest.raises(RuleError):
        validate_rules({"min_total": -5})


def test_min_above_max_is_rejected():
    with pytest.raises(RuleError):
        validate_rules({"min_total": 50000, "max_total": 10000})


def test_city_only_is_accepted():
    assert validate_rules({"city": "Surat"}) == {"city": "Surat"}


def test_valid_rules_are_cleaned():
    clean = validate_rules({"last_days": "90", "min_total": "100000", "city": " Surat "})
    assert clean == {"last_days": 90, "min_total": 100000.0, "city": "Surat"}


# ── query building ──────────────────────────────────────────────────────────

def test_days_rule_becomes_a_date_cutoff():
    clauses = build_clauses({"last_days": 90})
    assert len(clauses) == 1
    assert "created_at" in clauses[0]
    assert "$gte" in clauses[0]["created_at"]


def test_total_rules_become_range_clauses():
    clauses = build_clauses({"min_total": 100000, "max_total": 500000})
    text = str(clauses)
    assert "$gte" in text and "$lte" in text
    assert "grand_total" in text


def test_city_rule_uses_the_invoice_city_field():
    assert build_clauses({"city": "Surat"}) == [{"customer_city": "Surat"}]


def test_no_rules_means_no_clauses():
    assert build_clauses({}) == []


# ── human description ───────────────────────────────────────────────────────

def test_description_reads_as_a_sentence():
    text = describe({"last_days": 90, "min_total": 100000, "city": "Surat"})
    assert "last 90 days" in text
    assert "1,00,000" in text.replace("100,000", "1,00,000")
    assert "Surat" in text


def test_description_of_an_empty_rule_set_says_everyone():
    """Never shown in practice, but must not read as a person's name or blank."""
    assert describe({}) == "every customer"
