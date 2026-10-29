import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import {
  COLUMN_KEYS,
  COLUMN_LABELS,
  DENSITIES,
  normalizeDensity,
} from '../lib/displaySettings';
import { BTN_GHOST, FOCUS, SURFACE } from '../theme';

const DENSITY_LABELS = {
  comfortable: 'Comfortable',
  compact: 'Compact',
};

function DensityButton({ value, active, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onSelect(value)}
      className={`inline-flex min-h-9 flex-1 items-center justify-center rounded-lg px-3 text-xs font-semibold transition-colors ${FOCUS} ${
        active
          ? 'bg-[#5C0E1B] text-[#FFFDF8] shadow-[0_1px_2px_rgba(60,40,20,0.18)]'
          : 'text-[#5B4A3E] hover:bg-[#F0E8D6] hover:text-[#2B1B12]'
      }`}
    >
      {DENSITY_LABELS[value] || value}
    </button>
  );
}

function ColumnRow({ columnKey, checked, onToggle }) {
  const label = COLUMN_LABELS[columnKey] || columnKey;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onToggle(columnKey)}
      className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-[#2B1B12] transition-colors hover:bg-[#FFFDF8] ${FOCUS}`}
    >
      <span
        aria-hidden="true"
        className={`grid h-5 w-5 shrink-0 place-items-center rounded-[5px] border transition-colors ${
          checked
            ? 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8]'
            : 'border-[#CFC1AB] bg-white text-transparent'
        }`}
      >
        <Check className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">{label}</span>
    </button>
  );
}

// Popover-style panel: the caller owns positioning and open/close state.
// Props { settings, onDensity, onToggle, onReset }.
export default function DirectoryDisplaySettings({ settings, onDensity, onToggle, onReset }) {
  const density = normalizeDensity(settings?.density);
  const columns = settings?.columns || {};
  const safeDensity = typeof onDensity === 'function' ? onDensity : () => {};
  const safeToggle = typeof onToggle === 'function' ? onToggle : () => {};
  const safeReset = typeof onReset === 'function' ? onReset : () => {};

  return (
    <div
      role="group"
      aria-label="Display settings"
      className={`w-[260px] max-w-[calc(100vw-2rem)] p-3 ${SURFACE}`}
    >
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">
        Row density
      </div>
      <div
        role="radiogroup"
        aria-label="Row density"
        className="mb-4 flex items-center gap-1 rounded-xl border border-[#E7DCC6] bg-[#FFFDF8] p-1"
      >
        {DENSITIES.map((value) => (
          <DensityButton
            key={value}
            value={value}
            active={density === value}
            onSelect={safeDensity}
          />
        ))}
      </div>

      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">
        Columns
      </div>
      <div className="flex flex-col" role="group" aria-label="Visible columns">
        {COLUMN_KEYS.map((key) => (
          <ColumnRow
            key={key}
            columnKey={key}
            checked={columns[key] === true}
            onToggle={safeToggle}
          />
        ))}
      </div>

      <div className="mt-3 flex justify-end border-t border-[#EFE6D6] pt-2">
        <button type="button" onClick={safeReset} className={`${BTN_GHOST} min-h-11 px-3 ${FOCUS}`}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </button>
      </div>
    </div>
  );
}