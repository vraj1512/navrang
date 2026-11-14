import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { MapPin, Users, X } from 'lucide-react';
import { RELIGIONS, casteSuggestions } from '../../../data/community';
import { fmtNumber } from '../lib/format';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FIELD,
  FIELD_LABEL,
  HAIRLINE,
} from '../theme';

const PINCODE_RE = /^\d{6}$/;

const BLANK_FORM = {
  religion: '',
  caste: '',
  address: '',
  village: '',
  city: '',
  pincode: '',
};

// Mirrors the backend limits so an over-long paste fails here, not after a
// round trip that applies nothing.
const LIMITS = {
  religion: 100,
  caste: 100,
  address: 500,
  village: 100,
  city: 100,
  pincode: 6,
};

const FIELD_ORDER = ['religion', 'caste', 'address', 'village', 'city', 'pincode'];

function Section({ icon: Icon, title, hint, children }) {
  return (
    <section className={`border-t px-4 py-4 first:border-t-0 sm:px-5 ${HAIRLINE}`}>
      <div className="mb-2.5 flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 text-[#B58A3A]" aria-hidden="true" />
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">{title}</h3>
      </div>
      {hint && <p className="mb-2.5 text-[11px] leading-5 text-[#7E6C5C]">{hint}</p>}
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className={FIELD_LABEL}>{label}</span>
      {children}
    </label>
  );
}

export default function BulkEditDrawer({ open, onOpenChange, count = 0, onApply, busy = false }) {
  const [form, setForm] = useState(BLANK_FORM);
  const [mode, setMode] = useState('fill_blank');
  const [error, setError] = useState('');

  // Every open starts from a clean sheet: a half-filled drawer from the last
  // selection must never leak into a new one.
  useEffect(() => {
    if (open) {
      setForm(BLANK_FORM);
      setMode('fill_blank');
      setError('');
    }
  }, [open]);

  const set = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError('');
  };

  const buildSet = () => {
    const values = {};
    FIELD_ORDER.forEach((field) => {
      const text = String(form[field] || '').trim();
      if (!text) return;
      values[field] = field === 'pincode' ? text : text.slice(0, LIMITS[field]);
    });
    return values;
  };

  const filled = buildSet();
  const fieldCount = Object.keys(filled).length;
  const label = count === 1 ? 'customer' : 'customers';

  const apply = () => {
    const values = buildSet();
    if (!Object.keys(values).length) {
      setError('Choose at least one field to update.');
      return;
    }
    if (values.pincode && !PINCODE_RE.test(values.pincode)) {
      setError('Pincode must be 6 digits.');
      return;
    }
    setError('');
    onApply?.({ set: values, mode });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-[65] flex h-full w-full max-w-[440px] flex-col border-l border-[#E7DCC6] bg-[#FFFDF8] shadow-[-24px_0_60px_-30px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right data-[state=open]:duration-200 data-[state=closed]:duration-150">
          <div className="flex items-start justify-between gap-3 border-b border-[#E7DCC6] bg-[#FBF8F1] px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                Edit {fmtNumber(count)} {label}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                Group and address fields only. Leave a field empty to keep each customer's own value.
              </Dialog.Description>
            </div>
            <Dialog.Close
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]"
              aria-label="Close bulk edit"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <Section icon={Users} title="Group">
              <Field label="Religion">
                <select
                  value={form.religion}
                  onChange={(event) => set('religion', event.target.value)}
                  className={FIELD}
                >
                  {RELIGIONS.map((value) => (
                    <option key={value} value={value}>
                      {value || 'Leave unchanged'}
                    </option>
                  ))}
                  {form.religion && !RELIGIONS.includes(form.religion) && (
                    <option value={form.religion}>{form.religion}</option>
                  )}
                </select>
              </Field>
              <Field label="Caste / community">
                <input
                  value={form.caste}
                  onChange={(event) => set('caste', event.target.value)}
                  className={FIELD}
                  list="bulk-edit-caste-options"
                  placeholder="Only when known"
                  maxLength={LIMITS.caste}
                />
                <datalist id="bulk-edit-caste-options">
                  {casteSuggestions(form.religion).map((value) => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
              </Field>
            </Section>

            <Section icon={MapPin} title="Address">
              <Field label="Address">
                <textarea
                  value={form.address}
                  onChange={(event) => set('address', event.target.value)}
                  className="min-h-[72px] w-full resize-y rounded-xl border border-[#E0D4BF] bg-[#FFFDF8] px-3 py-2 text-sm leading-5 text-[#1F1612] placeholder:text-[#7E6C5C] focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
                  rows={3}
                  maxLength={LIMITS.address}
                  placeholder="Street, building, landmark"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Village">
                  <input
                    value={form.village}
                    onChange={(event) => set('village', event.target.value)}
                    className={FIELD}
                    maxLength={LIMITS.village}
                  />
                </Field>
                <Field label="City">
                  <input
                    value={form.city}
                    onChange={(event) => set('city', event.target.value)}
                    className={FIELD}
                    maxLength={LIMITS.city}
                  />
                </Field>
              </div>
              <Field label="Pincode">
                <input
                  value={form.pincode}
                  onChange={(event) => set('pincode', event.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`${FIELD} max-w-[160px] font-mono`}
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={LIMITS.pincode}
                  placeholder="6 digits"
                />
              </Field>
            </Section>

            <div className={`border-t px-4 py-4 sm:px-5 ${HAIRLINE}`}>
              <fieldset>
                <legend className={FIELD_LABEL}>Apply mode</legend>
                <div className="space-y-2">
                  {[
                    {
                      value: 'fill_blank',
                      title: 'Only fill blank fields',
                      hint: 'Customers who already have a value keep it.',
                    },
                    {
                      value: 'overwrite',
                      title: 'Overwrite existing',
                      hint: 'Replaces the current value for every selected customer.',
                    },
                  ].map((option) => (
                    <label
                      key={option.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                        mode === option.value
                          ? 'border-[#B58A3A] bg-[#FBF3E2]'
                          : 'border-[#E0D4BF] bg-white hover:border-[#B58A3A]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="bulk-edit-mode"
                        value={option.value}
                        checked={mode === option.value}
                        onChange={() => { setMode(option.value); setError(''); }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#5C0E1B]"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-[#1F1612]">{option.title}</span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-[#7E6C5C]">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </div>

          <div className="border-t border-[#E7DCC6] bg-[#FFFDF8] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-['Space_Grotesk'] text-sm font-semibold text-[#1F1612]">
                  {fmtNumber(count)} {label} will change
                </div>
                <div className="mt-0.5 truncate text-[11px] text-[#7E6C5C]">
                  {fieldCount
                    ? `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'} · ${mode === 'overwrite' ? 'Overwrite existing' : 'Fill blanks only'}`
                    : 'No fields chosen yet'}
                </div>
              </div>
            </div>
            {error && (
              <div className="mt-2 text-[11px] font-medium text-[#8A1414]" role="alert">
                {error}
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <Dialog.Close asChild>
                <button type="button" className={`${BTN_SECONDARY} flex-1`} disabled={busy}>
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={apply}
                disabled={busy || count === 0}
                className={`${BTN_PRIMARY} flex-[1.4]`}
              >
                {busy ? 'Updating…' : `Apply to ${fmtNumber(count)}`}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}