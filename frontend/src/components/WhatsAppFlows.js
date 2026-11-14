/**
 * Guided menu flows.
 *
 * The screen is the shape of the thing it builds: a trigger in, a menu out, a
 * short list of things the customer can pick. The guards that keep a menu from
 * trapping someone (opt-out, the 15 minute expiry, the shared cooldown, the
 * hourly budget) live on the server, and the preview below never sends anything.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Power, Trash2, Workflow } from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';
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

const ACTION_LABEL = {
  trigger: 'Menu sent',
  option: 'Option reply',
  fallback: 'Fallback reply',
  none: 'Nothing fires',
};

const MAX_OPTIONS = 8;
const MIN_OPTIONS = 2;

const blankOption = () => ({ label: '', keywords: '', reply_text: '' });

const emptyFlow = () => ({
  name: '', trigger_keywords: '', menu_text: '',
  options: [blankOption(), blankOption()],
  fallback_reply: '', hours_from: '', hours_to: '', priority: 100,
});

export default function WhatsAppFlows() {
  const [flows, setFlows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyFlow);
  const [busy, setBusy] = useState('');
  const [probe, setProbe] = useState('');
  const [probeResult, setProbeResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await get('/whatsapp/flows');
      const d = r.data || r;
      setFlows(d.flows || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load flows'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const setOption = (index, field, value) => {
    setDraft((d) => ({
      ...d,
      options: d.options.map((o, i) => (i === index ? { ...o, [field]: value } : o)),
    }));
  };

  const addOption = () => {
    setDraft((d) => (d.options.length >= MAX_OPTIONS
      ? d
      : { ...d, options: [...d.options, blankOption()] }));
  };

  const dropOption = (index) => {
    setDraft((d) => (d.options.length <= MIN_OPTIONS
      ? d
      : { ...d, options: d.options.filter((_, i) => i !== index) }));
  };

  const save = async () => {
    setBusy('save');
    try {
      const payload = {
        name: draft.name,
        trigger_keywords: draft.trigger_keywords.split(',').map((k) => k.trim()).filter(Boolean),
        menu_text: draft.menu_text,
        options: draft.options
          .filter((o) => o.label.trim() || o.reply_text.trim())
          .map((o) => ({
            label: o.label.trim(),
            keywords: o.keywords.split(',').map((k) => k.trim()).filter(Boolean),
            reply_text: o.reply_text.trim(),
          })),
        fallback_reply: draft.fallback_reply,
        hours_from: draft.hours_from || null,
        hours_to: draft.hours_to || null,
        priority: draft.priority,
      };
      await post('/whatsapp/flows', payload);
      toast.success('Flow saved');
      setDraft(emptyFlow());
      setOpen(false);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save the flow'));
    } finally {
      setBusy('');
    }
  };

  const toggle = async (id) => {
    try {
      await post(`/whatsapp/flows/${id}/toggle`, {});
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not toggle'));
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this flow?')) return;
    try {
      await del(`/whatsapp/flows/${id}`);
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete'));
    }
  };

  const test = async () => {
    if (!probe.trim()) return;
    setBusy('test');
    try {
      const r = await post('/whatsapp/flows/test', { text: probe });
      setProbeResult(r.data || r);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not test'));
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <Workflow size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Chatbot flows</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{flows.length}</span>
        <button type="button" onClick={() => setOpen((v) => !v)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                style={{ backgroundColor: T.ink, color: T.cream }}>
          <Plus size={12} /> {open ? 'Close' : 'New flow'}
        </button>
      </div>

      <p className="px-5 py-2 text-[10px] leading-relaxed" style={{ backgroundColor: T.bg, color: T.soft }}>
        A trigger keyword opens a menu, the customer picks an option, and the menu closes after
        15 minutes. A flow never answers a message that asks to stop, never messages someone who
        opted out, and shares the same cooldown and hourly budget as plain automations.
      </p>

      {open && (
        <div className="space-y-2 px-5 py-4" style={{ backgroundColor: T.bg, borderBottom: `1px solid ${T.line}` }}>
          <div className="grid gap-2 sm:grid-cols-2">
            <input style={inputStyle} placeholder="Flow name, e.g. Main menu" value={draft.name}
                   onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <input style={inputStyle} placeholder="Trigger keywords: menu, મેનૂ, help" value={draft.trigger_keywords}
                   onChange={(e) => setDraft({ ...draft, trigger_keywords: e.target.value })} />
          </div>
          <textarea style={{ ...inputStyle, minHeight: 56, width: '100%' }} placeholder="Menu text the customer receives"
                    value={draft.menu_text}
                    onChange={(e) => setDraft({ ...draft, menu_text: e.target.value })} />

          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
              Options ({draft.options.length} of {MAX_OPTIONS})
            </p>
            {draft.options.map((o, i) => (
              <div key={`opt-${i}`} className="grid gap-1.5 sm:grid-cols-[1fr_1fr_2fr_auto]">
                <input style={inputStyle} placeholder="Label, e.g. 1" value={o.label}
                       onChange={(e) => setOption(i, 'label', e.target.value)} />
                <input style={inputStyle} placeholder="Keywords: rate, ભાવ" value={o.keywords}
                       onChange={(e) => setOption(i, 'keywords', e.target.value)} />
                <input style={inputStyle} placeholder="Reply text" value={o.reply_text}
                       onChange={(e) => setOption(i, 'reply_text', e.target.value)} />
                <button type="button" onClick={() => dropOption(i)}
                        disabled={draft.options.length <= MIN_OPTIONS}
                        className="rounded p-1" style={{ color: T.mute }} title="Remove this option">
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
            <button type="button" onClick={addOption} disabled={draft.options.length >= MAX_OPTIONS}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                    style={{ backgroundColor: T.sunk, color: T.soft }}>
              <Plus size={10} /> Add option
            </button>
          </div>

          <textarea style={{ ...inputStyle, minHeight: 44, width: '100%' }}
                    placeholder="Fallback reply when a mid-flow reply matches no option"
                    value={draft.fallback_reply}
                    onChange={(e) => setDraft({ ...draft, fallback_reply: e.target.value })} />

          <div className="grid gap-2 sm:grid-cols-3">
            <input style={inputStyle} placeholder="From 09:00" value={draft.hours_from}
                   onChange={(e) => setDraft({ ...draft, hours_from: e.target.value })} />
            <input style={inputStyle} placeholder="To 21:00" value={draft.hours_to}
                   onChange={(e) => setDraft({ ...draft, hours_to: e.target.value })} />
            <input style={inputStyle} placeholder="Priority 1-999" value={draft.priority}
                   onChange={(e) => setDraft({ ...draft, priority: e.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={busy === 'save'}
                    className="rounded-full px-3 py-1.5 text-[11px] font-bold"
                    style={{ backgroundColor: T.ink, color: T.cream }}>
              {busy === 'save' ? 'Saving' : 'Save flow'}
            </button>
            <span className="text-[10px]" style={{ color: T.mute }}>
              Between {MIN_OPTIONS} and {MAX_OPTIONS} options. Leave the hours empty to answer all day.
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
      ) : flows.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No flows yet. Nothing opens a menu until you add one.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {flows.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5">
              <span className="text-[11px] font-bold" style={{ color: T.ink }}>{f.name}</span>
              <span className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                    style={{ backgroundColor: f.enabled ? T.goodBg : T.sunk,
                             color: f.enabled ? T.paid : T.mute }}>
                {f.enabled ? 'on' : 'off'}
              </span>
              <span className="font-mono text-[10px]" style={{ color: T.soft }}>
                {(f.trigger_keywords || []).join(', ')}
              </span>
              <span className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                    style={{ backgroundColor: T.warnBg, color: T.warnFg }}>
                {(f.options || []).length} options
              </span>
              <span className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={() => toggle(f.id)}
                        className="rounded p-1" style={{ color: T.soft }} title="Turn on or off">
                  <Power size={12} />
                </button>
                <button type="button" onClick={() => remove(f.id)}
                        className="rounded p-1" style={{ color: T.mute }} title="Delete">
                  <Trash2 size={11} />
                </button>
              </span>
              <span className="w-full truncate text-[10px]" style={{ color: T.mute }}>{f.menu_text}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="px-5 py-3" style={{ borderTop: `1px solid ${T.line}`, backgroundColor: T.bg }}>
        <div className="flex flex-wrap items-center gap-2">
          <input style={{ ...inputStyle, flex: '1 1 200px' }} value={probe}
                 onChange={(e) => { setProbe(e.target.value); setProbeResult(null); }}
                 placeholder="Try a message, e.g. menu or 2. Sends nothing." />
          <button type="button" onClick={test} disabled={busy === 'test'}
                  className="rounded-full px-3 py-1.5 text-[10px] font-bold"
                  style={{ backgroundColor: T.goldSoft, color: T.warnFg }}>
            {busy === 'test' ? 'Checking' : 'Which flow answers?'}
          </button>
        </div>
        {probeResult && (
          <p className="mt-1.5 text-[10px]"
             style={{ color: probeResult.handled ? T.paid : T.mute }}>
            {probeResult.handled
              ? `${ACTION_LABEL[probeResult.action] || probeResult.action} from ${probeResult.flow}: ${probeResult.reply_text}`
              : `${ACTION_LABEL.none} for this message.`}
          </p>
        )}
      </div>
    </section>
  );
}
