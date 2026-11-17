import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, ImagePlus, Pencil } from 'lucide-react';
import { convertToApiUrl } from '../../utils/imageUtils';
import { formatDate, formatRail, parseLedgerDate } from './format';

/* ── voucher + photo thumbnails ─────────────────────────────────────────
 * Paper is shown on the collapsed row, both columns, so a settlement voucher
 * can be read against the entry vouchers it relates to without opening a modal.
 */

const MAX_THUMBS = 3;

export const VoucherStrip = ({ vouchers = [], photos = [], onOpen, onAttach, attachDisabled }) => {
  const all = [
    ...vouchers.map((src, index) => ({ src, kind: 'voucher', index })),
    ...photos.map((src, index) => ({ src, kind: 'photo', index })),
  ];
  const shown = all.slice(0, MAX_THUMBS);
  const hidden = all.length - shown.length;

  return (
    <div className="led-thumbs">
      {shown.map((item) => (
        <button
          key={`${item.kind}-${item.index}`}
          type="button"
          className={`led-thumb${item.kind === 'photo' ? ' ph' : ''}`}
          aria-label={`${item.kind === 'photo' ? 'Photo' : 'Voucher'} ${item.index + 1}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.(convertToApiUrl(item.src), item.kind, item.index);
          }}
        >
          <i />
          <i />
          <i />
          <i />
        </button>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className="more"
          aria-label={`Show ${hidden} more pages`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.(convertToApiUrl(all[MAX_THUMBS].src), all[MAX_THUMBS].kind, MAX_THUMBS);
          }}
        >
          +{hidden}
        </button>
      )}
      {all.length === 0 && !attachDisabled && (
        <button
          type="button"
          className="led-addthumb"
          aria-label="Attach voucher"
          onClick={(event) => {
            event.stopPropagation();
            onAttach?.();
          }}
        >
          <ImagePlus className="led-ic" />
        </button>
      )}
    </div>
  );
};

/* ── inline date editor ───────────────────────────────────────────────── */

const todayIso = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

const DatePopover = ({ anchorRect, value, label, onCancel, onSave, saving, error }) => {
  const [draft, setDraft] = useState(parseLedgerDate(value)?.iso || '');
  const POP_WIDTH = 250;
  const left = anchorRect
    ? Math.max(12, Math.min(anchorRect.left, window.innerWidth - POP_WIDTH - 12))
    : 12;
  const top = anchorRect ? anchorRect.bottom + 8 : 80;

  return createPortal(
    <div
      className="led-datepop"
      role="dialog"
      aria-label={`${label} picker`}
      style={{ position: 'fixed', left, top, zIndex: 90, width: POP_WIDTH }}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="led-dlbl">{label}</div>
      <input
        type="date"
        value={draft}
        max={todayIso()}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSave(draft);
          if (event.key === 'Escape') onCancel();
        }}
      />
      {error && <div className="led-dateerr">{error}</div>}
      <div className="led-row2">
        <button type="button" className="led-btn led-btn-outline" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="led-btn led-btn-wine"
          disabled={saving || !draft || draft === parseLedgerDate(value)?.iso}
          onClick={() => onSave(draft)}
        >
          {saving ? 'Saving…' : 'Save date'}
        </button>
      </div>
      <div className="led-dhint">
        Saving re-sorts by date and writes an audit entry. <b>No amount changes.</b>
      </div>
    </div>,
    document.body
  );
};

/**
 * variant="rail"   renders the calendar tile itself as the control (entries)
 * variant="inline" renders the date text with a pencil (settlements, returns)
 */
export const DateControl = ({ value, label, onSave, disabled, variant = 'inline' }) => {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const close = useCallback(() => {
    setOpen(false);
    setError('');
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (anchorRef.current && anchorRef.current.contains(event.target)) return;
      if (event.target.closest?.('.led-datepop')) return;
      close();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const handleOpen = (event) => {
    event.stopPropagation();
    if (disabled) return;
    setRect(event.currentTarget.getBoundingClientRect());
    setOpen((prev) => !prev);
  };

  const handleSave = async (iso) => {
    if (!iso) return;
    if (typeof onSave !== 'function') {
      setError('Date editing is unavailable in this tab. Reload the page and try again.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(iso);
      setOpen(false);
    } catch (err) {
      setError(err?.userMessage || 'Could not save the date');
    } finally {
      setSaving(false);
    }
  };

  const rail = formatRail(value);

  return (
    <>
      {variant === 'rail' ? (
        <button
          ref={anchorRef}
          type="button"
          className="led-daterail"
          onClick={handleOpen}
          disabled={disabled}
          aria-label={`${label}: ${formatDate(value)}. Click to change.`}
          aria-haspopup="dialog"
        >
          <div className="d">{rail.day}</div>
          <div className="m">{rail.month}</div>
        </button>
      ) : (
        <button
          ref={anchorRef}
          type="button"
          className="led-inlinedate"
          onClick={handleOpen}
          disabled={disabled}
          aria-label={`${label}: ${formatDate(value)}. Click to change.`}
          aria-haspopup="dialog"
        >
          {formatDate(value)}
          <Pencil className="led-ic" />
        </button>
      )}

      {open && (
        <DatePopover
          anchorRect={rect}
          value={value}
          label={label}
          onCancel={close}
          onSave={handleSave}
          saving={saving}
          error={error}
        />
      )}
    </>
  );
};

/* ── reorder controls ─────────────────────────────────────────────────── */

export const ReorderControls = ({ onMove, canMoveUp, canMoveDown, disabled }) => (
  <div className="led-reorder" role="group" aria-label="Reorder row">
    <button
      type="button"
      className="led-rbtn"
      aria-label="Move up"
      disabled={disabled || !canMoveUp}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled && canMoveUp) onMove(-1);
      }}
    >
      <ChevronUp className="led-ic" />
    </button>
    <button
      type="button"
      className="led-rbtn"
      aria-label="Move down"
      disabled={disabled || !canMoveDown}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled && canMoveDown) onMove(1);
      }}
    >
      <ChevronDown className="led-ic" />
    </button>
  </div>
);

/* ── balance sign ─────────────────────────────────────────────────────── */

export const balanceStatus = (value) => {
  const n = Number(value) || 0;
  if (Math.abs(n) < 0.01) return 'clear';
  return n > 0 ? 'owed' : 'excess';
};

export const STATUS_WORD = {
  owed: 'Owed',
  clear: 'Settled',
  excess: 'Excess paid',
};
