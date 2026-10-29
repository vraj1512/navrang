import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../../../utils/api';
import { toast } from 'sonner';
import { fmtNumber } from '../lib/format';
import { tagTitle } from '../lib/tags';

function describeFilters(filters = {}) {
  const parts = [];
  if (filters.q) parts.push(`search “${filters.q}”`);
  if (filters.view && filters.view !== 'all') parts.push(filters.view.replaceAll('_', ' '));
  if (filters.city) parts.push(filters.city);
  if (filters.tag) parts.push(`tag ${tagTitle(filters.tag)}`);
  if (filters.sort && filters.sort !== 'name') parts.push(filters.sort.replaceAll('_', ' '));
  return parts.length ? parts.join(' · ') : 'All customers';
}

// Pass the directory's current API filters and apply the returned filters on selection.
export default function SavedSegments({ filters, onApply, framed = true }) {
  const [segments, setSegments] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await get('/customer-segments');
      setSegments((response.data || response).segments || []);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load saved segments'));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (event) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await post('/customer-segments', { name: name.trim(), filters });
      setName('');
      await load();
      toast.success('Segment saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to save segment'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (segment) => {
    if (!window.confirm(`Delete saved segment “${segment.name}”?`)) return;
    setBusy(true);
    try {
      await del(`/customer-segments/${encodeURIComponent(segment.id)}`);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to delete segment'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={framed ? 'mb-5 rounded-[18px] border border-[#E7DCC6] bg-white p-4' : ''}
      aria-label="Saved directory segments"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#2B1B12]">Saved directory segments</h2>
        <span className="text-[11px] text-[#7E6C5C]">{fmtNumber(segments.length)} saved</span>
      </div>
      <p className="mt-1 text-[11px] leading-4 text-[#7E6C5C]">
        Saved filters are evaluated against the current directory, not a frozen customer list.
      </p>

      {filters && filters.view === 'family_no_address' && (
        <p className="mt-3 rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2 text-[11px] leading-4 text-[#7E6C5C]">
          The household-address view needs a live household lookup, so it cannot be saved as a segment.
          Save the customer-level No address view instead.
        </p>
      )}

      {filters && filters.view !== 'family_no_address' && (
        <form onSubmit={save} className="mt-3 flex flex-wrap items-center gap-2">
          <input
            aria-label="Segment name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name these filters"
            className="h-9 min-w-0 flex-1 rounded-xl border border-[#E0D4BF] bg-[#FFFDF8] px-3 text-[12px] text-[#1F1612] placeholder:text-[#7E6C5C] focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
          />
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#5C0E1B] px-3 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-[#7A1F2E] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? 'Saving' : 'Save filters'}
          </button>
        </form>
      )}

      {error ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] text-[#8A1414]">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-semibold underline underline-offset-2">Retry</button>
        </div>
      ) : segments.length === 0 ? (
        <p className="mt-3 text-[11px] text-[#7E6C5C]">No saved directory segments yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#EFE6D6]">
          {segments.map((segment) => (
            <li key={segment.id} className="flex items-center gap-2 py-2 text-[12px] first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-[#1F1612]">{segment.name}</div>
                <div className="truncate text-[11px] text-[#7E6C5C]" title={describeFilters(segment.filters)}>
                  {describeFilters(segment.filters)}
                </div>
              </div>
              {onApply && (
                <button
                  type="button"
                  onClick={() => onApply(segment.filters, segment)}
                  className="min-h-8 rounded-lg border border-[#D8CDBB] bg-white px-2.5 text-[11px] font-semibold text-[#5C0E1B] transition-colors hover:border-[#B58A3A] hover:bg-[#FFFDF8]"
                >
                  Apply
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(segment)}
                aria-label={`Delete ${segment.name}`}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#8A1414] transition-colors hover:bg-[#F8EEEE] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}