"""Mailing-label grouping.

These are the rules that decide whether a household gets one label or two and
whether anyone silently disappears from the list. They are pure functions, so
the tests do not touch Mongo.
"""

import io
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

os.environ.setdefault("JWT_SECRET_KEY", "d1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2")
os.environ.setdefault("R2_ACCOUNT_ID", "dummy_id")
os.environ.setdefault("R2_ACCESS_KEY_ID", "dummy_key")
os.environ.setdefault("R2_SECRET_ACCESS_KEY", "dummy_secret")
os.environ.setdefault("R2_BUCKET_NAME", "dummy_bucket")
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

from app.routers.customer_mailing import (  # noqa: E402
    address_signature,
    build_mailing_cards,
    render_zip,
)


def _customer(**overrides):
    base = {
        "id": "c1",
        "name": "A Customer",
        "contact": None,
        "address": None,
        "city": None,
        "village": None,
        "state": "Gujarat",
        "pincode": None,
        "family_id": None,
        "deleted_at": None,
    }
    base.update(overrides)
    return base


def _all_member_ids(result):
    return [member_id for card in result["cards"] for member_id in card["member_ids"]]


def test_same_strong_address_is_one_card():
    """Two people on the same street and pincode share one printed label."""
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="12 Main Road", pincode="362001"),
        _customer(id="b", name="Suresh", address="12, main road", pincode="362 001"),
    ])

    assert result["total"] == 1
    assert result["cards"][0]["member_ids"] == ["a", "b"]
    assert result["cards"][0]["line1"] == "12 Main Road"
    assert result["cards"][0]["pincode"] == "362001"
    assert result["address_needed"] == 0


def test_different_addresses_are_two_cards():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="12 Main Road", pincode="362001"),
        _customer(id="b", name="Suresh", address="14 Main Road", pincode="362001"),
    ])

    assert result["total"] == 2
    assert sorted(_all_member_ids(result)) == ["a", "b"]


def test_street_plus_area_is_strong_when_pincode_missing():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="12 Main Road", city="Junagadh"),
        _customer(id="b", name="Suresh", address="12 Main Road", city="Junagadh"),
    ])

    assert result["total"] == 1
    assert result["address_needed"] == 0
    assert address_signature(_customer(address="12 Main Road", city="Junagadh"))


def test_area_only_people_split_one_card_per_person():
    """Same village is not the same doorstep: one card each, never merged."""
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", city="Junagadh"),
        _customer(id="b", name="Suresh", city="Junagadh"),
    ])

    assert result["total"] == 2
    assert sorted(_all_member_ids(result)) == ["a", "b"]
    assert result["address_needed"] == 2
    assert result["cards"][0]["needs_street"] is True


def test_area_only_family_shares_one_card():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", village="Bhesan", family_id="f1"),
        _customer(id="b", name="Suresh", family_id="f1"),
        _customer(id="c", name="Nita", family_id="f1"),
    ])

    assert result["total"] == 1
    assert result["cards"][0]["member_count"] == 3
    assert result["cards"][0]["line1"] == "Bhesan"
    assert result["address_needed"] == 3


def test_family_members_inherit_the_single_family_address():
    """One member's street covers the whole household, including blank rows."""
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="5 Station Road", pincode="362001", family_id="f1"),
        _customer(id="b", name="Suresh", family_id="f1"),
        _customer(id="c", name="Nita", family_id="f1"),
    ])

    assert result["total"] == 1
    card = result["cards"][0]
    assert sorted(card["member_ids"]) == ["a", "b", "c"]
    assert card["line1"] == "5 Station Road"
    assert card["needs_street"] is False
    assert result["address_needed"] == 0


def test_nobody_is_lost_and_nothings_counts_twice():
    customers = [
        _customer(id="a", name="Ramesh", address="12 Main Road", pincode="362001"),
        _customer(id="b", name="Suresh", address="12 Main Road", pincode="362001"),
        _customer(id="c", name="Nita", city="Junagadh"),
        _customer(id="d", name="Kiran", village="Bhesan", family_id="f2"),
        _customer(id="e", name="Mita", family_id="f2"),
        _customer(id="f", name="Jay"),
    ]
    result = build_mailing_cards(customers)

    assert result["people_on_cards"] == len(customers)
    assert sorted(_all_member_ids(result)) == sorted(c["id"] for c in customers)
    assert result["checks"]["duplicate_address_keys"] == 0
    assert result["checks"]["duplicate_members"] == 0
    assert result["checks"]["missing_members"] == 0
    assert result["checks"]["family_address_conflicts"] == 0
    # A customer with no address at all still gets an accountable card.
    assert result["address_needed"] == 4  # c, d+e, f


def test_deleted_customers_are_excluded():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="12 Main Road", pincode="362001"),
        _customer(id="b", name="Gone", address="12 Main Road", pincode="362001", deleted_at="2026-01-01"),
    ])

    assert _all_member_ids(result) == ["a"]


def test_preview_is_capped_at_five_but_cards_is_complete():
    customers = [
        _customer(id=f"c{i}", name=f"Customer {i}", address=f"{i} Street", pincode="362001")
        for i in range(8)
    ]
    result = build_mailing_cards(customers)

    assert result["total"] == 8
    assert len(result["cards"]) == 8
    assert len(result["preview"]) == 5
    assert [card["card_no"] for card in result["cards"]] == list(range(1, 9))


def test_zip_contains_labels_address_needed_and_summary():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="12 Main Road", pincode="362001", contact="9876543210"),
        _customer(id="b", name="Nita", city="Junagadh"),
    ])
    payload = render_zip(result)

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = set(archive.namelist())
        assert names == {"labels.csv", "address_needed.csv", "summary.txt"}
        labels = archive.read("labels.csv").decode("utf-8")
        needed = archive.read("address_needed.csv").decode("utf-8")
        summary = archive.read("summary.txt").decode("utf-8")

    assert labels.splitlines()[0] == "card_no,recipient,members,line1,line2,state,pincode,phones"
    assert "12 Main Road" in labels
    assert "9876543210" in labels
    # The area-only card is listed in address_needed.csv only.
    assert "Junagadh" in needed
    assert "Junagadh" not in labels
    assert "12 Main Road" not in needed
    assert "Printable labels: 1" in summary
    assert "Cards: 2" in summary
    assert "Duplicate members: 0" in summary
    assert "Missing people: 0" in summary


def test_family_members_at_two_streets_get_two_cards():
    """A linked household with two real addresses must not lose one of them."""
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="5 Station Road", pincode="362001", family_id="f1"),
        _customer(id="b", name="Suresh", address="9 Hill Road", pincode="362001", family_id="f1"),
    ])

    assert result["total"] == 2
    assert result["people_on_cards"] == 2
    assert result["checks"]["missing_members"] == 0
    assert result["checks"]["family_address_conflicts"] == 1
    assert sorted(_all_member_ids(result)) == ["a", "b"]
    assert {card["line1"] for card in result["cards"]} == {"5 Station Road", "9 Hill Road"}


def test_a_village_name_in_the_address_field_is_not_a_street():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="Dhandhusar", village="Dhandhusar", pincode="362002"),
        _customer(id="b", name="Suresh", address="Junagadh", city="Junagadh", pincode="362001"),
    ])

    assert address_signature(_customer(address="Dhandhusar", village="Dhandhusar")) is None
    assert result["address_needed"] == 2
    assert all(card["needs_street"] for card in result["cards"])
    payload = render_zip(result)
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        assert "Dhandhusar" not in archive.read("labels.csv").decode()
        assert "Dhandhusar" in archive.read("address_needed.csv").decode()


def test_at_post_plus_village_is_not_a_street():
    result = build_mailing_cards([
        _customer(id="a", address="At Post Dhandhusar", village="Dhandhusar", pincode="362002"),
    ])
    assert result["address_needed"] == 1
    assert result["cards"][0]["needs_street"] is True


def test_a_real_street_without_a_number_still_prints():
    result = build_mailing_cards([
        _customer(id="a", name="Ramesh", address="Main Road", city="Junagadh", pincode="362001"),
    ])
    assert result["address_needed"] == 0
    assert result["cards"][0]["needs_street"] is False
