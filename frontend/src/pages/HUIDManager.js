import React, { useState, useEffect, useRef } from 'react';
import { Search, Pencil, Trash2, ChevronLeft, ChevronRight, Plus, ShieldCheck, ShieldAlert, ShieldX, CheckCircle2 } from 'lucide-react';
import { get, getApiErrorMessage, post, put, del } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import { BisBadge, BisDetailModal, BisFormResult } from '../components/huid/BisVerification';
import BisPortalCard from '../components/huid/BisPortalCard';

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

/* ── Purity pill buttons (amber when selected) ────────────────────────────── */
function PurityButtons({ value, onChange, disabled = false }) {
  return (
    <div className={`flex gap-2 flex-wrap ${disabled ? 'opacity-40 pointer-events-none' : ''}`}>
      {[['916', '916 · 22K'], ['833', '833 · 20K'], ['750', '750 · 18K']].map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(value === v ? '' : v)}
          className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-colors ${
            value === v
              ? 'bg-[#B58A3A] border-[#D9C9A8] dark:border-[#4A3D2A] text-white'
              : 'bg-white border-stone-200 text-stone-700 dark:text-stone-300 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* ── Centre pill buttons (emerald when selected) ──────────────────────────── */
function CentreButtons({ value, onChange, disabled = false }) {
  return (
    <div className={`flex gap-2 flex-wrap ${disabled ? 'opacity-40 pointer-events-none' : ''}`}>
      {CENTRES.map(c => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(value === c ? '' : c)}
          className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-colors ${
            value === c
              ? 'bg-[hsl(var(--success))] border-[hsl(var(--success)/0.3)] text-white'
              : 'bg-white border-stone-200 text-stone-700 dark:text-stone-300 hover:border-[hsl(var(--success)/0.3)]'
          }`}
        >
          {CENTRE_LABELS[c]}
        </button>
      ))}
    </div>
  );
}

export default function HUIDManager() {
  /* ── Data state ─────────────────────────────────────────────────────────── */
  const [entries, setEntries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  /* HUID duplicate detection */
  const [huidStatus, setHuidStatus] = useState(null); // null | 'checking' | 'new' | 'duplicate'
  const huidCheckTimer = useRef(null);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [formErrors, setFormErrors] = useState({});

  /* Category autocomplete */
  const [catSuggestions, setCatSuggestions] = useState([]);
  const [showCatDrop, setShowCatDrop] = useState(false);
  const [catHighlight, setCatHighlight] = useState(-1);
  const catRef = useRef(null);

  /* Filters */
  const [search, setSearch] = useState('');
  const [filterPurity, setFilterPurity] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterCentre, setFilterCentre] = useState('All');
  const [filterWeight, setFilterWeight] = useState('');
  const [filterWeightOp, setFilterWeightOp] = useState('');   // '<' | '=' | '>'
  const [sortOrder, setSortOrder] = useState('weight_asc');   // 'weight_asc' | 'weight_desc' | 'date_desc'

  /* Pagination */
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  /* Edit / delete */
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  /* BIS live verification */
  const [bisChecking, setBisChecking] = useState(false);      // form verify in flight
  const [bisResult, setBisResult] = useState(null);           // form verify result
  const [bisOverride, setBisOverride] = useState(false);      // admin save-anyway on not-found
  const [detailHuid, setDetailHuid] = useState(null);         // detail modal target
  const [rowBusy, setRowBusy] = useState(null);               // HUID being verified from a row
  const [bulkRunning, setBulkRunning] = useState(false);
  const [alerts, setAlerts] = useState([]);

  const { user } = useAuth();
  const { currentFirmId } = useSecondFirm();
  const isAdmin = user?.role === 'admin';

  /* ── Load ───────────────────────────────────────────────────────────────── */
  const searchRefreshRef = useRef(null);
  useEffect(() => {
    fetchData();
    return () => clearTimeout(searchRefreshRef.current);
  }, []);
  useEffect(() => {
    if (!search.trim()) return undefined;
    clearTimeout(searchRefreshRef.current);
    searchRefreshRef.current = setTimeout(() => fetchData(search.trim()), 250);
    return () => clearTimeout(searchRefreshRef.current);
  }, [search]);

  async function fetchData(searchTerm = '') {
    setLoading(true);
    try {
      // Backend paginate_results silently caps page_size at 100 — walk pages
      // so the client-side filters/sort see the FULL registry, not the first 100.
      const params = (pageNo) => ({ page: pageNo, page_size: 100, ...(searchTerm ? { search: searchTerm } : {}) });
      const [firstRes, catsRes] = await Promise.all([
        get('/huid-entries', { params: params(1) }),
        get('/huid-entries/categories'),
      ]);
      const first = firstRes.data || firstRes;
      let allEntries = first.entries || [];
      const totalPages = Number(first.total_pages) || 1;
      for (let p = 2; p <= totalPages; p++) {
        const res = await get('/huid-entries', { params: params(p) });
        const d = res.data || res;
        allEntries = allEntries.concat(d.entries || []);
        if (!(d.entries || []).length) break;
      }
      const cData = catsRes.data || catsRes;
      setEntries(allEntries);
      setCategories(Array.isArray(cData) ? cData : []);
      // BIS status alerts (Sold/Melted/Damaged) - non-blocking
      try {
        const alertsRes = await get('/huid-entries/alerts');
        const aData = alertsRes.data || alertsRes;
        setAlerts(aData.alerts || []);
      } catch { /* alerts are advisory */ }
    } catch {
      toast.error('Failed to load HUID entries');
    } finally {
      setLoading(false);
    }
  }

  /* ── BIS live verification (F3/F6) ── */
  async function verifyFormHuid() {
    const code = form.huid.toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { toast.error('Enter all 6 HUID characters first'); return; }
    setBisChecking(true);
    setBisResult(null);
    setBisOverride(false);
    try {
      const res = await post(`/huid-entries/verify/${code}`);
      const d = res.data || res;
      setBisResult(d);
      if (d.found && d.bis) {
        const b = d.bis;
        // Autofill from BIS; only overwrite with values BIS actually carries.
        setForm(prev => ({
          ...prev,
          weight_grams: b.weight_grams != null ? String(b.weight_grams) : prev.weight_grams,
          purity: ['916', '833', '750'].includes(b.touch) ? b.touch : prev.purity,
          category: prev.category || (b.product || '').toUpperCase(),
          centre: b.centre || prev.centre,
          issue_date: b.hallmark_date || prev.issue_date,
        }));
        toast.success(`BIS verified: ${b.product || code}`);
        if (d.alert) toast.warning(`BIS says this piece is "${d.bis_status}"`);
      } else {
        toast.error(`BIS has no record of ${code}`);
      }
      applyRowVerification(code, d);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'BIS verification failed');
      setBisResult({ error: msg, huid: code });
      toast.error(msg);
    } finally {
      setBisChecking(false);
    }
  }

  function applyRowVerification(huid, d) {
    const summary = {
      found: d.found, checked_at: d.checked_at, mismatches: d.mismatches || [],
      bis_status: d.bis_status || '', has_images: d.has_images, alert: d.alert,
    };
    setEntries(prev => prev.map(e => e.huid === huid ? { ...e, verification: summary } : e));
  }

  async function verifyRow(huid) {
    setRowBusy(huid);
    try {
      const res = await post(`/huid-entries/verify/${huid}`);
      const d = res.data || res;
      applyRowVerification(huid, d);
      setDetailHuid({ huid, initial: d });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'BIS verification failed'));
    } finally {
      setRowBusy(null);
    }
  }

  async function bulkVerify() {
    setBulkRunning(true);
    try {
      // Backend picks up to 25 oldest-unverified entries per call; loop until done.
      let totalDone = 0;
      for (let round = 0; round < 20; round++) {
        const res = await post('/huid-entries/verify-bulk', {}, { timeout: 120000 });
        const d = res.data || res;
        const results = d.results || [];
        results.forEach(r => { if (r.ok) applyRowVerification(r.huid, r); });
        totalDone += results.length;
        if (results.length === 0) break;
        toast.info(`Verified ${totalDone} HUIDs with BIS…`);
      }
      toast.success(totalDone ? `BIS verification done: ${totalDone} HUIDs` : 'All entries already verified (fresh within 24h)');
      fetchData(search.trim());
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Bulk verification failed'));
    } finally {
      setBulkRunning(false);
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
    // F3: a code BIS says does not exist needs an explicit admin override.
    if (bisResult && bisResult.found === false && !(isAdmin && bisOverride)) {
      toast.error(isAdmin
        ? 'BIS has no record of this HUID. Tick "Save anyway" to override.'
        : 'BIS has no record of this HUID. Ask an admin to review.');
      return;
    }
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
      const createdRes = await post('/huid-entries', payload);
      const newEntry = createdRes.data || createdRes;
      setEntries(prev => [newEntry, ...prev]);
      if (payload.category && !categories.includes(payload.category))
        setCategories(prev => [...prev, payload.category].sort());
      setForm({ ...EMPTY_FORM });
      setFormErrors({});
      setBisResult(null);
      setBisOverride(false);
      toast.success(`HUID ${payload.huid} added`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to add HUID entry'));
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
      const updatedRes = await put(`/huid-entries/${id}`, payload);
      const updated = updatedRes.data || updatedRes;
      setEntries(prev => prev.map(e => e.id === id ? { ...e, ...updated } : e));
      setEditingId(null);
      toast.success('Entry updated');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update'));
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
      toast.error(getApiErrorMessage(err, 'Failed to delete'));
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

  // Cleanup HUID check timer on unmount
  useEffect(() => () => clearTimeout(huidCheckTimer.current), []);

  /* ── Filter + sort + paginate ───────────────────────────────────────────── */
  const wVal = parseFloat(filterWeight);
  const filtered = entries
    .filter(e => filterPurity === 'All' || e.purity === filterPurity)
    .filter(e => filterCategory === 'All' || e.category === filterCategory)
    .filter(e => filterCentre === 'All' || e.centre === filterCentre)
    .filter(e => (e.huid || '').includes(search.toUpperCase()))
    .filter(e => {
      if (!filterWeightOp || !filterWeight || isNaN(wVal)) return true;
      const w = parseFloat(e.weight_grams);
      if (filterWeightOp === '<') return w < wVal;
      if (filterWeightOp === '>') return w > wVal;
      if (filterWeightOp === '=') return Math.abs(w - wVal) < 0.001;
      return true;
    });

  const sorted = [...filtered].sort((a, b) => {
    if (sortOrder === 'weight_asc')  return a.weight_grams - b.weight_grams;
    if (sortOrder === 'weight_desc') return b.weight_grams - a.weight_grams;
    return (b.issue_date || '').localeCompare(a.issue_date || ''); // date_desc
  });

  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const visible = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [search, filterPurity, filterCategory, filterCentre, filterWeight, filterWeightOp, sortOrder]);

  /* ── Shared input class ─────────────────────────────────────────────────── */
  // All fields except HUID are locked until HUID is confirmed as new
  const fieldsLocked = huidStatus !== 'new';

  const inp = 'border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)] w-full bg-white';
  const inpLocked = `${inp} opacity-40 bg-stone-50 cursor-not-allowed`;
  const lbl = 'text-xs font-medium text-stone-500 dark:text-stone-400 mb-1 block';
  const err = 'text-xs text-destructive mt-1';

  /* ── Render ─────────────────────────────────────────────────────────────── */
  return (
    <AppLayout>
      <div className="bg-stone-50 min-h-screen">

        {/* ── Desktop header ── */}
        <div className="hidden md:flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-card">
          <div>
            <h1 className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">HUID Manager</h1>
            <p className="text-sm text-stone-500 dark:text-stone-400">{entries.length} entries</p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={bulkVerify}
              disabled={bulkRunning || loading || entries.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[hsl(var(--success))] text-white hover:opacity-90 disabled:opacity-50 transition-colors"
            >
              <ShieldCheck size={15} className={bulkRunning ? 'animate-pulse' : ''} />
              {bulkRunning ? 'Verifying with BIS…' : 'Verify all with BIS'}
            </button>
          )}
        </div>

        {/* ── Mobile header ── */}
        <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
          <span className="font-bold text-stone-900 dark:text-stone-100 text-base">HUID Manager</span>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={bulkVerify}
                disabled={bulkRunning || loading || entries.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[hsl(var(--success))] text-white disabled:opacity-50"
              >
                <ShieldCheck size={12} className={bulkRunning ? 'animate-pulse' : ''} />
                {bulkRunning ? 'BIS…' : 'Verify all'}
              </button>
            )}
            <span className="text-xs text-stone-500 dark:text-stone-400 bg-stone-100 px-2 py-1 rounded-full">{entries.length} entries</span>
          </div>
        </div>

        <div className="px-4 py-4 pb-24 md:pb-8 max-w-2xl mx-auto space-y-4">

          {/* ── BIS status alerts (F8) ── */}
          {alerts.length > 0 && (
            <div className="bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.25)] rounded-card p-4">
              <p className="text-sm font-bold text-destructive flex items-center gap-2 mb-1.5">
                <ShieldAlert size={15} /> {alerts.length} HUID{alerts.length !== 1 ? 's' : ''} flagged by BIS
              </p>
              {alerts.slice(0, 5).map(a => (
                <button
                  key={a.huid}
                  type="button"
                  onClick={() => setDetailHuid({ huid: a.huid })}
                  className="block text-xs text-destructive hover:underline"
                >
                  <span className="font-mono font-bold">{a.huid}</span> — BIS: {a.bis_status}
                  {a.stock ? ` · still on stock tag ${a.stock.tag_number} (${a.stock.status})` : ''}
                </button>
              ))}
              {alerts.length > 5 && <p className="text-xs text-destructive mt-1">+{alerts.length - 5} more</p>}
            </div>
          )}

          {/* ── BIS Portal weight recovery (admin) ── */}
          {isAdmin && <BisPortalCard />}

          {/* ── Add Form ── */}
          <div className="bg-card rounded-card border border-stone-100 shadow-card p-5">
            <div className="text-sm font-bold text-stone-900 dark:text-stone-100 mb-4 flex items-center gap-2">
              🏷 Add New Entry
            </div>
            <form onSubmit={handleAdd} className="space-y-4">

              {/* HUID + Weight */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl}>HUID Number *</label>
                  <div className="relative">
                    <input
                      value={form.huid}
                      onChange={e => {
                        const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
                        setForm(prev => ({ ...prev, huid: v }));
                        if (formErrors.huid) setFormErrors(prev => ({ ...prev, huid: null }));

                        // Reset check state on every change
                        setHuidStatus(null);
                        setBisResult(null);
                        setBisOverride(false);
                        clearTimeout(huidCheckTimer.current);

                        if (v.length === 6) {
                          setHuidStatus('checking');
                          huidCheckTimer.current = setTimeout(async () => {
                            try {
                              const res = await get(`/huid-entries/check/${v}`);
                              const d = res.data || res;
                              setHuidStatus(d.exists ? 'duplicate' : 'new');
                            } catch {
                              setHuidStatus(null); // silent fail — let user proceed
                            }
                          }, 400);
                        }
                      }}
                      maxLength={6}
                      placeholder="AB1234"
                      className={`${inp} pr-9 font-mono font-bold`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-500 dark:text-stone-400">
                      {form.huid.length}/6
                    </span>
                  </div>
                  {/* Duplicate check status */}
                  {huidStatus === 'checking' && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 flex items-center gap-1">
                      <span className="inline-block w-3 h-3 rounded-full border-2 border-stone-300 border-t-emerald-500 animate-spin" />
                      Checking...
                    </p>
                  )}
                  {huidStatus === 'new' && (
                    <p className="text-xs text-[hsl(var(--success))] font-medium mt-1 flex items-center gap-1"><CheckCircle2 size={12} className="flex-shrink-0" /> New — ready to add</p>
                  )}
                  {huidStatus === 'duplicate' && (
                    <p className="text-xs text-destructive font-medium mt-1 flex items-center gap-1"><ShieldX size={12} className="flex-shrink-0" /> Already exists in system</p>
                  )}
                  {!huidStatus && form.huid.length > 0 && form.huid.length < 6 && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Enter all 6 characters to continue</p>
                  )}
                  {formErrors.huid && <p className={err}>{formErrors.huid}</p>}
                  {/* F3: live BIS verification */}
                  {huidStatus === 'new' && (
                    <button
                      type="button"
                      onClick={verifyFormHuid}
                      disabled={bisChecking}
                      className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.18)] disabled:opacity-50 transition-colors"
                    >
                      <ShieldCheck size={13} className={bisChecking ? 'animate-pulse' : ''} />
                      {bisChecking ? 'Checking BIS…' : 'Verify with BIS'}
                    </button>
                  )}
                  <BisFormResult result={bisResult} />
                  {bisResult && bisResult.found === false && isAdmin && (
                    <label className="flex items-center gap-1.5 mt-1 text-xs text-stone-500 dark:text-stone-400">
                      <input type="checkbox" checked={bisOverride} onChange={e => setBisOverride(e.target.checked)} />
                      Save anyway (admin override)
                    </label>
                  )}
                </div>
                <div>
                  <label className={lbl}>Weight (g) *</label>
                  <input
                    type="number" step="0.001" min="0.001"
                    value={form.weight_grams}
                    disabled={fieldsLocked}
                    onChange={e => {
                      setForm(prev => ({ ...prev, weight_grams: e.target.value }));
                      if (formErrors.weight_grams) setFormErrors(prev => ({ ...prev, weight_grams: null }));
                    }}
                    placeholder="5.250"
                    className={fieldsLocked ? inpLocked : inp}
                  />
                  {formErrors.weight_grams && <p className={err}>{formErrors.weight_grams}</p>}
                </div>
              </div>

              {/* Purity */}
              <div>
                <label className={lbl}>Purity *</label>
                <PurityButtons
                  value={form.purity}
                  disabled={fieldsLocked}
                  onChange={v => {
                    setForm(prev => ({ ...prev, purity: v }));
                    if (formErrors.purity) setFormErrors(prev => ({ ...prev, purity: null }));
                  }}
                />
                {formErrors.purity && <p className={err}>{formErrors.purity}</p>}
              </div>

              {/* Date */}
              <div>
                <label className={lbl}>Date *</label>
                <input
                  type="date"
                  value={form.issue_date}
                  disabled={fieldsLocked}
                  onChange={e => setForm(prev => ({ ...prev, issue_date: e.target.value }))}
                  className={fieldsLocked ? inpLocked : inp}
                />
                {formErrors.issue_date && <p className={err}>{formErrors.issue_date}</p>}
              </div>

              {/* Hallmarking Centre */}
              <div>
                <label className={lbl}>Hallmarking Centre</label>
                <CentreButtons
                  value={form.centre}
                  disabled={fieldsLocked}
                  onChange={v => setForm(prev => ({ ...prev, centre: v }))}
                />
              </div>

              {/* Category with autocomplete */}
              <div ref={catRef} className="relative">
                <label className={lbl}>Category *</label>
                <input
                  value={form.category}
                  disabled={fieldsLocked}
                  onChange={e => !fieldsLocked && handleCatInput(e.target.value)}
                  onKeyDown={handleCatKeyDown}
                  onFocus={() => { if (!fieldsLocked && form.category.trim() && catSuggestions.length) setShowCatDrop(true); }}
                  placeholder="Rings, Chains, Bangles..."
                  autoComplete="off"
                  className={fieldsLocked ? inpLocked : inp}
                />
                {formErrors.category && <p className={err}>{formErrors.category}</p>}
                {showCatDrop && catSuggestions.length > 0 && (
                  <ul className="absolute z-20 w-full bg-card border border-stone-200 rounded-xl mt-1 max-h-40 overflow-y-auto shadow-lg list-none p-1 m-0">
                    {catSuggestions.map((cat, i) => (
                      <li
                        key={cat}
                        onMouseDown={() => selectCat(cat)}
                        className={`px-3 py-2 cursor-pointer text-sm rounded-lg ${
                          i === catHighlight ? 'bg-[hsl(var(--success))] text-white' : 'hover:bg-stone-50 text-stone-800 dark:text-stone-100'
                        }`}
                      >
                        {cat}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className={lbl}>Notes (optional)</label>
                <input
                  value={form.notes}
                  disabled={fieldsLocked}
                  onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional notes..."
                  className={fieldsLocked ? inpLocked : inp}
                />
              </div>

              <button
                type="submit"
                disabled={saving || fieldsLocked}
                className="w-full bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] active:bg-green-800 text-white font-semibold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <Plus size={16} />
                {saving ? 'Adding...' : 'Add HUID Entry'}
              </button>
            </form>
          </div>

          {/* ── Filter bar ── */}
          <div className="bg-card border border-stone-100 rounded-card shadow-card px-4 py-3 space-y-3">
            {/* Search */}
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                placeholder="Search HUID number..."
                className="pl-9 pr-4 py-2 border border-stone-200 rounded-xl text-sm w-full focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)]"
              />
            </div>

            {/* Purity filter pills */}
            <div className="flex gap-2 flex-wrap">
              {[['All', 'All Purities'], ['916', '916 · 22K'], ['833', '833 · 20K'], ['750', '750 · 18K']].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFilterPurity(v)}
                  className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    filterPurity === v
                      ? 'bg-stone-800 text-white'
                      : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Centre filter pills */}
            <div className="flex gap-2 flex-wrap">
              {[['All', 'All Centres'], ['VAB', 'VAB'], ['SHREEJI', 'SHREEJI'], ['OTHER', 'Other']].map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFilterCentre(v)}
                  className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    filterCentre === v
                      ? 'bg-stone-800 text-white'
                      : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Category select */}
            <select
              value={filterCategory}
              onChange={e => setFilterCategory(e.target.value)}
              className="border border-stone-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring bg-card w-full"
            >
              <option value="All">All Categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>

            {/* Weight filter */}
            <div>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-2">Filter by Weight (g)</p>
              <div className="flex items-center gap-2">
                {/* Operator buttons */}
                {[['<', 'Less than'], ['=', 'Equal to'], ['>', 'More than']].map(([op, title]) => (
                  <button
                    key={op}
                    type="button"
                    title={title}
                    onClick={() => setFilterWeightOp(filterWeightOp === op ? '' : op)}
                    className={`w-10 h-10 rounded-xl text-base font-bold border transition-colors flex-shrink-0 ${
                      filterWeightOp === op
                        ? 'bg-[hsl(var(--success))] border-[hsl(var(--success)/0.3)] text-white'
                        : 'bg-white border-stone-200 text-stone-500 dark:text-stone-400 hover:border-[hsl(var(--success)/0.3)]'
                    }`}
                  >
                    {op}
                  </button>
                ))}
                {/* Weight input */}
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={filterWeight}
                  onChange={e => setFilterWeight(e.target.value)}
                  placeholder="e.g. 5.000"
                  className="flex-1 border border-stone-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:border-[hsl(var(--success)/0.3)] bg-card"
                />
                {/* Clear weight filter */}
                {(filterWeight || filterWeightOp) && (
                  <button
                    type="button"
                    onClick={() => { setFilterWeight(''); setFilterWeightOp(''); }}
                    className="text-xs text-stone-500 dark:text-stone-400 hover:text-destructive px-2 py-1 rounded-lg hover:bg-[hsl(var(--destructive)/0.08)] transition-colors flex-shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>
              {filterWeightOp && filterWeight && !isNaN(parseFloat(filterWeight)) && (
                <p className="text-xs text-[hsl(var(--success))] mt-1.5 font-medium">
                  Showing entries {filterWeightOp === '<' ? 'lighter than' : filterWeightOp === '>' ? 'heavier than' : 'exactly'} {parseFloat(filterWeight).toFixed(3)}g
                  {' '}— {filtered.length} result{filtered.length !== 1 ? 's' : ''}
                </p>
              )}
            </div>

            {/* Sort order */}
            <div>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-2">Sort by Weight</p>
              <div className="flex gap-2 flex-wrap">
                {[
                  ['weight_asc',  '1g → 100g', '↑'],
                  ['weight_desc', '100g → 1g', '↓'],
                  ['date_desc',   'Newest first', '📅'],
                ].map(([val, label, icon]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSortOrder(val)}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                      sortOrder === val
                        ? 'bg-stone-800 text-white'
                        : 'bg-white border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    <span>{icon}</span> {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ── Loading ── */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-20 text-stone-500 dark:text-stone-400">
              <span className="text-sm">Loading HUID entries...</span>
            </div>
          )}

          {/* ── Entry list ── */}
          {!loading && (
            <>
              {visible.length === 0 ? (
                <div className="text-center py-20 text-stone-500 dark:text-stone-400 text-sm">
                  {entries.length === 0
                    ? 'No HUID entries yet. Add your first entry above.'
                    : 'No entries match your filters.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {visible.map(entry => (
                    <div key={entry.id} className="bg-card rounded-card border border-stone-100 shadow-card overflow-hidden">

                      {editingId === entry.id && isAdmin ? (
                        /* ── Edit card ── */
                        <div className="p-4 bg-stone-50 space-y-3">
                          <div className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                            Editing {entry.huid}
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className={lbl}>Weight (g)</label>
                              <input
                                type="number" step="0.001" min="0.001"
                                value={editForm.weight_grams}
                                onChange={e => setEditForm(p => ({ ...p, weight_grams: e.target.value }))}
                                className={inp}
                              />
                            </div>
                            <div className="col-span-2">
                              <label className={lbl}>Purity</label>
                              <PurityButtons
                                value={editForm.purity}
                                onChange={v => setEditForm(p => ({ ...p, purity: v }))}
                              />
                            </div>
                            <div>
                              <label className={lbl}>Category</label>
                              <input
                                value={editForm.category}
                                onChange={e => setEditForm(p => ({ ...p, category: e.target.value }))}
                                className={inp}
                              />
                            </div>
                            <div>
                              <label className={lbl}>Date</label>
                              <input
                                type="date"
                                value={editForm.issue_date}
                                onChange={e => setEditForm(p => ({ ...p, issue_date: e.target.value }))}
                                className={inp}
                              />
                            </div>
                          </div>
                          <div>
                            <label className={lbl}>Hallmarking Centre</label>
                            <CentreButtons
                              value={editForm.centre}
                              onChange={v => setEditForm(p => ({ ...p, centre: v }))}
                            />
                          </div>
                          <div>
                            <label className={lbl}>Notes</label>
                            <input
                              value={editForm.notes}
                              onChange={e => setEditForm(p => ({ ...p, notes: e.target.value }))}
                              className={inp}
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => saveEdit(entry.id)}
                              className="flex-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white font-semibold py-2 rounded-xl text-sm transition-colors"
                            >
                              Save
                            </button>
                            <button
                              onClick={cancelEdit}
                              className="flex-1 border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-stone-50 font-medium py-2 rounded-xl text-sm transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>

                      ) : deleteConfirm === entry.id ? (
                        /* ── Delete confirm ── */
                        <div className="p-4 bg-[hsl(var(--destructive)/0.08)] flex items-center gap-3 flex-wrap">
                          <span className="text-sm text-destructive flex-1">
                            Delete HUID <strong>{entry.huid}</strong>?
                          </span>
                          <button
                            onClick={() => confirmDelete(entry.id)}
                            className="bg-destructive hover:bg-destructive text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors"
                          >
                            Delete
                          </button>
                          <button
                            onClick={() => setDeleteConfirm(null)}
                            className="border border-stone-200 text-stone-600 dark:text-stone-300 hover:bg-card px-4 py-2 rounded-xl text-sm font-medium transition-colors"
                          >
                            Cancel
                          </button>
                        </div>

                      ) : (
                        /* ── View card ── */
                        <div className="p-4">
                          {/* Top: HUID + badges */}
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <span className="font-mono font-bold text-[hsl(var(--success))] text-lg tracking-wide">
                              {entry.huid}
                            </span>
                            <div className="flex gap-1.5 flex-wrap justify-end">
                              <BisBadge
                                verification={entry.verification}
                                busy={rowBusy === entry.huid}
                                onClick={() => entry.verification
                                  ? setDetailHuid({ huid: entry.huid, initial: entry.verification })
                                  : verifyRow(entry.huid)}
                              />
                              <span className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] px-2 py-0.5 rounded-full text-xs font-semibold">
                                {PURITY_LABELS[entry.purity] || entry.purity}
                              </span>
                              {entry.centre && (
                                <span className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] px-2 py-0.5 rounded-full text-xs font-semibold">
                                  {CENTRE_LABELS[entry.centre] || entry.centre}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Middle: weight · category · date */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm">{entry.weight_grams}g</span>
                            <span className="text-stone-300">·</span>
                            <span className="text-stone-500 dark:text-stone-400 text-sm">{entry.category}</span>
                            <span className="text-stone-300">·</span>
                            <span className="text-stone-500 dark:text-stone-400 text-xs">{fmtDate(entry.issue_date)}</span>
                          </div>

                          {/* Notes */}
                          {entry.notes && (currentFirmId === 'IE1' || !entry.notes.startsWith('Auto-added from')) && (
                            <p className="text-xs text-stone-500 dark:text-stone-400 italic mt-1.5">
                              {entry.notes.length > 80 ? entry.notes.slice(0, 80) + '…' : entry.notes}
                            </p>
                          )}

                          {/* Admin actions */}
                          {isAdmin && (
                            <div className="flex gap-2 mt-3 pt-3 border-t border-stone-100">
                              <button
                                onClick={() => startEdit(entry)}
                                className="text-stone-500 dark:text-stone-400 hover:text-[hsl(var(--success))] bg-stone-50 hover:bg-[hsl(var(--success)/0.08)] px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition-colors"
                              >
                                <Pencil size={12} /> Edit
                              </button>
                              <button
                                onClick={() => setDeleteConfirm(entry.id)}
                                className="text-stone-500 dark:text-stone-400 hover:text-destructive bg-stone-50 hover:bg-[hsl(var(--destructive)/0.08)] px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition-colors"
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

              {/* ── Pagination ── */}
              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-4 py-4">
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 text-sm font-medium text-stone-600 dark:text-stone-300 disabled:opacity-30 hover:bg-stone-50 transition-colors"
                  >
                    <ChevronLeft size={15} /> Prev
                  </button>
                  <span className="text-sm text-stone-500 dark:text-stone-400">Page {page} of {totalPages}</span>
                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 text-sm font-medium text-stone-600 dark:text-stone-300 disabled:opacity-30 hover:bg-stone-50 transition-colors"
                  >
                    Next <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── BIS detail modal (F4/F5/F9) ── */}
      {detailHuid && (
        <BisDetailModal
          huid={detailHuid.huid}
          initial={detailHuid.initial}
          onClose={() => setDetailHuid(null)}
          onVerified={(huid, d) => applyRowVerification(huid, d)}
        />
      )}
    </AppLayout>
  );
}
