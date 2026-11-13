import React from 'react';
import { Plus, X } from 'lucide-react';
import { calculateSplitRate } from '../utils/rateSplits';

export { calculateSplitRate };

export function splitRateError(item) {
  const parts = item.rate_splits || [];
  if (!parts.length) return null;
  const result = calculateSplitRate(parts);
  if (result.validCount < 2 || result.validCount !== parts.length) return 'Enter a positive weight and rate for every portion';
  if (Math.abs(result.totalWeight - (Number(item.net_weight) || 0)) > 0.001) return 'Split weights must equal the item net weight';
  if (Math.abs(result.averageRate - (Number(item.metal_rate) || 0)) > 0.011) return 'Average rate does not match the entered portions';
  return null;
}

export default function SplitRateEditor({ item, setItem, formatMoney }) {
  const parts = item.rate_splits || [];
  const enabled = parts.length > 0;
  const result = calculateSplitRate(parts);
  const netWeight = Number(item.net_weight) || 0;
  const remaining = netWeight - result.totalWeight;
  const updateParts = next => {
    const calculation = calculateSplitRate(next);
    setItem(current => ({ ...current, rate_splits: next, metal_rate: calculation.averageRate > 0 ? calculation.averageRate.toFixed(2) : '' }));
  };
  const toggle = () => {
    if (enabled) { setItem(current => ({ ...current, rate_splits: [] })); return; }
    setItem(current => ({ ...current, rate_splits: [{ weight: '', rate: current.metal_rate || '' }, { weight: '', rate: '' }] }));
  };
  const update = (index, field, value) => updateParts(parts.map((part, i) => i === index ? { ...part, [field]: value } : part));
  const toggleClass = 'relative w-10 h-6 rounded-full transition-colors ' + (enabled ? 'bg-[hsl(var(--success))]' : 'bg-stone-300');
  const thumbClass = 'absolute top-1 w-4 h-4 rounded-full bg-white transition-colors ' + (enabled ? 'left-5' : 'left-1');
  const summaryClass = 'flex flex-wrap justify-between gap-2 rounded-md px-3 py-2 text-xs ' + (Math.abs(remaining) <= 0.001 ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]');

  return (
    <div className="border border-stone-200 rounded-lg p-3 bg-stone-50/70">
      <div className="flex items-center justify-between gap-3">
        <div><div className="text-xs font-semibold text-stone-700 dark:text-stone-300">Split rate</div><div className="text-[10px] text-stone-500 dark:text-stone-400">Different gold rates for portions of this item</div></div>
        <button type="button" role="switch" aria-checked={enabled} onClick={toggle} className={toggleClass}><span className={thumbClass} /></button>
      </div>
      {enabled && (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-[1fr_1fr_28px] gap-2 text-[10px] font-semibold text-stone-500 dark:text-stone-400 uppercase"><span>Weight (g)</span><span>Rate/g (₹)</span><span /></div>
          {parts.map((part, index) => (
            <div key={index} className="grid grid-cols-[1fr_1fr_28px] gap-2">
              <input type="number" min="0" step="0.001" value={part.weight} onChange={e => update(index, 'weight', e.target.value)} placeholder="0.000" className="w-full border border-stone-300 rounded-md px-2 py-2 text-sm bg-white" />
              <input type="number" min="0" step="0.01" value={part.rate} onChange={e => update(index, 'rate', e.target.value)} placeholder="0.00" className="w-full border border-stone-300 rounded-md px-2 py-2 text-sm bg-white" />
              <button type="button" aria-label={'Remove rate portion ' + (index + 1)} disabled={parts.length <= 2} onClick={() => updateParts(parts.filter((_, i) => i !== index))} className="flex items-center justify-center text-stone-500 dark:text-stone-400 disabled:opacity-25"><X size={15} /></button>
            </div>
          ))}
          <button type="button" onClick={() => updateParts([...parts, { weight: '', rate: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-[hsl(var(--success))]"><Plus size={14} /> Add portion</button>
          <div className={summaryClass}>
            <span>Total {result.totalWeight.toFixed(3)}g / Net {netWeight.toFixed(3)}g</span><strong>Average ₹{formatMoney(result.averageRate)}/g</strong>
            {Math.abs(remaining) > 0.001 && <span className="w-full">{remaining > 0 ? remaining.toFixed(3) + 'g remaining' : Math.abs(remaining).toFixed(3) + 'g over net weight'}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
