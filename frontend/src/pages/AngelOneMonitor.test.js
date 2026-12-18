vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }), { virtual: true });
vi.mock('lucide-react', () => ({
  AlertTriangle: () => null,
  CheckCircle2: () => null,
  Eye: () => null,
  EyeOff: () => null,
  IndianRupee: () => null,
  KeyRound: () => null,
  LineChart: () => null,
  Plus: () => null,
  RefreshCw: () => null,
  Trash2: () => null,
  TrendingUp: () => null,
  Wallet: () => null,
  X: () => null,
}), { virtual: true });
vi.mock('../utils/api', () => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('../components/AppLayout', () => ({ default: ({ children }) => children }));

import { inr, pnlClass } from './AngelOneMonitor';

test('INR formatting uses Indian digit grouping', () => {
  expect(inr(1234567)).toBe('₹12,34,567');
  expect(inr(10000.5, 2)).toBe('₹10,000.50');
  expect(inr(0)).toBe('₹0');
});

test('missing or garbage values render as a dash, never NaN', () => {
  expect(inr(null)).toBe('—');
  expect(inr(undefined)).toBe('—');
  expect(inr('abc')).toBe('—');
});

test('P&L colouring: green profit, red loss, neutral zero', () => {
  expect(pnlClass(1500)).toContain('success');
  expect(pnlClass(-200)).toContain('destructive');
  expect(pnlClass(0)).not.toContain('success');
  expect(pnlClass(0)).not.toContain('destructive');
  expect(pnlClass(null)).not.toContain('destructive');
});
