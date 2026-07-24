import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ChevronLeft, Gem, Link2, Loader2, PackageSearch, Printer,
  RefreshCw, Search, ShieldCheck, SkipForward, Tag,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, post } from '../utils/api';

function netOf(p) {
  const n = (x) => Number(x) || 0;
  const net = n(p.gross_weight_grams) - n(p.less_weight_grams)
    - n(p.packaging_weight_grams) - n(p.melting_ghat_grams);
  return net > 0 ? Number(net.toFixed(3)) : 0;
}

const fmt = (n, d = 3) => (Number.isFinite(+n) ? (+n).toFixed(d) : (0).toFixed(d));

function PieceCard({ piece, status, onAdd, onLink, onPrint, onSkip, busy }) {
  const net = netOf(piece);
  const stones = piece.addons || [];
  const huids = (piece.huids || []).map((h) => h.huid).filter(Boolean);
  const imported = status === 'imported';
  return (
    <article className="rounded-2xl border border-[#E7D9BE] bg-white p-4 shadow-[0_10px_28px_rgba(73,43,18,.05)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[1.02rem] font-semibold text-[#1F1612]">{piece.item_name || 'Unnamed piece'}</span>
            <span className="shrink-0 rounded-md bg-[#5C0E1B]/8 px-1.5 py-0.5 font-mono text-[.7rem] text-[#5C0E1B]">{piece.purity || '—'}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[.78rem] text-[#9A8674]">
            <span>{piece.category || 'No category'}</span>
            <span className="text-[#E7D9BE]">·</span>
            <span className="font-mono">old code {piece.munim_barcode || piece.munim_ref}</span>
            {piece.munim_supplier ? <><span className="text-[#E7D9BE]">·</span><span>supplier {piece.munim_supplier}</span></> : null}
            {piece.new_tag_number ? <><span className="text-[#E7D9BE]">·</span><span className="font-mono text-emerald-700">tag {piece.new_tag_number}</span></> : null}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#B58A3A]/12 px-2 py-1 font-mono text-[.7rem] font-semibold text-[#B58A3A]">
          <ShieldCheck size={11} strokeWidth={2.2} />{piece.piece_count || 1} pc
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#FBF8F1] p-2.5 text-center">
        <div><div className="text-[10px] uppercase tracking-wide text-[#9A8674]">Gross</div><div className="font-mono text-sm font-semibold">{fmt(piece.gross_weight_grams, 2)}g</div></div>
        <div className="border-x border-[#E7D9BE]"><div className="text-[10px] uppercase tracking-wide text-[#9A8674]">Less</div><div className="font-mono text-sm font-semibold">{fmt(piece.less_weight_grams, 2)}g</div></div>
        <div><div className="text-[10px] uppercase tracking-wide text-[#9A8674]">Net</div><div className="font-mono text-sm font-semibold text-[#5C0E1B]">{fmt(net, 2)}g</div></div>
      </div>

      {stones.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {stones.map((s, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-lg border border-[#E7D9BE] bg-[#FFFDF8] px-2 py-1 text-[.72rem] text-[#5C4A3F]">
              <Gem size={11} className="text-[#B58A3A]" />
              {s.label || s.addon_type} · {s.quantity || 1}
              {Number(s.weight) ? ` · ${fmt(s.weight, 2)}g` : ''}
              {Number(s.amount) ? ` · ₹${Number(s.amount).toLocaleString('en-IN')}` : ''}
            </span>
          ))}
        </div>
      )}

      {huids.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {huids.map((h) => (
            <span key={h} className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[.7rem] text-emerald-700">HUID {h}</span>
          ))}
        </div>
      )}

      <div className="mt-3.5 flex items-center gap-2">
        {imported ? (
          <button type="button" disabled={busy || !piece.new_tag_number} onClick={() => onPrint(piece)}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#76172A] disabled:opacity-60">
            <Printer size={15} /> Print tag
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => onAdd(piece)}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#76172A] disabled:opacity-60">
            <Tag size={15} /> Add to stock <ArrowRight size={15} />
          </button>
        )}
        {!imported && (
          <button type="button" disabled={busy} onClick={() => onLink(piece)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7D9BE] px-3 py-2.5 text-sm font-semibold text-[#5C0E1B] transition hover:bg-[#F5EEDC] disabled:opacity-60"
            title="Already added? Link old piece to existing tag">
            <Link2 size={15} />
          </button>
        )}
        {!imported && (
          <button type="button" disabled={busy} onClick={() => onSkip(piece)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7D9BE] px-3 py-2.5 text-sm font-semibold text-[#9A8674] transition hover:bg-[#F5EEDC] disabled:opacity-60"
            title="Skip this piece for now">
            <SkipForward size={15} />
          </button>
        )}
      </div>
    </article>
  );
}

export default function StockImport() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState([]);
  const [status, setStatus] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [busyRef, setBusyRef] = useState('');

  const loadStats = useCallback(() => {
    get('/stock-import/stats').then((r) => setStats(r.data || r)).catch(() => {});
  }, []);

  const loadCategories = useCallback((currentStatus = status) => {
    get(`/stock-import/categories?status=${encodeURIComponent(currentStatus)}`)
      .then((r) => { const d = r.data || r; setCategories(d.categories || []); })
      .catch(() => {});
  }, [status]);

  const loadQueue = useCallback((term = search, currentCategory = category, currentStatus = status) => {
    setLoading(true);
    const params = new URLSearchParams({ status: currentStatus, limit: '100' });
    if (term.trim()) params.set('search', term.trim());
    if (currentCategory) params.set('category', currentCategory);
    get(`/stock-import/queue?${params.toString()}`)
      .then((r) => { const d = r.data || r; setItems(d.items || []); })
      .catch(() => toast.error('Could not load the import list'))
      .finally(() => setLoading(false));
  }, [category, search, status]);

  useEffect(() => { loadStats(); loadCategories(status); loadQueue(search, category, status); }, [loadStats, loadCategories, loadQueue, search, category, status]);

  const onSearch = useCallback((e) => {
    e.preventDefault();
    loadQueue(search, category, status);
  }, [search, category, status, loadQueue]);

  const addPiece = useCallback((piece) => {
    navigate('/stock/new?mode=batch', { state: { munimPrefill: piece, munimRef: piece.munim_ref } });
  }, [navigate]);

  const skipPiece = useCallback(async (piece) => {
    setBusyRef(piece.munim_ref);
    try {
      await post(`/stock-import/${encodeURIComponent(piece.munim_ref)}/skip`, { reason: 'Skipped from import list' });
      setItems((prev) => prev.filter((p) => p.munim_ref !== piece.munim_ref));
      loadStats();
      loadCategories(status);
      toast.success('Skipped');
    } catch {
      toast.error('Could not skip this piece');
    } finally {
      setBusyRef('');
    }
  }, [loadStats, loadCategories, status]);

  const linkPiece = useCallback(async (piece) => {
    const raw = window.prompt(`Existing tag number for ${piece.munim_ref}?`, piece.munim_ref === 'RING714' ? '14005' : '');
    if (!raw) return;
    const tagNumber = Number(raw);
    if (!Number.isInteger(tagNumber) || tagNumber <= 0) { toast.error('Enter a valid tag number'); return; }
    setBusyRef(piece.munim_ref);
    try {
      await post(`/stock-import/${encodeURIComponent(piece.munim_ref)}/link-existing`, { tag_number: tagNumber });
      setItems((prev) => prev.filter((p) => p.munim_ref !== piece.munim_ref));
      loadStats();
      loadCategories(status);
      toast.success(`Linked to tag #${tagNumber}`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not link this piece');
    } finally {
      setBusyRef('');
    }
  }, [loadStats, loadCategories, status]);

  const printPiece = useCallback(async (piece) => {
    if (!piece.new_tag_number) return;
    setBusyRef(piece.munim_ref);
    try {
      await post('/stock/print-queue', { tag_number: Number(piece.new_tag_number) });
      toast.success(`Tag #${piece.new_tag_number} sent to printer`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not print this tag');
    } finally {
      setBusyRef('');
    }
  }, []);

  const loadTrialPieces = useCallback(async () => {
    setBusyRef('__seed__');
    try {
      await post('/stock-import/seed-trial', {});
      toast.success('5 real trial pieces loaded');
      loadStats();
      loadCategories(status);
      loadQueue(search, category, status);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not load trial pieces');
    } finally {
      setBusyRef('');
    }
  }, [loadStats, loadCategories, loadQueue, search, category, status]);

  const loadRemainingPieces = useCallback(async () => {
    if (!window.confirm('Load remaining 1424 old stock pieces into the import queue? This does not create live stock until you add each piece.')) return;
    setBusyRef('__remaining__');
    try {
      const res = await post('/stock-import/seed-remaining', {});
      const data = res.data || res;
      toast.success(`Remaining stock loaded: ${data.inserted || 0} new, ${data.already_present || 0} already there`);
      loadStats();
      loadCategories(status);
      loadQueue(search, category, status);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not load remaining pieces');
    } finally {
      setBusyRef('');
    }
  }, [loadStats, loadCategories, loadQueue, search, category, status]);

  const progress = useMemo(() => {
    if (!stats || !stats.total) return 0;
    return Math.round((stats.imported / stats.total) * 100);
  }, [stats]);

  return (
    <AppLayout>
      <div className="min-h-screen bg-[#FBF8F1]">
        <header className="sticky top-0 z-30 border-b border-[#E7D9BE] bg-[#5C0E1B] text-white">
          <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3 px-4 py-3.5 md:px-6">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => navigate('/stock')} className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10" aria-label="Back">
                <ChevronLeft size={20} />
              </button>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Old shop stock</p>
                <h1 className="text-xl font-semibold leading-none">Import from old software</h1>
              </div>
            </div>
            <button type="button" onClick={() => { loadStats(); loadCategories(status); loadQueue(search, category, status); }} className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10" aria-label="Refresh">
              <RefreshCw size={18} />
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1100px] px-4 py-5 md:px-6">
          <section className="mb-5 rounded-2xl border border-[#E7D9BE] bg-white p-4">
            <div className="flex items-end justify-between">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#9A8674]">Imported so far</div>
                <div className="font-mono text-2xl font-semibold text-[#5C0E1B]">
                  {stats ? `${stats.imported} / ${stats.total}` : '—'}
                </div>
              </div>
              <div className="text-right text-[.78rem] text-[#9A8674]">
                {stats ? <>{stats.pending} left · {stats.skipped} skipped</> : null}
              </div>
            </div>
            <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[#F0E6D0]">
              <div className="h-full rounded-full bg-[#5C0E1B] transition-all" style={{ width: `${progress}%` }} />
            </div>
          </section>

          <div className="mb-4 grid gap-3 rounded-2xl border border-[#E7D9BE] bg-white p-3 md:grid-cols-[1fr_auto_auto]">
            <form onSubmit={onSearch} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A8674]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search old code, tag, name"
                  className="w-full rounded-xl border border-[#E7D9BE] bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15"
                />
              </div>
              <button type="submit" className="rounded-xl bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A]">Search</button>
            </form>
            <select className="rounded-xl border border-[#E7D9BE] bg-white px-3 py-2.5 text-sm outline-none" value={status} onChange={(e) => { setStatus(e.target.value); setCategory(''); }}>
              <option value="pending">Pending</option>
              <option value="imported">Imported</option>
              <option value="skipped">Skipped</option>
              <option value="all">All</option>
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={loadTrialPieces} disabled={busyRef === '__seed__'} className="rounded-xl border border-[#E7D9BE] px-3 py-2.5 text-sm font-semibold text-[#5C0E1B] hover:bg-[#F5EEDC] disabled:opacity-60">Load 5</button>
              <button type="button" onClick={loadRemainingPieces} disabled={busyRef === '__remaining__'} className="rounded-xl bg-[#B58A3A] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#A1772D] disabled:opacity-60">Load 1424</button>
            </div>
          </div>

          <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
            <button type="button" onClick={() => setCategory('')} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${category ? 'border border-[#E7D9BE] bg-white text-[#7A685C]' : 'bg-[#5C0E1B] text-white'}`}>All</button>
            {categories.map((c) => (
              <button key={c.category} type="button" onClick={() => setCategory(c.category)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${category === c.category ? 'bg-[#5C0E1B] text-white' : 'border border-[#E7D9BE] bg-white text-[#7A685C]'}`}>
                {c.category} <span className="font-mono opacity-70">{c.count}</span>
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16 text-[#9A8674]"><Loader2 className="animate-spin" /></div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E7D9BE] bg-white px-5 py-16 text-center text-[#9A8674]">
              <PackageSearch className="mx-auto mb-2" />
              <p className="font-semibold text-[#5C4A3F]">No pieces here</p>
              <p className="mx-auto mt-1 max-w-md text-sm">Load the 5 trial pieces or remaining 1424, then choose a category.</p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((p) => (
                <PieceCard key={p.munim_ref} piece={p} status={status} onAdd={addPiece} onLink={linkPiece} onPrint={printPiece} onSkip={skipPiece} busy={busyRef === p.munim_ref} />
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
