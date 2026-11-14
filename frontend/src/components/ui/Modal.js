import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/**
 * Modal — the one true overlay layer for billing popups.
 *
 * Why a portal: invoice cards animate in with a transform (m-stagger) and the
 * list rows keep compositor layers alive, so a `position: fixed` child rendered
 * inside a card is positioned against the CARD, not the viewport, and its
 * z-index cannot escape the card's stacking context. That is how the Jewellery
 * cards sheet ended up half-hidden behind the mobile bottom nav. Rendering into
 * document.body puts every modal above the nav (z-50) in the root context.
 *
 * Also locks body scroll while open and closes on Escape, so background lists
 * never scroll under a sheet on iOS.
 */
export default function Modal({ onClose, z = 65, align = 'center', className = '', backdropClass = 'bg-[#1F1612]/45', children, dismissible = true }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape' && dismissible) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, dismissible]);

  const alignment = align === 'end'
    ? 'items-end sm:items-center'
    : align === 'end-mobile'
      ? 'items-end md:items-center'
      : 'items-center';

  return createPortal(
    <div
      className={`fixed inset-0 flex ${alignment} justify-center ${backdropClass} ${className}`}
      style={{ zIndex: z }}
      onClick={() => dismissible && onClose?.()}
      role="dialog"
      aria-modal="true"
    >
      {children}
    </div>,
    document.body
  );
}