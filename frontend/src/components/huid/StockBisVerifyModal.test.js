/**
 * Tag-level BIS check: voucher-sourced weights get a "(voucher)" marker,
 * BIS-sourced and missing weights stay exactly as before.
 */
jest.mock('../../utils/api', () => ({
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
import StockBisVerifyModal from './StockBisVerifyModal';

global.IS_REACT_ACT_ENVIRONMENT = true;

function piece(huid, bisOverrides = {}, extra = {}) {
  return {
    huid,
    ok: true,
    found: true,
    alert: false,
    bis_status: 'Active',
    mismatches: [],
    bis: {
      product: 'Ladies Ring', purity_raw: '22K916', weight_grams: 4.125, hallmark_date: '2025-03-14',
      ...bisOverrides,
    },
    ...extra,
  };
}

describe('StockBisVerifyModal voucher weight marker', () => {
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

  async function runVerify(pieces) {
    post.mockResolvedValue({ data: { pieces, stock_status: 'in_stock' } });
    await act(async () => {
      root.render(<StockBisVerifyModal tagNumber={14673} itemName="RING" onClose={jest.fn()} />);
    });
    const button = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('Verify all pieces with BIS'));
    await act(async () => { button.click(); });
  }

  test('voucher-sourced weight is marked, BIS-sourced weight is not', async () => {
    await runVerify([
      piece('AAA111', { weight_source: 'delivery_voucher' }, { piece_weight_grams: 4.125 }),
      piece('BBB222'),
    ]);
    expect(document.body.textContent).toContain('BIS 4.125g (voucher)');
    // Exactly one marker: the BIS-sourced piece must not carry it.
    expect(document.body.textContent.match(/\(voucher\)/g)).toHaveLength(1);
    expect(document.body.textContent).toContain('ours 4.125g');
  });

  test('null weight renders no BIS weight segment at all', async () => {
    await runVerify([piece('CCC333', { weight_grams: null, weight_source: 'delivery_voucher' })]);
    expect(document.body.textContent).not.toContain('BIS null');
    expect(document.body.textContent).not.toContain('(voucher)');
    expect(document.body.textContent).toContain('22K916');
  });
});
