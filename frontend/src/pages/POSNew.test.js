import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import { toast } from 'sonner';
import POSNew, { calcItem, normalizeInvoiceItemTracking, recalculateHmProcessCharges } from './POSNew';


const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams('resume=invoice-82&mode=correction')],
}), { virtual: true });
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn(), message: jest.fn() },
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


describe('POS item entry calculations', () => {
  test('automatically keeps multiple no-barcode items off-book', () => {
    const items = [
      normalizeInvoiceItemTracking({ description: 'Pendant', barcode: null, is_unstock: false }),
      normalizeInvoiceItemTracking({ description: 'Tops', barcode: '', is_unstock: false }),
    ];

    expect(items).toHaveLength(2);
    expect(items.every(item => item.is_unstock)).toBe(true);
  });

  test('automatically keeps barcode-backed items tracked', () => {
    expect(normalizeInvoiceItemTracking({
      description: 'Stock ring', barcode: '14001', item_id: '14001', is_unstock: true,
    }).is_unstock).toBe(false);
  });

  test('uses the same gold, making, other-charge, and firm-tax formula in every item editor', () => {
    const item = {
      net_weight: 2,
      metal_rate: 1000,
      making_charge_type: 'Fixed',
      making_charge_rate: 100,
      other_charges: 50,
      addons: [],
    };

    const nj = calcItem(item, 'cgst_sgst');
    const taxFree = calcItem(item, 'none');

    expect(nj.metal_value).toBe(2000);
    expect(nj.making_charge_amount).toBe(100);
    expect(nj.other_charges).toBe(50);
    expect(nj.total_value_before_tax).toBe(2150);
    expect(nj.cgst_amount + nj.sgst_amount).toBe(64.5);
    expect(nj.total_value).toBe(2214.5);
    expect(taxFree.total_value_before_tax).toBe(2150);
    expect(taxFree.cgst_amount + taxFree.sgst_amount + taxFree.igst_amount).toBe(0);
    expect(taxFree.total_value).toBe(2150);
  });

  test('recalculates HM process charges when the quotation base changes', () => {
    const items = recalculateHmProcessCharges([
      { description: 'Ring', net_weight: 2, metal_rate: 1000, addons: [] },
      { description: 'Tops', net_weight: 1, metal_rate: 1000, addons: [{ addon_type: 'HM STAMP PROCESS CHECKING CARD', percent: 1.5, amount: 0 }] },
    ], 'none');

    expect(items[1].addons[0].amount).toBe(45);
    expect(items[1].total_value_before_tax).toBe(1045);
  });
});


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
          tax_details: { cgst_percent: 1.5, sgst_percent: 1.5 },
          discount_amount: 0,
          advance_amount: 0,
          payments: [],
          items: [{
            item_id: '14001', barcode: '14001', description: 'Item 1', purity: '22K', gross_weight: 1, less_weight: 0,
            net_weight: 1, metal_rate: 1000, making_charge_type: 'Fixed',
            making_charge_rate: 0, addons: [], other_charges: 0,
          }],
        },
      });
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Editing NJ/1/INV/0082');
    expect(container.textContent).toContain('Item 1');

    await act(async () => {
      container.querySelector('.minibtn').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Stock tag #14001');

    const breakdown = container.querySelector('[aria-label="Item price breakdown"]');
    expect(breakdown).not.toBeNull();
    expect(breakdown.textContent).toContain('Gold value');
    expect(breakdown.textContent).toContain('Making charges');
    expect(breakdown.textContent).toContain('Other charges');
    expect(breakdown.textContent).toContain('Subtotal before tax');
    expect(breakdown.textContent).toContain('GST · 3%');
    expect(breakdown.textContent).toContain('Line total');
    expect(container.textContent).not.toContain('Off-book / unstock');
  });
});


describe('POS BIS verification badges', () => {
  let container;
  let root;
  let resolveInvoice;

  const BIS_INVOICE = {
    id: 'invoice-82',
    invoice_number: 'NJ/1/INV/0082',
    status: 'Finalized',
    firm_id: 'NJ',
    updated_at: '2026-08-11T10:00:00+05:30',
    created_at: '2026-08-10T12:00:00+05:30',
    customer_name: 'Rajabhai Muliyasiya',
    customer_state: 'Gujarat',
    tax_details: { cgst_percent: 1.5, sgst_percent: 1.5 },
    discount_amount: 0,
    advance_amount: 0,
    payments: [],
    items: [{
      item_id: '14001', barcode: '14001', description: 'Gold ring', purity: '22K', gross_weight: 1, less_weight: 0,
      net_weight: 1, metal_rate: 1000, making_charge_type: 'Fixed',
      making_charge_rate: 0, addons: [], other_charges: 0, huid: '5C4BZ2',
    }],
  };

  const summary = (over = {}) => ({
    found: true, checked_at: '2026-11-20T10:00:00+05:30', mismatches: [],
    bis_status: 'Hallmarked', has_images: false, alert: false, ...over,
  });

  beforeAll(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; });
  afterAll(() => { delete globalThis.IS_REACT_ACT_ENVIRONMENT; });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) return Promise.resolve({ data: { verifications: {} } });
      return Promise.resolve({ data: {} });
    });
    post.mockReset();
    post.mockResolvedValue({ data: { results: {} } });
    toast.error.mockReset(); toast.success.mockReset(); toast.warning.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
  });

  async function loadInvoice() {
    await act(async () => {
      root.render(<POSNew />);
      await Promise.resolve();
    });
    await act(async () => {
      resolveInvoice({ data: BIS_INVOICE });
      await Promise.resolve();
    });
  }

  test('hydrates stored BIS badges for bill items without calling BIS', async () => {
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: { '5C4BZ2': summary() } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadInvoice();

    expect(get).toHaveBeenCalledWith('/huid-entries/pos/verifications?huids=5C4BZ2');
    expect(container.textContent).toContain('BIS ✓');
    expect(post).not.toHaveBeenCalled();
  });

  test('shows a mismatch badge and opens the advisory detail panel', async () => {
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: { '5C4BZ2': summary({
          mismatches: [{ field: 'issue_date', local: '2025-04-09', bis: '2025-09-04' }],
        }) } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadInvoice();

    expect(container.textContent).toContain('BIS MISMATCH (1)');
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('BIS MISMATCH'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('BIS registry details');
    expect(container.textContent).toContain('issue_date: ours 2025-04-09 vs BIS 2025-09-04');
    expect(container.textContent).toContain('Advisory only');
    // Detail panel reads only stored state: no BIS call on open
    expect(post).not.toHaveBeenCalled();
  });

  test('alerts on sold/melted codes and offers a live check for unchecked codes', async () => {
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: { '5C4BZ2': summary({ found: false }) } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadInvoice();
    expect(container.textContent).toContain('NOT IN BIS');

    post.mockResolvedValue({ data: { results: { '5C4BZ2': { ok: true, ...summary(), cached: false, bis: { product: 'Ring', purity_raw: '22K916', bis_status: 'Hallmarked' } } } } });
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('NOT IN BIS'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    // Panel offers a recheck through the billing-gated POS endpoint
    const recheck = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('Recheck'));
    await act(async () => {
      recheck.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledWith('/huid-entries/pos/check', { huids: ['5C4BZ2'] }, { timeout: 90000 });
    expect(container.textContent).toContain('BIS ✓');
    expect(toast.success).toHaveBeenCalledWith('BIS: all 1 code verified');
  });

  test('surfaces per-code BIS failures without blocking anything', async () => {
    await loadInvoice();
    expect(container.textContent).toContain('BIS?');

    post.mockResolvedValue({ data: { results: { '5C4BZ2': { ok: false, error: 'BIS verification failed: upstream 500' } } } });
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('BIS?'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('BIS?');
    expect(toast.warning).toHaveBeenCalledWith('BIS: 1 of 1 code needs attention');
  });
});
