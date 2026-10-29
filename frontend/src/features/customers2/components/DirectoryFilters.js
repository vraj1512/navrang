import React from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { fmtNumber } from '../lib/format';
import { tagTitle } from '../lib/tags';
import { FIELD_LABEL } from '../theme';

const VIEW_OPTIONS = [
  { value: 'all', label: 'All customers' },
  { value: 'old', label: 'Omunim customers' },
  { value: 'new', label: 'Navrang customers' },
  { value: 'family', label: 'In a household' },
  { value: 'no_phone', label: 'No phone number' },
];

const QUALITY_VIEWS = [
  { value: 'no_address', label: 'No address' },
  { value: 'no_pincode', label: 'No PIN code' },
  { value: 'family_no_address', label: 'Household has no address' },
  { value: 'no_religion', label: 'No religion' },
  { value: 'no_caste', label: 'No caste' },
  { value: 'no_group', label: 'No religion or caste' },
];

const SORT_OPTIONS = [
  { value: 'name:asc', label: 'Name A-Z' },
  { value: 'name:desc', label: 'Name Z-A' },
  { value: 'last_bill:desc', label: 'Most recent old bill' },
  { value: 'created:desc', label: 'Newest profile' },
  { value: 'created:asc', label: 'Oldest profile' },
  { value: 'bills:desc', label: 'Most Omunim bills' },
];

function tidyCity(name) {
  const value = String(name || '').trim();
  if (!value) return '';
  if (value === value.toUpperCase()) {
    return value.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  }
  return value;
}

function cityOptionsFrom(facets = []) {
  const map = new Map();
  facets.forEach(({ city, count }) => {
    const label = tidyCity(city);
    if (!label || label.toUpperCase() === 'NA') return;
    const key = label.toLowerCase();
    const current = map.get(key);
    if (current) current.count += count;
    else map.set(key, { value: label, label, count });
  });
  return [
    { value: '__unknown__', label: 'Unknown city', count: 0 },
    ...Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  ];
}

function SelectFilter({ label, value, onChange, children }) {
  return (
    <label className="min-w-0">
      <span className={FIELD_LABEL}>{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full min-w-0 cursor-pointer rounded-xl border border-[#E0D4BF] bg-[#FFFDF8] px-2.5 text-[12px] font-medium text-[#1F1612] focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
      >
        {children}
      </select>
    </label>
  );
}

export default function DirectoryFilters({
  view,
  onView,
  city,
  onCity,
  cities = [],
  tag,
  onTag,
  tags = [],
  sort,
  direction,
  onSort,
  dirty,
  onClear,
  resultCount,
  totalCount,
  showTagFilter = true,
  displaySettings = null,
}) {
  const cityOptions = cityOptionsFrom(cities);
  const sortValue = `${sort}:${direction}`;
  const viewValue = [...VIEW_OPTIONS, ...QUALITY_VIEWS].some((option) => option.value === view) ? view : 'all';
  // A filter can outlive its facet (a tag removed in bulk, a city that fell out
  // of the top 30). Keep the option visible instead of silently showing "All".
  const cityIsListed = cityOptions.some((option) => option.value === city);
  const tagIsListed = tags.some((entry) => entry.tag === tag);

  return (
    <section className="border-b border-[#E7DCC6] px-3 py-3 md:px-4" aria-label="Directory filters">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-[1.05fr_1.15fr_1fr_1.2fr_auto]">
        <SelectFilter label="View" value={viewValue} onChange={onView}>
          <optgroup label="Customers">
            {VIEW_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </optgroup>
          <optgroup label="Data quality">
            {QUALITY_VIEWS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </optgroup>
        </SelectFilter>

        <SelectFilter label="City or village" value={city} onChange={onCity}>
          <option value="">All places</option>
          {city && !cityIsListed && <option value={city}>{tidyCity(city)}</option>}
          {cityOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}{option.count ? ` (${fmtNumber(option.count)})` : ''}
            </option>
          ))}
        </SelectFilter>

        {showTagFilter ? (
          <SelectFilter label="Manual tag" value={tag} onChange={onTag}>
            <option value="">All tags</option>
            {tag && !tagIsListed && <option value={tag}>{tagTitle(tag)}</option>}
            {tags.map((entry) => (
              <option key={entry.tag} value={entry.tag}>{tagTitle(entry.tag)} ({fmtNumber(entry.count)})</option>
            ))}
          </SelectFilter>
        ) : (
          <div aria-hidden="true" />
        )}

        <SelectFilter
          label="Sort"
          value={sortValue}
          onChange={(value) => {
            const [nextSort, nextDirection] = value.split(':');
            onSort(nextSort, nextDirection);
          }}
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </SelectFilter>

        <div className="col-span-2 flex items-end gap-1.5 md:col-span-4 xl:col-span-1">
          {displaySettings && (
            <details className="relative">
              <summary
                className="inline-flex h-9 cursor-pointer list-none items-center justify-center gap-1.5 rounded-xl border border-[#D8CDBB] bg-white px-3 text-[11px] font-medium text-[#5B4A3E] transition-colors hover:border-[#B58A3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A3A]"
                aria-label="Display settings"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Display
              </summary>
              <div className="absolute right-0 top-full z-50 mt-2">
                {displaySettings}
              </div>
            </details>
          )}
          <button
            type="button"
            onClick={onClear}
            disabled={!dirty}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#D8CDBB] bg-white px-3 text-[11px] font-medium text-[#5B4A3E] transition-colors hover:border-[#B58A3A] disabled:cursor-default disabled:opacity-40 xl:w-auto"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Clear filters
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#7E6C5C]">
        <span aria-live="polite">
          <span className="font-mono font-semibold text-[#1F1612]">{fmtNumber(resultCount)}</span>
          {' '}of{' '}
          <span className="font-mono">{fmtNumber(totalCount)}</span>
          {' '}customers in this view
        </span>
        <span className="hidden md:inline">Source chips mark Omunim, Navrang, or a reviewed merge.</span>
      </div>
    </section>
  );
}
