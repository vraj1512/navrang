/**
 * The BIS Portal (weight recovery) card is admin-only on HUID Manager.
 */
jest.mock('../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  del: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => fallback),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));
jest.mock('../components/AppLayout', () => ({ children }) => children);
const mockAuth = { user: { role: 'admin', username: 'vraj' } };
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../contexts/SecondFirmContext', () => ({ useSecondFirm: () => ({ currentFirmId: 'NJ' }) }));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../utils/api';
import HUIDManager from './HUIDManager';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('HUIDManager BIS Portal card gating', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockAuth.user = { role: 'admin', username: 'vraj' };
    get.mockReset();
    get.mockImplementation((url) => {
      if (url === '/huid-entries') return Promise.resolve({ data: { entries: [], total_pages: 1 } });
      if (url === '/huid-entries/categories') return Promise.resolve({ data: [] });
      if (url === '/huid-entries/alerts') return Promise.resolve({ data: { alerts: [] } });
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function renderPage() {
    await act(async () => { root.render(<HUIDManager />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  }

  test('admin sees the collapsed portal card; it fetches nothing until opened', async () => {
    await renderPage();
    expect(container.textContent).toContain('BIS Portal (weight recovery)');
    expect(get).not.toHaveBeenCalledWith('/huid-entries/bis-portal/status');
    const toggle = [...container.querySelectorAll('button')]
      .find((b) => b.textContent.includes('BIS Portal (weight recovery)'));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  test('staff never sees the portal card', async () => {
    mockAuth.user = { role: 'staff', username: 'helper' };
    await renderPage();
    expect(container.textContent).not.toContain('BIS Portal (weight recovery)');
  });
});
