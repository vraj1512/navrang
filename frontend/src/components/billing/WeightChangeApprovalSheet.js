import React, { useState } from 'react';
import { AlertTriangle, Check, Loader2, Ruler, Scissors, Weight } from 'lucide-react';
import { toast } from 'sonner';
import apiClient from '../../utils/api';
import ResponsiveFormSheet from '../ResponsiveFormSheet';

/**
 * Ask an admin to approve a weight that no longer matches the tagged piece.
 *
 * A piece altered after it was weighed (gold hook cut off, chain shortened,
 * pech/fitting removed) is lighter than its stock record, so the server refuses
 * to finalize the bill: "Stock tag N net weight does not match inventory".
 * Staff cannot edit an inventory weight, so they raise this request instead.
 * The admin approves it in the Approvals queue and the bill finalizes with the
 * approved weight; the stock item then shows both the original and the billed
 * weight with the reason.
 */

export const WEIGHT_CHANGE_REASONS = [
  { value: 'gold_hook_removed', label: 'Gold hook removed', hint: 'Hook / clasp cut off the piece', Icon: Scissors },
  { value: 'length_altered', label: 'Length altered', hint: 'Chain or dori shortened / lengthened', Icon: Ruler },
  { value: 'pech_removed', label: 'Pech / fitting removed', hint: 'Fitting, pech or extra part taken off', Icon: Weight },
  { value: 'other', label: 'Other weight change', hint: 'Anything else — explain below', Icon: AlertTriangle },
];

export default function WeightChangeApprovalSheet({ invoiceId, detail, onClose, onRequested }) {
  const [reason, setReason] = useState('gold_hook_removed');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [requested, setRequested] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    if (!invoiceId || saving) return;
    setSaving(true);
    try {
      const response = await apiClient.post(
        `/invoices/${invoiceId}/weight-change-approval`,
        { reason, note: note.trim() },
      );
      const data = response.data || response;
      setRequested(data);
      toast.success(data.message || 'Sent to an admin for weight approval');
      onRequested?.(data);
    } catch (error) {
      const message = error?.response?.data?.detail || error?.sanitizedMessage || 'Could not send the weight change for approval';
      toast.error(typeof message === 'string' ? message : 'Could not send the weight change for approval');
    } finally {
      setSaving(false);
    }
  };

  const changes = requested?.weight_changes || [];

  return (
    <ResponsiveFormSheet
      title="Weight changed? Ask your admin"
      subtitle="The bill is finalized as soon as an admin approves the new weight."
      onClose={onClose}
      maxWidth="sm:max-w-lg"
    >
      {requested ? (
        <div className="space-y-4">
          <div className="flex gap-2 rounded-card border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] p-3 text-sm">
            <Check size={18} className="mt-0.5 shrink-0 text-[hsl(var(--success))]" />
            <div>
              <p className="font-semibold text-[#1A1310] dark:text-[#F5EDE0]">Waiting for admin approval</p>
              <p className="mt-1 text-xs leading-5 text-[#5C4A3F] dark:text-[#CBBBA9]">
                {requested.message || 'The bill is finalized automatically once the weight change is approved.'}
              </p>
            </div>
          </div>
          {changes.length > 0 && (
            <div className="overflow-hidden rounded-card border border-[#E7DCC6] dark:border-[#3A2F26]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FBF8F1] dark:bg-[#241C18] text-[10px] uppercase tracking-[0.12em] text-[#7A685C] dark:text-[#CBBBA9]">
                  <tr>
                    <th className="px-3 py-2">Tag</th>
                    <th className="px-3 py-2">Stock</th>
                    <th className="px-3 py-2">Bill</th>
                    <th className="px-3 py-2">Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7DCC6] dark:divide-[#3A2F26]">
                  {changes.map((change) => (
                    <tr key={change.barcode} className="font-mono text-[#1A1310] dark:text-[#F5EDE0]">
                      <td className="px-3 py-2 font-semibold">#{change.tag_number}</td>
                      <td className="px-3 py-2">{Number(change.stock_net_weight || 0).toFixed(3)}g</td>
                      <td className="px-3 py-2">{Number(change.billed_net_weight || 0).toFixed(3)}g</td>
                      <td className={`px-3 py-2 ${Number(change.difference_grams) < 0 ? 'text-[#8F3A2B] dark:text-[#E0A38F]' : 'text-[hsl(var(--success))]'}`}>
                        {Number(change.difference_grams) > 0 ? '+' : ''}{Number(change.difference_grams || 0).toFixed(3)}g
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-[#F7F4EF] hover:bg-[#7A1F2E] dark:bg-[#C89B4B] dark:text-[#1A1310] dark:hover:bg-[#B58A3A]"
            >
              Back to bills
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="flex gap-2 rounded-card border border-[#E7DCC6] bg-[#FBF8F1] p-3 text-xs leading-5 text-[#5C4A3F] dark:border-[#3A2F26] dark:bg-[#241C18] dark:text-[#CBBBA9]">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#B58A3A]" />
            <span>
              The bill weight does not match the stock tag
              {detail ? <> ({detail})</> : null}. An admin approves the change, then the bill is finalized and the
              tag keeps both weights: the original and the billed one.
            </span>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7A685C] dark:text-[#CBBBA9]">
              Why did the weight change?
            </legend>
            {WEIGHT_CHANGE_REASONS.map(({ value, label, hint, Icon }) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-2.5 rounded-card border p-2.5 text-sm transition-colors ${
                  reason === value
                    ? 'border-[#B58A3A] bg-[#F7F4EF] dark:border-[#C89B4B] dark:bg-[#2A231D]'
                    : 'border-[#E7DCC6] bg-white hover:bg-[#FBF8F1] dark:border-[#3A2F26] dark:bg-[#1A1310] dark:hover:bg-[#241C18]'
                }`}
              >
                <input
                  type="radio"
                  name="weight-change-reason"
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  className="mt-1 accent-[#5C0E1B] dark:accent-[#C89B4B]"
                />
                <Icon size={15} className="mt-0.5 shrink-0 text-[#B58A3A]" />
                <span>
                  <span className="block font-semibold text-[#1A1310] dark:text-[#F5EDE0]">{label}</span>
                  <span className="block text-[11px] text-[#7A685C] dark:text-[#CBBBA9]">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div>
            <label htmlFor="weight-change-note" className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7A685C] dark:text-[#CBBBA9]">
              Note for the admin (optional)
            </label>
            <input
              id="weight-change-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="e.g. Hook cut in front of the customer, 0.660 g removed"
              className="w-full rounded-lg border border-[#E7DCC6] bg-white px-3 py-2 text-sm text-[#1A1310] outline-none focus:border-[#B58A3A] dark:border-[#3A2F26] dark:bg-[#1A1310] dark:text-[#F5EDE0]"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 rounded-lg border border-[#E7DCC6] px-4 py-2.5 text-sm font-semibold text-[#5C0E1B] hover:bg-[#FBF8F1] disabled:opacity-50 dark:border-[#3A2F26] dark:text-[#C89B4B] dark:hover:bg-[#241C18]"
            >
              Not now
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-[#F7F4EF] hover:bg-[#7A1F2E] disabled:opacity-60 dark:bg-[#C89B4B] dark:text-[#1A1310] dark:hover:bg-[#B58A3A]"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {saving ? 'Sending…' : 'Send for approval'}
            </button>
          </div>
        </form>
      )}
    </ResponsiveFormSheet>
  );
}