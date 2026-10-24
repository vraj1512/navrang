/**
 * WhatsApp direct lane (Meta Cloud API): status, delivery truth, opt-outs.
 * AiSensy still sends campaigns; this page shows what Meta reports back.
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useEffect, useState, useCallback } from 'react';
import { MessageCircle, CheckCircle2, AlertTriangle, ShieldOff, RefreshCw, Plug } from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import WhatsAppTemplates from '../components/WhatsAppTemplates';
import WhatsAppCampaigns from '../components/WhatsAppCampaigns';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F',
  // #806C5D not DESIGN.md's #8A7565: that one fails WCAG AA at 10px (3.98:1 on
  // cream, needs 4.5). Darkened just enough to pass, still below ink-soft.
  mute: '#806C5D',
  gold: '#B58A3A', wine: '#5C0E1B', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
};

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** Double-bezel: machined outer tray + inner core, per high-end-visual-design. */
function Shell({ children, className = '' }) {
  return (
    <div
      className={`rounded-[1.75rem] p-1.5 transition-all duration-700 ${className}`}
      style={{
        backgroundColor: '#FFFFFF55',
        boxShadow: `inset 0 1px 1px rgba(255,255,255,0.7), 0 1px 2px rgba(31,22,18,0.04)`,
        borderColor: T.line,
        border: `1px solid ${T.line}`,
        transitionTimingFunction: EASE,
      }}
    >
      <div
        className="rounded-[calc(1.75rem-0.375rem)]"
        style={{
          backgroundColor: T.surface,
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.9), 0 1px 3px rgba(31,22,18,0.05)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

const STATUS_STYLE = {
  read:     { bg: '#E4EFE8', fg: '#1F6A3F', label: 'Read' },
  delivered:{ bg: '#E4EFE8', fg: '#1F6A3F', label: 'Delivered' },
  sent:     { bg: '#F6EDDD', fg: '#7A5A18', label: 'Sent' },
  failed:   { bg: '#F6E4E4', fg: '#8A1414', label: 'Failed' },
};

function Chip({ status }) {
  const s = STATUS_STYLE[status] || { bg: T.sunk, fg: T.soft, label: status || 'Unknown' };
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide"
          style={{ backgroundColor: s.bg, color: s.fg }}>
      {s.label}
    </span>
  );
}

export default function WhatsAppMetaPage() {
  const [config, setConfig] = useState(null);
  const [events, setEvents] = useState([]);
  const [optouts, setOptouts] = useState([]);
  const [mm, setMm] = useState(null);
  const [numbers, setNumbers] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, e, o, m, n] = await Promise.all([
        get('/whatsapp/config'),
        get('/whatsapp/events?limit=60'),
        get('/whatsapp/optouts'),
        get('/whatsapp/mm-status'),
        get('/whatsapp/numbers'),
      ]);
      setConfig((c.data || c));
      setEvents((e.data || e).events || []);
      setOptouts((o.data || o).optouts || []);
      setMm((m.data || m));
      setNumbers((n.data || n)?.numbers || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load WhatsApp status'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const delivered = events.filter(e => e.kind === 'status' && (e.status === 'delivered' || e.status === 'read')).length;
  const failed = events.filter(e => e.status === 'failed').length;
  const inbound = events.filter(e => e.kind === 'inbound').length;

  return (
    <AppLayout>
      <div className="min-h-screen" style={{ backgroundColor: T.bg }}>
        <div className="nj-rise mx-auto max-w-5xl px-4 py-8">

          <header className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <span
                className="inline-block rounded-full px-3 py-1 text-[10px] font-medium uppercase"
                style={{ letterSpacing: '0.2em', backgroundColor: T.goldSoft, color: '#4A3610' }}
              >
                Meta direct lane
              </span>
              <h1
                className="mt-2.5 tracking-tight"
                style={{ color: T.ink, fontSize: '2rem', lineHeight: 1.1, fontWeight: 700, letterSpacing: '-0.02em' }}
              >
                WhatsApp
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: T.soft, maxWidth: '46ch' }}>
                AiSensy sends the campaigns. Meta reports back what actually happened.
              </p>
            </div>
            <button onClick={load} disabled={loading}
              className="group inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold active:scale-[0.98] disabled:opacity-50"
              style={{
                borderColor: T.line, color: T.soft, backgroundColor: T.surface,
                transition: `transform 700ms ${EASE}, background-color 700ms ${EASE}`,
              }}>
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </header>

          {/* ── Connection ─────────────────────────────────────────────── */}
          <Shell className="mt-6">
          <section className="p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl"
                    style={{ backgroundColor: config?.configured ? '#E4EFE8' : '#F6EDDD',
                             color: config?.configured ? T.paid : '#7A5A18' }}>
                {config?.configured ? <CheckCircle2 size={17} /> : <Plug size={17} />}
              </span>
              <div>
                <div className="text-sm font-bold" style={{ color: T.ink }}>
                  {config?.configured ? 'Direct Meta lane connected' : 'Direct Meta lane not configured'}
                </div>
                <div className="text-[11px]" style={{ color: T.mute }}>
                  {config?.configured
                    ? `API ${config.api_version} · delivery webhooks live`
                    : 'Paste the four Meta values to switch this on'}
                </div>
              </div>
            </div>

            {!config?.configured && (
              <>
                <div className="mt-4 rounded-xl p-3 text-[11px] leading-relaxed"
                     style={{ backgroundColor: T.bg, color: T.soft }}>
                  Put these in <b style={{ color: T.ink }}>~/navrang/.env</b>, then restart the backend:
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[10px]">{[
                    'META_ACCESS_TOKEN=<system-user token, never expiring>',
                    'META_PHONE_NUMBER_ID=<from App Dashboard → WhatsApp → API Setup>',
                    'META_BUSINESS_ACCOUNT_ID=<WhatsApp Business Account ID>',
                    'META_APP_SECRET=<App Dashboard → Settings → Basic>',
                    'META_WEBHOOK_VERIFY_TOKEN=<any secret you invent>',
                  ].join('\n')}</pre>
                </div>
                <p className="mt-3 text-[11px]" style={{ color: T.mute }}>
                  Do not use the token shown in API Setup. It dies in 24 hours. Generate a
                  system-user token with <b>whatsapp_business_messaging</b> and
                  <b> whatsapp_business_management</b>, expiry <b>Never</b>.
                </p>
              </>
            )}

            {config?.configured && (
              <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
                {[
                  ['Phone ID', config.phone_number_id_set],
                  ['App secret', config.app_secret_set],
                  ['WABA ID', config.business_account_id_set],
                  ['Verify token', config.webhook_verify_token_set],
                ].map(([name, ok]) => (
                  <span key={name} className="rounded-full px-2.5 py-1 font-semibold"
                        style={{ backgroundColor: ok ? '#E4EFE8' : '#F6EDDD',
                                 color: ok ? T.paid : '#7A5A18' }}>
                    {ok ? '✓' : '·'} {name}
                  </span>
                ))}
              </div>
            )}
          </section>
          </Shell>

          {/* ── Delivery totals ───────────────────────────────────────── */}
          <section className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              { n: delivered, label: 'Delivered', icon: CheckCircle2, fg: T.paid },
              { n: failed, label: 'Failed', icon: AlertTriangle, fg: T.owed },
              { n: inbound, label: 'Replied to us', icon: MessageCircle, fg: T.gold },
            ].map(({ n, label, icon: Icon, fg }) => (
              <div key={label} className="rounded-2xl p-4" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
                <div className="flex items-center gap-2" style={{ color: fg }}>
                  <Icon size={15} />
                  <span className="text-[11px] font-bold uppercase tracking-wider">{label}</span>
                </div>
                <div className="mt-1.5 text-3xl font-bold tabular-nums" style={{ color: T.ink }}>{n}</div>
              </div>
            ))}
          </section>

          {/* ── Event feed ────────────────────────────────────────────── */}
          <section className="mt-4 rounded-2xl overflow-hidden" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
            <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
              <h2 className="text-sm font-bold" style={{ color: T.ink }}>Message events</h2>
              <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{events.length}</span>
            </div>

            {loading && events.length === 0 && (
              <div className="px-5 py-8 text-center text-xs" style={{ color: T.mute }}>Loading…</div>
            )}
            {!loading && events.length === 0 && (
              <div className="px-5 py-10 text-center">
                <MessageCircle size={26} className="mx-auto opacity-30" style={{ color: T.gold }} />
                <p className="mt-2 text-sm font-semibold" style={{ color: T.ink }}>No events yet</p>
                <p className="mt-1 text-[11px]" style={{ color: T.mute }}>
                  {config?.configured
                    ? 'Send a message and Meta will report back here.'
                    : 'This fills in once the Meta webhook is connected.'}
                </p>
              </div>
            )}

            {events.length > 0 && (
              <ul className="divide-y" style={{ borderColor: T.line }}>
                {events.map((e, i) => (
                  <li key={`${e.message_id || 'x'}-${i}`} className="flex items-start gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] tabular-nums" style={{ color: T.soft }}>
                          {e.phone || 'No number'}
                        </span>
                        {e.profile_name && (
                          <span className="truncate text-[11px]" style={{ color: T.mute }}>· {e.profile_name}</span>
                        )}
                      </div>
                      {e.text && (
                        <p className="mt-0.5 truncate text-xs italic" style={{ color: T.mute }}>“{e.text}”</p>
                      )}
                      {e.error_code && (
                        <p className="mt-0.5 text-[11px] font-semibold" style={{ color: T.owed }}>
                          {e.error_code} · {e.error_title || 'rejected by Meta'}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-shrink-0 flex-col items-end gap-1">
                      <Chip status={e.status} />
                      <span className="text-[10px] tabular-nums" style={{ color: T.mute }}>
                        {e.received_at ? String(e.received_at).slice(5, 16).replace('T', ' ') : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ── Opt-outs ──────────────────────────────────────────────── */}
          <section className="mt-4 rounded-2xl overflow-hidden" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
            <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
              <ShieldOff size={14} style={{ color: T.owed }} />
              <h2 className="text-sm font-bold" style={{ color: T.ink }}>Asked to stop</h2>
              <span className="ml-auto text-[11px] tabular-nums" style={{ color: T.mute }}>{optouts.length}</span>
            </div>
            {optouts.length === 0 ? (
              <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
                Nobody has opted out. Anyone who replies “stop” appears here and is skipped by every send.
              </p>
            ) : (
              <ul className="divide-y" style={{ borderColor: T.line }}>
                {optouts.map(o => (
                  <li key={o.phone} className="flex items-center gap-3 px-5 py-3">
                    <span className="font-mono text-xs tabular-nums" style={{ color: T.soft }}>{o.phone}</span>
                    <span className="truncate text-[11px]" style={{ color: T.mute }}>“{o.reason}”</span>
                    <span className="ml-auto text-[10px] tabular-nums" style={{ color: T.mute }}>
                      {String(o.opted_out_at || '').slice(0, 10)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ── Marketing Messages migration ──────────────────────────── */}
          {mm && (
            <Shell className="mt-4">
            <section className="p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold" style={{ color: T.ink }}>Marketing Messages migration</h2>
                  <p className="mt-0.5 text-[11px]" style={{ color: T.mute }}>
                    Marketing templates move to the new endpoint by {mm.deadline}. Payment links and reminders are unaffected.
                  </p>
                </div>
                <span className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                      style={{ backgroundColor: mm.mm_enabled ? '#E4EFE8' : '#F6EDDD',
                               color: mm.mm_enabled ? T.paid : '#7A5A18' }}>
                  {mm.mm_enabled ? 'Routing on' : 'Routing off'}
                </span>
              </div>

              {mm.error ? (
                <p className="mt-3 text-[11px]" style={{ color: T.owed }}>{mm.error}</p>
              ) : (
                <ul className="mt-3 space-y-1 text-[11px]" style={{ color: T.soft }}>
                  <li>Terms status: <b style={{ color: T.ink }}>{mm.onboarding || 'not started'}</b></li>
                  <li>Accept at: {mm.accept_terms_url}</li>
                </ul>
              )}

              {mm.templates?.length > 0 && (
                <div className="mt-3 overflow-hidden rounded-xl" style={{ border: `1px solid ${T.line}` }}>
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr style={{ backgroundColor: T.bg, color: T.mute }}>
                        <th className="px-3 py-1.5 text-left font-semibold">Template</th>
                        <th className="px-3 py-1.5 text-left font-semibold">Category</th>
                        <th className="px-3 py-1.5 text-left font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mm.templates.map((t, i) => (
                        <tr key={`${t.name}-${i}`} style={{ borderTop: `1px solid ${T.line}` }}>
                          <td className="px-3 py-1.5 font-mono" style={{ color: T.ink }}>{t.name}</td>
                          <td className="px-3 py-1.5">
                            <span className="rounded px-1.5 py-0.5 font-semibold"
                                  style={{ backgroundColor: (t.correct_category || t.category) === 'MARKETING' ? '#F6EDDD' : '#E4EFE8',
                                           color: (t.correct_category || t.category) === 'MARKETING' ? '#7A5A18' : T.paid }}>
                              {t.correct_category || t.category || 'unknown'}
                            </span>
                          </td>
                          <td className="px-3 py-1.5" style={{ color: T.soft }}>{t.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            </Shell>
          )}

          {/* ── Numbers Meta has told us about ──────────────────────────── */}
          <section className="mt-4 rounded-2xl overflow-hidden" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
            <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
              <MessageCircle size={14} style={{ color: T.gold }} />
              <h2 className="text-sm font-bold" style={{ color: T.ink }}>Numbers we can reach</h2>
              <span className="ml-auto text-[11px] tabular-nums" style={{ color: T.mute }}>{numbers.length}</span>
            </div>
            {numbers.length === 0 ? (
              <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
                Nothing yet. Every number Meta confirms or refuses is listed here after the first message.
              </p>
            ) : (
              <ul className="divide-y" style={{ borderColor: T.line }}>
                {numbers.map(n => (
                  <li key={n.phone} className="flex flex-wrap items-center gap-2 px-5 py-2.5">
                    <span className="font-mono text-xs tabular-nums" style={{ color: T.soft }}>{n.phone}</span>
                    {n.wa_name && <span className="truncate text-[11px]" style={{ color: T.mute }}>{n.wa_name}</span>}
                    <span className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={n.undeliverable
                            ? { backgroundColor: '#F6E4E4', color: '#8A1414' }
                            : n.has_whatsapp
                              ? { backgroundColor: '#E4EFE8', color: '#1F6A3F' }
                              : { backgroundColor: T.sunk, color: T.mute }}>
                      {n.undeliverable ? 'Undeliverable' : n.has_whatsapp ? 'On WhatsApp' : 'Unknown'}
                    </span>
                    <span className="w-[92px] text-right text-[10px] tabular-nums" style={{ color: T.mute }}>
                      {String(n.last_seen_at || '').slice(5, 16).replace('T', ' ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <WhatsAppTemplates />

          <WhatsAppCampaigns />

          <p className="mt-4 text-[11px] leading-relaxed" style={{ color: T.mute }}>
            Templates are now written and approved from here, so AiSensy is only needed for campaigns.
            Those still send through AiSensy and are paced 3 minutes apart, because Meta throttles
            bursts. Delivery feedback lands here for anything sent on the direct lane.
          </p>
        </div>
      </div>
    </AppLayout>
  );
}
