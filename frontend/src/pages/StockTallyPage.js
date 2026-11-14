import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, ClipboardCheck, ClipboardList, FileDown, Loader2,
  PackageSearch, Plus, RefreshCw, ScanLine, ShieldAlert, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, post } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';

const SCOPES = [
  ['showroom', 'Showroom'],
  ['vault', 'Vault'],
  ['karigar', 'Karigar'],
  ['other', 'Other'],
  ['all', 'Whole shop'],
];
const scopeLabel = (s) => SCOPES.find(([v]) => v === s)?.[1] || s;
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

const newKey = () => {
  try { return crypto.randomUUID(); } catch { return `tally-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
};

// Barcode wedge types the tag number; encode it exactly like the backend does.
const tagToEpc = (tag) => {
  const n = Number(tag);
  if (!Number.isInteger(n) || n < 0 || n > 99999999) return null;
  return n >= 14000 ? `4E4A${String(n).padStart(8, '0')}` : n.toString(16).toUpperCase().padStart(12, '0');
};

const REASON_LABELS = {
  not_in_frozen_snapshot: 'Not in this tally\'s snapshot',
  rfid_changed_after_snapshot: 'RFID re-encoded after snapshot',
  rfid_not_attached: 'Tag printed but not attached yet',
  rfid_not_bound: 'Stock has no RFID binding',
  tid_mismatch: 'Chip TID differs from record',
  tid_missing: 'Chip TID not captured',
};

function CountChip({ label, value, tone }) {
  const tones = {
    gold: 'bg-[#F7EEDB] text-[#7A591D] border-[#E7D9BE] dark:bg-[#3A2F1D] dark:text-[#C89B4B] dark:border-[#4A3D2A]',
    good: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
    bad: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]',
    plain: 'bg-[#FBF8F1] text-[#5C4A3F] border-[#E7DCC6] dark:bg-[#241C18] dark:text-[#CBBBA9] dark:border-[#3A2F26]',
  };
  return (
    <div className={`rounded-xl border px-3 py-2 text-center ${tones[tone] || tones.plain}`}>
      <div className="text-lg font-bold tabular-nums leading-tight">{value}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{label}</div>
    </div>
  );
}

function ItemRow({ item, tone, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(item.tag_number)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-[#FFFDF8] dark:hover:bg-[#241C18]">
      <span className={`font-mono text-xs font-semibold ${tone === 'bad' ? 'text-destructive' : 'text-[#5C0E1B] dark:text-[#C89B4B]'}`}>#{item.tag_number}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-stone-800 dark:text-stone-100">{item.item_name}</span>
        <span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">{item.category} · {item.purity} · {item.location || 'No location'}{item.shelf ? ` · ${item.shelf}` : ''}</span>
      </span>
      {tone === 'good' ? <CheckCircle2 size={14} className="text-[hsl(var(--success))] flex-shrink-0" /> : <PackageSearch size={14} className="text-destructive flex-shrink-0" />}
    </button>
  );
}

export default function StockTallyPage() {
  const navigate = useNavigate();
  const { tallyId } = useParams();
  const { user, hasModuleAccess } = useAuth();
  const canWrite = user?.role === 'admin' || hasModuleAccess('inventory_write');

  const [sessions, setSessions] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');

  // create form
  const [name, setName] = useState('');
  const [scope, setScope] = useState('showroom');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const createKeyRef = useRef(newKey());

  // active session
  const [session, setSession] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [scanInput, setScanInput] = useState('');
  const [pending, setPending] = useState([]); // local EPC buffer before send
  const [sending, setSending] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [tab, setTab] = useState('missing');
  const scanRef = useRef(null);
  const batchKeyRef = useRef(newKey());

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (statusFilter) params.set('status', statusFilter);
      const res = await get(`/stock-tallies?${params.toString()}`);
      setSessions(res.data?.items || []);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not load tallies');
    } finally {
      setListLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { if (!tallyId) loadList(); }, [tallyId, loadList]);

  const loadDetail = useCallback(async (id) => {
    setDetailLoading(true);
    try {
      const res = await get(`/stock-tallies/${encodeURIComponent(id)}`);
      setSession(res.data || null);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not open tally');
      navigate('/stock/tally', { replace: true });
    } finally {
      setDetailLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    if (tallyId) { setPending([]); loadDetail(tallyId); }
    else setSession(null);
  }, [tallyId, loadDetail]);

  const createTally = async (e) => {
    e?.preventDefault?.();
    if (creating) return;
    setCreating(true);
    try {
      const res = await post('/stock-tallies', {
        name: name.trim() || `Stock Tally — ${new Date().toLocaleDateString('en-IN')}`,
        location_scope: scope,
        idempotency_key: createKeyRef.current,
        notes: notes.trim() || null,
      });
      const s = res.data?.session;
      if (!s?.id) throw new Error('No session returned');
      createKeyRef.current = newKey();
      setName(''); setNotes('');
      toast.success(res.data?.idempotent_replay ? 'Reopened the tally created earlier' : `Tally started — ${s.counts.expected} pieces expected`);
      navigate(`/stock/tally/${s.id}`);
    } catch (err) {
      if (err?.response?.status !== 409) createKeyRef.current = newKey();
      toast.error(err?.response?.data?.detail || err?.message || 'Could not start tally');
    } finally {
      setCreating(false);
    }
  };

  const addScan = (raw) => {
    const value = raw.trim();
    if (!value) return;
    const cleaned = value.replace(/\s+/g, '').toUpperCase();
    const epc = /^[0-9A-F]{12}$|^[0-9A-F]{24}$/.test(cleaned) ? cleaned : (/^\d{1,8}$/.test(cleaned) ? tagToEpc(cleaned) : null);
    if (!epc) {
      toast.error(`"${value}" is not a tag number or EPC`);
      return;
    }
    setPending((cur) => {
      if (cur.includes(epc)) { toast.info(`#${cleaned} already in this batch`); return cur; }
      return [...cur, epc];
    });
  };

  const sendBatch = async () => {
    if (!pending.length || sending || !session) return;
    setSending(true);
    try {
      const res = await post(`/stock-tallies/${session.id}/scans`, {
        batch_id: batchKeyRef.current,
        epcs: pending,
      });
      const s = res.data?.session;
      if (s) setSession(s);
      batchKeyRef.current = newKey();
      const found = s ? s.counts.scanned : 0;
      toast.success(`${pending.length} read(s) recorded — ${found}/${s?.counts.expected ?? '?'} present`);
      setPending([]);
      scanRef.current?.focus();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not record scans');
    } finally {
      setSending(false);
    }
  };

  const completeTally = async () => {
    if (!session || completing) return;
    const missing = session.counts?.missing ?? 0;
    if (!window.confirm(`Complete "${session.name}"?\n\n${session.counts.scanned}/${session.counts.expected} present${missing ? `, ${missing} missing` : ''}. The result is frozen and cannot accept more scans.`)) return;
    setCompleting(true);
    try {
      const res = await post(`/stock-tallies/${session.id}/complete`, {});
      setSession(res.data?.session || session);
      toast.success('Tally completed and saved 🎉');
      loadList();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not complete tally');
    } finally {
      setCompleting(false);
    }
  };

  const exportCsv = () => {
    if (!session) return;
    const rows = [['tag_number', 'item_name', 'category', 'purity', 'location', 'result']];
    session.scanned_items.forEach(i => rows.push([i.tag_number, `"${(i.item_name || '').replace(/"/g, '""')}"`, i.category, i.purity, i.location || '', 'present']));
    session.missing_items.forEach(i => rows.push([i.tag_number, `"${(i.item_name || '').replace(/"/g, '""')}"`, i.category, i.purity, i.location || '', 'MISSING']));
    session.unexpected_reads.forEach(u => rows.push([u.decoded_tag_number ?? u.epc, `"${(u.reason || '').replace(/"/g, '""')}"`, '', '', '', 'unexpected']));
    const blob = new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tally-${session.name.replace(/\s+/g, '-').toLowerCase()}-${session.id.slice(0, 8)}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Tally report exported');
  };

  const openTag = (tag) => navigate(`/stock/${tag}/edit`);

  // ── Detail view ────────────────────────────────────────────────────────────
  if (tallyId) {
    const counts = session?.counts || {};
    const pct = counts.expected ? Math.round(((counts.scanned || 0) / counts.expected) * 100) : 0;
    const active = session?.status === 'active';
    const lists = {
      missing: session?.missing_items || [],
      scanned: session?.scanned_items || [],
    };
    return (
      <AppLayout>
        <main className="min-h-screen bg-[#FBF8F1] dark:bg-[#1A1310] pb-24">
          <header className="border-b border-[#E7D9BE] dark:border-[#3A2F26] bg-card sticky top-0 z-30">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <button type="button" onClick={() => navigate('/stock/tally')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC] dark:hover:bg-[#241C18] flex-shrink-0" aria-label="Back to tallies"><ArrowLeft size={18} /></button>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase text-[#7A591D] dark:text-[#C89B4B]">Stock tally · {session ? scopeLabel(session.location_scope) : '…'}</div>
                  <h1 className="truncate font-display text-lg font-semibold text-stone-900 dark:text-white">{session?.name || 'Loading…'}</h1>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                {session && (
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${active ? 'bg-[#F7EEDB] text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B]' : 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'}`}>
                    {active ? 'Active' : 'Completed'}
                  </span>
                )}
                <button type="button" onClick={exportCsv} disabled={!session} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D9C9AD] dark:border-[#4A3D2A] px-3 text-xs font-semibold hover:bg-[#F5EEDC] dark:hover:bg-[#241C18] disabled:opacity-40">
                  <FileDown size={14} /> CSV
                </button>
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 md:px-4">
            {detailLoading && !session ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-500"><Loader2 size={16} className="animate-spin" /> Opening tally…</div>
            ) : session && (
              <>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  <CountChip label="Expected" value={counts.expected ?? 0} tone="plain" />
                  <CountChip label="Present" value={counts.scanned ?? 0} tone="good" />
                  <CountChip label="Missing" value={counts.missing ?? 0} tone={counts.missing ? 'bad' : 'plain'} />
                  <CountChip label="Unexpected" value={counts.unexpected ?? 0} tone={counts.unexpected ? 'gold' : 'plain'} />
                  <CountChip label="Duplicates" value={counts.duplicate ?? 0} tone="plain" />
                  <CountChip label="Invalid" value={counts.invalid ?? 0} tone="plain" />
                </div>
                <div className="rounded-full bg-[#F1ECE3] dark:bg-[#241C18] h-2.5 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Tally progress">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#B58A3A] to-[#7A1F2E] transition-all duration-500" style={{ width: `${pct}%` }} />
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {pct}% counted · {session.scan_batch_count} scan batch(es) · started {fmtTime(session.created_at)} by {session.created_by}
                  {!active && session.completed_at ? ` · completed ${fmtTime(session.completed_at)} by ${session.completed_by}` : ''}
                </p>

                {active && canWrite && (
                  <section className="rounded-card border border-[#E7D9BE] dark:border-[#3A2F26] bg-card shadow-card p-3">
                    <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-white"><ScanLine size={15} className="text-[#7A591D] dark:text-[#C89B4B]" /> Scan pieces</div>
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => { e.preventDefault(); addScan(scanInput); setScanInput(''); }}
                    >
                      <input
                        ref={scanRef}
                        autoFocus
                        value={scanInput}
                        onChange={(e) => setScanInput(e.target.value)}
                        placeholder="Scan barcode / type tag number (e.g. 14233) or paste EPC"
                        className="h-11 flex-1 rounded-xl border border-[#D9C9AD] dark:border-[#4A3D2A] bg-white dark:bg-[#241C18] px-3 text-sm outline-none focus:border-[#B58A3A] dark:text-stone-100"
                        aria-label="Scan input"
                      />
                      <button type="submit" className="h-11 rounded-xl border border-[#D9C9AD] dark:border-[#4A3D2A] px-3 text-sm font-semibold hover:bg-[#F5EEDC] dark:hover:bg-[#241C18]">Add</button>
                      <button
                        type="button"
                        onClick={sendBatch}
                        disabled={!pending.length || sending}
                        className="h-11 inline-flex items-center gap-1.5 rounded-xl bg-[#5C0E1B] px-4 text-sm font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] disabled:opacity-40"
                      >
                        {sending ? <Loader2 size={14} className="animate-spin" /> : <ClipboardCheck size={14} />}
                        Record {pending.length ? `(${pending.length})` : ''}
                      </button>
                    </form>
                    {pending.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {pending.map((epc) => (
                          <span key={epc} className="inline-flex items-center gap-1 rounded-full bg-[#F7EEDB] dark:bg-[#3A2F1D] px-2 py-0.5 font-mono text-[11px] text-[#5C0E1B] dark:text-[#C89B4B]">
                            {epc}
                            <button type="button" onClick={() => setPending(cur => cur.filter(x => x !== epc))} aria-label={`Remove ${epc}`} className="opacity-60 hover:opacity-100"><XCircle size={12} /></button>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="mt-2 text-[11px] text-stone-400">Reads are buffered locally, then recorded as one idempotent batch — safe to retry after a network hiccup.</p>
                  </section>
                )}

                {(session.unexpected_reads.length > 0 || session.invalid_reads.length > 0) && (
                  <section className="rounded-card border border-[hsl(var(--warning)/0.35)] bg-[hsl(var(--warning)/0.06)] p-3">
                    <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B]"><ShieldAlert size={15} /> Exceptions</div>
                    <div className="space-y-1">
                      {session.unexpected_reads.map((u) => (
                        <div key={u.epc} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono text-stone-700 dark:text-stone-300">{u.decoded_tag_number ? `#${u.decoded_tag_number}` : u.epc}</span>
                          <span className="text-stone-500 dark:text-stone-400">{REASON_LABELS[u.reason] || u.reason}</span>
                        </div>
                      ))}
                      {session.invalid_reads.map((u, i) => (
                        <div key={`${u.epc}-${i}`} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono text-stone-700 dark:text-stone-300">{u.epc}</span>
                          <span className="text-stone-500 dark:text-stone-400">{u.reason}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="overflow-hidden rounded-card border border-[#E7D9BE] dark:border-[#3A2F26] bg-card shadow-card">
                  <div className="flex items-center justify-between border-b border-[#EFE5D2] dark:border-[#3A2F26] px-3 py-2">
                    <div className="flex gap-1.5">
                      {[['missing', `Missing (${lists.missing.length})`], ['scanned', `Present (${lists.scanned.length})`]].map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === key ? 'bg-[#5C0E1B] text-white' : 'border border-[#D9C9AD] dark:border-[#4A3D2A] text-stone-600 dark:text-stone-300'}`}>{label}</button>
                      ))}
                    </div>
                    <span className="text-[11px] text-stone-400">Snapshot frozen at start</span>
                  </div>
                  <div className="max-h-[420px] divide-y divide-[#EFE5D2] dark:divide-[#3A2F26] overflow-y-auto">
                    {(lists[tab] || []).length === 0 ? (
                      <div className="p-8 text-center text-sm text-stone-500">{tab === 'missing' ? 'Nothing missing 🎉' : 'No pieces scanned yet'}</div>
                    ) : (
                      lists[tab].map(item => <ItemRow key={item.expected_epc} item={item} tone={tab === 'missing' ? 'bad' : 'good'} onOpen={openTag} />)
                    )}
                  </div>
                </section>

                {(session.breakdown?.category || []).length > 0 && (
                  <section className="rounded-card border border-[#E7D9BE] dark:border-[#3A2F26] bg-card shadow-card p-3">
                    <div className="mb-2 text-sm font-semibold text-stone-900 dark:text-white">By category</div>
                    <div className="space-y-1.5">
                      {session.breakdown.category.map(row => (
                        <div key={row.value} className="flex items-center gap-2 text-xs">
                          <span className="w-28 truncate text-stone-600 dark:text-stone-300">{row.value}</span>
                          <div className="flex-1 h-2 rounded-full bg-[#F1ECE3] dark:bg-[#241C18] overflow-hidden">
                            <div className="h-full rounded-full bg-[#B58A3A]" style={{ width: `${row.expected ? (row.scanned / row.expected) * 100 : 0}%` }} />
                          </div>
                          <span className="w-20 text-right tabular-nums text-stone-700 dark:text-stone-300">{row.scanned}/{row.expected}{row.missing ? ` · ${row.missing}✗` : ''}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {active && canWrite && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={completeTally}
                      disabled={completing || pending.length > 0}
                      title={pending.length ? 'Record or clear the pending reads first' : 'Freeze this tally'}
                      className="inline-flex h-11 items-center gap-2 rounded-xl bg-[hsl(var(--success))] px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
                    >
                      {completing ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                      Complete tally
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </AppLayout>
    );
  }

  // ── List + create view ─────────────────────────────────────────────────────
  return (
    <AppLayout>
      <main className="min-h-screen bg-[#FBF8F1] dark:bg-[#1A1310] pb-24">
        <header className="border-b border-[#E7D9BE] dark:border-[#3A2F26] bg-card">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="grid h-9 w-9 place-items-center rounded-md hover:bg-[#F5EEDC] dark:hover:bg-[#241C18]" aria-label="Back to stock"><ArrowLeft size={18} /></button>
              <div>
                <div className="text-[10px] font-semibold uppercase text-[#7A591D] dark:text-[#C89B4B]">Stock operations</div>
                <h1 className="font-display text-xl font-semibold text-stone-900 dark:text-white">Stock Tally</h1>
              </div>
            </div>
            <button type="button" onClick={loadList} className="grid h-9 w-9 place-items-center rounded-md border border-[#E7D9BE] dark:border-[#3A2F26] hover:bg-[#F5EEDC] dark:hover:bg-[#241C18]" aria-label="Refresh tallies"><RefreshCw size={15} className={listLoading ? 'animate-spin' : ''} /></button>
          </div>
        </header>

        <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 md:px-4">
          {canWrite && (
            <form onSubmit={createTally} className="rounded-card border border-[#E7D9BE] dark:border-[#3A2F26] bg-card shadow-card p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-white"><Plus size={15} className="text-[#7A591D] dark:text-[#C89B4B]" /> Start a new tally</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  placeholder={`Stock Tally — ${new Date().toLocaleDateString('en-IN')}`}
                  className="h-11 rounded-xl border border-[#D9C9AD] dark:border-[#4A3D2A] bg-white dark:bg-[#241C18] px-3 text-sm outline-none focus:border-[#B58A3A] dark:text-stone-100"
                  aria-label="Tally name"
                />
                <select value={scope} onChange={(e) => setScope(e.target.value)} className="h-11 rounded-xl border border-[#D9C9AD] dark:border-[#4A3D2A] bg-white dark:bg-[#241C18] px-3 text-sm dark:text-stone-100" aria-label="Location scope">
                  {SCOPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={500}
                  placeholder="Notes (optional) — e.g. monthly audit, after festival rush"
                  className="h-11 rounded-xl border border-[#D9C9AD] dark:border-[#4A3D2A] bg-white dark:bg-[#241C18] px-3 text-sm outline-none focus:border-[#B58A3A] sm:col-span-2 dark:text-stone-100"
                  aria-label="Notes"
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-stone-400 max-w-md">Freezes today's RFID-bound stock in the chosen area, then you walk the trays scanning every piece. Missing and unexpected reads are computed for you.</p>
                <button type="submit" disabled={creating} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#5C0E1B] px-5 text-sm font-semibold text-[#F7F0E2] hover:bg-[#7A1F2E] disabled:opacity-40">
                  {creating ? <Loader2 size={15} className="animate-spin" /> : <ClipboardCheck size={15} />} Start tally
                </button>
              </div>
            </form>
          )}

          <section className="overflow-hidden rounded-card border border-[#E7D9BE] dark:border-[#3A2F26] bg-card shadow-card">
            <div className="flex items-center justify-between border-b border-[#EFE5D2] dark:border-[#3A2F26] px-3 py-2">
              <div className="flex gap-1.5">
                {[['', 'All'], ['active', 'Active'], ['completed', 'Completed']].map(([value, label]) => (
                  <button key={value || 'all'} type="button" onClick={() => setStatusFilter(value)} className={`rounded-full px-3 py-1 text-xs font-semibold ${statusFilter === value ? 'bg-[#5C0E1B] text-white' : 'border border-[#D9C9AD] dark:border-[#4A3D2A] text-stone-600 dark:text-stone-300'}`}>{label}</button>
                ))}
              </div>
              <span className="text-[11px] text-stone-400">{sessions.length} shown</span>
            </div>
            {listLoading ? (
              <div className="flex items-center justify-center gap-2 p-8 text-sm text-stone-500"><Loader2 size={15} className="animate-spin" /> Loading tallies…</div>
            ) : sessions.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-10 text-center">
                <ClipboardList size={26} className="text-[#B58A3A]" />
                <p className="text-sm font-medium text-stone-700 dark:text-stone-300">No tallies yet — start one above to count your {scopeLabel(scope).toLowerCase()} stock.</p>
              </div>
            ) : (
              <div className="divide-y divide-[#EFE5D2] dark:divide-[#3A2F26]">
                {sessions.map((s) => (
                  <button key={s.id} type="button" onClick={() => navigate(`/stock/tally/${s.id}`)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-[#FFFDF8] dark:hover:bg-[#241C18]">
                    <span className={`grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl ${s.status === 'active' ? 'bg-[#F7EEDB] text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B]' : 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'}`}>
                      {s.status === 'active' ? <ScanLine size={16} /> : <CheckCircle2 size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-stone-900 dark:text-white">{s.name}</span>
                      <span className="block text-[11px] text-stone-500 dark:text-stone-400">{scopeLabel(s.location_scope)} · {fmtTime(s.created_at)} · {s.created_by} · {s.scan_batch_count} batch(es)</span>
                    </span>
                    <span className="flex-shrink-0 text-right">
                      <span className="block text-sm font-bold tabular-nums text-stone-900 dark:text-white">{s.counts.scanned}/{s.counts.expected}</span>
                      <span className={`block text-[10px] font-semibold ${s.counts.missing ? 'text-destructive' : 'text-[hsl(var(--success))]'}`}>{s.counts.missing ? `${s.counts.missing} missing` : 'all present'}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </AppLayout>
  );
}