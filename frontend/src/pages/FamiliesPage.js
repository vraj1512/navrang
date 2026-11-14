import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Users, Home, Search, Link2, Unlink, ChevronDown, ChevronUp, Plus, Tag, X } from 'lucide-react';
import { get, post } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import {
  FAMILY_STATUS_FILTERS,
  familyGroupLabel,
  familyMatchesStatus,
  familyStatusCounts,
  filterFamilies,
} from './familiesUtils';
import { CASTE_SUGGESTIONS, RELIGIONS, casteSuggestions } from '../data/community';

const REASON_LABEL = {
  shared_phone: 'Same phone number',
  same_father: 'Same father name',
  same_address: 'Same surname + address',
};

const CONFIDENCE_STYLE = {
  high: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
  medium: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
  low: 'bg-stone-50 text-stone-600 dark:text-stone-300 border-stone-200',
};

function money(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

function GroupBadge({ family }) {
  const label = familyGroupLabel(family);
  const tone = family.group_mixed
    ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
    : label
      ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'
      : 'border-stone-200 bg-stone-50 text-stone-500 dark:text-stone-400';
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      {label || 'Group not set'}
    </span>
  );
}

function FamiliesTab({ families, rollups, unlinked, suggestions, onRefresh, busy, setBusy }) {
  const [expanded, setExpanded] = useState({});
  const [addingTo, setAddingTo] = useState(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [familySearch, setFamilySearch] = useState('');
  const [familyStatus, setFamilyStatus] = useState('all');
  const [groupEdit, setGroupEdit] = useState(null);

  const statusCounts = useMemo(() => familyStatusCounts(families), [families]);
  const visibleFamilies = useMemo(
    () => filterFamilies(families, familySearch).filter((family) => familyMatchesStatus(family, familyStatus)),
    [families, familySearch, familyStatus],
  );
  const searching = familySearch.trim().length > 0;
  const filtered = searching || familyStatus !== 'all';

  const link = async (customerIds) => {
    setBusy(true);
    try {
      await post('/customers/families/link', { customer_ids: customerIds });
      toast.success('Family linked');
      await onRefresh();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not link family');
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (ids) => {
    setBusy(true);
    try {
      await post('/customers/families/unlink', { customer_ids: ids });
      toast.success('Removed from family');
      await onRefresh();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not unlink');
    } finally {
      setBusy(false);
    }
  };

  const openGroup = (family) => {
    setExpanded((previous) => ({ ...previous, [family.family_id]: true }));
    setGroupEdit({
      family_id: family.family_id,
      religion: family.religion || '',
      caste: family.caste || '',
    });
  };

  const saveGroup = async (family) => {
    if (!groupEdit) return;
    if (family.group_mixed && !window.confirm(
      'This household has members with different religion or caste. Saving will make every member match this one group. Continue?',
    )) return;
    setBusy(true);
    try {
      const response = await post('/customers/families/group', {
        family_id: family.family_id,
        religion: groupEdit.religion || '',
        caste: groupEdit.caste || '',
      });
      const data = response.data || response;
      toast.success(`${data.updated} household ${data.updated === 1 ? 'member' : 'members'} updated`);
      setGroupEdit(null);
      await onRefresh();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not save the household group');
    } finally {
      setBusy(false);
    }
  };

  const searchCustomers = async (term) => {
    setSearch(term);
    if (term.trim().length < 2) { setResults([]); return; }
    try {
      const res = await get('/customers', { params: { search: term, page_size: 20 } });
      const data = res.data || res;
      setResults((data.customers || []).slice(0, 10));
    } catch {
      setResults([]);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="text-sm text-stone-500 dark:text-stone-400">
          {families.length} linked {families.length === 1 ? 'family' : 'families'} · {unlinked} customers not linked.
          WhatsApp sends at most one message per linked family.
          Spend covers finalized NJ invoices linked by customer ID, not imported purchase summaries. Udhar is the outstanding NJ debit balance.
        </div>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
          <input
            value={familySearch}
            onChange={(e) => setFamilySearch(e.target.value)}
            placeholder="Search households by name, member, phone, caste or religion"
            aria-label="Search households"
            className="w-full rounded-xl border border-stone-200 bg-card py-2.5 pl-9 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {familySearch && (
            <button
              type="button"
              onClick={() => setFamilySearch('')}
              aria-label="Clear household search"
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-stone-500 dark:text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:text-stone-300"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Household data filters">
          {FAMILY_STATUS_FILTERS.map(({ key, label }) => {
            const active = familyStatus === key;
            const count = statusCounts[key] || 0;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFamilyStatus(key)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success))] text-white'
                    : 'border-stone-200 bg-white text-stone-600 dark:text-stone-300 hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))]'
                }`}
              >
                {label}
                <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  active ? 'bg-white/20 text-white' : count ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]' : 'bg-stone-50 text-stone-500 dark:text-stone-400'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        {filtered && (
          <div className="text-xs text-stone-500 dark:text-stone-400" aria-live="polite">
            {visibleFamilies.length} of {families.length} households
            {searching ? ` match “${familySearch.trim()}”` : ''}
            {familyStatus !== 'all' ? ` with ${FAMILY_STATUS_FILTERS.find((f) => f.key === familyStatus)?.label.toLowerCase()}` : ''}.
          </div>
        )}
      </div>

      {suggestions.length > 0 && (
        <section>
          <div className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">
            Suggested families ({suggestions.length})
          </div>
          <div className="space-y-2">
            {suggestions.slice(0, 40).map((s, i) => (
              <div key={`${s.reason}-${i}`} className="bg-card border border-stone-100 rounded-card p-3 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${CONFIDENCE_STYLE[s.confidence]}`}>
                    {REASON_LABEL[s.reason] || s.reason}
                  </span>
                  <button
                    disabled={busy}
                    onClick={() => link(s.members.map(m => m.id))}
                    className="flex items-center gap-1 bg-[hsl(var(--success))] text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                  >
                    <Link2 size={12} /> Link
                  </button>
                </div>
                <div className="mt-2 text-sm space-y-0.5">
                  {s.members.map(m => (
                    <div key={m.id} className="flex justify-between gap-2">
                      <span className="text-stone-800 dark:text-stone-100">{m.name}</span>
                      <span className="text-stone-500 dark:text-stone-400 text-xs">{m.contact || 'no phone'}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">
          Linked families{filtered ? ` (${visibleFamilies.length} of ${families.length})` : ''}
        </div>
        <div className="space-y-2">
          {visibleFamilies.map(f => {
            const open = expanded[f.family_id];
            const rollup = rollups[f.family_id];
            const editing = groupEdit?.family_id === f.family_id;
            return (
              <div key={f.family_id} className="bg-card border border-stone-100 rounded-card shadow-card">
                <div className="flex items-start gap-2 p-3">
                  <button
                    type="button"
                    onClick={() => setExpanded(p => ({ ...p, [f.family_id]: !open }))}
                    aria-expanded={Boolean(open)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-stone-900 dark:text-stone-100">{f.name} household</span>
                      <GroupBadge family={f} />
                    </div>
                    <div className="text-xs text-stone-500 dark:text-stone-400">
                      {rollup ? rollup.member_count : f.member_count} members
                    </div>
                    {rollup && <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      {rollup.total_spend != null && <>Spend {money(rollup.total_spend)} · Udhar {money(rollup.udhar_balance)} · </>}
                      Shared phone {rollup.shared_phone || 'None'}
                    </div>}
                  </button>
                  <Link
                    to={`/households/${encodeURIComponent(f.family_id)}`}
                    aria-label={`Open ${f.name} household`}
                    className="inline-flex shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-card p-1.5 text-stone-500 dark:text-stone-400 transition-colors hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))]"
                  >
                    <Home size={12} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openGroup(f)}
                    aria-expanded={editing}
                    aria-label={`Set religion and caste for ${f.name} household`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))]"
                  >
                    <Tag size={12} /> Group
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(p => ({ ...p, [f.family_id]: !open }))}
                    aria-label={open ? 'Collapse household' : 'Expand household'}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-stone-500 dark:text-stone-400 transition-colors hover:bg-stone-50"
                  >
                    {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>

                {editing && (
                  <div className="border-t border-stone-50 bg-stone-50/60 px-3 py-2.5">
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        <span className="mb-1 block font-semibold uppercase tracking-wider">Religion</span>
                        <select
                          value={groupEdit.religion}
                          onChange={(e) => setGroupEdit(current => ({ ...current, religion: e.target.value }))}
                          className="rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-sm"
                        >
                          {RELIGIONS.map(r => <option key={r} value={r}>{r || 'Not set'}</option>)}
                        </select>
                      </label>
                      <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        <span className="mb-1 block font-semibold uppercase tracking-wider">Caste</span>
                        <input
                          list="family-caste-suggestions"
                          value={groupEdit.caste}
                          onChange={(e) => setGroupEdit(current => ({ ...current, caste: e.target.value }))}
                          placeholder="Caste"
                          className="w-36 rounded-lg border border-stone-200 bg-card px-2 py-1.5 text-sm"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => saveGroup(f)}
                        className="rounded-lg bg-[hsl(var(--success))] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        Save group
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupEdit(null)}
                        className="rounded-lg border border-stone-200 bg-card px-3 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300"
                      >
                        Cancel
                      </button>
                    </div>
                    <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                      Applies to all {f.member_count} members of this household.
                      {f.group_mixed ? ' Members currently disagree; saving makes them one group.' : ''}
                    </p>
                  </div>
                )}
                {open && (
                  <div className="px-3 pb-3 border-t border-stone-50 pt-2 space-y-1.5">
                    {f.members.map(m => (
                      <div key={m.id} className="flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <Link to={`/customer/${m.id}`} className="text-stone-800 dark:text-stone-100 hover:text-[hsl(var(--success))] truncate block">
                            {m.name}
                          </Link>
                          <div className="text-[11px] text-stone-500 dark:text-stone-400">
                            {[m.contact, m.father_name ? `S/o ${m.father_name}` : null, m.city].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <button
                          disabled={busy}
                          onClick={() => unlink([m.id])}
                          title="Remove from this family"
                          className="text-stone-500 dark:text-stone-400 hover:text-destructive disabled:opacity-50"
                        >
                          <Unlink size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => { setAddingTo(addingTo === f.family_id ? null : f.family_id); setSearch(''); setResults([]); }}
                      className="flex items-center gap-1 text-xs font-semibold text-[hsl(var(--success))] mt-1"
                    >
                      <Plus size={12} /> Add member
                    </button>
                    {addingTo === f.family_id && (
                      <div className="mt-1">
                        <div className="relative">
                          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
                          <input
                            value={search}
                            onChange={e => searchCustomers(e.target.value)}
                            placeholder="Search customer by name or phone"
                            className="w-full pl-8 pr-3 py-2 border border-stone-200 rounded-lg text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]"
                          />
                        </div>
                        {results.map(c => (
                          <button
                            key={c.id}
                            onClick={async () => {
                              await link([...f.members.map(m => m.id), c.id]);
                              setAddingTo(null);
                            }}
                            className="w-full flex items-center justify-between gap-2 text-left px-2 py-1.5 text-sm hover:bg-stone-50 rounded"
                          >
                            <span>{c.name}</span>
                            <span className="text-xs text-stone-500 dark:text-stone-400">{c.contact || 'no phone'}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {searching && visibleFamilies.length === 0 && families.length > 0 && (
            <div className="text-center py-10 text-stone-500 dark:text-stone-400 text-sm">
              No households match “{familySearch.trim()}”.
              <button
                type="button"
                onClick={() => setFamilySearch('')}
                className="ml-1 font-semibold text-[hsl(var(--success))]"
              >
                Clear search
              </button>
            </div>
          )}
          {!searching && familyStatus !== 'all' && visibleFamilies.length === 0 && families.length > 0 && (
            <div className="text-center py-10 text-stone-500 dark:text-stone-400 text-sm">
              No household is missing this.
              <button
                type="button"
                onClick={() => setFamilyStatus('all')}
                className="ml-1 font-semibold text-[hsl(var(--success))]"
              >
                Show all
              </button>
            </div>
          )}
          {families.length === 0 && (
            <div className="text-center py-10 text-stone-500 dark:text-stone-400 text-sm">
              No families linked yet. Confirm a suggestion above to create one.
            </div>
          )}
        </div>
        <datalist id="family-caste-suggestions">
          {casteSuggestions(groupEdit?.religion).map(c => <option key={c} value={c} />)}
        </datalist>
      </section>
    </div>
  );
}

function CommunitiesTab({ busy, setBusy, onChanged }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState({});
  const [search, setSearch] = useState('');

  const load = async () => {
    try {
      setLoading(true);
      const res = await get('/customers/communities', { params: { min_size: 2 } });
      const data = res.data || res;
      setRows(data.surnames || []);
    } catch {
      toast.error('Could not load surnames');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(
    () => rows.filter(r => r.surname.includes(search.toLowerCase())),
    [rows, search]
  );

  const save = async (row) => {
    const edit = edits[row.surname] || {};
    if (!edit.religion && !edit.caste) {
      toast.error('Choose a religion or caste first');
      return;
    }
    setBusy(true);
    try {
      const res = await post('/customers/bulk-tag', {
        customer_ids: row.customer_ids,
        religion: edit.religion || null,
        caste: edit.caste || null,
      });
      const data = res.data || res;
      toast.success(`${data.updated} customers labelled`);
      setEdits(p => ({ ...p, [row.surname]: {} }));
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not apply');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="py-10 text-center text-sm text-stone-500 dark:text-stone-400">Loading surnames...</div>;

  return (
    <div className="space-y-4">
      <div className="text-sm text-stone-500 dark:text-stone-400">
        Religion and caste were not stored in the old ERP (1 record out of 1,382).
        Label a surname group once and every member gets it — nothing is guessed for you.
      </div>
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Filter surname..."
          className="w-full pl-9 pr-4 py-2.5 bg-card rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      <div className="space-y-2">
        {filtered.map(row => {
          const edit = edits[row.surname] || {};
          return (
            <div key={row.surname} className="bg-card border border-stone-100 rounded-card p-3 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-stone-900 dark:text-stone-100 capitalize">{row.surname}</div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {row.count} customers · {row.labelled} labelled
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">{row.sample_names.join(', ')}</div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 items-center">
                <select
                  value={edit.religion ?? ''}
                  onChange={e => setEdits(p => ({ ...p, [row.surname]: { ...edit, religion: e.target.value } }))}
                  className="border border-stone-200 rounded-lg px-2 py-1.5 text-sm bg-card"
                >
                  {RELIGIONS.map(r => <option key={r} value={r}>{r || 'Religion'}</option>)}
                </select>
                <input
                  list="caste-suggestions"
                  value={edit.caste ?? ''}
                  onChange={e => setEdits(p => ({ ...p, [row.surname]: { ...edit, caste: e.target.value } }))}
                  placeholder="Caste"
                  className="border border-stone-200 rounded-lg px-2 py-1.5 text-sm w-36"
                />
                <button
                  disabled={busy}
                  onClick={() => save(row)}
                  className="bg-[hsl(var(--success))] text-white text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50"
                >
                  Apply to {row.count}
                </button>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && <div className="text-center py-10 text-stone-500 dark:text-stone-400 text-sm">No surnames found</div>}
      </div>
      <datalist id="caste-suggestions">
        {CASTE_SUGGESTIONS.map(c => <option key={c} value={c} />)}
      </datalist>
    </div>
  );
}

export default function FamiliesPage() {
  const [tab, setTab] = useState('families');
  const [families, setFamilies] = useState([]);
  const [rollups, setRollups] = useState({});
  const [unlinked, setUnlinked] = useState(0);
  const [suggestions, setSuggestions] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadFamilies = async () => {
    try {
      const [famRes, sugRes, rollupRes] = await Promise.all([
        get('/customers/families'),
        get('/customers/families/suggestions'),
        // Household money is an enhancement: if it fails the family list still loads.
        get('/customers/family-rollups').catch(() => null),
      ]);
      const fam = famRes.data || famRes;
      const sug = sugRes.data || sugRes;
      setFamilies(fam.families || []);
      setRollups(rollupRes ? (rollupRes.data || rollupRes).rollups || {} : {});
      setUnlinked(fam.unlinked || 0);
      setSuggestions(sug.suggestions || []);
    } catch {
      toast.error('Could not load families');
    }
  };

  useEffect(() => { loadFamilies(); }, []);

  return (
    <AppLayout>
      <div className="px-4 md:px-8 py-5 border-b border-stone-100 bg-card">
        <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
          <Link to="/customers" className="hover:text-[hsl(var(--success))]">Customers</Link>
          <span>/</span>
          <span>Families &amp; Communities</span>
        </div>
        <h1 className="font-display font-bold text-xl text-stone-900 dark:text-stone-100 mt-1 flex items-center gap-2">
          <Users size={20} /> Families &amp; Communities
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          One WhatsApp message per family. Religion and caste for targeted campaigns.
        </p>
        <div className="flex gap-2 mt-3">
          {[
            ['families', 'Families'],
            ['communities', 'Religion & Caste'],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                tab === key
                  ? 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))]'
                  : 'bg-white border-stone-200 text-stone-600 dark:text-stone-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {tab === 'families' ? (
          <FamiliesTab
            families={families}
            rollups={rollups}
            unlinked={unlinked}
            suggestions={suggestions}
            onRefresh={loadFamilies}
            busy={busy}
            setBusy={setBusy}
          />
        ) : (
          <CommunitiesTab busy={busy} setBusy={setBusy} onChanged={loadFamilies} />
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
