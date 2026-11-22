/**
 * BIS weight provenance in the detail modal: voucher-sourced weights must be
 * labelled, null weights must explain WHY (voucher/portal recovery status),
 * and a green "Weight matches" tick appears only when a local weight is known
 * and BIS did not flag a weight mismatch.
 */
jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => fallback),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { post } from '../../utils/api';
import { BisDetailModal, BisFormResult } from './BisVerification';

global.IS_REACT_ACT_ENVIRONMENT = true;

const BIS = {
  product: 'Ladies Ring',
  purity_raw: '22K916',
  weight_grams: 4.125,
  hallmark_date: '2025-03-14',
  bis_status: 'Active',
};

function detail(overrides = {}, bisOverrides = {}) {
  return {
    found: true,
    alert: false,
    bis_status: 'Active',
    mismatches: [],
    checked_at: '2026-11-22T09:00:00',
    bis: { ...BIS, ...bisOverrides },
    ...overrides,
  };
}

describe('BisDetailModal weight provenance', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    post.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((d) => d.remove());
  });

  async function renderModal(props) {
    await act(async () => {
      root.render(<BisDetailModal huid="ABC123" onClose={jest.fn()} {...props} />);
    });
  }

  test('voucher-sourced weight is labelled and a known matching weight ticks green', async () => {
    await renderModal({
      initial: detail({}, { weight_source: 'delivery_voucher' }),
      checkPiece: { weight_grams: 4.125, purity: '916' },
    });
    // Stored copy: no BIS call needed.
    expect(post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('4.125 g');
    expect(document.body.textContent).toContain('from delivery voucher');
    expect(document.body.textContent).toContain('Weight matches');
  });

  test('BIS-sourced weight has no voucher label but still ticks when local weight matches', async () => {
    await renderModal({
      initial: detail(),
      checkPiece: { weight_grams: 4.125 },
    });
    expect(document.body.textContent).toContain('4.125 g');
    expect(document.body.textContent).not.toContain('from delivery voucher');
    expect(document.body.textContent).toContain('Weight matches');
  });

  test('null weight + not_on_voucher says Not on BIS or voucher', async () => {
    await renderModal({
      initial: detail({ weight_recovery: { status: 'not_on_voucher' } }, { weight_grams: null }),
    });
    expect(document.body.textContent).toContain('Not on BIS or voucher');
    expect(document.body.textContent).not.toContain('Weight matches');
  });

  test('null weight + unavailable says portal not connected', async () => {
    await renderModal({
      initial: detail({ weight_recovery: { status: 'unavailable' } }, { weight_grams: null }),
    });
    expect(document.body.textContent).toContain('Not recorded by BIS (portal not connected)');
  });

  test('null weight without recovery info keeps the plain fallback', async () => {
    await renderModal({ initial: detail({}, { weight_grams: null }) });
    expect(document.body.textContent).toContain('Not recorded by BIS');
    expect(document.body.textContent).not.toContain('portal not connected');
    expect(document.body.textContent).not.toContain('Not on BIS or voucher');
  });

  test('a BIS weight mismatch suppresses the green tick', async () => {
    await renderModal({
      initial: detail({ mismatches: [{ field: 'weight_grams', local: 4.2, bis: 4.125 }] }),
      checkPiece: { weight_grams: 4.2 },
    });
    expect(document.body.textContent).toContain('Does not match our records');
    expect(document.body.textContent).not.toContain('Weight matches');
  });

  test('without a local weight (HUID Manager usage) no tick is invented', async () => {
    await renderModal({ initial: detail() });
    expect(document.body.textContent).toContain('4.125 g');
    expect(document.body.textContent).not.toContain('Weight matches');
  });
});

describe('BisFormResult compact badge stays compact', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  test('voucher weight shows grams only, no provenance text', async () => {
    await act(async () => {
      root.render(
        <BisFormResult result={{
          found: true,
          bis: { product: 'Ladies Ring', purity_raw: '22K916', weight_grams: 4.125, weight_source: 'delivery_voucher' },
        }} />,
      );
    });
    expect(container.textContent).toContain('4.125g');
    expect(container.textContent).not.toContain('voucher');
  });
});
