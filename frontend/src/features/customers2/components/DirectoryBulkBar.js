import React from 'react';
import { Merge, PencilLine, Tag, Users, X } from 'lucide-react';
import { fmtNumber } from '../lib/format';

export default function DirectoryBulkBar({ count, onClear, onTag, onHousehold, onMerge, onEdit, busy }) {
  if (!count) return null;
  const canMerge = count === 2 && !busy;
  const mergeHint = canMerge ? 'Merge these two customers into one' : 'Select exactly two customers to merge';
  return (
    <div
      className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[#6B1A27] bg-[#2B1B12] px-3 py-2 text-[#FFFDF8] shadow-[0_18px_40px_-16px_rgba(43,27,18,0.65)] md:bottom-6"
      role="region"
      aria-label="Bulk customer actions"
    >
      <div className="flex items-center gap-2">
        <span className="grid h-7 min-w-7 place-items-center rounded-full bg-[#B58A3A] px-2 font-['Space_Grotesk'] text-[11px] font-semibold text-[#2B1B12]">
          {fmtNumber(count)}
        </span>
        <span className="text-xs font-medium">selected</span>
        <button
          type="button"
          onClick={onClear}
          className="ml-1 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] text-[#D8CDBB] transition-colors hover:bg-white/10"
        >
          <X className="h-3 w-3" aria-hidden="true" />
          Clear
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onEdit}
          disabled={busy}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#FFFDF8] px-3 text-[11px] font-semibold text-[#2B1B12] transition-colors hover:bg-[#F6EEDA] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
          Edit
        </button>
        <button
          type="button"
          onClick={onTag}
          disabled={busy}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/25 px-3 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          Tag
        </button>
        <button
          type="button"
          onClick={onHousehold}
          disabled={busy || count < 2}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/25 px-3 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Join household
        </button>
        <button
          type="button"
          onClick={onMerge}
          disabled={!canMerge}
          title={mergeHint}
          aria-label={mergeHint}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/25 px-3 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Merge className="h-3.5 w-3.5" aria-hidden="true" />
          Merge
        </button>
      </div>
    </div>
  );
}
