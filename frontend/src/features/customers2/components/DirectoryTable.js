import React from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, ChevronsUpDown, Users } from 'lucide-react';
import TagChips from './TagChips';
import { cityLabel, fmtDate, fmtPhone, initials } from '../lib/format';

function Checkbox({ checked, onChange, label, indeterminate = false }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      onClick={(event) => { event.stopPropagation(); onChange(); }}
      className={`grid h-4 w-4 place-items-center rounded-[4px] border transition-colors ${
        checked || indeterminate
          ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]'
          : 'border-[#CFC1AB] bg-white text-transparent hover:border-[#B58A3A]'
      }`}
    >
      {checked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
      {!checked && indeterminate ? <span className="h-0.5 w-2 rounded bg-[#FFFDF8]" /> : null}
    </button>
  );
}

function SortHeader({ field, label, sort, direction, onSort, align = 'left' }) {
  const active = sort === field;
  const nextDirection = active
    ? (direction === 'asc' ? 'desc' : 'asc')
    : (field === 'name' ? 'asc' : 'desc');
  return (
    <button
      type="button"
      onClick={() => onSort(field, nextDirection)}
      className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors ${
        active ? 'text-[#5C0E1B]' : 'text-[#7E6C5C] hover:text-[#1F1612]'
      } ${align === 'right' ? 'justify-end' : ''}`}
    >
      {label}
      {active
        ? (direction === 'asc'
          ? <ArrowUp className="h-3 w-3" aria-hidden="true" />
          : <ArrowDown className="h-3 w-3" aria-hidden="true" />)
        : <ChevronsUpDown className="h-3 w-3" aria-hidden="true" />}
    </button>
  );
}

function SkeletonRows() {
  return Array.from({ length: 8 }).map((_, index) => (
    <tr key={index} className="border-b border-[#F1E9D9] last:border-0">
      <td className="px-3 py-3"><div className="h-4 w-4 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-9 w-44 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-4 w-24 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-4 w-20 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-4 w-16 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-4 w-16 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-3 py-3"><div className="h-4 w-20 animate-pulse rounded bg-[#F1E9D9]" /></td>
      <td className="px-2 py-3" />
    </tr>
  ));
}

export default function DirectoryTable({
  items,
  loading,
  selectedId,
  selectedIds,
  onOpen,
  onToggle,
  onToggleAll,
  onTagClick,
  sort,
  direction,
  onSort,
}) {
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));
  const someSelected = items.some((item) => selectedIds.has(item.id)) && !allSelected;
  const firstLoad = loading && items.length === 0;
  const refreshing = loading && items.length > 0;

  if (!loading && items.length === 0) return null;

  const ariaSort = (field) => (sort === field ? (direction === 'asc' ? 'ascending' : 'descending') : 'none');

  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[900px] border-collapse text-left" aria-busy={loading ? 'true' : undefined}>
        <thead className="border-b border-[#E7DCC6] bg-[#FBF8F1]">
          <tr>
            <th scope="col" className="w-10 px-3 py-2.5">
              <Checkbox
                checked={allSelected}
                indeterminate={someSelected}
                onChange={onToggleAll}
                label="Select every customer on this page"
              />
            </th>
            <th scope="col" className="px-3 py-2.5" aria-sort={ariaSort('name')}>
              <SortHeader field="name" label="Customer" sort={sort} direction={direction} onSort={onSort} />
            </th>
            <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Source</th>
            <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Phone</th>
            <th scope="col" className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Household</th>
            <th scope="col" className="px-3 py-2.5" aria-sort={ariaSort('last_bill')}>
              <SortHeader field="last_bill" label="Last old bill" sort={sort} direction={direction} onSort={onSort} />
            </th>
            <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]">Tags</th>
            <th scope="col" className="w-8 px-2 py-2.5" aria-label="Open customer" />
          </tr>
        </thead>
        <tbody className={refreshing ? 'opacity-60 transition-opacity duration-150' : undefined}>
          {firstLoad && <SkeletonRows />}
          {!firstLoad && items.map((item) => {
            const selected = selectedIds.has(item.id);
            const active = selectedId === item.id;
            const lastBill = item.legacy_last_invoice_date;
            return (
              <tr
                key={item.id}
                data-row-id={item.id}
                tabIndex={0}
                onClick={() => onOpen(item)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onOpen(item);
                  } else if (event.key === ' ') {
                    event.preventDefault();
                    onToggle(item.id);
                  }
                }}
                className={`cursor-pointer border-b border-[#F1E9D9] text-[12px] transition-colors last:border-0 hover:bg-[#FBF8F1] focus:bg-[#FBF8F1] focus:outline-none ${
                  active ? 'bg-[#FBF3E2]' : selected ? 'bg-[#FFFDF8]' : ''
                }`}
              >
                <td className="px-3 py-2.5">
                  <Checkbox
                    checked={selected}
                    onChange={() => onToggle(item.id)}
                    label={`Select ${item.name}`}
                  />
                </td>
                <td className="max-w-[260px] px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F0E8D6] font-['Space_Grotesk'] text-[11px] font-semibold text-[#5C0E1B]">
                      {initials(item.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#1F1612]">{item.name}</div>
                      <div className="truncate text-[11px] text-[#7E6C5C]">
                        {[item.father_name ? `S/o ${item.father_name}` : '', cityLabel(item)].filter(Boolean).join(', ') || 'No father or city on file'}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <TagChips autoTags={item.auto_tags} tags={[]} max={3} size="xs" />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[#1F1612]">
                  {item.phone_valid ? fmtPhone(item.contact) : <span className="font-sans text-[#7E6C5C]">No number</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right text-[11px]">
                  {item.family_size > 1 ? (
                    <span className="inline-flex items-center gap-1 font-medium text-[#1F1612]">
                      <Users className="h-3 w-3 text-[#B58A3A]" aria-hidden="true" />
                      {item.family_size} linked
                    </span>
                  ) : (
                    <span className="text-[#7E6C5C]">{item.family_id ? 'Linked' : 'Not linked'}</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-[#5B4A3E]">
                  {lastBill ? fmtDate(lastBill) : <span className="text-[#7E6C5C]">No old bill</span>}
                </td>
                <td className="px-3 py-2.5">
                  {item.tags?.length ? (
                    <TagChips autoTags={[]} tags={item.tags} max={1} size="xs" onTagClick={onTagClick} nowrap />
                  ) : (
                    <span className="whitespace-nowrap text-[11px] text-[#7E6C5C]">No tags</span>
                  )}
                </td>
                <td className="px-2 py-2.5 text-[#7E6C5C]">
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
