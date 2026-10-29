import { familyGroupLabel, familyMatches, filterFamilies } from './familiesUtils';

const families = [
  {
    family_id: 'f1',
    name: 'Ramesh Shah',
    religion: 'Jain',
    caste: 'Vania',
    members: [
      { name: 'Ramesh Shah', contact: '9429159819', city: 'Jaipur' },
      { name: 'Sita Shah', contact: '9876500003', city: 'Jaipur' },
    ],
  },
  {
    family_id: 'f2',
    name: 'Asha Mehta',
    religion: 'Hindu',
    caste: 'Lohana',
    members: [{ name: 'Asha Mehta', contact: '9000000001', father_name: 'Suresh Mehta', village: 'Udaipur' }],
  },
  { family_id: 'f3', name: 'Kiran Patel', group_mixed: true, members: [{ name: 'Kiran Patel', religion: 'Hindu' }, { name: 'Nita Patel', religion: 'Jain' }] },
];

test('empty search keeps every household', () => {
  expect(filterFamilies(families, '   ')).toBe(families);
});

test('matches household name, member name, phone, religion and caste', () => {
  expect(filterFamilies(families, 'ramesh').map((f) => f.family_id)).toEqual(['f1']);
  expect(filterFamilies(families, 'sita').map((f) => f.family_id)).toEqual(['f1']);
  expect(filterFamilies(families, '9876').map((f) => f.family_id)).toEqual(['f1']);
  expect(filterFamilies(families, 'lohana').map((f) => f.family_id)).toEqual(['f2']);
  expect(filterFamilies(families, 'hindu').map((f) => f.family_id)).toEqual(['f2', 'f3']);
  expect(filterFamilies(families, 'jain').map((f) => f.family_id)).toEqual(['f1', 'f3']);
  expect(filterFamilies(families, 'udaipur').map((f) => f.family_id)).toEqual(['f2']);
});

test('every term has to match', () => {
  expect(filterFamilies(families, 'shah jaipur')).toHaveLength(1);
  expect(filterFamilies(families, 'shah udaipur')).toEqual([]);
});

test('group labels are readable and mixed households are explicit', () => {
  expect(familyGroupLabel(families[0])).toBe('Jain · Vania');
  expect(familyGroupLabel({ religion: 'Jain' })).toBe('Jain');
  expect(familyGroupLabel({})).toBe('');
  expect(familyGroupLabel(families[2])).toBe('Mixed group');
  expect(familyMatches(families[2], 'mixed')).toBe(false);
});
import {
  FAMILY_STATUS_FILTERS,
  familyHasAddress,
  familyMatchesStatus,
  familyStatusCounts,
} from './familiesUtils';

const statusFamilies = [
  { family_id: 'a', name: 'A', religion: 'Hindu', caste: 'Patel', has_address: true, members: [] },
  { family_id: 'b', name: 'B', religion: null, caste: null, has_address: false, members: [] },
  { family_id: 'c', name: 'C', group_mixed: true, has_address: false, members: [] },
];

test('household address falls back to member fields', () => {
  expect(familyHasAddress({ members: [{ address: '' }, { city: 'Rajkot' }] })).toBe(false);
  expect(familyHasAddress({ members: [{ address: 'NA', village: '' }] })).toBe(false);
});

test('status filters separate no address, no group and mixed', () => {
  expect(statusFamilies.filter((f) => familyMatchesStatus(f, 'no_address')).map((f) => f.family_id)).toEqual(['b', 'c']);
  expect(statusFamilies.filter((f) => familyMatchesStatus(f, 'no_group')).map((f) => f.family_id)).toEqual(['b']);
  expect(statusFamilies.filter((f) => familyMatchesStatus(f, 'mixed')).map((f) => f.family_id)).toEqual(['c']);
  expect(statusFamilies.filter((f) => familyMatchesStatus(f, 'all'))).toHaveLength(3);
});

test('status counts drive the filter chips', () => {
  expect(familyStatusCounts(statusFamilies)).toEqual({ all: 3, no_address: 2, no_group: 1, mixed: 1 });
  expect(FAMILY_STATUS_FILTERS.map((f) => f.key)).toEqual(['all', 'no_address', 'no_group', 'mixed']);
});
