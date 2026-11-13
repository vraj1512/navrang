import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Layers3, Loader2, Search, ShieldCheck, X } from 'lucide-react';
import { get, getApiErrorMessage } from '../../utils/api';

const PURITIES = [
  ['All', 'All purities'],
  ['916', '916 · 22K'],
  ['833', '833 · 20K'],
  ['750', '750 · 18K'],
];
const CENTRES = [
  ['All', 'All centres'],
  ['VAB', 'VAB'],
  ['SHREEJI', 'SHREEJI'],
  ['OTHER', 'Other'],
];
const WEIGHT_OPERATORS = [
  ['lt', '<', 'Less than'],
  ['eq', '=', 'Equal to'],
  ['gt', '>', 'More than'],
];

function responseData(response) {
  return response?.data || response || {};
}

function formatWeightRange(group) {
  const min = Number(group?.min_weight);
  const max = Number(group?.max_weight);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return '';
  if (Math.abs(min - max) < 0.0005) return `${min.toFixed(3)}g`;
  return `${min.toFixed(3)}-${max.toFixed(3)}g`;
}

function formatDateRange(group) {
  const oldest = String(group?.oldest_issue_date || '');
  const newest = String(group?.newest_issue_date || '');
  if (!oldest && !newest) return '';
  if (oldest === newest) return oldest;
  return `${oldest || newest} - ${newest || oldest}`;
}

export default function HuidManagerPicker({
  open,
  initialPurity = '',
  initialCategory = '',
  initialWeight = '',
  categories = [],
  excludedEntryIds = [],
  lockPurity = false,
  onClose,
  onSelect,
}) {
  const [search, setSearch] = useState('');
  const [purity, setPurity] = useState('All');
  const [category, setCategory] = useState('All');
  const [centre, setCentre] = useState('All');
  const [weight, setWeight] = useState('');
  const [weightOperator, setWeightOperator] = useState('');
  const [sort, setSort] = useState('weight_asc');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ groups: [], total: 0, total_groups: 0, total_pages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const excluded = useMemo(() => new Set(excludedEntryIds.map(String)), [excludedEntryIds]);
  const categoryOptions = useMemo(() => {
    const values = [initialCategory, ...categories]
      .map((value) => String(value || '').trim())
      .filter(Boolean);
    return [...new Set(values)];
  }, [categories, initialCategory]);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setPurity(['916', '833', '750'].includes(String(initialPurity)) ? String(initialPurity) : 'All');
    setCategory(String(initialCategory || '').trim() || 'All');
    setCentre('All');
    setWeight(Number(initialWeight) > 0 ? Number(initialWeight).toFixed(3) : '');
    setWeightOperator(Number(initialWeight) > 0 ? 'eq' : '');
    setSort('weight_asc');
    setPage(1);
  }, [open, initialPurity, initialCategory, initialWeight]);

  useEffect(() => {
    if (!open) return undefined;
    let controller;
    const timer = setTimeout(async () => {
      controller = new AbortController();
      setLoading(true);
      setError('');
      try {
        const params = {
          page,
          page_size: 8,
          sort_by: sort === 'date_desc' ? 'issue_date' : 'weight_grams',
          sort_order: sort === 'weight_asc' ? 1 : -1,
        };
        if (search.trim()) params.search = search.trim();
        if (purity !== 'All') params.purity = purity;
        if (category !== 'All') params.category = category;
        if (centre !== 'All') params.centre = centre;
        if (weightOperator && Number(weight) >= 0 && String(weight).trim() !== '') {
          params.weight_operator = weightOperator;
          params.weight_grams = Number(weight);
        }
        const data = responseData(await get('/huid-entries/groups', {
          params,
          signal: controller.signal,
        }));
        setResult({
          groups: data.groups || [],
          total: Number(data.total) || 0,
          total_groups: Number(data.total_groups) || 0,
          total_pages: Math.max(1, Number(data.total_pages) || 1),
        });
      } catch (requestError) {
        if (requestError?.name === 'CanceledError' || requestError?.code === 'ERR_CANCELED') return;
        setResult({ groups: [], total: 0, total_groups: 0, total_pages: 1 });
        setError(getApiErrorMessage(requestError, 'Could not load HUID Manager entries'));
      } finally {
        if (!controller?.signal.aborted) setLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller?.abort();
    };
  }, [open, search, purity, category, centre, weight, weightOperator, sort, page]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  function resetFilters() {
    setSearch('');
    setPurity(lockPurity && initialPurity ? String(initialPurity) : 'All');
    setCategory('All');
    setCentre('All');
    setWeight('');
    setWeightOperator('');
    setSort('weight_asc');
    setPage(1);
  }

  return createPortal((
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label="Import from HUID Manager">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-[#FBF8F1] shadow-2xl sm:rounded-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-[#E7D9BE] bg-[#5C0E1B] px-4 py-3 text-white sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck size={19} className="shrink-0 text-[#D8BB7B]" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold">Import from HUID Manager</h2>
              <p className="text-[11px] text-white/65">{result.total} HUID{result.total === 1 ? '' : 's'} in {result.total_groups} group{result.total_groups === 1 ? '' : 's'}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-white/10" aria-label="Close HUID Manager search">
            <X size={19} />
          </button>
        </header>

        <div className="border-b border-[#E7D9BE] bg-white p-4 sm:p-5">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A8674]" />
            <input
              type="search"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              className="h-11 w-full rounded-lg border border-[#E7D9BE] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15"
              placeholder="Search HUID number"
              autoFocus
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {PURITIES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={lockPurity}
                title={lockPurity ? 'Fixed by this stock item\u2019s purity \u2014 the HUID Manager record must match it' : undefined}
                onClick={() => { if (lockPurity) return; setPurity(value); setPage(1); }}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${purity === value ? 'border-[#5C0E1B] bg-[#5C0E1B] text-white' : 'border-[#E7D9BE] bg-white text-[#6E5B4E]'} ${lockPurity ? 'cursor-not-allowed opacity-70' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
          {lockPurity && (
            <p className="mt-2 text-[11px] leading-snug text-[#9A8674]">
              Only {initialPurity} HUIDs are shown \u2014 a HUID Manager record must match this stock item\u2019s purity to be imported.
            </p>
          )}

          <div className="mt-2 flex flex-wrap gap-2">
            {CENTRES.map(([value, label]) => (
              <button key={value} type="button" onClick={() => { setCentre(value); setPage(1); }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${centre === value ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success))] text-white' : 'border-[#E7D9BE] bg-white text-[#6E5B4E]'}`}>
                {label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(10rem,.65fr)_auto]">
            <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} className="h-10 rounded-lg border border-[#E7D9BE] bg-white px-3 text-sm outline-none focus:border-[#B58A3A]">
              <option value="All">All categories</option>
              {categoryOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <div className="flex gap-1">
              {WEIGHT_OPERATORS.map(([value, symbol, title]) => (
                <button key={value} type="button" title={title} onClick={() => { setWeightOperator(weightOperator === value ? '' : value); setPage(1); }} className={`h-10 w-10 rounded-lg border text-sm font-bold ${weightOperator === value ? 'border-[#B58A3A] bg-[#B58A3A] text-white' : 'border-[#E7D9BE] bg-white text-[#6E5B4E]'}`}>
                  {symbol}
                </button>
              ))}
            </div>
            <input type="number" min="0" step="0.001" value={weight} onChange={(event) => { setWeight(event.target.value); setPage(1); }} className="h-10 rounded-lg border border-[#E7D9BE] bg-white px-3 font-mono text-sm outline-none focus:border-[#B58A3A]" placeholder="Weight (g)" />
            <button type="button" onClick={resetFilters} className="h-10 rounded-lg px-3 text-xs font-semibold text-[#9B2C3D] hover:bg-[hsl(var(--destructive)/0.08)]">Clear filters</button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {[
              ['weight_asc', 'Lightest first'],
              ['weight_desc', 'Heaviest first'],
              ['date_desc', 'Newest first'],
            ].map(([value, label]) => (
              <button key={value} type="button" onClick={() => { setSort(value); setPage(1); }} className={`rounded-full px-3 py-1 text-xs font-medium ${sort === value ? 'bg-[#1F1612] text-white' : 'bg-[#F7EEDB] text-[#6E5B4E]'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          {loading ? (
            <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-[#9A8674]"><Loader2 size={18} className="animate-spin" /> Loading HUID entries</div>
          ) : error ? (
            <div className="rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] px-3 py-3 text-sm text-destructive">{error}</div>
          ) : result.groups.length === 0 ? (
            <div className="flex min-h-48 items-center justify-center text-sm text-[#9A8674]">No available HUID matches these filters.</div>
          ) : (
            <div className="space-y-3">
              {result.groups.map((group) => (
                <section key={group.key} className="overflow-hidden rounded-xl border border-[#E7D9BE] bg-white">
                  <div className="border-b border-[#F0E6D2] bg-[#FFFDF8] px-3 py-3 sm:px-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2">
                        <Layers3 size={17} className="mt-0.5 shrink-0 text-[#B58A3A]" />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#1F1612]">{group.category}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E5B4E]">
                            <span className="rounded-full bg-[#5C0E1B] px-2 py-0.5 font-semibold text-white">{group.purity}</span>
                            <span>{group.centre || 'Centre not set'}</span>
                            <span className="text-[#B7A58E]">·</span>
                            <span>{group.count} HUID{group.count === 1 ? '' : 's'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right text-[10px] text-[#9A8674]">
                        <div className="font-mono font-semibold text-[#1F1612]">{formatWeightRange(group)}</div>
                        <div className="mt-0.5">{formatDateRange(group)}</div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2 sm:p-3">
                    {(group.entries || []).map((entry) => {
                      const alreadySelected = excluded.has(String(entry.id));
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          disabled={alreadySelected}
                          onClick={() => onSelect(entry)}
                          className="rounded-lg border border-[#E7D9BE] bg-white p-3 text-left transition hover:border-[#B58A3A] hover:bg-[#FFFDF8] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-mono text-base font-bold tracking-wider text-[hsl(var(--success))]">{entry.huid}</span>
                            <span className="rounded-full bg-[#F7EEDB] px-2 py-0.5 text-[10px] font-semibold text-[#6E5B4E]">{entry.purity}</span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E5B4E]">
                            <strong className="font-mono text-[#1F1612]">{Number(entry.weight_grams).toFixed(3)}g</strong>
                            <span>{entry.issue_date}</span>
                          </div>
                          {alreadySelected && <p className="mt-2 text-[10px] font-semibold text-[#9B2C3D]">Already selected in this batch</p>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-[#E7D9BE] bg-white px-4 py-3">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-[#5C0E1B] hover:bg-[#F7EEDB] disabled:opacity-35">
            <ChevronLeft size={16} /> Previous
          </button>
          <span className="text-xs text-[#9A8674]">Group page {page} of {result.total_pages}</span>
          <button type="button" disabled={page >= result.total_pages || loading} onClick={() => setPage((value) => Math.min(result.total_pages, value + 1))} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-[#5C0E1B] hover:bg-[#F7EEDB] disabled:opacity-35">
            Next <ChevronRight size={16} />
          </button>
        </footer>
      </div>
    </div>
  ), document.body);
}
