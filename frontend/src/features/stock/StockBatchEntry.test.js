import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import StockBatchEntry from './StockBatchEntry';
import useAutoDraft from '../../hooks/useAutoDraft';
import { get } from '../../utils/api';

const mockNavigate = jest.fn();
const mockRestoreDraft = jest.fn();
const mockDiscardDraft = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ search: '?mode=batch', state: null }),
}), { virtual: true });
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() },
}));
jest.mock('../../components/AppLayout', () => ({ children }) => <div>{children}</div>);
jest.mock('../../components/ConfirmDialog', () => ({ open, onConfirm, confirmText }) => open ? (
  <div role="alertdialog"><button type="button" onClick={onConfirm}>{confirmText}</button></div>
) : null);
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', role: 'admin' } }),
}));
jest.mock('../../hooks/useAutoDraft');
jest.mock('../../utils/api', () => ({
  del: jest.fn(() => Promise.resolve()),
  get: jest.fn((url) => Promise.resolve(url === '/stock/batch/next'
    ? { batch_id: 'NJ-260817-01' }
    : { items: [] })),
  getApiErrorMessage: jest.fn((_, fallback) => fallback),
  post: jest.fn(),
  put: jest.fn(),
}));
jest.mock('./StockImageField', () => () => <div data-testid="stock-image-field" />);
jest.mock('./PiecesHuidSection', () => () => <div data-testid="pieces-huid-section" />);
jest.mock('./HallmarkStatusSection', () => () => <div data-testid="hallmark-status-section" />);
jest.mock('./useHuidCategories', () => () => ({
  categories: [], loading: false, error: '', rememberCategories: jest.fn(),
}));

function draftControls(status = 'empty') {
  return {
    clearDraft: jest.fn(),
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
