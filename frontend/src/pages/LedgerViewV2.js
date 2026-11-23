import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ChevronDown,
  ChevronLeft,
  Download,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  MoreHorizontal,
  Printer,
  RefreshCw,
  Undo2,
  Upload,
} from 'lucide-react';
import apiClient, { postFormData } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import ImageModal from '../components/ImageModal';
import ConfirmDialog from '../components/ConfirmDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { convertToApiUrl } from '../utils/imageUtils';

import '../features/ledger/ledger.css';
import useSupplierLedger from '../features/ledger/useSupplierLedger';
import BalanceBridge from '../features/ledger/BalanceBridge';
import CalculationDrawer from '../features/ledger/CalculationDrawer';
import LedgerColumn from '../features/ledger/LedgerColumn';
import EntryRow from '../features/ledger/EntryRow';
import SettlementRow from '../features/ledger/SettlementRow';
import { EntryEditDialog, SettlementEditDialog } from '../features/ledger/EditDialogs';
import { grams, rupees } from '../features/ledger/format';
import { isNangSupplier } from '../features/nang/nang';
import ApprovalBand from '../features/approvals/ApprovalBand';

/**
 * Supplier Ledger 2.0
 *
 * Left is what came in. Right is what went out. One wine card states the
 * balance and shows the arithmetic. Everything a supplier needs can be done
 * here: read the paper, fix a date, move a row, add, edit, delete, export.
 *
 * v1 (LedgerView.js) is untouched and still routes at /ledger-v1 for rollback.
 */

const SORTED_KINDS = [
  { id: 'all', label: 'All' },
  { id: 'metal', label: 'Metal' },
  { id: 'rate', label: 'Rate cut' },
  { id: 'm2f', label: 'Money to fine' },
  { id: 'cash', label: 'Cash' },
  { id: 'ret', label: 'Returns' },
];

// Nang suppliers never move gold: only money settlements and returns exist.
const NANG_KIND_IDS = ['all', 'cash', 'ret'];

const matches = (row, query) => {
  if (!query) return true;
  const haystack = [
    row.shortId,
    row.notes,
    row.createdBy,
    row.reason,
    row.courier,
    row.tracking,
    row.itemDescription,
    ...(row.items || []).map((item) => `${item.item_type || ''} ${item.item_description || ''}`),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
};

const LedgerViewV2 = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, hasModuleAccess } = useAuth();
  const { currentFirmId } = useSecondFirm();
  const isAdmin = user?.role === 'admin';
  const canCreate = Boolean(user);
  // Do not call the approvals API for someone who cannot act on the result:
  // it would be a 403 on every ledger load.
  const canApprove = Boolean(user) && hasModuleAccess('approvals_manage');

  const ledger = useSupplierLedger();
  const {
    suppliers,
    selectedSupplierId,
    selectSupplier,
    supplier,
    loading,
    error,
    reload,
    entries,
    settledRows,
    totals,
    sortMode,
    setSortMode,
    move,
    resetOrder,
    reordering,
  } = ledger;

  const [entrySearch, setEntrySearch] = useState('');
  const [settledSearch, setSettledSearch] = useState('');
  const [kindChip, setKindChip] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());
  const [mobileColumn, setMobileColumn] = useState('entries');
  const [calcOpen, setCalcOpen] = useState(false);
  const [imageModal, setImageModal] = useState({ open: false, url: '', title: '' });
  const [confirm, setConfirm] = useState({ open: false });
  const [editEntry, setEditEntry] = useState(null);
  const [editSettlement, setEditSettlement] = useState(null);
  const [attach, setAttach] = useState(null);
  const [attachFiles, setAttachFiles] = useState([]);
  const [attaching, setAttaching] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [highlight, setHighlight] = useState(null);
  const attachInputRef = useRef(null);

  // Nang-setting supplier: labour & goods only, no gold anywhere on the page.
  const nangMode = isNangSupplier(supplier);

  // Switching to a nang supplier must not leave a now-hidden kind chip active.
  useEffect(() => {
    if (nangMode && !NANG_KIND_IDS.includes(kindChip)) setKindChip('all');
  }, [nangMode, kindChip]);

  /* ── URL: supplier + deep link ─────────────────────────────────────── */
  useEffect(() => {
    const fromUrl = searchParams.get('supplier');
    if (fromUrl && fromUrl !== selectedSupplierId) {
      selectSupplier(fromUrl);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!selectedSupplierId) return;
    if (searchParams.get('supplier') === selectedSupplierId) return;
    const next = new URLSearchParams(searchParams);
    next.set('supplier', selectedSupplierId);
    setSearchParams(next, { replace: true });
  }, [selectedSupplierId]);

  // Deep link: ?entry= or ?settlement= expands and flashes the row.
  useEffect(() => {
    if (loading) return;
    const targetEntry = searchParams.get('entry');
    const targetSettlement = searchParams.get('settlement');
    const target = targetEntry || targetSettlement;
    if (!target) return;

    const prefix = targetEntry ? 'E:' : 'S:';
    setHighlight(target);
    setExpanded((prev) => new Set(prev).add(`${prefix}${target}`));
    if (targetEntry) setMobileColumn('entries');
    if (targetSettlement) setMobileColumn('settled');

    const timer = setTimeout(() => setHighlight(null), 3200);
    return () => clearTimeout(timer);
  }, [loading, searchParams]);

  /* ── filtering ─────────────────────────────────────────────────────── */
  const visibleEntries = useMemo(
    () => entries.filter((row) => matches(row, entrySearch)),
    [entries, entrySearch]
  );

  const visibleSettled = useMemo(() => {
    const byKind = kindChip === 'all' ? settledRows : settledRows.filter((row) => row.kind === kindChip);
    return byKind.filter((row) => matches(row, settledSearch));
  }, [settledRows, kindChip, settledSearch]);

  const filtersActive =
    Boolean(entrySearch.trim()) ||
    Boolean(settledSearch.trim()) ||
    kindChip !== 'all';

  /**
   * IE1 is the owner-wide READ view: it lists both firms' rows. Writes stay
   * firm-locked (CLAUDE.md, "Firm visibility"), so a row owned by the other
   * firm can be read here but not changed. Disable those controls instead of
   * letting the user press Delete and collect a 404.
   */
  // Admins in the IE1 owner-wide view may correct the other firm's supplier
  // books; everyone else is read-only there. The backend enforces the same rule
  // (firm_document_guard allow_admin_cross_firm) and records each such write.
  const canCrossFirm = isAdmin && currentFirmId === 'IE1';

  const isLockedRow = useCallback(
    (row) =>
      Boolean(!canCrossFirm && currentFirmId && row?.firmId && row.firmId !== currentFirmId),
    [canCrossFirm, currentFirmId]
  );

  const crossFirmWarning = useCallback(
    (row) =>
      canCrossFirm && row?.firmId && row.firmId !== currentFirmId
        ? `This row belongs to ${row.firmId}. Changing it here edits ${row.firmId}'s books, and the audit trail will say so. `
        : '',
    [canCrossFirm, currentFirmId]
  );

  /* ── row actions ───────────────────────────────────────────────────── */
  const toggleRow = useCallback((key) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const openImage = useCallback((url, title) => {
    setImageModal({ open: true, url, title });
  }, []);

  const copyId = useCallback(async (id) => {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(`Copied ${id}`);
    } catch {
      toast.error('Could not copy');
    }
  }, []);

  const jumpToEntry = useCallback((entryId) => {
    if (!entryId) return;
    setMobileColumn('entries');
    setExpanded((prev) => new Set(prev).add(`E:${entryId}`));
    setHighlight(entryId);
    setTimeout(() => {
      document
        .querySelector(`[data-led-entry="${entryId}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    setTimeout(() => setHighlight(null), 3200);
  }, []);

  const askDelete = useCallback(
    (title, description, run) => {
      setConfirm({
        open: true,
        title,
        description,
        confirmText: 'Delete',
        confirmVariant: 'destructive',
        onConfirm: async () => {
          try {
            await run();
            toast.success('Deleted');
            await reload();
          } catch (err) {
            const detail = err?.response?.data?.detail || err.message;
            toast.error(typeof detail === 'object' ? JSON.stringify(detail) : String(detail));
          }
        },
      });
    },
    [reload]
  );

  const deleteEntry = useCallback(
    (row) => {
      if (isLockedRow(row)) {
        toast.error('This entry belongs to another firm. Switch firm to delete it.');
        return;
      }
      askDelete(
        'Delete entry',
        `${crossFirmWarning(row)}Delete entry ${row.shortId}? This removes ${grams(row.fine)} g of fine metal from the ledger. Voucher images are deleted; jewellery photos are kept in the supplier gallery. It cannot be undone.`,
        () => apiClient.delete(`/jewellery-entries/${row.id}`)
      );
    },
    [askDelete, isLockedRow, crossFirmWarning]
  );

  const deleteSettlement = useCallback(
    (row) => {
      if (isLockedRow(row)) {
        toast.error('This settlement belongs to another firm. Switch firm to delete it.');
        return;
      }
      askDelete(
        'Delete settlement',
        `${crossFirmWarning(row)}Delete ${row.shortId}? The ${grams(row.amount)} g / ₹${rupees(row.amount)} it clears will return to the balance. It cannot be undone.`,
        () => apiClient.delete(`/settlements/${row.id}`)
      );
    },
    [askDelete, isLockedRow, crossFirmWarning]
  );

  const deleteReturn = useCallback(
    (row) => {
      if (isLockedRow(row)) {
        toast.error('This return belongs to another firm. Switch firm to delete it.');
        return;
      }
      askDelete(
        'Delete return',
        `${crossFirmWarning(row)}Delete return ${row.shortId}? ${grams(row.amount)} g of fine metal will go back onto the balance. It cannot be undone.`,
        () => apiClient.delete(`/supplier-returns/${row.id}`)
      );
    },
    [askDelete, isLockedRow, crossFirmWarning]
  );

  /* ── date corrections ──────────────────────────────────────────────── */
  const saveEntryDate = useCallback(
    async (row) => async (iso) => {
      try {
        // Date-only endpoint. A full PUT rebuilds the items array, and the item
        // model does not carry item_type / box_number / melting_percent / notes,
        // so a date fix through PUT would silently delete them.
        await apiClient.patch(`/jewellery-entries/${row.id}/date`, { date: iso });
        toast.success('Entry date updated. Sorted by newest first.');
        await reload();
      } catch (err) {
        const detail = err?.response?.data?.detail || err.message;
        throw Object.assign(new Error(String(detail)), {
          userMessage: typeof detail === 'object' ? JSON.stringify(detail) : String(detail),
        });
      }
    },
    [reload]
  );

  const saveSettlementDate = useCallback(
    (row) => async (iso) => {
      try {
        await apiClient.patch(`/settlements/${row.id}/date`, { date: iso });
        toast.success('Settlement date updated. Sorted by newest first.');
        await reload();
      } catch (err) {
        const detail = err?.response?.data?.detail || err.message;
        throw Object.assign(new Error(String(detail)), {
          userMessage: typeof detail === 'object' ? JSON.stringify(detail) : String(detail),
        });
      }
    },
    [reload]
  );

  const saveReturnDate = useCallback(
    (row) => async (iso) => {
      try {
        await apiClient.put(`/supplier-returns/${row.id}`, { return_date: iso });
        toast.success('Return date updated. Sorted by newest first.');
        await reload();
      } catch (err) {
        const detail = err?.response?.data?.detail || err.message;
        throw Object.assign(new Error(String(detail)), {
          userMessage: typeof detail === 'object' ? JSON.stringify(detail) : String(detail),
        });
      }
    },
    [reload]
  );

  /* ── reorder ───────────────────────────────────────────────────────── */
  const moveEntry = useCallback(
    (row, direction) => {
      if (filtersActive) {
        toast.error('Clear the search and filters before reordering');
        return;
      }
      move('entries', row.id, direction);
    },
    [move, filtersActive]
  );

  const moveSettled = useCallback(
    (row, direction) => {
      if (filtersActive) {
        toast.error('Clear the search and filters before reordering');
        return;
      }
      move('settled', row.id, direction);
    },
    [move, filtersActive]
  );

  /* ── attach ────────────────────────────────────────────────────────── */
  const openAttach = useCallback((row, kind) => {
    setAttachFiles([]);
    setAttach({ target: row, kind });
  }, []);

  const uploadAttachments = async () => {
    if (!attach || !attachFiles.length || attaching) return;
    setAttaching(true);
    const loadingId = toast.loading(`Uploading ${attachFiles.length} image${attachFiles.length > 1 ? 's' : ''}…`);
    try {
      const uploaded = [];
      for (const file of attachFiles) {
        const form = new FormData();
        form.append('file', file, file.name || 'attachment.jpg');
        const res = await postFormData('/upload', form);
        uploaded.push(res.url || res.filename);
      }
      if (attach.kind === 'settlement') {
        await apiClient.post(`/settlements/${attach.target.id}/voucher-images`, uploaded);
      } else {
        await apiClient.post(
          `/jewellery-entries/${attach.target.id}/attach-images?field=voucher_images`,
          uploaded
        );
      }
      toast.success(`${uploaded.length} attached`, { id: loadingId });
      setAttach(null);
      setAttachFiles([]);
      await reload();
    } catch (err) {
      const detail = err?.response?.data?.detail || err.message;
      toast.error(`Upload failed: ${detail}`, { id: loadingId });
    } finally {
      setAttaching(false);
    }
  };

  /* ── exports ───────────────────────────────────────────────────────── */
  /**
   * The per-row voucher PDF, not the supplier statement.
   *
   * A settlement voucher carries the delivery QR the courier scans, so it is
   * the sheet that goes out with the parcel. The statement is a different
   * document and lives in the Export menu.
   */
  const downloadRowPdf = useCallback(async (row) => {
    const endpoint =
      row.kind === 'ret' ? `/supplier-returns/${row.id}/pdf` : `/exports/settlement/${row.id}/pdf`;
    const filename = `${row.kind === 'ret' ? 'return' : 'settlement'}_${row.shortId}_${
      new Date().toISOString().split('T')[0]
    }.pdf`;
    try {
      const response = await apiClient.get(endpoint, { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.URL.revokeObjectURL(url);
      toast.success('Voucher downloaded');
    } catch (err) {
      toast.error(`Could not build the voucher: ${err.message}`);
    }
  }, []);

  const downloadStatement = useCallback(async () => {
    if (!selectedSupplierId) return;
    try {
      const response = await apiClient.get(
        `/ledger/supplier/${selectedSupplierId}/statement.pdf`,
        { responseType: 'blob' }
      );
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      window.open(url, '_blank');
    } catch (err) {
      toast.error(`Statement failed: ${err.message}`);
    }
  }, [selectedSupplierId]);

  const buildTable = useCallback(() => {
    const rows = [];
    entries.forEach((row) => {
      rows.push([
        row.date,
        'Entry',
        row.shortId,
        row.items.length,
        row.fine.toFixed(3),
        row.cash.toFixed(2),
        row.status,
      ]);
    });
    settledRows.forEach((row) => {
      rows.push([
        row.date,
        row.kind === 'ret' ? 'Return' : row.type,
        row.shortId,
        '',
        (row.kind === 'metal' || row.kind === 'rate' || row.kind === 'ret'
          ? -row.amount
          : row.kind === 'm2f'
            ? row.amount
            : 0).toFixed(3),
        (row.kind === 'cash'
          ? -row.amount
          : row.kind === 'rate'
            ? row.cashEquivalent || 0
            : row.kind === 'm2f'
              ? -(row.cashPaid || 0)
              : 0).toFixed(2),
        'completed',
      ]);
    });
    return rows;
  }, [entries, settledRows]);

  const exportCsv = useCallback(() => {
    const header = ['Date', 'Type', 'Reference', 'Items', 'Fine (g)', 'Cash (Rs)', 'Status'];
    const escape = (value) => {
      const text = String(value ?? '');
      const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [header, ...buildTable()].map((row) => row.map(escape).join(','));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ledger_${(supplier?.name || 'supplier').replace(/\s+/g, '_')}_${
      new Date().toISOString().split('T')[0]
    }.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);
    setExportOpen(false);
    toast.success('CSV exported');
  }, [buildTable, supplier]);

  const exportExcel = useCallback(() => {
    const esc = (value) =>
      String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const body = buildTable()
      .map(
        (row) =>
          `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`
      )
      .join('');
    const html = `<html><head><meta charset="utf-8"></head><body><table border="1">
      <tr><th colspan="7">Navrang Jewellers · Supplier ledger</th></tr>
      <tr><th colspan="7">${esc(supplier?.name || '')}</th></tr>
      <tr><th>Date</th><th>Type</th><th>Reference</th><th>Items</th><th>Fine (g)</th><th>Cash (Rs)</th><th>Status</th></tr>
      ${body}
    </table></body></html>`;
    const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ledger_${(supplier?.name || 'supplier').replace(/\s+/g, '_')}_${
      new Date().toISOString().split('T')[0]
    }.xls`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);
    setExportOpen(false);
    toast.success('Excel exported');
  }, [buildTable, supplier]);

  /* ── derived header numbers ────────────────────────────────────────── */
  const entryColumnFine = totals.entriesFine;
  const entryColumnCash = totals.entriesCash;
  const settledColumnFine =
    totals.settledFine + totals.returnedFine - totals.fineFromMoney;
  const settledColumnCash = totals.cashPaid + totals.cashToFinePaid;

  const loadingSupplier = loading && !supplier;

  return (
    <div className="ledger-v2">
      {/* ── top bar ─────────────────────────────────────────────────── */}
      <div className="led-topbar">
        <div className="led-topbar-in">
          <button
            type="button"
            className="led-iconbtn"
            aria-label="Back to dashboard"
            onClick={() => navigate('/')}
          >
            <ChevronLeft className="led-ic" />
          </button>

          <div className="led-titleblock">
            <div className="led-kicker">Navrang Jewellers · Ledger</div>
            <h1>Supplier Ledger</h1>
            <details className="led-supdd">
              <summary className="led-switcher" aria-label="Choose supplier">
                {supplier?.name || 'Choose a supplier…'}
                <ChevronDown className="led-ic led-supchev" aria-hidden="true" />
              </summary>
              <div className="led-dd-menu led-supmenu" role="listbox" aria-label="Suppliers">
                {suppliers.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="led-dd-item"
                    role="option"
                    aria-selected={item.id === selectedSupplierId}
                    onClick={(event) => {
                      selectSupplier(item.id);
                      event.currentTarget.closest('details')?.removeAttribute('open');
                    }}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </details>
          </div>

          <div className="led-topclub">
            <div className={`led-dd${exportOpen ? ' open' : ''}`}>
              <button
                type="button"
                className="led-btn led-btn-outline"
                aria-haspopup="menu"
                aria-expanded={exportOpen}
                onClick={() => setExportOpen((prev) => !prev)}
                disabled={!selectedSupplierId}
              >
                <Download className="led-ic led-ic-sm" />
                <span className="lbl">Export</span>
              </button>
              {exportOpen && (
                <div className="led-dd-menu" role="menu">
                  <button type="button" className="led-dd-item" onClick={exportCsv}>
                    <FileText className="led-ic led-ic-sm" />
                    CSV
                  </button>
                  <button type="button" className="led-dd-item" onClick={exportExcel}>
                    <FileSpreadsheet className="led-ic led-ic-sm" />
                    Excel
                  </button>
                  <button type="button" className="led-dd-item" onClick={downloadStatement}>
                    <Printer className="led-ic led-ic-sm" />
                    Statement PDF
                  </button>
                </div>
              )}
            </div>

            <div className={`led-dd${moreOpen ? ' open' : ''}`}>
              <button
                type="button"
                className="led-btn led-btn-outline led-btn-icon"
                aria-label="More actions"
                onClick={() => setMoreOpen((prev) => !prev)}
              >
                <MoreHorizontal className="led-ic" />
              </button>
              {moreOpen && (
                <div className="led-dd-menu" role="menu">
                  <button
                    type="button"
                    className="led-dd-item"
                    onClick={() => {
                      setMoreOpen(false);
                      reload();
                    }}
                  >
                    <RefreshCw className="led-ic led-ic-sm" />
                    Refresh ledger
                  </button>
                  <button
                    type="button"
                    className="led-dd-item"
                    onClick={() => {
                      setMoreOpen(false);
                      window.print();
                    }}
                  >
                    <Printer className="led-ic led-ic-sm" />
                    Print
                  </button>
                  <div className="led-dd-sep" />
                  <button
                    type="button"
                    className="led-dd-item"
                    onClick={() => {
                      setMoreOpen(false);
                      navigate(`/approvals?supplier=${selectedSupplierId}`);
                    }}
                  >
                    Approvals for this supplier
                  </button>
                  <div className="led-dd-sep" />
                  <button
                    type="button"
                    className="led-dd-item"
                    onClick={() => {
                      setExpanded(new Set([...entries, ...settledRows].map((row) => row.key)));
                      setMoreOpen(false);
                    }}
                  >
                    Expand all rows
                  </button>
                  <button
                    type="button"
                    className="led-dd-item"
                    onClick={() => {
                      setExpanded(new Set());
                      setMoreOpen(false);
                    }}
                  >
                    Collapse all rows
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="led-shell">
        {!selectedSupplierId && (
          <div className="led-empty" style={{ marginTop: 40 }}>
            <h4>Pick a supplier to open their khata</h4>
            <p>
              Goods in on the left, payments and returns on the right, with the balance stated above
              both.
            </p>
          </div>
        )}

        {error && (
          <div className="led-errbar">
            {error}
            <button type="button" className="led-btn led-btn-outline" onClick={reload}>
              Retry
            </button>
          </div>
        )}

        {selectedSupplierId && (
          <>
            <BalanceBridge
              supplier={supplier}
              totals={totals}
              loading={loadingSupplier}
              canEdit={canCreate}
              nangMode={nangMode}
              onAddEntry={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
              onRecordSettlement={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
              onOpenCalculation={() => setCalcOpen(true)}
            />

            {canApprove && <ApprovalBand supplierId={selectedSupplierId} onChanged={reload} />}

            <div className="led-mobtabs" role="tablist" aria-label="Ledger column">
              <button
                type="button"
                role="tab"
                aria-selected={mobileColumn === 'entries'}
                className={mobileColumn === 'entries' ? 'on' : ''}
                onClick={() => setMobileColumn('entries')}
              >
                {nangMode ? 'Work in' : 'Goods in'} <span className="cnt">{entries.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileColumn === 'settled'}
                className={mobileColumn === 'settled' ? 'on' : ''}
                onClick={() => setMobileColumn('settled')}
              >
                Settled out <span className="cnt">{settledRows.length}</span>
              </button>
            </div>

            {currentFirmId === 'IE1' && (
              <div className="led-noteline" style={{ marginTop: 10 }}>
                {isAdmin ? (
                  <>
                    Owner-wide view. As an admin you can edit and delete rows marked <b>NJ</b> from
                    here; those writes are recorded as cross-firm.
                  </>
                ) : (
                  <>
                    Owner-wide view. Rows marked <b>NJ</b> can be read here but not changed. Switch
                    firm to edit or delete them.
                  </>
                )}
              </div>
            )}

            <div className="led-columns">
              <LedgerColumn
                id="entries"
                title={nangMode ? 'Work in' : 'Goods in'}
                subtitle={
                  nangMode
                    ? 'Nang setting & goods from this supplier'
                    : 'Jewellery entries from this supplier'
                }
                count={visibleEntries.length}
                fineTotal={entryColumnFine}
                cashTotal={entryColumnCash}
                hideFine={nangMode}
                addLabel={nangMode ? 'Add nang entry' : 'Add jewellery entry'}
                onAdd={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
                searchValue={entrySearch}
                onSearchChange={setEntrySearch}
                searchPlaceholder="Search entry id, item, note…"
                chips={[]}
                activeChip="all"
                onChipChange={() => {}}
                sortMode={sortMode.entries}
                onSortModeChange={(mode) => setSortMode('entries', mode)}
                onResetOrder={() => resetOrder('entries')}
                loading={loading}
                emptyTitle={entries.length === 0 ? 'No entries yet' : 'No entries match'}
                emptyText={
                  entries.length === 0
                    ? nangMode
                      ? 'Add the first nang entry for this supplier.'
                      : 'Add the first jewellery entry for this supplier.'
                    : 'Clear the search to see every entry.'
                }
                notice="Two independent streams, newest first. Payments are not matched to individual entries."
                active={mobileColumn === 'entries'}
              >
                {visibleEntries.map((row, index) => (
                  <div key={row.key} data-led-entry={row.id}>
                    <EntryRow
                      row={row}
                      nangMode={nangMode}
                      expanded={expanded.has(row.key)}
                      onToggle={() => toggleRow(row.key)}
                      onMove={(direction) => moveEntry(row, direction)}
                      canMoveUp={index > 0 && !filtersActive}
                      canMoveDown={index < visibleEntries.length - 1 && !filtersActive}
                      reorderDisabled={reordering || filtersActive}
                      onEdit={() => setEditEntry(row)}
                      onDelete={() => deleteEntry(row)}
                      onAttach={() => openAttach(row, 'entry')}
                      onOpenVoucher={(url, kind, idx) =>
                        openImage(url, `${row.shortId} · ${kind} ${idx + 1}`)
                      }
                      onDateSave={saveEntryDate(row)}
                      onReturnItem={() =>
                        navigate(`/supplier-returns?entry=${row.id}&supplier=${selectedSupplierId}`)
                      }
                      onSettle={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
                      onOpenSource={() => navigate(`/jewellery-entry?id=${row.id}`)}
                      onCopyId={() => copyId(row.shortId)}
                      dateDisabled={!isAdmin || row.status === 'pending'}
                      actionDisabled={row.status === 'pending'}
                      highlighted={highlight === row.id}
                      locked={isLockedRow(row)}
                    />
                  </div>
                ))}
              </LedgerColumn>

              <LedgerColumn
                id="settled"
                title="Settled out"
                subtitle="Payments and returns"
                count={visibleSettled.length}
                fineTotal={settledColumnFine}
                cashTotal={settledColumnCash}
                hideFine={nangMode}
                addLabel="Add settlement or return"
                menuItems={[
                  {
                    label: 'Record settlement',
                    icon: <IndianRupee className="led-ic led-ic-sm" />,
                    onClick: () => navigate(`/settlement?supplier=${selectedSupplierId}`),
                  },
                  {
                    label: 'Supplier return',
                    icon: <Undo2 className="led-ic led-ic-sm" />,
                    onClick: () => navigate(`/supplier-returns?supplier=${selectedSupplierId}`),
                  },
                ]}
                searchValue={settledSearch}
                onSearchChange={setSettledSearch}
                searchPlaceholder="Search reference, courier, note…"
                chips={(nangMode
                  ? SORTED_KINDS.filter((chip) => NANG_KIND_IDS.includes(chip.id))
                  : SORTED_KINDS
                ).map((chip) => ({
                  ...chip,
                  count:
                    chip.id === 'all'
                      ? settledRows.length
                      : settledRows.filter((row) => row.kind === chip.id).length,
                }))}
                activeChip={kindChip}
                onChipChange={setKindChip}
                sortMode={sortMode.settled}
                onSortModeChange={(mode) => setSortMode('settled', mode)}
                onResetOrder={() => resetOrder('settled')}
                loading={loading}
                emptyTitle={settledRows.length === 0 ? 'Nothing settled yet' : 'No rows match'}
                emptyText={
                  settledRows.length === 0
                    ? 'Record a settlement or a return and it will appear here.'
                    : 'Try a different type or clear the search.'
                }
                active={mobileColumn === 'settled'}
              >
                {visibleSettled.map((row, index) => (
                  <div key={row.key} data-led-settlement={row.id}>
                    <SettlementRow
                      row={row}
                      expanded={expanded.has(row.key)}
                      onToggle={() => toggleRow(row.key)}
                      onMove={(direction) => moveSettled(row, direction)}
                      canMoveUp={index > 0 && !filtersActive}
                      canMoveDown={index < visibleSettled.length - 1 && !filtersActive}
                      reorderDisabled={reordering || filtersActive}
                      onEdit={() => setEditSettlement(row)}
                      onDelete={() =>
                        row.kind === 'ret' ? deleteReturn(row) : deleteSettlement(row)
                      }
                      onAttach={() =>
                        openAttach(row, row.kind === 'ret' ? 'entry' : 'settlement')
                      }
                      onOpenVoucher={(url, kind, idx) =>
                        openImage(url, `${row.shortId} · ${kind} ${idx + 1}`)
                      }
                      onDownloadPdf={() => downloadRowPdf(row)}
                      onDateSave={
                        row.kind === 'ret' ? saveReturnDate(row) : saveSettlementDate(row)
                      }
                      onJumpToEntry={jumpToEntry}
                      onCopyId={() => copyId(row.shortId)}
                      dateDisabled={!isAdmin}
                      actionDisabled={false}
                      highlighted={highlight === row.id}
                      locked={isLockedRow(row)}
                    />
                  </div>
                ))}
              </LedgerColumn>
            </div>

            <div className="led-footnote">
              <span>
                Left and right are independent streams. A payment clears the running balance, not a
                specific delivery, so rows are never matched or drawn together. Returns sit on the
                right because they reduce what you owe, exactly like a payment does.
              </span>
            </div>
          </>
        )}
      </div>

      {/* ── overlays ─────────────────────────────────────────────────── */}
      {imageModal.open && (
        <ImageModal
          imageUrl={imageModal.url}
          title={imageModal.title}
          onClose={() => setImageModal({ open: false, url: '', title: '' })}
        />
      )}

      <ConfirmDialog
        open={confirm.open}
        onOpenChange={(open) => setConfirm((prev) => ({ ...prev, open }))}
        title={confirm.title}
        description={confirm.description}
        onConfirm={confirm.onConfirm}
        confirmText={confirm.confirmText}
        confirmVariant={confirm.confirmVariant}
      />

      <CalculationDrawer
        open={calcOpen}
        onClose={() => setCalcOpen(false)}
        totals={totals}
        supplier={supplier}
      />

      <EntryEditDialog
        open={Boolean(editEntry)}
        entry={editEntry}
        entryId={editEntry?.id}
        supplierId={selectedSupplierId}
        supplierName={supplier?.name}
        nangMode={nangMode}
        onClose={() => setEditEntry(null)}
        onSaved={reload}
      />

      <SettlementEditDialog
        open={Boolean(editSettlement)}
        settlement={editSettlement}
        supplierId={selectedSupplierId}
        supplierName={supplier?.name}
        onClose={() => setEditSettlement(null)}
        onSaved={reload}
      />

      <Dialog open={Boolean(attach)} onOpenChange={(next) => !next && setAttach(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Attach voucher or photos</DialogTitle>
          </DialogHeader>
          <div style={{ display: 'grid', gap: 14, marginTop: 8 }}>
            <p style={{ fontSize: 13, color: 'var(--led-ink-soft)', margin: 0 }}>
              {attach?.target?.shortId} · images are compressed before upload.
            </p>
            <input
              ref={attachInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => setAttachFiles(Array.from(event.target.files || []))}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="led-btn led-btn-outline"
                onClick={() => setAttach(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="led-btn led-btn-wine"
                disabled={!attachFiles.length || attaching}
                onClick={uploadAttachments}
              >
                <Upload className="led-ic led-ic-sm" />
                {attaching ? 'Uploading…' : `Upload ${attachFiles.length || ''}`}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LedgerViewV2;
