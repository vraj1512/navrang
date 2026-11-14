/**
 * Public API keys.
 *
 * The screen hands out the one string that lets an outside tool read WhatsApp
 * data without a staff login. Two truths shape it: the full key exists only in
 * the moment right after creation (the server stores a hash), and revoking is
 * the only way back, so the list makes revocation one click away and never
 * pretends an old key can be recovered.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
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

const when = (value) => {
  if (!value) return 'never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
};

export default function WhatsAppApiKeys() {
  const [keys, setKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [freshKey, setFreshKey] = useState(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await get('/whatsapp/api-keys');
      const d = r.data || r;
      setKeys(d.keys || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load API keys'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    if (!name.trim()) {
      toast.error('Give the key a name first');
      return;
    }
    setBusy('create');
    try {
      const r = await post('/whatsapp/api-keys', { name: name.trim() });
      const d = r.data || r;
      setFreshKey(d);
      setCopied(false);
      setName('');
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not create the key'));
    } finally {
      setBusy('');
    }
  };

  const revoke = async (id, keyName) => {
    if (!window.confirm(`Revoke "${keyName}"? Any tool using it stops working at once.`)) return;
    try {
      await del(`/whatsapp/api-keys/${id}`);
      toast.success('Key revoked');
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not revoke the key'));
    }
  };

  const copy = async () => {
    if (!freshKey) return;
    try {
      await navigator.clipboard.writeText(freshKey.key);
      setCopied(true);
    } catch (err) {
      toast.error('Copy failed. Select the key and copy it manually.');
    }
  };

  return (
    <section className="mt-4 overflow-hidden rounded-card"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
      <div className="flex flex-wrap items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${T.line}` }}>
        <KeyRound size={14} style={{ color: T.gold }} />
        <h2 className="text-sm font-bold" style={{ color: T.ink }}>Public API</h2>
        <span className="text-[11px] tabular-nums" style={{ color: T.mute }}>{keys.length}</span>
      </div>

      <p className="px-5 py-2 text-[10px] leading-relaxed" style={{ backgroundColor: T.bg, color: T.soft }}>
        Read-only access for your own tools. A key can read conversations and messages at
        /api/v1 and nothing else, and it cannot send a message to anyone.
      </p>

      <div className="space-y-2 px-5 py-4" style={{ backgroundColor: T.bg, borderBottom: `1px solid ${T.line}` }}>
        <div className="flex flex-wrap items-center gap-2">
          <input style={{ ...inputStyle, flex: '1 1 220px' }} value={name}
                 onChange={(e) => setName(e.target.value)}
                 placeholder="Key name, e.g. Dealer dashboard" />
          <button type="button" onClick={create} disabled={busy === 'create'}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold"
                  style={{ backgroundColor: T.ink, color: T.cream }}>
            {busy === 'create' ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
            Create
          </button>
        </div>

        {freshKey && (
          <div className="rounded-xl px-3 py-2.5" style={{ backgroundColor: T.warnBg, border: `1px solid ${T.goldSoft}` }}>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: T.warnFg }}>
              Copy this key now. It is shown once and cannot be recovered.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <code className="font-mono text-[11px] break-all" style={{ color: T.ink }}>{freshKey.key}</code>
              <button type="button" onClick={copy}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
                      style={{ backgroundColor: T.goldSoft, color: T.warnFg }}>
                {copied ? <Check size={11} /> : <Copy size={11} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 px-5 py-8 text-[11px]" style={{ color: T.mute }}>
          <Loader2 size={12} className="animate-spin" /> Loading
        </p>
      ) : error ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.owed }}>{error}</p>
      ) : keys.length === 0 ? (
        <p className="px-5 py-6 text-center text-[11px]" style={{ color: T.mute }}>
          No keys yet. Nothing can read the API until you create one.
        </p>
      ) : (
        <ul className="divide-y" style={{ borderColor: T.line }}>
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5">
              <span className="text-[11px] font-bold" style={{ color: T.ink }}>{k.name}</span>
              <span className="font-mono text-[10px]" style={{ color: T.soft }}>{k.prefix}...</span>
              <span className="rounded-full px-2 py-0.5 text-[9px] font-bold"
                    style={{ backgroundColor: k.revoked ? T.badBg : T.goodBg,
                             color: k.revoked ? T.owed : T.paid }}>
                {k.revoked ? 'revoked' : 'active'}
              </span>
              <span className="ml-auto flex items-center gap-2">
                <span className="text-[10px]" style={{ color: T.mute }}>
                  Used {when(k.last_used_at)}
                </span>
                {!k.revoked && (
                  <button type="button" onClick={() => revoke(k.id, k.name)}
                          className="inline-flex items-center gap-1 rounded p-1 text-[10px] font-bold"
                          style={{ color: T.owed }} title="Revoke this key">
                    <Trash2 size={11} /> Revoke
                  </button>
                )}
              </span>
              <span className="w-full text-[10px]" style={{ color: T.mute }}>
                Created {when(k.created_at)} by {k.created_by || 'unknown'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
