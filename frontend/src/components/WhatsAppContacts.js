/**
 * Contacts directory: the AiSensy-style phone book, read live from the ERP.
 *
 * One scrollable list of everyone the firm has invoiced, joined with whether
 * they have chatted, opted out, or are reachable on WhatsApp. The Chat button
 * deep-links into the inbox, which the WhatsApp page reads from ?tab and ?phone.
 *
 * Design tokens: copied from WhatsAppCampaigns.js so the two WhatsApp screens
 * share one palette. No other hex value appears in this file.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, MessageCircle, Search } from 'lucide-react';
import { get, getApiErrorMessage } from '../utils/api';
import { toast } from 'sonner';
import WhatsAppContactDrawer from './WhatsAppContactDrawer';

const T = {
  bg: '#F7F4EF', surface: '#FFFFFF', sunk: '#F1ECE3',
  ink: '#1F1612', soft: '#5C4A3F', mute: '#806C5D',
  gold: '#B58A3A', line: '#ECE5DA', paid: '#1F6A3F',
  owed: '#8A1414', warnBg: '#F6EDDD', warnFg: '#7A5A18',
  goodBg: '#E4EFE8', badBg: '#F6E4E4',
};

const FILTERS = [
  { code: 'all', label: 'All' },
  { code: 'opted_out', label: 'Opted out' },
  { code: 'on_whatsapp', label: 'On WhatsApp' },
  { code: 'chatted', label: 'Chatted' },
];

const SEARCH_DEBOUNCE_MS = 350;
const PAGE_LIMIT = 200;

function Chip({ label, bg, fg }) {
  return (
    <span className="rounded-full px-2 py-0.5 text-[9px] font-bold whitespace-nowrap"
          style={{ backgroundColor: bg, color: fg }}>{label}</span>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="rounded-lg px-2.5 py-1.5" style={{ backgroundColor: T.sunk }}>
      <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: T.mute }}>{label}</p>
      <p className="text-[13px] font-bold tabular-nums" style={{ color: tone || T.ink }}>{value}</p>
    </div>
  );
}

function money(value) {
  const n = Number(value) || 0;
  return `Rs ${n.toLocaleString('en-IN')}`;
}

function when(value) {
  if (!value) return '';
  return String(value).slice(0, 16).replace('T', ' ');
}

function ContactRow({ contact, onManage }) {
  const name = contact.name || contact.phone;
  const chat = () => {
    window.location.href = `/whatsapp?tab=inbox&phone=${contact.phone}`;
  };
  return (
    <div className="flex items-center gap-3 px-3 py-2.5"
         style={{ borderBottom: `1px solid ${T.line}` }}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[13px] font-bold" style={{ color: T.ink }}>{name}</p>
          {contact.opted_out && <Chip label="Opted out" bg={T.badBg} fg={T.owed} />}
          {contact.undeliverable && <Chip label="Undeliverable" bg={T.badBg} fg={T.owed} />}
          {contact.has_whatsapp && <Chip label="On WhatsApp" bg={T.goodBg} fg={T.paid} />}
          {contact.last_inbound_at && <Chip label="Chatted" bg={T.warnBg} fg={T.warnFg} />}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px]">
          <span className="font-mono" style={{ color: T.soft }}>{contact.phone}</span>
          {contact.city && <span style={{ color: T.mute }}>{contact.city}</span>}
          <span className="tabular-nums font-bold" style={{ color: T.ink }}>{money(contact.total_spend)}</span>
          <span style={{ color: T.mute }}>
            {contact.invoice_count} {contact.invoice_count === 1 ? 'invoice' : 'invoices'}
          </span>
          {contact.last_inbound_at && (
            <span style={{ color: T.mute }}>Last inbound {when(contact.last_inbound_at)}</span>
          )}
          {!contact.last_inbound_at && contact.last_invoice_at && (
            <span style={{ color: T.mute }}>Last bill {when(contact.last_invoice_at)}</span>
          )}
        </div>
        {contact.opted_out && contact.optout_reason && (
          <p className="mt-0.5 text-[10px] italic" style={{ color: T.owed }}>
            {contact.optout_reason}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onManage(contact)}
        className="flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
        style={{ backgroundColor: T.bg, color: T.soft, border: `1px solid ${T.line}` }}
      >
        Tags
      </button>
      <button
        type="button"
        onClick={chat}
        className="flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold"
        style={{ backgroundColor: T.bg, color: T.gold, border: `1px solid ${T.line}` }}
      >
        <MessageCircle size={13} />
        Chat
      </button>
    </div>
  );
}

export default function WhatsAppContacts() {
  const [rows, setRows] = useState([]);
  const [drawer, setDrawer] = useState(null);
  const [counts, setCounts] = useState({ total: 0, opted_out: 0, on_whatsapp: 0, chatted: 0 });
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const alive = useRef(true);

  // Debounce typing so a 10-digit number does not fire ten requests.
  useEffect(() => {
    const id = setTimeout(() => setSearch(q.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: PAGE_LIMIT, filter };
      if (search) params.q = search;
      const res = await get('/whatsapp/contacts', { params });
      const data = res.data || res;
      if (!alive.current) return;
      setRows(data.contacts || []);
      setCounts(data.counts || { total: 0, opted_out: 0, on_whatsapp: 0, chatted: 0 });
      setError('');
    } catch (err) {
      if (!alive.current) return;
      setError(getApiErrorMessage(err, 'Could not load contacts'));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [search, filter]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-bold" style={{ color: T.ink }}>Contacts</h2>
          <p className="text-[10px]" style={{ color: T.mute }}>
            Everyone this firm has invoiced, joined with chat, opt-outs and WhatsApp presence.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Stat label="Contacts" value={counts.total} />
          <Stat label="On WhatsApp" value={counts.on_whatsapp} tone={T.paid} />
          <Stat label="Chatted" value={counts.chatted} tone={T.soft} />
          <Stat label="Opted out" value={counts.opted_out} tone={T.owed} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5"
             style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
          <Search size={14} style={{ color: T.mute }} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or phone"
            className="w-full bg-transparent text-[12px] outline-none"
            style={{ color: T.ink }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const active = filter === f.code;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => setFilter(f.code)}
                className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                style={{
                  backgroundColor: active ? T.gold : T.sunk,
                  color: active ? T.surface : T.soft,
                  border: `1px solid ${active ? T.gold : T.line}`,
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl" style={{ backgroundColor: T.surface, border: `1px solid ${T.line}` }}>
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-[11px]" style={{ color: T.mute }}>
            <Loader2 size={15} className="animate-spin" />
            Loading contacts
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <AlertTriangle size={18} style={{ color: T.owed }} />
            <p className="text-[12px]" style={{ color: T.owed }}>{error}</p>
            <button
              type="button"
              onClick={() => { toast.error(error); load(); }}
              className="rounded-lg px-3 py-1.5 text-[11px] font-bold"
              style={{ backgroundColor: T.bg, color: T.soft, border: `1px solid ${T.line}` }}
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && rows.length === 0 && (
          <div className="py-10 text-center">
            <p className="text-[12px] font-bold" style={{ color: T.soft }}>No contacts match</p>
            <p className="mt-1 text-[11px]" style={{ color: T.mute }}>
              {search || filter !== 'all'
                ? 'Clear the search or pick All to see the whole directory.'
                : 'Invoices are the audience source, so a firm with no invoices has no contacts yet.'}
            </p>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className="max-h-[calc(100vh-260px)] overflow-y-auto">
            {rows.map((c) => (
              <ContactRow key={c.phone} contact={c} onManage={(contact) => setDrawer(contact)} />
            ))}
          </div>
        )}
      </div>

      {drawer && (
        <WhatsAppContactDrawer
          phone={drawer.phone}
          name={drawer.name || drawer.phone}
          onClose={() => setDrawer(null)}
          onSaved={() => load()}
        />
      )}
    </div>
  );
}
