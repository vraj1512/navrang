import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'LedgerView.js'), 'utf8');

describe('supplier detail loading', () => {
  test('uses the supplier ledger response without unrelated approval requests', () => {
    expect(source).toContain('const ledgerRes = await apiClient.get(`/ledger/supplier/${supplierId}`);');
    expect(source).not.toContain("apiClient.get('/approvals?page=1&page_size=1000')");
    expect(source).not.toContain("apiClient.get('/jewellery-entries?page=1&page_size=1000')");
  });
});
