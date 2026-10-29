import React from 'react';
import { Archive, BookOpen, CircleSlash, Hash, History, Home, MapPinOff, PhoneOff, ScanSearch, Store, Tag, Users } from 'lucide-react';
import { fmtNumber } from '../lib/format';
import TagFilterPanel from './TagFilterPanel';

const VIEWS = [
  { key: 'all', label: 'All customers', icon: Users, countKey: 'all' },
  { key: 'old', label: 'Omunim customers', icon: Archive, countKey: 'old' },
  { key: 'new', label: 'Navrang customers', icon: Store, countKey: 'new' },
  { key: 'family', label: 'In a household', icon: Home, countKey: 'family' },
  { key: 'no_phone', label: 'No phone number', icon: PhoneOff, countKey: 'no_phone' },
];

const QUALITY_VIEWS = [
  { key: 'no_address', label: 'No address', icon: MapPinOff, countKey: 'no_address' },
  { key: 'no_pincode', label: 'No PIN code', icon: Hash, countKey: 'no_pincode' },
  { key: 'family_no_address', label: 'Household has no address', icon: Home, countKey: 'family_no_address' },
  { key: 'no_religion', label: 'No religion', icon: BookOpen, countKey: 'no_religion' },
  { key: 'no_caste', label: 'No caste', icon: Tag, countKey: 'no_caste' },
  { key: 'no_group', label: 'No religion or caste', icon: CircleSlash, countKey: 'no_group' },
];

export default function DirectoryIndexRail({
  facets = {},
  tagFacets = [],
  activeView = 'all',
  activeTag = '',
  onView,
  onTag,
  onReviewDuplicates,
  onMergeHistory,
  duplicateCount = 0,
  stickyOffset = 148,
}) {
  return (
    <aside
      aria-label="Directory navigation"
      className="directory-rail-scrollbar hidden lg:block lg:sticky lg:overflow-y-auto"
      style={{ top: stickyOffset, maxHeight: `calc(100vh - ${stickyOffset + 24}px)` }}
    >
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
            {onMergeHistory && (
              <button
                type="button"
                onClick={onMergeHistory}
                className="flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[12px] text-[#5B4A3E] transition-colors hover:bg-[#FBF8F1]"
              >
                <History className="h-3.5 w-3.5 text-[#7E6C5C]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">Merge history</span>
              </button>
            )}
            {duplicateCount > 0 && (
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
                <span className="font-mono text-[11px] font-semibold text-[#8A1414]">{fmtNumber(duplicateCount)}</span>
              </button>
            )}
          </nav>
        </section>

        <section className="rounded-[16px] border border-[#E7DCC6] bg-white p-2">
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Needs attention</h2>
            <span className="text-[10px] font-medium text-[#9A8674]">live</span>
          </div>
          <nav className="space-y-0.5" aria-label="Data quality views">
            {QUALITY_VIEWS.map(({ key, label, icon: Icon, countKey }) => {
              const active = activeView === key;
              const count = facets[countKey] || 0;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onView(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[12px] transition-colors ${
                    active
                      ? 'bg-[#FBF3E2] font-semibold text-[#5C0E1B] ring-1 ring-[#E3D3AE]'
                      : 'text-[#5B4A3E] hover:bg-[#FBF8F1]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#8A5A12]' : 'text-[#9A8674]'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center font-mono text-[10px] ${
                    count > 0 ? 'bg-[#FBF3E2] font-semibold text-[#8A5A12]' : 'text-[#B8A894]'
                  }`}>
                    {fmtNumber(count)}
                  </span>
                </button>
              );
            })}
          </nav>
          <p className="mt-1.5 border-t border-[#EFE6D6] px-2 pt-2 text-[10px] leading-4 text-[#9A8674]">
            Click a row to list only those customers.
          </p>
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
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Manual tags</h2>
            <span className="font-mono text-[11px] text-[#7E6C5C]" title="Customers with at least one manual tag">
              {fmtNumber(facets.tagged || 0)} tagged
            </span>
          </div>
          <TagFilterPanel
            entries={tagFacets}
            activeTag={activeTag}
            onTag={onTag}
            idPrefix="rail-tags"
            className="px-1 pb-1"
          />
        </section>
      </div>
    </aside>
  );
}
