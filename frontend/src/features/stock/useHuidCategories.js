import { useCallback, useEffect, useState } from 'react';
import { get } from '../../utils/api';

let cachedCategories = null;
let categoryRequest = null;

function cleanCategories(values) {
  const unique = new Map();
  (values || []).forEach((value) => {
    const category = String(value || '').trim().replace(/\s+/g, ' ');
    if (category) unique.set(category.toLocaleLowerCase(), category);
  });
  return [...unique.values()].sort((left, right) => left.localeCompare(right));
}

function fetchCategories(force = false) {
  if (!force && cachedCategories) return Promise.resolve(cachedCategories);
  if (!force && categoryRequest) return categoryRequest;
  categoryRequest = get('/huid-entries/categories')
    .then((response) => {
      const data = response.data ?? response;
      cachedCategories = cleanCategories(Array.isArray(data) ? data : []);
      return cachedCategories;
    })
    .finally(() => { categoryRequest = null; });
  return categoryRequest;
}

export default function useHuidCategories() {
  const [categories, setCategories] = useState(() => cachedCategories || []);
  const [loading, setLoading] = useState(() => cachedCategories === null);
  const [error, setError] = useState('');

  const load = useCallback((force = false) => {
    setLoading(true);
    setError('');
    return fetchCategories(force)
      .then(setCategories)
      .catch(() => {
        setError('Could not load saved HUID categories');
        setCategories(cachedCategories || []);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(false); }, [load]);

  const rememberCategories = useCallback((values) => {
    const next = cleanCategories([...(cachedCategories || []), ...(values || [])]);
    cachedCategories = next;
    setCategories(next);
  }, []);

  return { categories, loading, error, reload: () => load(true), rememberCategories };
}
