import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { MapPin, Merge, MessageCircle, Phone, UserRound, X } from 'lucide-react';
import { whatsappHref } from '../lib/format';
import { FOCUS } from '../theme';

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function telHref(phone) {
  const raw = digits(phone);
  if (!raw) return '';
  // Already country-prefixed numbers keep their prefix; bare numbers are
  // assumed to be Indian 10-digit mobiles.
  if (raw.length > 10) return `tel:+${raw}`;
  if (raw.length === 10) return `tel:+91${raw}`;
  return `tel:${raw}`;
}

function ActionButton({ icon: Icon, label, hint, onClick, href, disabled, tone = 'default' }) {
  const base = `flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors ${FOCUS}`;
  const tones = {
    default: 'border-[#E7DCC6] bg-white text-[#2B1B12] hover:border-[#B58A3A] hover:bg-[#FFFDF8]',
    primary: 'border-[#5C0E1B] bg-[#5C0E1B] text-[#FFFDF8] hover:bg-[#7A1F2E]',
  };
  const className = `${base} ${tones[tone] || tones.default} ${disabled ? 'pointer-events-none opacity-40' : ''}`;

  const content = (
    <>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      <span className="leading-tight">{label}</span>
      {hint ? <span className="sr-only">{hint}</span> : null}
    </>
  );

  if (href) {
    return (
      <a href={href} onClick={onClick} className={className} aria-disabled={disabled || undefined} aria-label={hint || label}>
        {content}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={className}
      aria-label={hint || label}
    >
      {content}
    </button>
  );
}

// Mobile-only quick action sheet for a single directory customer.
// Props { customer, onAddAddress, onMerge, onClose }.
export default function MobileQuickActions({ customer, onAddAddress, onMerge, onClose }) {
  const sheetRef = useRef(null);
  const closeRef = useRef(null);

  const close = useCallback(() => {
    if (typeof onClose === 'function') onClose();
  }, [onClose]);

  useEffect(() => {
    const previous = typeof document !== 'undefined' ? document.activeElement : null;
    // Focus the sheet itself (not a destructive action) so screen readers
    // announce the dialog before the user starts tabbing.
    if (sheetRef.current) sheetRef.current.focus();
    return () => {
      if (previous && typeof previous.focus === 'function') {
        try { previous.focus(); } catch (error) { /* element already gone */ }
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [close]);

  if (!customer) return null;

  const waHref = whatsappHref(customer.phone);
  const callHref = telHref(customer.phone);
  const profilePath = `/customer/${encodeURIComponent(customer.id)}`;
  const name = customer.name || 'Customer';

  const run = (handler) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (typeof handler === 'function') handler(customer);
    close();
  };

  const handleNavigate = () => close();

  const sheet = (
    <div className="md:hidden" data-testid="mobile-quick-actions">
      <div
        className="fixed inset-0 z-[60] bg-[#1F1612]/40 backdrop-blur-[1px]"
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Quick actions for ${name}`}
        tabIndex={-1}
        className="fixed inset-x-0 bottom-0 z-[65] rounded-t-[20px] border-t border-[#E7DCC6] bg-[#FFFDF8] pb-[calc(env(safe-area-inset-bottom,0px)+12px)] shadow-[0_-8px_30px_rgba(60,40,20,0.18)] focus:outline-none"
      >
        <div className="flex justify-center pt-2">
          <span className="h-1 w-9 rounded-full bg-[#D8CDBB]" aria-hidden="true" />
        </div>

        <div className="flex items-start justify-between gap-3 px-4 pt-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Quick actions</div>
            <div className="truncate text-sm font-semibold text-[#1F1612]">{name}</div>
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={close}
            aria-label="Close quick actions"
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#5B4A3E] transition-colors hover:bg-[#F0E8D6] ${FOCUS}`}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 px-4 pb-1 pt-3">
          <ActionButton
            icon={Phone}
            label="Call"
            href={callHref || undefined}
            disabled={!callHref}
            hint={callHref ? `Call ${name}` : 'No phone number on file'}
          />
          <ActionButton
            icon={MessageCircle}
            label="WhatsApp"
            href={waHref || undefined}
            disabled={!waHref}
            hint={waHref ? `WhatsApp ${name}` : 'No valid mobile number on file'}
          />
          <ActionButton
            icon={MapPin}
            label="Add address"
            onClick={run(onAddAddress)}
            hint={`Add address for ${name}`}
          />
          <ActionButton
            icon={Merge}
            label="Merge"
            onClick={run(onMerge)}
            hint={`Merge ${name} with another customer`}
          />
          <Link
            to={profilePath}
            onClick={handleNavigate}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl border border-[#5C0E1B] bg-[#5C0E1B] px-2 py-2 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-[#7A1F2E] ${FOCUS}`}
            aria-label={`View profile for ${name}`}
          >
            <UserRound className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="leading-tight">Profile</span>
          </Link>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return sheet;
  return createPortal(sheet, document.body);
}