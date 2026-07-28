import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import ResponsiveFormSheet from './ResponsiveFormSheet';


class VisualViewportMock extends EventTarget {
  constructor({ width, height, offsetTop = 0, offsetLeft = 0 }) {
    super();
    this.width = width;
    this.height = height;
    this.offsetTop = offsetTop;
    this.offsetLeft = offsetLeft;
  }

  resize(next) {
    Object.assign(this, next);
    this.dispatchEvent(new Event('resize'));
  }
}


describe('ResponsiveFormSheet', () => {
  let container;
  let root;
  let originalVisualViewport;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    originalVisualViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    if (originalVisualViewport) {
      Object.defineProperty(window, 'visualViewport', originalVisualViewport);
    } else {
      delete window.visualViewport;
    }
  });

  test('keeps the sheet inside the live visual viewport when the PWA keyboard opens', async () => {
    const viewport = new VisualViewportMock({ width: 390, height: 800 });
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: viewport,
    });

    await act(async () => {
      root.render(
        <ResponsiveFormSheet
          title="Share customer gallery"
          onClose={jest.fn()}
          footer={<button type="button">Create secure link</button>}
        >
          <input aria-label="Recipient name" />
        </ResponsiveFormSheet>,
      );
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.style.width).toBe('390px');
    expect(dialog.style.height).toBe('800px');

    await act(async () => {
      viewport.resize({ height: 480, offsetTop: 12 });
    });

    expect(dialog.style.height).toBe('480px');
    expect(dialog.style.top).toBe('12px');
    expect(dialog.textContent).toContain('Create secure link');
  });
});
