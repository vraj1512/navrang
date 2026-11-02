import { loadRecentSearches, rememberSearch } from './posSearchHistory';

function fakeStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, value),
  };
}

test('recent searches keep five, newest first, without duplicates', () => {
  const storage = fakeStorage();
  ['Vijay', 'Gohel', 'Vijay', 'Aaa', 'Bbb', 'Ccc', 'Ddd'].forEach((value) => rememberSearch(value, storage));
  expect(loadRecentSearches(storage)).toEqual(['Ddd', 'Ccc', 'Bbb', 'Aaa', 'Vijay']);
});

test('bad stored data does not break search', () => {
  const storage = fakeStorage();
  storage.setItem('navrang.pos.recent_searches', '{not json');
  expect(loadRecentSearches(storage)).toEqual([]);
  expect(rememberSearch('Vijay Gohel', storage)).toEqual(['Vijay Gohel']);
});