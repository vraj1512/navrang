import React from 'react';
import { AlertTriangle, Stamp } from 'lucide-react';

const STATES = [
  {
    value: 'not_hallmarked',
    icon: '⭕',
    label: 'Not yet hallmarked',
    detail: 'No BIS stamp. Needs to be sent to hallmarking centre.',
    border: 'border-amber-200 bg-amber-50/60',
    ring: 'text-amber-700',
    check: 'accent-amber-600',
  },
  {
    value: 'stamped_no_huid',
    icon: '🔶',
    label: 'Hallmark stamp done — HUID not captured yet',
    detail: 'Physical BIS stamp is on the piece. HUID to be added when certificate arrives.',
    border: 'border-[#B58A3A]/50 bg-[#F7EEDB]/50',
    ring: 'text-[#7A5A24]',
    check: 'accent-[#B58A3A]',
  },
];

export default function HallmarkStatusSection({ hallmarkState, huids, onChange }) {
  const hasAnyHuid = (huids || []).some((slot) => {
    const code = String(slot.huid || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 6;
  });

  if (hasAnyHuid) return null;

  return (
    <section className="rounded-2xl border border-[#E7D9BE] bg-white p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <Stamp size={16} className="text-[#9A8674]" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A8674]">Hallmark status</span>
        <span className="ml-1 rounded-full bg-[#F5EEDC] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A24]">No HUID yet</span>
      </div>
      <p className="mb-3 text-[12px] leading-snug text-[#9A8674]">
        When HUID codes are added, this status updates automatically. For now — does this item already have a physical BIS stamp?
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
        {STATES.map((state) => (
          <label
            key={state.value}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:shadow-sm sm:flex-1 ${hallmarkState === state.value ? state.border + ' border-2' : 'border-[#E7D9BE] bg-white hover:border-[#B58A3A]/40 hover:bg-[#FFF9EA]'}`}
          >
            <input
              type="radio"
              name="hallmark_state"
              value={state.value}
              checked={hallmarkState === state.value}
              onChange={() => onChange(state.value)}
              className="mt-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className={`text-[13px] font-semibold ${hallmarkState === state.value ? state.ring : 'text-[#1F1612]'}`}>
                {state.icon} {state.label}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-[#9A8674]">{state.detail}</p>
            </div>
          </label>
        ))}
      </div>
      {hallmarkState === 'not_hallmarked' && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-800">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>Items with this status will appear in the <strong>Needs Hallmarking</strong> list so you can scan and send them to the centre later.</span>
        </div>
      )}
      {hallmarkState === 'stamped_no_huid' && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#B58A3A]/30 bg-[#F7EEDB] px-3 py-2.5 text-[11px] text-[#7A5A24]">
          <Stamp size={13} className="mt-0.5 shrink-0" />
          <span>Once you get the HUID certificate, open this item and fill in the HUID code. Status will auto-update.</span>
        </div>
      )}
    </section>
  );
}
