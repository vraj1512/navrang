import { CASTE_SUGGESTIONS, casteSuggestions } from './community';

test('Mer is offered under Hindu and Khoja under Other', () => {
  expect(casteSuggestions('Hindu')).toContain('Mer');
  expect(casteSuggestions('Other')).toContain('Khoja');
  expect(casteSuggestions('Hindu')[0]).toBe('Patel');
  expect(casteSuggestions('Other')[0]).toBe('Khoja');
});

test('the whole list stays available, religion castes first and no duplicates', () => {
  const hindu = casteSuggestions('Hindu');
  expect(hindu).toEqual(expect.arrayContaining(CASTE_SUGGESTIONS));
  expect(new Set(hindu).size).toBe(hindu.length);
  expect(hindu.slice(-CASTE_SUGGESTIONS.length)).toEqual(CASTE_SUGGESTIONS);
});

test('a blank or unlisted religion shows every suggestion', () => {
  expect(casteSuggestions('')).toEqual(CASTE_SUGGESTIONS);
  expect(casteSuggestions('Christian')).toEqual(CASTE_SUGGESTIONS);
  expect(casteSuggestions(undefined)).toEqual(CASTE_SUGGESTIONS);
});