/**
 * L9/L10 (isolation audit 2026-11-23): IE1 naming gates.
 *
 * The WhatsApp campaign firm select and the stock link-invoice modal always
 * offered "IE1" (option, placeholder, confirm text) to plain NJ sessions.
 * Audience/invoice data was already token-gated server-side; the second
 * firm's NAME was not. Both now render IE1 only when the session has
 * unlocked it (isSecondFirmMode || ie1Aware), the same pattern GSTQueue's
 * convert button already used.
 */
import fs from 'fs';
import path from 'path';

const campaigns = fs.readFileSync(path.join(__dirname, 'WhatsAppCampaigns.js'), 'utf8');
const stockList = fs.readFileSync(path.join(__dirname, '..', 'pages', 'StockList.js'), 'utf8');

describe('WhatsAppCampaigns IE1 option gate (L9)', () => {
  test('derives IE1 availability from the second-firm session', () => {
    expect(campaigns).toContain('useSecondFirm');
    expect(campaigns).toContain('const canUseIE1 = isSecondFirmMode || ie1Aware;');
  });

  test('IE1 option is conditional, never unconditional', () => {
    expect(campaigns).toContain('{canUseIE1 && <option value="IE1">IE1</option>}');
    expect(campaigns).not.toMatch(/^\s*<option value="IE1">IE1<\/option>\s*$/m);
  });
});

describe('StockList IE1 naming gates (L10)', () => {
  test('derives IE1 availability from the second-firm session', () => {
    expect(stockList).toContain('const canUseIE1 = isSecondFirmMode || ie1Aware;');
  });

  test('link modal firm select gates the IE1 option', () => {
    expect(stockList).toContain('{canUseIE1 && <option value="IE1">IE1</option>}');
    expect(stockList).not.toMatch(/^\s*<option value="IE1">IE1<\/option>\s*$/m);
  });

  test('invoice-number placeholder and error use an NJ example in NJ', () => {
    expect(stockList).toContain("canUseIE1 ? 'e.g. IE1/0251 — or tap Find bills' : 'e.g. NJ/1/INV/0251 — or tap Find bills'");
    expect(stockList).toContain("canUseIE1 ? 'IE1/0251' : 'NJ/1/INV/0251'");
  });

  test('no-tag-sale confirm text does not name IE1 in NJ', () => {
    expect(stockList).toContain("canUseIE1 ? 'NJ or IE1' : 'NJ'");
    expect(stockList).not.toContain('Staff can bill it in NJ or IE1 until');
  });
});