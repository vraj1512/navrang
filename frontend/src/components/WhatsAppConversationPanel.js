/**
 * Conversation panel: ownership, status and internal notes.
 *
 * A compact side panel for one WhatsApp conversation. Assignment and status are
 * written to the conversation meta collection. Notes are internal and are never
 * sent to the customer. Every write reloads the panel so the view always shows
 * what the server stored rather than an optimistic guess.
 *
 * Design tokens: app/DESIGN.md (cream field, gold accent, wine primary).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, StickyNote, Trash2, UserRound, X } from 'lucide-react';
import { get, post, del, getApiErrorMessage } from '../utils/api';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA',
  paid: '#1F6A3F', owed: '#8A1414', wine: '#5C0E1B',
  warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
  cream: '#FFF7E8', goldSoft: '#E9D9B4',
};

const STATUS_VALUES = ['open', 'pending', 'closed'];

const inputStyle = {
  borderRadius: '0.65rem',
  border: `1px solid ${T.line}`,
  backgroundColor: T.surface,
  padding: '0.45rem 0.55rem',
  fontSize: '12px',
  color: T.ink,
  outline: 'none',
  width: '100%',
  boxSizing: 'border-box',
};

const sectionLabel = {
  fontSize: '10px',
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: T.mute,
  fontWeight: 600,
  marginBottom: '8px',
};

const statusTone = (value, active) => {
  if (!active) {
    return { background: T.surface, color: T.soft, border: `1px solid ${T.line}` };
  }
  if (value === 'closed') {
    return { background: T.owed, color: T.surface, border: `1px solid ${T.owed}` };
  }
  if (value === 'pending') {
    return { background: T.warnBg, color: T.warnFg, border: `1px solid ${T.goldSoft}` };
  }
  return { background: T.paid, color: T.surface, border: `1px solid ${T.paid}` };
};

const formatWhen = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

export default function WhatsAppConversationPanel({ phone, onClose }) {
  const [assignees, setAssignees] = useState([]);
  const [meta, setMeta] = useState({ assigned_to: null, status: 'open', notes: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const base = `/whatsapp/conversations/${encodeURIComponent(phone)}`;

  const load = useCallback(async () => {
    if (!phone) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [metaRes, assigneeRes] = await Promise.all([
        get(`${base}/meta`),
        get('/whatsapp/inbox/assignees'),
      ]);
      const metaData = metaRes.data || metaRes;
      const assigneeData = assigneeRes.data || assigneeRes;
      setMeta({
        assigned_to: metaData.assigned_to || null,
        status: metaData.status || 'open',
        notes: Array.isArray(metaData.notes) ? metaData.notes : [],
      });
      setAssignees(Array.isArray(assigneeData) ? assigneeData : []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load conversation details'));
    } finally {
      setLoading(false);
    }
  }, [phone, base]);

  useEffect(() => { load(); }, [load]);

  const runWrite = async (key, action, fallback) => {
    setBusy(key);
    setError('');
    try {
      await action();
      await load();
      return true;
    } catch (err) {
      setError(getApiErrorMessage(err, fallback));
      return false;
    } finally {
      setBusy('');
    }
  };

  const changeAssignee = async (value) => {
    const assignee = value || null;
    await runWrite('assign', () => post(`${base}/assign`, { assignee }), 'Could not update the assignment');
  };

  const changeStatus = async (value) => {
    await runWrite(`status:${value}`, () => post(`${base}/status`, { status: value }), 'Could not update the status');
  };

  const addNote = async () => {
    const body = note.trim();
    if (!body) {
      setError('Write a note before saving.');
      return;
    }
    const ok = await runWrite('note', () => post(`${base}/notes`, { body }), 'Could not save the note');
    if (ok) setNote('');
  };

  const removeNote = async (noteId) => {
    await runWrite(`delete:${noteId}`, () => del(`${base}/notes/${encodeURIComponent(noteId)}`), 'Could not delete the note');
  };

  return (
    <aside
      style={{
        width: '340px',
        maxWidth: '100%',
        background: T.bg,
        borderLeft: `1px solid ${T.line}`,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        color: T.ink,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 16px',
          borderBottom: `1px solid ${T.line}`,
        }}
      >
        <div>
          <div style={{ fontSize: '13px', fontWeight: 600 }}>Conversation details</div>
          <div style={{ fontSize: '11px', color: T.mute, marginTop: '2px' }}>{phone}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close conversation details"
          style={{
            border: `1px solid ${T.line}`,
            background: T.surface,
            color: T.soft,
            borderRadius: '0.55rem',
            width: '30px',
            height: '30px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={15} />
        </button>
      </header>

      <div style={{ padding: '14px 16px', overflowY: 'auto', display: 'grid', gap: '20px' }}>
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T.mute, fontSize: '12px' }}>
            <Loader2 size={14} className="animate-spin" />
            Loading details
          </div>
        ) : null}

        {error ? (
          <div
            style={{
              background: T.badBg,
              color: T.owed,
              border: `1px solid ${T.line}`,
              borderRadius: '0.65rem',
              padding: '8px 10px',
              fontSize: '12px',
            }}
          >
            {error}
          </div>
        ) : null}

        <section>
          <div style={sectionLabel}>Assignment</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <UserRound size={15} color={T.gold} style={{ flex: 'none' }} />
            <select
              value={meta.assigned_to || ''}
              onChange={(e) => changeAssignee(e.target.value)}
              disabled={busy === 'assign'}
              style={inputStyle}
            >
              <option value="">Unassigned</option>
              {assignees.map((user) => (
                <option key={user.username} value={user.username}>
                  {user.full_name || user.username}
                </option>
              ))}
            </select>
          </div>
          {busy === 'assign' ? (
            <div style={{ fontSize: '11px', color: T.mute, marginTop: '6px' }}>Saving assignment</div>
          ) : null}
        </section>

        <section>
          <div style={sectionLabel}>Status</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {STATUS_VALUES.map((value) => {
              const active = meta.status === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => changeStatus(value)}
                  disabled={busy === `status:${value}`}
                  aria-pressed={active}
                  style={{
                    ...statusTone(value, active),
                    borderRadius: '999px',
                    padding: '5px 12px',
                    fontSize: '11px',
                    fontWeight: 600,
                    textTransform: 'capitalize',
                    cursor: busy === `status:${value}` ? 'wait' : 'pointer',
                  }}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <div style={sectionLabel}>Internal notes</div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add a note for the team"
              rows={2}
              maxLength={2000}
              style={{ ...inputStyle, resize: 'vertical' }}
            />
            <button
              type="button"
              onClick={addNote}
              disabled={busy === 'note' || !note.trim()}
              style={{
                background: T.wine,
                color: T.cream,
                border: 'none',
                borderRadius: '0.65rem',
                padding: '8px 12px',
                fontSize: '11px',
                fontWeight: 600,
                cursor: busy === 'note' || !note.trim() ? 'not-allowed' : 'pointer',
                opacity: busy === 'note' || !note.trim() ? 0.55 : 1,
                flex: 'none',
              }}
            >
              {busy === 'note' ? 'Saving' : 'Add'}
            </button>
          </div>

          <div style={{ marginTop: '10px', display: 'grid', gap: '8px' }}>
            {meta.notes.length === 0 ? (
              <div style={{ fontSize: '12px', color: T.mute }}>No notes yet.</div>
            ) : null}
            {meta.notes.map((item) => (
              <div
                key={item.id}
                style={{
                  background: T.surface,
                  border: `1px solid ${T.line}`,
                  borderRadius: '0.75rem',
                  padding: '9px 10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <StickyNote size={14} color={T.gold} style={{ flex: 'none', marginTop: '2px' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '12px', color: T.ink, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {item.body}
                    </div>
                    <div style={{ fontSize: '10px', color: T.mute, marginTop: '4px' }}>
                      {item.author || 'Unknown'} · {formatWhen(item.created_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeNote(item.id)}
                    disabled={busy === `delete:${item.id}`}
                    aria-label="Delete note"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: T.owed,
                      cursor: busy === `delete:${item.id}` ? 'wait' : 'pointer',
                      padding: '2px',
                      flex: 'none',
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}
