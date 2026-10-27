import pytest
from types import SimpleNamespace

from app.routers import family_rollups as module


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
    def find(self, query, projection):
        assert query['deleted_at'] is None
        return Cursor([
            {'id': 'a', 'family_id': 'one', 'contact': '+91 98765 43210'},
            {'id': 'b', 'family_id': 'one', 'contact': '9876543210'},
            {'id': 'c', 'family_id': 'two', 'contact': '9876543210'},
        ])


class Financial:
    def __init__(self, rows, status):
        self.rows = rows
        self.status = status

    def aggregate(self, pipeline):
        firm, match = pipeline[0]['$match']['$and']
        assert firm == {'$or': [{'firm_id': 'NJ'}, {'firm_id': None}]}
        assert match['deleted_at'] is None
        assert match['status'] == self.status
        assert set(match['customer_id']['$in']) == {'a', 'b', 'c'}
        return Cursor(self.rows)


@pytest.mark.asyncio
async def test_rollups_sum_each_member_once_and_only_share_within_household(monkeypatch):
    monkeypatch.setattr(module.database, 'db', SimpleNamespace(
        customers=Customers(),
        invoices=Financial([{'_id': 'a', 'total': 100}, {'_id': 'b', 'total': 250}, {'_id': 'c', 'total': 25}], 'Finalized'),
        customer_debits=Financial([{'_id': 'a', 'total': 40}, {'_id': 'b', 'total': 10}], {'$in': ['pending', 'partial', 'overdue']}),
    ))
    monkeypatch.setattr(module, 'verify_firm_access', lambda firm, request: firm)
    result = await module.family_rollups(None, current_user={'role': 'admin'})
    assert result['rollups']['one'] == {'member_count': 2, 'shared_phone': '9876543210', 'total_spend': 350, 'udhar_balance': 50}
    assert result['rollups']['two'] == {'member_count': 1, 'shared_phone': None, 'total_spend': 25, 'udhar_balance': 0}


@pytest.mark.asyncio
async def test_non_admin_cannot_receive_or_query_financial_totals(monkeypatch):
    monkeypatch.setattr(module.database, 'db', SimpleNamespace(customers=Customers()))
    monkeypatch.setattr(module, 'verify_firm_access', lambda firm, request: firm)
    result = await module.family_rollups(None, current_user={'role': 'staff'})
    assert result['rollups']['one'] == {'member_count': 2, 'shared_phone': '9876543210'}
