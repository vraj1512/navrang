jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('lucide-react', () => ({
  ArrowLeft: () => null,
  Sparkles: () => null,
  Bug: () => null,
  Shield: () => null,
  Wrench: () => null,
  Package: () => null,
  Zap: () => null,
  Search: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
}), { virtual: true });
jest.mock('../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ isSecondFirmMode: false, ie1Aware: false }),
}), { virtual: true });

import { normalizeUpdates, filterIE1Updates } from './Updates';

test('normalizes new flat entries and historical grouped entries', () => {
  const result = normalizeUpdates([
    { type: 'fix', title: 'First', desc: 'First fix.', commit: 'abc1234' },
    { type: 'feat', title: 'Second', desc: 'Second feature.', commit: 'def5678' },
    {
      date: '2026-08-24',
      updates: [{ type: 'fix', title: 'Older', desc: 'Older fix.', commit: 'old1234' }],
    },
  ], '2026-08-28');

  expect(result).toHaveLength(2);
  expect(result[0].date).toBe('2026-08-28');
  expect(result[0].updates.map((entry) => entry.title)).toEqual(['First', 'Second']);
  expect(result[1].date).toBe('2026-08-24');
  expect(result[1].updates[0].title).toBe('Older');
});

test('normalizes a changelog containing only flat entries', () => {
  const result = normalizeUpdates([
    { type: 'fix', title: 'Only', desc: 'Only fix.', commit: 'abc1234' },
  ], '2026-08-28');

  expect(result).toHaveLength(1);
  expect(result[0].updates[0]).toMatchObject({ title: 'Only', eli5: 'Only fix.' });
});

test('keeps generated git groups oldest-first so the page can reverse them', () => {
  const result = normalizeUpdates([
    { date: '2025-09-30', updates: [{ type: 'chore', title: 'Initial commit', commit: '0226c45' }] },
    { date: '2026-10-07', updates: [{ type: 'feat', title: 'Newest', commit: '1943d20' }] },
  ]);

  expect(result.map((day) => day.date)).toEqual(['2025-09-30', '2026-10-07']);
  expect([...result].reverse()[0].updates[0].title).toBe('Newest');
});

// L11 (isolation audit 2026-11-23): the changelog page shipped IE1 commit
// titles to every logged-in NJ user despite the generator's skip claim.

test('NJ sessions do not see IE1 changelog titles', () => {
  const groups = [
    {
      date: '2026-08-24',
      updates: [
        { type: 'feat', title: 'feat: tax-free invoices for IE1 firm', commit: 'c77175c9' },
        { type: 'fix', title: 'fix: normal NJ fix', commit: 'aaa1111' },
      ],
    },
    {
      date: '2026-08-25',
      updates: [
        { type: 'feat', title: 'feat: make IE1 an owner-wide read view', commit: '323383d3' },
      ],
    },
  ];
  const result = filterIE1Updates(groups, false);
  expect(result).toHaveLength(1);
  expect(result[0].updates.map((u) => u.title)).toEqual(['fix: normal NJ fix']);
});

test('IE1-aware sessions keep the full changelog', () => {
  const groups = [
    { date: '2026-08-24', updates: [{ type: 'feat', title: 'feat: IE1 view', commit: 'c77175c9' }] },
  ];
  expect(filterIE1Updates(groups, true)).toBe(groups);
});

test('IE1 mentioned only in desc/eli5 is filtered too', () => {
  const groups = [
    {
      date: '2026-08-24',
      updates: [
        { type: 'fix', title: 'fix: receipts', desc: 'Fixes IE1 receipts printing.', commit: '5c72a808' },
        { type: 'fix', title: 'fix: unrelated', desc: 'Nothing to see.', commit: 'bbb2222' },
      ],
    },
  ];
  const result = filterIE1Updates(groups, false);
  expect(result[0].updates.map((u) => u.title)).toEqual(['fix: unrelated']);
});
