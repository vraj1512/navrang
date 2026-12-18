import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import { generateVoucherImage } from '../utils/voucherGenerator';
import AdvanceMoney from './AdvanceMoney';


vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }), { virtual: true });
vi.mock('lucide-react', () => ({
  ArrowDownCircle: () => null,
  CheckCircle: () => null,
  Download: () => null,
  Plus: () => null,
  Receipt: () => null,
  RefreshCw: () => null,
  Search: () => null,
  Share2: () => null,
  Wallet: () => null,
  X: () => null,
}), { virtual: true });
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}), { virtual: true });
vi.mock('../utils/api', () => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  getApiFirmId: () => 'NJ',
  getApiFirmToken: () => '',
}));
vi.mock('../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ currentFirmId: 'NJ' }),
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'admin' } }),
}));
vi.mock('../components/AppLayout', () => ({ default: ({ children }) => children }));
vi.mock('../components/BottomNavigation', () => ({ default: () => null }));
vi.mock('../components/billing/BillingPipeline', () => ({ default: () => null }));
vi.mock('../utils/voucherGenerator', () => ({
  generateVoucherImage: vi.fn(() => Promise.resolve('data:image/png;base64,receipt')),
  shareToWhatsAppWithImage: vi.fn(() => Promise.resolve({ success: true })),
}));


const changeInput = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  ).set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};


describe('AdvanceMoney creation safety', () => {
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
      if (url.startsWith('/billing/customer-search')) {
        return Promise.resolve({
          data: [{ id: 'customer-1', name: 'Vraj', contact: '9999999999' }],
        });
      }
      return Promise.resolve({ data: { items: [] } });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
    post.mockReset();
  });

  test('reuses one create key after a failed response', async () => {
    post
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValueOnce({ data: { id: 'advance-1' } });

    await act(async () => {
      root.render(<AdvanceMoney />);
      await Promise.resolve();
    });

    const newAdvance = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent.includes('New Advance'));
    await act(async () => newAdvance.click());

    const customerInput = container.querySelector('input[placeholder="Find existing customer..."]');
    await act(async () => {
      changeInput(customerInput, 'Vr');
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(get).toHaveBeenCalledWith('/billing/customer-search?q=Vr');
    const customerResult = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent.includes('9999999999'));
    expect(customerResult).toBeTruthy();
    await act(async () => customerResult.click());

    const amountInput = container.querySelector('input[placeholder="25000"]');
    await act(async () => changeInput(amountInput, '500'));
    const saveButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent === 'Save Advance');

    await act(async () => {
      saveButton.click();
      await Promise.resolve();
    });
    await act(async () => {
      saveButton.click();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(post).toHaveBeenCalledTimes(2);
    const firstPayload = post.mock.calls[0][1];
    const retryPayload = post.mock.calls[1][1];
    expect(firstPayload.customer_id).toBe('customer-1');
    expect(firstPayload.payment_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(firstPayload.idempotency_key).toBeTruthy();
    expect(retryPayload.idempotency_key).toBe(firstPayload.idempotency_key);
    expect(generateVoucherImage).toHaveBeenCalled();
  });

  test('adds more money to an existing advance instead of creating a second one', async () => {
    get.mockImplementation((url) => {
      if (url.startsWith('/advances')) {
        return Promise.resolve({
          data: {
            items: [{
              id: 'adv-advance-1',
              customer_name: 'Harif',
              amount: 2000000,
              remaining_amount: 2000000,
              used_amount: 0,
              status: 'Active',
              payment_date: '2026-11-30',
              payment_method: 'Cash',
              topup_records: [],
            }],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    post.mockResolvedValueOnce({ data: { id: 'adv-advance-1', amount: 4500000, remaining_amount: 4500000 } });

    await act(async () => {
      root.render(<AdvanceMoney />);
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    const addMoney = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent.includes('Add Money'));
    expect(addMoney).toBeTruthy();
    await act(async () => addMoney.click());

    const amountInput = container.querySelector('input[placeholder="2500000"]');
    await act(async () => changeInput(amountInput, '2500000'));
    const confirmButton = Array.from(container.querySelectorAll('button'))
      .find(button => button.textContent.startsWith('Add ₹'));
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton.click();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledTimes(1);
    const [url, payload] = post.mock.calls[0];
    expect(url).toBe('/advances/adv-advance-1/topup');
    expect(payload.amount).toBe(2500000);
    expect(payload.payment_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(payload.idempotency_key).toBeTruthy();
  });
});
