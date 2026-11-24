import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Eye, EyeOff, IndianRupee, KeyRound,
  LineChart, Plus, RefreshCw, Trash2, TrendingUp, Wallet, X,
} from 'lucide-react';
import AppLayout from '../components/AppLayout';
import { del, get, patch, post } from '../utils/api';

// Angel One (SmartAPI) multi-account monitor. Admin-only, read-only:
// funds, holdings, positions and orders across every family account.
// Credentials are write-only: entered once, stored encrypted server-side,
// never displayed again.

export const inr = (value, digits = 0) => {
  const n = Number(value);
  if (value === null || value === undefined || Number.isNaN(n)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR',
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n);
};

export const pnlClass = (value) => {
  const n = Number(value) || 0;
  if (n > 0) return 'text-[hsl(var(--success))]';
  if (n < 0) return 'text-destructive';
  return 'text-stone-500 dark:text-stone-400';
};

const Metric = ({ label, value, valueClass = '' }) => (
  <div className="rounded border border-stone-200 bg-card p-3">
    <div className="text-xs font-semibold uppercase text-stone-500 dark:text-stone-400">{label}</div>
    <div className={`mt-1 break-words text-lg font-bold text-stone-900 dark:text-stone-100 ${valueClass}`}>{value}</div>
  </div>
);

const StatusPill = ({ account }) => {
  if (!account.enabled) {
    return <span className="rounded-full bg-stone-200 px-2 py-1 text-xs font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-300">Paused</span>;
  }
  const ok = account.last_login_status === 'ok';
  const never = account.last_login_status === 'never';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${ok
      ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'
      : never
        ? 'bg-stone-200 text-stone-600 dark:bg-stone-700 dark:text-stone-300'
        : 'bg-[hsl(var(--destructive)/0.08)] text-destructive'}`}>
      {ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
      {ok ? 'Connected' : never ? 'Not logged in yet' : 'Login error'}
    </span>
  );
};

const EMPTY_FORM = { label: '', client_code: '', api_key: '', pin: '', totp_secret: '' };

export default function AngelOneMonitor() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get('/angel-one/accounts', { timeout: 20000 });
      setData(res.data);
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not load Angel One accounts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const refreshAll = async () => {
    setRefreshingAll(true);
    setError('');
    setNotice('');
    try {
      const res = await post('/angel-one/refresh-all', {}, { timeout: 120000 });
      const results = res.data.accounts || [];
      const failed = results.filter((r) => !r.ok);
      setNotice(failed.length
        ? `Refreshed ${results.length - failed.length}/${results.length} accounts. Failed: ${failed.map((f) => f.client_code).join(', ')}`
        : `All ${results.length} account(s) refreshed.`);
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Refresh failed');
    } finally {
      setRefreshingAll(false);
    }
  };

  const refreshOne = async (id) => {
    setBusyId(id);
    setError('');
    try {
      await post(`/angel-one/accounts/${id}/refresh`, {}, { timeout: 60000 });
      await load();
      if (detail && detail.account.id === id) openDetail(id);
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Refresh failed');
    } finally {
      setBusyId('');
    }
  };

  const openDetail = async (id) => {
    setDetailLoading(true);
    try {
      const res = await get(`/angel-one/accounts/${id}`, { timeout: 20000 });
      setDetail(res.data);
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not load account detail');
    } finally {
      setDetailLoading(false);
    }
  };

  const addAccount = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await post('/angel-one/accounts', form, { timeout: 60000 });
      const test = res.data.login_test;
      if (test && test.ok) {
        setNotice(`Account ${res.data.client_code} added and login verified ✓`);
      } else {
        setError(`Account saved, but login test failed: ${test ? test.error : 'unknown error'}. Fix the PIN/API key/TOTP by removing and re-adding the account, then Refresh.`);
      }
      setShowAdd(false);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Could not add account');
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (account) => {
    setBusyId(account.id);
    try {
      await patch(`/angel-one/accounts/${account.id}`, { enabled: !account.enabled });
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Update failed');
    } finally {
      setBusyId('');
    }
  };

  const removeAccount = async (account) => {
    // Native confirm is the repo-wide pattern for destructive actions.
    if (!window.confirm(`Remove Angel One account ${account.client_code} (${account.label})? Stored credentials and snapshots are deleted.`)) return;
    setBusyId(account.id);
    try {
      await del(`/angel-one/accounts/${account.id}`);
      if (detail && detail.account.id === account.id) setDetail(null);
      await load();
    } catch (err) {
      setError(err.sanitizedMessage || err.message || 'Delete failed');
    } finally {
      setBusyId('');
    }
  };

  const totals = data?.totals || {};
  const cards = data?.accounts || [];

  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-stone-900 dark:text-stone-100">
              <LineChart size={22} /> Angel One Accounts
            </h1>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              All family broking accounts in one place — funds, holdings, positions and orders. Read-only: the ERP can never place a trade.
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1 rounded bg-[hsl(var(--primary))] px-3 py-2 text-sm font-semibold text-white">
              <Plus size={15} /> Add account
            </button>
            <button onClick={refreshAll} disabled={refreshingAll || !cards.length}
              className="inline-flex items-center gap-1 rounded border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-stone-600">
              <RefreshCw size={15} className={refreshingAll ? 'animate-spin' : ''} />
              {refreshingAll ? 'Logging in…' : 'Refresh all'}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.06)] p-3 text-sm text-destructive">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{error}</span>
            <button className="ml-auto" onClick={() => setError('')}><X size={14} /></button>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.06)] p-3 text-sm text-[hsl(var(--success))]">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> <span>{notice}</span>
            <button className="ml-auto" onClick={() => setNotice('')}><X size={14} /></button>
          </div>
        )}

        {/* Combined totals */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Metric label="Accounts" value={totals.accounts_count ?? 0} />
          <Metric label="Available cash" value={inr(totals.available_cash)} />
          <Metric label="Holdings value" value={inr(totals.holdings_value)} />
          <Metric label="Holdings P&L" value={inr(totals.holdings_pnl)} valueClass={pnlClass(totals.holdings_pnl)} />
          <Metric label="Day P&L (positions)" value={inr(totals.day_pnl)} valueClass={pnlClass(totals.day_pnl)} />
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-stone-500">Loading accounts…</div>
        ) : !cards.length ? (
          <div className="rounded border border-dashed border-stone-300 p-8 text-center dark:border-stone-600">
            <KeyRound size={28} className="mx-auto mb-2 text-stone-400" />
            <p className="font-semibold text-stone-700 dark:text-stone-200">No Angel One accounts yet</p>
            <p className="mx-auto mt-1 max-w-xl text-sm text-stone-500 dark:text-stone-400">
              For each account you need: the client code (e.g. V12345), your 4-digit trading PIN,
              the TOTP secret shown when you enable SmartAPI TOTP in the Angel One app, and an API key
              from a free app created at smartapi.angelbroking.com while logged in as that family member.
              Angel One requires a static IP and won’t let two apps share one — give each app a different
              IP (e.g. your home broadband IP for the second app). The IP only gates order placement;
              this read-only monitor works from the server regardless.
            </p>
            <button onClick={() => setShowAdd(true)}
              className="mt-3 inline-flex items-center gap-1 rounded bg-[hsl(var(--primary))] px-3 py-2 text-sm font-semibold text-white">
              <Plus size={15} /> Add your first account
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ account, snapshot }) => {
              const s = snapshot?.summary || {};
              return (
                <div key={account.id} className="rounded border border-stone-200 bg-card p-4 dark:border-stone-700">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-stone-900 dark:text-stone-100">{account.label}</div>
                      <div className="text-xs text-stone-500">{account.client_code}</div>
                    </div>
                    <StatusPill account={account} />
                  </div>
                  {account.last_error && account.last_login_status === 'error' && (
                    <div className="mt-2 rounded bg-[hsl(var(--destructive)/0.06)] p-2 text-xs text-destructive">{account.last_error}</div>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div><span className="text-stone-500">Cash:</span> <b>{inr(s.available_cash)}</b></div>
                    <div><span className="text-stone-500">Holdings:</span> <b>{inr(s.holdings_value)}</b> ({s.holdings_count ?? 0})</div>
                    <div><span className="text-stone-500">Holdings P&L:</span> <b className={pnlClass(s.holdings_pnl)}>{inr(s.holdings_pnl)}</b></div>
                    <div><span className="text-stone-500">Day P&L:</span> <b className={pnlClass(s.day_pnl)}>{inr(s.day_pnl)}</b></div>
                    <div><span className="text-stone-500">Positions:</span> <b>{s.positions_count ?? 0}</b></div>
                    <div><span className="text-stone-500">Open orders:</span> <b>{s.open_orders_count ?? 0}</b></div>
                  </div>
                  {snapshot?.fetched_at && (
                    <div className="mt-2 text-xs text-stone-400">Updated {new Date(snapshot.fetched_at).toLocaleString('en-IN')}</div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={() => openDetail(account.id)}
                      className="rounded border border-stone-300 px-2 py-1 text-xs font-semibold dark:border-stone-600">Details</button>
                    <button onClick={() => refreshOne(account.id)} disabled={busyId === account.id}
                      className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 text-xs font-semibold disabled:opacity-50 dark:border-stone-600">
                      <RefreshCw size={12} className={busyId === account.id ? 'animate-spin' : ''} /> Refresh
                    </button>
                    <button onClick={() => toggleEnabled(account)} disabled={busyId === account.id}
                      className="rounded border border-stone-300 px-2 py-1 text-xs font-semibold disabled:opacity-50 dark:border-stone-600">
                      {account.enabled ? 'Pause' : 'Resume'}
                    </button>
                    <button onClick={() => removeAccount(account)} disabled={busyId === account.id}
                      className="inline-flex items-center gap-1 rounded border border-[hsl(var(--destructive)/0.4)] px-2 py-1 text-xs font-semibold text-destructive disabled:opacity-50">
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add-account form */}
        {showAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !saving && setShowAdd(false)}>
            <form onSubmit={addAccount} onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg space-y-3 rounded-lg bg-card p-5 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Add Angel One account</h2>
                <button type="button" onClick={() => setShowAdd(false)}><X size={18} /></button>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                PIN and TOTP secret are encrypted on the server and never shown again. The ERP only reads
                your portfolio — it cannot place, modify or cancel any order.
              </p>
              {[
                ['label', 'Name (e.g. Vraj, Mummy, Papa)', 'text', false],
                ['client_code', 'Client code (e.g. V12345)', 'text', true],
                ['api_key', 'SmartAPI API key (from smartapi.angelbroking.com)', 'text', true],
                ['totp_secret', 'TOTP secret (base32, from Angel One app SmartAPI TOTP setup)', 'text', true],
              ].map(([key, label, type, required]) => (
                <label key={key} className="block text-sm">
                  <span className="font-semibold">{label}</span>
                  <input type={type} required={required} value={form[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    className="mt-1 w-full rounded border border-stone-300 bg-transparent p-2 dark:border-stone-600" />
                </label>
              ))}
              <label className="block text-sm">
                <span className="font-semibold">Trading PIN (4 digits)</span>
                <div className="relative mt-1">
                  <input type={showPin ? 'text' : 'password'} required inputMode="numeric" pattern="\d{4,6}"
                    value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })}
                    className="w-full rounded border border-stone-300 bg-transparent p-2 pr-9 dark:border-stone-600" />
                  <button type="button" onClick={() => setShowPin(!showPin)}
                    className="absolute right-2 top-2.5 text-stone-400">
                    {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
              <button type="submit" disabled={saving}
                className="w-full rounded bg-[hsl(var(--primary))] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {saving ? 'Saving & testing login…' : 'Save & test login'}
              </button>
            </form>
          </div>
        )}

        {/* Detail drawer */}
        {(detail || detailLoading) && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" onClick={() => setDetail(null)}>
            <div onClick={(e) => e.stopPropagation()}
              className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-t-lg bg-card p-5 shadow-xl md:rounded-lg">
              {detailLoading && !detail ? (
                <div className="p-6 text-center text-sm text-stone-500">Loading…</div>
              ) : detail && (
                <>
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">{detail.account.label} · {detail.account.client_code}</h2>
                    <button onClick={() => setDetail(null)}><X size={18} /></button>
                  </div>
                  {!detail.snapshot ? (
                    <p className="mt-3 text-sm text-stone-500">No snapshot yet — press Refresh on the card.</p>
                  ) : (
                    <div className="mt-3 space-y-4 text-sm">
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                        <Metric label="Available cash" value={inr(detail.snapshot.summary.available_cash)} />
                        <Metric label="Net" value={inr(detail.snapshot.summary.net)} />
                        <Metric label="Margin used" value={inr(detail.snapshot.summary.used_margin)} />
                        <Metric label="Day P&L" value={inr(detail.snapshot.summary.day_pnl)} valueClass={pnlClass(detail.snapshot.summary.day_pnl)} />
                      </div>
                      <Section title={<><TrendingUp size={15} /> Holdings ({detail.snapshot.holdings?.length || 0})</>}>
                        <Table rows={detail.snapshot.holdings} cols={[
                          ['Symbol', (h) => h.tradingsymbol], ['Qty', (h) => h.quantity],
                          ['Avg', (h) => inr(h.averageprice, 2)], ['LTP', (h) => inr(h.ltp, 2)],
                          ['P&L', (h) => <span className={pnlClass(h.profitandloss)}>{inr(h.profitandloss)}</span>],
                        ]} />
                      </Section>
                      <Section title={<><Wallet size={15} /> Positions ({detail.snapshot.positions?.filter((p) => Number(p.netqty) !== 0).length || 0} open)</>}>
                        <Table rows={(detail.snapshot.positions || []).filter((p) => Number(p.netqty) !== 0)} cols={[
                          ['Symbol', (p) => p.tradingsymbol], ['Net qty', (p) => p.netqty],
                          ['Buy avg', (p) => inr(p.buyavgprice, 2)], ['Sell avg', (p) => inr(p.sellavgprice, 2)],
                          ['Unrealised', (p) => <span className={pnlClass(p.unrealised)}>{inr(p.unrealised)}</span>],
                          ['Realised', (p) => <span className={pnlClass(p.realised)}>{inr(p.realised)}</span>],
                        ]} />
                      </Section>
                      <Section title={<><IndianRupee size={15} /> Today's orders ({detail.snapshot.orders?.length || 0})</>}>
                        <Table rows={detail.snapshot.orders} cols={[
                          ['Symbol', (o) => o.tradingsymbol], ['Side', (o) => o.transactiontype],
                          ['Qty', (o) => o.quantity], ['Price', (o) => inr(o.price, 2)],
                          ['Status', (o) => o.status], ['Time', (o) => o.updatetime || o.ordertime],
                        ]} />
                      </Section>
                      <p className="text-xs text-stone-400">Snapshot from {new Date(detail.snapshot.fetched_at).toLocaleString('en-IN')}</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

const Section = ({ title, children }) => (
  <div>
    <h3 className="mb-1 flex items-center gap-1 font-bold">{title}</h3>
    {children}
  </div>
);

const Table = ({ rows, cols }) => {
  if (!rows || !rows.length) return <p className="text-xs text-stone-400">None</p>;
  return (
    <div className="overflow-x-auto rounded border border-stone-200 dark:border-stone-700">
      <table className="w-full text-left text-xs">
        <thead className="bg-stone-100 dark:bg-stone-800">
          <tr>{cols.map(([label]) => <th key={label} className="px-2 py-1.5 font-semibold">{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-stone-100 dark:border-stone-800">
              {cols.map(([label, render]) => <td key={label} className="px-2 py-1.5">{render(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
