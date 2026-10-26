"""A customer edit must not null fields the editor did not send."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.models.customer import Customer, CustomerCreate  # noqa: E402


def test_customer_edit_only_sets_fields_present_in_the_request():
    payload = CustomerCreate(name="Manishaben Basiya", contact="7878482888")
    sent = payload.dict(exclude_unset=True)
    assert sent == {"name": "Manishaben Basiya", "contact": "7878482888"}
    assert "family_id" not in sent
    assert "tags" not in sent
    assert "default_wastage" not in sent
    assert "aadhar" not in sent
    assert "pan" not in sent


def test_explicit_empty_values_are_still_cleared():
    payload = CustomerCreate(name="Manishaben Basiya", contact=None, father_name=None)
    sent = payload.dict(exclude_unset=True)
    assert sent["contact"] is None
    assert sent["father_name"] is None


def test_customer_accepts_legacy_null_tags():
    customer = Customer(name="Manishaben Basiya", tags=None)
    assert customer.tags == []
