import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Tag, X } from 'lucide-react';
import { SUGGESTED_TAGS, tagTitle, validateTag } from '../lib/tags';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '../theme';

export default function TagPickerDialog({ open, onOpenChange, count, busy, onConfirm }) {
  const [mode, setMode] = useState('add');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setMode('add');
      setValue('');
      setError('');
    }
  }, [open]);

  const apply = () => {
    const result = validateTag(value);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onConfirm({ tag: result.tag, mode });
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[65] w-[calc(100vw-1.5rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] p-5 shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                Tag {count} {count === 1 ? 'customer' : 'customers'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                Manual tags are for your own segments. Source tags stay automatic.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close tag picker">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="mt-4 flex rounded-xl border border-[#E0D4BF] bg-[#FBF8F1] p-1">
            {['add', 'remove'].map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => { setMode(option); setError(''); }}
                aria-pressed={mode === option}
                className={`flex-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold capitalize transition-colors ${
                  mode === option ? 'bg-white text-[#5C0E1B] shadow-sm' : 'text-[#7E6C5C]'
                }`}
              >
                {option === 'add' ? 'Add tag' : 'Remove tag'}
              </button>
            ))}
          </div>

          <label className="mt-4 block">
            <span className={FIELD_LABEL}>Tag name</span>
            <div className="relative">
              <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E6C5C]" aria-hidden="true" />
              <input
                value={value}
                onChange={(event) => { setValue(event.target.value); setError(''); }}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); apply(); } }}
                className={`${FIELD} pl-9`}
                placeholder="e.g. bridal"
                maxLength={24}
                autoFocus
              />
            </div>
          </label>
          {error && <div className="mt-1 text-[11px] font-medium text-[#8A1414]">{error}</div>}

          <div className="mt-3">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Suggestions</div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {SUGGESTED_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => { setValue(tag); setError(''); }}
                  className="rounded-full border border-[#E7DCC6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5B4A3E] transition-colors hover:border-[#B58A3A] hover:text-[#5C0E1B]"
                >
                  {tagTitle(tag)}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button type="button" className={BTN_SECONDARY} disabled={busy}>Cancel</button>
            </Dialog.Close>
            <button type="button" onClick={apply} disabled={busy || !value.trim()} className={BTN_PRIMARY}>
              {busy ? 'Saving...' : mode === 'add' ? 'Add tag' : 'Remove tag'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
