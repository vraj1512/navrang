/**
 * Dashboard extras: a compact week-at-a-glance band for the WhatsApp hub.
 *
 * Six tiles carry the numbers an operator checks first, then a short activity
 * list merges the three things that actually happened (auto replies, deal
 * movement, campaign tests). The backend already tolerates empty stores, so
 * this component only has to render zeros honestly and keep the section quiet
 * when nothing happened.
 *
 * Design tokens follow the WhatsApp hub palette. No new dependencies.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  IndianRupee,
  Inbox,
  Loader2,
  Send,
  Timer,
  Trophy,
} from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', wine: '#5C0E1B',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

function trimNumber(value) {
  return String(Math.round(value * 100) / 100);
}

function formatINR(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '₹0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${trimNumber(abs / 10000000)} Cr`;
  if (abs >= 100000) return `${sign}₹${trimNumber(abs / 100000)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

function shortStamp(when) {
  const then = new Date(when);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return then.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const TILE_STYLE = {
  backgroundColor: T.surface,
  padding: '0.65rem 0.8rem',
};

function Tile({ label, value, icon: Icon, tone }) {
  return (
    <div style={TILE_STYLE}>
      <div className="flex items-center gap-1.5">
        <Icon size={12} style={{ color: T.gold }} />
        <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
          {label}
        </p>
      </div>
      <p className="mt-1 text-lg font-bold tabular-nums" style={{ color: tone || T.ink }}>
        {value}
      </p>
    </div>
  );
}

export default function WhatsAppDashboardExtras() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await get('/whatsapp/dashboard/summary');
      setData(response.data || response);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the week summary'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <p className="mt-4 flex items-center justify-center gap-2 rounded-card px-5 py-8 text-[11px]"
         style={{ backgroundColor: T.surface, border: `1px solid ${T.line}`, color: T.mute }}>
        <Loader2 size={12} className="animate-spin" /> Reading the week
      </p>
    );
  }

  if (error) {
    return (
      <p className="mt-4 rounded-card px-5 py-6 text-center text-[11px]"
         style={{ backgroundColor: T.badBg, color: T.owed }}>{error}</p>
    );
  }

  const summary = data || {};
  const activity = Array.isArray(summary.recent_activity) ? summary.recent_activity : [];
  const tiles = [
    { label: 'Sent 7d', value: Number(summary.sent_7d || 0).toLocaleString('en-IN'), icon: Send, tone: T.wine },
    { label: 'Received 7d', value: Number(summary.received_7d || 0).toLocaleString('en-IN'), icon: Inbox, tone: T.ink },
    { label: 'Median first reply', value: `${Number(summary.median_first_reply_minutes_7d || 0)} min`, icon: Timer, tone: T.soft },
    { label: 'Open deals', value: Number(summary.open_deals || 0).toLocaleString('en-IN'), icon: Briefcase, tone: T.ink },
    { label: 'Pipeline', value: formatINR(summary.pipeline_value), icon: IndianRupee, tone: T.paid },
    { label: 'Won last 30d', value: formatINR(summary.won_value_30d), icon: Trophy, tone: T.paid },
  ];

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Activity size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>This week</h2>
        <span className="ml-auto text-[10px]" style={{ color: T.mute }}>WhatsApp</span>
      </div>

      <div className="grid grid-cols-2 gap-px sm:grid-cols-3 lg:grid-cols-6"
           style={{ backgroundColor: T.line }}>
        {tiles.map((tile) => <Tile key={tile.label} {...tile} />)}
      </div>

      <div className="px-5 py-4" style={{ borderTop: `1px solid ${T.line}`, backgroundColor: T.bg }}>
        <h3 className="text-xs font-bold" style={{ color: T.ink }}>Activity</h3>
        {activity.length === 0 ? (
          <p className="mt-2 text-[11px]" style={{ color: T.mute }}>Quiet week</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {activity.map((row, index) => (
              <li key={`${row.when}-${row.what}-${index}`}
                  className="flex items-start justify-between gap-3 text-[11px]">
                <span className="flex min-w-0 items-start gap-2" style={{ color: T.soft }}>
                  <span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: T.gold }} />
                  <span className="truncate" title={row.what}>{row.what}</span>
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: T.mute }}>
                  {shortStamp(row.when)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
