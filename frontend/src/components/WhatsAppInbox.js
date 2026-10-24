/**
 * Chat inbox: what customers wrote, and a reply box that respects Meta's
 * 24-hour customer service window.
 *
 * The window is the whole design constraint. When it is open the composer
 * works; when it has closed the composer is replaced by an explanation and a
 * pointer to templates, because Meta rejects a free reply outside it and the
 * error reads like a bug.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCheck, Loader2, Lock, MessageSquare, Send, StickyNote,
} from 'lucide-react';
import { get, post, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';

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

function shortTime(value) {
  const text = String(value || '');
  if (text.length < 16) return text;
  return `${text.slice(5, 10)} ${text.slice(11, 16)}`;
}

function hoursLeft(window) {
  const mins = window?.minutes_left || 0;
  if (mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

export default function WhatsAppInbox() {
  const [conversations, setConversations] = useState([]);
  const [summary, setSummary] = useState({});
  const [selected, setSelected] = useState(null);
  const [thread, setThread] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('reply');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  const loadList = useCallback(async () => {
    try {
      const r = await get('/whatsapp/inbox?limit=60');
      const d = r.data || r;
      setConversations(d.conversations || []);
      setSummary(d);
      setLoadError('');
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Could not load conversations'));
    } finally {
      setLoading(false);
    }
  }, []);

  const openThread = useCallback(async (phone) => {
    setSelected(phone);
    setThreadLoading(true);
    try {
      const r = await get(`/whatsapp/inbox/${phone}`);
      setThread(r.data || r);
      await post(`/whatsapp/inbox/${phone}/read`, {}).catch(() => null);
      setConversations((prev) => prev.map((c) => (c.phone === phone ? { ...c, unread: 0 } : c)));
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not open the conversation'));
    } finally {
      setThreadLoading(false);
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [thread]);

  const sendDraft = async () => {
    if (!selected || !draft.trim()) return;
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
      await loadList();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not send'));
    } finally {
      setSending(false);
    }
  };

  const toggleStatus = async () => {
    if (!selected || !thread) return;
    const next = thread.status === 'closed' ? 'open' : 'closed';
    try {
      await post(`/whatsapp/inbox/${selected}/status`, { status: next });
      setThread({ ...thread, status: next });
      await loadList();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update'));
    }
  };

  const windowOpen = thread?.can_reply;
  const blockedReason = thread?.window?.reason;
  const left = hoursLeft(thread?.window);

  return (
    <section className="mt-4 overflow-hidden rounded-2xl"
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

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : loadError ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{loadError}</p>
      ) : conversations.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          Nobody has written to this number yet. When a customer replies to a template, they appear here.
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
                    {c.last_text || 'no text'}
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
                  <button type="button" onClick={toggleStatus}
                          className="ml-auto rounded-full px-2 py-0.5 text-[9px] font-semibold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                    {thread.status === 'closed' ? 'Reopen' : 'Close'}
                  </button>
                </div>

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
                    return (
                      <div key={i} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className="max-w-[78%] rounded-xl px-2.5 py-1.5"
                             style={{ backgroundColor: mine ? T.bubbleOut : T.bubbleIn,
                                      border: `1px solid ${T.line}` }}>
                          <p className="whitespace-pre-wrap text-[11px] leading-snug" style={{ color: T.ink }}>
                            {m.text || '(no text)'}
                          </p>
                          <p className="mt-0.5 flex items-center justify-end gap-1 text-[9px]" style={{ color: T.mute }}>
                            {shortTime(m.at).slice(6)}
                            {mine && m.status === 'failed' && (
                              <span style={{ color: T.owed }}>failed</span>
                            )}
                            {mine && m.status === 'sent' && <CheckCheck size={9} style={{ color: T.paid }} />}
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
                      <p className="mt-0.5 text-[10px]" style={{ color: T.mute }}>
                        Use Campaigns above to send an approved template instead.
                      </p>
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
