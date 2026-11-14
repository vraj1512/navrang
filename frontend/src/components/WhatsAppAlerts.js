/**
 * Needs attention: the one card that says what is waiting right now.
 *
 * wacrm keeps a notifications page; the useful half of it is this list. Four
 * things qualify, and the server already decided each one: a customer whose
 * last message is still unanswered, someone who asked us to stop, a send that
 * failed in the last day, and a 24-hour quota that is nearly spent. This
 * component only has to present them honestly and keep quiet when there is
 * nothing to do.
 *
 * Rows open the matching conversation in the inbox, so the card is a doorway,
 * not another screen to check. It refreshes itself every minute.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  ChevronRight,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  TriangleAlert,
  UserX,
} from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  cream: '#FFF7E8', goldSoft: '#E9D9B4',
};

const REFRESH_MS = 60000;

/** "5 min ago" / "3 h ago" / "2 d ago", and nothing at all for a bad date. */
function ago(when) {
  const then = new Date(when);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

const isDialable = (phone) => /^[0-9]{6,}$/.test(String(phone || ''));

function Row({ title, detail, when, badge, phone, onOpen, tone }) {
  const clickable = isDialable(phone);
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <span className="flex w-full items-center gap-2">
          <span className="truncate text-[11px] font-bold" style={{ color: T.ink }}>{title}</span>
          {badge}
        </span>
        {detail && (
          <span className="w-full truncate text-[10px]" style={{ color: tone || T.mute }} title={detail}>
            {detail}
          </span>
        )}
      </span>
      {when && (
        <span className="shrink-0 text-[10px] tabular-nums" style={{ color: T.mute }}>{when}</span>
      )}
      {clickable && <ChevronRight size={12} className="shrink-0" style={{ color: T.mute }} />}
    </>
  );

  if (!clickable) {
    return (
      <li className="flex items-center gap-2 px-5 py-2.5" style={{ borderTop: `1px solid ${T.line}` }}>
        {body}
      </li>
    );
  }

  return (
    <li style={{ borderTop: `1px solid ${T.line}` }}>
      <button
        type="button"
        onClick={() => onOpen(phone)}
        className="flex w-full items-center gap-2 px-5 py-2.5 text-left"
        title="Open this chat in the inbox"
      >
        {body}
      </button>
    </li>
  );
}

function Section({ icon: Icon, label, count, tone, children }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 px-5 pb-1.5 pt-3">
        <Icon size={12} style={{ color: tone || T.gold }} />
        <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.soft }}>
          {label}
        </h3>
        <span className="text-[10px] tabular-nums" style={{ color: T.mute }}>{count}</span>
      </div>
      <ul>{children}</ul>
    </div>
  );
}

export default function WhatsAppAlerts() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const response = await get('/whatsapp/alerts');
      setData(response.data || response);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not read the attention list'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // A quiet refresh: the card updates in place, it never flashes a spinner
    // over rows somebody is reading.
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const openChat = (phone) => {
    if (!isDialable(phone)) return;
    window.location.href = `/whatsapp?tab=inbox&phone=${phone}`;
  };

  const payload = data || {};
  const needsReply = Array.isArray(payload.needs_reply) ? payload.needs_reply : [];
  const optOuts = Array.isArray(payload.opt_outs) ? payload.opt_outs : [];
  const failed = Array.isArray(payload.failed_24h) ? payload.failed_24h : [];
  const quotaLow = Boolean(payload.quota_low);
  const everythingQuiet = needsReply.length === 0 && optOuts.length === 0
    && failed.length === 0 && !quotaLow;

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Bell size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Needs attention</h2>
        {!loading && !error && (
          <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>
            {needsReply.length + optOuts.length + failed.length}
          </span>
        )}
        <button type="button" onClick={load} title="Refresh now"
                className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                style={{ backgroundColor: T.sunk, color: T.soft }}>
          <RefreshCw size={11} /> Refresh
        </button>
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Checking
        </p>
      ) : error ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{error}</p>
      ) : everythingQuiet ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          Nothing needs attention.
        </p>
      ) : (
        <>
          {quotaLow && (
            <p className="flex items-start gap-2 px-5 py-2.5 text-[11px]"
               style={{ backgroundColor: T.warnBg, color: T.warnFg }}>
              <TriangleAlert size={12} className="mt-0.5 shrink-0" />
              <span>
                Only a few people can still be messaged in the 24-hour window today.
              </span>
            </p>
          )}

          {needsReply.length > 0 && (
            <Section icon={MessageSquare} label="Needs reply" count={needsReply.length}>
              {needsReply.map((row) => (
                <Row
                  key={`reply-${row.phone}`}
                  title={row.name || row.phone}
                  detail={row.name && row.name !== row.phone ? row.phone : ''}
                  when={ago(row.last_at)}
                  phone={row.phone}
                  onOpen={openChat}
                  badge={row.unread > 0 ? (
                    <span className="rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums"
                          style={{ backgroundColor: T.warnBg, color: T.warnFg }}>
                      {row.unread}
                    </span>
                  ) : null}
                />
              ))}
            </Section>
          )}

          {optOuts.length > 0 && (
            <Section icon={UserX} label="Opted out" count={optOuts.length} tone={T.owed}>
              {optOuts.map((row) => (
                <Row
                  key={`optout-${row.phone}`}
                  title={row.name || row.phone}
                  detail={row.reason || 'Asked to stop'}
                  when={ago(row.at)}
                  phone={row.phone}
                  onOpen={openChat}
                  tone={T.owed}
                />
              ))}
            </Section>
          )}

          {failed.length > 0 && (
            <Section icon={Send} label="Failed sends" count={failed.length} tone={T.owed}>
              {failed.map((row, index) => (
                <Row
                  key={`failed-${row.phone}-${row.at}-${index}`}
                  title={isDialable(row.phone) ? row.phone : 'Unknown number'}
                  detail={row.error || 'Send failed'}
                  when={ago(row.at)}
                  phone={row.phone}
                  onOpen={openChat}
                  tone={T.owed}
                />
              ))}
            </Section>
          )}

          <div className="h-2" style={{ backgroundColor: T.bg }} />
        </>
      )}
    </section>
  );
}
