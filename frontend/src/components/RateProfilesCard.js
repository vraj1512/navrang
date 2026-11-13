import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { get, put } from '../utils/api';

const PROFILE_IDS = ['wacrm', 'website', 'billing'];

const PROFILE_TABS = [
  { id: 'wacrm', label: 'WACRM', hint: 'WhatsApp CRM quotes' },
  { id: 'website', label: 'Website', hint: 'Public website rates' },
  { id: 'billing', label: 'Billing', hint: 'Invoice billing rates' },
];

const PLAN_OPTIONS = [
  { value: 'cash', label: 'Cash' },
  { value: 'gst', label: 'GST' },
  { value: 'both', label: 'Both' },
];

const PERCENT_FIELDS = [
  { key: 'pct_22k', label: '22K %', hint: '916 / 22K share of 24K' },
  { key: 'pct_20k', label: '20K %', hint: '20K share of 24K' },
  { key: 'pct_18k', label: '18K %', hint: '18K share of 24K' },
];

const MARKUP_FIELDS = [
  { key: 'silver_chorsa_markup', label: 'Silver chorsa ₹', hint: 'Fixed markup per kg' },
  { key: 'silver_999_markup', label: 'Silver 999 ₹', hint: 'Fixed markup per kg' },
];

const FIELD_LIMITS = {
  pct_22k: { min: 0, max: 100 },
  pct_20k: { min: 0, max: 100 },
  pct_18k: { min: 0, max: 100 },
  silver_chorsa_markup: { min: 0, max: 100000 },
  silver_999_markup: { min: 0, max: 100000 },
};

const ALL_FIELDS = [...PERCENT_FIELDS, ...MARKUP_FIELDS];

function friendlyError(error, fallback) {
  return error?.sanitizedMessage || (
    typeof error?.response?.data?.detail === 'string'
      ? error.response.data.detail
      : fallback
  );
}

function emptyDraft() {
  return PROFILE_IDS.reduce((acc, id) => {
    acc[id] = {
      plan: 'cash',
      pct_22k: '',
      pct_20k: '',
      pct_18k: '',
      silver_chorsa_markup: '',
      silver_999_markup: '',
    };
    return acc;
  }, {});
}

function toDraft(profiles) {
  const draft = emptyDraft();
  PROFILE_IDS.forEach((id) => {
    const profile = profiles?.[id] || {};
    draft[id] = {
      plan: PLAN_OPTIONS.some((option) => option.value === profile.plan) ? profile.plan : 'cash',
      ...ALL_FIELDS.reduce((acc, field) => {
        const value = profile[field.key];
        acc[field.key] = value == null || value === '' ? '' : String(value);
        return acc;
      }, {}),
    };
  });
  return draft;
}

function toPayload(draft) {
  const payload = {};
  PROFILE_IDS.forEach((id) => {
    const profile = draft[id] || {};
    payload[id] = {
      plan: profile.plan,
      ...ALL_FIELDS.reduce((acc, field) => {
        acc[field.key] = Number(profile[field.key]);
        return acc;
      }, {}),
    };
  });
  return payload;
}

function fieldError(key, rawValue) {
  if (rawValue === '' || rawValue == null) return 'Required';
  const number = Number(rawValue);
  if (!Number.isFinite(number)) return 'Enter a number';
  const { min, max } = FIELD_LIMITS[key];
  if (number < min || number > max) return `Must be ${min}–${max}`;
  return '';
}

function formatUpdatedAt(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function RateProfilesCard() {
  const [activeId, setActiveId] = useState(PROFILE_IDS[0]);
  const [draft, setDraft] = useState(emptyDraft);
  const [serverDraft, setServerDraft] = useState(emptyDraft);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [updatedBy, setUpdatedBy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [touched, setTouched] = useState({});

  const applyServer = useCallback((data) => {
    const profiles = data?.profiles || data || {};
    const next = toDraft(profiles);
    setDraft(next);
    setServerDraft(next);
    setUpdatedAt(data?.updated_at || null);
    setUpdatedBy(data?.updated_by || null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await get('/settings/rate-profiles');
      applyServer(response?.data || response);
    } catch (error) {
      setLoadError(friendlyError(error, 'Could not load customer rate profiles.'));
    } finally {
      setLoading(false);
    }
  }, [applyServer]);

  useEffect(() => {
    load();
  }, [load]);

  const activeProfile = draft[activeId] || {};
  const errorsByProfile = useMemo(() => {
    return PROFILE_IDS.reduce((acc, id) => {
      const profile = draft[id] || {};
      acc[id] = ALL_FIELDS.reduce((fieldAcc, field) => {
        fieldAcc[field.key] = fieldError(field.key, profile[field.key]);
        return fieldAcc;
      }, {});
      return acc;
    }, {});
  }, [draft]);

  const errorCount = PROFILE_IDS.reduce(
    (total, id) => total + Object.values(errorsByProfile[id] || {}).filter(Boolean).length,
    0,
  );
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(serverDraft),
    [draft, serverDraft],
  );

  function changeField(key, value) {
    setDraft((current) => ({
      ...current,
      [activeId]: { ...current[activeId], [key]: value },
    }));
  }

  function resetDraft() {
    setDraft(serverDraft);
    setTouched({});
  }

  async function save() {
    if (errorCount) {
      setTouched((current) => ({
        ...current,
        ...PROFILE_IDS.reduce((acc, id) => {
          acc[id] = ALL_FIELDS.reduce((fieldAcc, field) => {
            fieldAcc[field.key] = true;
            return fieldAcc;
          }, {});
          return acc;
        }, {}),
      }));
      toast.error('Fix the highlighted fields before saving.');
      return;
    }
    setSaving(true);
    try {
      const response = await put('/settings/rate-profiles', { profiles: toPayload(draft) });
      applyServer(response?.data || response);
      setTouched({});
      toast.success('Customer rate profiles saved');
    } catch (error) {
      toast.error(friendlyError(error, 'Could not save customer rate profiles.'));
    } finally {
      setSaving(false);
    }
  }

  const lastUpdated = formatUpdatedAt(updatedAt);

  return (
    <section className="mb-4 overflow-hidden rounded-lg border border-[#E8E0D2] bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E0D2] bg-[#FAF8F3] px-4 py-3">
        <div>
          <h2 className="font-bold text-stone-900 dark:text-stone-100">Customer rate profiles</h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            Percentages applied to the 24K base rate, plus silver markups.
          </p>
        </div>
        <div className="text-right text-xs text-stone-500 dark:text-stone-400">
          {lastUpdated && <div>Updated {lastUpdated}</div>}
          {updatedBy && <div className="mt-0.5">by {updatedBy}</div>}
        </div>
      </div>

      <div className="border-b border-[#E8E0D2] px-4 py-3">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#E8E0D2] bg-white p-1" role="tablist" aria-label="Customer rate profiles">
          {PROFILE_TABS.map((tab) => {
            const tabErrors = Object.values(errorsByProfile[tab.id] || {}).filter(Boolean).length;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeId === tab.id}
                onClick={() => setActiveId(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                  activeId === tab.id ? 'bg-amber-700 text-white' : 'text-stone-600 dark:text-stone-300 hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]'
                }`}
              >
                {tab.label}
                {tabErrors > 0 && (
                  <span
                    title={`${tabErrors} field${tabErrors === 1 ? '' : 's'} need attention`}
                    className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                      activeId === tab.id ? 'bg-white text-destructive' : 'bg-[hsl(var(--destructive)/0.08)] text-destructive'
                    }`}
                  >
                    {tabErrors}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="px-4 py-8 text-center text-sm text-stone-500 dark:text-stone-400">Loading rate profiles…</div>
      ) : loadError ? (
        <div role="alert" className="m-4 rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-3 text-sm text-destructive">
          <div>{loadError}</div>
          <button type="button" onClick={load} className="mt-2 font-semibold underline">Try again</button>
        </div>
      ) : (
        <div className="px-4 py-4">
          <div className="mb-1 text-sm font-semibold text-stone-900 dark:text-stone-100">{PROFILE_TABS.find((tab) => tab.id === activeId)?.label}</div>
          <p className="mb-4 text-xs text-stone-500 dark:text-stone-400">{PROFILE_TABS.find((tab) => tab.id === activeId)?.hint}</p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Plan</span>
              <select
                value={activeProfile.plan || 'cash'}
                onChange={(event) => changeField('plan', event.target.value)}
                disabled={saving}
                className="h-10 w-full rounded-lg border border-[#E8E0D2] bg-white px-3 text-sm text-stone-900 dark:text-stone-100 focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {PLAN_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PERCENT_FIELDS.map((field) => {
              const error = errorsByProfile[activeId]?.[field.key];
              const showError = Boolean(error) && Boolean(touched[activeId]?.[field.key]);
              return (
                <label key={field.key} className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{field.label}</span>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      inputMode="decimal"
                      value={activeProfile[field.key]}
                      onChange={(event) => changeField(field.key, event.target.value)}
                      onBlur={() => setTouched((current) => ({
                        ...current,
                        [activeId]: { ...current[activeId], [field.key]: true },
                      }))}
                      disabled={saving}
                      aria-invalid={showError}
                      aria-label={`${activeId} ${field.label}`}
                      className={`h-10 w-full rounded-lg border bg-white px-3 pr-8 text-sm tabular-nums text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 ${
                        showError
                          ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)] focus:ring-red-100'
                          : 'border-[#E8E0D2] focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:ring-ring'
                      }`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-500 dark:text-stone-400">%</span>
                  </div>
                  <span className={`mt-1 block text-[11px] ${showError ? 'text-destructive' : 'text-stone-500 dark:text-stone-400'}`}>
                    {showError ? error : field.hint}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MARKUP_FIELDS.map((field) => {
              const error = errorsByProfile[activeId]?.[field.key];
              const showError = Boolean(error) && Boolean(touched[activeId]?.[field.key]);
              return (
                <label key={field.key} className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{field.label}</span>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs text-stone-500 dark:text-stone-400">₹</span>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="1"
                      inputMode="decimal"
                      value={activeProfile[field.key]}
                      onChange={(event) => changeField(field.key, event.target.value)}
                      onBlur={() => setTouched((current) => ({
                        ...current,
                        [activeId]: { ...current[activeId], [field.key]: true },
                      }))}
                      disabled={saving}
                      aria-invalid={showError}
                      aria-label={`${activeId} ${field.label}`}
                      className={`h-10 w-full rounded-lg border bg-white pl-7 pr-3 text-sm tabular-nums text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 ${
                        showError
                          ? 'border-[hsl(var(--destructive)/0.3)] focus:border-[hsl(var(--destructive)/0.3)] focus:ring-red-100'
                          : 'border-[#E8E0D2] focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] focus:ring-ring'
                      }`}
                    />
                  </div>
                  <span className={`mt-1 block text-[11px] ${showError ? 'text-destructive' : 'text-stone-500 dark:text-stone-400'}`}>
                    {showError ? error : field.hint}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E0D2] pt-4">
            <div className="text-xs text-stone-500 dark:text-stone-400">
              {errorCount > 0
                ? `${errorCount} field${errorCount === 1 ? '' : 's'} need attention.`
                : dirty
                  ? 'Unsaved changes.'
                  : 'All changes saved.'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetDraft}
                disabled={saving || !dirty}
                className="h-10 rounded-lg border border-[#E8E0D2] px-3 text-sm font-semibold text-stone-700 dark:text-stone-300 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || !dirty}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save profiles'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
