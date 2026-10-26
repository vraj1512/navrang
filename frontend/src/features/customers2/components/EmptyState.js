import React from 'react';
import { AlertTriangle, Search, Users } from 'lucide-react';

const ICONS = { users: Users, search: Search, warning: AlertTriangle };

export default function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
  icon = 'users',
  tone = 'neutral',
}) {
  const Icon = ICONS[icon] || Users;
  const danger = tone === 'danger';
  return (
    <div className={`px-6 py-14 text-center ${danger ? 'bg-[#FBF1F1]' : 'bg-[#FFFDF8]'}`}>
      <div className={`mx-auto grid h-12 w-12 place-items-center rounded-full ${danger ? 'bg-[#F3E0E0] text-[#8A1414]' : 'bg-[#F0E8D6] text-[#5C0E1B]'}`}>
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="mt-4 font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.015em] text-[#1F1612]">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-[44ch] text-[12px] leading-5 text-[#7E6C5C]">{body}</p>}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex min-h-9 items-center justify-center rounded-xl border border-[#D8CDBB] bg-white px-4 text-[12px] font-semibold text-[#1F1612] transition-colors hover:border-[#B58A3A]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
