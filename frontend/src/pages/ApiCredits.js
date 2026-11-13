import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, RefreshCw, Server, Trash2, Zap } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import { del, get, put } from '../utils/api';

const fmt = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? value.toLocaleString() : value.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return String(value);
};

const money = (value, digits = 2) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(value));
};

const Metric = ({ label, value }) => (
  <div className="rounded border border-stone-200 bg-white p-3">
    <div className="text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">{label}</div>
    <div className="mt-1 break-words text-lg font-bold text-stone-900 dark:text-stone-100">{fmt(value)}</div>
  </div>
);

const StatusPill = ({ ok }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${ok ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[hsl(var(--destructive)/0.08)] text-destructive'}`}>
    {ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
    {ok ? 'OK' : 'Error'}
  </span>
);

export default function ApiCredits() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [error, setError] = useState('');
  const [projectName, setProjectName] = useState('general');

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

  const moneySummary = data?.usage?.money || {};
  const apiCredit = moneySummary.api_credit_usd || {};
  const cashEquivalent = moneySummary.cash_equivalent_usd || {};
  const rawUsage = data?.usage?.data;
  const usageByModel = data?.usage?.model_usage || [];
  const modelNames = data?.models?.summary?.names || [];
  const tracking = data?.tracking || {};
  const projectRows = tracking.projects || [];
  const dailyRows = tracking.daily || [];
  const totalQuota = Number(apiCredit.total_quota || 0);
  const totalUsage = Number(apiCredit.total_usage || 0);
  const usagePercent = totalQuota > 0 ? Math.min(100, Math.max(0, (totalUsage / totalQuota) * 100)) : null;
  const usedModelCount = usageByModel.filter(row => Number(row.api_credit_usd || 0) > 0).length;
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

  const saveProject = async () => {
    const name = projectName.trim();
    if (!name) return;
    setSavingProject(true);
    setError('');
    try {
      const response = await put('/api-credits/project', { name });
      setProjectName(response.data?.active_project || name);
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || 'Could not set active project');
    } finally {
      setSavingProject(false);
    }
  };

  useEffect(() => {
    if (tracking.active_project) setProjectName(tracking.active_project);
  }, [tracking.active_project]);

  return (
    <AppLayout>
      <div className="min-h-full bg-stone-50 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-8">
        <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-stone-950">API Credits</h1>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">Read-only provider balance and usage. Key stays on backend.</p>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 dark:text-stone-100 hover:bg-stone-100 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-sm font-medium text-destructive">
            {error}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-stone-700 dark:text-stone-300"><Server size={16} /> Provider</div>
              <StatusPill ok={!!data?.enabled && !!data?.provider_host} />
            </div>
            <div className="mt-3 break-all text-lg font-bold text-stone-950">{data?.provider_host || 'Not configured'}</div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{data?.fetched_at ? new Date(data.fetched_at).toLocaleString() : 'Not fetched yet'}</div>
          </div>

          <div className="rounded border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-stone-700 dark:text-stone-300"><Zap size={16} /> Usage Endpoint</div>
              <StatusPill ok={!!data?.usage?.ok} />
            </div>
            <div className="mt-3 text-sm text-stone-600 dark:text-stone-300">{data?.usage?.ok ? 'Provider returned usage data.' : data?.usage?.error || 'Waiting'}</div>
          </div>

          <div className="rounded border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-stone-700 dark:text-stone-300"><Database size={16} /> Old Tracker</div>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${legacyTotal ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B]' : 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'}`}>
                {legacyTotal} rows
              </span>
            </div>
            <button
              type="button"
              onClick={resetLegacy}
              disabled={resetting || loading || legacyTotal === 0}
              className="mt-3 inline-flex items-center justify-center gap-2 rounded border border-[hsl(var(--destructive)/0.3)] bg-white px-3 py-2 text-sm font-semibold text-destructive hover:bg-[hsl(var(--destructive)/0.08)] disabled:opacity-50"
            >
              <Trash2 size={15} />
              Reset Old Data
            </button>
          </div>
        </div>

        <section className="border border-stone-200 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">Live API Credit Balance</div>
              <div className="mt-1 break-words text-3xl font-bold tabular-nums text-stone-950">{money(apiCredit.remaining, 6)}</div>
              <div className="mt-1 text-sm text-stone-600 dark:text-stone-300">Provider balance from this refresh.</div>
            </div>
            <div className="text-sm tabular-nums text-stone-600 dark:text-stone-300">
              {usagePercent === null ? 'Quota not returned by provider.' : `${usagePercent.toFixed(2)}% used of ${money(apiCredit.total_quota, 6)}`}
            </div>
          </div>
          {usagePercent !== null && (
            <div className="mt-4 h-3 overflow-hidden bg-stone-100">
              <div
                className={usagePercent >= 90 ? 'h-full bg-destructive' : usagePercent >= 70 ? 'h-full bg-[#B58A3A]' : 'h-full bg-[hsl(var(--success))]'}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          )}
        </section>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="API credit spent" value={money(apiCredit.total_usage, 6)} />
          <Metric label="API credit quota" value={money(apiCredit.total_quota, 6)} />
          <Metric label="Your cash spent" value={money(cashEquivalent.total_usage, 4)} />
          <Metric label="Your cash balance" value={money(cashEquivalent.remaining, 4)} />
        </div>

        <div className="rounded border border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-3 text-sm text-[#9C7530] dark:text-[#C89B4B]">
          Provider units use a fixed conversion: <strong>{money(moneySummary.unit_usd, 2)} per unit</strong>. Provider-billed API credit is exact from the usage endpoint. “Your cash” uses the current bundle ratio of {money(moneySummary.package?.cash_usd)} paid for {money(moneySummary.package?.api_credit_usd)} API credit.
        </div>

        <section className="border border-stone-200 bg-white p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Project Attribution</h2>
              <div className="mt-1 text-sm text-stone-600 dark:text-stone-300">Current project: <span className="font-semibold text-stone-950">{tracking.active_project || 'general'}</span></div>
            </div>
            <div className="flex w-full gap-2 md:w-auto">
              <input
                list="api-credit-projects"
                value={projectName}
                onChange={event => setProjectName(event.target.value)}
                className="min-w-0 flex-1 border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 dark:text-stone-100 md:w-64"
                aria-label="Active project"
              />
              <datalist id="api-credit-projects">
                {projectRows.map(project => <option key={project.name} value={project.name} />)}
              </datalist>
              <button
                type="button"
                onClick={saveProject}
                disabled={savingProject || !projectName.trim()}
                className="border border-stone-800 bg-stone-900 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50"
              >
                {savingProject ? 'Saving' : 'Set Project'}
              </button>
            </div>
          </div>
          <div className="mt-3 text-xs text-stone-500 dark:text-stone-400">
            {tracking.baseline_set ? 'Baseline saved. Next manual refresh records new provider usage.' : `Last refresh delta: ${money(tracking.last_refresh_api_credit_usd, 6)} API credit`}
          </div>
        </section>

        <div className="rounded border border-stone-200 bg-white p-4">
          <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Cost By Model</h2>
          <div className="mt-3 overflow-auto rounded border border-stone-200">
            <table className="min-w-[860px] divide-y divide-stone-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">
                <tr>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2 text-right">API Credit Cost</th>
                  <th className="px-3 py-2 text-right">Your Cash</th>
                  <th className="px-3 py-2 text-right">Calls</th>
                  <th className="px-3 py-2 text-right">Tokens</th>
                  <th className="px-3 py-2 text-right">API $ / Call</th>
                  <th className="px-3 py-2 text-right">API $ / 1M Tok</th>
                  <th className="px-3 py-2 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {usageByModel.length ? usageByModel.map(row => (
                  <tr key={row.model_name}>
                    <td className="max-w-sm break-words px-3 py-2 font-medium text-stone-800 dark:text-stone-100">{row.model_name}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-stone-900 dark:text-stone-100">{money(row.api_credit_usd, 4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{money(row.cash_equivalent_usd, 4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{fmt(row.count)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{fmt(row.tokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{money(row.cost_per_request_usd, 6)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{money(row.effective_cost_per_million_tokens_usd, 2)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">
                      {totalUsage > 0 ? `${((Number(row.api_credit_usd || 0) / totalUsage) * 100).toFixed(2)}%` : '—'}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="8" className="px-3 py-3 text-sm text-stone-500 dark:text-stone-400">No per-model usage returned.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Provider Raw Usage</h2>
            <pre className="mt-3 max-h-96 overflow-auto rounded bg-stone-950 p-3 text-xs text-stone-100">{JSON.stringify(rawUsage || data?.usage || {}, null, 2)}</pre>
          </div>
          <div className="rounded border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Available Models</h2>
            <div className="mt-3 max-h-96 overflow-auto rounded border border-stone-200">
              {modelNames.length ? modelNames.map(name => (
                <div key={name} className="border-b border-stone-100 px-3 py-2 text-sm text-stone-800 dark:text-stone-100 last:border-b-0">{name}</div>
              )) : <div className="px-3 py-2 text-sm text-stone-500 dark:text-stone-400">No model list returned.</div>}
            </div>
          </div>
        </div>

        <section className="border border-stone-200 bg-white p-4">
          <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Spend By Project</h2>
          <div className="mt-3 overflow-auto border border-stone-200">
            <table className="min-w-[720px] divide-y divide-stone-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">
                <tr>
                  <th className="px-3 py-2">Project</th>
                  <th className="px-3 py-2 text-right">API Credit</th>
                  <th className="px-3 py-2 text-right">Your Cash</th>
                  <th className="px-3 py-2">Models</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {projectRows.length ? projectRows.map(project => (
                  <tr key={project.name}>
                    <td className="px-3 py-2 font-medium text-stone-900 dark:text-stone-100">{project.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-800 dark:text-stone-100">{money(project.api_credit_usd, 6)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{money(project.cash_equivalent_usd, 4)}</td>
                    <td className="max-w-lg px-3 py-2 text-xs text-stone-700 dark:text-stone-300">
                      {project.models?.length
                        ? project.models.map(model => `${model.model_name}: ${money(model.api_credit_usd, 4)}`).join(' | ')
                        : 'No model delta returned'}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="4" className="px-3 py-3 text-sm text-stone-500 dark:text-stone-400">No project spend recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="border border-stone-200 bg-white p-4">
          <h2 className="text-sm font-bold uppercase text-stone-600 dark:text-stone-300">Daily Project And Model Spend</h2>
          <div className="mt-3 overflow-auto border border-stone-200">
            <table className="min-w-[820px] divide-y divide-stone-200 text-sm">
              <thead className="bg-stone-50 text-left text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">
                <tr>
                  <th className="px-3 py-2">IST Day</th>
                  <th className="px-3 py-2 text-right">API Credit</th>
                  <th className="px-3 py-2 text-right">Your Cash</th>
                  <th className="px-3 py-2">Project And Model Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {dailyRows.length ? dailyRows.map(day => (
                  <tr key={day.date}>
                    <td className="px-3 py-2 font-medium tabular-nums text-stone-900 dark:text-stone-100">{day.date}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-800 dark:text-stone-100">{money(day.api_credit_usd, 6)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-700 dark:text-stone-300">{money(day.cash_equivalent_usd, 4)}</td>
                    <td className="max-w-xl px-3 py-2 text-xs text-stone-700 dark:text-stone-300">
                      {day.projects?.map(project => (
                        <div key={project.name} className="mb-1 last:mb-0">
                          <span className="font-semibold text-stone-900 dark:text-stone-100">{project.name}</span>: {money(project.api_credit_usd, 4)}
                          {project.models?.length ? ` (${project.models.map(model => `${model.model_name}: ${money(model.api_credit_usd, 4)}`).join(', ')})` : ''}
                        </div>
                      ))}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="4" className="px-3 py-3 text-sm text-stone-500 dark:text-stone-400">No daily project spend recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="rounded border border-stone-200 bg-white p-4 text-sm text-stone-700 dark:text-stone-300">
          <div className="font-semibold text-stone-950">Safety</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div>Server key only: {data?.security?.server_side_key_only ? 'yes' : '—'}</div>
            <div>Background poller: {data?.security?.background_poller ? 'yes' : 'no'}</div>
            <div>Stores history: {data?.security?.stores_usage_history ? 'yes' : 'no'}</div>
            <div>Stores project totals: {data?.security?.stores_project_totals ? 'yes' : 'no'}</div>
            <div>Model calls: {data?.security?.calls_model_endpoints ? 'yes' : 'no'}</div>
            <div>Historical models used / currently available: {usedModelCount} / {modelNames.length || '—'}</div>
          </div>
        </div>
        </div>
      </div>
    </AppLayout>
  );
}
