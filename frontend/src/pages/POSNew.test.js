import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import POSNew from './POSNew';


const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams('resume=invoice-82&mode=correction')],
}), { virtual: true });
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}), { virtual: true });
jest.mock('../utils/api', () => ({
  __esModule: true,
  default: { put: jest.fn() },
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  postFormData: jest.fn(),
  getApiFirmId: () => 'NJ',
  getApiFirmToken: () => '',
}));
jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, isLoading: false }),
}));
jest.mock('../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ currentFirmId: 'NJ', isSecondFirmMode: false }),
}));
jest.mock('../hooks/useAutoDraft', () => () => ({ clearDraft: jest.fn() }));
jest.mock('../components/billing/ImagePickerModal', () => () => null);
jest.mock('../components/ImageModal', () => () => null);
jest.mock('../components/billing/CashfreeCollectionSheet', () => () => null);
jest.mock('browser-image-compression', () => jest.fn());


describe('POS finalized invoice correction', () => {
  let container;
  let root;
  let resolveInvoice;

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
    mockNavigate.mockReset();
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') {
        return new Promise(resolve => { resolveInvoice = resolve; });
      }
      if (url === '/gold-rates/today') return Promise.resolve({ data: {} });
      if (url === '/billing/today-stats') return Promise.resolve({ data: {} });
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
  });

  test('keeps hook order stable while a finalized invoice loads into POS', async () => {
    await act(async () => {
      root.render(<POSNew />);
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Opening finalized invoice...');

    await act(async () => {
      resolveInvoice({
        data: {
          id: 'invoice-82',
          invoice_number: 'NJ/1/INV/0082',
          status: 'Finalized',
          firm_id: 'NJ',
          updated_at: '2026-08-11T10:00:00+05:30',
          created_at: '2026-08-10T12:00:00+05:30',
          customer_name: 'Rajabhai Muliyasiya',
          customer_state: 'Gujarat',
          discount_amount: 0,
          advance_amount: 0,
          payments: [],
          items: [{
            description: 'Item 1', purity: '22K', gross_weight: 1, less_weight: 0,
            net_weight: 1, metal_rate: 1000, making_charge_type: 'Fixed',
            making_charge_rate: 0, addons: [], other_charges: 0,
          }],
        },
      });
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Editing NJ/1/INV/0082');
    expect(container.textContent).toContain('Item 1');
  });
});
