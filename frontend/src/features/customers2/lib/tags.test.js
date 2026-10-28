import { filterTagEntries, tagTitle } from './tags';

const entries = [
  { tag: 'follow-up', count: 12 },
  { tag: 'bridal', count: 8 },
  { tag: 'vip', count: 5 },
  { tag: 'bridal-2026', count: 2 },
  { tag: 'nri', count: 1 },
];

test('an empty query keeps the count order untouched', () => {
  expect(filterTagEntries(entries, '')).toBe(entries);
  expect(filterTagEntries(entries, '   ')).toBe(entries);
});

test('matches the readable label and the stored slug', () => {
  expect(filterTagEntries(entries, 'follow').map((entry) => entry.tag)).toEqual(['follow-up']);
  expect(filterTagEntries(entries, 'follow-up').map((entry) => entry.tag)).toEqual(['follow-up']);
});

test('exact and prefix matches rank above a match in the middle', () => {
  // "bridal" is an exact label match, so it comes before the longer
  // "bridal-2026" even though both contain the query.
  expect(filterTagEntries(entries, 'bridal').map((entry) => entry.tag)).toEqual(['bridal', 'bridal-2026']);
  expect(filterTagEntries(entries, 'vip').map((entry) => entry.tag)).toEqual(['vip']);
});

test('returns nothing when no tag matches', () => {
  expect(filterTagEntries(entries, 'wholesale')).toEqual([]);
});

test('titles stay readable', () => {
  expect(tagTitle('follow-up')).toBe('Follow up');
});