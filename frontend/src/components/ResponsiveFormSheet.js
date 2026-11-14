import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';


function readVisualViewport() {
  const viewport = window.visualViewport;
  return {
    width: Math.round(viewport?.width || window.innerWidth),
    height: Math.round(viewport?.height || window.innerHeight),
    top: Math.round(viewport?.offsetTop || 0),
    left: Math.round(viewport?.offsetLeft || 0),
  };
}


export default function ResponsiveFormSheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = 'sm:max-w-2xl',
}) {
  const [viewport, setViewport] = useState(readVisualViewport);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    const visualViewport = window.visualViewport;
    const updateViewport = () => {
      const next = readVisualViewport();
      setViewport((current) => (
        current.width === next.width
        && current.height === next.height
        && current.top === next.top
        && current.left === next.left
          ? current
          : next
      ));
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };

    updateViewport();
    visualViewport?.addEventListener('resize', updateViewport);
    visualViewport?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      visualViewport?.removeEventListener('resize', updateViewport);
      visualViewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return createPortal((
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed left-0 top-0 flex items-stretch justify-center overflow-hidden bg-[#F7F4EF] dark:bg-[#1A1310] sm:items-center sm:bg-black/55 dark:sm:bg-black/60 sm:p-4"
      style={{
        zIndex: 100,
        width: `${viewport.width}px`,
        height: `${viewport.height}px`,
        top: `${viewport.top}px`,
        left: `${viewport.left}px`,
      }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className={`flex h-full w-full flex-col overflow-hidden bg-[#FFFDF8] dark:bg-[#241C18] sm:h-auto sm:max-h-full ${maxWidth} sm:rounded-card sm:shadow-card-lg`}>
        <header className="flex flex-none items-start justify-between gap-4 border-b border-[#E7D9BE] bg-[#FFFDF8] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-[#3A2F26] dark:bg-[#241C18] sm:px-5 sm:py-4">
          <div className="min-w-0 pt-1">
            <h2 className="font-display text-lg font-semibold leading-6 text-[#241813] dark:text-[#F1EAE0]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs leading-5 text-[#7A685C] dark:text-[#CBBBA9]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-[#E7D9BE] text-[#6E5A4E] active:bg-[#F7F4EF] dark:border-[#3A2F26] dark:text-[#CBBBA9] dark:active:bg-[#3A2F26]"
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-card px-4 py-4 sm:px-5">
          {children}
        </div>

        {footer && (
          <footer className="flex-none border-t border-[#E7D9BE] bg-[#FFFDF8] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(60,40,20,0.06)] dark:border-[#3A2F26] dark:bg-[#241C18] sm:px-5 sm:pb-4">
            {footer}
          </footer>
        )}
      </div>
    </div>
  ), document.body);
}


export function SheetSection({ title, description, children, className = '' }) {
  return (
    <section className={`border-b border-[#EEE5D8] pb-5 last:border-b-0 last:pb-0 dark:border-[#3A2F26] ${className}`}>
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-[#35251E] dark:text-[#F1EAE0]">{title}</h3>
        {description && <p className="mt-0.5 text-xs leading-5 text-[#8E7E72] dark:text-[#CBBBA9]">{description}</p>}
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
