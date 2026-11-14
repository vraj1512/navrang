import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Gem, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { get, getApiErrorMessage } from '../../utils/api';

/**
 * Needs-hallmarking queue — wires GET /stock/needs-hallmarking, which existed
 * on the backend with no UI. Shows gold stock still awaiting BIS hallmarking
 * or HUID capture so the shop knows what to send to the centre next.
 */
export default function HallmarkQueue() {
  const navigate = useNavigate();
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '20' });
      if (state) params.set('state', state);
      const res = await get(`/stock/needs-hallmarking?${params.toString()}`);
      setData(res.data || res);
    } catch (err) {
      // Never let a failed fetch masquerade as "all stock is hallmarked".
      setData(null);
      setError(getApiErrorMessage(err, 'Could not load the hallmarking queue'));
    } finally {
      setLoading(false);
    }
  }, [state, page]);

  useEffect(() => { load(); }, [load]);

  const items = data?.items || [];
  const totalPages = data?.total_pages || 1;

  return (
    <section className="overflow-hidden rounded-card border border-[#D9C9AD] dark:border-[#3A2F26] bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7D9BE] dark:border-[#3A2F26] bg-[#F5EEDC] dark:bg-[#241C18] px-3 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[#2D211B] dark:text-stone-100"><Gem size={15} className="text-[#7A591D]" /> Needs hallmarking</h2>
        <div className="flex items-center gap-1.5">
          {[
            ['', 'All'],
            ['not_hallmarked', 'Not hallmarked'],
            ['stamped_no_huid', 'Stamped, no HUID'],
          ].map(([value, label]) => (
            <button
              key={value || 'all'}
              type="button"
              onClick={() => { setPage(1); setState(value); }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${state === value ? 'bg-[#5C0E1B] text-white dark:bg-[#7A1F2E]' : 'border border-[#D9C9AD] dark:border-[#3A2F26] bg-white dark:bg-[#241C18] text-[#67564A] dark:text-stone-300 hover:border-[#7A591D]'}`}
            >
              {label}
            </button>
          ))}
          <button type="button" onClick={load} className="grid h-7 w-7 place-items-center rounded-md border border-[#D9C9AD] dark:border-[#3A2F26] hover:bg-white dark:hover:bg-[#3A2F26] dark:text-stone-300" aria-label="Refresh queue">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 p-6 text-sm text-[#7A685C] dark:text-stone-400"><Loader2 size={15} className="animate-spin" /> Checking gold stock…</div>
      ) : error ? (
        <div className="flex flex-col items-center gap-1.5 p-6 text-center">
          <AlertTriangle size={22} className="text-[hsl(var(--destructive))]" />
          <p className="text-sm font-medium text-[#2D211B] dark:text-stone-100">{error}</p>
          <button type="button" onClick={load} className="mt-1 rounded-md border border-[#D9C9AD] dark:border-[#3A2F26] px-2.5 py-1 text-[11px] font-semibold text-[#67564A] dark:text-stone-300 hover:border-[#7A591D]">Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 p-6 text-center">
          <ShieldCheck size={22} className="text-[hsl(var(--success))]" />
          <p className="text-sm font-medium text-[#2D211B] dark:text-stone-100">Nothing waiting — all gold stock is hallmarked 🎉</p>
        </div>
      ) : (
        <>
          {state === '' && data && (
            <div className="flex flex-wrap gap-2 border-b border-[#EFE5D2] dark:border-[#3A2F26] px-3 py-2 text-[11px]">
              <span className="rounded-full bg-[hsl(var(--warning)/0.1)] px-2 py-0.5 font-semibold text-[#7A591D] dark:text-[#C89B4B]">
                <AlertTriangle size={11} className="mr-1 inline" />{data.not_hallmarked_count ?? 0} not hallmarked
              </span>
              <span className="rounded-full bg-[#F1ECE3] dark:bg-[#3A2F26] px-2 py-0.5 font-semibold text-[#5C4A3F] dark:text-stone-300">
                {data.stamped_no_huid_count ?? 0} stamped without HUID
              </span>
            </div>
          )}
          <div className="divide-y divide-[#EFE5D2] dark:divide-[#3A2F26]">
            {items.map((item) => (
              <button
                key={item.tag_number}
                type="button"
                onClick={() => navigate(`/stock/${item.tag_number}/edit`)}
                className="flex w-full items-center gap-3 p-3 text-left hover:bg-[#FFFDF8] dark:hover:bg-[#2B211B]"
              >
                <span className="font-mono text-xs font-semibold text-[#5C0E1B] dark:text-[#C89B4B]">#{item.tag_number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-[#2D211B] dark:text-stone-100">{item.item_name}</span>
                  <span className="block truncate text-xs text-[#78675B] dark:text-stone-400">
                    {item.category || '—'} · {Number(item.gross_weight_grams || 0).toFixed(3)}g{item.batch_id ? ` · ${item.batch_id}` : ''}
                  </span>
                </span>
                <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.hallmark_state === 'not_hallmarked' ? 'bg-[hsl(var(--warning)/0.1)] text-[#7A591D] dark:text-[#C89B4B]' : 'bg-[#F1ECE3] dark:bg-[#3A2F26] text-[#5C4A3F] dark:text-stone-300'}`}>
                  {item.hallmark_state === 'not_hallmarked' ? 'Needs BIS' : 'Needs HUID'}
                </span>
                <ChevronRight size={14} className="flex-shrink-0 text-[#9A8674] dark:text-stone-500" />
              </button>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#E7D9BE] dark:border-[#3A2F26] px-3 py-2 text-xs text-[#67564A] dark:text-stone-400">
              <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded-md border border-[#D9C9AD] dark:border-[#3A2F26] px-2 py-1 disabled:opacity-40 hover:border-[#7A591D]">← Prev</button>
              <span>{data?.total ?? items.length} items · page {page}/{totalPages}</span>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="rounded-md border border-[#D9C9AD] dark:border-[#3A2F26] px-2 py-1 disabled:opacity-40 hover:border-[#7A591D]">Next →</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}