import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import {
  applyManualOrder,
  deriveTotals,
  sortRows,
  toEntry,
  toReturn,
  toSettlement,
} from './derive';

/**
 * All data access for the supplier ledger.
 *
 * The page holds no derived state of its own: every array it renders comes out
 * of this hook, memoised against the fetched payload. That is deliberate. The
 * v1 page recomputed fourteen `.filter()` chains inside JSX on every render.
 *
 * The maths lives in derive.js so it can be tested without React.
 */

const errorText = (error, fallback) => {
  const detail = error?.response?.data?.detail || error?.response?.data?.message || error?.message;
  if (!detail) return fallback;
  return typeof detail === 'object' ? JSON.stringify(detail) : String(detail);
};

export const useSupplierLedger = () => {
  const [suppliers, setSuppliers] = useState([]);
  const [suppliersLoading, setSuppliersLoading] = useState(true);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 'desc' | 'asc' | 'manual', one per visual column.
  const [sortMode, setSortModeState] = useState({ entries: 'desc', settled: 'desc' });
  // Explicit id order while a manual move is in flight or saved.
  const [manualOrder, setManualOrder] = useState({ entries: null, settled: null });
  const [reordering, setReordering] = useState(false);

  const loadSuppliers = useCallback(async () => {
    setSuppliersLoading(true);
    try {
      const response = await apiClient.get('/suppliers?page=1&page_size=100');
      const list = response.data?.items || response.data || [];
      setSuppliers(Array.isArray(list) ? list : []);
    } catch (err) {
      toast.error(`Could not load suppliers: ${errorText(err, 'unknown error')}`);
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const loadLedger = useCallback(async (supplierId) => {
    if (!supplierId) {
      setPayload(null);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get(`/ledger/supplier/${supplierId}`);
      setPayload(response.data);
      setManualOrder({ entries: null, settled: null });

      // Honour a saved manual order the moment the ledger opens.
      const hasManualEntries = (response.data.entries || []).some(
        (row) => row.display_order !== null && row.display_order !== undefined
      );
      const hasManualSettled = [
        ...(response.data.settlements || []),
        ...(response.data.returns || []),
      ].some((row) => row.display_order !== null && row.display_order !== undefined);

      setSortModeState({
        entries: hasManualEntries ? 'manual' : 'desc',
        settled: hasManualSettled ? 'manual' : 'desc',
      });
    } catch (err) {
      setPayload(null);
      setError(errorText(err, 'Could not load this supplier ledger'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedSupplierId) loadLedger(selectedSupplierId);
  }, [selectedSupplierId, loadLedger]);

  const supplier = payload?.supplier || null;

  const entries = useMemo(() => {
    if (!payload) return [];
    return (payload.entries || []).map((row) =>
      toEntry(row, selectedSupplierId, payload.supplier?.name || '')
    );
  }, [payload, selectedSupplierId]);

  const settledRows = useMemo(() => {
    if (!payload) return [];
    const settlements = (payload.settlements || []).map((row) =>
      toSettlement(row, selectedSupplierId, payload.supplier?.name || '')
    );
    const returns = (payload.returns || []).map((row) =>
      toReturn(row, selectedSupplierId, payload.supplier?.name || '')
    );
    return [...settlements, ...returns];
  }, [payload, selectedSupplierId]);

  const orderedEntries = useMemo(() => {
    const rows = sortRows(entries, sortMode.entries);
    return applyManualOrder(rows, manualOrder.entries);
  }, [entries, sortMode.entries, manualOrder.entries]);

  const orderedSettled = useMemo(() => {
    const rows = sortRows(settledRows, sortMode.settled);
    return applyManualOrder(rows, manualOrder.settled);
  }, [settledRows, sortMode.settled, manualOrder.settled]);

  const totals = useMemo(
    () => deriveTotals({ entries, settledRows, payload }),
    [entries, settledRows, payload]
  );

  const setSortMode = useCallback((column, mode) => {
    setSortModeState((prev) => ({ ...prev, [column]: mode }));
  }, []);

  /**
   * Persist a new order. The caller has already reordered on screen. A failed
   * save reloads from the server so the display can never drift from storage.
   */
  const reorder = useCallback(
    async (column, orderedIds) => {
      if (!selectedSupplierId || reordering) return false;
      setReordering(true);
      try {
        await apiClient.patch(`/ledger/supplier/${selectedSupplierId}/order`, {
          column: column === 'entries' ? 'entries' : 'settled_out',
          ordered_ids: orderedIds,
        });
        setSortModeState((prev) => ({ ...prev, [column]: 'manual' }));
        return true;
      } catch (err) {
        toast.error(`Could not save the new order: ${errorText(err, 'unknown error')}`);
        await loadLedger(selectedSupplierId);
        return false;
      } finally {
        setReordering(false);
      }
    },
    [selectedSupplierId, reordering, loadLedger]
  );

  const resetOrder = useCallback(
    async (column) => {
      const rows = column === 'entries' ? orderedEntries : orderedSettled;
      const dateOrdered = sortRows(rows, 'desc');
      setManualOrder((prev) => ({ ...prev, [column]: null }));
      setSortModeState((prev) => ({ ...prev, [column]: 'desc' }));
      if (!selectedSupplierId) return;
      try {
        await apiClient.patch(`/ledger/supplier/${selectedSupplierId}/order`, {
          column: column === 'entries' ? 'entries' : 'settled_out',
          ordered_ids: dateOrdered.map((row) => row.id),
        });
      } catch {
        // Cosmetic only: the rows are already date-sorted on screen.
      }
    },
    [selectedSupplierId, orderedEntries, orderedSettled]
  );

  /**
   * Move one row up or down. The visible order updates immediately, then the
   * whole column is persisted in one request.
   */
  const move = useCallback(
    (column, rowId, direction) => {
      const list = column === 'entries' ? orderedEntries : orderedSettled;
      const ids = list.map((row) => row.id);
      const from = ids.indexOf(rowId);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= ids.length) return;
      [ids[from], ids[to]] = [ids[to], ids[from]];
      setManualOrder((prev) => ({ ...prev, [column]: ids }));
      setSortModeState((prev) => ({ ...prev, [column]: 'manual' }));
      reorder(column, ids);
    },
    [orderedEntries, orderedSettled, reorder]
  );

  return {
    suppliers,
    suppliersLoading,
    selectedSupplierId,
    selectSupplier: setSelectedSupplierId,
    supplier,
    payload,
    loading,
    error,
    reload: () => loadLedger(selectedSupplierId),
    entries: orderedEntries,
    settledRows: orderedSettled,
    totals,
    sortMode,
    setSortMode,
    reorder,
    resetOrder,
    move,
    reordering,
  };
};

export default useSupplierLedger;
