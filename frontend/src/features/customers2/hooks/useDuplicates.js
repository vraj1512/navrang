import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from '../../../utils/api';

export default function useDuplicates({ enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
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
      const response = await get('/customers/duplicates', {
        params: { firm_id: 'NJ' },
        signal: controller.signal,
      });
      if (ticket !== sequence.current) return;
      setData(response.data);
      setError(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (ticket !== sequence.current) return;
      setError(err?.sanitizedMessage || 'Could not load duplicate suggestions');
    } finally {
      if (ticket === sequence.current) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load, nonce]);

  return {
    groups: data?.groups || [],
    count: data?.count || 0,
    people: data?.people || 0,
    loading,
    error,
    reload: () => setNonce((value) => value + 1),
  };
}
