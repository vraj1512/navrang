/**
 * A browser push subscription is bound to the VAPID key it was created with.
 * After the server key is rotated, an existing subscription can never be
 * delivered to, so the client must drop it and subscribe again under the
 * current key instead of re-posting the stale one.
 */
function keyBytes(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

describe('ensurePushSubscription across a VAPID key rotation', () => {
  const SERVER_KEY = 'BOr7xkq6bW1nZmFrZXNlcnZlcmtleS1mb3ItdGVzdHMtMDAwMDAwMDAwMDA';
  let apiGet;
  let apiPost;
  let subscribe;
  let mod;

  function install({ existingKey, subscription }) {
    subscribe = vi.fn().mockResolvedValue({
      endpoint: 'https://push.example/new',
      toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'p', auth: 'a' } }),
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn() },
    });
    const existing = subscription
      ? {
          ...subscription,
          options: { applicationServerKey: existingKey ? keyBytes(existingKey).buffer : null },
        }
      : null;
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: () => Promise.resolve(existing),
            subscribe,
          },
        }),
        register: vi.fn(),
      },
    });
  }

  beforeEach(() => {
    vi.resetModules();
    apiGet = vi.fn().mockResolvedValue({ data: { public_key: SERVER_KEY } });
    apiPost = vi.fn().mockResolvedValue({});
    vi.doMock('./api', () => ({ __esModule: true, default: { get: apiGet, post: apiPost } }));
  });

  afterEach(() => {
    delete window.PushManager;
    delete window.Notification;
  });

  test('drops a subscription created under an old server key and subscribes again', async () => {
    const oldSub = {
      endpoint: 'https://push.example/old',
      unsubscribe: vi.fn().mockResolvedValue(true),
      toJSON: () => ({ keys: {} }),
    };
    install({ existingKey: 'BOldOldOldOldOldOldOldOldOldOldOldOldOldOldOldOldOldOldOld', subscription: oldSub });
    mod = await import('./push');

    await expect(mod.ensurePushSubscription()).resolves.toBe(true);
    expect(oldSub.unsubscribe).toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledWith('/push/unsubscribe', { endpoint: 'https://push.example/old' });
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith('/push/subscribe', {
      endpoint: 'https://push.example/new',
      keys: { p256dh: 'p', auth: 'a' },
    });
  });

  test('keeps a subscription that already matches the server key', async () => {
    const sameSub = {
      endpoint: 'https://push.example/new',
      unsubscribe: vi.fn().mockResolvedValue(true),
      toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
    };
    install({ existingKey: SERVER_KEY, subscription: sameSub });
    mod = await import('./push');

    await expect(mod.ensurePushSubscription()).resolves.toBe(true);
    expect(sameSub.unsubscribe).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledWith('/push/subscribe', {
      endpoint: 'https://push.example/new',
      keys: { p256dh: 'p', auth: 'a' },
    });
  });
});
