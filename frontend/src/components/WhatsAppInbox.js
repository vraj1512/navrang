/**
 * Chat inbox: what customers wrote, and a reply box that respects Meta's
 * 24-hour customer service window.
 *
 * The window is the whole design constraint. When it is open the composer
 * works; when it has closed the composer is replaced by an explanation and a
 * template sender, because Meta rejects a free reply outside it and the
 * error reads like a bug.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCheck, FileDown, Loader2, Lock, MessageSquare, Search, Send, Sparkles, StickyNote,
} from 'lucide-react';
import { get, post, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';
import WhatsAppConversationPanel from './WhatsAppConversationPanel';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', goldSoft: '#E9D9B4', wine: '#5C0E1B',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  bubbleIn: '#FFFFFF', bubbleOut: '#E4EFE8',
};

const inputStyle = {
  borderRadius: '0.65rem', border: `1px solid ${T.line}`, backgroundColor: T.surface,
  padding: '0.45rem 0.6rem', fontSize: '12px', color: T.ink, outline: 'none',
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'repliable', label: 'Repliable' },
];

const POLL_MS = 15000;

function shortTime(value) {
  const text = String(value || '');
  if (text.length < 16) return text;
  return `${text.slice(5, 10)} ${text.slice(11, 16)}`;
}

// Mirrors whatsapp_inbox_service.MEDIA_LABELS: the two legacy anchors in the
// database are a reaction and an image, and "(no text)" described neither.
const MEDIA_LABELS = {
  image: 'Photo', video: 'Video', audio: 'Voice note', sticker: 'Sticker',
  document: 'Document', location: 'Location', contact: 'Contact card',
  reaction: 'Reaction',
};

function messageLabel(messageType) {
  return MEDIA_LABELS[messageType] || 'Message without text';
}

function hoursLeft(window) {
  const mins = window?.minutes_left || 0;
  if (mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

function dateOnly(value) {
  const text = String(value || '');
  if (text.length < 10) return text;
  return text.slice(0, 10);
}

function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-IN');
}

function detailOf(err, fallback) {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  return getApiErrorMessage(err, fallback);
}

function tickFor(status) {
  if (status === 'read') return { color: T.gold, label: 'read' };
  if (status === 'delivered') return { color: T.paid, label: 'delivered' };
  if (status === 'sent') return { color: T.mute, label: 'sent' };
  return null;
}

export default function WhatsAppInbox() {
  const [conversations, setConversations] = useState([]);
  const [summary, setSummary] = useState({});
  const [selected, setSelected] = useState(null);
  const [thread, setThread] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [threadLoading, setThreadLoading] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('reply');
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [filter, setFilter] = useState('all');
  const [context, setContext] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [template, setTemplate] = useState(null);
  const [templateParams, setTemplateParams] = useState([]);
  const [templateSending, setTemplateSending] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const bottomRef = useRef(null);
  const selectedRef = useRef(null);
  const sendingRef = useRef(false);
  const scrollKeyRef = useRef('');

  const loadList = useCallback(async (opts = {}) => {
    const silent = opts.silent === true;
    try {
      const params = new URLSearchParams();
      params.set('limit', '60');
      if (qDebounced.trim()) params.set('q', qDebounced.trim());
      params.set('filter', filter);
      const r = await get(`/whatsapp/inbox?${params.toString()}`);
      const d = r.data || r;
      setConversations(d.conversations || []);
      setSummary(d);
      setLoadError('');
    } catch (err) {
      if (!silent) setLoadError(getApiErrorMessage(err, 'Could not load conversations'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [qDebounced, filter]);

  const openThread = useCallback(async (phone) => {
    selectedRef.current = phone;
    setSelected(phone);
    setThreadLoading(true);
    try {
      const r = await get(`/whatsapp/inbox/${phone}`);
      if (selectedRef.current === phone) setThread(r.data || r);
      await post(`/whatsapp/inbox/${phone}/read`, {}).catch(() => null);
      setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, unread: 0 } : c)));
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not open the conversation'));
    } finally {
      setThreadLoading(false);
    }
  }, []);

  // Deep link from Contacts: /whatsapp?tab=inbox&phone=9429159819
  useEffect(() => {
    const phone = new URLSearchParams(window.location.search).get('phone');
    if (phone) openThread(phone);
  }, [openThread]);

  // Debounce the search box by 350ms before it reaches the query string.
  useEffect(() => {
    const id = setTimeout(() => setQDebounced(q), 350);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => { loadList(); }, [loadList]);


  useEffect(() => { selectedRef.current = selected; }, [selected]);

  // Scroll to the newest message only when the thread or its tail actually
  // changed, so a background refresh does not yank the user's scroll position.
  useEffect(() => {
    const messages = thread?.messages || [];
    const last = messages[messages.length - 1];
    const key = `${thread?.phone || ''}|${messages.length}|${last?.at || ''}|${last?.text || ''}|${last?.status || ''}`;
    if (scrollKeyRef.current === key) return;
    scrollKeyRef.current = key;
    if (bottomRef.current) bottomRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [thread]);

  // Customer context: best effort, never blocks the thread and hides on failure.
  useEffect(() => {
    if (!selected) { setContext(null); return undefined; }
    let alive = true;
    setContext(null);
    get(`/whatsapp/inbox/${selected}/context`)
      .then((r) => { if (alive) setContext(r.data || r); })
      .catch(() => { if (alive) setContext(null); });
    return () => { alive = false; };
  }, [selected]);

  // Poll the list and the open thread every 15s, paused when the tab is hidden
  // or while a send is in flight. Cleared on unmount.
  useEffect(() => {
    const id = setInterval(async () => {
      if (document.hidden) return;
      if (sendingRef.current) return;
      await loadList({ silent: true });
      const phone = selectedRef.current;
      if (!phone) return;
      try {
        const r = await get(`/whatsapp/inbox/${phone}`);
        if (selectedRef.current === phone && !sendingRef.current) setThread(r.data || r);
      } catch {
        // A failed background refresh keeps the last good thread on screen.
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [loadList]);

  // Reset the template form whenever the open conversation changes.
  useEffect(() => {
    setShowTemplates(false);
    setTemplate(null);
    setTemplateParams([]);
    setTemplateError('');
  }, [selected]);

  const loadTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    try {
      const r = await get('/whatsapp/templates');
      const d = r.data || r;
      const list = Array.isArray(d) ? d : (d.templates || []);
      setTemplates(list.filter((t) => t && t.approved === true));
    } catch (err) {
      setTemplates([]);
      toast.error(getApiErrorMessage(err, 'Could not load templates'));
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  const toggleTemplates = () => {
    setTemplateError('');
    setShowTemplates((open) => {
      const next = !open;
      if (next && templates.length === 0) loadTemplates();
      return next;
    });
  };

  const pickTemplate = (name) => {
    const found = templates.find((t) => t.name === name) || null;
    setTemplate(found);
    setTemplateError('');
    const count = found ? Number(found.variable_count) || 0 : 0;
    setTemplateParams((prev) => Array.from({ length: count }, (_, i) => prev[i] || ''));
  };

  const setParamAt = (index, value) => {
    setTemplateParams((prev) => {
      const next = prev.slice();
      next[index] = value;
      return next;
    });
  };

  const sendTemplate = async () => {
    if (!selected || !template) return;
    sendingRef.current = true;
    setTemplateSending(true);
    setTemplateError('');
    try {
      await post(`/whatsapp/inbox/${selected}/template`, {
        template_name: template.name,
        language: template.language,
        parameters: templateParams.map((p) => p || ''),
      });
      toast.success('Template sent');
      setShowTemplates(false);
      setTemplate(null);
      setTemplateParams([]);
      await openThread(selected);
      await loadList({ silent: true });
    } catch (err) {
      const message = detailOf(err, 'Could not send the template');
      setTemplateError(message);
      toast.error(message);
    } finally {
      sendingRef.current = false;
      setTemplateSending(false);
    }
  };

  // wacrm-style one-click AI draft: fills the composer, a human still sends.
  const aiDraft = async () => {
    if (!selected) return;
    setDrafting(true);
    try {
      const r = await post(`/whatsapp/inbox/${selected}/draft-reply`, {});
      const d = r.data || r;
      if (d.draft) {
        setDraft(d.draft);
        setMode('reply');
        toast.success('Draft ready. Edit it, then send.');
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'AI draft failed'));
    } finally {
      setDrafting(false);
    }
  };

  const sendDraft = async () => {
    if (!selected || !draft.trim()) return;
    sendingRef.current = true;
    setSending(true);
    try {
      if (mode === 'note') {
        await post(`/whatsapp/inbox/${selected}/note`, { text: draft.trim() });
        toast.success('Note saved. The customer never sees it.');
      } else {
        await post(`/whatsapp/inbox/${selected}/reply`, { text: draft.trim() });
        toast.success('Sent');
      }
      setDraft('');
      await openThread(selected);
      await loadList({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not send'));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const toggleStatus = async () => {
    if (!selected || !thread) return;
    const next = thread.status === 'closed' ? 'open' : 'closed';
    try {
      await post(`/whatsapp/inbox/${selected}/status`, { status: next });
      setThread({ ...thread, status: next });
      await loadList({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update'));
    }
  };

  const windowOpen = thread?.can_reply;
  const blockedReason = thread?.window?.reason;
  const left = hoursLeft(thread?.window);
  const varCount = template ? Number(template.variable_count) || 0 : 0;
  // The context endpoint nests the customer under `customer`; unwrap either shape.
  const ctxRaw = context && typeof context === 'object' ? (context.customer || context) : null;
  const ctx = ctxRaw && (ctxRaw.name || ctxRaw.city || ctxRaw.invoice_count
    || ctxRaw.total_spend || ctxRaw.last_invoice_at) ? ctxRaw : null;
  const ctxName = ctx ? (ctx.name || ctx.wa_name || '') : '';

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <MessageSquare size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Inbox</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>
          {conversations.length}
        </span>
        {summary.unread_total > 0 && (
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
            {summary.unread_total} unread
          </span>
        )}
        <span className="ml-auto text-[10px]" style={{ color: T.mute }}>
          {summary.replyable || 0} can still be answered
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-5 py-2" style={{ borderBottom: `1px solid ${T.line}` }}>
        <div className="relative min-w-[150px] flex-1">
          <Search size={11} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2"
                  style={{ color: T.mute }} />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, phone or text"
            aria-label="Search conversations"
            style={{ ...inputStyle, width: '100%', paddingLeft: '1.6rem' }}
          />
        </div>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className="rounded-full px-2 py-0.5 text-[9px] font-bold"
            style={{ backgroundColor: filter === f.key ? T.wine : T.sunk,
                     color: filter === f.key ? '#FFF7E8' : T.soft }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : loadError ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{loadError}</p>
      ) : conversations.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          {q.trim() || filter !== 'all'
            ? 'No conversations match this search.'
            : 'Nobody has written to this number yet. When a customer replies to a template, they appear here.'}
        </p>
      ) : (
        <div className="grid md:grid-cols-[260px_1fr]">
          {/* conversation list */}
          <ul className="max-h-[420px] divide-y overflow-y-auto md:border-r"
              style={{ borderColor: T.line }}>
            {conversations.map((c) => (
              <li key={c.phone}>
                <button
                  type="button"
                  onClick={() => openThread(c.phone)}
                  className="w-full px-4 py-2.5 text-left"
                  style={{ backgroundColor: selected === c.phone ? T.bg : 'transparent' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[11px] font-bold" style={{ color: T.ink }}>
                      {c.wa_name || c.phone}
                    </span>
                    {c.unread > 0 && (
                      <span className="rounded-full px-1.5 text-[9px] font-bold"
                            style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
                        {c.unread}
                      </span>
                    )}
                    <span className="ml-auto text-[9px] tabular-nums" style={{ color: T.mute }}>
                      {shortTime(c.last_at).slice(6)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10px]" style={{ color: T.mute }}>
                    {c.last_text || 'Message without text'}
                  </p>
                  <p className="mt-0.5 text-[9px] font-semibold"
                     style={{ color: c.can_reply ? T.paid : T.mute }}>
                    {c.can_reply ? `repliable ${hoursLeft(c.window) || ''}` : 'window closed'}
                  </p>
                </button>
              </li>
            ))}
          </ul>

          {/* thread */}
          <div className="flex min-h-[300px] flex-col">
            {!selected ? (
              <p className="flex flex-1 items-center justify-center px-5 py-10 text-center text-[11px]"
                 style={{ color: T.mute }}>
                Pick a conversation on the left.
              </p>
            ) : threadLoading ? (
              <p className="flex flex-1 items-center justify-center gap-2 text-[11px]" style={{ color: T.mute }}>
                <Loader2 size={12} className="animate-spin" /> Opening
              </p>
            ) : thread ? (
              <>
                <div className="flex flex-wrap items-center gap-2 px-4 py-2"
                     style={{ borderBottom: `1px solid ${T.line}` }}>
                  <span className="text-[11px] font-bold" style={{ color: T.ink }}>
                    {thread.wa_name || thread.phone}
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: T.mute }}>{thread.phone}</span>
                  {thread.opted_out && (
                    <span className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                          style={{ backgroundColor: T.badBg, color: T.owed }}>
                      opted out
                    </span>
                  )}
                  <button type="button" onClick={() => setPanelOpen((v) => !v)}
                          className="ml-auto rounded-full px-2 py-0.5 text-[9px] font-semibold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                    {panelOpen ? 'Hide details' : 'Assign / notes'}
                  </button>
                  <button type="button" onClick={toggleStatus}
                          className="rounded-full px-2 py-0.5 text-[9px] font-semibold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                    {thread.status === 'closed' ? 'Reopen' : 'Close'}
                  </button>
                </div>

                {panelOpen && (
                  <WhatsAppConversationPanel phone={selected} onClose={() => setPanelOpen(false)} />
                )}

                {/* customer context, hidden when the lookup fails or is empty */}
                {ctx && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5"
                       style={{ backgroundColor: T.sunk, borderBottom: `1px solid ${T.line}` }}>
                    <span className="text-[10px] font-bold" style={{ color: T.ink }}>
                      {ctxName || thread.phone}
                    </span>
                    {ctx.city && (
                      <span className="text-[10px]" style={{ color: T.soft }}>{ctx.city}</span>
                    )}
                    <span className="text-[10px]" style={{ color: T.soft }}>
                      {ctx.invoice_count || 0} invoices
                    </span>
                    {Number.isFinite(Number(ctx.total_spend)) && (
                      <span className="text-[10px] font-semibold tabular-nums" style={{ color: T.paid }}>
                        {inr(ctx.total_spend)}
                      </span>
                    )}
                    {ctx.last_invoice_at && (
                      <span className="ml-auto text-[10px] tabular-nums" style={{ color: T.mute }}>
                        Last invoice {dateOnly(ctx.last_invoice_at)}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex-1 space-y-1.5 overflow-y-auto px-4 py-3"
                     style={{ backgroundColor: T.bg, maxHeight: '300px' }}>
                  {(thread.messages || []).map((m, i) => {
                    if (m.kind === 'note') {
                      return (
                        <div key={i} className="mx-auto max-w-[85%] rounded-lg px-2.5 py-1.5 text-[10px]"
                             style={{ backgroundColor: T.warnBg, color: T.warnFg }}>
                          <StickyNote size={9} className="mr-1 inline" />
                          {m.text}
                          {m.staff ? <span style={{ opacity: 0.7 }}> · {m.staff}</span> : null}
                        </div>
                      );
                    }
                    const mine = m.direction === 'out';
                    const tick = mine ? tickFor(m.status) : null;
                    const mediaKind = m.direction === 'in' ? m.message_type : null;
                    const hasMedia = ['image', 'sticker', 'video', 'audio', 'document'].includes(mediaKind);
                    const mediaSrc = hasMedia && m.message_id
                      ? (m.media_url || `/api/whatsapp/inbox/media/${encodeURIComponent(m.message_id)}`)
                      : '';
                    const downloadHref = hasMedia && m.message_id
                      ? `/api/whatsapp/inbox/media/${encodeURIComponent(m.message_id)}?download=1`
                      : '';
                    return (
                      <div key={i} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className="max-w-[78%] rounded-xl px-2.5 py-1.5"
                             style={{ backgroundColor: mine ? T.bubbleOut : T.bubbleIn,
                                      border: `1px solid ${T.line}` }}>
                          {hasMedia && mediaSrc && (mediaKind === 'image' || mediaKind === 'sticker') && (
                            <a href={downloadHref} target="_blank" rel="noreferrer" className="mb-1 block">
                              <img
                                src={mediaSrc}
                                alt="Photo from customer"
                                loading="lazy"
                                className="max-h-[220px] max-w-[240px] rounded-lg object-cover"
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              />
                            </a>
                          )}
                          {hasMedia && mediaSrc && mediaKind === 'video' && (
                            <video src={mediaSrc} controls className="mb-1 max-h-[220px] max-w-[240px] rounded-lg" />
                          )}
                          {hasMedia && mediaSrc && mediaKind === 'audio' && (
                            <audio src={mediaSrc} controls className="mb-1 w-[220px]" />
                          )}
                          {hasMedia && mediaSrc && mediaKind === 'document' && (
                            <a href={downloadHref} target="_blank" rel="noreferrer"
                               className="mb-1 inline-flex items-center gap-1 text-[10px] font-bold"
                               style={{ color: T.gold }}>
                              <FileDown size={11} /> Open document
                            </a>
                          )}
                          {hasMedia && mediaSrc && m.message_id && (
                            <a href={downloadHref} target="_blank" rel="noreferrer"
                               className="mb-1 flex items-center gap-1 text-[9px] font-semibold"
                               style={{ color: T.mute }}>
                              <FileDown size={9} /> Download
                            </a>
                          )}
                          {hasMedia && !mediaSrc && (
                            <p className="mb-1 text-[10px] italic" style={{ color: T.mute }}>
                              {messageLabel(mediaKind)} (not saved)
                            </p>
                          )}
                          {m.text ? (
                            <p className="whitespace-pre-wrap text-[11px] leading-snug" style={{ color: T.ink }}>
                              {m.text}
                            </p>
                          ) : (
                            <p className="text-[11px] italic leading-snug" style={{ color: T.mute }}>
                              {m.direction === 'in' ? messageLabel(m.message_type) : '(no text)'}
                            </p>
                          )}
                          <p className="mt-0.5 flex items-center justify-end gap-1 text-[9px]" style={{ color: T.mute }}>
                            {shortTime(m.at).slice(6)}
                            {mine && m.status === 'failed' && (
                              <span style={{ color: T.owed }}>failed</span>
                            )}
                            {tick && (
                              <CheckCheck size={9} style={{ color: tick.color }}
                                          aria-label={tick.label} title={tick.label} />
                            )}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>

                {/* composer or the reason there is none */}
                <div className="px-4 py-3" style={{ borderTop: `1px solid ${T.line}` }}>
                  {!windowOpen ? (
                    <div className="rounded-lg px-3 py-2" style={{ backgroundColor: T.warnBg }}>
                      <p className="flex items-center gap-1 text-[10px] font-bold" style={{ color: T.warnFg }}>
                        <Lock size={10} /> Free reply closed
                      </p>
                      <p className="mt-0.5 text-[10px]" style={{ color: T.soft }}>{blockedReason}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <button type="button" onClick={toggleTemplates}
                                className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
                          Send template
                        </button>
                        <span className="text-[10px]" style={{ color: T.mute }}>
                          An approved template reopens the conversation.
                        </span>
                      </div>

                      {showTemplates && (
                        <form
                          className="mt-2 space-y-1.5"
                          onSubmit={(e) => { e.preventDefault(); sendTemplate(); }}
                        >
                          {templatesLoading ? (
                            <p className="flex items-center gap-1 text-[10px]" style={{ color: T.mute }}>
                              <Loader2 size={10} className="animate-spin" /> Loading templates
                            </p>
                          ) : templates.length === 0 ? (
                            <p className="text-[10px]" style={{ color: T.mute }}>
                              No approved templates available.
                            </p>
                          ) : (
                            <>
                              <select
                                value={template?.name || ''}
                                onChange={(e) => pickTemplate(e.target.value)}
                                aria-label="Approved template"
                                style={{ ...inputStyle, width: '100%' }}
                              >
                                <option value="">Choose a template</option>
                                {templates.map((t) => (
                                  <option key={t.name} value={t.name}>{t.name}</option>
                                ))}
                              </select>
                              {Array.from({ length: varCount }).map((_, i) => (
                                <input
                                  key={i}
                                  type="text"
                                  value={templateParams[i] || ''}
                                  onChange={(e) => setParamAt(i, e.target.value)}
                                  placeholder={`Variable ${i + 1}`}
                                  aria-label={`Variable ${i + 1}`}
                                  style={{ ...inputStyle, width: '100%' }}
                                />
                              ))}
                              <button
                                type="submit"
                                disabled={!template || templateSending}
                                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[10px] font-bold disabled:opacity-40"
                                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}
                              >
                                {templateSending ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
                                Send
                              </button>
                            </>
                          )}
                          {templateError && (
                            <p className="text-[10px]" style={{ color: T.owed }}>{templateError}</p>
                          )}
                        </form>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setMode('reply')}
                                className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                                style={{ backgroundColor: mode === 'reply' ? T.wine : T.sunk,
                                         color: mode === 'reply' ? '#FFF7E8' : T.soft }}>
                          Reply
                        </button>
                        <button type="button" onClick={() => setMode('note')}
                                className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                                style={{ backgroundColor: mode === 'note' ? T.warnFg : T.sunk,
                                         color: mode === 'note' ? '#FFF7E8' : T.soft }}>
                          Internal note
                        </button>
                        <span className="text-[9px]" style={{ color: T.mute }}>
                          {left ? `Reply window ${left}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={aiDraft}
                          disabled={drafting || mode === 'note'}
                          className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold disabled:opacity-40"
                          style={{ backgroundColor: T.sunk, color: T.soft }}
                          title="Draft a reply with AI; you edit and send it"
                        >
                          {drafting ? <Loader2 size={9} className="animate-spin" /> : <Sparkles size={9} />}
                          AI draft
                        </button>
                      </div>
                      <div className="flex items-end gap-2">
                        <textarea
                          style={{ ...inputStyle, flex: 1, minHeight: '38px', maxHeight: '120px', resize: 'vertical' }}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder={mode === 'note' ? 'Note for staff only' : 'Type a reply'}
                        />
                        <button type="button" onClick={sendDraft} disabled={sending || !draft.trim()}
                                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[10px] font-bold disabled:opacity-40"
                                style={{ backgroundColor: mode === 'note' ? T.warnFg : T.wine, color: '#FFF7E8' }}>
                          {sending ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
                          {mode === 'note' ? 'Save' : 'Send'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
