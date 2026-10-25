import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import { dateSortKey, sum } from './format';

/**
 * All data access for the supplier ledger.
 *
 * The page component holds no derived state of its own: every array it renders
 * comes out of this hook, and every array is memoised against the fetched
 * payload. That is deliberate. The v1 page recomputed fourteen `.filter()`
 * chains inside JSX on every render.
 */

const errorText = (error, fallback) => {
  const detail = error?.response?.data?.detail || error?.response?.data?.message || error?.message;
  if (!detail) return fallback;
  return typeof detail === 'object' ? JSON.stringify(detail) : String(detail);
};

const toEntry = (entry, supplierId, supplierName) => {
  const items = (entry.items || []).map((item) => ({
    ...item,
    supplier_id: item.supplier_id || supplierId,
    supplier_name: item.supplier_name || supplierName,
  }));
  const vouchers = entry.voucher_images?.length
    ? entry.voucher_images
    : entry.voucher_image
      ? [entry.voucher_image]
      : [];
  const photos = [];
  items.forEach((item) => {
    if (item.jewellery_images?.length) photos.push(...item.jewellery_images);
    else if (item.jewellery_image) photos.push(item.jewellery_image);
  });

  return {
    key: `E:${entry.entry_id}`,
    id: entry.entry_id,
    shortId: entry.entry_short_id || `E-${String(entry.entry_id).slice(-6)}`,
    date: entry.entry_date,
    items,
    fine: Number(entry.entry_fine_total) || 0,
    cash: Number(entry.entry_cash_total) || 0,
    status: entry.status || 'approved',
    notes: entry.notes || '',
    createdBy: entry.created_by_name || '',
    vouchers,
    photos,
    displayOrder: entry.display_order,
    raw: entry,
  };
};

const SETTLEMENT_KIND = {
  fine_metal: 'metal',
  rate_cut: 'rate',
  money: 'cash',
};

const toSettlement = (settlement, supplierId, supplierName) => {
  const vouchers = settlement.voucher_images?.length
    ? settlement.voucher_images
    : settlement.voucher_image
      ? [settlement.voucher_image]
      : [];

  return {
    key: `S:${settlement.id}`,
    id: settlement.id,
    shortId: settlement.short_id || `S-${String(settlement.id).slice(-6)}`,
    date: settlement.date,
    kind: SETTLEMENT_KIND[settlement.settlement_type] || 'cash',
    type: settlement.type,
    settlementType: settlement.settlement_type,
    supplierId,
    supplierName,
    amount: Number(settlement.amount) || 0,
    ratePerGram: settlement.rate_per_gram ?? null,
    cashEquivalent: settlement.cash_equivalent ?? null,
    cashPaid: settlement.cash_paid ?? null,
    amountDisplay: settlement.amount_display || '',
    notes: settlement.notes || '',
    courier: settlement.courier || '',
    insuranceValue: settlement.insurance_value ?? null,
    vouchers,
    photos: [],
    displayOrder: settlement.display_order,
    raw: settlement,
  };
};

const toReturn = (ret, supplierId, supplierName) => {
  const vouchers = ret.voucher_images?.length
    ? ret.voucher_images
    : ret.voucher_image
      ? [ret.voucher_image]
      : [];

  return {
    key: `R:${ret.id}`,
    id: ret.id,
    shortId: ret.short_id || `RV-${String(ret.id).slice(-6)}`,
    date: ret.date,
    kind: 'ret',
    type: 'Return',
    supplierId,
    supplierName,
    amount: Number(ret.amount) || 0,
    reason: ret.reason || '',
    notes: ret.notes || '',
    courier: ret.courier || '',
    tracking: ret.tracking_number || '',
    insuranceValue: ret.insurance_value ?? null,
    entryId: ret.entry_id || null,
    entryShortId: ret.entry_short_id || null,
    itemDescription: ret.item_description || '',
    vouchers,
    photos: ret.return_images || [],
    displayOrder: ret.display_order,
    raw: ret,
  };
};

/** Reorder rows to match an explicit id list; unknown ids keep their position. */
const applyManualOrder = (rows, order) => {
  if (!order || !order.length) return rows;
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...rows].sort((a, b) => {
    const ai = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const bi = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    return ai - bi;
  });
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

  // ── normalised rows ────────────────────────────────────────────────────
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

  // ── ordering ───────────────────────────────────────────────────────────
  const sortRows = useCallback((rows, mode) => {
    if (mode === 'manual') {
      return [...rows].sort((a, b) => {
        const ao = a.displayOrder ?? Number.MAX_SAFE_INTEGER;
        const bo = b.displayOrder ?? Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return dateSortKey(b.date) - dateSortKey(a.date);
      });
    }
    return [...rows].sort((a, b) => {
      const delta = dateSortKey(b.date) - dateSortKey(a.date);
      return mode === 'asc' ? -delta : delta;
    });
  }, []);

  const orderedEntries = useMemo(() => {
    const rows = sortRows(entries, sortMode.entries);
    return applyManualOrder(rows, manualOrder.entries);
  }, [entries, sortMode.entries, sortRows, manualOrder.entries]);

  const orderedSettled = useMemo(() => {
    const rows = sortRows(settledRows, sortMode.settled);
    return applyManualOrder(rows, manualOrder.settled);
  }, [settledRows, sortMode.settled, sortRows, manualOrder.settled]);

  // ── totals (always from the raw rows, never from the visible window) ───
  const totals = useMemo(() => {
    const entriesFine = sum(entries, (e) => e.fine);
    const entriesCash = sum(entries, (e) => e.cash);
    const settledFine = sum(
      settledRows.filter((s) => s.kind === 'metal' || s.kind === 'rate'),
      (s) => s.amount
    );
    const returnedFine = sum(
      settledRows.filter((s) => s.kind === 'ret'),
      (s) => s.amount
    );
    const rateCutCash = sum(
      settledRows.filter((s) => s.kind === 'rate'),
      (s) => s.cashEquivalent || 0
    );
    const rateCutPaid = sum(
      settledRows.filter((s) => s.kind === 'rate'),
      (s) => s.cashPaid || 0
    );
    const cashPaid = sum(
      settledRows.filter((s) => s.kind === 'cash'),
      (s) => s.amount
    );

    const finePending = Number(payload?.total_fine_pending) || 0;
    const cashPending = Number(payload?.total_cash_pending) || 0;

    const fineClearedBase = settledFine + returnedFine;
    const fineClearedPct = entriesFine > 0 ? Math.min(100, (fineClearedBase / entriesFine) * 100) : 0;

    const cashObligation = entriesCash + rateCutCash;
    const cashCleared = cashPaid + rateCutPaid;
    const cashClearedPct = cashObligation > 0 ? Math.min(100, (cashCleared / cashObligation) * 100) : 0;

    return {
      entriesFine,
      entriesCash,
      settledFine,
      returnedFine,
      rateCutCash,
      rateCutPaid,
      cashPaid,
      finePending,
      cashPending,
      fineClearedPct,
      cashClearedPct,
      counts: {
        entries: entries.length,
        settlements: settledRows.filter((s) => s.kind !== 'ret').length,
        returns: settledRows.filter((s) => s.kind === 'ret').length,
      },
      breakdown: payload?.calculation_breakdown || null,
    };
  }, [entries, settledRows, payload]);

  // ── setters ────────────────────────────────────────────────────────────
  const setSortMode = useCallback((column, mode) => {
    setSortModeState((prev) => ({ ...prev, [column]: mode }));
  }, []);

  /**
   * Persist a new order. Optimistic: the caller reorders its own array first,
   * then this writes display_order for the whole column in one request. Any
   * failure reloads from the server so the screen can never drift.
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
    [selectedSupplierId, orderedEntries, orderedSettled, sortRows]
  );

  /**
   * Move one row up or down. The visible order is updated immediately, then the
   * whole column is persisted in a single request. A failed save reloads from
   * the server, so the screen can never drift away from what is stored.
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
