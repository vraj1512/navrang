import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import SettingsPage from './SettingsPage';

const mockNavigate = jest.fn();
const mockLogout = jest.fn();

jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'admin' }, logout: mockLogout }),
}));
jest.mock('../components/AppLayout', () => ({ children }) => children);
jest.mock('../utils/push', () => ({
  pushSupported: () => false,
  ensurePushSubscription: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), info: jest.fn(), success: jest.fn() },
}));

describe('SettingsPage actions', () => {
  let container;
  let root;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    mockNavigate.mockReset();
    mockLogout.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: jest.fn(() => ({ matches: false })),
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test('opens the current admin panel for backup controls', async () => {
    await act(async () => { root.render(<SettingsPage />); });

    const backupButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent.includes('Backup Data'));
    act(() => backupButton.click());

    expect(mockNavigate).toHaveBeenCalledWith('/admin');
  });

  test('waits for server logout before replacing the login route', async () => {
    await act(async () => { root.render(<SettingsPage />); });

    const openLogout = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === 'Logout');
    act(() => openLogout.click());

    const confirmLogout = Array.from(container.querySelectorAll('button'))
      .filter((button) => button.textContent.trim() === 'Logout')
      .at(-1);
    await act(async () => { confirmLogout.click(); });

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
    expect(mockLogout.mock.invocationCallOrder[0]).toBeLessThan(mockNavigate.mock.invocationCallOrder[0]);
  });
});
