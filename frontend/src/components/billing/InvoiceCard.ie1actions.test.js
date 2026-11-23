/**
 * IE1 finalized bills: admin gets BOTH actions.
 *
 * Delete = regular cancel (soft-delete, advances restored, stock choice modal).
 * Clear  = permanent wipe (stock stays sold, advances stay deducted).
 *
 * Before this change the Delete button was hidden for every IE1 finalized bill,
 * so an admin who wanted the advances BACK had no way to cancel the bill.
 * Staff without billing.delete_finalized must still see neither button.
 */
jest.mock('../../utils/api', () => ({
  __esModule: true,
  default: { post: jest.fn(), put: jest.fn(), patch: jest.fn() },
  get: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
  postFormData: jest.fn(),
  getApiFirmId: jest.fn(() => 'IE1'),
  getApiFirmToken: jest.fn(() => 'tok'),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), loading: jest.fn(), message: jest.fn(), info: jest.fn() },
}));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../utils/imageCompress', () => ({ compressImageFile: jest.fn() }));
jest.mock('../../utils/printDocument', () => ({ openPrintDocument: jest.fn() }));
jest.mock('./ImagePickerModal', () => () => null);
jest.mock('./JewelleryCardsModal', () => () => null);
jest.mock('./InvoiceItemPhoto', () => () => null);
jest.mock('./CashfreeCollectionSheet', () => () => null);
jest.mock('./SplitCollectionModal', () => () => null);
jest.mock('./TakeMoneyModal', () => () => null);
jest.mock('./InvoiceSplitModal', () => () => null);

const authState = { user: { role: 'admin', username: 'owner' }, perms: [] };
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: authState.user,
    // Mirrors the real helper: admin bypasses, staff needs the permission id.
    hasModuleAccess: (id) => authState.user?.role === 'admin' || authState.perms.includes(id),
  }),
}));
jest.mock('../../contexts/SecondFirmContext', () => ({
  useSecondFirm: () => ({ ie1Aware: true, currentFirmId: 'IE1' }),
}));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import InvoiceCard from './InvoiceCard';
import { get, del } from '../../utils/api';

global.IS_REACT_ACT_ENVIRONMENT = true;

const IE1_BILL = {
  id: 'inv-ie1-1',
  invoice_number: 'IE1/0191',
  firm_id: 'IE1',
  status: 'Finalized',
  customer_name: 'Test Customer',
  grand_total: 5000,
  advance_amount: 0,
  balance_due: 0,
  items_count: 1,
  items: [{ description: 'Ring', is_unstock: true }],
  created_at: '2026-11-01T10:00:00+05:30',
};

let container;
let root;

const buttons = () => Array.from(container.querySelectorAll('button'));
const labelOf = (b) => b.textContent.trim();
const findBtn = (label) => buttons().find((b) => labelOf(b) === label);

const renderOpenCard = async (invoice = IE1_BILL) => {
  await act(async () => {
    root.render(<InvoiceCard invoice={invoice} onRefresh={jest.fn()} />);
  });
  // Expand the card so the action row mounts.
  const header = container.querySelector('[data-inv-id] > div');
  await act(async () => {
    header.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

beforeEach(() => {
  // CRA jest config resets mocks between tests, so resolve them here.
  get.mockResolvedValue({ data: { requests: [] } });
  del.mockResolvedValue({ message: 'Invoice deleted' });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  authState.user = { role: 'admin', username: 'owner' };
  authState.perms = [];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('InvoiceCard IE1 finalized actions', () => {
  test('admin sees BOTH Delete and Clear on a finalized IE1 bill', async () => {
    await renderOpenCard();
    expect(findBtn('Delete')).toBeTruthy();
    expect(findBtn('Clear')).toBeTruthy();
  });

  test('staff with delete_finalized sees neither Delete nor Clear on IE1', async () => {
    authState.user = { role: 'staff', username: 'helper' };
    authState.perms = ['billing.delete_finalized', 'billing.view'];
    await renderOpenCard();
    expect(findBtn('Delete')).toBeFalsy();
    expect(findBtn('Clear')).toBeFalsy();
  });

  test('NJ finalized bill still shows Delete but never Clear', async () => {
    await renderOpenCard({ ...IE1_BILL, firm_id: 'NJ', invoice_number: 'NJ/1/INV/0042' });
    expect(findBtn('Delete')).toBeTruthy();
    expect(findBtn('Clear')).toBeFalsy();
  });
});