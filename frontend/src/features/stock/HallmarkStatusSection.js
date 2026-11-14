import React from 'react';
import { CircleSlash2, ShieldCheck, Stamp } from 'lucide-react';

const STATES = [
  {
    value: 'hallmark_without_bis',
    hallmarkState: 'stamped_no_huid',
    hasBisHallmark: false,
    Icon: Stamp,
    label: 'Hallmark present, no BIS triangle',
    detail: 'A hallmark stamp is visible, but the BIS triangle mark is not on the piece.',
    border: 'border-[#B58A3A]/50 bg-[#F7EEDB]/50',
    tone: 'text-[#7A5A24]',
  },
  {
    value: 'bis_without_huid',
    hallmarkState: 'stamped_no_huid',
    hasBisHallmark: true,
    Icon: ShieldCheck,
    label: 'BIS hallmark present',
    detail: 'The BIS triangle mark is visible. Add the HUID number when it becomes available.',
    border: 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.1)]',
    tone: 'text-[hsl(var(--success))]',
  },
  {
    value: 'not_hallmarked',
    hallmarkState: 'not_hallmarked',
    hasBisHallmark: false,
    Icon: CircleSlash2,
    label: 'Not yet hallmarked',
    detail: 'No hallmark stamp. This item needs to be sent to a hallmarking centre.',
    border: 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40',
    tone: 'text-[#7A591D] dark:text-[#C89B4B]',
  },
];

export default function HallmarkStatusSection({ hallmarkState, hasBisHallmark, huids, onChange }) {
  const hasAnyHuid = (huids || []).some((slot) => {
    const code = String(slot.huid || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 6;
  });

  if (hasAnyHuid) return null;
  const effectiveHallmarkState = hallmarkState === 'huid_done' ? 'stamped_no_huid' : hallmarkState;

  return (
    <section className="rounded-card border border-[#E7D9BE] bg-card p-4 sm:p-5 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <Stamp size={16} className="text-[#9A8674]" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A8674]">Hallmark status</span>
        <span className="ml-1 rounded-full bg-[#F5EEDC] px-2 py-0.5 text-[10px] font-semibold text-[#7A5A24]">No HUID yet</span>
      </div>
      <p className="mb-3 text-[12px] leading-snug text-[#9A8674]">
        Choose the exact hallmark visible on this item. Only one option can be selected.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        {STATES.map((state) => {
          const selected = effectiveHallmarkState === state.hallmarkState
            && (state.hallmarkState !== 'stamped_no_huid'
              || Boolean(hasBisHallmark) === state.hasBisHallmark);
          const Icon = state.Icon;
          return (
            <label
              key={state.value}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:shadow-sm ${selected ? `${state.border} border-2` : 'border-[#E7D9BE] bg-white hover:border-[#B58A3A]/40 hover:bg-[#FFF9EA]'}`}
            >
              <input
                type="radio"
                name="hallmark_state"
                value={state.value}
                checked={selected}
                onChange={() => onChange({
                  hallmark_state: state.hallmarkState,
                  has_bis_hallmark: state.hasBisHallmark,
                })}
                className="mt-0.5 shrink-0"
              />
              <div className="min-w-0">
                <div className={`flex items-start gap-1.5 text-[13px] font-semibold ${selected ? state.tone : 'text-[#1F1612]'}`}>
                  <Icon size={15} className="mt-0.5 shrink-0" />
                  <span>{state.label}</span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[#9A8674]">{state.detail}</p>
              </div>
            </label>
          );
        })}
      </div>
      {effectiveHallmarkState === 'not_hallmarked' && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-3 py-2.5 text-[11px] text-[#7A591D] dark:text-[#C89B4B]">
          <CircleSlash2 size={13} className="mt-0.5 shrink-0" />
          <span>It will appear in <strong>Needs Hallmarking</strong> so it can be sent to the centre later.</span>
        </div>
      )}
      {effectiveHallmarkState === 'stamped_no_huid' && !hasBisHallmark && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#B58A3A]/30 bg-[#F7EEDB] px-3 py-2.5 text-[11px] text-[#7A5A24]">
          <Stamp size={13} className="mt-0.5 shrink-0" />
          <span>Saved as hallmarked without the BIS triangle mark.</span>
        </div>
      )}
      {effectiveHallmarkState === 'stamped_no_huid' && hasBisHallmark && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-3 py-2.5 text-[11px] text-[hsl(var(--success))]">
          <ShieldCheck size={13} className="mt-0.5 shrink-0" />
          <span>BIS hallmark is saved. Add the HUID number when it becomes available.</span>
        </div>
      )}
    </section>
  );
}
