import {
  acknowledgePwaBoot,
  clearPwaStaticCaches,
  ensurePwaServiceWorkerRegistration,
  evaluatePwaBootSafety,
  resetPwaRecovery,
} from './pwaRuntimeSafety';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

describe('Safari PWA boot-loop safety', () => {
  test('does nothing outside standalone mode', () => {
    expect(evaluatePwaBootSafety({ storage: memoryStorage(), now: 1000, isStandalone: false }))
      .toEqual({ action: 'normal', failures: 0 });
  });

  test('recovers after three consecutive incomplete boots', () => {
    const storage = memoryStorage();
    const run = (now) => evaluatePwaBootSafety({ storage, now, isStandalone: true });

    expect(run(1000)).toEqual({ action: 'normal', failures: 0 });
    expect(run(2000)).toEqual({ action: 'normal', failures: 1 });
    expect(run(3000)).toEqual({ action: 'normal', failures: 2 });
    expect(run(4000)).toEqual({ action: 'recover', failures: 3 });
  });

  test('blocks React mounting when incomplete boots continue after recovery', () => {
    const storage = memoryStorage();
    const run = (now) => evaluatePwaBootSafety({ storage, now, isStandalone: true });

    [1000, 2000, 3000].forEach(run);
    expect(run(4000).action).toBe('recover');
    expect(run(4500).action).toBe('normal');
    expect(run(5000).action).toBe('normal');
    expect(run(5500)).toEqual({ action: 'block', failures: 3 });
  });

  test('healthy acknowledged boots never accumulate failures', () => {
    const storage = memoryStorage();
    for (const now of [1000, 2000, 3000, 4000, 5000]) {
      expect(evaluatePwaBootSafety({ storage, now, isStandalone: true }))
        .toEqual({ action: 'normal', failures: 0 });
      acknowledgePwaBoot(storage);
    }
  });

  test('stale incomplete boot and blocked storage fail open', () => {
    const storage = memoryStorage();
    evaluatePwaBootSafety({ storage, now: 1000, isStandalone: true });
    expect(evaluatePwaBootSafety({ storage, now: 40_000, isStandalone: true }))
      .toEqual({ action: 'normal', failures: 0 });

    const blocked = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(evaluatePwaBootSafety({ storage: blocked, now: 50_000, isStandalone: true }))
      .toEqual({ action: 'normal', failures: 0 });
  });

  test('readable but unwritable storage cannot force recovery or blocking', () => {
    const recoverState = JSON.stringify({ inProgress: true, startedAt: 1000, failures: 2 });
    const blockState = JSON.stringify({ inProgress: true, startedAt: 1000, failures: 2, recoveryAt: 900 });
    const storage = (value) => ({
      getItem: () => value,
      setItem: () => { throw new Error('quota'); },
    });

    expect(evaluatePwaBootSafety({ storage: storage(recoverState), now: 2000, isStandalone: true }))
      .toEqual({ action: 'normal', failures: 0 });
    expect(evaluatePwaBootSafety({ storage: storage(blockState), now: 2000, isStandalone: true }))
      .toEqual({ action: 'normal', failures: 0 });
  });

  test('cache recovery deletes only Navrang static caches', async () => {
    const originalCaches = window.caches;
    const deleteCache = jest.fn().mockResolvedValue(true);
    window.caches = {
      keys: jest.fn().mockResolvedValue(['navrang-static-v1', 'other-app-cache']),
      delete: deleteCache,
    };

    await clearPwaStaticCaches();
    expect(deleteCache).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('navrang-static-v1');
    window.caches = originalCaches;
  });

  test('registers the service worker even when window load already fired', () => {
    const register = jest.fn().mockResolvedValue({});
    expect(ensurePwaServiceWorkerRegistration({
      serviceWorker: { register },
      windowObject: { addEventListener: jest.fn() },
      documentObject: { readyState: 'complete' },
    })).toBe('immediate');
    expect(register).toHaveBeenCalledWith('/service-worker.js');
  });

  test('defers service-worker registration once when page is still loading', () => {
    const register = jest.fn().mockResolvedValue({});
    const addEventListener = jest.fn();
    expect(ensurePwaServiceWorkerRegistration({
      serviceWorker: { register },
      windowObject: { addEventListener },
      documentObject: { readyState: 'loading' },
    })).toBe('deferred');
    expect(addEventListener).toHaveBeenCalledWith('load', expect.any(Function), { once: true });
    expect(register).not.toHaveBeenCalled();
  });

  test('manual retry removes recovery state', () => {
    const storage = memoryStorage();
    evaluatePwaBootSafety({ storage, now: 1000, isStandalone: true });
    resetPwaRecovery(storage);
    expect(evaluatePwaBootSafety({ storage, now: 1100, isStandalone: true }))
      .toEqual({ action: 'normal', failures: 0 });
  });
});
