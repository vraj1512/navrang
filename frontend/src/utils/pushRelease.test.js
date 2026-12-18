/**
 * releasePushSubscription runs inside logout. If it can hang, the user cannot
 * log out, so the timeout guard is the part that must never regress.
 */
describe('releasePushSubscription', () => {
  let apiPost;
  let mod;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    apiPost = vi.fn().mockResolvedValue({});
    vi.doMock('./api', () => ({ __esModule: true, default: { post: apiPost, get: vi.fn() } }));
    global.window = global.window || {};
    window.PushManager = function PushManager() {};
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete window.PushManager;
  });

  test('gives up instead of hanging when no service worker is active', async () => {
    const unsubscribe = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        // Never settles: exactly what serviceWorker.ready does with no registration.
        ready: new Promise(() => {}),
        register: vi.fn(),
      },
    });
    Object.defineProperty(window, 'Notification', { configurable: true, value: {} });

    mod = await import('./push');
    const promise = mod.releasePushSubscription();
    vi.advanceTimersByTime(3001);
    await expect(promise).resolves.toBe(false);
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  test('unsubscribes the device and tells the backend', async () => {
    const sub = { endpoint: 'https://push.example/abc', unsubscribe: vi.fn().mockResolvedValue(true) };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(sub) } }),
      },
    });
    Object.defineProperty(window, 'Notification', { configurable: true, value: {} });

    mod = await import('./push');
    await expect(mod.releasePushSubscription()).resolves.toBe(true);
    expect(apiPost).toHaveBeenCalledWith('/push/unsubscribe', { endpoint: 'https://push.example/abc' });
    expect(sub.unsubscribe).toHaveBeenCalled();
  });
});
