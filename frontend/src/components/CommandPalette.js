import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  CornerDownLeft,
  Download,
  GitMerge,
  Loader2,
  MapPin,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { get } from '../utils/api';
import { useDebouncedValue } from '../features/customers2/hooks/useDirectory';
import { cityLabel, fmtPhone, initials } from '../features/customers2/lib/format';
import { BTN_GHOST, CHIP, FIELD, FOCUS, HAIRLINE, SURFACE } from '../features/customers2/theme';

const ACTIONS = [
  {
    id: 'action-address-queue',
    label: 'Open address queue',
    hint: 'Customers still missing a mailing address',
    icon: MapPin,
    to: '/customers/address-queue',
  },
  {
    id: 'action-merge',
    label: 'Merge customers',
    hint: 'Review duplicate profiles',
    icon: GitMerge,
    to: '/customers?view=duplicates',
  },
  {
    id: 'action-mailing',
    label: 'Export mailing labels',
    hint: 'Printable label cards as a ZIP',
    icon: Download,
    event: 'navrang:mailing',
  },
];

export default function CommandPalette() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const lastFocusRef = useRef(null);
  const debouncedQuery = useDebouncedValue(query, 240);
  const term = debouncedQuery.trim();

  // Cmd/Ctrl+K opens from anywhere. Listening in the capture phase on
  // document lets us stop the event before a page-level bubble shortcut
  // (GlobalSearch also binds Cmd+K) acts on the same chord.
  useEffect(() => {
    const onKeyDown = (event) => {
      const chord = (event.metaKey || event.ctrlKey) && !event.altKey
        && String(event.key || '').toLowerCase() === 'k';
      if (chord) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
        return;
      }
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  // Focus management: the search box takes focus on open, and whatever was
  // focused before the palette opened gets it back on close. Without the
  // restore, closing from a table row drops keyboard users at the document top.
  useEffect(() => {
    if (open) {
      lastFocusRef.current = document.activeElement;
      const frame = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
    const previous = lastFocusRef.current;
    lastFocusRef.current = null;
    if (previous && typeof previous.focus === 'function') {
      requestAnimationFrame(() => previous.focus());
    }
    return undefined;
  }, [open]);

  // Reset the query each time the palette is opened: a stale search from a
  // previous visit is never what the user means now.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCustomers([]);
    setError('');
    setActiveIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  useEffect(() => {
    if (!open || term.length < 1) {
      setCustomers([]);
      setLoading(false);
      setError('');
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    get('/customers/directory', {
      params: { q: term, page_size: 8, sort: 'name', direction: 'asc' },
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        setCustomers(Array.isArray(response.data?.items) ? response.data.items : []);
        setError('');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setCustomers([]);
        setError(err?.sanitizedMessage || 'Could not search customers');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, term]);

  const sections = useMemo(() => {
    const groups = [{ id: 'actions', title: 'Actions', items: ACTIONS }];
    if (term) {
      groups.push({
        id: 'customers',
        title: 'Customers',
        items: customers.map((customer) => ({
          id: `customer-${customer.id}`,
          type: 'customer',
          customer,
        })),
      });
    }
    return groups;
  }, [term, customers]);

  // One flat list drives both arrow navigation and aria-activedescendant, so
  // the visual group headings never break the keyboard order.
  const items = useMemo(
    () => sections.flatMap((section) => section.items.map((item) => ({ ...item, sectionId: section.id }))),
    [sections],
  );

  useEffect(() => {
    setActiveIndex((current) => (items.length ? Math.min(current, items.length - 1) : 0));
  }, [items.length]);

  useEffect(() => {
    if (!open || !items.length) return;
    const id = items[activeIndex]?.id;
    if (!id) return;
    listRef.current?.querySelector(`[data-command-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, items]);

  const close = useCallback(() => setOpen(false), []);

  const run = useCallback((item) => {
    if (!item) return;
    setOpen(false);
    if (item.type === 'customer') {
      if (item.customer?.id) navigate(`/customer/${item.customer.id}`);
      return;
    }
    if (item.event) {
      window.dispatchEvent(new CustomEvent(item.event));
      return;
    }
    if (item.to) navigate(item.to);
  }, [navigate]);

  const onInputKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!items.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current + delta + items.length) % items.length);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      run(items[activeIndex]);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  if (!open) return null;

  const activeId = items[activeIndex]?.id;
  const customerCount = term ? customers.length : 0;
  let flatIndex = -1;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-start justify-center px-3 pt-[10vh] sm:pt-[14vh]">
      <div
        className="absolute inset-0 bg-[#2B1B12]/45 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={close}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className={`${SURFACE} relative flex max-h-[min(72vh,560px)] w-full max-w-[620px] flex-col overflow-hidden`}
      >
        <div className={`flex items-center gap-2.5 border-b px-3.5 ${HAIRLINE}`}>
          <Search className="h-4 w-4 shrink-0 text-[#7E6C5C]" aria-hidden="true" />
          <input
            ref={inputRef}
            id="command-palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeId ? `command-option-${activeId}` : undefined}
            aria-autocomplete="list"
            aria-label="Search customers or run a command"
            autoComplete="off"
            spellCheck="false"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={onInputKeyDown}
            placeholder="Search customers, or jump to an action"
            className={`${FIELD} h-12 border-0 bg-transparent px-0 text-[15px] focus:ring-0`}
          />
          {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#B58A3A]" aria-label="Searching" />}
          <button
            type="button"
            onClick={close}
            className={`${BTN_GHOST} ${FOCUS} shrink-0`}
            aria-label="Close command palette"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Esc</span>
          </button>
        </div>

        <div
          ref={listRef}
          id="command-palette-listbox"
          role="listbox"
          aria-label="Commands and customers"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
        >
          {sections.map((section) => (
            <div key={section.id} role="group" aria-labelledby={`command-group-${section.id}`}>
              <div
                id={`command-group-${section.id}`}
                className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7E6C5C]"
              >
                {section.title}
                {section.id === 'customers' && customerCount > 0 ? ` · ${customerCount}` : ''}
              </div>

              {section.id === 'customers' && term && !loading && customers.length === 0 && !error && (
                <p className="px-2.5 pb-2 pt-1 text-sm text-[#7E6C5C]">
                  No customers match “{term}”.
                </p>
              )}

              {section.id === 'customers' && error && (
                <p className="px-2.5 pb-2 pt-1 text-sm text-[#8A1414]">{error}</p>
              )}

              {section.items.map((item) => {
                flatIndex += 1;
                const index = flatIndex;
                const active = index === activeIndex;
                const Icon = section.id === 'customers' ? UserRound : item.icon;
                const label = section.id === 'customers' ? item.customer?.name : item.label;
                const hint = section.id === 'customers'
                  ? [cityLabel(item.customer), fmtPhone(item.customer?.contact)].filter(Boolean).join(' · ')
                  : item.hint;

                return (
                  <div
                    key={item.id}
                    id={`command-option-${item.id}`}
                    data-command-id={item.id}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => run(item)}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${active ? 'bg-[#F0E8D6]' : 'bg-transparent'}`}
                  >
                    {section.id === 'customers' ? (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#D8CDBB] bg-[#FFFDF8] text-[11px] font-semibold text-[#5C0E1B]" aria-hidden="true">
                        {initials(label)}
                      </span>
                    ) : (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#D8CDBB] bg-[#FFFDF8] text-[#5B4A3E]" aria-hidden="true">
                        <Icon className="h-4 w-4" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[#1F1612]">{label || 'Unnamed customer'}</span>
                      {hint && <span className="block truncate text-[11px] text-[#7E6C5C]">{hint}</span>}
                    </span>
                    {active && (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#B58A3A]" aria-hidden="true" />
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          {!items.length && (
            <p className="px-2.5 py-6 text-center text-sm text-[#7E6C5C]">Nothing to run.</p>
          )}
        </div>

        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t bg-[#FFFDF8] px-3.5 py-2 text-[11px] text-[#7E6C5C] ${HAIRLINE}`}>
          <span className="inline-flex items-center gap-1">
            <kbd className={`${CHIP} border-[#E0D4BF] bg-white text-[10px] text-[#5B4A3E]`}>
              <ArrowUp className="h-3 w-3" aria-hidden="true" />
              <ArrowDown className="h-3 w-3" aria-hidden="true" />
            </kbd>
            navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className={`${CHIP} border-[#E0D4BF] bg-white text-[10px] text-[#5B4A3E]`}>
              <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
            </kbd>
            open
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className={`${CHIP} border-[#E0D4BF] bg-white text-[10px] text-[#5B4A3E]`}>esc</kbd>
            close
          </span>
          <span className="ml-auto inline-flex items-center gap-1">
            <kbd className={`${CHIP} border-[#E0D4BF] bg-white text-[10px] text-[#5B4A3E]`}>⌘K</kbd>
            anywhere
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

