import React, { useEffect } from 'react';
import { X } from 'lucide-react';


export default function ResponsiveFormSheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = 'sm:max-w-2xl',
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 flex items-stretch justify-center bg-white sm:items-center sm:bg-black/55 sm:p-4"
      style={{ zIndex: 100 }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className={`flex h-[100dvh] w-full flex-col overflow-hidden bg-white sm:h-auto sm:max-h-[92dvh] ${maxWidth} sm:rounded-lg sm:shadow-2xl`}>
        <header className="flex flex-none items-start justify-between gap-4 border-b border-[#E7D9BE] bg-white px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-5 sm:py-4">
          <div className="min-w-0 pt-1">
            <h2 className="text-lg font-semibold leading-6 text-[#241813]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs leading-5 text-[#7A685C]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-[#E7D9BE] text-[#6E5A4E] active:bg-[#F7F4EF]"
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {children}
        </div>

        {footer && (
          <footer className="flex-none border-t border-[#E7D9BE] bg-white px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-5 sm:pb-4">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}


export function SheetSection({ title, description, children, className = '' }) {
  return (
    <section className={`border-b border-[#EEE5D8] pb-5 last:border-b-0 last:pb-0 ${className}`}>
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-[#35251E]">{title}</h3>
        {description && <p className="mt-0.5 text-xs leading-5 text-[#8E7E72]">{description}</p>}
      </div>
      {children}
    </section>
  );
}


export function SheetField({ label, hint, children, className = '' }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-xs font-semibold text-[#5C4A3F]">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[11px] leading-4 text-[#8E7E72]">{hint}</span>}
    </label>
  );
}
