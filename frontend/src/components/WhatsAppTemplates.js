/**
 * Template studio: create, submit and track Meta template approval.
 *
 * This replaces AiSensy's template builder. The one thing it does that AiSensy
 * does not: every Meta submission rule is checked locally first, so a review
 * cycle is never burned discovering that {{1}} needs an example value.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, ChevronDown, CircleSlash, FileText, Loader2, Plus, Send, Trash2,
} from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', goldSoft: '#E9D9B4', wine: '#5C0E1B',
  line: '#ECE5DA', paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const STATUS = {
  APPROVED: { bg: T.goodBg, fg: T.paid, label: 'Approved' },
  PENDING: { bg: T.warnBg, fg: T.warnFg, label: 'In review' },
  IN_APPEAL: { bg: T.warnBg, fg: T.warnFg, label: 'In appeal' },
  PAUSED: { bg: T.badBg, fg: T.owed, label: 'Paused' },
  REJECTED: { bg: T.badBg, fg: T.owed, label: 'Rejected' },
  DISABLED: { bg: T.badBg, fg: T.owed, label: 'Disabled' },
};

const LANGUAGES = [
  { code: 'gu', label: 'Gujarati' },
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
];

const emptyDraft = {
  label: '', name: '', language: 'gu', category: 'UTILITY',
  header_format: 'NONE', header_text: '', body: '', footer_text: '',
  examples: [], buttons: [],
};

/** Same rule the backend enforces, mirrored so the form can show counts live. */
function variablesIn(text) {
  const found = new Set();
  const re = /\{\{\s*(\d+)\s*\}\}/g;
  let m;
  while ((m = re.exec(text || '')) !== null) found.add(Number(m[1]));
  return Array.from(found).sort((a, b) => a - b);
}

function slug(text) {
  return (text || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function StatusPill({ status }) {
  const s = STATUS[status] || { bg: T.sunk, fg: T.mute, label: status || 'Unknown' };
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
      style={{ backgroundColor: s.bg, color: s.fg }}
    >
      {s.label}
    </span>
  );
}

/** Renders the message the way the customer will actually see it. */
function Bubble({ draft }) {
  const examples = draft.examples || [];
  const fill = (text) =>
    (text || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, n) => {
      const v = examples[Number(n) - 1];
      return v && String(v).trim() ? v : whole;
    });

  const body = fill(draft.body).trim();
  return (
    <div className="rounded-card p-3" style={{ backgroundColor: '#EFE7DB' }}>
      <div
        className="relative max-w-[280px] rounded-xl px-3 py-2"
        style={{ backgroundColor: '#FFFFFF', boxShadow: '0 1px 1px rgba(31,22,18,0.08)' }}
      >
        {draft.header_format === 'TEXT' && draft.header_text && (
          <p className="mb-1 text-[13px] font-bold" style={{ color: T.ink }}>
            {fill(draft.header_text)}
          </p>
        )}
        <p className="whitespace-pre-wrap text-[13px] leading-snug" style={{ color: T.ink }}>
          {body || 'Message body appears here.'}
        </p>
        {draft.footer_text && (
          <p className="mt-1.5 text-[10px]" style={{ color: T.mute }}>{draft.footer_text}</p>
        )}
        <p className="mt-1 text-right text-[9px]" style={{ color: T.mute }}>
          11:42 <span style={{ color: T.paid }}>✓✓</span>
        </p>
      </div>
      {(draft.buttons || []).length > 0 && (
        <div className="mt-1.5 space-y-1">
          {draft.buttons.map((b, i) => (
            <div
              key={i}
              className="max-w-[280px] rounded-xl px-3 py-1.5 text-center text-[12px] font-semibold"
              style={{ backgroundColor: '#FFFFFF', color: '#1F6A3F' }}
            >
              {b.text || 'Button'}
            </div>
          ))}
        </div>
      )}
      {/* The single fact people miss: examples are required, not decorative. */}
      <p className="mt-2 text-[10px]" style={{ color: T.mute }}>
        Preview only. The customer sees the real value, never {'{{1}}'}.
      </p>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[10px]" style={{ color: T.mute }}>{hint}</span>}
    </label>
  );
}

const inputStyle = {
  width: '100%', borderRadius: '0.65rem', border: `1px solid ${T.line}`,
  backgroundColor: T.bg, padding: '0.45rem 0.6rem', fontSize: '12px', color: T.ink,
  outline: 'none',
};

export default function WhatsAppTemplates() {
  const [templates, setTemplates] = useState([]);
  const [counts, setCounts] = useState({});
  const [languages, setLanguages] = useState(LANGUAGES);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);

  const [draft, setDraft] = useState(emptyDraft);

  // Festival suggestions (WhatsAppFestivals, same tab) dispatch a prefill so a
  // recommended Gujarati/English draft lands in the studio ready to submit.
  useEffect(() => {
    const onPrefill = (event) => {
      const d = event.detail || {};
      setDraft((prev) => ({
        ...prev,
        label: d.label || prev.label,
        language: d.language || prev.language,
        body: d.body || prev.body,
        category: d.category || prev.category,
      }));
      setOpen(true);
    };
    window.addEventListener('nj:template-prefill', onPrefill);
    return () => window.removeEventListener('nj:template-prefill', onPrefill);
  }, []);
  const [errors, setErrors] = useState([]);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [expanded, setExpanded] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const r = await get('/whatsapp/templates');
      const d = r.data || r;
      setTemplates(d.templates || []);
      setCounts(d.counts || {});
      // Language list comes from the backend so the studio never drifts from
      // what the shop actually writes in; fall back to the built-in list.
      get('/whatsapp/templates/languages')
        .then((lr) => {
          const langs = (lr.data || lr)?.languages;
          if (Array.isArray(langs) && langs.length) setLanguages(langs);
        })
        .catch(() => { /* keep built-in list */ });
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Could not reach Meta for the template list'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const needed = useMemo(() => {
    const head = variablesIn(draft.header_text);
    const body = variablesIn(draft.body);
    return body.length ? body : head;
  }, [draft.header_text, draft.body]);

  const patch = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const setExample = (index, value) =>
    setDraft((d) => {
      const next = [...(d.examples || [])];
      while (next.length < needed.length) next.push('');
      next[index] = value;
      return { ...d, examples: next };
    });

  const addButton = (type) =>
    setDraft((d) => ({
      ...d,
      buttons: [...d.buttons, { type, text: '', url: '', phone_number: '', example: '' }],
    }));

  const patchButton = (index, key, value) =>
    setDraft((d) => ({
      ...d,
      buttons: d.buttons.map((b, i) => (i === index ? { ...b, [key]: value } : b)),
    }));

  const removeButton = (index) =>
    setDraft((d) => ({ ...d, buttons: d.buttons.filter((_, i) => i !== index) }));

  const buildPayload = () => ({
    ...draft,
    name: draft.name || slug(draft.label),
    examples: (draft.examples || []).slice(0, needed.length),
    buttons: (draft.buttons || []).map((b) => ({
      type: b.type,
      text: b.text,
      url: b.url || undefined,
      phone_number: b.phone_number || undefined,
      example: b.example || undefined,
    })),
  });

  // Meta rejects a duplicate name at creation time; the template list is
  // already on hand, so say so before the request instead of surfacing
  // Meta's error after the fact.
  const duplicateNameError = () => {
    const name = (draft.name || '').trim();
    const hit = (templates || []).find((t) => (t.name || '').trim() === name);
    if (!name || !hit) return null;
    return `A template named ${name} already exists (${hit.status || 'in your list'}). Change the name, or edit that template in Meta.`;
  };

  const check = async () => {
    setChecking(true);
    setErrors([]);
    const duplicate = duplicateNameError();
    if (duplicate) {
      setErrors([duplicate]);
      setChecking(false);
      return;
    }
    try {
      const r = await post('/whatsapp/templates/preview', buildPayload());
      const d = r.data || r;
      if (d.valid) {
        toast.success('Meta will accept this. Ready to submit.');
      } else {
        setErrors(d.errors || []);
      }
    } catch (err) {
      setErrors([getApiErrorMessage(err, 'Could not check the template')]);
    } finally {
      setChecking(false);
    }
  };

  const submit = async () => {
    setSubmitting(true);
    setErrors([]);
    const duplicate = duplicateNameError();
    if (duplicate) {
      setErrors([duplicate]);
      setSubmitting(false);
      return;
    }
    try {
      const r = await post('/whatsapp/templates', buildPayload());
      const d = r.data || r;
      toast.success(d.message || 'Submitted for review');
      setDraft(emptyDraft);
      setOpen(false);
      await load();
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setErrors([typeof detail === 'string' ? detail : getApiErrorMessage(err, 'Could not submit')]);
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (name) => {
    if (!window.confirm(`Delete "${name}" from Meta? Every language version with this name goes too.`)) return;
    try {
      await del(`/whatsapp/templates/${encodeURIComponent(name)}`);
      toast.success('Deleted');
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not delete'));
    }
  };

  return (
    <section
      className="mt-4 overflow-hidden rounded-card"
      style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}
    >
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <FileText size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Templates</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{templates.length}</span>

        <div className="ml-2 flex flex-wrap items-center gap-1.5">
          {['APPROVED', 'PENDING', 'REJECTED'].map((k) =>
            counts[k] ? (
              <span key={k} className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: (STATUS[k] || {}).bg || T.sunk,
                             color: (STATUS[k] || {}).fg || T.mute }}>
                {counts[k]} {((STATUS[k] || {}).label || k).toLowerCase()}
              </span>
            ) : null
          )}
        </div>

        <button
          type="button"
          onClick={() => { setOpen((v) => !v); setErrors([]); }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors"
          style={{
            backgroundColor: open ? T.sunk : T.wine,
            color: open ? T.soft : '#FFF7E8',
            transitionTimingFunction: EASE,
            transitionDuration: '300ms',
          }}
        >
          {open ? <ChevronDown size={12} /> : <Plus size={12} />}
          {open ? 'Close' : 'New template'}
        </button>
      </div>

      {/* ── builder ─────────────────────────────────────────────────── */}
      {open && (
        <div className="grid gap-5 px-5 py-5 md:grid-cols-[1fr_300px]"
             style={{ borderBottom: `1px solid ${T.line}`, backgroundColor: T.bg }}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title" hint="Meta turns this into the template name">
                <input
                  style={inputStyle}
                  value={draft.label}
                  onChange={(e) => patch('label', e.target.value)}
                  placeholder="Google review Gujarati"
                />
              </Field>
              <Field label="Name on Meta" hint={draft.name || slug(draft.label) || 'lowercase_with_underscores'}>
                <input
                  style={{ ...inputStyle, fontFamily: 'monospace' }}
                  value={draft.name || slug(draft.label)}
                  onChange={(e) => patch('name', e.target.value)}
                  placeholder="google_review_gujarati"
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Language">
                <select style={inputStyle} value={draft.language} onChange={(e) => patch('language', e.target.value)}>
                  {languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
              </Field>
              <Field label="Category" hint="Utility for order news, marketing for offers">
                <select style={inputStyle} value={draft.category} onChange={(e) => patch('category', e.target.value)}>
                  <option value="UTILITY">Utility</option>
                  <option value="MARKETING">Marketing</option>
                </select>
              </Field>
            </div>

            <Field label="Body" hint="Use {{1}}, {{2}} where a name or amount goes">
              <textarea
                style={{ ...inputStyle, minHeight: '84px', resize: 'vertical' }}
                value={draft.body}
                onChange={(e) => patch('body', e.target.value)}
                placeholder="નમસ્તે {{1}}, તમારો ઓર્ડર તૈયાર છે."
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Header (optional)" hint="60 characters max">
                <input
                  style={inputStyle}
                  value={draft.header_text}
                  onChange={(e) => patch('header_text', e.target.value)}
                  placeholder="Navrang Jewellers"
                />
              </Field>
              <Field label="Footer (optional)" hint="60 characters max">
                <input
                  style={inputStyle}
                  value={draft.footer_text}
                  onChange={(e) => patch('footer_text', e.target.value)}
                  placeholder="નવરંગ જ્વેલર્સ"
                />
              </Field>
            </div>

            {/* Examples: the field Meta rejects you for forgetting. */}
            {needed.length > 0 && (
              <div className="rounded-xl p-3" style={{ backgroundColor: '#FFF7E8', border: `1px solid ${T.goldSoft}` }}>
                <p className="mb-2 text-[11px] font-bold" style={{ color: '#4A3610' }}>
                  Sample values ({needed.length})
                </p>
                <p className="mb-2 text-[10px]" style={{ color: T.mute }}>
                  Meta refuses any template with variables that has no sample. This is the
                  single most common rejection.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {needed.map((n, i) => (
                    <input
                      key={n}
                      style={inputStyle}
                      value={draft.examples[i] || ''}
                      onChange={(e) => setExample(i, e.target.value)}
                      placeholder={`Value for {{${n}}}`}
                    />
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
                  Buttons
                </span>
                {draft.buttons.length < 10 && (
                  <>
                    <button type="button" onClick={() => addButton('QUICK_REPLY')}
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: T.sunk, color: T.soft }}>
                      + Reply
                    </button>
                    <button type="button" onClick={() => addButton('URL')}
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{ backgroundColor: T.sunk, color: T.soft }}>
                      + Link
                    </button>
                  </>
                )}
              </div>
              <div className="space-y-2">
                {draft.buttons.map((b, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg p-2"
                       style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
                    <span className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                          style={{ backgroundColor: T.sunk, color: T.soft }}>
                      {b.type === 'URL' ? 'LINK' : 'REPLY'}
                    </span>
                    <input
                      style={{ ...inputStyle, width: 'auto', flex: '1 1 90px' }}
                      value={b.text}
                      onChange={(e) => patchButton(i, 'text', e.target.value)}
                      placeholder="Button text"
                      maxLength={25}
                    />
                    {b.type === 'URL' && (
                      <input
                        style={{ ...inputStyle, width: 'auto', flex: '2 1 140px', fontFamily: 'monospace' }}
                        value={b.url}
                        onChange={(e) => patchButton(i, 'url', e.target.value)}
                        placeholder="https://"
                      />
                    )}
                    <button type="button" onClick={() => removeButton(i)}
                            className="rounded p-1" style={{ color: T.owed }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {errors.length > 0 && (
              <ul className="space-y-1 rounded-xl p-3" style={{ backgroundColor: T.badBg }}>
                {errors.map((e, i) => (
                  <li key={i} className="text-[11px] leading-snug" style={{ color: T.owed }}>· {e}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={check}
                disabled={checking || submitting}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                style={{ backgroundColor: T.sunk, color: T.soft }}
              >
                {checking ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                Check first
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={submitting || checking || !draft.body.trim()}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-bold disabled:opacity-40"
                style={{ backgroundColor: T.wine, color: '#FFF7E8' }}
              >
                {submitting ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                Send for review
              </button>
              <span className="text-[10px]" style={{ color: T.mute }}>
                Nothing is submitted until you press Send.
              </span>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>
              What the customer sees
            </p>
            <Bubble draft={draft} />
          </div>
        </div>
      )}

      {/* ── list ────────────────────────────────────────────────────── */}
      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Asking Meta
        </p>
      ) : loadError ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{loadError}</p>
      ) : templates.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No templates yet. Press New template to write one.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {templates.map((t) => {
            const key = `${t.name}-${t.language}`;
            const isOpen = expanded === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : key)}
                  className="flex w-full flex-wrap items-center gap-2 px-5 py-2.5 text-left"
                >
                  <span className="font-mono text-[11px] font-semibold" style={{ color: T.ink }}>{t.name}</span>
                  <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold"
                        style={{ backgroundColor: T.sunk, color: T.soft }}>
                    {t.language_label || t.language}
                  </span>
                  <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold"
                        style={t.category === 'MARKETING'
                          ? { backgroundColor: T.warnBg, color: T.warnFg }
                          : { backgroundColor: T.goodBg, color: T.paid }}>
                    {t.category}
                  </span>
                  <StatusPill status={t.status} />
                  <span className="ml-auto flex items-center gap-2">
                    {t.variable_count > 0 && (
                      <span className="text-[10px] tabular-nums" style={{ color: T.mute }}>
                        {t.variable_count} field{t.variable_count === 1 ? '' : 's'}
                      </span>
                    )}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); remove(t.name); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); remove(t.name); } }}
                      className="rounded p-1"
                      style={{ color: T.mute }}
                      title="Delete from Meta"
                    >
                      <Trash2 size={11} />
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <div className="px-5 pb-3">
                    {t.body_text && (
                      <p className="whitespace-pre-wrap rounded-lg p-2.5 text-[11px] leading-snug"
                         style={{ backgroundColor: T.bg, color: T.soft }}>
                        {t.body_text}
                      </p>
                    )}
                    {t.status === 'REJECTED' && (
                      <p className="mt-1.5 text-[11px] font-semibold" style={{ color: T.owed }}>
                        {t.rejected_reason || 'No reason given'}
                        {t.rejection_meaning ? ` · ${t.rejection_meaning}` : ''}
                      </p>
                    )}
                    {t.status !== 'REJECTED' && t.status_meaning && (
                      <p className="mt-1.5 text-[10px]" style={{ color: T.mute }}>{t.status_meaning}</p>
                    )}
                    {(t.buttons || []).length > 0 && (
                      <p className="mt-1.5 text-[10px]" style={{ color: T.mute }}>
                        Buttons: {(t.buttons || []).map((b) => `${b.text} (${(b.type || '').toLowerCase()})`).join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!loading && !loadError && templates.length > 0 && (
        <p className="border-t px-5 py-2.5 text-[10px] leading-relaxed" style={{ borderColor: T.line, color: T.mute }}>
          <CircleSlash size={9} className="mr-1 inline" />
          A rejected template can be deleted and rewritten, but Meta counts rejections against the
          business, so check before submitting.
        </p>
      )}
    </section>
  );
}
