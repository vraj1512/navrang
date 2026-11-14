/**
 * Insights: the numbers that decide whether it is safe to send.
 *
 * The headline is the remaining unique-recipient quota, which is the same figure
 * AiSensy labels "unique users you can send template messages". It is Meta's
 * ceiling for the number minus the distinct people already messaged in the last
 * 24 hours, including inbox replies, because replies spend the same quota.
 *
 * Design notes: flat bands instead of nested cards, no grey text on colour, no
 * chart library (a bar per day is enough and costs nothing).
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, TrendingUp } from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', goldSoft: '#E9D9B4', wine: '#5C0E1B',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

function Big({ label, value, sub, tone }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>{label}</p>
      <p className="mt-0.5 text-2xl font-bold tabular-nums" style={{ color: tone || T.ink }}>
        {value === null || value === undefined ? 'n/a' : value}
      </p>
      {sub && <p className="mt-0.5 text-[10px]" style={{ color: T.mute }}>{sub}</p>}
    </div>
  );
}

function Bar({ row, max }) {
  const total = Math.max(row.outbound + row.inbound + row.failed, 1);
  const scale = Math.max(max, 1);
  const h = Math.round((total / scale) * 46);
  return (
    <div className="flex flex-1 flex-col items-center gap-1" title={`${row.date}: ${row.outbound} out, ${row.inbound} in, ${row.failed} failed`}>
      <div className="flex w-full items-end justify-center" style={{ height: 48 }}>
        <div className="w-full max-w-[14px] overflow-hidden rounded-sm" style={{ height: Math.max(h, 2) }}>
          <div style={{ height: `${(row.outbound / Math.max(total, 1)) * 100}%`, backgroundColor: T.wine }} />
          <div style={{ height: `${(row.inbound / Math.max(total, 1)) * 100}%`, backgroundColor: T.gold }} />
          <div style={{ height: `${(row.failed / Math.max(total, 1)) * 100}%`, backgroundColor: T.owed }} />
        </div>
      </div>
      <span className="text-[8px] tabular-nums" style={{ color: T.mute }}>{row.date.slice(8)}</span>
    </div>
  );
}

export default function WhatsAppInsights() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await get('/whatsapp/insights?days=14');
      setData(r.data || r);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load insights'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <p className="mt-4 flex items-center justify-center gap-2 rounded-card px-5 py-10 text-[11px]"
         style={{ backgroundColor: T.surface, border: `1px solid ${T.line}`, color: T.mute }}>
        <Loader2 size={12} className="animate-spin" /> Reading Meta and your records
      </p>
    );
  }

  if (error) {
    return (
      <p className="mt-4 rounded-card px-5 py-6 text-center text-[11px]"
         style={{ backgroundColor: T.badBg, color: T.owed }}>{error}</p>
    );
  }

  const quota = data?.quota || {};
  const health = data?.health || {};
  const funnel = data?.funnel || {};
  const series = data?.series || [];
  const templates = data?.templates || [];
  const contacts = data?.contacts || {};

  const ceiling = quota.ceiling;
  const used = quota.used_24h || 0;
  const remaining = quota.remaining;
  const pct = ceiling ? Math.min(100, Math.round((used / ceiling) * 100)) : 0;
  const maxBar = Math.max(...series.map((r) => r.outbound + r.inbound + r.failed), 1);

  return (
    <div className="mt-4 overflow-hidden rounded-card"
         style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>

      {/* quota band */}
      <section className="px-5 py-4" style={{ backgroundColor: T.bg }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
              Can send today
            </p>
            <p className="mt-1 text-4xl font-bold tabular-nums" style={{ color: remaining === null ? T.soft : T.ink }}>
              {remaining === null ? 'n/a' : remaining}
            </p>
            <p className="mt-1 text-[11px]" style={{ color: T.soft }}>
              {quota.known
                ? `${used} used of ${ceiling} unique people in the last ${quota.window_hours}h`
                : 'Meta did not publish a ceiling for this number'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Big label="Quality" value={health.quality_rating || 'unrated'}
                 tone={health.quality_rating === 'RED' ? T.owed
                   : health.quality_rating === 'YELLOW' ? T.warnFg : T.paid} />
            <Big label="Throughput" value={health.throughput || 'n/a'} />
            <Big label="Sending" value={health.can_send || 'n/a'} />
            <Big label="Account" value={health.account_mode || 'n/a'} />
          </div>
        </div>

        {ceiling ? (
          <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ backgroundColor: T.sunk }}>
            <div className="h-full rounded-full"
                 style={{ width: `${pct}%`, backgroundColor: pct > 85 ? T.owed : pct > 60 ? T.gold : T.paid,
                          transition: 'width 700ms cubic-bezier(0.32,0.72,0,1)' }} />
          </div>
        ) : null}

        {quota.note && (
          <p className="mt-2 text-[10px]" style={{ color: T.mute }}>{quota.note}</p>
        )}
        {health.advice && (
          <p className="mt-1 text-[10px]" style={{ color: T.soft }}>{health.advice}</p>
        )}
      </section>

      {/* funnel */}
      <section className="grid grid-cols-2 gap-px sm:grid-cols-5"
               style={{ backgroundColor: T.line, borderTop: `1px solid ${T.line}` }}>
        {[
          ['Sent', funnel.sent, T.soft],
          ['Delivered', funnel.delivered, T.paid],
          ['Read', funnel.read, T.paid],
          ['Failed', funnel.failed, T.owed],
          ['They replied', funnel.inbound, T.gold],
        ].map(([label, value, tone]) => (
          <div key={label} className="px-4 py-3" style={{ backgroundColor: T.surface }}>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>{label}</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums" style={{ color: tone }}>{value || 0}</p>
          </div>
        ))}
      </section>

      {data.response_time && data.response_time.pairs > 0 && (
        <section className="px-5 py-3 text-[11px]" style={{ borderTop: `1px solid ${T.line}`, color: T.soft }}>
          Average first reply <b style={{ color: T.ink }}>{data.response_time.avg_minutes} min</b>
          {' · median '}
          <b style={{ color: T.ink }}>{data.response_time.median_minutes} min</b>
          {' · '}<span style={{ color: T.mute }}>
            {data.response_time.pairs} answered, {data.response_time.unanswered} waiting
          </span>
        </section>
      )}

      {/* daily activity */}
      <section className="px-5 py-4" style={{ borderTop: `1px solid ${T.line}` }}>
        <div className="flex flex-wrap items-center gap-2">
          <TrendingUp size={13} style={{ color: T.gold }} />
          <h3 className="text-sm font-bold" style={{ color: T.ink }}>Last {data.window_days} days</h3>
          <span className="ml-auto flex flex-wrap items-center gap-3 text-[9px]" style={{ color: T.mute }}>
            <span><i className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ backgroundColor: T.wine }} />sent</span>
            <span><i className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ backgroundColor: T.gold }} />received</span>
            <span><i className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ backgroundColor: T.owed }} />failed</span>
          </span>
        </div>
        <div className="mt-3 flex items-end gap-1">
          {series.map((row) => <Bar key={row.date} row={row} max={maxBar} />)}
        </div>
        {series.every((r) => !r.outbound && !r.inbound && !r.failed) && (
          <p className="mt-2 text-[10px]" style={{ color: T.mute }}>
            No traffic in this window yet. Send one message and the bars appear.
          </p>
        )}
      </section>

      {/* per template */}
      <section className="px-5 py-4" style={{ borderTop: `1px solid ${T.line}` }}>
        <h3 className="text-sm font-bold" style={{ color: T.ink }}>By template</h3>
        {templates.length === 0 ? (
          <p className="mt-2 text-[11px]" style={{ color: T.mute }}>
            No campaign sends yet. This fills in after your first campaign.
          </p>
        ) : (
          <table className="mt-2 w-full text-[11px]">
            <thead>
              <tr style={{ color: T.mute }}>
                <th className="pb-1 text-left font-semibold">Template</th>
                <th className="pb-1 text-right font-semibold">Sent</th>
                <th className="pb-1 text-right font-semibold">Failed</th>
                <th className="pb-1 text-right font-semibold">Rate</th>
              </tr>
            </thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.template} style={{ borderTop: `1px solid ${T.line}` }}>
                  <td className="py-1.5 font-mono" style={{ color: T.ink }}>{t.template}</td>
                  <td className="py-1.5 text-right tabular-nums" style={{ color: T.soft }}>{t.sent}</td>
                  <td className="py-1.5 text-right tabular-nums" style={{ color: t.failed ? T.owed : T.soft }}>{t.failed}</td>
                  <td className="py-1.5 text-right tabular-nums" style={{ color: T.paid }}>
                    {t.delivery_rate === null ? 'n/a' : `${t.delivery_rate}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* contacts */}
      <section className="flex flex-wrap gap-x-8 gap-y-2 px-5 py-3"
               style={{ borderTop: `1px solid ${T.line}`, backgroundColor: T.bg }}>
        <span className="text-[10px]" style={{ color: T.soft }}>
          Conversations <b style={{ color: T.ink }}>{contacts.conversations || 0}</b>
        </span>
        <span className="text-[10px]" style={{ color: T.soft }}>
          Asked to stop <b style={{ color: T.ink }}>{contacts.opted_out || 0}</b>
        </span>
        <span className="text-[10px]" style={{ color: T.soft }}>
          Undeliverable <b style={{ color: T.ink }}>{contacts.undeliverable || 0}</b>
        </span>
      </section>
    </div>
  );
}
