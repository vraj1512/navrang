import React, { useState, useEffect, useRef } from 'react';
import { get, post, put, del } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';

/* ─── Design tokens — mirrors CommandCenter tok() ────────────────────────── */
function tok(mode) {
  if (mode === 'dark') return {
    bg: '#0F172A', card: '#1E293B', cardBorder: 'rgba(255,255,255,.07)',
    rule: 'rgba(255,255,255,.08)', ruleSoft: 'rgba(255,255,255,.04)',
    ink: '#F8FAFC', inkSoft: '#CBD5E1', inkMute: '#94A3B8', inkFaint: '#64748B',
    accent: '#10B981', accentSoft: 'rgba(16,185,129,.12)',
    amber: '#FBBF24', amberSoft: 'rgba(245,158,11,.15)',
    danger: '#F87171', dangerSoft: 'rgba(248,113,113,.12)',
    blue: '#60A5FA', blueSoft: 'rgba(96,165,250,.15)',
    input: '#0F172A', inputBorder: 'rgba(255,255,255,.10)',
    headerBg: 'rgba(15,23,42,.95)',
    mono: '#34D399',
  };
  return {
    bg: '#F1F5F9', card: '#FFFFFF', cardBorder: '#E2E8F0',
    rule: '#E2E8F0', ruleSoft: '#F8FAFC',
    ink: '#0F172A', inkSoft: '#374151', inkMute: '#64748B', inkFaint: '#94A3B8',
    accent: '#059669', accentSoft: '#ECFDF5',
    amber: '#D97706', amberSoft: '#FFFBEB',
    danger: '#DC2626', dangerSoft: '#FEF2F2',
    blue: '#2563EB', blueSoft: '#EFF6FF',
    input: '#FFFFFF', inputBorder: '#D1D5DB',
    headerBg: 'rgba(241,245,249,.95)',
    mono: '#047857',
  };
}

const PURITY_LABELS = { '916': '916 · 22K', '833': '833 · 20K', '750': '750 · 18K' };
const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const CENTRE_LABELS = { VAB: 'VAB', SHREEJI: 'SHREEJI', OTHER: 'Other' };

function getTodayDate() {
  return new Date().toISOString().split('T')[0];
}

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

const EMPTY_FORM = {
  huid: '', weight_grams: '', purity: '', category: '', centre: '', issue_date: getTodayDate(), notes: '',
};

export default function HUIDManager() {
  /* ── Theme ──────────────────────────────────────────────────────────────── */
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem('cc_theme') || 'light'; } catch { return 'light'; }
  });
  const t = tok(mode);

  function toggleMode() {
    const next = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    try { localStorage.setItem('cc_theme', next); } catch {}
  }

  /* ── Data state ─────────────────────────────────────────────────────────── */
  const [entries, setEntries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [formErrors, setFormErrors] = useState({});

  // Category autocomplete
  const [catSuggestions, setCatSuggestions] = useState([]);
  const [showCatDrop, setShowCatDrop] = useState(false);
  const [catHighlight, setCatHighlight] = useState(-1);
  const catRef = useRef(null);

  // Filters
  const [search, setSearch] = useState('');
  const [filterPurity, setFilterPurity] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterCentre, setFilterCentre] = useState('All');

  // Pagination
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  // Edit / delete
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  /* ── Load ───────────────────────────────────────────────────────────────── */
  useEffect(() => { fetchData(); }, []);

  async function fetchData() {
    setLoading(true);
    try {
      const [entriesRes, catsRes] = await Promise.all([
        get('/huid-entries', { params: { page_size: 500 } }),
        get('/huid-entries/categories'),
      ]);
      setEntries(entriesRes.entries || []);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
    } catch {
      toast.error('Failed to load HUID entries');
    } finally {
      setLoading(false);
    }
  }

  /* ── Validate ───────────────────────────────────────────────────────────── */
  function validateForm(f) {
    const errors = {};
    if (!f.huid || !/^[A-Z0-9]{6}$/.test(f.huid.toUpperCase()))
      errors.huid = 'HUID must be exactly 6 alphanumeric characters';
    if (!f.weight_grams || parseFloat(f.weight_grams) <= 0)
      errors.weight_grams = 'Weight must be greater than 0';
    if (!f.purity) errors.purity = 'Select a purity';
    if (!f.category?.trim()) errors.category = 'Category is required';
    if (!f.issue_date) errors.issue_date = 'Date is required';
    return errors;
  }

  /* ── Add ────────────────────────────────────────────────────────────────── */
  async function handleAdd(e) {
    e.preventDefault();
    const errs = validateForm(form);
    if (Object.keys(errs).length > 0) { setFormErrors(errs); return; }
    setSaving(true);
    try {
      const payload = {
        huid: form.huid.toUpperCase(),
        weight_grams: parseFloat(form.weight_grams),
        purity: form.purity,
        category: form.category.trim(),
        centre: form.centre || null,
        issue_date: form.issue_date,
        notes: form.notes.trim() || null,
      };
      const created = await post('/huid-entries', payload);
      const newEntry = created.data || created;
      setEntries(prev => [newEntry, ...prev]);
      if (payload.category && !categories.includes(payload.category))
        setCategories(prev => [...prev, payload.category].sort());
      setForm({ ...EMPTY_FORM });
      setFormErrors({});
      toast.success(`HUID ${payload.huid} added`);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to add HUID entry');
    } finally {
      setSaving(false);
    }
  }

  /* ── Edit ───────────────────────────────────────────────────────────────── */
  function startEdit(entry) {
    setEditingId(entry.id);
    setEditForm({
      weight_grams: entry.weight_grams,
      purity: entry.purity,
      category: entry.category,
      centre: entry.centre || '',
      issue_date: entry.issue_date,
      notes: entry.notes || '',
    });
  }

  async function saveEdit(id) {
    try {
      const payload = {
        weight_grams: parseFloat(editForm.weight_grams),
        purity: editForm.purity,
        category: editForm.category,
        centre: editForm.centre || null,
        issue_date: editForm.issue_date,
        notes: editForm.notes || null,
      };
      const res = await put(`/huid-entries/${id}`, payload);
      const updated = res.data || res;
      setEntries(prev => prev.map(e => e.id === id ? { ...e, ...updated } : e));
      setEditingId(null);
      toast.success('Entry updated');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to update');
    }
  }

  function cancelEdit() { setEditingId(null); }

  /* ── Delete ─────────────────────────────────────────────────────────────── */
  async function confirmDelete(id) {
    try {
      await del(`/huid-entries/${id}`);
      setEntries(prev => prev.filter(e => e.id !== id));
      setDeleteConfirm(null);
      toast.success('Entry deleted');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to delete');
    }
  }

  /* ── Category autocomplete ──────────────────────────────────────────────── */
  function handleCatInput(val) {
    setForm(prev => ({ ...prev, category: val }));
    if (val.trim()) {
      setCatSuggestions(categories.filter(c => c.toLowerCase().includes(val.toLowerCase())));
      setShowCatDrop(true);
    } else {
      setShowCatDrop(false);
    }
    setCatHighlight(-1);
  }

  function selectCat(cat) {
    setForm(prev => ({ ...prev, category: cat }));
    setShowCatDrop(false);
    setCatSuggestions([]);
  }

  function handleCatKeyDown(e) {
    if (!showCatDrop) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setCatHighlight(h => Math.min(h + 1, catSuggestions.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCatHighlight(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && catHighlight >= 0) { e.preventDefault(); selectCat(catSuggestions[catHighlight]); }
    else if (e.key === 'Escape') { setShowCatDrop(false); }
  }

  useEffect(() => {
    function handleClickOutside(e) {
      if (catRef.current && !catRef.current.contains(e.target)) setShowCatDrop(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /* ── Filter + paginate ──────────────────────────────────────────────────── */
  const filtered = entries
    .filter(e => filterPurity === 'All' || e.purity === filterPurity)
    .filter(e => filterCategory === 'All' || e.category === filterCategory)
    .filter(e => filterCentre === 'All' || e.centre === filterCentre)
    .filter(e => (e.huid || '').includes(search.toUpperCase()));

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [search, filterPurity, filterCategory, filterCentre]);

  /* ── Shared input style ─────────────────────────────────────────────────── */
  const inputStyle = {
    width: '100%', background: t.input, border: `1px solid ${t.inputBorder}`,
    borderRadius: 12, padding: '10px 12px', fontSize: 14, color: t.ink,
    outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
  };
  const labelStyle = { fontSize: 11, fontWeight: 600, color: t.inkMute, marginBottom: 4, display: 'block', textTransform: 'uppercase', letterSpacing: '0.08em' };
  const errStyle = { fontSize: 11, color: t.danger, marginTop: 3 };
  const cardStyle = { background: t.card, border: `1px solid ${t.cardBorder}`, borderRadius: 16, overflow: 'hidden' };
  const btnPrimary = { background: t.accent, color: '#fff', border: 'none', borderRadius: 12, padding: '11px 16px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 };
  const btnSecondary = { background: t.ruleSoft, color: t.ink, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: '8px 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', flex: 1 };

  /* ── Purity pill buttons ─────────────────────────────────────────────────── */
  function PurityButtons({ value, onChange }) {
    return (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[['916', '916 · 22K'], ['833', '833 · 20K'], ['750', '750 · 18K']].map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(value === v ? '' : v)}
            style={{
              padding: '8px 16px', borderRadius: 12, fontSize: 13, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
              background: value === v ? t.amber : t.ruleSoft,
              color: value === v ? (mode === 'dark' ? '#1F1300' : '#1F1300') : t.inkSoft,
              border: `1.5px solid ${value === v ? t.amber : t.cardBorder}`,
            }}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }

  /* ── Centre pill buttons ────────────────────────────────────────────────── */
  function CentreButtons({ value, onChange }) {
    return (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {CENTRES.map(c => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(value === c ? '' : c)}
            style={{
              padding: '8px 16px', borderRadius: 12, fontSize: 13, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
              background: value === c ? t.accent : t.ruleSoft,
              color: value === c ? '#fff' : t.inkSoft,
              border: `1.5px solid ${value === c ? t.accent : t.cardBorder}`,
            }}
          >
            {CENTRE_LABELS[c]}
          </button>
        ))}
      </div>
    );
  }

  /* ── Render ─────────────────────────────────────────────────────────────── */
  return (
    <AppLayout>
      <div style={{ background: t.bg, minHeight: '100vh', fontFamily: '"Space Grotesk", system-ui, sans-serif', color: t.ink }}>

        {/* Sticky header */}
        <div style={{ position: 'sticky', top: 0, zIndex: 10, background: t.headerBg, backdropFilter: 'blur(8px)', borderBottom: `1px solid ${t.rule}`, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20 }}>🏷</span>
          <span style={{ fontWeight: 700, fontSize: 17 }}>HUID Manager</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: t.inkMute }}>{entries.length} entries</span>
          {/* Theme toggle */}
          <button
            onClick={toggleMode}
            title={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            style={{ background: t.ruleSoft, border: `1px solid ${t.cardBorder}`, borderRadius: 8, padding: '5px 10px', color: t.inkMute, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {mode === 'dark' ? '☀' : '☾'}
          </button>
        </div>

        <div style={{ padding: 16, maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* ── Add Form ── */}
          <div style={cardStyle}>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${t.rule}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.14em', color: t.accent }}>
                Add New Entry
              </span>
            </div>
            <form onSubmit={handleAdd} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>

              {/* HUID + Weight */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={labelStyle}>HUID Number *</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      value={form.huid}
                      onChange={e => {
                        const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
                        setForm(prev => ({ ...prev, huid: v }));
                        if (formErrors.huid) setFormErrors(prev => ({ ...prev, huid: null }));
                      }}
                      maxLength={6}
                      placeholder="AB1234"
                      style={{ ...inputStyle, paddingRight: 36, fontFamily: 'monospace', fontWeight: 700 }}
                    />
                    <span style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: t.inkFaint }}>
                      {form.huid.length}/6
                    </span>
                  </div>
                  {formErrors.huid && <p style={errStyle}>{formErrors.huid}</p>}
                </div>
                <div>
                  <label style={labelStyle}>Weight (g) *</label>
                  <input
                    type="number" step="0.001" min="0.001"
                    value={form.weight_grams}
                    onChange={e => {
                      setForm(prev => ({ ...prev, weight_grams: e.target.value }));
                      if (formErrors.weight_grams) setFormErrors(prev => ({ ...prev, weight_grams: null }));
                    }}
                    placeholder="5.250"
                    style={inputStyle}
                  />
                  {formErrors.weight_grams && <p style={errStyle}>{formErrors.weight_grams}</p>}
                </div>
              </div>

              {/* Purity */}
              <div>
                <label style={labelStyle}>Purity *</label>
                <PurityButtons
                  value={form.purity}
                  onChange={v => {
                    setForm(prev => ({ ...prev, purity: v }));
                    if (formErrors.purity) setFormErrors(prev => ({ ...prev, purity: null }));
                  }}
                />
                {formErrors.purity && <p style={errStyle}>{formErrors.purity}</p>}
              </div>

              {/* Date */}
              <div>
                <label style={labelStyle}>Date *</label>
                <input
                  type="date"
                  value={form.issue_date}
                  onChange={e => setForm(prev => ({ ...prev, issue_date: e.target.value }))}
                  style={{ ...inputStyle, colorScheme: mode === 'dark' ? 'dark' : 'light' }}
                />
                {formErrors.issue_date && <p style={errStyle}>{formErrors.issue_date}</p>}
              </div>

              {/* Hallmarking Centre */}
              <div>
                <label style={labelStyle}>Hallmarking Centre</label>
                <CentreButtons
                  value={form.centre}
                  onChange={v => setForm(prev => ({ ...prev, centre: v }))}
                />
              </div>

              {/* Category */}
              <div ref={catRef} style={{ position: 'relative' }}>
                <label style={labelStyle}>Category *</label>
                <input
                  value={form.category}
                  onChange={e => handleCatInput(e.target.value)}
                  onKeyDown={handleCatKeyDown}
                  onFocus={() => { if (form.category.trim() && catSuggestions.length) setShowCatDrop(true); }}
                  placeholder="Rings, Chains, Bangles..."
                  autoComplete="off"
                  style={inputStyle}
                />
                {formErrors.category && <p style={errStyle}>{formErrors.category}</p>}
                {showCatDrop && catSuggestions.length > 0 && (
                  <ul style={{ position: 'absolute', zIndex: 20, width: '100%', background: t.card, border: `1px solid ${t.cardBorder}`, borderRadius: 12, marginTop: 4, maxHeight: 144, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,.18)', listStyle: 'none', padding: 4, margin: 0 }}>
                    {catSuggestions.map((cat, i) => (
                      <li
                        key={cat}
                        onMouseDown={() => selectCat(cat)}
                        style={{ padding: '8px 12px', cursor: 'pointer', borderRadius: 8, fontSize: 13, background: i === catHighlight ? t.accent : 'transparent', color: i === catHighlight ? '#fff' : t.ink }}
                      >
                        {cat}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Notes */}
              <div>
                <label style={labelStyle}>Notes (optional)</label>
                <input
                  value={form.notes}
                  onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional notes..."
                  style={inputStyle}
                />
              </div>

              <button type="submit" disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.6 : 1 }}>
                <span style={{ fontSize: 16 }}>+</span>
                {saving ? 'Adding...' : 'Add HUID Entry'}
              </button>
            </form>
          </div>

          {/* ── Filter bar ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Search */}
            <div style={{ position: 'relative' }}>
              <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: t.inkMute, fontSize: 14 }}>🔍</span>
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search HUID number..."
                style={{ ...inputStyle, paddingLeft: 36 }}
              />
            </div>
            {/* Purity filter buttons */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[['All', 'All Purities'], ['916', '916 · 22K'], ['833', '833 · 20K'], ['750', '750 · 18K']].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFilterPurity(v)}
                  style={{
                    padding: '7px 14px', borderRadius: 10, fontSize: 12, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
                    background: filterPurity === v ? t.amber : t.ruleSoft,
                    color: filterPurity === v ? '#1F1300' : t.inkSoft,
                    border: `1.5px solid ${filterPurity === v ? t.amber : t.cardBorder}`,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Filter selects */}
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
              {[
                { val: filterCentre, set: setFilterCentre, opts: [['All', 'All Centres'], ['VAB', 'VAB'], ['SHREEJI', 'SHREEJI'], ['OTHER', 'Other']] },
              ].map((f, i) => (
                <select key={i} value={f.val} onChange={e => f.set(e.target.value)} style={{ ...inputStyle, width: 'auto', flexShrink: 0, padding: '8px 10px', appearance: 'auto' }}>
                  {f.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              ))}
              <select
                value={filterCategory}
                onChange={e => setFilterCategory(e.target.value)}
                style={{ ...inputStyle, width: 'auto', flexShrink: 0, padding: '8px 10px', appearance: 'auto' }}
              >
                <option value="All">All Categories</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          {/* ── Loading ── */}
          {loading && (
            <div style={{ textAlign: 'center', padding: '48px 0', color: t.inkMute, fontSize: 14 }}>
              Loading HUID entries...
            </div>
          )}

          {/* ── Entry list ── */}
          {!loading && (
            <>
              {visible.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 0', color: t.inkMute, fontSize: 14 }}>
                  {entries.length === 0
                    ? 'No HUID entries yet. Add your first entry above.'
                    : 'No entries match your filters.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {visible.map(entry => (
                    <div key={entry.id} style={cardStyle}>

                      {editingId === entry.id && isAdmin ? (
                        /* ── Edit card ── */
                        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em', color: t.inkMute }}>
                            Editing {entry.huid}
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                            <div>
                              <label style={labelStyle}>Weight (g)</label>
                              <input type="number" step="0.001" min="0.001" value={editForm.weight_grams} onChange={e => setEditForm(p => ({ ...p, weight_grams: e.target.value }))} style={inputStyle} />
                            </div>
                            <div style={{ gridColumn: 'span 2' }}>
                              <label style={labelStyle}>Purity</label>
                              <PurityButtons
                                value={editForm.purity}
                                onChange={v => setEditForm(p => ({ ...p, purity: v }))}
                              />
                            </div>
                            <div>
                              <label style={labelStyle}>Category</label>
                              <input value={editForm.category} onChange={e => setEditForm(p => ({ ...p, category: e.target.value }))} style={inputStyle} />
                            </div>
                            <div>
                              <label style={labelStyle}>Date</label>
                              <input type="date" value={editForm.issue_date} onChange={e => setEditForm(p => ({ ...p, issue_date: e.target.value }))} style={{ ...inputStyle, colorScheme: mode === 'dark' ? 'dark' : 'light' }} />
                            </div>
                          </div>
                          <div>
                            <label style={labelStyle}>Hallmarking Centre</label>
                            <CentreButtons value={editForm.centre} onChange={v => setEditForm(p => ({ ...p, centre: v }))} />
                          </div>
                          <div>
                            <label style={labelStyle}>Notes</label>
                            <input value={editForm.notes} onChange={e => setEditForm(p => ({ ...p, notes: e.target.value }))} style={inputStyle} />
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button onClick={() => saveEdit(entry.id)} style={{ ...btnSecondary, background: t.accent, color: '#fff', border: 'none' }}>Save</button>
                            <button onClick={cancelEdit} style={btnSecondary}>Cancel</button>
                          </div>
                        </div>

                      ) : deleteConfirm === entry.id ? (
                        /* ── Delete confirm ── */
                        <div style={{ padding: 16, background: t.dangerSoft, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13, color: t.danger, flex: 1 }}>
                            Delete HUID <strong>{entry.huid}</strong>?
                          </span>
                          <button onClick={() => confirmDelete(entry.id)} style={{ background: t.danger, color: '#fff', border: 'none', borderRadius: 10, padding: '7px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                            Delete
                          </button>
                          <button onClick={() => setDeleteConfirm(null)} style={btnSecondary}>
                            Cancel
                          </button>
                        </div>

                      ) : (
                        /* ── View card ── */
                        <div style={{ padding: 16 }}>
                          {/* Top: HUID + badges */}
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                            <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 18, color: t.mono, letterSpacing: '0.08em' }}>
                              {entry.huid}
                            </span>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              <span style={{ background: t.amberSoft, color: t.amber, padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 700 }}>
                                {PURITY_LABELS[entry.purity] || entry.purity}
                              </span>
                              {entry.centre && (
                                <span style={{ background: t.blueSoft, color: t.blue, padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 700 }}>
                                  {CENTRE_LABELS[entry.centre] || entry.centre}
                                </span>
                              )}
                            </div>
                          </div>
                          {/* Middle: weight · category · date */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 13 }}>
                            <span style={{ fontWeight: 700, color: t.ink }}>{entry.weight_grams}g</span>
                            <span style={{ color: t.inkFaint }}>·</span>
                            <span style={{ color: t.inkSoft }}>{entry.category}</span>
                            <span style={{ color: t.inkFaint }}>·</span>
                            <span style={{ color: t.inkMute, fontSize: 12 }}>{fmtDate(entry.issue_date)}</span>
                          </div>
                          {/* Notes */}
                          {entry.notes && (
                            <p style={{ fontSize: 12, color: t.inkMute, marginTop: 6, fontStyle: 'italic' }}>
                              {entry.notes.length > 80 ? entry.notes.slice(0, 80) + '…' : entry.notes}
                            </p>
                          )}
                          {/* Admin actions */}
                          {isAdmin && (
                            <div style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${t.rule}` }}>
                              <button onClick={() => startEdit(entry)} style={{ ...btnSecondary, flex: 'unset', padding: '6px 14px', fontSize: 12 }}>
                                ✎ Edit
                              </button>
                              <button onClick={() => setDeleteConfirm(entry.id)} style={{ ...btnSecondary, flex: 'unset', padding: '6px 14px', fontSize: 12, color: t.danger, borderColor: t.danger + '44' }}>
                                🗑 Delete
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '8px 0' }}>
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    style={{ background: t.ruleSoft, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: '8px 14px', color: t.ink, cursor: page === 1 ? 'not-allowed' : 'pointer', opacity: page === 1 ? 0.35 : 1, fontFamily: 'inherit', fontSize: 16 }}
                  >
                    ‹
                  </button>
                  <span style={{ fontSize: 13, color: t.inkMute }}>Page {page} of {totalPages}</span>
                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    style={{ background: t.ruleSoft, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: '8px 14px', color: t.ink, cursor: page === totalPages ? 'not-allowed' : 'pointer', opacity: page === totalPages ? 0.35 : 1, fontFamily: 'inherit', fontSize: 16 }}
                  >
                    ›
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
