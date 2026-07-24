import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ChevronLeft, Gem, Loader2, PackageSearch, RefreshCw,
  Search, ShieldCheck, SkipForward, Tag,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, post } from '../utils/api';
import MUNIM_IMPORT_TRIAL from '../data/munimImportTrial';

function netOf(p) {
  const n = (x) => Number(x) || 0;
  const net = n(p.gross_weight_grams) - n(p.less_weight_grams)
    - n(p.packaging_weight_grams) - n(p.melting_ghat_grams);
  return net > 0 ? Number(net.toFixed(3)) : 0;
}

const fmt = (n, d = 3) => (Number.isFinite(+n) ? (+n).toFixed(d) : (0).toFixed(d));

function PieceCard({ piece, onAdd, onSkip, busy }) {
  const net = netOf(piece);
  const stones = piece.addons || [];
  const huids = (piece.huids || []).map((h) => h.huid).filter(Boolean);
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
        <button type="button" disabled={busy} onClick={() => onAdd(piece)}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#76172A] disabled:opacity-60">
          <Tag size={15} /> Add to stock <ArrowRight size={15} />
        </button>
        <button type="button" disabled={busy} onClick={() => onSkip(piece)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7D9BE] px-3 py-2.5 text-sm font-semibold text-[#9A8674] transition hover:bg-[#F5EEDC] disabled:opacity-60"
          title="Skip this piece for now">
          <SkipForward size={15} />
        </button>
      </div>
    </article>
  );
}

export default function StockImport() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyRef, setBusyRef] = useState('');

  const loadStats = useCallback(() => {
    get('/stock-import/stats').then((r) => setStats(r.data || r)).catch(() => {});
  }, []);

  const loadQueue = useCallback((term = '') => {
    setLoading(true);
    get(`/stock-import/queue?status=pending&limit=100${term ? `&search=${encodeURIComponent(term)}` : ''}`)
      .then((r) => { const d = r.data || r; setItems(d.items || []); })
      .catch(() => toast.error('Could not load the import list'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadStats(); loadQueue(); }, [loadStats, loadQueue]);

  const onSearch = useCallback((e) => {
    e.preventDefault();
    loadQueue(search.trim());
  }, [search, loadQueue]);

  const addPiece = useCallback((piece) => {
    navigate('/stock/new?mode=batch', { state: { munimPrefill: piece, munimRef: piece.munim_ref } });
  }, [navigate]);

  const skipPiece = useCallback(async (piece) => {
    setBusyRef(piece.munim_ref);
    try {
      await post(`/stock-import/${encodeURIComponent(piece.munim_ref)}/skip`, { reason: 'Skipped from import list' });
      setItems((prev) => prev.filter((p) => p.munim_ref !== piece.munim_ref));
      loadStats();
      toast.success('Skipped — still in the queue under "skipped"');
    } catch {
      toast.error('Could not skip this piece');
    } finally {
      setBusyRef('');
    }
  }, [loadStats]);

  const loadTrialPieces = useCallback(async () => {
    setBusyRef('__seed__');
    try {
      await post('/stock-import/seed', { rows: MUNIM_IMPORT_TRIAL });
      toast.success('5 real trial pieces loaded');
      loadStats();
      loadQueue(search.trim());
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not load trial pieces');
    } finally {
      setBusyRef('');
    }
  }, [loadStats, loadQueue, search]);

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
            <button type="button" onClick={() => { loadStats(); loadQueue(search.trim()); }} className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10" aria-label="Refresh">
              <RefreshCw size={18} />
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1100px] px-4 py-5 md:px-6">
          {/* Progress */}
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

          {/* Search */}
          <form onSubmit={onSearch} className="mb-4 flex items-center gap-2">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A8674]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search old code, name or category (e.g. MS459, Butti, Chain)"
                className="w-full rounded-xl border border-[#E7D9BE] bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15"
              />
            </div>
            <button type="submit" className="rounded-xl bg-[#5C0E1B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#76172A]">Search</button>
          </form>

          {/* List */}
          {loading ? (
            <div className="flex items-center justify-center py-16 text-[#9A8674]"><Loader2 className="animate-spin" /></div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E7D9BE] bg-white px-5 py-16 text-center text-[#9A8674]">
              <PackageSearch className="mx-auto mb-2" />
              <p className="font-semibold text-[#5C4A3F]">No pending pieces loaded</p>
              <p className="mx-auto mt-1 max-w-md text-sm">Start with 5 real Online Munim products: Gents Ring 13473, MS372 black beads, Halfset334 zalar, Tops517 and BNG97.</p>
              <button type="button" onClick={loadTrialPieces} disabled={busyRef === '__seed__'}
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#76172A] disabled:opacity-60">
                {busyRef === '__seed__' ? <Loader2 size={16} className="animate-spin" /> : <Tag size={16} />}
                Load 5 trial pieces
              </button>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((p) => (
                <PieceCard key={p.munim_ref} piece={p} onAdd={addPiece} onSkip={skipPiece} busy={busyRef === p.munim_ref} />
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
