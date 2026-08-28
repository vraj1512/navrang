import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ChevronLeft, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export const money = (value) => Number(value).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const RATE_CARDS = [
  { key: 'cash_10g', label: 'Cash 10g', detail: 'Radhika original', unit: '10g' },
  { key: 'gst_10g', label: 'GST 10g', detail: 'Radhika original', unit: '10g' },
  { key: 'rate_24k', label: '24K Cash', detail: 'Cash 10g divided by 10', unit: 'gram' },
  { key: 'rate_24k_gst', label: '24K GST', detail: 'GST 10g divided by 10', unit: 'gram' },
  { key: 'rate_22k', label: '916 / 22K Cash', detail: '24K Cash x 92%', unit: 'gram' },
  { key: 'rate_22k_gst', label: '916 / 22K GST', detail: '24K GST x 92%', unit: 'gram' },
  { key: 'rate_20k', label: '20K', detail: '24K Cash x 89%', unit: 'gram' },
];

export function formatRate(value, unit = 'gram') {
  const number = Number(value);
  return value == null || value === '' || !Number.isFinite(number) || number <= 0
    ? '—'
    : `₹${money(number)}${unit === 'gram' ? '/g' : ''}`;
}

function friendlyError(error, fallback) {
  return error?.sanitizedMessage || (
    typeof error?.response?.data?.detail === 'string'
      ? error.response.data.detail
      : fallback
  );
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

function TrendChart({ rates }) {
  if (!rates.length) return <div className="py-6 text-center text-sm text-gray-400">No saved history yet</div>;
  const values = rates.map((entry) => Number(entry.rate_22k || 0));
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  return (
    <div className="flex h-24 items-end gap-2">
      {rates.map((entry, index) => {
        const height = ((Number(entry.rate_22k || 0) - min) / range) * 68 + 24;
        return (
          <div key={entry.id || entry.rate_date || index} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="w-full rounded-t bg-amber-500" style={{ height: `${height}%`, opacity: 0.35 + ((index + 1) / rates.length) * 0.65 }} />
            <span className="max-w-full truncate text-[10px] text-gray-500">
              {entry.rate_date ? new Date(`${entry.rate_date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : 'Today'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function GoldRatesPage() {
  const navigate = useNavigate();
  const [savedRates, setSavedRates] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [rateSource, setRateSource] = useState('cash');
  const [savingSource, setSavingSource] = useState(false);
  const { user } = useAuth();

  const loadSaved = useCallback(async ({ showLoading = false } = {}) => {
    if (showLoading) setLoading(true);
    const [todayResult, historyResult, sourceResult] = await Promise.allSettled([
      get('/gold-rates/today'),
      get('/gold-rates/history?days=730'),
      get('/settings/pos-gold-rate-source'),
    ]);

    let nextError = '';
    if (todayResult.status === 'fulfilled') {
      setSavedRates(todayResult.value.data || todayResult.value);
    } else if (todayResult.reason?.response?.status === 404) {
      setSavedRates(null);
    } else {
      nextError = friendlyError(todayResult.reason, 'Could not load today’s gold rates.');
    }

    if (historyResult.status === 'fulfilled') {
      const data = historyResult.value.data || historyResult.value;
      setHistory(data.rates || []);
    } else {
      nextError = nextError || friendlyError(historyResult.reason, 'Could not load gold rate history.');
    }
    if (sourceResult?.status === 'fulfilled') {
      const data = sourceResult.value.data || sourceResult.value;
      setRateSource(data.source === 'gst' ? 'gst' : 'cash');
    }
    setLoadError(nextError);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadSaved({ showLoading: true });
    const intervalId = window.setInterval(() => loadSaved(), REFRESH_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [loadSaved]);

  async function syncNow() {
    setSyncing(true);
    setSyncError('');
    try {
      const response = await post('/gold-rates/radhika/sync', {});
      const saved = response.data || response;
      setSavedRates(saved);
      await loadSaved();
      toast.success('Gold rates updated from Radhika');
    } catch (error) {
      const message = friendlyError(error, 'Could not update rates from Radhika. Try again.');
      setSyncError(message);
      toast.error(message);
    } finally {
      setSyncing(false);
    }
  }

  async function saveRateSource(source) {
    setRateSource(source);
    setSavingSource(true);
    try {
      await put('/settings/pos-gold-rate-source?source=' + source);
      toast.success('POS rate source saved');
    } catch (error) {
      setRateSource(source === 'gst' ? 'cash' : 'gst');
      toast.error(friendlyError(error, 'Could not save POS rate preference.'));
    } finally {
      setSavingSource(false);
    }
  }

  const lastUpdated = formatUpdatedAt(
    savedRates?.last_updated || savedRates?.updated_at || savedRates?.created_at,
  );

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FAF8F3] pb-24 md:pb-8">
        <header className="border-b border-[#E8E0D2] bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 md:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => navigate(-1)} className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-lg hover:bg-gray-100" aria-label="Go back">
                <ChevronLeft size={20} />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold text-gray-900 md:text-xl">Gold Rate Manager</h1>
                <p className="truncate text-xs text-gray-500">Radhika Live · Cash and GST</p>
              </div>
            </div>
            <button type="button" onClick={syncNow} disabled={syncing} className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
              <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
              <span>{syncing ? 'Updating' : 'Update now'}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-4 md:px-8 md:py-6">
          <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {RATE_CARDS.map((card) => (
              <div key={card.key} className="rounded-lg border border-[#E8E0D2] bg-white p-4">
                <div className="text-xs font-semibold uppercase text-gray-500">{card.label}</div>
                <div className="mt-2 whitespace-nowrap text-lg font-bold tabular-nums text-gray-900 md:text-xl">{loading ? 'Loading…' : formatRate(savedRates?.[card.key], card.unit)}</div>
                <div className="mt-1 text-xs text-gray-500">{card.detail}</div>
              </div>
            ))}
          </section>

          {user?.role === 'admin' && (
            <section className="mb-4 border-y border-[#E8E0D2] bg-white px-4 py-3 sm:rounded-lg sm:border">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="font-semibold text-gray-900">POS 22K rate source</div><div className="mt-1 text-xs text-gray-500">Choose the rate used for new POS items.</div></div>
                <div className="flex rounded-lg border border-[#E8E0D2] p-1" role="group" aria-label="POS 22K rate source">
                  <button type="button" disabled={savingSource} onClick={() => saveRateSource('cash')} className={rateSource === 'cash' ? 'rounded-md bg-amber-700 px-3 py-2 text-sm font-semibold text-white' : 'rounded-md px-3 py-2 text-sm font-semibold text-gray-600'}>22K Cash</button>
                  <button type="button" disabled={savingSource} onClick={() => saveRateSource('gst')} className={rateSource === 'gst' ? 'rounded-md bg-amber-700 px-3 py-2 text-sm font-semibold text-white' : 'rounded-md px-3 py-2 text-sm font-semibold text-gray-600'}>22K GST</button>
                </div>
              </div>
            </section>
          )}

          <section className="mb-4 border-y border-[#E8E0D2] bg-white px-4 py-3 sm:rounded-lg sm:border">
            <div className="font-semibold text-gray-900">{savedRates ? 'Today’s rate is ready' : 'No rate saved yet'}</div>
            <div className="mt-1 text-xs text-gray-500">
              {lastUpdated ? `Last updated ${lastUpdated}` : 'Use Update now to fetch today’s Radhika rates.'}
            </div>
            <div className="mt-1 text-xs text-gray-500">Checks for new rates every 5 minutes.</div>
          </section>

          {(loadError || syncError) && (
            <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700">
              <AlertCircle size={18} className="mt-0.5 flex-none" />
              <span>{syncError || loadError}</span>
            </div>
          )}

          <section className="mb-4 rounded-lg border border-[#E8E0D2] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-gray-900">Two-year 916 history</h2>
              {savedRates?.change_from_yesterday != null && (
                <span className={`inline-flex items-center gap-1 text-xs font-semibold ${savedRates.change_from_yesterday >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {savedRates.change_from_yesterday >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                  {savedRates.change_from_yesterday >= 0 ? '+' : ''}₹{money(savedRates.change_from_yesterday)}
                </span>
              )}
            </div>
            <TrendChart rates={history} />
          </section>

          <section className="overflow-hidden rounded-lg border border-[#E8E0D2] bg-white">
            <div className="border-b border-gray-100 px-4 py-3 font-bold text-gray-900">Saved rates</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-sm">
                <thead className="bg-[#FAF8F3] text-left text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">24K Cash</th>
                    <th className="px-4 py-3">24K GST</th>
                    <th className="px-4 py-3">22K Cash</th>
                    <th className="px-4 py-3">22K GST</th>
                    <th className="px-4 py-3">20K</th>
                    <th className="px-4 py-3">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {history.slice().reverse().map((entry) => (
                    <tr key={entry.id || entry.rate_date}>
                      <td className="px-4 py-3 font-medium text-gray-800">{entry.rate_date}</td>
                      <td className="px-4 py-3">₹{money(entry.rate_24k)}</td>
                      <td className="px-4 py-3">{entry.rate_24k_gst ? `₹${money(entry.rate_24k_gst)}` : '—'}</td>
                      <td className="px-4 py-3 font-semibold text-amber-800">₹{money(entry.rate_22k)}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-800">{entry.rate_22k_gst ? `₹${money(entry.rate_22k_gst)}` : '—'}</td>
                      <td className="px-4 py-3">{entry.rate_20k ? `₹${money(entry.rate_20k)}` : '—'}</td>
                      <td className="px-4 py-3 text-gray-500">{entry.source === 'radhika_api' ? 'Radhika' : 'Manual'}</td>
                    </tr>
                  ))}
                  {!history.length && !loading && <tr><td colSpan="7" className="px-4 py-8 text-center text-gray-400">No saved rates</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
