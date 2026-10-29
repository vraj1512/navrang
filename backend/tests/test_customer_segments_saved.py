from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routers import customer_segments as segments


class Cursor:
    def __init__(self, rows):
        self.rows = rows
    def sort(self, *args):
        return self
    def __aiter__(self):
        self.iterator = iter(self.rows)
        return self
    async def __anext__(self):
        try:
            return next(self.iterator)
        except StopIteration:
            raise StopAsyncIteration


class Collection:
    def __init__(self):
        self.rows = []
    def find(self, query, projection):
        return Cursor(self.rows)
    async def insert_one(self, row):
        self.rows.append(row)
    async def find_one(self, query, projection):
        return next((row for row in self.rows if row['id'] == query['id']), None)
    async def delete_one(self, query):
        row = await self.find_one(query, {})
        if row:
            self.rows.remove(row)
        return SimpleNamespace(deleted_count=int(bool(row)))


@pytest.mark.asyncio
async def test_segment_lifecycle(monkeypatch):
    monkeypatch.setattr(segments.database, 'db', SimpleNamespace(customer_segments=Collection()))
    spec = segments.SegmentSpec(name='  Jaipur  ', filters={'city': 'Jaipur', 'view': 'old'})
    created = (await segments.create_segment(spec, {'username': 'admin'}))['segment']
    assert created['name'] == 'Jaipur'
    assert created['filters']['city'] == 'Jaipur'
    assert (await segments.list_segments({}))['segments'] == [created]
    assert (await segments.get_segment(created['id'], {}))['segment'] == created
    assert (await segments.delete_segment(created['id'], {}))['deleted']
    with pytest.raises(HTTPException) as exc:
        await segments.get_segment(created['id'], {})
    assert exc.value.status_code == 404


def test_segment_validation():
    with pytest.raises(ValidationError):
        segments.SegmentSpec(name='   ', filters={})
    with pytest.raises(ValidationError):
        segments.SegmentSpec(name='test', filters={'view': 'bogus'})
    with pytest.raises(ValidationError):
        segments.SegmentSpec(name='test', filters={'view': 'family_no_address'})
    for view in ('no_address', 'no_pincode', 'no_religion', 'no_caste', 'no_group'):
        assert segments.SegmentSpec(name='test', filters={'view': view}).filters.view == view
    with pytest.raises(ValidationError):
        segments.SegmentSpec(name='test', filters={'unexpected': 'value'})
