import { hasStreetText, isBlankText } from './blank';

test('blank covers empty values, whitespace and legacy placeholders', () => {
  expect(isBlankText(null)).toBe(true);
  expect(isBlankText(undefined)).toBe(true);
  expect(isBlankText('')).toBe(true);
  expect(isBlankText('   ')).toBe(true);
  expect(isBlankText('NA')).toBe(true);
  expect(isBlankText('N/A')).toBe(true);
  expect(isBlankText('-')).toBe(true);
  expect(isBlankText('NULL')).toBe(true);
});

test('blank keeps real streets and place names', () => {
  expect(isBlankText('Dhandhusar')).toBe(false);
  expect(isBlankText('Main Road')).toBe(false);
  expect(isBlankText('0')).toBe(false);
});

test('a village name in the address field is not a street', () => {
  expect(hasStreetText({ address: 'Dhandhusar', village: 'Dhandhusar' })).toBe(false);
  expect(hasStreetText({ address: 'At Post Dhandhusar', village: 'Dhandhusar' })).toBe(false);
  expect(hasStreetText({ address: 'Main Road', city: 'Junagadh' })).toBe(true);
  expect(hasStreetText({ address: 'Plot 12, Dhandhusar', village: 'Dhandhusar' })).toBe(true);
});
