/**
 * A sold tag must still show a photo when its own reference is stale.
 *
 * Live case: tag 14673 (CHAIN, sold on NJ/1/INV/0132) kept only a photo object
 * that had already been deleted, so its stock tile showed no picture. The bill
 * still held a live photo of the same piece; the list now receives both and the
 * tile paints the first one that loads.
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
let mockImageEntries = [];
vi.mock('../utils/stockImages', () => ({
  getStockImageDisplayEntries: () => mockImageEntries,
}));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import StockList from './StockList';

global.IS_REACT_ACT_ENVIRONMENT = true;

const ITEM = {
  id: '14673',
  tag_number: 14673,
  item_name: 'CHAIN',
  status: 'sold',
  purity: '22K',
  touch: '916',
  metal: 'gold',
  gross_weight_grams: 5.1,
  net_weight_grams: 4.9,
  tag_workflow_state: 'attached_tallied',
  tag_workflow_required: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockImageEntries = [];
  get.mockImplementation((url) => {
    if (url.startsWith('/stock?')) {
      return Promise.resolve({ data: { items: [ITEM], total_pages: 1, total: 1 } });
    }
    if (url === '/stock/label-profiles') return Promise.resolve({ data: { active: null, profiles: [] } });
    return Promise.resolve({ data: {} });
  });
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

test('the tile moves past a photo that fails to load', async () => {
  mockImageEntries = [
    { reference: 'dead.jpg', url: 'https://api.example/api/images/dead.jpg', rotation: 0 },
    { reference: 'alive.jpg', url: 'https://api.example/api/images/alive.jpg', rotation: 0 },
  ];
  const { container, root } = await render();

  const first = container.querySelector('img[alt^="CHAIN"]');
  expect(first.getAttribute('src')).toContain('dead.jpg');

  await act(async () => {
    first.dispatchEvent(new Event('error'));
  });

  const second = container.querySelector('img[alt^="CHAIN"]');
  expect(second.getAttribute('src')).toContain('alive.jpg');

  await act(async () => root.unmount());
});

test('the tile shows "No photo" only when every candidate failed', async () => {
  mockImageEntries = [{ reference: 'dead.jpg', url: 'https://api.example/api/images/dead.jpg', rotation: 0 }];
  const { container, root } = await render();

  await act(async () => {
    container.querySelector('img[alt^="CHAIN"]').dispatchEvent(new Event('error'));
  });

  expect(container.querySelector('img[alt^="CHAIN"]')).toBeNull();
  expect(container.textContent).toContain('No photo');

  await act(async () => root.unmount());
});