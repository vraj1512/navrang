/**
 * Keyword automations.
 *
 * The rules are simple: a keyword in, one reply out, plus optional side steps
 * (tag the contact, assign the conversation, call a webhook). The guards that
 * matter (opt-out, cooldown, hourly budget) live on the server, and this screen
 * states them so nobody expects a chatbot that can hold a conversation.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Link2, Loader2, MessageSquare, Plus, Power, Tag, Trash2, UserPlus, X, Zap,
} from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', wine: '#5C0E1B', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

const inputStyle = {
  borderRadius: '0.65rem', border: `1px solid ${T.line}`, backgroundColor: T.bg,
  padding: '0.4rem 0.55rem', fontSize: '12px', color: T.ink, outline: 'none',
};

const ACTION_KINDS = [
  { value: 'reply', label: 'Reply', icon: MessageSquare },
  { value: 'tag_contact', label: 'Add tag', icon: Tag },
  { value: 'assign', label: 'Assign to', icon: UserPlus },
  { value: 'webhook', label: 'Webhook', icon: Link2 },
];

const emptyAction = (type = 'reply') => ({ type, text: '', tag: '', assignee: '', url: '' });

const emptyRule = {
  name: '', keywords: '', reply_text: '', match_type: 'contains',
  priority: 100, active_from: '', active_to: '', actions: [], actionsOn: false,
};

// Client-side hints only. The server is the authority; these just save a round
// trip and tell the owner what is missing before they hit Save.
const actionProblems = (actions) => {
  const problems = actions.map(() => '');
  let replies = 0;
  actions.forEach((a, i) => {
    if (a.type === 'reply') {
      replies += 1;
      if (replies > 1) problems[i] = 'Only one reply per rule.';
      else if (!a.text.trim()) problems[i] = 'Reply text is required.';
      else if (a.text.length > 2000) problems[i] = 'Max 2000 characters.';
    } else if (a.type === 'tag_contact') {
      if (!a.tag.trim()) problems[i] = 'Tag name is required.';
      else if (a.tag.length > 32) problems[i] = 'Max 32 characters.';
    } else if (a.type === 'assign') {
      if (!a.assignee.trim()) problems[i] = 'Pick a staff member.';
    } else if (a.type === 'webhook') {
      if (!a.url.trim()) problems[i] = 'URL is required.';
      else if (!a.url.startsWith('https://')) problems[i] = 'Must start with https://.';
    }
  });
  return problems;
};

const ruleActionList = (rule) => {
  if (rule.actions && rule.actions.length) return rule.actions;
  return rule.reply_text ? [{ type: 'reply', text: rule.reply_text }] : [];
};

const isReplyOnly = (rule) => {
  const steps = ruleActionList(rule);
  return steps.length === 0 || steps.every((a) => a.type === 'reply');
};

export default function WhatsAppAutomations() {
  const [rules, setRules] = useState([]);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyRule);
  const [busy, setBusy] = useState('');
  const [probe, setProbe] = useState('');
  const [probeResult, setProbeResult] = useState(null);
  const [assignees, setAssignees] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await get('/whatsapp/automations');
      const d = r.data || r;
      setRules(d.automations || []);
      setRecent(d.recent || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load automations'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Staff names for the Assign step. A failure here is not worth an error
  // banner: the owner can still type the username by hand.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await get('/whatsapp/inbox/assignees');
        const list = r.data || r || [];
        if (live) setAssignees(Array.isArray(list) ? list : []);
      } catch (err) {
        /* the assign field falls back to a plain text input */
      }
    })();
    return () => { live = false; };
  }, []);

  const setAction = (index, patch) => {
    setDraft((d) => ({
      ...d,
      actions: d.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    }));
  };

  const addAction = (type) => {
    setDraft((d) => ({ ...d, actions: [...d.actions, emptyAction(type)] }));
  };

  const removeAction = (index) => {
    setDraft((d) => ({ ...d, actions: d.actions.filter((_, i) => i !== index) }));
  };

  const startActions = () => {
    const seed = draft.reply_text.trim()
      ? [{ ...emptyAction('reply'), text: draft.reply_text }]
      : [emptyAction('reply')];
    setDraft((d) => ({ ...d, actions: d.actions.length ? d.actions : seed, actionsOn: true }));
  };

  const save = async () => {
    const problems = draft.actionsOn ? actionProblems(draft.actions) : [];
    if (problems.some(Boolean)) {
      toast.error('Fix the action steps before saving');
      return;
    }
    setBusy('save');
    try {
      const replies = draft.actionsOn
        ? draft.actions.filter((a) => a.type === 'reply').map((a) => a.text.trim())
        : [];
      const { actionsOn, ...rest } = draft;
      await post('/whatsapp/automations', {
        ...rest,
        keywords: draft.keywords.split(',').map((k) => k.trim()).filter(Boolean),
        active_from: draft.active_from || null,
        active_to: draft.active_to || null,
        reply_text: draft.actionsOn ? (replies[0] || '') : draft.reply_text,
        actions: draft.actionsOn
          ? draft.actions.map((a) => ({
              type: a.type, text: a.text, tag: a.tag, assignee: a.assignee, url: a.url,
            }))
          : [],
      });
      toast.success('Rule saved');
      setDraft(emptyRule);
      setOpen(false);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the rule'));
    } finally {
      setBusy('');
    }
  };

  const toggle = async (id) => {
    try {
      await post(`/whatsapp/automations/${id}/toggle`, {});
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not toggle'));
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this rule?')) return;
    try {
      await del(`/whatsapp/automations/${id}`);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete'));
    }
  };

  const test = async () => {
    if (!probe.trim()) return;
    setBusy('test');
    try {
      const r = await post('/whatsapp/automations/test', { text: probe });
      setProbeResult(r.data || r);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not test'));
    } finally {
      setBusy('');
    }
  };

  const openWithActions = () => {
    setDraft({ ...emptyRule, actions: [emptyAction('reply')], actionsOn: true });
    setOpen(true);
  };

  const problems = draft.actionsOn ? actionProblems(draft.actions) : [];

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Zap size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Automations</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{rules.length}</span>
        <button type="button" onClick={() => setOpen((v) => !v)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
          <Plus size={12} /> {open ? 'Close' : 'New rule'}
        </button>
      </div>

      <p className="px-5 py-2 text-[10px] leading-relaxed" style={{ backgroundColor: T.bg, color: T.soft }}>
        A keyword in, one reply out. Never answers a message that asks to stop, never messages
        someone who opted out, at most one automatic reply per person every 6 hours, and no more
        than 50 an hour in total.
      </p>

      {open && (
        <div className="space-y-2 px-5 py-4" style={{ backgroundColor: T.bg, borderBottom: `1px solid ${T.line}` }}>
          <div className="grid gap-2 sm:grid-cols-2">
            <input style={inputStyle} placeholder="Rule name, e.g. Gold rate" value={draft.name}
                   onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <input style={inputStyle} placeholder="Keywords, comma separated: rate, ભાવ" value={draft.keywords}
                   onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} />
          </div>

          {!draft.actionsOn ? (
            <>
              <textarea style={{ ...inputStyle, minHeight: 60, width: '100%' }} placeholder="Reply text"
                        value={draft.reply_text}
                        onChange={(e) => setDraft({ ...draft, reply_text: e.target.value })} />
              <button type="button" onClick={startActions}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold"
                      style={{ backgroundColor: T.sunk, color: T.soft }}>
                <Plus size={11} /> Add actions
              </button>
            </>
          ) : (
            <div className="space-y-2 rounded-xl px-3 py-3"
                 style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
                  Action steps
                </span>
                <button type="button"
                        onClick={() => setDraft({ ...draft, actionsOn: false, actions: [] })}
                        className="ml-auto text-[10px] font-bold underline"
                        style={{ color: T.soft }}>
                  Back to a single reply
                </button>
              </div>

              {draft.actions.length === 0 && (
                <p className="text-[10px]" style={{ color: T.mute }}>
                  No steps yet. Add a reply, a tag, an assignee or a webhook.
                </p>
              )}

              {draft.actions.map((action, i) => {
                const kind = ACTION_KINDS.find((k) => k.value === action.type) || ACTION_KINDS[0];
                const Icon = kind.icon;
                return (
                  <div key={i} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold"
                            style={{ backgroundColor: T.sunk, color: T.soft }}>
                        <Icon size={10} /> {i + 1}
                      </span>
                      <select style={inputStyle} value={action.type}
                              onChange={(e) => setAction(i, { ...emptyAction(e.target.value) })}>
                        {ACTION_KINDS.map((k) => (
                          <option key={k.value} value={k.value}>{k.label}</option>
                        ))}
                      </select>
                      <button type="button" onClick={() => removeAction(i)}
                              className="ml-auto rounded p-1" style={{ color: T.mute }} title="Remove step">
                        <X size={11} />
                      </button>
                    </div>

                    {action.type === 'reply' && (
                      <textarea style={{ ...inputStyle, minHeight: 48, width: '100%' }} placeholder="Reply text"
                                value={action.text}
                                onChange={(e) => setAction(i, { text: e.target.value })} />
                    )}
                    {action.type === 'tag_contact' && (
                      <input style={{ ...inputStyle, width: '100%' }} placeholder="Tag, e.g. VIP" maxLength={40}
                             value={action.tag}
                             onChange={(e) => setAction(i, { tag: e.target.value })} />
                    )}
                    {action.type === 'assign' && (
                      <>
                        <input style={{ ...inputStyle, width: '100%' }} placeholder="Staff username"
                               list="wa-automation-assignees" value={action.assignee}
                               onChange={(e) => setAction(i, { assignee: e.target.value })} />
                        {assignees.length > 0 && (
                          <datalist id="wa-automation-assignees">
                            {assignees.map((u) => (
                              <option key={u.username} value={u.username}>{u.full_name || u.username}</option>
                            ))}
                          </datalist>
                        )}
                      </>
                    )}
                    {action.type === 'webhook' && (
                      <input style={{ ...inputStyle, width: '100%' }} placeholder="https://example.com/hook"
                             value={action.url}
                             onChange={(e) => setAction(i, { url: e.target.value })} />
                    )}

                    {problems[i] && (
                      <p className="text-[10px]" style={{ color: T.owed }}>{problems[i]}</p>
                    )}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-1.5">
                {ACTION_KINDS.map((k) => (
                  <button key={k.value} type="button" onClick={() => addAction(k.value)}
                          className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                    + {k.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] leading-relaxed" style={{ color: T.mute }}>
                Steps run top to bottom. At most one reply sends. A webhook fires after the reply,
                with a 5 second timeout, and can never hold the reply up.
              </p>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-4">
            <select style={inputStyle} value={draft.match_type}
                    onChange={(e) => setDraft({ ...draft, match_type: e.target.value })}>
              <option value="contains">Contains</option>
              <option value="exact">Exact match</option>
              <option value="starts_with">Starts with</option>
            </select>
            <input style={inputStyle} placeholder="Priority 1-999" value={draft.priority}
                   onChange={(e) => setDraft({ ...draft, priority: e.target.value })} />
            <input style={inputStyle} placeholder="From 09:00" value={draft.active_from}
                   onChange={(e) => setDraft({ ...draft, active_from: e.target.value })} />
            <input style={inputStyle} placeholder="To 21:00" value={draft.active_to}
                   onChange={(e) => setDraft({ ...draft, active_to: e.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={busy === 'save'}
                    className="rounded-full px-3 py-1.5 text-[11px] font-bold"
                    style={{ backgroundColor: T.wine, color: '#FFF7E8' }}>
              {busy === 'save' ? 'Saving' : 'Save rule'}
            </button>
            <span className="text-[10px]" style={{ color: T.mute }}>
              Leave the hours empty to answer all day.
            </span>
          </div>
        </div>
      )}

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : error ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{error}</p>
      ) : rules.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No rules yet. Nothing is answered automatically until you add one.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5">
              <span className="text-[11px] font-bold" style={{ color: T.ink }}>{r.name}</span>
              <span className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                    style={{ backgroundColor: r.enabled ? T.goodBg : T.sunk,
                             color: r.enabled ? T.paid : T.mute }}>
                {r.enabled ? 'on' : 'off'}
              </span>
              <span className="font-mono text-[10px]" style={{ color: T.soft }}>
                {(r.keywords || []).join(', ')}
              </span>
              <span className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={() => toggle(r.id)}
                        className="rounded p-1" style={{ color: T.soft }} title="Turn on or off">
                  <Power size={12} />
                </button>
                <button type="button" onClick={() => remove(r.id)}
                        className="rounded p-1" style={{ color: T.mute }} title="Delete">
                  <Trash2 size={11} />
                </button>
              </span>
              <span className="w-full truncate text-[10px]" style={{ color: T.mute }}>{r.reply_text}</span>
              {isReplyOnly(r) ? (
                <span className="flex items-center gap-2">
                  <span className="text-[10px]" style={{ color: T.mute }}>Reply only</span>
                  <button type="button" onClick={openWithActions}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                    <Plus size={10} /> Add actions
                  </button>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-1.5">
                  {ruleActionList(r).map((a, i) => (
                    <span key={`${r.id}-step-${i}`}
                          className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                      {a.type === 'reply' ? 'Reply'
                        : a.type === 'tag_contact' ? `Tag ${a.tag || ''}`.trim()
                        : a.type === 'assign' ? `Assign ${a.assignee || ''}`.trim()
                        : 'Webhook'}
                    </span>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="px-5 py-3" style={{ borderTop: `1px solid ${T.line}`, backgroundColor: T.bg }}>
        <div className="flex flex-wrap items-center gap-2">
          <input style={{ ...inputStyle, flex: '1 1 200px' }} value={probe}
                 onChange={(e) => { setProbe(e.target.value); setProbeResult(null); }}
                 placeholder="Try a message, e.g. aaj no bhav" />
          <button type="button" onClick={test} disabled={busy === 'test'}
                  className="rounded-full px-3 py-1.5 text-[10px] font-bold"
                  style={{ backgroundColor: T.sunk, color: T.soft }}>
            {busy === 'test' ? 'Checking' : 'Which rule answers?'}
          </button>
        </div>
        {probeResult && (
          <p className="mt-1.5 text-[10px]" style={{ color: probeResult.matched ? T.paid : T.mute }}>
            {probeResult.matched
              ? `${probeResult.rule}: ${probeResult.reply_text
                  || (probeResult.actions || []).map((a) => a.type).join(', ')} (${(probeResult.actions || []).length} step${(probeResult.actions || []).length === 1 ? '' : 's'})`
              : probeResult.reason}
          </p>
        )}
      </div>

      {recent.length > 0 && (
        <div className="px-5 py-3" style={{ borderTop: `1px solid ${T.line}` }}>
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
            Last automatic replies
          </p>
          <ul className="mt-1.5 space-y-1">
            {recent.slice(0, 8).map((row, i) => (
              <li key={`${row.phone}-${i}`} className="text-[10px]" style={{ color: T.soft }}>
                <span className="font-mono">{row.phone}</span>
                {' '}asked “{(row.inbound_text || '').slice(0, 30)}”, {row.rule_name} replied
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
