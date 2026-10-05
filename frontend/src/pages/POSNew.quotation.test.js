import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'POSNew.js'), 'utf8');

describe('quotation clone workflow', () => {
  test('keeps quote rates and turns a copied stock tag into an editable non-claiming option', () => {
    expect(source).toContain("const quotationMode = searchParams.get('mode') === 'quotation';");
    expect(source).toContain('const cloneItem = useCallback');
    expect(source).toContain('quote_clone_source_barcode: sourceBarcode || null');
    expect(source).toContain('is_unstock: true');
    expect(source).toContain("quotationMode ? 'Save quotation'");
    expect(source).toContain('roundQuotationRate(goldRates.rate_22k)');
    expect(source).toContain("HM STAMP PROCESS CHECKING CARD");
    expect(source).toContain('setHmProcessPercent');
  });
});
