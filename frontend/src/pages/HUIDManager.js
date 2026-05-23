import React, { useState, useEffect, useRef } from 'react';
import { get, post, put, del } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Tag, Plus, Search, Pencil, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';

const PURITY_LABELS = { '916': '916 (22K)', '833': '833 (20K)', '750': '750 (18K)' };
const CENTRES = ['VAB', 'SHREEJI', 'OTHER'];
const CENTRE_LABELS = { VAB: 'VAB', SHREEJI: 'SHREEJI', OTHER: 'Other' };

function getTodayDate() {
  return new Date().toISOString().split('T')[0];
}

const EMPTY_FORM = {
  huid: '', weight_grams: '', purity: '', category: '', centre: '', issue_date: getTodayDate(), notes: '',
};

export default function HUIDManager() {
  const [entries, setEntries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Add form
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

  // Edit
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});

  // Delete confirmation
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  // ── Data loading ──────────────────────────────────────────────────────────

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

  // ── Form validation ───────────────────────────────────────────────────────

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

  // ── Add form submit ───────────────────────────────────────────────────────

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
      if (payload.category && !categories.includes(payload.category)) {
        setCategories(prev => [...prev, payload.category].sort());
      }
      setForm({ ...EMPTY_FORM });
      setFormErrors({});
      toast.success(`HUID ${payload.huid} added`);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to add HUID entry');
    } finally {
      setSaving(false);
    }
  }

  // ── Inline edit ───────────────────────────────────────────────────────────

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

  // ── Delete ────────────────────────────────────────────────────────────────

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

  // ── Category autocomplete ─────────────────────────────────────────────────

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

  // ── Filter + paginate ─────────────────────────────────────────────────────

  const filtered = entries
    .filter(e => filterPurity === 'All' || e.purity === filterPurity)
    .filter(e => filterCategory === 'All' || e.category === filterCategory)
    .filter(e => filterCentre === 'All' || e.centre === filterCentre)
    .filter(e => (e.huid || '').includes(search.toUpperCase()));

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [search, filterPurity, filterCategory, filterCentre]);

  // ── Centre pill button helper ─────────────────────────────────────────────

  function CentreButtons({ value, onChange }) {
    return (
      <div className="flex gap-2 flex-wrap">
        {CENTRES.map(c => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(value === c ? '' : c)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors border ${
              value === c
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-slate-700 border-slate-600 text-slate-300 hover:border-emerald-500 hover:text-white'
            }`}
          >
            {CENTRE_LABELS[c]}
          </button>
        ))}
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-900 text-white">

      {/* Sticky header */}
      <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-3 flex items-center gap-3">
        <Tag className="text-emerald-400 shrink-0" size={20} />
        <h1 className="text-lg font-bold">HUID Manager</h1>
        <span className="ml-auto text-xs text-slate-500">{entries.length} entries</span>
      </div>

      <div className="p-4 space-y-4 max-w-4xl mx-auto">

        {/* ── Add Form ── */}
        <div className="bg-slate-800 rounded-2xl p-4">
          <h2 className="text-base font-semibold mb-4 text-emerald-400">Add New Entry</h2>
          <form onSubmit={handleAdd} className="space-y-4">

            {/* Row 1: HUID + Weight */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 mb-1 block">HUID Number *</label>
                <div className="relative">
                  <input
                    value={form.huid}
                    onChange={e => {
                      const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
                      setForm(prev => ({ ...prev, huid: v }));
                      if (formErrors.huid) setFormErrors(prev => ({ ...prev, huid: null }));
                    }}
                    maxLength={6}
                    placeholder="AB1234"
                    className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 pr-9"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">
                    {form.huid.length}/6
                  </span>
                </div>
                {formErrors.huid && <p className="text-red-400 text-xs mt-1">{formErrors.huid}</p>}
              </div>

              <div>
                <label className="text-xs text-slate-400 mb-1 block">Weight (g) *</label>
                <input
                  type="number" step="0.001" min="0.001"
                  value={form.weight_grams}
                  onChange={e => {
                    setForm(prev => ({ ...prev, weight_grams: e.target.value }));
                    if (formErrors.weight_grams) setFormErrors(prev => ({ ...prev, weight_grams: null }));
                  }}
                  placeholder="5.250"
                  className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {formErrors.weight_grams && <p className="text-red-400 text-xs mt-1">{formErrors.weight_grams}</p>}
              </div>
            </div>

            {/* Row 2: Purity + Date */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400 mb-1 block">Purity *</label>
                <select
                  value={form.purity}
                  onChange={e => {
                    setForm(prev => ({ ...prev, purity: e.target.value }));
                    if (formErrors.purity) setFormErrors(prev => ({ ...prev, purity: null }));
                  }}
                  className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Select purity</option>
                  <option value="916">916 (22K)</option>
                  <option value="833">833 (20K)</option>
                  <option value="750">750 (18K)</option>
                </select>
                {formErrors.purity && <p className="text-red-400 text-xs mt-1">{formErrors.purity}</p>}
              </div>

              <div>
                <label className="text-xs text-slate-400 mb-1 block">Date *</label>
                <input
                  type="date"
                  value={form.issue_date}
                  onChange={e => setForm(prev => ({ ...prev, issue_date: e.target.value }))}
                  className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {formErrors.issue_date && <p className="text-red-400 text-xs mt-1">{formErrors.issue_date}</p>}
              </div>
            </div>

            {/* Row 3: Hallmarking Centre (full width) */}
            <div>
              <label className="text-xs text-slate-400 mb-2 block">Hallmarking Centre</label>
              <CentreButtons
                value={form.centre}
                onChange={v => setForm(prev => ({ ...prev, centre: v }))}
              />
            </div>

            {/* Row 4: Category (full width) */}
            <div ref={catRef} className="relative">
              <label className="text-xs text-slate-400 mb-1 block">Category *</label>
              <input
                value={form.category}
                onChange={e => handleCatInput(e.target.value)}
                onKeyDown={handleCatKeyDown}
                onFocus={() => { if (form.category.trim() && catSuggestions.length) setShowCatDrop(true); }}
                placeholder="Rings, Chains, Bangles..."
                autoComplete="off"
                className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {formErrors.category && <p className="text-red-400 text-xs mt-1">{formErrors.category}</p>}
              {showCatDrop && catSuggestions.length > 0 && (
                <ul className="absolute z-20 w-full bg-slate-700 border border-slate-600 rounded-xl mt-1 max-h-36 overflow-y-auto shadow-xl">
                  {catSuggestions.map((cat, i) => (
                    <li
                      key={cat}
                      onMouseDown={() => selectCat(cat)}
                      className={`px-3 py-2 cursor-pointer text-sm ${i === catHighlight ? 'bg-emerald-600' : 'hover:bg-slate-600'}`}
                    >
                      {cat}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Row 5: Notes (full width) */}
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Notes (optional)</label>
              <input
                value={form.notes}
                onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Optional notes..."
                className="w-full bg-slate-700 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-50 text-white px-5 py-3 rounded-xl text-sm font-semibold transition-colors"
            >
              <Plus size={16} />
              {saving ? 'Adding...' : 'Add HUID Entry'}
            </button>
          </form>
        </div>

        {/* ── Filter bar ── */}
        <div className="space-y-2">
          {/* Search */}
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search HUID number..."
              className="w-full bg-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Filter pills row */}
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            <select
              value={filterPurity}
              onChange={e => setFilterPurity(e.target.value)}
              className="shrink-0 bg-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="All">All Purities</option>
              <option value="916">916 (22K)</option>
              <option value="833">833 (20K)</option>
              <option value="750">750 (18K)</option>
            </select>
            <select
              value={filterCentre}
              onChange={e => setFilterCentre(e.target.value)}
              className="shrink-0 bg-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="All">All Centres</option>
              <option value="VAB">VAB</option>
              <option value="SHREEJI">SHREEJI</option>
              <option value="OTHER">Other</option>
            </select>
            <select
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
              className="shrink-0 bg-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="All">All Categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        {/* ── Loading ── */}
        {loading && (
          <div className="text-center py-16 text-slate-400 text-sm">Loading HUID entries...</div>
        )}

        {/* ── Entry list ── */}
        {!loading && (
          <>
            {visible.length === 0 ? (
              <div className="text-center py-16 text-slate-400 text-sm">
                {entries.length === 0
                  ? 'No HUID entries yet. Add your first entry above.'
                  : 'No entries match your filters.'}
              </div>
            ) : (
              <div className="space-y-2">
                {visible.map(entry => (
                  <div key={entry.id} className="bg-slate-800 rounded-2xl overflow-hidden">

                    {editingId === entry.id && isAdmin ? (
                      /* ── Edit card ── */
                      <div className="p-4 space-y-3">
                        <p className="text-xs text-slate-400 font-medium uppercase tracking-wide">
                          Editing {entry.huid}
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs text-slate-400 mb-1 block">Weight (g)</label>
                            <input
                              type="number" step="0.001" min="0.001"
                              value={editForm.weight_grams}
                              onChange={e => setEditForm(p => ({ ...p, weight_grams: e.target.value }))}
                              className="w-full bg-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-slate-400 mb-1 block">Purity</label>
                            <select
                              value={editForm.purity}
                              onChange={e => setEditForm(p => ({ ...p, purity: e.target.value }))}
                              className="w-full bg-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                              <option value="916">916 (22K)</option>
                              <option value="833">833 (20K)</option>
                              <option value="750">750 (18K)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-xs text-slate-400 mb-1 block">Category</label>
                            <input
                              value={editForm.category}
                              onChange={e => setEditForm(p => ({ ...p, category: e.target.value }))}
                              className="w-full bg-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-slate-400 mb-1 block">Date</label>
                            <input
                              type="date"
                              value={editForm.issue_date}
                              onChange={e => setEditForm(p => ({ ...p, issue_date: e.target.value }))}
                              className="w-full bg-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs text-slate-400 mb-2 block">Hallmarking Centre</label>
                          <CentreButtons
                            value={editForm.centre}
                            onChange={v => setEditForm(p => ({ ...p, centre: v }))}
                          />
                        </div>
                        <div>
                          <label className="text-xs text-slate-400 mb-1 block">Notes</label>
                          <input
                            value={editForm.notes}
                            onChange={e => setEditForm(p => ({ ...p, notes: e.target.value }))}
                            className="w-full bg-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => saveEdit(entry.id)}
                            className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2 rounded-xl text-sm font-medium"
                          >
                            Save
                          </button>
                          <button
                            onClick={cancelEdit}
                            className="flex-1 bg-slate-700 hover:bg-slate-600 text-white py-2 rounded-xl text-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>

                    ) : deleteConfirm === entry.id ? (
                      /* ── Delete confirm ── */
                      <div className="p-4 bg-red-900/20 flex items-center gap-3 flex-wrap">
                        <span className="text-sm text-red-300 flex-1">
                          Delete HUID <strong>{entry.huid}</strong>?
                        </span>
                        <button
                          onClick={() => confirmDelete(entry.id)}
                          className="bg-red-600 hover:bg-red-500 text-white px-4 py-1.5 rounded-xl text-sm font-medium"
                        >
                          Delete
                        </button>
                        <button
                          onClick={() => setDeleteConfirm(null)}
                          className="bg-slate-700 hover:bg-slate-600 text-white px-4 py-1.5 rounded-xl text-sm"
                        >
                          Cancel
                        </button>
                      </div>

                    ) : (
                      /* ── View card (mobile-first) ── */
                      <div className="p-4">
                        {/* Top row: HUID code + badges */}
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <span className="font-mono font-bold text-emerald-400 text-lg tracking-wide">
                            {entry.huid}
                          </span>
                          <div className="flex gap-1.5 flex-wrap justify-end">
                            <span className="bg-amber-900/40 text-amber-300 px-2 py-0.5 rounded-full text-xs font-medium">
                              {PURITY_LABELS[entry.purity] || entry.purity}
                            </span>
                            {entry.centre && (
                              <span className="bg-blue-900/40 text-blue-300 px-2 py-0.5 rounded-full text-xs font-medium">
                                {CENTRE_LABELS[entry.centre] || entry.centre}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Middle row: weight · category · date */}
                        <div className="flex items-center gap-2 text-sm flex-wrap">
                          <span className="font-semibold text-white">{entry.weight_grams}g</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">{entry.category}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400 text-xs">{entry.issue_date}</span>
                        </div>

                        {/* Notes */}
                        {entry.notes && (
                          <p className="text-xs text-slate-500 mt-1.5 italic">
                            {entry.notes.length > 80 ? entry.notes.slice(0, 80) + '…' : entry.notes}
                          </p>
                        )}

                        {/* Admin actions */}
                        {isAdmin && (
                          <div className="flex gap-2 mt-3 pt-3 border-t border-slate-700">
                            <button
                              onClick={() => startEdit(entry)}
                              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-emerald-400 bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-xl transition-colors"
                            >
                              <Pencil size={12} /> Edit
                            </button>
                            <button
                              onClick={() => setDeleteConfirm(entry.id)}
                              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-400 bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-xl transition-colors"
                            >
                              <Trash2 size={12} /> Delete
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
              <div className="flex items-center justify-center gap-4 py-2">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="p-2 rounded-xl hover:bg-slate-800 disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft size={20} />
                </button>
                <span className="text-sm text-slate-400">Page {page} of {totalPages}</span>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="p-2 rounded-xl hover:bg-slate-800 disabled:opacity-30 transition-colors"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
