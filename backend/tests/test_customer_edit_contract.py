"""A customer edit must not null fields the editor did not send."""

import os
import sys
import pytest
from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.models.customer import Customer, CustomerCreate  # noqa: E402


def test_customer_edit_only_sets_fields_present_in_the_request():
    payload = CustomerCreate(name="Manishaben Basiya", contact="7878482888")
    sent = payload.model_dump(exclude_unset=True)
    assert sent == {"name": "Manishaben Basiya", "contact": "7878482888"}
    assert "family_id" not in sent
    assert "tags" not in sent
    assert "default_wastage" not in sent
    assert "aadhar" not in sent
    assert "pan" not in sent


def test_explicit_empty_values_are_still_cleared():
    payload = CustomerCreate(name="Manishaben Basiya", contact=None, father_name=None)
    sent = payload.model_dump(exclude_unset=True)
    assert sent["contact"] is None
    assert sent["father_name"] is None


def test_customer_accepts_legacy_null_tags():
    customer = Customer(name="Manishaben Basiya", tags=None)
    assert customer.tags == []


def test_customer_occasion_round_trip_and_partial_clear():
    created = Customer(**CustomerCreate(name='A', birthday='2000-02-29', anniversary='2020-03-01').model_dump())
    assert created.model_dump()['birthday'] == '2000-02-29'
    assert created.model_dump()['anniversary'] == '2020-03-01'
    update = CustomerCreate(name='A', birthday='').model_dump(exclude_unset=True)
    assert update == {'name': 'A', 'birthday': None}
    assert Customer(name='Legacy').birthday is None


def test_full_pos_customer_profile_survives_occasion_only_update():
    profile = Customer(**CustomerCreate(
        name='Customer', contact='9876543210', prefix='Mrs.', father_name='Parent',
        address='Street', village='Village', city='City', state='Gujarat',
        pincode='360001', community='Jain', birthday='1990-01-01',
        anniversary='2010-01-01', business_name='Business',
    ).model_dump()).model_dump()
    profile.update(CustomerCreate(name='Customer', birthday='1991-02-02').model_dump(exclude_unset=True))
    assert profile['birthday'] == '1991-02-02'
    assert profile['anniversary'] == '2010-01-01'
    assert profile['father_name'] == 'Parent'
    assert profile['address'] == 'Street'
    assert profile['community'] == 'Jain'
    assert profile['business_name'] == 'Business'


@pytest.mark.parametrize('value', ['2023-02-29', '2020-2-01', 'not-a-date', '20200101'])
def test_invalid_occasion_dates_rejected(value):
    with pytest.raises(ValidationError):
        CustomerCreate(name='A', anniversary=value)
