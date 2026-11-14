import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Search, UserRound, X } from 'lucide-react';
import { get } from '../../../utils/api';
import { useDebouncedValue } from '../hooks/useDirectory';
import { cityLabel, fmtPhone, initials } from '../lib/format';
import { mergeTargets } from '../lib/profileActions';
import { BTN_SECONDARY, FIELD } from '../theme';

export default function MergeCustomerDialog({ open, onOpenChange, customer, onChosen }) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState('');
  const debounced = useDebouncedValue(query, 250);

  // Start on the given name: the likely duplicate is usually the same person
  // typed twice, not a record in a different part of the alphabet.
  useEffect(() => {
    if (!open) return;
    setQuery(String(customer?.name || '').trim().split(/\s+/)[0] || '');
    setRows([]);
    setError('');
    setPicking('');
  }, [open, customer?.id, customer?.name]);

  useEffect(() => {
    if (!open) return undefined;
    const term = debounced.trim();
    if (term.length < 2) {
      setRows([]);
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    get('/customers/directory', {
      params: { q: term, view: 'all', page_size: 8, sort: 'name', direction: 'asc' },
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        setRows(mergeTargets(response.data?.items || [], customer?.id));
        setError('');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err?.sanitizedMessage || 'Could not search customers');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, debounced, customer?.id]);

  const choose = (row) => {
    if (picking) return;
    setPicking(row.id);
    onChosen?.(row);
  };

  const term = debounced.trim();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/45 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                Merge with another customer
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                Pick the record for {customer?.name || 'this customer'}. You choose which profile to keep on the next screen.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close merge search">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="px-5 pt-4">
            <label className="relative block">
              <span className="sr-only">Search customers to merge</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E6C5C]" aria-hidden="true" />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, phone, father or city"
                className={`${FIELD} pl-9`}
                aria-label="Search customers to merge"
              />
            </label>
            <p className="mt-1.5 text-[11px] leading-4 text-[#7E6C5C]">
              The server only merges records it can verify as the same person. Different names or father names are refused.
            </p>
          </div>

          <div className="min-h-[150px] overflow-y-auto px-5 py-3">
            {loading && <div className="py-8 text-center text-[11px] text-[#7E6C5C]">Searching...</div>}
            {!loading && error && (
              <div role="alert" className="rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}
              </div>
            )}
            {!loading && !error && term.length < 2 && (
              <div className="py-8 text-center text-[11px] text-[#7E6C5C]">Type at least two characters.</div>
            )}
            {!loading && !error && term.length >= 2 && rows.length === 0 && (
              <div className="py-8 text-center text-[11px] text-[#7E6C5C]">No customer matches “{term}”.</div>
            )}
            {!loading && !error && rows.length > 0 && (
              <ul className="space-y-1.5">
                {rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => choose(row)}
                      disabled={Boolean(picking)}
                      className="flex w-full items-center gap-3 rounded-[14px] border border-[#E7DCC6] bg-white px-3 py-2.5 text-left transition-colors hover:border-[#B58A3A] hover:bg-[#FBF8F1] disabled:cursor-wait disabled:opacity-60"
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F0E8D6] text-[11px] font-semibold text-[#5C0E1B]">
                        {initials(row.name) || <UserRound className="h-4 w-4" aria-hidden="true" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-[#1F1612]">{row.name}</span>
                        <span className="block truncate text-[11px] text-[#7E6C5C]">
                          {row.phone_valid && row.contact ? fmtPhone(row.contact) : 'No phone'} · {cityLabel(row)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-[11px] text-[#7E6C5C]">
                        <span className="block font-mono text-[#2B1B12]">{row.total_invoices || row.legacy_invoice_count || 0}</span>
                        bills
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <span className="text-[11px] text-[#7E6C5C]">Nothing is merged until you confirm on the next screen.</span>
            <Dialog.Close asChild>
              <button type="button" className={BTN_SECONDARY}>Cancel</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}