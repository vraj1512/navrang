import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import { toast } from 'sonner';
import GoldInventory from './GoldInventory';

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }), { virtual: true });
vi.mock('lucide-react', () => ({
  AlertCircle: () => null,
  ChevronLeft: () => null,
  Package: () => null,
  RefreshCw: () => null,
  Search: () => null,
  TrendingDown: () => null,
  TrendingUp: () => null,
}), { virtual: true });
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }), { virtual: true });
vi.mock('../utils/api', () => ({ get: vi.fn() }));
vi.mock('../components/AppLayout', () => ({ default: ({ children }) => children }));
vi.mock('../components/BottomNavigation', () => ({ default: () => null }));

const balanceResponse = (purity = '22K', stock = 10) => ({
  data: {
    success: true,
    balances: [{
      id: `bal-${purity}`,
      purity,
      current_stock_grams: stock,
      allocated_stock_grams: 4,
      available_stock_grams: stock - 4,
      current_rate_per_gram: 13000,
      total_value: stock * 13000,
    }],
    totals: {
      total_stock_grams: stock,
      total_available_grams: stock - 4,
      total_value: stock * 13000,
    },
  },
});

const transactionResponse = (transactions = []) => ({
  data: { success: true, transactions },
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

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
        return Promise.resolve(balanceResponse());
      }

      return Promise.resolve(transactionResponse([
        { id: 'tx-1', transaction_type: 'purchase', purity: '22K', quantity_grams: 10 },
        { id: 'tx-2', transaction_type: 'order_allocation', purity: '22K', quantity_grams: -4 },
      ]));
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
    toast.error.mockReset();
  });

  async function renderInventory() {
    await act(async () => {
      root.render(<GoldInventory />);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  test('renders backend values, movement direction, and all supported purity filters', async () => {
    await renderInventory();

    expect(container.textContent).toContain('₹13,000/g');
    expect(container.textContent).toContain('Purchase');
    expect(container.textContent).toContain('+10.00g');
    expect(container.textContent).toContain('Order Allocation');
    expect(container.textContent).toContain('-4.00g');
    expect(container.textContent).toContain('20K');
    expect(container.textContent).toContain('14K');
  });

  test('keeps successful transactions visible when the balance request fails', async () => {
    get.mockImplementation((url) => {
      if (url.startsWith('/inventory/balance')) {
        return Promise.reject(new Error('balance unavailable'));
      }
      return Promise.resolve(transactionResponse([
        { id: 'tx-only', transaction_type: 'purchase', purity: '24K', quantity_grams: 5 },
      ]));
    });

    await renderInventory();

    expect(container.textContent).toContain('Could not load balances');
    expect(container.textContent).toContain('+5.00g');
  });

  test('ignores an older purity response that finishes after the latest filter', async () => {
    const first24KBalance = deferred();
    const first24KTransactions = deferred();
    const latest22KBalance = deferred();
    const latest22KTransactions = deferred();

    await renderInventory();

    get.mockImplementation((url) => {
      if (url.includes('purity=24K')) {
        return url.startsWith('/inventory/balance')
          ? first24KBalance.promise
          : first24KTransactions.promise;
      }
      if (url.includes('purity=22K')) {
        return url.startsWith('/inventory/balance')
          ? latest22KBalance.promise
          : latest22KTransactions.promise;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const button = (label) => Array.from(container.querySelectorAll('button'))
      .find((candidate) => candidate.textContent === label);

    act(() => button('24K').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    act(() => button('22K').dispatchEvent(new MouseEvent('click', { bubbles: true })));

    await act(async () => {
      latest22KBalance.resolve({
        data: { success: true, balance: balanceResponse('22K', 22).data.balances[0] },
      });
      latest22KTransactions.resolve(transactionResponse([
        { id: 'latest', transaction_type: 'purchase', purity: '22K', quantity_grams: 22 },
      ]));
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      first24KBalance.resolve({
        data: { success: true, balance: balanceResponse('24K', 24).data.balances[0] },
      });
      first24KTransactions.resolve(transactionResponse([
        { id: 'stale', transaction_type: 'purchase', purity: '24K', quantity_grams: 24 },
      ]));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('22.00g');
    expect(container.textContent).not.toContain('24.00g');
  });

  test('searches transaction references, supplier, order, and creator details', async () => {
    get.mockImplementation((url) => {
      if (url.startsWith('/inventory/balance')) {
        return Promise.resolve(balanceResponse());
      }
      return Promise.resolve(transactionResponse([{
        id: 'tx-search',
        transaction_type: 'purchase',
        purity: '22K',
        quantity_grams: 7,
        supplier_name: 'Shree Bullion',
        reference_number: 'REF-7788',
        order_number: 'ORD-910',
        created_by_name: 'Ravi',
      }]));
    });

    await renderInventory();

    const input = container.querySelector('input[placeholder="Search transactions..."]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'REF-7788');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('+7.00g');
    expect(container.textContent).toContain('Shree Bullion');
    expect(container.textContent).toContain('REF-7788');
  });
});
