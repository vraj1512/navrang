import React, { useCallback, useEffect, useState } from 'react';
import { get, post, del, getApiErrorMessage } from '../../../utils/api';
import { toast } from 'sonner';

// Pass the directory's current API filters and apply the returned filters on selection.
export default function SavedSegments({ filters, onApply }) {
  const [segments, setSegments] = useState([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await get('/customer-segments');
      setSegments((response.data || response).segments || []);
    } catch (error) { toast.error(getApiErrorMessage(error, 'Unable to load saved segments')); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async event => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await post('/customer-segments', { name: name.trim(), filters });
      setName('');
      await load();
      toast.success('Segment saved');
    } catch (error) { toast.error(getApiErrorMessage(error, 'Unable to save segment')); }
    finally { setBusy(false); }
  };
  const remove = async segment => {
    if (!window.confirm(`Delete saved segment “${segment.name}”?`)) return;
    setBusy(true);
    try { await del(`/customer-segments/${encodeURIComponent(segment.id)}`); await load(); }
    catch (error) { toast.error(getApiErrorMessage(error, 'Unable to delete segment')); }
    finally { setBusy(false); }
  };
  return <section className="bg-white border border-gray-200 rounded-lg p-4 mb-5" aria-label="Saved directory segments">
    <h2 className="font-semibold text-gray-900">Saved directory segments</h2>
    <p className="text-sm text-gray-500 mt-1">Saved filters are evaluated against the current directory, not a frozen customer list.</p>
    {filters && <form onSubmit={save} className="flex gap-2 mt-3">
      <input aria-label="Segment name" maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Name these filters" className="border rounded px-3 py-2 text-sm min-w-0 flex-1" />
      <button disabled={busy || !name.trim()} className="bg-emerald-700 text-white rounded px-3 py-2 text-sm disabled:opacity-50">Save filters</button>
    </form>}
    {segments.length ? <ul className="mt-3 divide-y divide-gray-100">{segments.map(segment => <li key={segment.id} className="flex items-center gap-2 py-2 text-sm">
      <div className="flex-1 min-w-0"><div className="font-medium truncate">{segment.name}</div><div className="text-xs text-gray-500 break-words">{Object.entries(segment.filters || {}).filter(([, value]) => value && value !== 'all').map(([key, value]) => `${key}: ${value}`).join(' · ') || 'All customers'}</div></div>
      {onApply && <button className="text-emerald-700 font-medium px-2" onClick={() => onApply(segment.filters, segment)}>Apply</button>}
      <button disabled={busy} className="text-red-700 px-2 disabled:opacity-50" onClick={() => remove(segment)} aria-label={`Delete ${segment.name}`}>Delete</button>
    </li>)}</ul> : <p className="text-sm text-gray-400 mt-3">No saved directory segments yet.</p>}
  </section>;
}
