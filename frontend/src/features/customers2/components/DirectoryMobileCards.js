import React from 'react';
import { Check, ChevronRight, Users } from 'lucide-react';
import TagChips from './TagChips';
import { cityLabel, fmtMoney, fmtPhone, initials } from '../lib/format';

function Checkbox({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(event) => { event.stopPropagation(); onChange(); }}
      className={`grid h-5 w-5 shrink-0 place-items-center rounded-[5px] border transition-colors ${
        checked ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]' : 'border-[#CFC1AB] bg-white text-transparent'
      }`}
    >
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

function SkeletonCards() {
  return Array.from({ length: 5 }).map((_, index) => (
    <div key={index} className="rounded-[16px] border border-[#E7DCC6] bg-white p-3">
      <div className="flex items-center gap-2.5">
        <div className="h-5 w-5 animate-pulse rounded bg-[#F1E9D9]" />
        <div className="h-9 w-9 animate-pulse rounded-full bg-[#F1E9D9]" />
        <div className="flex-1">
          <div className="h-4 w-40 animate-pulse rounded bg-[#F1E9D9]" />
          <div className="mt-1.5 h-3 w-24 animate-pulse rounded bg-[#F1E9D9]" />
        </div>
      </div>
    </div>
  ));
}

export default function DirectoryMobileCards({
  items,
  loading,
  selectedId,
  selectedIds,
  onOpen,
  onToggle,
  onTagClick,
}) {
  if (!loading && items.length === 0) return null;

  return (
    <div className="space-y-2 p-3 md:hidden">
      {loading && <SkeletonCards />}
      {!loading && items.map((item) => {
        const selected = selectedIds.has(item.id);
        const active = selectedId === item.id;
        return (
          <div
            key={item.id}
            data-row-id={item.id}
            role="button"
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
            className={`cursor-pointer rounded-[16px] border bg-white p-3 transition-colors focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/40 ${
              active ? 'border-[#B58A3A]' : 'border-[#E7DCC6]'
            } ${selected ? 'ring-1 ring-[#DCC3C3]' : ''}`}
          >
            <div className="flex items-start gap-2.5">
              <Checkbox
                checked={selected}
                onChange={() => onToggle(item.id)}
                label={`Select ${item.name}`}
              />
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F0E8D6] font-['Space_Grotesk'] text-[11px] font-semibold text-[#5C0E1B]">
                {initials(item.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-[#1F1612]">{item.name}</div>
                    <div className="truncate text-[11px] text-[#7E6C5C]">
                      {[item.father_name ? `S/o ${item.father_name}` : '', cityLabel(item)].filter(Boolean).join(', ') || 'No father or city on file'}
                    </div>
                  </div>
                  <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7E6C5C]" aria-hidden="true" />
                </div>

                <div className="mt-1.5">
                  <TagChips autoTags={item.auto_tags} tags={[]} max={3} size="xs" />
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-[#1F1612]">
                      {item.phone_valid ? fmtPhone(item.contact) : <span className="font-sans text-[#7E6C5C]">No number</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#7E6C5C]">
                      {item.family_size > 1 ? (
                        <>
                          <Users className="h-3 w-3 text-[#B58A3A]" aria-hidden="true" />
                          {item.family_size} linked
                        </>
                      ) : (
                        <span>{item.family_id ? 'Linked' : 'Not linked'}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[13px] font-semibold tabular-nums text-[#1F1612]">{fmtMoney(item.legacy_total_spend)}</div>
                    <div className="text-[11px] text-[#7E6C5C]">Omunim spend</div>
                  </div>
                </div>

                {item.tags?.length ? (
                  <div className="mt-2 border-t border-[#F1E9D9] pt-2">
                    <TagChips autoTags={[]} tags={item.tags} max={3} size="xs" onTagClick={onTagClick} />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
