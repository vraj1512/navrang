/**
 * An invoice row must still show a photo when its first reference is stale.
 *
 * Live case: NJ/1/INV/0132 (CHAIN, tag 14673) stored a photo object that had
 * already been deleted from storage, so the bill rendered a broken image and
 * looked like it had no photo at all. Its second photo was fine.
 */
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import InvoiceItemPhoto from './InvoiceItemPhoto';

global.IS_REACT_ACT_ENVIRONMENT = true;

const DEAD = '/api/images/dead.jpg';
const ALIVE = '/api/images/alive.jpg';

async function render(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return { container, root };
}

async function failCurrentImage(container) {
  const img = container.querySelector('img');
  await act(async () => {
    img.dispatchEvent(new Event('error'));
  });
  return container.querySelector('img');
}

test('a broken first photo falls through to the next one', async () => {
  const { container, root } = await render(
    <InvoiceItemPhoto item={{ item_image: DEAD, item_images: [DEAD, ALIVE] }} alt="CHAIN" />
  );

  expect(container.querySelector('img').getAttribute('src')).toContain(DEAD);

  const next = await failCurrentImage(container);
  expect(next.getAttribute('src')).toContain(ALIVE);

  await act(async () => root.unmount());
});

test('the fallback placeholder shows once every photo has failed', async () => {
  const { container, root } = await render(
    <InvoiceItemPhoto
      item={{ item_image: DEAD, item_images: [DEAD] }}
      alt="CHAIN"
      fallback={<span data-testid="placeholder">no photo</span>}
    />
  );

  await failCurrentImage(container);

  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('[data-testid="placeholder"]')).not.toBeNull();

  await act(async () => root.unmount());
});

test('a bill with no photos renders the placeholder immediately', async () => {
  const { container, root } = await render(
    <InvoiceItemPhoto item={{}} alt="RING" fallback={<span data-testid="placeholder">no photo</span>} />
  );

  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('[data-testid="placeholder"]')).not.toBeNull();

  await act(async () => root.unmount());
});

test('each reference is only tried once, even if it repeats', async () => {
  const { container, root } = await render(
    <InvoiceItemPhoto item={{ item_image: ALIVE, item_images: [ALIVE] }} alt="RING" />
  );

  expect(container.querySelectorAll('img')).toHaveLength(1);
  const first = await failCurrentImage(container);
  expect(first).toBeNull();

  await act(async () => root.unmount());
});