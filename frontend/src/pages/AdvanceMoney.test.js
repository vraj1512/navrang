import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import AdvanceMoney from './AdvanceMoney';


jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('lucide-react', () => ({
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
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}), { virtual: true });
jest.mock('../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
  getApiFirmId: () => 'NJ',
  getApiFirmToken: () => '',
}));
jest.mock('../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ currentFirmId: 'NJ' }),
}));
jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'admin' } }),
}));
jest.mock('../components/AppLayout', () => ({ children }) => children);
jest.mock('../components/BottomNavigation', () => () => null);
jest.mock('../components/billing/BillingPipeline', () => () => null);
jest.mock('../utils/voucherGenerator', () => ({
  generateVoucherImage: jest.fn(() => Promise.resolve('data:image/png;base64,receipt')),
  shareToWhatsAppWithImage: jest.fn(() => Promise.resolve({ success: true })),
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

    expect(post).toHaveBeenCalledTimes(2);
    const firstPayload = post.mock.calls[0][1];
    const retryPayload = post.mock.calls[1][1];
    expect(firstPayload.customer_id).toBe('customer-1');
    expect(firstPayload.payment_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(firstPayload.idempotency_key).toBeTruthy();
    expect(retryPayload.idempotency_key).toBe(firstPayload.idempotency_key);
    expect(document.body.textContent).toContain('Advance Receipt Ready');
  });
});
