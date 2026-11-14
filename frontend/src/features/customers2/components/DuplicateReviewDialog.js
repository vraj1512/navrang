import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, ArrowRight, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { post } from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import TagChips from './TagChips';
import { cityLabel, fmtDate, fmtPhone, initials } from '../lib/format';
import { BTN_PRIMARY, BTN_SECONDARY } from '../theme';

const FIELD_LABELS = {
  prefix: 'Prefix',
  contact: 'Phone',
  father_name: 'Father name',
  address: 'Address',
  city: 'City',
  state: 'State',
  village: 'Village',
  pincode: 'PIN code',
  aadhar: 'Aadhar',
  pan: 'PAN',
  gstin: 'GSTIN',
  business_name: 'Business name',
  religion: 'Religion',
  caste: 'Caste',
  family_id: 'Household',
  firm_id: 'Firm',
};

function samePhone(a, b) {
  const left = String(a?.contact || '').replace(/\D/g, '').slice(-10);
  const right = String(b?.contact || '').replace(/\D/g, '').slice(-10);
  return Boolean(left && right && left === right);
}

function ComparisonRow({ label, left, right, conflict }) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-2 border-t border-[#EFE6D6] py-1.5 text-[11px] first:border-t-0">
      <span className="text-[#7E6C5C]">{label}</span>
      <div className="grid grid-cols-2 gap-2">
        <span className={`min-w-0 break-words ${conflict ? 'font-semibold text-[#8A1414]' : 'text-[#1F1612]'}`}>{left || <span className="text-[#7E6C5C]">Not recorded</span>}</span>
        <span className={`min-w-0 break-words ${conflict ? 'font-semibold text-[#8A1414]' : 'text-[#1F1612]'}`}>{right || <span className="text-[#7E6C5C]">Not recorded</span>}</span>
      </div>
    </div>
  );
}

function MemberColumn({ member, keeper, onKeep, conflict }) {
  const selected = keeper?.id === member.id;
  return (
    <button
      type="button"
      onClick={() => onKeep(member.id)}
      className={`min-w-0 rounded-[14px] border p-3 text-left transition-colors ${
        selected ? 'border-[#5C0E1B] bg-[#FBF3E2] ring-1 ring-[#5C0E1B]' : 'border-[#E7DCC6] bg-white hover:border-[#B58A3A]'
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F0E8D6] text-[11px] font-semibold text-[#5C0E1B]">
          {initials(member.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-[#1F1612]">{member.name}</div>
          <div className="truncate text-[11px] text-[#7E6C5C]">{member.middle_name ? `Middle: ${member.middle_name}` : 'No middle name'}</div>
        </div>
        <span className={`rounded-full border px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.06em] ${
          selected ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]' : 'border-[#E7DCC6] bg-[#FBF8F1] text-[#7E6C5C]'
        }`}>
          {selected ? 'Keeper' : 'Keep'}
        </span>
      </div>
      <div className="mt-2">
        <TagChips autoTags={member.auto_tags} tags={member.tags || []} max={3} size="xs" />
      </div>
      <div className="mt-2 space-y-1 text-[11px] text-[#5B4A3E]">
        <div className="font-mono">{member.phone_valid ? fmtPhone(member.contact) : 'No number'}</div>
        <div>{member.father_name ? `S/o ${member.father_name}` : 'Father not recorded'}</div>
        <div className="line-clamp-2">{member.address || 'Address not recorded'}</div>
        <div>{cityLabel(member)}</div>
        <div className="grid grid-cols-2 gap-1 pt-1 font-mono text-[11px]">
          <span>{member.legacy_invoice_count || 0} old bills</span>
        </div>
        <div className="text-[11px] text-[#7E6C5C]">{member.legacy_last_invoice_date ? `Last old bill ${fmtDate(member.legacy_last_invoice_date)}` : 'No old bill date'}</div>
        {member.source_note && <div className="line-clamp-2 text-[11px] text-[#8A7565]" title={member.source_note}>{member.source_note}</div>}
      </div>
    </button>
  );
}

export default function DuplicateReviewDialog({ open, onOpenChange, group, onMerged }) {
  const members = useMemo(() => group?.members || [], [group]);
  const manual = Boolean(group?.manual);
  const { isAdmin } = useAuth();
  const [keeperId, setKeeperId] = useState('');
  const [allowDifferentPhones, setAllowDifferentPhones] = useState(false);
  const [weakOverride, setWeakOverride] = useState(false);
  const [serverOverride, setServerOverride] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && members.length) {
      setKeeperId(group?.keeper_suggestion || members[0]?.id || '');
      setAllowDifferentPhones(false);
      setWeakOverride(false);
      setServerOverride(false);
      setConfirmed(false);
      setBusy(false);
      setError('');
    }
  }, [open, group, members]);

  const keeper = members.find((member) => member.id === keeperId) || members[0];
  const duplicates = members.filter((member) => member.id !== keeper?.id);
  const phoneConflict = Boolean(
    keeper && duplicates.some((member) => member.phone_valid && keeper.phone_valid && !samePhone(member, keeper)),
  );
  const alreadyFamily = Boolean(group?.already_family);
  const pair = duplicates.length === 1 ? duplicates[0] : null;
  const norm = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const sharedFather = Boolean(norm(keeper?.father_name)) && norm(keeper?.father_name) === norm(pair?.father_name);
  const sharedAddress = Boolean(norm(keeper?.address)) && norm(keeper?.address) === norm(pair?.address);
  const weakEvidence = manual && Boolean(pair) && !samePhone(keeper, pair) && !sharedFather && !sharedAddress;
  const needsOverride = Boolean(pair) && (weakEvidence || serverOverride);
  const canMerge = Boolean(
    keeper && duplicates.length && confirmed && !alreadyFamily
    && (!phoneConflict || allowDifferentPhones)
    && (!needsOverride || (weakOverride && isAdmin())),
  );

  const moves = useMemo(() => {
    if (!keeper) return [];
    const fields = new Set();
    duplicates.forEach((duplicate) => {
      Object.keys(FIELD_LABELS).forEach((field) => {
        if (!keeper[field] && duplicate[field]) fields.add(field);
      });
    });
    return Array.from(fields).map((field) => FIELD_LABELS[field]);
  }, [keeper, duplicates]);

  const merge = async () => {
    if (!canMerge) return;
    setBusy(true);
    setError('');
    try {
      const response = await post('/customers/merge', {
        keeper_id: keeper.id,
        duplicate_ids: duplicates.map((member) => member.id),
        allow_different_phones: phoneConflict ? allowDifferentPhones : false,
        allow_weak_match: needsOverride ? weakOverride : false,
      });
      toast.success(`Merged into ${keeper.name}`);
      onOpenChange(false);
      onMerged?.(response.data);
    } catch (err) {
      const message = err?.sanitizedMessage || err?.response?.data?.detail || 'The merge was refused';
      const text = typeof message === 'string' ? message : 'The merge was refused';
      setError(text);
      if (/not enough matching evidence/i.test(text)) setServerOverride(true);
    } finally {
      setBusy(false);
    }
  };

  if (!group) return null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/45 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-[780px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                {manual ? 'Merge customers' : 'Review duplicate'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                {manual
                  ? 'Choose the profile to keep. The other record is soft-deleted, never erased, and its bills and notes move to the keeper.'
                  : 'Choose the profile to keep. The other record is soft-deleted, never erased, and its references move to the keeper.'}
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close duplicate review">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="overflow-y-auto px-5 py-4">
            {error && (
              <div role="alert" className="mb-3 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}
              </div>
            )}
            {alreadyFamily && (
              <div className="mb-3 flex gap-2 rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2 text-[11px] leading-4 text-[#5B4A3E]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B58A3A]" aria-hidden="true" />
                These records already share a household. Merge is disabled. Use the Families page if the link is wrong.
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {members.map((member) => (
                <MemberColumn
                  key={member.id}
                  member={member}
                  keeper={keeper}
                  onKeep={setKeeperId}
                  conflict={phoneConflict && member.phone_valid && keeper?.phone_valid && !samePhone(member, keeper)}
                />
              ))}
            </div>

            <div className="mt-3 rounded-[14px] border border-[#E7DCC6] bg-[#FBF8F1] p-3">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">What moves into {keeper?.name}</div>
              <div className="mt-1.5 text-[11px] leading-5 text-[#5B4A3E]">
                {moves.length ? `Fills empty fields: ${moves.join(', ')}.` : 'No empty fields need filling.'}
              </div>
              <div className="mt-1 text-[11px] leading-5 text-[#5B4A3E]">
                Old bills become {duplicates.reduce((sum, member) => sum + (member.legacy_invoice_count || 0), keeper?.legacy_invoice_count || 0)}.
                Invoices, orders, advances, debits, installments, CRM notes, sales entries, and settlements move to the keeper.
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Side by side</div>
              <div className="rounded-xl border border-[#E7DCC6] bg-white px-3 py-1.5">
                <ComparisonRow label="Phone" left={members[0]?.phone_valid ? fmtPhone(members[0]?.contact) : 'No number'} right={members[1]?.phone_valid ? fmtPhone(members[1]?.contact) : 'No number'} conflict={phoneConflict} />
                <ComparisonRow label="Father" left={members[0]?.father_name} right={members[1]?.father_name} />
                <ComparisonRow label="Address" left={members[0]?.address} right={members[1]?.address} />
                <ComparisonRow label="City" left={cityLabel(members[0] || {})} right={cityLabel(members[1] || {})} />
                <ComparisonRow label="Household" left={members[0]?.family_id ? 'Linked' : 'Not linked'} right={members[1]?.family_id ? 'Linked' : 'Not linked'} />
                <ComparisonRow label="Old bills" left={String(members[0]?.legacy_invoice_count || 0)} right={String(members[1]?.legacy_invoice_count || 0)} />
                <ComparisonRow label="Last old bill" left={members[0]?.legacy_last_invoice_date ? fmtDate(members[0].legacy_last_invoice_date) : ''} right={members[1]?.legacy_last_invoice_date ? fmtDate(members[1].legacy_last_invoice_date) : ''} />
              </div>
            </div>

            {phoneConflict && (
              <div className="mt-3 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] p-3">
                <div className="flex gap-2 text-[11px] leading-4 text-[#8A1414]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  These records have different phone numbers. Confirm only if both numbers belong to the same person.
                </div>
                <label className="mt-2 flex items-start gap-2 text-[11px] text-[#5B4A3E]">
                  <input
                    type="checkbox"
                    checked={allowDifferentPhones}
                    onChange={(event) => setAllowDifferentPhones(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#CFC1AB] accent-[#5C0E1B]"
                  />
                  I checked both numbers. They belong to the same person.
                </label>
              </div>
            )}

            {needsOverride && (
              <div className="mt-3 rounded-xl border border-[#E3D3AE] bg-[#FBF6E7] p-3">
                <div className="flex gap-2 text-[11px] leading-4 text-[#7A5A14]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {weakEvidence
                      ? 'These records share no phone number, father name or address, so the server sees not enough evidence that they are one person.'
                      : 'The server refused this pair because it could not confirm they are the same person.'}
                  </span>
                </div>
                {isAdmin() ? (
                  <label className="mt-2 flex items-start gap-2 text-[11px] text-[#5B4A3E]">
                    <input
                      type="checkbox"
                      checked={weakOverride}
                      onChange={(event) => {
                        setWeakOverride(event.target.checked);
                        setError('');
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-[#CFC1AB] accent-[#5C0E1B]"
                    />
                    I checked both profiles with the customer. Merge them anyway.
                  </label>
                ) : (
                  <p className="mt-2 text-[11px] font-medium text-[#8A1414]">
                    Only an admin can approve this merge. Ask an admin to review this pair.
                  </p>
                )}
              </div>
            )}

            <label className="mt-3 flex items-start gap-2 rounded-xl border border-[#E7DCC6] bg-white px-3 py-2.5 text-[11px] leading-5 text-[#5B4A3E]">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#CFC1AB] accent-[#5C0E1B]"
              />
              I reviewed both records. Keep {keeper?.name} and merge the other {duplicates.length === 1 ? 'profile' : 'profiles'} into it.
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <span className="inline-flex items-center gap-1 text-[11px] text-[#7E6C5C]">
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
              No hard delete. This can be audited.
            </span>
            <div className="flex gap-2">
              <Dialog.Close asChild>
                <button type="button" className={BTN_SECONDARY} disabled={busy}>Cancel</button>
              </Dialog.Close>
              <button type="button" onClick={merge} disabled={!canMerge || busy} className={BTN_PRIMARY}>
                <Check className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Merging...' : needsOverride ? 'Merge anyway' : `Merge into ${keeper?.name?.split(' ')[0] || 'keeper'}`}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
