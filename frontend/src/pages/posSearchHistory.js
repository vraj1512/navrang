const KEY = 'navrang.pos.recent_searches';
const MAX = 5;

function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadRecentSearches(storage) {
  const target = storageOf(storage);
  if (!target) return [];
  try {
    const parsed = JSON.parse(target.getItem(KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item === 'string' && item.trim()).slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

export function rememberSearch(value, storage) {
  const target = storageOf(storage);
  const text = String(value || '').trim();
  if (!target || text.length < 2) return loadRecentSearches(storage);
  const next = [text, ...loadRecentSearches(storage).filter((item) => item.toLowerCase() !== text.toLowerCase())].slice(0, MAX);
  try {
    target.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: recents are a convenience, never a blocker.
  }
  return next;
}