import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Download,
  Home,
  KeyRound,
  Loader2,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import { get } from '../../../utils/api';
import { fmtNumber, todaySlug } from '../lib/format';
import { BTN_PRIMARY, BTN_SECONDARY, SURFACE_SOFT } from '../theme';

function CheckCard({ icon: Icon, label, value, ok, note, muted = false }) {
  const tone = muted
    ? 'border-[#E7DCC6] bg-white text-[#5B4A3E]'
    : ok
      ? 'border-[#C9DCC5] bg-[#F3F8F0] text-[#2F5B2A]'
      : 'border-[#E6CFA8] bg-[#FBF3E4] text-[#7A4A0B]';
  return (
    <div className={`rounded-2xl border px-3 py-2.5 ${tone}`}>
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{fmtNumber(value)}</div>
      {note && <p className="mt-0.5 text-[11px] leading-4 opacity-80">{note}</p>}
    </div>
  );
}

export default function MailingExportDialog({ open, onOpenChange }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    get('/customer-mailing-list', {
      params: { format: 'json' },
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response.data || null);
        setError('');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(err?.sanitizedMessage || 'Could not load the mailing list');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open]);

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    setError('');
    const controller = new AbortController();
    try {
      const response = await get('/customer-mailing-list', {
        params: { format: 'zip' },
        responseType: 'blob',
        signal: controller.signal,
      });
      const blob = new Blob([response.data], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `customer-mailing-labels-${todaySlug()}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (!err?.name?.includes('Cancel')) {
        setError(err?.sanitizedMessage || 'Could not build the label ZIP');
      }
    } finally {
      setDownloading(false);
    }
  };

  const checks = data?.checks || {};
  const duplicateKeys = Number(checks.duplicate_address_keys || 0);
  const duplicateMembers = Number(checks.duplicate_members || 0);
  const missingMembers = Number(checks.missing_members || 0);
  const splits = Number(checks.family_address_conflicts || 0);
  const addressNeeded = Number(data?.address_needed || 0);
  const printable = Math.max(0, Number(data?.total || 0) - Number(data?.address_needed_cards || 0));
  const preview = Array.isArray(data?.preview) ? data.preview : [];
  const ready = Boolean(data) && !loading;
  const blocked = duplicateKeys > 0 || duplicateMembers > 0 || missingMembers > 0;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/45 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-[620px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                Export mailing labels
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                One card per address. A household with two different streets gets one
                card per street. Profiles without a street stay in address_needed.csv
                and never appear on the label sheet.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close mailing export">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {loading && (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#7E6C5C]">
                <Loader2 className="h-4 w-4 animate-spin text-[#B58A3A]" aria-hidden="true" />
                Building the label list…
              </div>
            )}

            {!loading && error && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#DCC3C3] bg-[#F8EEEE] px-3.5 py-3 text-sm text-[#8A1414]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {!loading && data && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <CheckCard
                    icon={KeyRound}
                    label="Duplicate addresses"
                    value={duplicateKeys}
                    ok={duplicateKeys === 0}
                    note={duplicateKeys === 0 ? 'Every address has one card' : 'Two cards share an address'}
                  />
                  <CheckCard
                    icon={Users}
                    label="Duplicate people"
                    value={duplicateMembers}
                    ok={duplicateMembers === 0}
                    note={duplicateMembers === 0 ? 'Nobody appears twice' : 'A customer is on two cards'}
                  />
                  <CheckCard
                    icon={MapPin}
                    label="Address needed"
                    value={addressNeeded}
                    ok={addressNeeded === 0}
                    muted={addressNeeded === 0}
                    note={addressNeeded === 0 ? 'All cards are mailable' : 'Listed in address_needed.csv'}
                  />
                  <CheckCard
                    icon={Home}
                    label="Households split"
                    value={splits}
                    ok={splits === 0}
                    note={splits === 0 ? 'One address per household' : 'Members at two streets got one card each'}
                  />
                </div>

                {missingMembers > 0 && (
                  <p className="mt-2 rounded-xl border border-[#DCC3C3] bg-[#F8EEEE] px-3 py-2 text-[11px] text-[#8A1414]">
                    {fmtNumber(missingMembers)} people are missing from the cards. Do not print this export; tell the developer.
                  </p>
                )}

                <div className={`mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[11px] text-[#5B4A3E] ${SURFACE_SOFT} px-3 py-2`}>
                  <span><strong className="text-sm text-[#1F1612]">{fmtNumber(printable)}</strong> printable labels</span>
                  <span><strong className="text-sm text-[#1F1612]">{fmtNumber(data.total)}</strong> addresses</span>
                  <span><strong className="text-sm text-[#1F1612]">{fmtNumber(data.people_on_cards)}</strong> people</span>
                  <span className="text-[#7E6C5C]">labels.csv · address_needed.csv · summary.txt</span>
                </div>

                {preview.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#7E6C5C]">
                      First {preview.length} of {fmtNumber(data.total)} cards
                    </p>
                    <ul className="divide-y divide-[#EFE6D6] overflow-hidden rounded-xl border border-[#E7DCC6] bg-white">
                      {preview.map((card) => (
                        <li key={card.card_no} className="flex items-start gap-3 px-3 py-2">
                          <span className="mt-0.5 grid h-6 min-w-6 place-items-center rounded-full bg-[#F0E8D6] px-1 text-[10px] font-semibold text-[#5B4A3E]">
                            {card.card_no}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-[#1F1612]">
                              {card.recipient || 'Unnamed customer'}
                              {card.member_count > 1 ? ` +${card.member_count - 1}` : ''}
                            </span>
                            <span className="block truncate text-[11px] text-[#7E6C5C]">
                              {[card.line1, card.line2, card.pincode].filter(Boolean).join(', ') || 'No address on file'}
                            </span>
                          </span>
                          {card.needs_street && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E6CFA8] bg-[#FBF3E4] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#7A4A0B]">
                              Needs street
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E7DCC6] bg-[#FFFDF8] px-5 py-3">
            <Dialog.Close asChild>
              <button type="button" className={BTN_SECONDARY} disabled={downloading}>
                Close
              </button>
            </Dialog.Close>
            <button
              type="button"
              className={BTN_PRIMARY}
              onClick={download}
              disabled={!ready || downloading || blocked}
              title={blocked ? 'Resolve the duplicate or missing-person checks first' : undefined}
            >
              {downloading
                ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                : <Download className="h-4 w-4" aria-hidden="true" />}
              {downloading ? 'Preparing ZIP…' : 'Download ZIP'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
