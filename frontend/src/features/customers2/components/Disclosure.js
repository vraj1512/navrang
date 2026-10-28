import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * A disclosure that matches the directory's card language. Children mount only
 * while open, so an expensive panel (celebrations scans the customer list) does
 * not run on page load.
 */
export default function Disclosure({ title, summary, children, className = '', id }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      id={id}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={`group rounded-[18px] border border-[#E7DCC6] bg-white ${className}`}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-t-[18px] px-4 py-3 text-sm font-semibold text-[#2B1B12] transition-colors hover:bg-[#FFFDF8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A3A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F4EF]">
        <span className="min-w-0 truncate">{title}</span>
        <span className="flex shrink-0 items-center gap-2 text-[11px] font-normal text-[#7E6C5C]">
          {summary}
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </summary>
      {open && <div className="border-t border-[#EFE6D6] px-4 py-4">{children}</div>}
    </details>
  );
}