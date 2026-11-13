import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Home,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  SkipForward,
  UserRound,
  Users,
} from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { get, patch } from '../utils/api';
import { whatsappHref } from '../features/customers2/lib/format';
import { hasStreetText, isBlankText } from '../features/customers2/lib/blank';
import useOfflineAddressQueue from '../features/customers2/hooks/useOfflineAddressQueue';
import {
  FIELD,
  FIELD_LABEL,
  FOCUS,
  SURFACE,
  SURFACE_SOFT,
} from '../features/customers2/theme';

const LIMIT = 1000;
const EMPTY_FORM = { address: '', village: '', city: '', pincode: '' };

// Mirrors the backend queue predicate, so the progress counts shrink the same
// way the server's counts do after a save.
const isBlank = (value) => isBlankText(value);
const needsAddress = (customer) => !hasStreetText(customer);
const needsPincode = (customer) => isBlank(customer?.pincode);
const hasAddressGap = (customer) => needsAddress(customer) || needsPincode(customer);

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function telHref(phone) {
  const raw = digits(phone);
  if (!raw) return '';
  if (raw.length > 10) return `tel:+${raw}`;
  if (raw.length === 10) return `tel:+91${raw}`;
  return `tel:${raw}`;
}

function addressLine(customer) {
  const parts = [
    customer?.address,
    customer?.village,
    customer?.city,
    customer?.state,
    customer?.pincode,
  ].map((part) => String(part ?? '').trim()).filter((part) => part && !/^(na|n\/a)$/i.test(part));
  return parts.join(', ');
}

const INPUT = `${FIELD} !h-11`;
const ACTION = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

function Field({ id, label, value, onChange, placeholder, inputMode, maxLength, hint }) {
  return (
    <label htmlFor={id} className="block">
      <span className={FIELD_LABEL}>{label}</span>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        autoComplete="off"
        className={INPUT}
      />
      {hint ? <span className="mt-1 block text-[11px] text-[#7E6C5C]">{hint}</span> : null}
    </label>
  );
}

export default function AddressQueuePage() {
  const { pending, enqueue } = useOfflineAddressQueue();
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ no_address: 0, no_pincode: 0, total: 0 });
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState(EMPTY_FORM);
  const [household, setHousehold] = useState(null);
  const [status, setStatus] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const current = items[index] || null;
  const currentId = current?.id;
  const familyId = current?.family_id;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await get('/customer-address-queue', { params: { limit: LIMIT } });
      const data = response.data || response;
      setItems(Array.isArray(data.items) ? data.items : []);
      setCounts(data.counts || { no_address: 0, no_pincode: 0, total: 0 });
      setIndex(0);
      setStatus({});
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not load the address queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Seed the form from the customer, then ask the household for an address
  // only when this customer actually belongs to one.
  useEffect(() => {
    setForm({
      address: current?.address || '',
      village: current?.village || '',
      city: current?.city || '',
      pincode: current?.pincode || '',
    });
    setHousehold(null);
    if (!familyId) return undefined;

    let alive = true;
    get('/customers/families', { params: { family_id: familyId } })
      .then((response) => {
        if (!alive) return;
        const data = response.data || response;
        const family = (data.families || [])[0] || null;
        setHousehold(family);
      })
      .catch(() => {
        if (alive) setHousehold(null);
      });
    return () => { alive = false; };
  }, [currentId, current?.address, current?.village, current?.city, current?.pincode, familyId]);

  const householdAddress = useMemo(() => {
    if (!household) return null;
    const member = (household.members || []).find(
      (row) => !isBlank(row.address) || !isBlank(row.village) || !isBlank(row.city),
    );
    if (!member) return null;
    return {
      address: member.address || '',
      village: member.village || '',
      city: member.city || '',
      pincode: member.pincode || '',
    };
  }, [household]);

  const next = useCallback(() => {
    setIndex((value) => Math.min(value + 1, items.length));
  }, [items.length]);

  const previous = useCallback(() => {
    setIndex((value) => Math.max(value - 1, 0));
  }, []);

  const updateCounts = useCallback((before, after) => {
    setCounts((prev) => {
      const nextCounts = { ...prev };
      if (needsAddress(before) && !needsAddress(after)) {
        nextCounts.no_address = Math.max(0, (nextCounts.no_address || 0) - 1);
      }
      if (needsPincode(before) && !needsPincode(after)) {
        nextCounts.no_pincode = Math.max(0, (nextCounts.no_pincode || 0) - 1);
      }
      if (hasAddressGap(before) && !hasAddressGap(after)) {
        nextCounts.total = Math.max(0, (nextCounts.total || 0) - 1);
      }
      return nextCounts;
    });
  }, []);

  const save = useCallback(async () => {
    if (!current || saving) return;
    const payload = {
      address: form.address.trim(),
      village: form.village.trim(),
      city: form.city.trim(),
      pincode: form.pincode.trim(),
    };
    if (payload.pincode && !/^\d{6}$/.test(payload.pincode)) {
      toast.error('Pincode must be 6 digits.');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueue(current.id, payload);
      updateCounts(current, { ...current, ...payload });
      setItems((prev) => prev.map((item) => (
        item.id === current.id ? { ...item, ...payload } : item
      )));
      setStatus((prev) => ({ ...prev, [current.id]: 'saved' }));
      toast.success('Saved on this device. It will sync when you are back online.');
      next();
      return;
    }

    setSaving(true);
    try {
      const response = await patch(
        `/customers/${encodeURIComponent(current.id)}/address`,
        payload,
      );
      const saved = response.data || response;
      updateCounts(current, { ...current, ...payload });
      setItems((prev) => prev.map((item) => (
        item.id === current.id ? { ...item, ...payload } : item
      )));
      setStatus((prev) => ({ ...prev, [current.id]: 'saved' }));
      toast.success(saved?.name ? `${saved.name} saved` : 'Address saved');
      next();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not save the address. Try again.');
    } finally {
      setSaving(false);
    }
  }, [current, form, saving, next, updateCounts, enqueue]);

  const skip = useCallback(() => {
    if (!current || saving) return;
    setStatus((prev) => ({ ...prev, [current.id]: 'skipped' }));
    next();
  }, [current, next, saving]);

  // Enter saves, J/K move. J/K stay out of the way while a field is focused so
  // typing a village called "Jambu" is not read as navigation.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const tag = target?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      if (event.key === 'Enter') {
        // Buttons and links keep their native Enter behaviour (Skip, Call,
        // Previous). The form's submit button still reaches save via onSubmit.
        if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
        event.preventDefault();
        save();
        return;
      }
      if (typing) return;
      const key = event.key.toLowerCase();
      if (key === 'j') {
        event.preventDefault();
        next();
      } else if (key === 'k') {
        event.preventDefault();
        previous();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save, next, previous]);

  const position = Math.min(index + 1, items.length);
  const progress = items.length ? Math.round((index / items.length) * 100) : 0;
  const total = Math.max(counts.total || 0, items.length);
  const waHref = current ? whatsappHref(current.contact) : '';
  const callHref = current ? telHref(current.contact) : '';
  const currentAddress = current ? addressLine(current) : '';

  let body;
  if (loading) {
    body = (
      <div className={`${SURFACE} px-5 py-12 text-center text-sm text-[#7E6C5C]`}>
        Loading the address queue...
      </div>
    );
  } else if (error) {
    body = (
      <div className={`${SURFACE} px-5 py-10 text-center`}>
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FBF1F1] text-[#8A1414]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-4 font-semibold text-[#1F1612]">The queue did not load</p>
        <p className="mt-1 text-sm text-[#7E6C5C]">{error}</p>
        <button type="button" onClick={load} className={`mt-4 ${ACTION} border border-[#D8CDBB] bg-white text-[#1F1612] hover:border-[#B58A3A]`}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <div className={`${SURFACE} px-5 py-12 text-center`}>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="mt-4 text-lg font-semibold text-[#1F1612]">Every customer has an address</p>
        <p className="mx-auto mt-1 max-w-[42ch] text-sm text-[#7E6C5C]">
          Nothing is missing a street line or a pincode. The directory is ready to mail and route.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={load} className={`${ACTION} border border-[#D8CDBB] bg-white text-[#1F1612] hover:border-[#B58A3A]`}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Check again
          </button>
          <Link to="/customers" className={`${ACTION} bg-[hsl(var(--success))] text-white hover:bg-[hsl(var(--success))]`}>
            <UserRound className="h-4 w-4" aria-hidden="true" /> Customer directory
          </Link>
        </div>
      </div>
    );
  } else if (!current) {
    body = (
      <div className={`${SURFACE} px-5 py-12 text-center`}>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="mt-4 text-lg font-semibold text-[#1F1612]">You reached the end of the queue</p>
        <p className="mx-auto mt-1 max-w-[42ch] text-sm text-[#7E6C5C]">
          {counts.total
            ? (counts.total > items.length
              ? `${counts.total} customers still need an address or pincode. Showing the first ${items.length}; save or skip through them and refresh to load the rest.`
              : `${counts.total} customers still need an address or pincode. Refresh after saving to reload the queue.`)
            : 'Every customer now has a full address.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={load} className={`${ACTION} bg-[hsl(var(--success))] text-white hover:bg-[hsl(var(--success))]`}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Reload queue
          </button>
          <button type="button" onClick={previous} className={`${ACTION} border border-[#D8CDBB] bg-white text-[#1F1612] hover:border-[#B58A3A]`}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back to last customer
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        <section className={`${SURFACE} overflow-hidden`}>
          <div className="flex items-start justify-between gap-3 border-b border-[#EFE6D6] px-4 py-4">
            <div className="min-w-0">
              <h2 className="truncate font-['Space_Grotesk'] text-xl font-semibold tracking-[-0.015em] text-[#1F1612]">
                {current.name || 'Unnamed customer'}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7E6C5C]">
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  {current.contact || 'No phone'}
                </span>
                {current.family_id ? (
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    Household {household?.member_count ? `of ${household.member_count}` : ''}
                  </span>
                ) : null}
                {current.munim_user_id ? <span>Old ERP {current.munim_user_id}</span> : null}
              </div>
            </div>
            <Link
              to={`/customer/${encodeURIComponent(current.id)}`}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] ${FOCUS}`}
            >
              Profile
            </Link>
          </div>

          <div className={`${SURFACE_SOFT} mx-4 mt-4 px-3 py-3`}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#7E6C5C]">
              Current address
            </div>
            {currentAddress ? (
              <p className="mt-1 text-sm leading-5 text-[#1F1612]">{currentAddress}</p>
            ) : (
              <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-[#9C7530] dark:text-[#C89B4B]">
                <MapPin className="h-4 w-4" aria-hidden="true" /> Nothing on file
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {needsAddress(current) ? (
                <span className="inline-flex items-center rounded-full border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 text-[11px] font-semibold text-[#9C7530] dark:text-[#C89B4B]">
                  No street address
                </span>
              ) : null}
              {needsPincode(current) ? (
                <span className="inline-flex items-center rounded-full border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 text-[11px] font-semibold text-[#9C7530] dark:text-[#C89B4B]">
                  No pincode
                </span>
              ) : null}
              {current.family_id ? (
                <Link
                  to="/customer-families"
                  className={`inline-flex items-center gap-1 rounded-full border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-2 py-0.5 text-[11px] font-semibold text-[hsl(var(--success))] ${FOCUS}`}
                >
                  <Home className="h-3 w-3" aria-hidden="true" /> View household
                </Link>
              ) : null}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2 px-4">
            {callHref ? (
              <a href={callHref} className={`${ACTION} flex-1 border border-[#D8CDBB] bg-white text-[#2B1B12] hover:border-[#B58A3A]`}>
                <Phone className="h-4 w-4" aria-hidden="true" /> Call
              </a>
            ) : null}
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`${ACTION} flex-1 border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)]`}
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
              </a>
            ) : null}
          </div>

          <form
            className="mt-4 space-y-3 px-4 pb-4"
            onSubmit={(event) => { event.preventDefault(); save(); }}
          >
            <Field
              id="address-street"
              label="Address"
              value={form.address}
              onChange={(value) => setForm((prev) => ({ ...prev, address: value }))}
              placeholder="House, street, area"
              maxLength={500}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field
                id="address-village"
                label="Village"
                value={form.village}
                onChange={(value) => setForm((prev) => ({ ...prev, village: value }))}
                placeholder="Village"
                maxLength={100}
              />
              <Field
                id="address-city"
                label="City"
                value={form.city}
                onChange={(value) => setForm((prev) => ({ ...prev, city: value }))}
                placeholder="City"
                maxLength={100}
              />
            </div>
            <Field
              id="address-pincode"
              label="Pincode"
              value={form.pincode}
              onChange={(value) => setForm((prev) => ({ ...prev, pincode: value.replace(/[^\d]/g, '').slice(0, 6) }))}
              placeholder="395003"
              inputMode="numeric"
              maxLength={6}
              hint="Six digits. Leave blank only if the pincode is genuinely unknown."
            />

            {householdAddress ? (
              <button
                type="button"
                onClick={() => {
                  setForm({
                    address: householdAddress.address || form.address,
                    village: householdAddress.village || form.village,
                    city: householdAddress.city || form.city,
                    pincode: form.pincode,
                  });
                  toast.info('Household address copied');
                }}
                className={`${ACTION} w-full border border-[#D8CDBB] bg-[#FFFDF8] text-[#2B1B12] hover:border-[#B58A3A]`}
              >
                <Home className="h-4 w-4" aria-hidden="true" /> Use household address
              </button>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className={`${ACTION} flex-1 bg-[hsl(var(--success))] text-white hover:bg-[hsl(var(--success))]`}
              >
                {saving ? 'Saving...' : 'Save and next'}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={skip}
                disabled={saving}
                className={`${ACTION} border border-[#D8CDBB] bg-white text-[#2B1B12] hover:border-[#B58A3A]`}
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" /> Skip
              </button>
              <button
                type="button"
                onClick={previous}
                disabled={saving || index === 0}
                className={`${ACTION} border border-transparent bg-transparent text-[#5B4A3E] hover:bg-[#F0E8D6]`}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
              </button>
            </div>
            <p className="text-[11px] text-[#7E6C5C]">
              Enter saves. J moves to the next customer, K goes back.
              {status[current.id] === 'skipped' ? ' This customer was skipped earlier.' : ''}
            </p>
          </form>
        </section>

        <div className="flex items-center justify-between text-[11px] text-[#7E6C5C]">
          <span>No address: {counts.no_address}</span>
          <span>No pincode: {counts.no_pincode}</span>
          <span>Still to check: {total}</span>
        </div>
      </div>
    );
  }

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#F7F4EF]">
        <header className="border-b border-[#E7DCC6] bg-[#F7F4EF]/95 px-4 py-4 backdrop-blur md:px-8">
          <div className="mx-auto max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-[#7E6C5C]">
              <Link to="/customers" className="hover:text-[hsl(var(--success))]">Customers</Link>
              <span>/</span>
              <span>Address queue</span>
            </div>
            <h1 className="mt-1 flex items-center gap-2 font-bold text-xl text-[#1F1612]">
              <MapPin size={20} aria-hidden="true" /> Address queue
            </h1>
            <p className="text-sm text-[#7E6C5C]">
              One customer at a time. Fill what you know, skip the rest, and the queue moves on.
            </p>

            <div className="mt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1F1612]" aria-live="polite">
                  {items.length ? `${position} of ${items.length}` : '0 of 0'}
                </span>
                <span className="text-[#7E6C5C]">
                  {Object.values(status).filter((value) => value === 'saved').length} saved
                  {pending > 0 ? ` · ${pending} waiting to sync` : ''}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#EFE6D6]">
                <div
                  className="h-full rounded-full bg-[hsl(var(--success))] transition-colors"
                  style={{ width: `${progress}%` }}
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Address queue progress"
                />
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-2xl px-4 py-5 pb-28 md:px-8 md:pb-10">
          {body}
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
