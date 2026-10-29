import { isBlankText } from './blank';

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