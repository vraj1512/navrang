/**
 * Keyword automations.
 *
 * The screen is deliberately plain because the rules are: a keyword in, one
 * reply out. The guards that matter (opt-out, cooldown, hourly budget) live on
 * the server, and this screen states them so nobody expects a chatbot that can
 * hold a conversation.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Power, Trash2, Zap } from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

const inputStyle = {
  borderRadius: '0.65rem', border: `1px solid ${T.line}`, backgroundColor: T.bg,
  padding: '0.4rem 0.55rem', fontSize: '12px', color: T.ink, outline: 'none',
};

const emptyRule = {
  name: '', keywords: '', reply_text: '', match_type: 'contains',
  priority: 100, active_from: '', active_to: '',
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

  const save = async () => {
    setBusy('save');
    try {
      await post('/whatsapp/automations', {
        ...draft,
        keywords: draft.keywords.split(',').map((k) => k.trim()).filter(Boolean),
        active_from: draft.active_from || null,
        active_to: draft.active_to || null,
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

  return (
    <section className="mt-4 overflow-hidden rounded-2xl"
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
          <textarea style={{ ...inputStyle, minHeight: 60, width: '100%' }} placeholder="Reply text"
                    value={draft.reply_text}
                    onChange={(e) => setDraft({ ...draft, reply_text: e.target.value })} />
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
              ? `${probeResult.rule}: ${probeResult.reply_text}`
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
