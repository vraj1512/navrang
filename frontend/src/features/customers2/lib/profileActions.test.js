import {
  canConfirmDelete,
  impactGroups,
  mergeTargets,
  summarizeImpact,
} from './profileActions';

test('the delete button unlocks only for the exact name plus a password', () => {
  const base = { name: 'Asha Mehta', typedName: 'Asha Mehta', password: 'secret' };
  expect(canConfirmDelete(base)).toBe(true);
  expect(canConfirmDelete({ ...base, typedName: 'asha mehta' })).toBe(false);
  expect(canConfirmDelete({ ...base, typedName: ' Asha Mehta' })).toBe(false);
  expect(canConfirmDelete({ ...base, password: '' })).toBe(false);
  expect(canConfirmDelete({ ...base, name: '' })).toBe(false);
  expect(canConfirmDelete({ ...base, busy: true })).toBe(false);
});

test('impact rows keep only what is actually linked, with singular and plural labels', () => {
  const { erased, kept } = impactGroups({
    erased: { customer_debits: 1, installment_plans: 2, sales_entries: 0 },
    kept: { invoices: 12, orders: 1, settlements: 0 },
  });
  expect(erased).toEqual([
    { key: 'customer_debits', count: 1, label: 'outstanding bill' },
    { key: 'installment_plans', count: 2, label: 'installment plans' },
  ]);
  expect(kept).toEqual([
    { key: 'invoices', count: 12, label: 'GST invoices' },
    { key: 'orders', count: 1, label: 'order' },
  ]);
  expect(summarizeImpact(erased)).toBe('1 outstanding bill, 2 installment plans');
});

test('an empty impact is empty, not a list of zeroes', () => {
  expect(impactGroups({ erased: { customer_debits: 0 }, kept: {} })).toEqual({ erased: [], kept: [] });
  expect(impactGroups(null)).toEqual({ erased: [], kept: [] });
});

test('merge search drops the open customer and removed records', () => {
  const items = [
    { id: 'a', name: 'Asha Mehta' },
    { id: 'b', name: 'Asha Mehta' },
    { id: 'c', name: 'Gone', deleted_at: '2026-01-01' },
    null,
  ];
  expect(mergeTargets(items, 'a').map((item) => item.id)).toEqual(['b']);
  expect(mergeTargets(items)).toHaveLength(2);
});