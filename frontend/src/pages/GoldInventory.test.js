import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import GoldInventory from './GoldInventory';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('lucide-react', () => ({
  ChevronLeft: () => null,
  Filter: () => null,
  Package: () => null,
  Plus: () => null,
  RefreshCw: () => null,
  Search: () => null,
  TrendingDown: () => null,
  TrendingUp: () => null,
}), { virtual: true });
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }), { virtual: true });
jest.mock('../utils/api', () => ({ get: jest.fn() }));
jest.mock('../components/AppLayout', () => ({ children }) => children);
jest.mock('../components/BottomNavigation', () => () => null);

describe('GoldInventory', () => {
  let container;
  let root;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    get.mockImplementation((url) => {
      if (url.startsWith('/inventory/balance')) {
        return Promise.resolve({
          data: {
            success: true,
            balances: [{
              id: 'bal-1',
              purity: '22K',
              current_stock_grams: 10,
              allocated_stock_grams: 4,
              available_stock_grams: 6,
              current_rate_per_gram: 13000,
              total_value: 130000,
            }],
            totals: {
              total_stock_grams: 10,
              total_available_grams: 6,
              total_value: 130000,
            },
          },
        });
      }

      return Promise.resolve({
        data: {
          success: true,
          transactions: [
            { id: 'tx-1', transaction_type: 'purchase', purity: '22K', quantity_grams: 10 },
            { id: 'tx-2', transaction_type: 'order_allocation', purity: '22K', quantity_grams: -4 },
          ],
        },
      });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
  });

  test('renders Axios inventory responses using backend field and transaction contracts', async () => {
    await act(async () => {
      root.render(<GoldInventory />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('₹13,000/g');
    expect(container.textContent).toContain('Purchase');
    expect(container.textContent).toContain('+10.00g');
    expect(container.textContent).toContain('Order Allocation');
    expect(container.textContent).toContain('-4.00g');
  });
});
