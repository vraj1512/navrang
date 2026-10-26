import React from 'react';
import { fmtNumber } from '../lib/format';

function Metric({ label, value, note, onClick, tone = 'light' }) {
  const dark = tone === 'dark';
  const danger = tone === 'danger';
  const Component = onClick ? 'button' : 'div';
  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`min-h-[92px] min-w-[142px] flex-none rounded-[18px] border p-3.5 text-left transition-colors md:min-w-0 md:flex-auto md:p-4 ${
        dark
          ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]'
          : danger
            ? 'border-[#DCC3C3] bg-[#FBF1F1] hover:border-[#B58A3A]'
            : 'border-[#E7DCC6] bg-white hover:border-[#B58A3A]'
      } ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${dark ? 'text-[#E9D9B4]' : danger ? 'text-[#8A1414]' : 'text-[#7E6C5C]'}`}>
        {label}
      </div>
      <div className={`mt-1.5 font-['Space_Grotesk'] text-[24px] font-semibold leading-none tracking-[-0.03em] md:text-[28px] ${
        dark ? 'text-[#FFFDF8]' : danger ? 'text-[#8A1414]' : 'text-[#1F1612]'
      }`}>
        {value}
      </div>
      {note && (
        <div className={`mt-1.5 text-[11px] leading-4 ${dark ? 'text-[#E9D9B4]/80' : danger ? 'text-[#8A1414]/75' : 'text-[#7E6C5C]'}`}>
          {note}
        </div>
      )}
    </Component>
  );
}

export default function DirectorySummary({
  facets = {},
  duplicateCount = 0,
  duplicatesLoading = false,
  onSelectView,
  onReviewDuplicates,
}) {
  const total = facets.all || 0;
  const oldCount = facets.old || 0;
  const newCount = facets.new || 0;
  const both = facets.both || 0;
  const family = facets.family || 0;
  const families = facets.families || 0;
  const reviewLabel = duplicatesLoading ? 'Checking' : duplicateCount ? `${duplicateCount} ${duplicateCount === 1 ? 'group' : 'groups'}` : 'Clear';

  return (
    <section aria-label="Directory summary" className="flex gap-2.5 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible md:pb-0 xl:grid-cols-5">
      <div className="shrink-0 md:col-span-2 xl:col-span-1">
        <Metric
          label="Total relationships"
          value={fmtNumber(total)}
          note="Active profiles, no deleted records"
          tone="dark"
          onClick={() => onSelectView('all')}
        />
      </div>
      <Metric
        label="Needs review"
        value={reviewLabel}
        note={duplicateCount ? 'Possible duplicates, never auto-merged' : 'No duplicate candidates'}
        tone={duplicateCount ? 'danger' : 'light'}
        onClick={duplicateCount ? onReviewDuplicates : undefined}
      />
      <Metric
        label="Omunim"
        value={fmtNumber(oldCount)}
        note="Old shop software"
        onClick={() => onSelectView('old')}
      />
      <Metric
        label="Navrang"
        value={fmtNumber(newCount)}
        note={both ? `${fmtNumber(both)} existed in both systems` : 'New ERP profiles'}
        onClick={() => onSelectView('new')}
      />
      <Metric
        label="Households"
        value={fmtNumber(families)}
        note={`${fmtNumber(family)} people linked`}
        onClick={() => onSelectView('family')}
      />
    </section>
  );
}
