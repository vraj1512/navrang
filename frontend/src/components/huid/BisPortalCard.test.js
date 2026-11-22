/**
 * Admin BIS Portal (weight recovery) card: collapsed until opened, write-only
 * password, graceful failure while the backend endpoints are still rolling
 * out, and busy-state guards on the two long-running actions.
 */
jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => error?.message || fallback),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post, put, getApiErrorMessage } from '../../utils/api';
import { toast } from 'sonner';
import BisPortalCard from './BisPortalCard';

global.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS = {
  enabled: true,
  username: 'portal@navrang.in',
  cml_no: '7817084',
  outlet_id: '9703',
  last_sync_at: '2026-11-21T18:30:00',
};

function buttonByText(text) {
  return [...document.body.querySelectorAll('button')].find((b) => b.textContent.includes(text));
}

function inputByLabel(labelText) {
  const label = [...document.body.querySelectorAll('label')].find((l) => l.textContent.includes(labelText));
  return label?.parentElement.querySelector('input');
}

function setInput(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function settle(ms = 50) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}

describe('BisPortalCard', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockReset();
    post.mockReset();
    put.mockReset();
    jest.clearAllMocks();
    getApiErrorMessage.mockImplementation((error, fallback) => error?.message || fallback);
    get.mockResolvedValue({ data: STATUS });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function renderOpen() {
    await act(async () => { root.render(<BisPortalCard />); });
    const toggle = buttonByText('BIS Portal (weight recovery)');
    await act(async () => { toggle.click(); });
    await settle();
  }

  test('collapsed by default, no API call until expanded', async () => {
    await act(async () => { root.render(<BisPortalCard />); });
    expect(get).not.toHaveBeenCalled();
    expect(buttonByText('Recover weights')).toBeFalsy();
    await act(async () => { buttonByText('BIS Portal (weight recovery)').click(); });
    await settle();
    expect(get).toHaveBeenCalledWith('/huid-entries/bis-portal/status');
    expect(document.body.textContent).toContain('Enabled');
    expect(inputByLabel('Portal username').value).toBe('portal@navrang.in');
    expect(inputByLabel('CML no').value).toBe('7817084');
    expect(inputByLabel('Outlet ID').value).toBe('9703');
  });

  test('password stays write-only: empty field is omitted from the save payload', async () => {
    put.mockResolvedValue({ data: { enabled: true } });
    await renderOpen();
    expect(inputByLabel('Portal password').value).toBe('');
    expect(inputByLabel('Portal password').placeholder).toBe('unchanged');
    await act(async () => { buttonByText('Save portal settings').click(); });
    await settle();
    expect(put).toHaveBeenCalledTimes(1);
    const [url, payload] = put.mock.calls[0];
    expect(url).toBe('/huid-entries/bis-portal/settings');
    expect(payload).toEqual({ username: 'portal@navrang.in', cml_no: '7817084', outlet_id: '9703', enabled: true });
    expect(payload.password).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith('BIS Portal settings saved');
  });

  test('a typed password is sent once and the field resets', async () => {
    put.mockResolvedValue({ data: { enabled: true } });
    await renderOpen();
    setInput(inputByLabel('Portal password'), 's3cret');
    await act(async () => { buttonByText('Save portal settings').click(); });
    await settle();
    expect(put.mock.calls[0][1].password).toBe('s3cret');
    expect(inputByLabel('Portal password').value).toBe('');
  });

  test('recover-weights posts small chunks and reports the total', async () => {
    post.mockResolvedValue({ data: { recovered: 12, attempted: 12 } });
    await renderOpen();
    await act(async () => { buttonByText('Recover weights').click(); });
    await settle();
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/huid-entries/bis-portal/recover-weights');
    expect(body).toEqual({ limit: 40 });
    // loops up to 5 chunks while each returns pending docs
    expect(post.mock.calls.length).toBe(5);
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining('Recovered 60 weights of 60 checked')
    );
  });

  test('recover-weights stops when nothing is pending', async () => {
    post.mockResolvedValue({ data: { recovered: 0, attempted: 0 } });
    await renderOpen();
    await act(async () => { buttonByText('Recover weights').click(); });
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('No pending weights to recover');
  });

  test('sync-recent posts an empty body and reports the count', async () => {
    post.mockResolvedValue({ data: { synced: 3 } });
    await renderOpen();
    await act(async () => { buttonByText('Sync recent vouchers').click(); });
    await settle();
    expect(post.mock.calls[0][0]).toBe('/huid-entries/bis-portal/sync-recent');
    expect(post.mock.calls[0][1]).toEqual({});
    expect(toast.success).toHaveBeenCalledWith('Synced 3 recent vouchers');
  });

  test('both action buttons are disabled while one action runs', async () => {
    let resolvePost;
    post.mockReturnValue(new Promise((resolve) => { resolvePost = resolve; }));
    await renderOpen();
    await act(async () => { buttonByText('Recover weights').click(); });
    expect(buttonByText('Recovering…').disabled).toBe(true);
    expect(buttonByText('Sync recent vouchers').disabled).toBe(true);
    await act(async () => { resolvePost({ data: { recovered: 0 } }); });
    await settle();
    expect(buttonByText('Recover weights').disabled).toBe(false);
    expect(buttonByText('Sync recent vouchers').disabled).toBe(false);
  });

  test('a 404 status (backend not deployed yet) fails soft and settings still save', async () => {
    get.mockRejectedValue(Object.assign(new Error('Not Found'), { response: { status: 404 } }));
    put.mockResolvedValue({ data: {} });
    await renderOpen();
    expect(document.body.textContent).toContain('Not Found');
    expect(toast.error).not.toHaveBeenCalled();
    // Defaults survive so the admin can configure from scratch.
    expect(inputByLabel('CML no').value).toBe('7817084');
    expect(inputByLabel('Outlet ID').value).toBe('9703');
    setInput(inputByLabel('Portal username'), 'new@navrang.in');
    setInput(inputByLabel('Portal password'), 'first-secret');
    await act(async () => { buttonByText('Save portal settings').click(); });
    await settle();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1]).toMatchObject({ username: 'new@navrang.in', password: 'first-secret' });
    expect(toast.success).toHaveBeenCalledWith('BIS Portal settings saved');
  });

  test('a failed recovery toasts the error and re-enables the buttons', async () => {
    post.mockRejectedValue(new Error('Portal login failed'));
    await renderOpen();
    await act(async () => { buttonByText('Recover weights').click(); });
    await settle();
    expect(toast.error).toHaveBeenCalledWith('Portal login failed');
    expect(buttonByText('Recover weights').disabled).toBe(false);
  });
});
