import React, { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeftRight, Clock, History, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { get, post } from '../../../utils/api';
import { fmtDate } from '../lib/format';
import { BTN_DANGER, BTN_GHOST, HAIRLINE, SURFACE_SOFT } from '../theme';

function fmtWhen(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${fmtDate(value, { long: true })}, ${date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function collectionLabel(name) {
  const words = String(name || '').replace(/_/g, ' ');
  return words;
}

function movedEntries(row) {
  return Object.entries(row?.moved_counts || {}).filter(([, count]) => count > 0);
}

export default function MergeHistoryDialog({ open, onOpenChange, onChanged }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [undoing, setUndoing] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return get('/customer-merges', { params: { limit: 50 } })
      .then((response) => {
        setRows(response.data?.items || []);
      })
      .catch((err) => {
        setError(err?.sanitizedMessage || 'Could not load merge history');
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!open) return;
    setRows([]);
    setError('');
    setUndoing('');
    load();
  }, [open, load]);

  const undo = (row) => {
    if (undoing || row.undone_at) return;
    const names = (row.duplicates || []).map((dup) => dup.name).filter(Boolean).join(', ');
    const confirmed = window.confirm(
      `Undo this merge?\n\n${names || 'The removed record'} will be restored as a separate customer and the references recorded at merge time will move back to it. Changes made only to ${row.keeper_name || 'the keeper'} after the merge are kept as they are.`,
    );
    if (!confirmed) return;
    setUndoing(row.id);
    post(`/customer-merges/${row.id}/undo`)
      .then(() => {
        toast.success('Merge undone');
        onChanged?.();
        return load();
      })
      .catch((err) => {
        toast.error(err?.sanitizedMessage || 'Could not undo the merge');
      })
      .finally(() => {
        setUndoing('');
      });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/45 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-[620px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                <History className="h-4 w-4 text-[#B58A3A]" aria-hidden="true" />
                Merge history
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                Merges made from this screen are recorded here. Undo restores the removed record and the references that were moved at merge time.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close merge history">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="min-h-[180px] flex-1 overflow-y-auto px-5 py-4">
            {loading && (
              <div className="py-10 text-center text-[11px] text-[#7E6C5C]">Loading merges...</div>
            )}

            {!loading && error && (
              <div role="alert" className="rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}
                <button type="button" onClick={load} className={`${BTN_GHOST} ml-2 underline`}>
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && rows.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-[#F0E8D6] text-[#7E6C5C]">
                  <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="text-[13px] font-semibold text-[#1F1612]">No merges recorded yet</p>
                <p className="max-w-[320px] text-[11px] leading-5 text-[#7E6C5C]">
                  Merges made before this history existed were not recorded and cannot be undone here.
                </p>
              </div>
            )}

            {!loading && !error && rows.length > 0 && (
              <ul className="space-y-2.5">
                {rows.map((row) => {
                  const moved = movedEntries(row);
                  const undone = Boolean(row.undone_at);
                  return (
                    <li key={row.id} className={`${SURFACE_SOFT} border ${HAIRLINE} px-4 py-3`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#1F1612]">
                            <UserRound className="h-3.5 w-3.5 shrink-0 text-[#7E6C5C]" aria-hidden="true" />
                            <span className="truncate">Kept: {row.keeper_name || row.keeper_id}</span>
                          </div>
                          <div className="mt-1 text-[11px] leading-5 text-[#7E6C5C]">
                            Removed:{' '}
                            {(row.duplicates || []).length
                              ? (row.duplicates || []).map((dup) => dup.name || dup.id).join(', ')
                              : 'none recorded'}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7E6C5C]">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {fmtWhen(row.created_at)}
                            </span>
                            {row.created_by_username && (
                              <span>by {row.created_by_username}</span>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {moved.length > 0 ? moved.map(([name, count]) => (
                              <span
                                key={name}
                                className="inline-flex items-center gap-1 rounded-full border border-[#E7DCC6] bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.05em] text-[#5B4A3E]"
                              >
                                {count} {collectionLabel(name)}
                              </span>
                            )) : (
                              <span className="text-[10px] uppercase tracking-[0.05em] text-[#7E6C5C]">
                                No linked records moved
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {undone ? (
                            <span className="rounded-full border border-[#D8CDBB] bg-[#F0E8D6] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.05em] text-[#5B4A3E]">
                              Undone
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => undo(row)}
                              disabled={Boolean(undoing)}
                              className={BTN_DANGER}
                            >
                              {undoing === row.id ? 'Undoing...' : 'Undo'}
                            </button>
                          )}
                          {undone && row.undone_at && (
                            <span className="text-[10px] text-[#7E6C5C]">{fmtWhen(row.undone_at)}</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <span className="text-[11px] leading-4 text-[#7E6C5C]">
              Undo needs a confirmation and is recorded in the audit log.
            </span>
            <Dialog.Close asChild>
              <button type="button" className={BTN_GHOST}>Close</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}