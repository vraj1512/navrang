/**
 * Contact drawer: tags, custom fields and a paste-box import.
 *
 * A right-side panel that slides over the contacts list. Everything it edits
 * lives in `whatsapp_contact_meta`, keyed by the same normalised phone the list
 * and the inbox use, so a tag added here shows up on both.
 *
 * Design tokens: copied from WhatsAppFlows.js so every WhatsApp screen shares
 * one palette. No other hex value appears in this file.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { get, post, getApiErrorMessage } from '../utils/api';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  cream: '#FFF7E8', goldSoft: '#E9D9B4',
  wine: '#5C0E1B', wineSoft: '#7A1F2E',
  overlay: 'rgba(31, 22, 18, 0.35)',
};

const MAX_TAGS = 20;
const MAX_CUSTOM_KEYS = 10;

const inputStyle = {
  borderRadius: '0.65rem',
  border: `1px solid ${T.line}`,
  backgroundColor: T.bg,
  padding: '0.4rem 0.55rem',
  fontSize: '12px',
  color: T.ink,
  outline: 'none',
  width: '100%',
};

/** Split a tag cell on pipes or semicolons into clean, non-empty tags. */
function splitTags(cell) {
  return String(cell || '')
    .split(/[|;]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/** Draft rows from the paste box. Phone is first, name second, tags last. */
function parseImport(text) {
  const rows = [];
  let invalid = 0;
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(',').map((part) => part.trim());
    const phone = parts[0] || '';
    const digits = phone.replace(/\D/g, '');
    if (!digits) {
      invalid += 1;
      continue;
    }
    rows.push({ phone, name: parts[1] || '', tags: splitTags(parts[2]) });
  }
  const unique = new Set(rows.map((row) => row.phone.replace(/\D/g, '').slice(-10))).size;
  return { rows, total: rows.length + invalid, valid: rows.length, invalid, unique };
}

function PreviewStat({ label, value, tone }) {
  return (
    <div className="rounded-lg px-2 py-1" style={{ backgroundColor: T.sunk }}>
      <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>{label}</p>
      <p className="text-[12px] font-bold tabular-nums" style={{ color: tone || T.ink }}>{value}</p>
    </div>
  );
}

function Section({ label, children }) {
  return (
    <div className="mb-4">
      <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.12em]" style={{ color: T.mute }}>
        {label}
      </p>
      {children}
    </div>
  );
}

export default function WhatsAppContactDrawer({ phone, name, onClose, onSaved }) {
  const [metaState, setMetaState] = useState({ tags: [], custom: {}, display_name: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const [tagInput, setTagInput] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [customValue, setCustomValue] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [paste, setPaste] = useState('');
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get(`/whatsapp/contacts/${phone}/meta`);
      const data = res.data || res;
      setMetaState({
        tags: data.tags || [],
        custom: data.custom || {},
        display_name: data.display_name || '',
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load this contact'));
    } finally {
      setLoading(false);
    }
  }, [phone]);

  useEffect(() => { load(); }, [load]);

  const preview = useMemo(() => parseImport(paste), [paste]);
  const customEntries = Object.entries(metaState.custom || {});
  const heading = metaState.display_name || name || phone;

  const saveTags = async (tags) => {
    setBusy('tags');
    try {
      const res = await post(`/whatsapp/contacts/${phone}/tags`, { tags });
      const data = res.data || res;
      setMetaState((prev) => ({ ...prev, tags: data.tags || [] }));
      if (onSaved) onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save tags'));
    } finally {
      setBusy('');
    }
  };

  const addTag = () => {
    const tag = tagInput.trim();
    if (!tag) return;
    const exists = metaState.tags.some((item) => item.toLowerCase() === tag.toLowerCase());
    if (exists || metaState.tags.length >= MAX_TAGS) {
      setTagInput('');
      return;
    }
    setTagInput('');
    saveTags([...metaState.tags, tag]);
  };

  const removeTag = (tag) => {
    saveTags(metaState.tags.filter((item) => item !== tag));
  };

  const saveCustom = async (key, value) => {
    setBusy('custom');
    try {
      const res = await post(`/whatsapp/contacts/${phone}/custom`, { key, value });
      const data = res.data || res;
      setMetaState((prev) => ({ ...prev, custom: data.custom || {} }));
      if (onSaved) onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save that field'));
    } finally {
      setBusy('');
    }
  };

  const addCustom = async () => {
    const key = customKey.trim();
    if (!key) return;
    setCustomKey('');
    setCustomValue('');
    await saveCustom(key, customValue);
  };

  const runImport = async () => {
    if (preview.valid === 0) return;
    setBusy('import');
    setError('');
    try {
      const res = await post('/whatsapp/contacts/import', { rows: preview.rows });
      const data = res.data || res;
      setResult(data);
      await load();
      if (onSaved) onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not run the import'));
    } finally {
      setBusy('');
    }
  };

  const button = (label, onClick, options = {}) => (
    <button
      type="button"
      onClick={onClick}
      disabled={options.disabled}
      className="flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
      style={{
        backgroundColor: options.primary ? T.wine : T.bg,
        color: options.primary ? T.cream : T.soft,
        border: `1px solid ${options.primary ? T.wine : T.line}`,
      }}
    >
      {options.icon}
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60]" style={{ backgroundColor: T.overlay }}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default"
        style={{ backgroundColor: 'transparent' }}
      />
      <div
        className="absolute right-0 top-0 flex h-full w-full max-w-[440px] flex-col"
        style={{ backgroundColor: T.surface, boxShadow: '0 6px 20px rgba(60,40,20,0.18)' }}
      >
        <div
          className="flex items-start justify-between gap-3 px-4 py-3"
          style={{ borderBottom: `1px solid ${T.line}` }}
        >
          <div className="min-w-0">
            <p className="truncate text-[14px] font-bold" style={{ color: T.ink }}>{heading}</p>
            <p className="font-mono text-[11px]" style={{ color: T.mute }}>{phone}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5"
            style={{ backgroundColor: T.bg, border: `1px solid ${T.line}`, color: T.soft }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-10 text-[11px]" style={{ color: T.mute }}>
              <Loader2 size={15} className="animate-spin" />
              Loading this contact
            </div>
          )}

          {!loading && error && (
            <div className="mb-4 rounded-lg px-3 py-2 text-[11px]" style={{ backgroundColor: T.badBg, color: T.owed }}>
              {error}
            </div>
          )}

          {!loading && (
            <>
              <Section label="Tags">
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {metaState.tags.length === 0 && (
                    <p className="text-[11px]" style={{ color: T.mute }}>No tags yet.</p>
                  )}
                  {metaState.tags.map((tag) => (
                    <span
                      key={tag}
                      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: T.goldSoft, color: T.warnFg }}
                    >
                      <Tag size={10} />
                      {tag}
                      <button type="button" onClick={() => removeTag(tag)} aria-label={`Remove ${tag}`}>
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addTag(); }}
                    placeholder="Add a tag"
                    style={inputStyle}
                  />
                  {button('Add', addTag, {
                    disabled: busy === 'tags' || metaState.tags.length >= MAX_TAGS,
                    icon: <Plus size={12} />,
                  })}
                </div>
                <p className="mt-1 text-[10px]" style={{ color: T.mute }}>
                  Up to {MAX_TAGS} tags, {metaState.tags.length} in use.
                </p>
              </Section>

              <Section label="Custom fields">
                <div className="mb-2 flex flex-col gap-1.5">
                  {customEntries.length === 0 && (
                    <p className="text-[11px]" style={{ color: T.mute }}>No custom fields yet.</p>
                  )}
                  {customEntries.map(([key, value]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5"
                      style={{ backgroundColor: T.sunk }}
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold" style={{ color: T.mute }}>{key}</p>
                        <p className="truncate text-[12px]" style={{ color: T.ink }}>{value}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => saveCustom(key, '')}
                        aria-label={`Remove ${key}`}
                        style={{ color: T.owed }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    placeholder="Field"
                    style={inputStyle}
                  />
                  <input
                    value={customValue}
                    onChange={(e) => setCustomValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addCustom(); }}
                    placeholder="Value"
                    style={inputStyle}
                  />
                  {button('Add', addCustom, {
                    disabled: busy === 'custom' || customEntries.length >= MAX_CUSTOM_KEYS,
                    icon: <Plus size={12} />,
                  })}
                </div>
              </Section>

              <div className="mb-2">
                <button
                  type="button"
                  onClick={() => setImportOpen((open) => !open)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[11px] font-bold"
                  style={{ backgroundColor: T.bg, border: `1px solid ${T.line}`, color: T.soft }}
                >
                  <span className="flex items-center gap-1.5"><Upload size={13} />Import contacts</span>
                  {importOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              </div>

              {importOpen && (
                <div className="rounded-xl p-3" style={{ backgroundColor: T.bg, border: `1px solid ${T.line}` }}>
                  <p className="mb-1 text-[11px] font-bold" style={{ color: T.soft }}>Paste rows</p>
                  <p className="mb-2 text-[10px]" style={{ color: T.mute }}>
                    One per line: phone, name, tags. Separate tags with a pipe.
                  </p>
                  <textarea
                    value={paste}
                    onChange={(e) => { setPaste(e.target.value); setResult(null); }}
                    rows={5}
                    placeholder={'9429159819, Ramesh, vip | wholesale\n9123456789, Sita'}
                    className="w-full resize-y font-mono"
                    style={{ ...inputStyle, lineHeight: 1.4 }}
                  />

                  <div className="my-2 grid grid-cols-4 gap-1.5">
                    <PreviewStat label="Rows" value={preview.total} />
                    <PreviewStat label="Valid" value={preview.valid} tone={T.paid} />
                    <PreviewStat label="Invalid" value={preview.invalid} tone={preview.invalid ? T.owed : T.ink} />
                    <PreviewStat label="Unique" value={preview.unique} />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px]" style={{ color: T.mute }}>
                      Phone numbers are normalised before import.
                    </p>
                    {button(busy === 'import' ? 'Importing' : 'Import', runImport, {
                      disabled: preview.valid === 0 || busy === 'import',
                      primary: true,
                      icon: busy === 'import' ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />,
                    })}
                  </div>

                  {result && (
                    <div
                      className="mt-2 rounded-lg px-2.5 py-2 text-[11px]"
                      style={{ backgroundColor: T.goodBg, color: T.paid }}
                    >
                      Imported {result.imported}, merged {result.merged}, skipped {result.skipped},
                      invalid {result.invalid}.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
