import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Search, Plus, ChevronLeft, MapPin, Phone, Pencil, Check, X, ChevronDown, ChevronUp, UserPlus } from 'lucide-react';
import { get, put, post } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import { RELIGIONS, casteSuggestions } from '../data/community';

const AVATAR_COLORS = ['bg-[hsl(var(--success))]', 'bg-[#F1ECE3] dark:bg-[#2A231D]', 'bg-[#B58A3A]', 'bg-[#F1ECE3] dark:bg-[#2A231D]', 'bg-destructive'];
// Rows rendered at once. The directory is not paginated on this page, so a
// 500-customer shop used to mount 500 cards (and 500 entrance layers) in one
// commit. Rendering a window keeps the DOM small; the rest load on demand.
const LIST_WINDOW = 100;
const PREFIXES = ['', 'Mr.', 'Mrs.', 'Ms.', 'Shri', 'Smt.', 'Dr.'];
const STATES = ['Gujarat','Maharashtra','Rajasthan','Delhi','Uttar Pradesh','Madhya Pradesh','Karnataka','Tamil Nadu','Telangana','Andhra Pradesh','Kerala','Punjab','Haryana','Bihar','West Bengal','Odisha','Assam','Jharkhand','Chhattisgarh','Goa','Himachal Pradesh','Uttarakhand','Jammu & Kashmir','Other'];
const PRESET_COMMUNITIES = ['Hindu', 'Muslim', 'Jain', 'Vora', 'Patidar', 'Patel', 'Christian', 'Sikh'];

function initials(name) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}
function fmtMoney(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

function EditForm({ customer, onSave, onCancel, saving }) {
  const [form, setForm] = useState({
    prefix: customer.prefix || '',
    name: customer.name || '',
    father_name: customer.father_name || '',
    contact: customer.contact || '',
    address: customer.address || '',
    village: customer.village || '',
    city: customer.city || '',
    state: customer.state || 'Gujarat',
    pincode: customer.pincode || '',
    aadhar: customer.aadhar || '',
    pan: customer.pan || '',
    gstin: customer.gstin || '',
    business_name: customer.business_name || '',
    community: customer.community || '',
    religion: customer.religion || '',
    caste: customer.caste || '',
    family_id: customer.family_id || '',
  });

  // Ask the server once the number is complete. Meta has no "is this on WhatsApp"
  // endpoint, so this reports only what our webhook has actually been told.
  const [waCheck, setWaCheck] = useState(null);
  useEffect(() => {
    const p = (form.contact || '').replace(/\D/g, '');
    if (p.length !== 10) { setWaCheck(null); return; }
    let alive = true;
    const t = setTimeout(() => {
      get(`/whatsapp/lookup?phone=${p}`)
        .then(r => { if (alive) setWaCheck(r.data || r); })
        .catch(() => { if (alive) setWaCheck(null); });
    }, 500);
    return () => { alive = false; clearTimeout(t); };
  }, [form.contact]);

  const f = (field, val) => setForm(p => ({ ...p, [field]: val }));

  return (
    <div className="mt-3 pt-3 border-t border-stone-100 space-y-3">
      {/* Name row */}
      <div className="flex gap-2">
        <select value={form.prefix} onChange={e => f('prefix', e.target.value)}
          className="border border-stone-200 rounded-lg px-2 py-2 text-sm bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)] w-20">
          {PREFIXES.map(p => <option key={p} value={p}>{p || '--'}</option>)}
        </select>
        <input value={form.name} onChange={e => f('name', e.target.value)}
          placeholder="Full name *" className="flex-1 border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
      </div>

      {/* Father name */}
      <input value={form.father_name} onChange={e => f('father_name', e.target.value)}
        placeholder="Father's name (S/o)" className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />

      {/* Religion + Caste. community is kept in form state so legacy values are
          not wiped by the full-document update, but it is no longer edited. */}
      <div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={form.religion || (PRESET_COMMUNITIES.includes(form.community) ? form.community : '')}
            onChange={e => f('religion', e.target.value)}
            className="border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)]"
          >
            {RELIGIONS.map(r => <option key={r} value={r}>{r || 'Religion (optional)'}</option>)}
          </select>
          <input
            list="customer-caste-suggestions"
            value={form.caste}
            onChange={e => f('caste', e.target.value)}
            placeholder="Caste (optional)"
            className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]"
          />
        </div>
        <datalist id="customer-caste-suggestions">
          {casteSuggestions(form.religion).map(c => <option key={c} value={c} />)}
        </datalist>
      </div>

      {/* Phone */}
      <input value={form.contact} onChange={e => f('contact', e.target.value.replace(/\D/g, '').slice(0, 10))}
        placeholder="WhatsApp / Phone" inputMode="numeric" maxLength={10}
        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
      {waCheck && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          {!waCheck.valid ? (
            <span className="rounded bg-[hsl(var(--destructive)/0.08)] px-2 py-0.5 font-semibold text-destructive">Invalid number</span>
          ) : waCheck.has_whatsapp === true ? (
            <span className="rounded bg-[hsl(var(--success)/0.08)] px-2 py-0.5 font-semibold text-[hsl(var(--success))]">
              ✓ WhatsApp{waCheck.wa_name ? ` · ${waCheck.wa_name}` : ''}
            </span>
          ) : waCheck.undeliverable ? (
            <span className="rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 font-semibold text-[#7A591D] dark:text-[#C89B4B]" title={waCheck.undeliverable_reason || ''}>
              Undeliverable (blocked or off WhatsApp)
            </span>
          ) : (
            <span className="rounded bg-stone-100 px-2 py-0.5 font-semibold text-stone-500 dark:text-stone-400">Not checked yet</span>
          )}
          {waCheck.opted_out && (
            <span className="rounded bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] px-2 py-0.5 font-semibold text-[#7A591D] dark:text-[#C89B4B]">Asked to stop</span>
          )}
        </div>
      )}

      {/* Address */}
      <input value={form.address} onChange={e => f('address', e.target.value)}
        placeholder="Street address" className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />

      <div className="grid grid-cols-2 gap-2">
        <input value={form.village} onChange={e => f('village', e.target.value)}
          placeholder="Village / Town" className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
        <input value={form.city} onChange={e => f('city', e.target.value)}
          placeholder="City / District" className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
        <select value={form.state} onChange={e => f('state', e.target.value)}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card focus:outline-none focus:border-[hsl(var(--success)/0.3)]">
          {STATES.map(s => <option key={s}>{s}</option>)}
        </select>
        <input value={form.pincode} onChange={e => f('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="PIN code" inputMode="numeric" maxLength={6}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <input value={form.aadhar} onChange={e => f('aadhar', e.target.value.replace(/\D/g, '').slice(0, 12))}
          placeholder="Aadhar (12 digits)" inputMode="numeric" maxLength={12}
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
        <input value={form.pan} onChange={e => f('pan', e.target.value.toUpperCase().slice(0, 10))}
          placeholder="PAN card"
          className="border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[hsl(var(--success)/0.3)]" />
      </div>

      {/* B2B / GSTIN */}
      <div className="border-t border-stone-100 pt-3 space-y-2">
        <div className="text-[10px] font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase tracking-wider">🏢 GST Registration (B2B)</div>
        <input value={form.gstin}
          onChange={e => f('gstin', e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15))}
          placeholder="GSTIN — 22AAAAA0000A1Z5" maxLength={15}
          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-border" />
        <input value={form.business_name} onChange={e => f('business_name', e.target.value)}
          placeholder="Business / legal name (as per GST)"
          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-border" />
      </div>

      <div className="flex gap-2 pt-1">
        <button
          onClick={() => {
            // Omit masked PII fields (shown as XXXXXXXX1234 for non-admins).
            // Sending the mask or an empty string would erase the stored value.
            const clean = { ...form };
            if (clean.aadhar && /X/.test(clean.aadhar)) delete clean.aadhar;
            if (clean.pan && /X/.test(clean.pan)) delete clean.pan;
            onSave(clean);
          }}
          disabled={saving || !form.name.trim()}
          className="flex items-center gap-1.5 bg-[hsl(var(--success))] text-white px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">
          <Check size={14} /> {saving ? 'Saving...' : 'Save Changes'}
        </button>
        <button onClick={onCancel} className="flex items-center gap-1.5 border border-stone-200 text-stone-600 dark:text-stone-300 px-3 py-2 rounded-xl text-sm font-medium">
          <X size={14} /> Cancel
        </button>
      </div>
    </div>
  );
}

export default function CustomersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [staggerList, setStaggerList] = useState(true);
  const [visibleCount, setVisibleCount] = useState(LIST_WINDOW);

  // Entrance runs once, on the first list render only. Later search/filter
  // renders must not move rows the merchant is already reading.
  useEffect(() => {
    if (loading || !staggerList) return undefined;
    const t = setTimeout(() => setStaggerList(false), 600);
    return () => clearTimeout(t);
  }, [loading, staggerList]);

  const fetchCustomers = async () => {
    try {
      setLoading(true);
      // Customers are shared across firms — always load with firm_id=NJ so the
      // IE1FirmAccessMiddleware never triggers and no X-Firm-Token is required.
      // Injecting firm_id=NJ here overrides the axios interceptor's auto-inject.
      // Fetch page by page until exhausted — a fixed page_size once silently
      // truncated the directory (Ramiz Chandi, alphabetically #198, was
      // invisible whenever the server capped the response).
      const all = [];
      let currentPage = 1;
      let totalPages = 1;
      do {
        const res = await get('/customers', { params: { firm_id: 'NJ', page: currentPage, page_size: 500 } });
        const data = res.data || res;
        const batch = data.customers || (Array.isArray(data) ? data : []);
        all.push(...batch);
        totalPages = data.total_pages || 1;
        currentPage += 1;
      } while (currentPage <= totalPages);
      setCustomers(all);
    } catch {
      toast.error('Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchCustomers(); }, []);

  // A new search must start from the top of its own result set.
  useEffect(() => { setVisibleCount(LIST_WINDOW); }, [search]);

  // One-shot repair: some finalized invoices were saved without a customer
  // record (or their record was later deleted), so those names never appear
  // in the directory even though the bills exist. This scans all finalized
  // invoices and creates/links customer rows for them. Read-only for every
  // invoice that already has a valid customer.
  const handleRepairMissing = async () => {
    if (repairing) return;
    if (!window.confirm('Scan every finalized bill and add any missing customers to the directory?\n\nExisting customers are never changed or duplicated. Only missing ones are created.')) return;
    setRepairing(true);
    try {
      const res = await post('/invoices/backfill-customers');
      const data = res.data || res;
      const parts = [];
      if (data.customers_created) parts.push(`${data.customers_created} customer(s) added`);
      if (data.invoices_linked_to_existing) parts.push(`${data.invoices_linked_to_existing} bill(s) re-linked`);
      if (data.dangling_ids_fixed) parts.push(`${data.dangling_ids_fixed} broken link(s) fixed`);
      toast.success(parts.length ? `Done: ${parts.join(', ')}` : 'All customers already linked — nothing to fix');
      if ((data.customers_created || 0) + (data.invoices_linked_to_existing || 0) + (data.dangling_ids_fixed || 0) > 0) {
        fetchCustomers();
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || e?.sanitizedMessage || 'Could not run repair');
    } finally {
      setRepairing(false);
    }
  };

  const filtered = customers.filter(c =>
    (c.name || '').toLowerCase().includes(search.toLowerCase()) ||
    (c.contact || '').includes(search)
  );
  const visible = filtered.slice(0, visibleCount);
  const hidden = filtered.length - visible.length;

  const saveCustomer = async (id, form) => {
    if (!form.name.trim()) { toast.error('Name is required'); return; }
    setSaving(true);
    try {
      await put(`/customers/${id}`, form);
      toast.success('Customer updated');
      setEditingId(null);
      // Update local state immediately without full refetch
      setCustomers(prev => prev.map(c => c.id === id ? { ...c, ...form } : c));
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Failed to update');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      {/* ── MOBILE HEADER ── */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-card border-b border-stone-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-stone-700 dark:text-stone-300 text-sm font-medium">
          <ChevronLeft size={18} /> Back
        </button>
        <span className="font-bold text-stone-900 dark:text-stone-100">Customers</span>
        <div className="w-16" />
      </div>

      {/* ── DESKTOP HEADER ── */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-stone-100 bg-card">
        <div>
          <div className="font-display font-bold text-stone-900 dark:text-stone-100 text-xl">Customers</div>
          <div className="text-sm text-stone-500 dark:text-stone-400">{customers.length} customers · tap Edit to update details</div>
        </div>
        <button onClick={handleRepairMissing} disabled={repairing}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50"
          title="Adds any customer who appears on finalized bills but is missing from the directory">
          <UserPlus size={14} /> {repairing ? 'Scanning…' : 'Add missing customers'}
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Search */}
        <div className="relative mb-4">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full pl-9 pr-4 py-2.5 bg-card rounded-xl border border-stone-200 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        {loading && (
          <div className="flex justify-center py-16 text-stone-500 dark:text-stone-400 text-sm">Loading customers...</div>
        )}

        <div className={`flex flex-col gap-3${staggerList ? ' m-stagger' : ''}`}>
          {visible.map((c, idx) => {
            const id = c.id || c._id;
            const isEditing = editingId === id;
            return (
              <div
                key={id || idx}
                className={`bg-white rounded-card border shadow-card p-4 ${isEditing ? 'border-[hsl(var(--success)/0.3)] ring-1 ring-green-200' : 'border-stone-100 hover:bg-stone-50'}`}
                style={{ transition: 'background-color var(--motion-dur-press) var(--motion-ease-out)' }}
              >
                {/* Top row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-11 h-11 rounded-full ${AVATAR_COLORS[idx % AVATAR_COLORS.length]} flex items-center justify-center text-white font-bold text-sm flex-shrink-0`}>
                      {initials(c.name)}
                    </div>
                    <div>
                      <div className="font-bold text-stone-900 dark:text-stone-100">
                        {c.prefix && <span className="text-stone-500 dark:text-stone-400 font-normal">{c.prefix} </span>}
                        {c.name}
                      </div>
                      {c.father_name && <div className="text-xs text-stone-500 dark:text-stone-400">S/o {c.father_name}</div>}
                      {(c.religion || c.caste || c.community) && (
                        <div className="text-[10px] text-stone-500 dark:text-stone-400">
                          {[c.religion || c.community, c.caste].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {c.family_id && (
                        <Link
                          to="/customer-families"
                          className="inline-block mt-0.5 text-[9px] font-bold px-1.5 py-0.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded"
                        >
                          FAMILY
                        </Link>
                      )}
                      {c.contact && (
                        <div className="flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                          <Phone size={10} /> {c.contact}
                        </div>
                      )}
                      {c.gstin && (
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-[9px] font-bold px-1.5 py-0.5 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded">B2B</span>
                          <span className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">{c.gstin}</span>
                        </div>
                      )}
                      {(c.city || c.address) && (
                        <div className="flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                          <MapPin size={10} /> {[c.village, c.city].filter(Boolean).join(', ') || c.address}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      onClick={() => setEditingId(isEditing ? null : id)}
                      className={`flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${
                        isEditing
                          ? 'bg-[hsl(var(--success)/0.08)] border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))]'
                          : 'bg-white border-stone-200 text-stone-600 dark:text-stone-300 hover:border-border hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9]'
                      }`}
                    >
                      {isEditing ? <ChevronUp size={12} /> : <Pencil size={12} />}
                      {isEditing ? 'Close' : 'Edit'}
                    </button>
                    <Link
                      to={`/customer/${id}`}
                      className="flex-shrink-0 border border-[hsl(var(--success)/0.3)] text-[hsl(var(--success))] text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-[hsl(var(--success)/0.08)]"
                    >
                      360°
                    </Link>
                  </div>
                </div>

                {/* Stats */}
                {!isEditing && (
                  <div className="flex gap-4 mt-3 pt-3 border-t border-stone-50 flex-wrap">
                    <div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">Purchases</div>
                      <div className="text-sm font-bold text-[hsl(var(--success))]">
                        {fmtMoney(c.total_purchases ?? c.totalPurchase ?? c.total_purchase ?? 0)}
                        {c.total_invoices > 0 && <span className="text-[10px] font-normal text-stone-500 dark:text-stone-400 ml-1">({c.total_invoices} bills)</span>}
                      </div>
                    </div>
                    {(c.advance_balance > 0) && (
                      <div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">Advance (CR)</div>
                        <div className="text-sm font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{fmtMoney(c.advance_balance)}</div>
                      </div>
                    )}
                    {(c.udhar_balance > 0) && (
                      <div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">Udhar Due</div>
                        <div className="text-sm font-bold text-destructive">{fmtMoney(c.udhar_balance)}</div>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline edit form */}
                {isEditing && (
                  <EditForm
                    customer={c}
                    saving={saving}
                    onSave={form => saveCustomer(id, form)}
                    onCancel={() => setEditingId(null)}
                  />
                )}
              </div>
            );
          })}

          {hidden > 0 && (
            <button
              onClick={() => setVisibleCount(n => n + LIST_WINDOW)}
              className="mt-1 w-full rounded-card border border-stone-200 bg-card py-3 text-sm font-semibold text-stone-600 dark:text-stone-300 hover:border-[hsl(var(--success)/0.3)] hover:text-[hsl(var(--success))] shadow-card"
            >
              Show {Math.min(hidden, LIST_WINDOW)} more of {filtered.length}
            </button>
          )}

          {!loading && filtered.length === 0 && (
            <div className="text-center py-16 text-stone-500 dark:text-stone-400">
              <div className="text-3xl mb-2">👤</div>
              <div className="text-sm font-medium">No customers found</div>
              <div className="text-xs mt-1">Customers are created automatically when you bill someone in POS</div>
            </div>
          )}
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
