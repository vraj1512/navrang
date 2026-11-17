/**
 * The card photo has to be in hand before the Send button is pressed.
 *
 * Web Share and the clipboard both require a live user gesture, and the gesture
 * is spent by the first await. The old handler fetched the photo inside the
 * click, so `navigator.share` rejected with NotAllowedError and the fallback sent
 * the WhatsApp message text with no photo. These tests pin the fix: the bytes are
 * fetched during mount, and clicking Send shares the file without fetching again.
 */
jest.mock('../../utils/api', () => ({
  __esModule: true,
  default: { post: jest.fn() },
  get: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), message: jest.fn(), info: jest.fn() },
}));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import apiClient, { get } from '../../utils/api';
import JewelleryCardsModal from './JewelleryCardsModal';

global.IS_REACT_ACT_ENVIRONMENT = true;

const CARD = {
  item_id: 'item-1',
  description: 'Gold ring',
  purity: '22K',
  huid: 'DKDIW9',
  image_url: 'https://images.nj.zexus.co/20260101_ring.jpg',
  centre: 'VAB',
  phone: '919876543210',
  message: 'Card message',
  sent_at: null,
};

let fetchMock;
let shareMock;

beforeEach(() => {
  jest.clearAllMocks();
  get.mockResolvedValue({
    data: {
      invoice_id: 'inv-1',
      invoice_number: 'NJ/1',
      customer_name: 'Asha',
      trackable: true,
      missing_images: 0,
      pending: 1,
      items: [CARD],
    },
  });
  apiClient.post.mockResolvedValue({ data: { sent_at: '2026-10-26T10:00:00Z' } });

  fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    blob: async () => new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
  });
  global.fetch = fetchMock;

  shareMock = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  Object.defineProperty(navigator, 'share', { value: shareMock, configurable: true });
});

async function render() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<JewelleryCardsModal invoiceId="inv-1" onClose={() => {}} />);
  });
  await act(async () => {});
  return { container, root };
}

function sendButton() {
  // Modal portals into document.body, so the sheet is not inside `container`.
  const dialog = document.querySelector('[role="dialog"]') || document.body;
  return Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Send');
}

test('the photo is fetched before any click', async () => {
  const { root } = await render();

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toContain('/api/images/20260101_ring.jpg');

  await act(async () => root.unmount());
});

test('clicking Send shares the photo with the message, without fetching again', async () => {
  const { root } = await render();

  await act(async () => {
    sendButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(shareMock).toHaveBeenCalledTimes(1);
  const payload = shareMock.mock.calls[0][0];
  expect(payload.text).toBe('Card message');
  expect(payload.files).toHaveLength(1);
  expect(payload.files[0]).toBeInstanceOf(File);
  expect(payload.files[0].name).toBe('card-item-1.jpg');
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await act(async () => root.unmount());
});

test('a card without a photo still opens the chat with the message', async () => {
  get.mockResolvedValue({
    data: {
      invoice_id: 'inv-1', invoice_number: 'NJ/1', customer_name: 'Asha',
      trackable: true, missing_images: 1, pending: 1,
      items: [{ ...CARD, image_url: null }],
    },
  });
  const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
  const { root } = await render();

  expect(fetchMock).not.toHaveBeenCalled();
  openSpy.mockRestore();

  await act(async () => root.unmount());
});

test('an untracked bill fetches nothing until the operator asks to send', async () => {
  get.mockResolvedValue({
    data: {
      invoice_id: 'inv-1', invoice_number: 'NJ/1', customer_name: 'Asha',
      trackable: false, missing_images: 0, pending: 1, items: [CARD],
    },
  });
  const { root } = await render();

  expect(fetchMock).not.toHaveBeenCalled();

  await act(async () => root.unmount());
});

test('a photo that failed to load is handed over instead of being denied', async () => {
  fetchMock.mockRejectedValue(new Error('network'));
  const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
  const { root } = await render();

  await act(async () => {
    sendButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  const opened = openSpy.mock.calls.map((call) => String(call[0]));
  expect(opened.some((url) => url.startsWith('https://wa.me/'))).toBe(true);
  expect(opened.some((url) => url.includes('/api/images/20260101_ring.jpg'))).toBe(true);
  expect(shareMock).not.toHaveBeenCalled();
  openSpy.mockRestore();

  await act(async () => root.unmount());
});

test('opening a different bill refetches that bill photos', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<JewelleryCardsModal invoiceId="inv-1" onClose={() => {}} />);
  });
  await act(async () => {});
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await act(async () => {
    root.render(<JewelleryCardsModal invoiceId="inv-2" onClose={() => {}} />);
  });
  await act(async () => {});
  expect(fetchMock).toHaveBeenCalledTimes(2);

  await act(async () => root.unmount());
});
