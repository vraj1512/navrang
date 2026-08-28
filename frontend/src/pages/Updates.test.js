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

import { normalizeUpdates } from './Updates';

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
