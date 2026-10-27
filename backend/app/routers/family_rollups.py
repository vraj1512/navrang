"""Authoritative household financial roll-ups, independent of customer snapshots."""
from collections import Counter

from fastapi import APIRouter, Depends, Request

from app import database
from app.dependencies import require_customer_access, verify_firm_access
from app.models.user import UserRole
from app.services.customer_families import normalize_phone

router = APIRouter()


@router.get('/customers/family-rollups')
async def family_rollups(request: Request, firm_id: str = 'NJ', current_user: dict = Depends(require_customer_access)):
    firm_id = verify_firm_access(firm_id, request)
    is_admin = current_user.get('role') == UserRole.ADMIN.value
    firm_filter = {'$or': [{'firm_id': 'NJ'}, {'firm_id': None}]} if firm_id == 'NJ' else {'firm_id': firm_id}
    groups = {}
    customer_family = {}
    async for customer in database.db.customers.find(
        {'deleted_at': None, 'family_id': {'$nin': [None, '']}},
        {'_id': 0, 'id': 1, 'family_id': 1, 'contact': 1},
    ):
        family_id, customer_id = customer.get('family_id'), customer.get('id')
        if not family_id or not customer_id or customer_id in customer_family:
            continue
        customer_family[customer_id] = family_id
        groups.setdefault(family_id, []).append(customer)

    result = {}
    for family_id, members in groups.items():
        phones = Counter(normalize_phone(m.get('contact')) for m in members)
        shared = sorted(phone for phone, count in phones.items() if phone and count > 1)
        result[family_id] = {
            'member_count': len(members), 'shared_phone': shared[0] if shared else None,
        }
        if is_admin:
            result[family_id].update(total_spend=0, udhar_balance=0)

    ids = list(customer_family)
    if ids and is_admin:
        # Attribute each financial record only by its explicit customer ID. Phone
        # and name matches are ambiguous across members and other households.
        async for row in database.db.invoices.aggregate([
            {'$match': {'$and': [firm_filter, {'customer_id': {'$in': ids}, 'status': 'Finalized', 'deleted_at': None}]}},
            {'$group': {'_id': '$customer_id', 'total': {'$sum': '$grand_total'}}},
        ]):
            result[customer_family[row['_id']]]['total_spend'] += row.get('total') or 0
        async for row in database.db.customer_debits.aggregate([
            {'$match': {'$and': [firm_filter, {'customer_id': {'$in': ids}, 'status': {'$in': ['pending', 'partial', 'overdue']}, 'deleted_at': None}]}},
            {'$group': {'_id': '$customer_id', 'total': {'$sum': '$remaining_amount'}}},
        ]):
            result[customer_family[row['_id']]]['udhar_balance'] += row.get('total') or 0
    if is_admin:
        for rollup in result.values():
            rollup['total_spend'] = round(rollup['total_spend'], 2)
            rollup['udhar_balance'] = round(rollup['udhar_balance'], 2)
    return {'rollups': result}
