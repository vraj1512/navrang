vi.mock('../utils/api', () => ({
  get: vi.fn(),
  post: vi.fn(),
  getApiErrorMessage: (_error, fallback) => fallback,
  getApiBase: () => 'http://test.invalid/api',
}));
// Side-effect import registers the <altcha-widget> custom element. jsdom does
// not need the real PoW widget: tests fire its DOM events on the plain element.
vi.mock('altcha', () => ({}));
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
// The shadcn ui primitives import '@/lib/utils', an alias jest does not
// resolve (webpack-only). Stub them with plain elements: this suite tests
// Turnstile gating, not styling.
vi.mock('../components/ui/card', async () => {
  const React = await vi.importActual('react');
  return { Card: ({ children, ...props }) => React.createElement('div', props, children) };
});
vi.mock('../components/ui/button', async () => {
  const React = await vi.importActual('react');
  return { Button: ({ children, ...props }) => React.createElement('button', props, children) };
});
vi.mock('../components/ui/input', async () => {
  const React = await vi.importActual('react');
  return { Input: (props) => React.createElement('input', props) };
});
vi.mock('../components/ui/label', async () => {
  const React = await vi.importActual('react');
  return { Label: ({ children, ...props }) => React.createElement('label', props, children) };
});
vi.mock('../components/ui/badge', async () => {
  const React = await vi.importActual('react');
  return { Badge: ({ children, ...props }) => React.createElement('span', props, children) };
});

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../utils/api';
import { toast } from 'sonner';
import TrackOrder from './TrackOrder';

global.IS_REACT_ACT_ENVIRONMENT = true;

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

let container, root;
let turnstileMock;

beforeEach(() => {
  vi.clearAllMocks();
  delete window.turnstile;
  document.querySelectorAll(`script[src="${TURNSTILE_SRC}"]`).forEach((s) => s.remove());

  // Fake Turnstile global: capture render options so tests can fire the
  // success callback the real widget would fire after a solved challenge.
  turnstileMock = {
    render: vi.fn((el, options) => {
      turnstileMock.lastOptions = options;
      return 'widget-1';
    }),
    reset: vi.fn(),
    remove: vi.fn(),
    lastOptions: null,
  };

  get.mockImplementation((url) => {
    if (url === '/customer-portal/status-info') {
      return Promise.resolve({ data: { statuses: [] } });
    }
    if (url === '/customer-portal/config') {
      return Promise.resolve({ data: { turnstile_site_key: null, altcha_enabled: false } });
    }
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  post.mockImplementation((url) => {
    if (url === '/customer-portal/track') {
      return Promise.resolve({ data: { success: true, access_token: 'tok-1' } });
    }
    if (url === '/customer-portal/order') {
      return Promise.resolve({ data: { success: true, order: { order_number: 'NJ-2026-0001', status: 'booked', items: [], payments: [], changes: [] } } });
    }
    return Promise.reject(new Error(`unexpected POST ${url}`));
  });

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete window.turnstile;
  document.querySelectorAll(`script[src="${TURNSTILE_SRC}"]`).forEach((s) => s.remove());
});

function setInput(selector, value) {
  const input = container.querySelector(selector);
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setValue.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function trackButton() {
  return Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Track Order'));
}

async function fillForm() {
  await act(async () => {
    setInput('#orderNumber', 'NJ-2026-0001');
    setInput('#phone', '9876543210');
  });
}

async function loadTurnstileScript() {
  const script = document.querySelector(`script[src="${TURNSTILE_SRC}"]`);
  expect(script).not.toBeNull();
  window.turnstile = turnstileMock;
  await act(async () => {
    script.dispatchEvent(new Event('load'));
  });
}

test('null site key: no widget, no script, track payload unchanged', async () => {
  await act(async () => root.render(<TrackOrder />));

  expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();
  expect(document.querySelector(`script[src="${TURNSTILE_SRC}"]`)).toBeNull();

  await fillForm();
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(post).toHaveBeenCalledWith('/customer-portal/track', {
    order_number: 'NJ-2026-0001',
    customer_phone: '9876543210',
  });
});

test('non-null site key: lazily loads script and renders widget with the key', async () => {
  get.mockImplementation((url) => {
    if (url === '/customer-portal/config') {
      return Promise.resolve({ data: { turnstile_site_key: 'site-key-123' } });
    }
    return Promise.resolve({ data: { statuses: [] } });
  });

  await act(async () => root.render(<TrackOrder />));

  expect(container.querySelector('[data-testid="turnstile-widget"]')).not.toBeNull();
  await loadTurnstileScript();

  expect(turnstileMock.render).toHaveBeenCalledTimes(1);
  expect(turnstileMock.lastOptions.sitekey).toBe('site-key-123');
});

test('enabled widget blocks tracking until solved, then sends turnstile_token', async () => {
  get.mockImplementation((url) => {
    if (url === '/customer-portal/config') {
      return Promise.resolve({ data: { turnstile_site_key: 'site-key-123' } });
    }
    return Promise.resolve({ data: { statuses: [] } });
  });

  await act(async () => root.render(<TrackOrder />));
  await loadTurnstileScript();
  await fillForm();

  // Not solved yet: no request goes out.
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).not.toHaveBeenCalledWith('/customer-portal/track', expect.anything());
  expect(toast.error).toHaveBeenCalledWith('Please complete the security check first');

  // Widget solved: token flows into the track payload.
  await act(async () => {
    turnstileMock.lastOptions.callback('cf-token-abc');
  });
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(post).toHaveBeenCalledWith('/customer-portal/track', {
    order_number: 'NJ-2026-0001',
    customer_phone: '9876543210',
    turnstile_token: 'cf-token-abc',
  });
  // Single-use token: widget reset after the attempt.
  expect(turnstileMock.reset).toHaveBeenCalledWith('widget-1');
});

test('config fetch failure keeps widget off and tracking working', async () => {
  get.mockImplementation((url) => {
    if (url === '/customer-portal/config') {
      return Promise.reject(new Error('offline'));
    }
    return Promise.resolve({ data: { statuses: [] } });
  });

  await act(async () => root.render(<TrackOrder />));
  expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();

  await fillForm();
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).toHaveBeenCalledWith('/customer-portal/track', {
    order_number: 'NJ-2026-0001',
    customer_phone: '9876543210',
  });
});

// ---------- ALTCHA (self-hosted proof-of-work, preferred over Turnstile) ----------

function mockAltchaConfig(overrides = {}) {
  get.mockImplementation((url) => {
    if (url === '/customer-portal/config') {
      return Promise.resolve({
        data: { turnstile_site_key: null, altcha_enabled: true, ...overrides },
      });
    }
    return Promise.resolve({ data: { statuses: [] } });
  });
}

function altchaWidget() {
  return container.querySelector('[data-testid="altcha-widget"]');
}

test('altcha enabled: renders widget pointed at the challenge endpoint', async () => {
  mockAltchaConfig();
  await act(async () => root.render(<TrackOrder />));

  const widget = altchaWidget();
  expect(widget).not.toBeNull();
  expect(widget.getAttribute('challenge')).toBe(
    'http://test.invalid/api/customer-portal/altcha/challenge'
  );
  // No Turnstile script or widget when ALTCHA is on.
  expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();
  expect(document.querySelector(`script[src="${TURNSTILE_SRC}"]`)).toBeNull();
});

test('altcha enabled: blocks tracking until verified, sends payload, resets after', async () => {
  mockAltchaConfig();
  await act(async () => root.render(<TrackOrder />));
  await fillForm();

  const widget = altchaWidget();
  widget.reset = vi.fn();

  // Not solved yet: no request goes out.
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).not.toHaveBeenCalledWith('/customer-portal/track', expect.anything());
  expect(toast.error).toHaveBeenCalledWith('Please complete the security check first');

  // Widget solved: payload flows into the track request.
  await act(async () => {
    widget.dispatchEvent(new CustomEvent('verified', {
      detail: { payload: 'altcha-payload-abc' },
    }));
  });
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  expect(post).toHaveBeenCalledWith('/customer-portal/track', {
    order_number: 'NJ-2026-0001',
    customer_phone: '9876543210',
    altcha_payload: 'altcha-payload-abc',
  });
  // Single-use challenge: widget reset after the attempt.
  expect(widget.reset).toHaveBeenCalledTimes(1);

  // After reset the stale payload must not be reusable.
  post.mockClear();
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).not.toHaveBeenCalledWith('/customer-portal/track', expect.anything());
});

test('altcha takes precedence over a configured turnstile site key', async () => {
  mockAltchaConfig({ turnstile_site_key: 'site-key-123' });
  await act(async () => root.render(<TrackOrder />));
  await fillForm();

  expect(altchaWidget()).not.toBeNull();
  expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();

  const widget = altchaWidget();
  await act(async () => {
    widget.dispatchEvent(new CustomEvent('verified', {
      detail: { payload: 'altcha-payload-abc' },
    }));
  });
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  const body = post.mock.calls.find(([url]) => url === '/customer-portal/track')[1];
  expect(body.altcha_payload).toBe('altcha-payload-abc');
  expect(body.turnstile_token).toBeUndefined();
});

test('altcha statechange to non-verified clears the captured payload', async () => {
  mockAltchaConfig();
  await act(async () => root.render(<TrackOrder />));
  await fillForm();

  const widget = altchaWidget();
  await act(async () => {
    widget.dispatchEvent(new CustomEvent('verified', {
      detail: { payload: 'altcha-payload-abc' },
    }));
    widget.dispatchEvent(new CustomEvent('statechange', {
      detail: { state: 'error' },
    }));
  });
  await act(async () => {
    trackButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(post).not.toHaveBeenCalledWith('/customer-portal/track', expect.anything());
});