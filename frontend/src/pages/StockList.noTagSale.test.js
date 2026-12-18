/**
 * The admin "sell without tag" override has to be reachable from the moment a
 * product is added, not only once its tag prints.
 *
 * POS finalisation refuses any tag_workflow_required piece that is not
 * attached_tallied (see billing._claim_invoice_stock_items_in_session), and the
 * only escape hatch is tag_workflow_state === 'allow_no_tag_sale', set through
 * POST /stock/{tag}/no-tag-sale. If the button is gated on tag_printed then the
 * feature is invisible in exactly the case it exists for: stock whose tag was
 * never printed.
 */
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }), { virtual: true });
vi.mock('lucide-react', () => {
  const Icon = () => null;
  return { AlertTriangle: Icon, Barcode: Icon, Boxes: Icon, Calendar: Icon, CheckCircle2: Icon, ChevronLeft: Icon, ChevronRight: Icon, ClipboardCheck: Icon, Combine: Icon, Filter: Icon, ImageOff: Icon, Library: Icon, Link2: Icon, MapPin: Icon, Package: Icon, Pencil: Icon, Plus: Icon, Printer: Icon, RefreshCw: Icon, ScanLine: Icon, Search: Icon, Send: Icon, ShieldCheck: Icon, Tag: Icon, Tags: Icon, Trash2: Icon, Unlink: Icon, Weight: Icon, X: Icon };
}, { virtual: true });
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}), { virtual: true });
vi.mock('../utils/api', () => ({ get: vi.fn(), post: vi.fn(), del: vi.fn() }));
vi.mock('../components/AppLayout', () => ({ default: ({ children }) => children }));
vi.mock('../components/StockImageViewer', () => ({ default: () => null }));
const mockAuth = { user: { role: 'admin', username: 'vraj' }, hasModuleAccess: () => true };
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
vi.mock('../contexts/SecondFirmContext', () => ({ useSecondFirm: () => ({ currentFirmId: 'NJ' }) }));
vi.mock('../features/stock/stockBatchUtils', () => ({ getBatchList: () => [] }));
vi.mock('../utils/stockImages', () => ({ getStockImageDisplayEntries: () => [] }));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import StockList from './StockList';

global.IS_REACT_ACT_ENVIRONMENT = true;

const BASE_ITEM = {
  id: '14001',
  tag_number: 14001,
  item_name: 'RING',
  status: 'in_stock',
  purity: '22K',
  touch: '916',
  metal: 'gold',
  gross_weight_grams: 2.329,
  net_weight_grams: 2.204,
  huid: 'DKDIW9',
  tag_workflow_required: true,
};

const item = (overrides = {}) => ({ ...BASE_ITEM, ...overrides });

const OVERRIDE_BUTTON = 'button[aria-label="Allow selling tag 14001 in POS without its RFID tag"]';

let mockItems = [];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.user = { role: 'admin', username: 'vraj' };
  mockItems = [item()];
  get.mockImplementation((url) => {
    if (url.startsWith('/stock?')) {
      return Promise.resolve({ data: { items: mockItems, total_pages: 1, total: mockItems.length } });
    }
    if (url === '/stock/label-profiles') return Promise.resolve({ data: { active: null, profiles: [] } });
    if (url === '/stock/stats/summary') return Promise.resolve({ data: {} });
    if (url === '/stock/filter-options') return Promise.resolve({ data: {} });
    if (url.startsWith('/stock/batches/recent')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: {} });
  });
  post.mockResolvedValue({ data: {} });
  window.confirm = vi.fn(() => true);
});

async function render() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<StockList />);
  });
  return { container, root };
}

test('an admin can allow a POS sale while no tag has been printed', async () => {
  mockItems = [item({ tag_workflow_state: 'product_added' })];
  const { container, root } = await render();

  const button = container.querySelector(OVERRIDE_BUTTON);
  expect(button).not.toBeNull();

  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).toHaveBeenCalledWith('/stock/14001/no-tag-sale');

  await act(async () => root.unmount());
});

test('the override is also offered while a tag print failed or is in flight', async () => {
  for (const state of ['print_failed', 'print_unknown', 'print_queued', 'printing', 'tag_printed']) {
    mockItems = [item({ tag_workflow_state: state })];
    const { container, root } = await render();
    expect([state, container.querySelector(OVERRIDE_BUTTON) !== null]).toEqual([state, true]);
    await act(async () => root.unmount());
  }
});

test('no override is offered once the tag is attached and tallied', async () => {
  mockItems = [item({ tag_workflow_state: 'attached_tallied', rfid_epc: 'EPC1', rfid_tid: 'TID1' })];
  const { container, root } = await render();

  expect(container.querySelector(OVERRIDE_BUTTON)).toBeNull();

  await act(async () => root.unmount());
});

test('no override is offered when one is already in force', async () => {
  mockItems = [item({ tag_workflow_state: 'allow_no_tag_sale' })];
  const { container, root } = await render();

  expect(container.querySelector(OVERRIDE_BUTTON)).toBeNull();

  await act(async () => root.unmount());
});

test('legacy stock without the workflow flag needs no override', async () => {
  mockItems = [item({ tag_workflow_required: undefined, tag_workflow_state: undefined })];
  const { container, root } = await render();

  expect(container.querySelector(OVERRIDE_BUTTON)).toBeNull();

  await act(async () => root.unmount());
});

test('staff without the admin role never see the override', async () => {
  mockAuth.user = { role: 'staff', username: 'priya' };
  mockItems = [item({ tag_workflow_state: 'product_added' })];
  const { container, root } = await render();

  expect(container.querySelector(OVERRIDE_BUTTON)).toBeNull();

  await act(async () => root.unmount());
});
