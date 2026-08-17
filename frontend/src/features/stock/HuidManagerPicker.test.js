import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get, getApiErrorMessage } from '../../utils/api';
import HuidManagerPicker from './HuidManagerPicker';

jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => (
    typeof error?.response?.data?.detail === 'string'
      ? error.response.data.detail
      : fallback
  )),
}));

describe('HuidManagerPicker', () => {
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
    get.mockReset();
    getApiErrorMessage.mockImplementation((error, fallback) => (
      typeof error?.response?.data?.detail === 'string'
        ? error.response.data.detail
        : fallback
    ));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove());
  });

  test('renders complete server groups while keeping individual HUID selection', async () => {
    const onSelect = jest.fn();
    get.mockResolvedValue({
      data: {
        groups: [{
          key: '["ring","916","VAB"]',
          category: 'Ring',
          purity: '916',
          centre: 'VAB',
          count: 2,
          min_weight: 2.04,
          max_weight: 8,
          oldest_issue_date: '2025-05-29',
          newest_issue_date: '2026-02-26',
          entries: [
            { id: 'one', huid: 'AB12CD', purity: '916', weight_grams: 2.04, issue_date: '2025-05-29' },
            { id: 'two', huid: 'EF34GH', purity: '916', weight_grams: 8, issue_date: '2026-02-26' },
          ],
        }],
        total: 2,
        total_groups: 1,
        total_pages: 1,
      },
    });

    await act(async () => {
      root.render(
        <HuidManagerPicker
          open
          onClose={jest.fn()}
          onSelect={onSelect}
        />,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 240));
    });

    expect(get).toHaveBeenCalledWith('/huid-entries/groups', expect.objectContaining({
      params: expect.objectContaining({ page: 1, page_size: 8, sort_by: 'weight_grams', sort_order: 1 }),
    }));
    expect(document.body.textContent).toContain('Ring');
    expect(document.body.textContent).toContain('2 HUIDs');
    expect(document.body.textContent).toContain('2.040-8.000g');

    const huidButton = [...document.body.querySelectorAll('button')]
      .find((button) => button.textContent.includes('AB12CD'));
    huidButton.click();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'one', huid: 'AB12CD' }));
  });

  test('keeps entries already selected in the batch disabled', async () => {
    get.mockResolvedValue({
      data: {
        groups: [{
          key: '["ring","916",""]',
          category: 'Ring',
          purity: '916',
          count: 1,
          min_weight: 5,
          max_weight: 5,
          entries: [{ id: 'already-used', huid: 'AB12CD', purity: '916', weight_grams: 5, issue_date: '2026-01-01' }],
        }],
        total: 1,
        total_groups: 1,
        total_pages: 1,
      },
    });

    await act(async () => {
      root.render(
        <HuidManagerPicker
          open
          excludedEntryIds={['already-used']}
          onClose={jest.fn()}
          onSelect={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 240));
    });

    const huidButton = [...document.body.querySelectorAll('button')]
      .find((button) => button.textContent.includes('AB12CD'));
    expect(huidButton.disabled).toBe(true);
    expect(document.body.textContent).toContain('Already selected in this batch');
  });

  test('renders a safe message when FastAPI returns structured validation errors', async () => {
    get.mockRejectedValue({
      response: {
        status: 422,
        data: {
          detail: [{ loc: ['query', 'page_size'], msg: 'Invalid value', type: 'value_error' }],
        },
      },
    });

    await act(async () => {
      root.render(
        <HuidManagerPicker
          open
          onClose={jest.fn()}
          onSelect={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });

    expect(document.body.textContent).toContain('Could not load HUID Manager entries');
    expect(document.body.textContent).not.toContain('loc');
  });
});
