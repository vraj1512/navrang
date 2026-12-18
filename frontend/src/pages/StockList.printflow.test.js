/**
 * Validates the Stock list print flow end of the tag feature: the tag selector
 * next to the filters, and the `profile` sent with a print request.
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
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'admin', username: 'vraj' }, hasModuleAccess: () => true }),
}));
vi.mock('../contexts/SecondFirmContext', () => ({ useSecondFirm: () => ({ currentFirmId: 'NJ' }) }));
vi.mock('../features/stock/stockBatchUtils', () => ({ getBatchList: () => [] }));
vi.mock('../utils/stockImages', () => ({ getStockImageDisplayEntries: () => [] }));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import StockList from './StockList';

global.IS_REACT_ACT_ENVIRONMENT = true;

const ITEM = {
  id: '14001',
  tag_number: 14001,
  item_name: 'RING',
  status: 'in_stock',
  tag_workflow_state: 'product_added',
  purity: '22K',
  touch: '916',
  metal: 'gold',
  gross_weight_grams: 2.329,
  net_weight_grams: 2.204,
  huid: 'DKDIW9',
  size: '20',
};

const PROFILES = {
  data: {
    active: 'srk_tags',
    profiles: [
      { profile: 'srk_tags', display_name: 'SRK tag', is_active: true, verified: true, size_mm: [103, 36] },
      { profile: 'tagway', display_name: 'Tagway tag', is_active: false, verified: false, size_mm: [103, 36] },
    ],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation((url) => {
    if (url.startsWith('/stock?')) {
      return Promise.resolve({ data: { items: [ITEM], total_pages: 1, total: 1 } });
    }
    if (url === '/stock/label-profiles') return Promise.resolve(PROFILES);
    if (url === '/stock/stats/summary') return Promise.resolve({ data: {} });
    if (url === '/stock/filter-options') return Promise.resolve({ data: {} });
    if (url.startsWith('/stock/batches/recent')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: {} });
  });
  post.mockResolvedValue({ data: { job: { id: 'job-1' } } });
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

function selectTag(container, value) {
  const select = container.querySelector('label[title="Which tag roll is loaded in the printer"] select');
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  setValue.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return select;
}

test('shows a tag selector listing every tag, with the active one loaded', async () => {
  const { container, root } = await render();
  expect(get).toHaveBeenCalledWith('/stock/label-profiles');

  const select = container.querySelector('label[title="Which tag roll is loaded in the printer"] select');
  expect(select).not.toBeNull();
  const options = Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
  expect(options).toEqual(['SRK tag (current)', 'Tagway tag']);

  await act(async () => root.unmount());
});

test('printing without touching the selector uses the active tag', async () => {
  const { container, root } = await render();
  const printButton = container.querySelector('button[aria-label="Print RFID tag 14001"]');
  expect(printButton).not.toBeNull();

  await act(async () => {
    printButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(post).toHaveBeenCalledTimes(1);
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('/stock/print-queue');
  expect(body.tag_number).toBe(14001);
  expect(body.profile).toBe('srk_tags');

  await act(async () => root.unmount());
});

test('choosing another tag prints with that tag', async () => {
  const { container, root } = await render();

  await act(async () => {
    selectTag(container, 'tagway');
  });

  const printButton = container.querySelector('button[aria-label="Print RFID tag 14001"]');
  await act(async () => {
    printButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  const [, body] = post.mock.calls[0];
  expect(body).toEqual({ tag_number: 14001, profile: 'tagway' });

  await act(async () => root.unmount());
});