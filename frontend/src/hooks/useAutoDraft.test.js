import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import useAutoDraft from './useAutoDraft';

jest.mock('../utils/api', () => ({ getApiFirmId: () => 'NJ' }));
jest.mock('sonner', () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn() }),
}));

function Harness({ value, onRestore, controlsRef, serialize, restoreMode = 'auto' }) {
  const controls = useAutoDraft(
    'stock_batch_import_RING714',
    'staff-1',
    { value },
    onRestore,
    {
      restoreMode,
      saveOnChange: true,
      changeDelayMs: 350,
      intervalMs: 5000,
      serialize,
    },
  );
  controlsRef.current = controls;
  return <span data-status={controls.restoreStatus}>{typeof value === 'string' ? value : value?.item}</span>;
}

describe('useAutoDraft', () => {
  const storageKey = 'draft_staff-1_NJ_stock_batch_import_RING714';
  let container;
  let root;
  let controlsRef;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    controlsRef = { current: null };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test('automatically restores the current user and import item draft', async () => {
    const onRestore = jest.fn();
    localStorage.setItem(storageKey, JSON.stringify({
      state: { value: 'restored photo URL' },
      savedAt: new Date().toISOString(),
    }));

    await act(async () => {
      root.render(<Harness value="blank" onRestore={onRestore} controlsRef={controlsRef} />);
    });

    expect(onRestore).toHaveBeenCalledWith({ value: 'restored photo URL' });
    expect(container.querySelector('span').dataset.status).toBe('restored');
  });

  test('saves a changed form without waiting for the normal interval', async () => {
    const onRestore = jest.fn();

    await act(async () => {
      root.render(<Harness value="first" onRestore={onRestore} controlsRef={controlsRef} />);
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });

    expect(JSON.parse(localStorage.getItem(storageKey)).state).toEqual({ value: 'first' });

    await act(async () => {
      root.render(<Harness value="updated" onRestore={onRestore} controlsRef={controlsRef} />);
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });

    expect(JSON.parse(localStorage.getItem(storageKey)).state).toEqual({ value: 'updated' });
  });

  test('waits for an explicit decision without overwriting an available draft', async () => {
    const onRestore = jest.fn();
    const savedDraft = {
      state: { value: 'saved batch' },
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(storageKey, JSON.stringify(savedDraft));

    await act(async () => {
      root.render(
        <Harness
          value="new blank batch"
          onRestore={onRestore}
          controlsRef={controlsRef}
          restoreMode="manual"
        />,
      );
    });
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });

    expect(onRestore).not.toHaveBeenCalled();
    expect(container.querySelector('span').dataset.status).toBe('available');
    expect(JSON.parse(localStorage.getItem(storageKey))).toEqual(savedDraft);

    act(() => controlsRef.current.restoreAvailableDraft());

    expect(onRestore).toHaveBeenCalledWith({ value: 'saved batch' });
    expect(container.querySelector('span').dataset.status).toBe('restored');
  });

  test('discards an available manual draft and allows a fresh draft to save', async () => {
    localStorage.setItem(storageKey, JSON.stringify({
      state: { value: 'old batch' },
      savedAt: new Date().toISOString(),
    }));

    await act(async () => {
      root.render(
        <Harness
          value="fresh batch"
          onRestore={jest.fn()}
          controlsRef={controlsRef}
          restoreMode="manual"
        />,
      );
    });

    act(() => controlsRef.current.discardAvailableDraft());
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(container.querySelector('span').dataset.status).toBe('discarded');

    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(JSON.parse(localStorage.getItem(storageKey)).state).toEqual({ value: 'fresh batch' });
  });

  test('does not recreate a successfully cleared draft during unmount', async () => {
    await act(async () => {
      root.render(<Harness value="saved stock" onRestore={jest.fn()} controlsRef={controlsRef} />);
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(localStorage.getItem(storageKey)).not.toBeNull();

    act(() => controlsRef.current.clearDraft({ suspend: true }));
    act(() => root.unmount());
    root = createRoot(container);

    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  test('persists only the state projected by the caller', async () => {
    await act(async () => {
      root.render(
        <Harness
          value={{ item: 'Ring', customer: { aadhar: '123456789012' }, payment: { reference: 'secret' } }}
          onRestore={jest.fn()}
          controlsRef={controlsRef}
          serialize={(state) => ({ item: state.value.item })}
        />,
      );
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });

    expect(JSON.parse(localStorage.getItem(storageKey)).state).toEqual({ item: 'Ring' });
  });
});
