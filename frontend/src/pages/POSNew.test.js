import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post, put } from '../utils/api';
import { toast } from 'sonner';
import POSNew, { calcItem, normalizeInvoiceItemTracking, recalculateHmProcessCharges } from './POSNew';


const mockNavigate = vi.fn();
let mockSearch = 'resume=invoice-82&mode=correction';
const mockDraftOptions = vi.fn();
let mockDraftRestore;

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams(mockSearch)],
}), { virtual: true });
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), message: vi.fn() },
}), { virtual: true });
vi.mock('../utils/api', () => ({
  __esModule: true,
  default: { put: vi.fn() },
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  postFormData: vi.fn(),
  getApiFirmId: () => 'NJ',
  getApiFirmToken: () => '',
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, isLoading: false }),
}));
vi.mock('../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ currentFirmId: 'NJ', isSecondFirmMode: false }),
}));
vi.mock('../hooks/useAutoDraft', () => ({ default: (...args) => { mockDraftRestore = args[3]; mockDraftOptions(args[4]); return { clearDraft: vi.fn() }; } }));
vi.mock('../components/billing/ImagePickerModal', () => ({ default: () => null }));
vi.mock('../components/ImageModal', () => ({ default: () => null }));
vi.mock('../components/billing/CashfreeCollectionSheet', () => ({ default: () => null }));
vi.mock('browser-image-compression', () => ({ default: vi.fn() }));


describe('POS quotation resume safety', () => {
  let container, root;
  beforeAll(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; });
  afterAll(() => { delete globalThis.IS_REACT_ACT_ENVIRONMENT; });
  beforeEach(() => {
    mockSearch = 'resume=quote-a&mode=quotation';
    mockDraftOptions.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    get.mockReset();
    mockSearch = 'resume=invoice-82&mode=correction';
  });

  test('blocks editing while loading or on failure and disables unrelated local drafts', async () => {
    let rejectInvoice;
    get.mockImplementation(url => url === '/invoices/quote-a'
      ? new Promise((resolve, reject) => { rejectInvoice = reject; })
      : Promise.resolve({ data: {} }));
    await act(async () => { root.render(<POSNew />); });
    expect(container.textContent).toContain('Opening quotation');
    expect(mockDraftOptions.mock.calls.at(-1)[0].enabled).toBe(false);
    await act(async () => { rejectInvoice(new Error('offline')); });
    expect(container.textContent).toContain('Could not open invoice');
    expect(container.textContent).not.toContain('Save quotation');
  });

  test('ignores an old response when the requested quotation changes', async () => {
    const pending = {};
    get.mockImplementation(url => url.startsWith('/invoices/')
      ? new Promise(resolve => { pending[url] = resolve; })
      : Promise.resolve({ data: {} }));
    await act(async () => { root.render(<POSNew />); });
    mockSearch = 'resume=quote-b&mode=quotation';
    await act(async () => { root.render(<POSNew />); });
    await act(async () => { pending['/invoices/quote-a']({ data: { id: 'quote-a', status: 'Estimate', customer_name: 'Wrong customer', items: [] } }); });
    expect(container.textContent).toContain('Opening quotation');
    await act(async () => { pending['/invoices/quote-b']({ data: { id: 'quote-b', status: 'Estimate', customer_name: 'Correct customer', items: [] } }); });
    expect(container.textContent).not.toContain('Wrong customer');
    expect(container.textContent).not.toContain('Opening quotation');
    expect(toast.success).toHaveBeenCalledWith('Resuming Estimate — add more items then save');
  });

  test('ignores a previously displayed draft restore action while resuming', async () => {
    get.mockImplementation(url => url === '/invoices/quote-a'
      ? Promise.resolve({ data: { id: 'quote-a', status: 'Estimate', customer_name: 'Correct customer', items: [] } })
      : Promise.resolve({ data: {} }));
    await act(async () => { root.render(<POSNew />); });
    await act(async () => { mockDraftRestore({ items: [{ description: 'WRONG DRAFT ITEM', total_value: 1 }] }); });
    expect(container.textContent).not.toContain('WRONG DRAFT ITEM');
  });
});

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

  test('recalculates HM process charges on the item the card is attached to', () => {
    const items = recalculateHmProcessCharges([
      { description: 'Ring', net_weight: 2, metal_rate: 1000, addons: [] },
      { description: 'Tops', net_weight: 1, metal_rate: 1000, addons: [{ addon_type: 'HM STAMP PROCESS CHECKING CARD', percent: 1.5, amount: 0 }] },
    ], 'none');

    // 1.5% of the Tops item (₹1000), not of the whole ₹3000 quotation.
    expect(items[1].addons[0].amount).toBe(15);
    expect(items[1].total_value_before_tax).toBe(1015);
  });

  test('multi-item IE1 HM percent never lands on the whole invoice', () => {
    const items = recalculateHmProcessCharges([
      { description: 'Gents lucky', net_weight: 4, metal_rate: 1000000, addons: [{ addon_type: 'HM STAMP PROCESS CHECKING CARD', percent: 1.7, amount: 0 }] },
      { description: 'Chain pipe', net_weight: 2.668, metal_rate: 1000000, addons: [{ addon_type: 'HM STAMP PROCESS CHECKING CARD', percent: 1.7, amount: 0 }] },
    ], 'none');

    expect(items[0].addons[0].amount).toBe(68000);
    expect(items[1].addons[0].amount).toBe(45356);
    expect(items[0].addons[0].amount + items[1].addons[0].amount).not.toBe(
      Math.round((4000000 + 2668000) * 1.7),
    );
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

  test('editing another item preserves a historical HM amount', async () => {
    await act(async () => { root.render(<POSNew />); await Promise.resolve(); });
    await act(async () => {
      resolveInvoice({ data: {
        id: 'invoice-82', invoice_number: 'IE1/QUO/0065', status: 'Finalized', firm_id: 'NJ',
        customer_name: 'Test', customer_state: 'Gujarat', tax_details: {}, payments: [],
        items: [
          { description: 'GENTS LUCKY', purity: '22K', gross_weight: 300, net_weight: 300, metal_rate: 11790, making_charge_type: '/g', making_charge_rate: 1550, addons: [{ addon_type: 'HM STAMP PROCESS CHECKING CARD', percent: 1.7, amount: 368870.25 }] },
          { description: 'Glasses', purity: '22K', gross_weight: 1, net_weight: 1, metal_rate: 1000, making_charge_type: 'Fixed', making_charge_rate: 0, addons: [] },
        ],
      } });
      await Promise.resolve();
    });
    const before = container.textContent;
    expect(before).toContain('43,70,870.25');
    await act(async () => { container.querySelectorAll('.itacts')[1].querySelector('button.minibtn').click(); });
    await act(async () => {
      [...container.querySelectorAll('button')].find(b => b.textContent.trim() === 'Update item').click();
    });
    expect(container.textContent).toContain('43,70,870.25');
    expect(container.textContent).not.toContain('40,70,034');
    await act(async () => { container.querySelector('.itacts button.minibtn').click(); });
    await act(async () => {
      [...container.querySelectorAll('button')].find(b => b.textContent.trim() === 'Update item').click();
    });
    expect(container.textContent).toContain('43,70,870.25');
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

    expect(container.textContent).toContain('Mismatch (1)');
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('Mismatch'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('BIS registry details');
    expect(document.body.textContent).toContain('Issue date: ours 2025-04-09 vs BIS 2025-09-04');
    expect(document.body.textContent).toContain('Advisory only');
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
    expect(container.textContent).toContain('Not in BIS');

    post.mockResolvedValue({ data: { results: { '5C4BZ2': { ok: true, ...summary(), cached: false, bis: { product: 'Ring', purity_raw: '22K916', bis_status: 'Hallmarked' } } } } });
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('Not in BIS'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    // Panel offers a recheck through the billing-gated POS endpoint
    const recheck = [...document.body.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('Recheck'));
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

  /* ── Multi-HUID sets + PWA portal regression ──────────────────────────── */

  const twoCodeInvoice = (huid = 'AAAAA1,BBBBB2') => ({
    ...BIS_INVOICE,
    items: [{ ...BIS_INVOICE.items[0], qty: 1, huid }],
  });

  async function loadCustomInvoice(invoice) {
    await act(async () => {
      root.render(<POSNew />);
      await Promise.resolve();
    });
    await act(async () => {
      resolveInvoice({ data: invoice });
      await Promise.resolve();
    });
  }

  test('shows one chip per HUID on a qty-1 pendant set and hydrates both', async () => {
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: {
          'AAAAA1': summary(),
          'BBBBB2': summary({ found: false }),
        } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadCustomInvoice(twoCodeInvoice());
    expect(get).toHaveBeenCalledWith('/huid-entries/pos/verifications?huids=AAAAA1%2CBBBBB2');
    expect(container.textContent).toContain('BIS ✓');
    expect(container.textContent).toContain('Not in BIS');
  });

  test('BIS advisory panel portals into document.body with scroll lock and Escape close', async () => {
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: { '5C4BZ2': summary() } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadInvoice();
    const chip = [...container.querySelectorAll('button.bis-chip')].find(b => b.textContent.includes('BIS ✓'));
    await act(async () => {
      chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    // Portalled: rendered outside the page container → escapes card transforms
    // and sits above the z-1000 mobile bottom navigation.
    expect(container.textContent).not.toContain('BIS registry details');
    const overlay = [...document.body.children].find(el => el !== container && el.textContent.includes('BIS registry details'));
    expect(overlay).toBeTruthy();
    expect(overlay.style.zIndex).toBe('80');
    expect(overlay.getAttribute('role')).toBe('dialog');
    expect(document.body.style.overflow).toBe('hidden');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain('BIS registry details');
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  test('item editor accepts two comma-separated HUIDs at qty 1', async () => {
    await loadCustomInvoice(twoCodeInvoice(''));
    // Open the first item's editor via its pencil button
    const pencil = container.querySelector('.itacts button.minibtn');
    expect(pencil).toBeTruthy();
    await act(async () => {
      pencil.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const input = container.querySelector('input[placeholder*="6-char code"]');
    expect(input).toBeTruthy();
    expect(input.hasAttribute('maxlength')).toBe(false); // no 6-char cap: a set needs 2 codes at qty 1
    expect(container.textContent).toContain('One code per piece');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setter.call(input, 'aaaaa1, bbbbb2');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    const formChips = [...container.querySelectorAll('.bis-chip')].map(b => b.textContent.trim());
    expect(formChips.some(t => t.includes('AAAAA1') || t.includes('BIS?'))).toBe(true);
    expect(container.querySelectorAll('.bis-chip').length).toBeGreaterThanOrEqual(2);
  });

  test('sold-piece warning is an in-app sheet, not window.confirm, and never blocks', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    get.mockImplementation(url => {
      if (url === '/invoices/invoice-82') return new Promise(resolve => { resolveInvoice = resolve; });
      if (String(url).startsWith('/huid-entries/pos/verifications')) {
        return Promise.resolve({ data: { verifications: { '5C4BZ2': summary({ alert: true, bis_status: 'Sold' }) } } });
      }
      return Promise.resolve({ data: {} });
    });
    await loadInvoice();
    // Correction mode lands on the items step: walk to payment then update
    const clickBtn = async (label) => {
      const btn = [...container.querySelectorAll('button')].find(b => b.textContent.trim() === label);
      expect(btn).toBeTruthy();
      await act(async () => {
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();
      });
    };
    await clickBtn('Continue to payment');
    await clickBtn('Update finalized invoice');
    // The correction-mode prompt may use confirm, but the BIS warning must not:
    // it is a portalled in-app sheet
    expect(confirmSpy.mock.calls.some(c => String(c[0]).includes('BIS'))).toBe(false);
    expect(document.body.textContent).toContain('BIS says already sold');
    expect(document.body.textContent).toContain('5C4BZ2');
    // Review details opens the advisory panel instead of billing
    const review = [...document.body.querySelectorAll('button')].find(b => b.textContent.includes('Review details'));
    await act(async () => {
      review.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('BIS registry details');
    expect(put).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});
