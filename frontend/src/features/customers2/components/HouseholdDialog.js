import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Check, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { get, post } from '../../../utils/api';
import { useDebouncedValue } from '../hooks/useDirectory';
import { cityLabel, fmtPhone, initials, isValidPhone } from '../lib/format';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD } from '../theme';

export default function HouseholdDialog({ open, onOpenChange, customers = [], anchor = null, onLinked }) {
  const singleMode = Boolean(anchor && !customers.length);
  const members = useMemo(() => (singleMode ? [anchor] : customers), [singleMode, anchor, customers]);
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search, 260);
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSearch('');
      setResults([]);
      setPicked(null);
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !singleMode || debounced.trim().length < 2) {
      setResults([]);
      return undefined;
    }
    const controller = new AbortController();
    setSearching(true);
    get('/customers', {
      params: { search: debounced.trim(), page_size: 20, firm_id: 'NJ' },
      signal: controller.signal,
    })
      .then((response) => {
        const list = response.data?.customers || [];
        setResults(list.filter((item) => item.id !== anchor?.id).slice(0, 8));
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResults([]);
        if (error?.name !== 'CanceledError') setResults([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false);
      });
    return () => controller.abort();
  }, [open, singleMode, debounced, anchor?.id]);

  const selectedMembers = singleMode ? [anchor, picked].filter(Boolean) : members;
  const familyIds = selectedMembers.map((member) => member.family_id).filter(Boolean);
  const distinctFamilies = new Set(familyIds);
  const familyConflict = distinctFamilies.size > 1;
  const alreadyTogether = selectedMembers.length > 1
    && new Set(selectedMembers.map((member) => member.family_id || `new-${member.id}`)).size === 1
    && Boolean(familyIds.length);
  const canJoin = selectedMembers.length >= 2 && !familyConflict && !alreadyTogether && !busy;

  const resultConflict = (candidate) => {
    if (!singleMode || !anchor?.family_id || !candidate.family_id) return false;
    return anchor.family_id !== candidate.family_id;
  };

  const link = async () => {
    if (!canJoin) return;
    setBusy(true);
    try {
      const ids = selectedMembers.map((member) => member.id);
      await post('/customers/families/link', { customer_ids: ids });
      toast.success(`${ids.length} customers are now one household`);
      onOpenChange(false);
      onLinked?.();
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not join this household');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-[540px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                {singleMode ? 'Add to a household' : 'Join household'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                One WhatsApp campaign message is sent per household. Link only people who share a home.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close household dialog">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="overflow-y-auto px-5 py-4">
            <div className="space-y-1.5">
              {selectedMembers.map((member) => (
                <div key={member.id} className="flex items-center gap-2.5 rounded-xl border border-[#E7DCC6] bg-white px-2.5 py-2">
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F0E8D6] font-['Space_Grotesk'] text-[11px] font-semibold text-[#5C0E1B]">
                    {initials(member.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-[#1F1612]">{member.name}</div>
                    <div className="truncate text-[11px] text-[#7E6C5C]">
                      {[isValidPhone(member.contact) ? fmtPhone(member.contact) : 'No number', cityLabel(member)].join(', ')}
                    </div>
                  </div>
                  {member.family_id && <span className="rounded-full border border-[#E7DCC6] bg-[#FBF8F1] px-1.5 py-0.5 text-[11px] font-semibold text-[#7E6C5C]">Household</span>}
                  {singleMode && picked?.id === member.id && (
                    <button type="button" onClick={() => setPicked(null)} className="text-[11px] font-medium text-[#8A1414] hover:underline">Remove</button>
                  )}
                </div>
              ))}
            </div>

            {singleMode && (
              <div className="mt-4">
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7E6C5C]">Find the other person</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E6C5C]" aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      className={`${FIELD} pl-9`}
                      placeholder="Search name or phone"
                      autoFocus
                    />
                  </div>
                </label>

                {searching && <div className="mt-2 text-[11px] text-[#7E6C5C]">Searching...</div>}
                {!searching && debounced.trim().length >= 2 && results.length === 0 && (
                  <div className="mt-2 text-[11px] text-[#7E6C5C]">No matching customer. Check the spelling or search by phone.</div>
                )}
                <div className="mt-2 space-y-1">
                  {results.map((candidate) => {
                    const conflict = resultConflict(candidate);
                    const isAlready = anchor?.family_id && candidate.family_id === anchor.family_id;
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        disabled={conflict || isAlready}
                        onClick={() => setPicked(candidate)}
                        className="flex w-full items-center gap-2.5 rounded-xl border border-[#E7DCC6] bg-white px-2.5 py-2 text-left transition-colors hover:border-[#B58A3A] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F0E8D6] text-[11px] font-semibold text-[#5C0E1B]">
                          {initials(candidate.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12px] font-semibold text-[#1F1612]">{candidate.name}</div>
                          <div className="truncate text-[11px] text-[#7E6C5C]">
                            {[candidate.contact ? fmtPhone(candidate.contact) : 'No number', cityLabel(candidate)].join(', ')}
                          </div>
                          {conflict && <div className="mt-0.5 text-[11px] font-medium text-[#8A1414]">Already in a different household</div>}
                          {isAlready && <div className="mt-0.5 text-[11px] font-medium text-[#7A5A12]">Already in this household</div>}
                        </div>
                        {picked?.id === candidate.id && <Check className="h-4 w-4 text-[#1F6A3F]" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {alreadyTogether && (
              <div className="mt-4 flex gap-2 rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2 text-[11px] leading-4 text-[#5B4A3E]">
                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B58A3A]" aria-hidden="true" />
                These people are already in the same household.
              </div>
            )}
            {familyConflict && (
              <div className="mt-4 flex gap-2 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] leading-4 text-[#8A1414]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                This selection contains people from different households. Remove one of them, or use the Families page to move a whole household together.
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <span className="text-[11px] text-[#7E6C5C]">{selectedMembers.length} selected</span>
            <div className="flex gap-2">
              <Dialog.Close asChild>
                <button type="button" className={BTN_SECONDARY} disabled={busy}>Cancel</button>
              </Dialog.Close>
              <button type="button" onClick={link} disabled={!canJoin} className={BTN_PRIMARY}>
                {busy ? 'Linking...' : 'Join household'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
