jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('lucide-react', () => ({
  AlertCircle: () => null,
  ChevronLeft: () => null,
  RefreshCw: () => null,
  TrendingDown: () => null,
  TrendingUp: () => null,
}), { virtual: true });
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }), { virtual: true });
jest.mock('../utils/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../components/AppLayout', () => ({ children }) => children);
jest.mock('../components/BottomNavigation', () => () => null);

import { formatRate, RATE_CARDS } from './GoldRatesPage';

test('gold rate manager exposes the four requested Radhika rates', () => {
  expect(RATE_CARDS).toEqual([
    { key: 'rate_24k', label: '24K Cash', detail: 'Radhika cash rate' },
    { key: 'rate_24k_gst', label: '24K GST', detail: 'Radhika GST rate' },
    { key: 'rate_22k', label: '916 / 22K', detail: '24K Cash x 92%' },
    { key: 'rate_20k', label: '20K', detail: '24K Cash x 89%' },
  ]);
  expect(formatRate(13272.56)).toBe('₹13,272.56/g');
  expect(formatRate(null)).toBe('—');
});
