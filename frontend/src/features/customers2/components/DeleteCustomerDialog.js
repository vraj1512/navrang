import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, ShieldAlert, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { del, get } from '../../../utils/api';
import { canConfirmDelete, impactGroups, summarizeImpact } from '../lib/profileActions';
import { BTN_DANGER, BTN_SECONDARY, FIELD, FIELD_LABEL } from '../theme';

function Group({ title, rows, tone }) {
  if (!rows.length) return null;
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${tone}`}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.1em]">{title}</div>
      <p className="mt-1 text-[12px] leading-5">{summarizeImpact(rows)}.</p>
    </div>
  );
}

export default function DeleteCustomerDialog({ open, onOpenChange, customer, onDeleted }) {
  const [impact, setImpact] = useState(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [impactError, setImpactError] = useState('');
  const [typedName, setTypedName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const customerId = customer?.id;
  const customerName = customer?.name || '';

  useEffect(() => {
    if (!open || !customerId) return undefined;
    const controller = new AbortController();
    setImpact(null);
    setImpactError('');
    setTypedName('');
    setPassword('');
    setBusy(false);
    setError('');
    setLoadingImpact(true);
    get(`/customers/${customerId}/delete-impact`, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setImpact(response.data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setImpactError(err?.sanitizedMessage || 'Could not check what this profile owns');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingImpact(false);
      });
    return () => controller.abort();
  }, [open, customerId]);

  const ready = canConfirmDelete({ name: customerName, typedName, password, busy });
  const groups = impactGroups(impact);
  const nothingLinked = Boolean(impact) && groups.erased.length === 0 && groups.kept.length === 0;

  const remove = async () => {
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      await del(`/customers/${customerId}`, {
        params: { force: true, admin_password: password },
      });
      toast.success(`${customerName} permanently deleted`);
      onOpenChange?.(false);
      onDeleted?.();
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.sanitizedMessage;
      setError(typeof detail === 'string' ? detail : 'The delete was refused');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/45 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E3C3C3] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E3C3C3] bg-[#FBF1F1] px-5 py-4">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8A1414] text-white">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#6E1010]">
                  Delete permanently
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#8A4A4A]">
                  {customerName || 'This customer'} is erased from the database. There is no trash for this.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8A4A4A] hover:bg-[#F3E0E0]" aria-label="Close permanent delete">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="overflow-y-auto px-5 py-4">
            <div className="flex gap-2 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2.5 text-[11px] leading-4 text-[#8A1414]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              This cannot be undone. Back up the database first if you are not sure.
            </div>

            <div className="mt-3 space-y-2">
              {loadingImpact && <div className="py-4 text-center text-[11px] text-[#7E6C5C]">Checking linked records...</div>}
              {!loadingImpact && impactError && (
                <div role="alert" className="rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                  {impactError}
                </div>
              )}
              {!loadingImpact && !impactError && nothingLinked && (
                <div className="rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2.5 text-[12px] text-[#5B4A3E]">
                  No bills, plans or notes are linked. The profile will be removed cleanly.
                </div>
              )}
              <Group title="Erased with the profile" rows={groups.erased} tone="border-[#DCC3C3] bg-[#FBF1F1] text-[#8A1414]" />
              <Group title="Kept in your books" rows={groups.kept} tone="border-[#E7DCC6] bg-[#FBF8F1] text-[#5B4A3E]" />
              {groups.kept.length > 0 && (
                <p className="text-[11px] leading-4 text-[#7E6C5C]">
                  Bills and receipts keep their own name, phone and amount. They stay valid; only the link to a live profile goes away.
                </p>
              )}
            </div>

            {error && (
              <div role="alert" className="mt-3 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={FIELD_LABEL}>
                  Type <span className="normal-case tracking-normal text-[#8A1414]">{customerName}</span> to confirm
                </span>
                <input
                  value={typedName}
                  onChange={(event) => setTypedName(event.target.value)}
                  className={FIELD}
                  autoComplete="off"
                  aria-label="Type the customer name to confirm"
                />
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>Your admin password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={FIELD}
                  autoComplete="current-password"
                  aria-label="Admin password"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E3C3C3] bg-[#FBF8F1] px-5 py-3">
            <span className="inline-flex items-center gap-1 text-[11px] text-[#7E6C5C]">
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Admin only, and audited.
            </span>
            <div className="flex gap-2">
              <Dialog.Close asChild>
                <button type="button" className={BTN_SECONDARY} disabled={busy}>Cancel</button>
              </Dialog.Close>
              <button type="button" onClick={remove} disabled={!ready} className={BTN_DANGER}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Deleting...' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}