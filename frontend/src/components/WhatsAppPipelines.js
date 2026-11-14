/**
 * Deal pipelines.
 *
 * Six columns, one per stage, and every deal is a card that can walk left or
 * right along them. There is no drag library here on purpose: a chevron pair is
 * enough to move a stage and it keeps working on a phone. The header total is
 * built from the same per-stage sums the columns show, so the number at the top
 * always equals the cards underneath it.
 *
 * Design tokens: inline T palette, matching WhatsAppFlows.js.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Plus, Trash2 } from 'lucide-react';
import { get, post, patch, del, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  cream: '#FFF7E8', goldSoft: '#E9D9B4',
};

const inputStyle = {
  borderRadius: '0.65rem', border: `1px solid ${T.line}`, backgroundColor: T.bg,
  padding: '0.4rem 0.55rem', fontSize: '12px', color: T.ink, outline: 'none',
};

// The fallback board order, used before the first read lands.
const STAGES = ['New', 'Contacted', 'Quoted', 'Negotiation', 'Won', 'Lost'];

const emptyDeal = () => ({ title: '', phone: '', value: '', stage: 'New' });

/**
 * Indian money, in the shape a shopkeeper reads out loud.
 * At or above a crore it is Cr, at or above a lakh it is L, otherwise a plain
 * comma-grouped rupee figure (which is lakh-grouped, not thousand-grouped).
 */
export function formatIndian(amount) {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n : 0;
  if (value >= 10000000) return `₹${(value / 10000000).toFixed(2)} Cr`;
  if (value >= 100000) return `₹${(value / 100000).toFixed(2)} L`;
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

export default function WhatsAppPipelines() {
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDeal);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await get('/whatsapp/pipelines');
      const d = r.data || r;
      setBoard(d);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the pipeline'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stageList = board && board.stages && board.stages.length ? board.stages : STAGES;
  const deals = (board && board.deals) || {};
  const totals = (board && board.totals_by_stage) || {};

  const move = async (deal, delta) => {
    const index = stageList.indexOf(deal.stage);
    const next = stageList[index + delta];
    if (index < 0 || !next) return;
    setBusy(deal.id);
    try {
      await patch(`/whatsapp/pipelines/deals/${deal.id}`, { stage: next });
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not move the deal'));
    } finally {
      setBusy('');
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this deal?')) return;
    setBusy(id);
    try {
      await del(`/whatsapp/pipelines/deals/${id}`);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete the deal'));
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      await post('/whatsapp/pipelines/deals', {
        title: draft.title,
        phone: draft.phone,
        value: draft.value === '' ? 0 : draft.value,
        stage: draft.stage,
      });
      toast.success('Deal added');
      setDraft(emptyDeal());
      setOpen(false);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not add the deal'));
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Deal pipeline</h2>
        <span className="rounded-full px-2 py-0.5 text-[10px] font-bold"
              style={{ backgroundColor: T.warnBg, color: T.warnFg }}>
          Total pipeline {formatIndian(board && board.total_value)}
        </span>
        <button type="button" onClick={() => setOpen((v) => !v)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                style={{ backgroundColor: T.ink, color: T.cream }}>
          <Plus size={12} /> {open ? 'Close' : 'New deal'}
        </button>
      </div>

      {open && (
        <div className="grid gap-2 px-5 py-4 sm:grid-cols-5"
             style={{ backgroundColor: T.bg, borderBottom: `1px solid ${T.line}` }}>
          <input style={inputStyle} placeholder="Deal title" value={draft.title}
                 onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <input style={inputStyle} placeholder="Phone (optional)" value={draft.phone}
                 onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          <input style={inputStyle} placeholder="Value in rupees" value={draft.value}
                 inputMode="decimal"
                 onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
          <select style={inputStyle} value={draft.stage}
                  onChange={(e) => setDraft({ ...draft, stage: e.target.value })}>
            {stageList.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button type="button" onClick={save} disabled={busy === 'save'}
                  className="rounded-full px-3 py-1.5 text-[11px] font-bold"
                  style={{ backgroundColor: T.ink, color: T.cream }}>
            {busy === 'save' ? 'Saving' : 'Add deal'}
          </button>
        </div>
      )}

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : error ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{error}</p>
      ) : (
        <div className="flex gap-3 overflow-x-auto px-5 py-4">
          {stageList.map((stage) => {
            const cards = deals[stage] || [];
            const index = stageList.indexOf(stage);
            return (
              <div key={stage} className="flex w-60 shrink-0 flex-col rounded-xl"
                   style={{ backgroundColor: T.bg, border: `1px solid ${T.line}` }}>
                <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: `1px solid ${T.line}` }}>
                  <span className="text-[11px] font-bold" style={{ color: T.ink }}>{stage}</span>
                  <span className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                        style={{ backgroundColor: T.sunk, color: T.mute }}>{cards.length}</span>
                  <span className="ml-auto text-[10px] font-bold tabular-nums" style={{ color: T.gold }}>
                    {formatIndian(totals[stage] || 0)}
                  </span>
                </div>
                <div className="flex flex-1 flex-col gap-2 p-2">
                  {cards.length === 0 ? (
                    <p className="px-1 py-3 text-center text-[10px]" style={{ color: T.mute }}>No deals</p>
                  ) : cards.map((deal) => (
                    <div key={deal.id} className="rounded-lg p-2"
                         style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
                      <p className="truncate text-[11px] font-bold" style={{ color: T.ink }}>{deal.title}</p>
                      {deal.phone ? (
                        <p className="font-mono text-[10px]" style={{ color: T.soft }}>{deal.phone}</p>
                      ) : null}
                      <p className="text-[10px] font-bold tabular-nums" style={{ color: T.gold }}>
                        {formatIndian(deal.value)}
                      </p>
                      {deal.notes ? (
                        <p className="truncate text-[10px]" style={{ color: T.mute }}>{deal.notes}</p>
                      ) : null}
                      <div className="mt-1 flex items-center gap-1">
                        <button type="button" onClick={() => move(deal, -1)}
                                disabled={index === 0 || busy === deal.id}
                                className="rounded p-0.5 disabled:opacity-30" style={{ color: T.soft }}
                                title="Move one stage left">
                          <ChevronLeft size={12} />
                        </button>
                        <button type="button" onClick={() => move(deal, 1)}
                                disabled={index === stageList.length - 1 || busy === deal.id}
                                className="rounded p-0.5 disabled:opacity-30" style={{ color: T.soft }}
                                title="Move one stage right">
                          <ChevronRight size={12} />
                        </button>
                        <button type="button" onClick={() => remove(deal.id)}
                                disabled={busy === deal.id}
                                className="ml-auto rounded p-0.5" style={{ color: T.mute }}
                                title="Delete this deal">
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="px-5 py-2 text-[10px] leading-relaxed"
         style={{ backgroundColor: T.bg, color: T.soft }}>
        Move a deal with the chevrons. Won and Lost are the end of the road, so the
        matching chevron is disabled there. The header total is the sum of every column.
      </p>
    </section>
  );
}
