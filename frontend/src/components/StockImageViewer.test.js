import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import StockImageViewer from './StockImageViewer';

describe('StockImageViewer', () => {
  let container;
  let root;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.style.overflow = '';
  });

  test('moves through every image with controls and keyboard arrows', async () => {
    await act(async () => {
      root.render(
        <StockImageViewer
          images={['front.jpg', 'side.jpg', 'detail.jpg']}
          title="Ring"
          onClose={jest.fn()}
        />,
      );
    });

    expect(container.textContent).toContain('1 / 3');
    expect(container.querySelector('img[alt="Ring photo 1"]').getAttribute('src')).toBe('front.jpg');
    expect(container.querySelector('button[aria-label="Zoom in"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Download image"]')).not.toBeNull();

    await act(async () => {
      container.querySelector('button[aria-label="Zoom in"]').click();
      container.querySelector('button[aria-label="Rotate image"]').click();
    });
    expect(container.textContent).toContain('125%');
    expect(container.querySelector('img[alt="Ring photo 1"]').style.transform).toContain('rotate(90deg)');

    await act(async () => {
      container.querySelector('button[aria-label="Next image"]').click();
    });
    expect(container.textContent).toContain('2 / 3');
    expect(container.querySelector('img[alt="Ring photo 2"]').getAttribute('src')).toBe('side.jpg');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });
    expect(container.textContent).toContain('3 / 3');
    expect(container.querySelector('img[alt="Ring photo 3"]').getAttribute('src')).toBe('detail.jpg');
  });
});
