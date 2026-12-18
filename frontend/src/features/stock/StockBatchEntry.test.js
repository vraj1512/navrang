import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import StockBatchEntry from './StockBatchEntry';
import useAutoDraft from '../../hooks/useAutoDraft';
import { get } from '../../utils/api';

const mockNavigate = vi.fn();
const mockRestoreDraft = vi.fn();
const mockDiscardDraft = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ search: '?mode=batch', state: null }),
}), { virtual: true });
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() },
}));
vi.mock('../../components/AppLayout', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../components/ConfirmDialog', () => ({ default: ({ open, onConfirm, confirmText }) => open ? (
  <div role="alertdialog"><button type="button" onClick={onConfirm}>{confirmText}</button></div>
) : null }));
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', role: 'admin' } }),
}));
vi.mock('../../hooks/useAutoDraft');
vi.mock('../../utils/api', () => ({
  del: vi.fn(() => Promise.resolve()),
  get: vi.fn((url) => Promise.resolve(url === '/stock/batch/next'
    ? { batch_id: 'NJ-260817-01' }
    : { items: [] })),
  getApiErrorMessage: vi.fn((_, fallback) => fallback),
  post: vi.fn(),
  put: vi.fn(),
}));
vi.mock('./StockImageField', () => ({ default: () => <div data-testid="stock-image-field" /> }));
vi.mock('./PiecesHuidSection', () => ({ default: () => <div data-testid="pieces-huid-section" /> }));
vi.mock('./HallmarkStatusSection', () => ({ default: () => <div data-testid="hallmark-status-section" /> }));
vi.mock('./useHuidCategories', () => ({ default: () => ({
  categories: [], loading: false, error: '', rememberCategories: vi.fn(),
}) }));

function draftControls(status = 'empty') {
  return {
    clearDraft: vi.fn(),
    restoreStatus: status,
    restoreAvailableDraft: mockRestoreDraft,
    discardAvailableDraft: mockDiscardDraft,
  };
}

describe('StockBatchEntry controls', () => {
  let container;
  let root;
  let originalCrypto;
  let uuidCounter;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalCrypto = globalThis.crypto;
    uuidCounter = 0;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, '0')}` },
    });
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: originalCrypto });
  });

  beforeEach(() => {
    mockNavigate.mockReset();
    mockRestoreDraft.mockReset();
    mockDiscardDraft.mockReset();
    useAutoDraft.mockReturnValue(draftControls());
    get.mockImplementation((url) => Promise.resolve(url === '/stock/batch/next'
      ? { batch_id: 'NJ-260817-01' }
      : { items: [] }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.querySelectorAll('[role="alertdialog"]').forEach((dialog) => dialog.remove());
    container.remove();
  });

  test('adds and deletes an unsaved item from the batch', async () => {
    await act(async () => {
      root.render(<StockBatchEntry />);
    });

    const addButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent.includes('Add another item'));
    act(() => addButton.click());
    expect(container.querySelectorAll('[aria-label^="Edit item "]')).toHaveLength(2);

    act(() => container.querySelector('[aria-label="Delete item 2"]').click());
    const confirmButton = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button.textContent === 'Delete item');
    act(() => confirmButton.click());

    expect(container.querySelectorAll('[aria-label^="Edit item "]')).toHaveLength(1);
  });

  test('requires an explicit choice when a saved draft is available', async () => {
    useAutoDraft.mockReturnValue(draftControls('available'));
    await act(async () => {
      root.render(<StockBatchEntry />);
    });

    expect(container.querySelector('[aria-labelledby="batch-draft-title"]')).not.toBeNull();
    const startCleanButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent.includes('Start without draft'));
    act(() => startCleanButton.click());
    expect(mockDiscardDraft).toHaveBeenCalledTimes(1);

    const restoreButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent.includes('Restore draft'));
    act(() => restoreButton.click());
    expect(mockRestoreDraft).toHaveBeenCalledTimes(1);
  });
});
