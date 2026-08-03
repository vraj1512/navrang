import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, RefreshCw, Server, Trash2, Zap } from 'lucide-react';
import { del, get } from '../utils/api';

const fmt = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(4);
  return String(value);
};

const Metric = ({ label, value }) => (
  <div className="rounded border border-slate-200 bg-white p-3">
    <div className="text-xs font-semibold uppercase text-slate-500">{label}</div>
    <div className="mt-1 break-words text-lg font-bold text-slate-900">{fmt(value)}</div>
  </div>
);

const StatusPill = ({ ok }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
    {ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
    {ok ? 'OK' : 'Error'}
  </span>
);

export default function ApiCredits() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get('/api-credits/summary', { timeout: 20000 });
      setData(res.data);
    } catch (err) {
      setError(err.sanitizedMessage || 'Could not load API credit status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const metrics = data?.usage?.metrics || {};
  const rawUsage = data?.usage?.data;
  const usageByModel = data?.usage?.model_usage || [];
  const modelNames = data?.models?.summary?.names || [];
  const legacyTotal = useMemo(() => {
    const counts = data?.legacy_counts || {};
    return Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0);
  }, [data]);

  const resetLegacy = async () => {
    if (!window.confirm('Delete old Tuftech credit tracker records?')) return;
    setResetting(true);
    setError('');
    try {
      await del('/api-credits/legacy-data');
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || 'Could not reset old API credit data');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">API Credits</h1>
            <p className="mt-1 text-sm text-slate-600">Read-only provider balance and usage. Key stays on backend.</p>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Server size={16} /> Provider</div>
              <StatusPill ok={!!data?.enabled && !!data?.provider_host} />
            </div>
            <div className="mt-3 break-all text-lg font-bold text-slate-950">{data?.provider_host || 'Not configured'}</div>
            <div className="mt-1 text-xs text-slate-500">{data?.fetched_at ? new Date(data.fetched_at).toLocaleString() : 'Not fetched yet'}</div>
          </div>

          <div className="rounded border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Zap size={16} /> Usage Endpoint</div>
              <StatusPill ok={!!data?.usage?.ok} />
            </div>
            <div className="mt-3 text-sm text-slate-600">{data?.usage?.ok ? 'Provider returned usage data.' : data?.usage?.error || 'Waiting'}</div>
          </div>

          <div className="rounded border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Database size={16} /> Old Tracker</div>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${legacyTotal ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                {legacyTotal} rows
              </span>
            </div>
            <button
              type="button"
              onClick={resetLegacy}
              disabled={resetting || loading || legacyTotal === 0}
              className="mt-3 inline-flex items-center justify-center gap-2 rounded border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 size={15} />
              Reset Old Data
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.keys(metrics).length ? Object.entries(metrics).map(([key, value]) => (
            <Metric key={key} label={key.replaceAll('_', ' ')} value={value} />
          )) : <Metric label="usage metrics" value={loading ? 'Loading' : 'No known metric fields'} />}
        </div>

        <div className="rounded border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold uppercase text-slate-600">Usage By Model</h2>
          <div className="mt-3 overflow-auto rounded border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2 text-right">Usage</th>
                  <th className="px-3 py-2 text-right">Calls</th>
                  <th className="px-3 py-2 text-right">Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {usageByModel.length ? usageByModel.map(row => (
                  <tr key={row.model_name}>
                    <td className="max-w-sm break-words px-3 py-2 font-medium text-slate-800">{row.model_name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{fmt(row.usage)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{fmt(row.count)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{fmt(row.tokens)}</td>
                  </tr>
                )) : (
                  <tr><td colSpan="4" className="px-3 py-3 text-sm text-slate-500">No per-model usage returned.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-bold uppercase text-slate-600">Raw Usage</h2>
            <pre className="mt-3 max-h-96 overflow-auto rounded bg-slate-950 p-3 text-xs text-slate-100">{JSON.stringify(rawUsage || data?.usage || {}, null, 2)}</pre>
          </div>
          <div className="rounded border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-bold uppercase text-slate-600">Available Models</h2>
            <div className="mt-3 max-h-96 overflow-auto rounded border border-slate-200">
              {modelNames.length ? modelNames.map(name => (
                <div key={name} className="border-b border-slate-100 px-3 py-2 text-sm text-slate-800 last:border-b-0">{name}</div>
              )) : <div className="px-3 py-2 text-sm text-slate-500">No model list returned.</div>}
            </div>
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-700">
          <div className="font-semibold text-slate-950">Safety</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div>Server key only: {data?.security?.server_side_key_only ? 'yes' : '—'}</div>
            <div>Background poller: {data?.security?.background_poller ? 'yes' : 'no'}</div>
            <div>Stores history: {data?.security?.stores_usage_history ? 'yes' : 'no'}</div>
            <div>Model calls: {data?.security?.calls_model_endpoints ? 'yes' : 'no'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
