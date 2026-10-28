import { filterDuplicateGroups } from './duplicates';

const groups = [
  { members: [{ id: 'a', name: 'Ramesh Shah', contact: '9429159819', father_name: 'Suresh Shah', city: 'Jaipur' }] },
  { members: [{ id: 'b', name: 'Sita Shah', contact: '9876500003', city: 'Udaipur' }] },
  { members: [{ id: 'c', name: 'Other Person', contact: '9000000001', village: 'Kishangarh' }] },
];

test('an empty query returns the review list untouched', () => {
  expect(filterDuplicateGroups(groups, '   ')).toBe(groups);
});

test('matches a member name, phone, father, city or village', () => {
  expect(filterDuplicateGroups(groups, 'sita').map((group) => group.members[0].id)).toEqual(['b']);
  expect(filterDuplicateGroups(groups, '9819').map((group) => group.members[0].id)).toEqual(['a']);
  expect(filterDuplicateGroups(groups, 'suresh')).toHaveLength(1);
  expect(filterDuplicateGroups(groups, 'udaipur')).toHaveLength(1);
  expect(filterDuplicateGroups(groups, 'kishangarh')).toHaveLength(1);
});

test('a group matches when any member matches', () => {
  const pair = { members: [{ id: 'x', name: 'Asha' }, { id: 'y', name: 'Ramesh Shah' }] };
  expect(filterDuplicateGroups([pair], 'ramesh')).toHaveLength(1);
});

test('returns nothing when the query matches nobody', () => {
  expect(filterDuplicateGroups(groups, 'nobody')).toEqual([]);
});