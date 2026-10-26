import React from 'react';
import { Archive, Home, PhoneOff, ScanSearch, Store, Users } from 'lucide-react';
import { fmtNumber } from '../lib/format';
import { tagTitle } from '../lib/tags';

const VIEWS = [
  { key: 'all', label: 'All customers', icon: Users, countKey: 'all' },
  { key: 'old', label: 'Omunim customers', icon: Archive, countKey: 'old' },
  { key: 'new', label: 'Navrang customers', icon: Store, countKey: 'new' },
  { key: 'family', label: 'In a household', icon: Home, countKey: 'family' },
  { key: 'no_phone', label: 'No phone number', icon: PhoneOff, countKey: 'no_phone' },
];

export default function DirectoryIndexRail({
  facets = {},
  tagFacets = [],
  activeView = 'all',
  activeTag = '',
  onView,
  onTag,
  onReviewDuplicates,
  duplicateCount = 0,
}) {
  return (
    <aside className="hidden lg:block lg:sticky lg:top-[148px] lg:max-h-[calc(100vh-170px)] lg:overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="space-y-4 pr-1">
        <section className="rounded-[16px] border border-[#E7DCC6] bg-white p-2">
          <div className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">
            Saved views
          </div>
          <nav className="space-y-0.5" aria-label="Saved customer views">
            {VIEWS.map(({ key, label, icon: Icon, countKey }) => {
              const active = activeView === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onView(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[12px] transition-colors ${
                    active
                      ? 'bg-[#F4E9E9] font-semibold text-[#5C0E1B] ring-1 ring-[#DCC3C3]'
                      : 'text-[#5B4A3E] hover:bg-[#FBF8F1]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#5C0E1B]' : 'text-[#7E6C5C]'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <span className={`font-mono text-[11px] ${active ? 'text-[#5C0E1B]' : 'text-[#7E6C5C]'}`}>{fmtNumber(facets[countKey] || 0)}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onReviewDuplicates}
              aria-current={activeView === 'duplicates' ? 'page' : undefined}
              className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[12px] transition-colors ${
                activeView === 'duplicates'
                  ? 'bg-[#F8EEEE] font-semibold text-[#5C0E1B] ring-1 ring-[#DCC3C3]'
                  : 'text-[#5B4A3E] hover:bg-[#FBF8F1]'
              }`}
            >
              <ScanSearch className={`h-3.5 w-3.5 ${activeView === 'duplicates' ? 'text-[#5C0E1B]' : 'text-[#7E6C5C]'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Review duplicates</span>
              <span className={`font-mono text-[11px] ${duplicateCount ? 'font-semibold text-[#8A1414]' : 'text-[#7E6C5C]'}`}>
                {fmtNumber(duplicateCount)}
              </span>
            </button>
          </nav>
        </section>

        <section className="rounded-[16px] border border-[#E7DCC6] bg-[#FFFDF8] p-3">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Source map</div>
          <div className="mt-2 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-[#5B4A3E]">Omunim</span>
              <span className="font-mono font-semibold text-[#7A5A12]">{fmtNumber(facets.old || 0)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5B4A3E]">Navrang</span>
              <span className="font-mono font-semibold text-[#1F1612]">{fmtNumber(facets.new || 0)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#7E6C5C]">In both systems</span>
              <span className="font-mono text-[#7E6C5C]">{fmtNumber(facets.both || 0)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#7E6C5C]">Merged keepers</span>
              <span className="font-mono text-[#7E6C5C]">{fmtNumber(facets.merged || 0)}</span>
            </div>
          </div>
          <p className="mt-2 border-t border-[#EFE6D6] pt-2 text-[11px] leading-4 text-[#7E6C5C]">
            Omunim is the old shop software. Navrang is this ERP. A profile can carry both marks.
          </p>
        </section>

        <section className="rounded-[16px] border border-[#E7DCC6] bg-white p-2">
          <div className="flex items-center justify-between px-2 pb-1 pt-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Manual tags</span>
            <span className="font-mono text-[11px] text-[#7E6C5C]">{fmtNumber(facets.tagged || 0)}</span>
          </div>
          {tagFacets.length === 0 ? (
            <p className="px-2 pb-2 text-[11px] leading-4 text-[#7E6C5C]">
              No manual tags yet. Tag one customer, or select rows and tag in bulk.
            </p>
          ) : (
            <div className="space-y-0.5">
              {tagFacets.slice(0, 10).map(({ tag, count }) => {
                const active = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onTag(active ? '' : tag)}
                    className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[11px] transition-colors ${
                      active ? 'bg-[#F4E9E9] font-semibold text-[#5C0E1B]' : 'text-[#5B4A3E] hover:bg-[#FBF8F1]'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{tagTitle(tag)}</span>
                    <span className={`font-mono text-[11px] ${active ? 'text-[#5C0E1B]' : 'text-[#7E6C5C]'}`}>{fmtNumber(count)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
