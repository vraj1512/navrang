import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import apiClient from '../../../utils/api';

export const ADDRESS_QUEUE_STORAGE_KEY = 'navrang.address.queue';

let sequence = 0;

function nextId() {
  sequence += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `addr-${Date.now().toString(36)}-${sequence}-${random}`;
}

function isValidEntry(entry) {
  return Boolean(
    entry
    && typeof entry === 'object'
    && typeof entry.id === 'string'
    && entry.customerId !== undefined
    && entry.customerId !== null
    && entry.customerId !== ''
  );
}

// Any persisted draft that is still recognizable is kept, even if it was
// written by an older build with extra/missing fields. Losing a draft the
// owner typed is worse than sending one they can correct.
function normalizeEntry(entry) {
  if (!isValidEntry(entry)) return null;
  return {
    id: entry.id,
    customerId: entry.customerId,
    payload: entry.payload && typeof entry.payload === 'object' ? entry.payload : {},
    created_at: typeof entry.created_at === 'string' ? entry.created_at : new Date().toISOString(),
  };
}

function sortByCreatedAt(entries) {
  return [...entries].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export function parseQueue(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeEntry).filter(Boolean);
  } catch (error) {
    return [];
  }
}

export function createQueueEntry(customerId, payload, { now, id } = {}) {
  return {
    id: id || nextId(),
    customerId,
    payload: payload && typeof payload === 'object' ? payload : {},
    created_at: now || new Date().toISOString(),
  };
}

function resolveStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (error) {
    // fall through
  }
  return null;
}

export function readStoredQueue(storage) {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    return parseQueue(target.getItem(ADDRESS_QUEUE_STORAGE_KEY));
  } catch (error) {
    return [];
  }
}

export function writeStoredQueue(queue, storage) {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.setItem(ADDRESS_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    return true;
  } catch (error) {
    return false;
  }
}

function isOnline() {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function errorMessage(error) {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail)) return 'Address could not be saved. Check the fields and try again.';
  return error?.message || 'Address could not be saved right now. It stays queued.';
}

// Offline-tolerant address saves for the customer directory.
//
// `enqueue(customerId, payload)` appends a draft to localStorage under
// `navrang.address.queue` and flushes immediately when the browser is online.
// `flush()` sends the queue sequentially via PATCH /customers/:id/address;
// only successful entries are removed, so failures (and drafts typed offline)
// survive reloads.
//
// Returns { pending, queue, enqueue, flush, lastError }.
export default function useOfflineAddressQueue({ storage } = {}) {
  const [queue, setQueue] = useState(() => readStoredQueue(storage));
  const [lastError, setLastError] = useState(null);

  const queueRef = useRef(queue);
  const flushingRef = useRef(false);
  const rerunRef = useRef(false);
  const mountedRef = useRef(true);
  const storageRef = useRef(storage);
  storageRef.current = storage;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const commit = useCallback((next) => {
    queueRef.current = next;
    writeStoredQueue(next, storageRef.current);
    if (mountedRef.current) setQueue(next);
  }, []);

  const flush = useCallback(async () => {
    // A draft queued mid-flush is not lost: mark a rerun and let the active
    // pass pick it up when it finishes.
    if (flushingRef.current) {
      rerunRef.current = true;
      return queueRef.current;
    }
    if (!isOnline()) return queueRef.current;
    if (queueRef.current.length === 0) return queueRef.current;

    flushingRef.current = true;
    let failure = null;
    try {
      const snapshot = sortByCreatedAt(queueRef.current);
      for (const entry of snapshot) {
        // Already removed by an earlier pass (should not happen, but keep the
        // removal idempotent so a draft is never sent twice by accident).
        if (!queueRef.current.some((item) => item.id === entry.id)) continue;
        try {
          await apiClient.patch(
            `/customers/${encodeURIComponent(entry.customerId)}/address`,
            entry.payload,
          );
          commit(queueRef.current.filter((item) => item.id !== entry.id));
        } catch (error) {
          failure = errorMessage(error);
          // Keep going: one bad draft must not block the rest of the queue.
        }
      }
    } finally {
      flushingRef.current = false;
      if (mountedRef.current) setLastError(failure);
      if (rerunRef.current) {
        rerunRef.current = false;
        if (queueRef.current.length > 0 && isOnline()) {
          flush().catch(() => {});
        }
      }
    }
    return queueRef.current;
  }, [commit]);

  const enqueue = useCallback((customerId, payload) => {
    if (customerId === undefined || customerId === null || customerId === '') {
      throw new Error('enqueue requires a customerId');
    }
    const entry = createQueueEntry(customerId, payload);
    commit([...queueRef.current, entry]);
    if (isOnline()) {
      // Fire and forget: callers treat enqueue as a local write, and the draft
      // is already durable before the network attempt starts.
      flush().catch(() => {});
    }
    return entry;
  }, [commit, flush]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleOnline = () => { flush().catch(() => {}); };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [flush]);

  const pending = useMemo(() => queue.length, [queue]);

  return { pending, queue, enqueue, flush, lastError };
}
