/**
 * A sold tag must still show a photo when its own reference is stale.
 *
 * Live case: tag 14673 (CHAIN, sold on NJ/1/INV/0132) kept only a photo object
 * that had already been deleted, so its stock tile showed no picture. The bill
 * still held a live photo of the same piece; the list now receives both and the
 * tile paints the first one that loads.
 */
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });
jest.mock('lucide-react', () => new Proxy({}, { get: () => () => null }), { virtual: true });
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn(), warning: jest.fn() },
}), { virtual: true });
jest.mock('../utils/api', () => ({ get: jest.fn(), post: jest.fn(), del: jest.fn() }));
jest.mock('../components/AppLayout', () => ({ children }) => children);
jest.mock('../components/StockImageViewer', () => () => null);
const mockAuth = { user: { role: 'admin', username: 'vraj' }, hasModuleAccess: () => true };
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../contexts/SecondFirmContext', () => ({ useSecondFirm: () => ({ currentFirmId: 'NJ' }) }));
jest.mock('../features/stock/stockBatchUtils', () => ({ getBatchList: () => [] }));
let mockImageEntries = [];
jest.mock('../utils/stockImages', () => ({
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
  jest.clearAllMocks();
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