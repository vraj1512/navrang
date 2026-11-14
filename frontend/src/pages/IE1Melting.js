import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Flame, Search, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { get, post } from '../utils/api';
import { convertToApiUrl } from '../utils/imageUtils';

const inputCls = 'h-12 w-full rounded-xl border border-[#E7D9BE] bg-white px-3 font-mono text-base text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';
const n = (value) => Number(value) || 0;

function fmtWeight(value) {
  return `${n(value).toFixed(3)}g`;
}

export default function IE1Melting() {
  const navigate = useNavigate();
  const [tagInput, setTagInput] = useState('');
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [melted, setMelted] = useState([]);

  const loadMelted = useCallback(async () => {
    try {
      const res = await get('/stock', { params: { status: 'melted', page_size: 50 } });
      const data = res.data || res;
      setMelted(data.items || []);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not load melted items');
    }
  }, []);

  useEffect(() => { loadMelted(); }, [loadMelted]);

  async function findProduct(event) {
    event?.preventDefault();
    const tagNumber = Number(tagInput);
    if (!Number.isInteger(tagNumber) || tagNumber <= 0) {
      toast.error('Enter a valid tag number');
      return;
    }
    setLoading(true);
    try {
      const res = await get(`/stock/${tagNumber}`);
      setItem(res.data || res);
    } catch (error) {
      setItem(null);
      toast.error(error?.response?.data?.detail || `Tag #${tagNumber} was not found`);
    } finally {
      setLoading(false);
    }
  }

  async function melt() {
    if (!item) return;
    if (!window.confirm(`Melt tag ${item.tag_number}? It leaves stock. Its HUID goes to the HUID Manager.`)) return;
    setBusy(true);
    try {
      const res = await post(`/stock/${item.tag_number}/melt`);
      const data = res.data || res;
      const moved = (data.huid_moved || []).join(', ');
      toast.success(`Tag ${item.tag_number} melted${moved ? ` · HUID ${moved} moved to HUID Manager` : ''}`);
      setItem(null);
      setTagInput('');
      loadMelted();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not melt this tag');
    } finally {
      setBusy(false);
    }
  }

  async function unmelt(tagNumber) {
    if (!window.confirm(`Put tag ${tagNumber} back in stock?`)) return;
    setBusy(true);
    try {
      const res = await post(`/stock/${tagNumber}/unmelt`);
      const data = res.data || res;
      const restored = (data.huid_restored || []).join(', ');
      toast.success(`Tag ${tagNumber} back in stock${restored ? ` · HUID ${restored} restored` : ''}`);
      loadMelted();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not undo this melt');
    } finally {
      setBusy(false);
    }
  }

  const huids = (item?.huids || []).map((piece) => piece.huid).filter(Boolean);

  return (
    <AppLayout hideBottomNavigation>
      <div className="min-h-screen bg-[#FBF8F1] pb-28">
        <header className="sticky top-0 z-30 border-b border-[#E7D9BE] bg-[#5C0E1B] text-white">
          <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-3.5">
            <button type="button" onClick={() => navigate('/stock')} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label="Back to stock">
              <ChevronLeft size={20} />
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">IE1 firm</p>
              <h1 className="font-display text-lg font-semibold">Melting</h1>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-xl space-y-4 px-4 py-5">
          <form onSubmit={findProduct} className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-[0_10px_28px_rgba(73,43,18,.05)]">
            <label className="mb-2 block text-xs font-semibold text-[#5C4A3F]">Product barcode / tag number</label>
            <div className="flex gap-2">
              <input
                className={inputCls}
                inputMode="numeric"
                pattern="[0-9]*"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 14888"
                autoFocus
              />
              <button type="submit" disabled={loading} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#5C0E1B] text-white disabled:opacity-60" aria-label="Find product">
                <Search size={19} />
              </button>
            </div>
          </form>

          {item && (
            <section className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-card">
              <div className="flex items-start gap-3">
                {item.image_urls?.[0] ? (
                  <img src={convertToApiUrl(item.image_urls[0])} alt={item.item_name} className="h-16 w-16 shrink-0 rounded-xl border border-[#E7D9BE] object-cover" />
                ) : (
                  <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-[#F5EEDC] text-[#5C0E1B]"><Flame size={22} /></div>
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-[#1F1612]">{item.item_name}</h2>
                  <p className="mt-1 text-sm text-[#7A685C]">Tag #{item.tag_number} · {item.category || 'No category'} · {item.purity}</p>
                  <p className="mt-1 text-xs text-[#9A8674]">Gross {fmtWeight(item.gross_weight_grams)} · Net {fmtWeight(item.net_weight_grams)} · {item.piece_count || 1} piece{item.piece_count === 1 ? '' : 's'}</p>
                  {huids.length > 0 && <p className="mt-1 text-xs text-[#7A5A24]">HUID {huids.join(', ')}</p>}
                </div>
              </div>

              {item.status === 'melted' ? (
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-[#FBF1E3] px-3 py-2.5">
                  <span className="text-sm font-semibold text-[#7A5A24]">Already melted</span>
                  <button type="button" onClick={() => unmelt(item.tag_number)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-card px-3 py-1.5 text-xs font-semibold text-[#5C0E1B] disabled:opacity-50">
                    <Undo2 size={13} /> Undo
                  </button>
                </div>
              ) : (
                <button type="button" onClick={melt} disabled={busy || Boolean(item.invoice_id) || item.status === 'sold'} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#9B2C3D] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
                  <Flame size={18} /> {busy ? 'Melting...' : 'Melt this piece'}
                </button>
              )}
            </section>
          )}

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-[.12em] text-[#9A8674]">Melted pieces</h2>
            {melted.length === 0 ? (
              <p className="rounded-card border border-[#E7D9BE] bg-card px-4 py-6 text-center text-sm text-[#9A8674] shadow-card">Nothing melted yet.</p>
            ) : (
              <ul className="divide-y divide-[#F0E8D6] overflow-hidden rounded-card border border-[#E7D9BE] bg-card shadow-card">
                {melted.map((row) => (
                  <li key={row.tag_number} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#1F1612]">{row.item_name}</p>
                      <p className="text-xs text-[#9A8674]">Tag #{row.tag_number} · {fmtWeight(row.net_weight_grams)} · {row.purity}</p>
                    </div>
                    <button type="button" onClick={() => unmelt(row.tag_number)} disabled={busy} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#FBF1E3] px-3 py-1.5 text-xs font-semibold text-[#5C0E1B] disabled:opacity-50">
                      <Undo2 size={13} /> Undo
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </main>
      </div>
    </AppLayout>
  );
}
