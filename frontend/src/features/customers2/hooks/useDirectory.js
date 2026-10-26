import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get } from '../../../utils/api';

export function useDebouncedValue(value, delay = 280) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export default function useDirectory({
  q = '',
  view = 'all',
  city = '',
  tag = '',
  sort = 'name',
  direction = 'asc',
  page = 1,
  pageSize = 50,
  enabled = true,
}) {
  const debouncedQ = useDebouncedValue(q, 280);
  const params = useMemo(
    () => ({
      q: debouncedQ || undefined,
      view,
      city: city || undefined,
      tag: tag || undefined,
      sort,
      direction,
      page,
      page_size: pageSize,
      firm_id: 'NJ',
    }),
    [debouncedQ, view, city, tag, sort, direction, page, pageSize],
  );

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);
  const sequence = useRef(0);
  const abortRef = useRef(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    const ticket = ++sequence.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const response = await get('/customers/directory', { params, signal: controller.signal });
      if (ticket !== sequence.current) return;
      setData(response.data);
      setError(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (ticket !== sequence.current) return;
      setError(err?.sanitizedMessage || 'Could not load the customer directory');
    } finally {
      if (ticket === sequence.current) setLoading(false);
    }
  }, [params, enabled]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load, nonce]);

  return {
    data,
    loading,
    error,
    reload: () => setNonce((value) => value + 1),
    debouncedQuery: debouncedQ,
  };
}
