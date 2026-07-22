import {
  clampAdvanceAmount,
  findTrackedStockIssue,
  getTrackedStockIssue,
} from './posSafety';

describe('POS tracked stock safety', () => {
  test('rejects scanned stock when its live gold rate is missing or zero', () => {
    expect(getTrackedStockIssue({ barcode: '14001', purity: '22K', metal_rate: '' }, [])).toMatch(/gold rate/i);
    expect(getTrackedStockIssue({ barcode: '14001', purity: '22K', metal_rate: 0 }, [])).toMatch(/gold rate/i);
    expect(getTrackedStockIssue({ barcode: '14001', purity: '22K', metal_rate: '13200' }, [])).toBe('');
  });

  test('rejects a repeated stock identity immediately', () => {
    const existing = [{ barcode: 14001, purity: '22K', metal_rate: 13200 }];
    expect(getTrackedStockIssue({ barcode: '14001', purity: '22K', metal_rate: 13200 }, existing)).toMatch(/already on this bill/i);
  });

  test('revalidates duplicate and zero-rate tracked lines before checkout', () => {
    expect(findTrackedStockIssue([
      { barcode: '14001', purity: '22K', metal_rate: 13200 },
      { barcode: '14001', purity: '22K', metal_rate: 13200 },
    ])).toMatch(/already on this bill/i);

    expect(findTrackedStockIssue([
      { barcode: '14002', purity: '22K', metal_rate: '' },
    ])).toMatch(/gold rate/i);
  });

  test('does not treat untracked manual lines as duplicate stock identities', () => {
    expect(findTrackedStockIssue([
      { barcode: null, description: 'Manual line', metal_rate: 13200 },
      { barcode: '', description: 'Another manual line', metal_rate: 13200 },
    ])).toBe('');
  });
});

describe('POS advance safety', () => {
  test('clamps advance use to the non-negative bill total', () => {
    expect(clampAdvanceAmount('10000', 5000)).toBe(5000);
    expect(clampAdvanceAmount('2500', 5000)).toBe(2500);
    expect(clampAdvanceAmount('-100', 5000)).toBe(0);
    expect(clampAdvanceAmount('bad input', 5000)).toBe(0);
  });
});
