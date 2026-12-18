vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }), { virtual: true });
vi.mock('lucide-react', () => ({
  AlertCircle: () => null,
  ChevronLeft: () => null,
  RefreshCw: () => null,
  TrendingDown: () => null,
  TrendingUp: () => null,
}), { virtual: true });
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }), { virtual: true });
vi.mock('../utils/api', () => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../components/AppLayout', () => ({ default: ({ children }) => children }));
vi.mock('../components/BottomNavigation', () => ({ default: () => null }));

import { formatRate, RATE_CARDS } from './GoldRatesPage';

test('gold rate manager exposes the requested Radhika values', () => {
  expect(RATE_CARDS).toEqual([
    { key: 'cash_10g', label: 'Cash 10g', detail: 'Radhika original', unit: '10g' },
    { key: 'gst_10g', label: 'GST 10g', detail: 'Radhika original', unit: '10g' },
    { key: 'rate_24k', label: '24K Cash', detail: 'Cash 10g divided by 10', unit: 'gram' },
    { key: 'rate_24k_gst', label: '24K GST', detail: 'GST 10g divided by 10', unit: 'gram' },
    { key: 'rate_22k', label: '916 / 22K Cash', detail: '24K Cash x 92%', unit: 'gram' },
    { key: 'rate_22k_gst', label: '916 / 22K GST', detail: '24K GST x 92%', unit: 'gram' },
    { key: 'rate_20k', label: '20K', detail: '24K Cash x 89%', unit: 'gram' },
  ]);
  expect(formatRate(13272.56)).toBe('₹13,272.56/g');
  expect(formatRate(144267, '10g')).toBe('₹1,44,267.00');
  expect(formatRate(null)).toBe('—');
});
