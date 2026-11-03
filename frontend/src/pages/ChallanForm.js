import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import {
  ArrowLeft, ArrowRight, Plus, Trash2, CheckCircle,
  User, Package, Truck, ChevronDown
} from 'lucide-react';

// HSN lookup by purity — mirrors PURITY_HSN_MAP in models/challan.py
const PURITY_HSN_MAP = {
  '22K': '7113', '18K': '7113', '14K': '7113', '9K': '7113', 'Gold': '7113', 'Unrefined Gold': '7108',
  'Silver': '7114', '925 Silver': '7114', '92.5 Silver': '7114',
  '999 Silver': '7114', '.999 Silver': '7114', '98 Silver': '7114',
  'Platinum': '7115',
};

const PURITY_OPTIONS = ['22K', '18K', '14K', '9K', 'Unrefined Gold', 'Silver', '925 Silver', '999 Silver', '98 Silver', 'Platinum', 'Other'];
const PURPOSE_OPTIONS = ['Job Work', 'Sale on Approval', 'Payment', 'Exhibition', 'Branch Transfer', 'Other'];

const BLANK_ITEM = { description: '', purity: 'Silver', hsn: '7114', gross_weight: '', net_weight: '', stone_weight: '', taxable_value: '' };

function StepIndicator({ step }) {
  const steps = [
    { n: 1, label: 'Consignee', icon: User },
    { n: 2, label: 'Items', icon: Package },
    { n: 3, label: 'Logistics & Review', icon: Truck },
  ];
  return (
    <div className="flex items-center justify-center gap-0 mb-6">
      {steps.map(({ n, label, icon: Icon }, idx) => (
        <React.Fragment key={n}>
          <div className="flex flex-col items-center">
            <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold transition-all ${step === n ? 'bg-amber-600 text-white' : step > n ? 'bg-emerald-500 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-500'}`}>
              {step > n ? <CheckCircle className="h-5 w-5" /> : <Icon className="h-4 w-4" />}
            </div>
            <span className={`text-xs mt-1 ${step === n ? 'text-amber-700 font-semibold' : 'text-gray-400'}`}>{label}</span>
          </div>
          {idx < steps.length - 1 && (
            <div className={`h-0.5 w-12 mx-1 mb-4 ${step > n ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-gray-700'}`} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

export default function ChallanForm() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1 — Consignee
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierResults, setSupplierResults] = useState([]);
  const [form, setForm] = useState({
    supplier_id: '',
    consignee_name: '',
    consignee_gstin: '',
    consignee_address: '',
    consignee_contact: '',
    purpose: 'Job Work',
    purpose_detail: '',
    expected_return_date: '',
    place_of_supply: 'Gujarat (24)',
  });

  // Step 2 — Items
  const [items, setItems] = useState([{ ...BLANK_ITEM }]);

  // Step 3 — Logistics
  const [logistics, setLogistics] = useState({
    vehicle_number: '',
    driver_name: '',
    driver_id: '',
    transporter_gstin: '',
    security_seal: '',
  });

  // Supplier search
  useEffect(() => {
    if (supplierSearch.length < 2) { setSupplierResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const r = await get(`/suppliers?search=${encodeURIComponent(supplierSearch)}&page_size=8`);
        const data = r.data || {};
        setSupplierResults(data.suppliers || data.items || []);
      } catch { setSupplierResults([]); }
    }, 300);
    return () => clearTimeout(t);
  }, [supplierSearch]);

  const selectSupplier = (s) => {
    setForm(f => ({
      ...f,
      supplier_id: s.id,
      consignee_name: s.name || '',
      consignee_gstin: s.gst_number || '',
      consignee_address: [s.address, s.city, s.state, s.pin_code].filter(Boolean).join(', '),
      consignee_contact: s.contact || '',
    }));
    setSupplierSearch(s.name);
    setSupplierResults([]);
  };

  // Item helpers
  const updateItem = (idx, field, val) => {
    setItems(prev => prev.map((item, i) => {
      if (i !== idx) return item;
      const updated = { ...item, [field]: val };
      if (field === 'purity') {
        updated.hsn = PURITY_HSN_MAP[val] || '7113';
      }
      // Auto net weight from gross if not set
      if (field === 'gross_weight' && !item.net_weight) {
        updated.net_weight = val;
      }
      return updated;
    }));
  };

  const addItem = () => setItems(p => [...p, { ...BLANK_ITEM }]);
  const removeItem = (idx) => setItems(p => p.filter((_, i) => i !== idx));

  // Validation per step
  const canNext = () => {
    if (step === 1) return form.consignee_name.trim().length > 0;
    if (step === 2) return items.length > 0 && items.every(i => i.description.trim() && parseFloat(i.gross_weight) > 0);
    return true;
  };

  // Submit
  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      // Capture GPS if available
      let lat = null, lng = null;
      try {
        const pos = await new Promise((res, rej) =>
          navigator.geolocation.getCurrentPosition(res, rej, { timeout: 3000 })
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch { /* geo denied — non-fatal */ }

      const payload = {
        ...form,
        items: items.map(i => ({
          ...i,
          gross_weight: parseFloat(i.gross_weight) || 0,
          net_weight: parseFloat(i.net_weight) || 0,
          stone_weight: parseFloat(i.stone_weight) || 0,
          taxable_value: parseFloat(i.taxable_value) || 0,
          hsn: PURITY_HSN_MAP[i.purity] || i.hsn || '7113',
        })),
        ...logistics,
        issue_latitude: lat,
        issue_longitude: lng,
      };

      const r = await post('/challans', payload);
      const created = r.data || {};
      toast.success(`Challan ${created.challan_number || ''} created`);
      navigate(`/challan/${created.id}`);
    } catch (e) {
      toast.error(e?.sanitizedMessage || 'Failed to create challan');
    } finally {
      setSubmitting(false);
    }
  };

  const totalNW = items.reduce((s, i) => s + (parseFloat(i.net_weight) || 0), 0);
  const totalVal = items.reduce((s, i) => s + (parseFloat(i.taxable_value) || 0), 0);

  return (
    <AppLayout>
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-red-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white/90 dark:bg-gray-900/90 backdrop-blur-sm border-b border-amber-200 dark:border-gray-700 px-4 py-3">
          <div className="max-w-2xl mx-auto flex items-center gap-3">
            <button onClick={() => step > 1 ? setStep(s => s - 1) : navigate('/challan')}
              className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">New Delivery Challan</h1>
              <p className="text-xs text-gray-500">CGST Rule 55 · Step {step} of 3</p>
            </div>
          </div>
        </div>

        <div className="max-w-2xl mx-auto px-4 py-6">
          <StepIndicator step={step} />

          {/* ─── Step 1: Consignee & Purpose ─── */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-4">
                <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <User className="h-4 w-4 text-amber-600" /> Consignee (Recipient)
                </h2>

                {/* Supplier search */}
                <div className="relative">
                  <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Search Supplier</label>
                  <input
                    value={supplierSearch}
                    onChange={e => { setSupplierSearch(e.target.value); if (!e.target.value) setForm(f => ({ ...f, supplier_id: '' })); }}
                    placeholder="Type supplier name to search…"
                    className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                  />
                  {supplierResults.length > 0 && (
                    <div className="absolute z-20 w-full bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-xl shadow-lg mt-1 max-h-44 overflow-y-auto">
                      {supplierResults.map(s => (
                        <button key={s.id} type="button" onClick={() => selectSupplier(s)}
                          className="w-full text-left px-3 py-2.5 hover:bg-amber-50 dark:hover:bg-gray-700 border-b dark:border-gray-700 last:border-0 text-sm">
                          <div className="font-medium dark:text-white">{s.name}</div>
                          <div className="text-xs text-gray-400">{s.gst_number || ''}{s.city ? ` · ${s.city}` : ''}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {form.supplier_id && <p className="text-xs text-emerald-600 mt-1">✓ Supplier linked</p>}
                </div>

                {/* Consignee fields */}
                {[
                  { key: 'consignee_name', label: 'Consignee Name *', placeholder: 'e.g. Swastik Jewellers' },
                  { key: 'consignee_gstin', label: 'Consignee GSTIN', placeholder: '24XXXXX0000X1ZX' },
                  { key: 'consignee_address', label: 'Address', placeholder: 'Full address' },
                  { key: 'consignee_contact', label: 'Mobile', placeholder: '98XXXXXXXX' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">{label}</label>
                    <input
                      value={form[key]}
                      onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-4">
                <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Package className="h-4 w-4 text-amber-600" /> Purpose of Supply
                </h2>

                <div>
                  <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Purpose *</label>
                  <div className="relative">
                    <select
                      value={form.purpose}
                      onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white appearance-none"
                    >
                      {PURPOSE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">
                    Purpose Detail <span className="font-normal text-gray-400">(e.g. Payal, Ring)</span>
                  </label>
                  <input
                    value={form.purpose_detail}
                    onChange={e => setForm(f => ({ ...f, purpose_detail: e.target.value }))}
                    placeholder="e.g. Payal, Ring, Necklace…"
                    className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                  />
                </div>

                {form.purpose === 'Job Work' && (
                  <div>
                    <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Expected Return Date</label>
                    <input
                      type="date"
                      value={form.expected_return_date}
                      onChange={e => setForm(f => ({ ...f, expected_return_date: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Place of Supply</label>
                  <input
                    value={form.place_of_supply}
                    onChange={e => setForm(f => ({ ...f, place_of_supply: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ─── Step 2: Items ─── */}
          {step === 2 && (
            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-700 dark:text-gray-300">Item {idx + 1}</span>
                    {items.length > 1 && (
                      <button onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Description *</label>
                    <input
                      value={item.description}
                      onChange={e => updateItem(idx, 'description', e.target.value)}
                      placeholder="e.g. 98 Silver Chorsa, Silver Payal"
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">Purity</label>
                      <div className="relative">
                        <select
                          value={item.purity}
                          onChange={e => updateItem(idx, 'purity', e.target.value)}
                          className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white appearance-none"
                        >
                          {PURITY_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                        <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">
                        HSN <span className="font-normal text-gray-400">(auto)</span>
                      </label>
                      <input
                        value={item.hsn}
                        onChange={e => updateItem(idx, 'hsn', e.target.value)}
                        className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white bg-gray-50 dark:bg-gray-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { key: 'gross_weight', label: 'GW (g) *' },
                      { key: 'net_weight', label: 'NW (g)' },
                      { key: 'stone_weight', label: 'Stone (g)' },
                    ].map(({ key, label }) => (
                      <div key={key}>
                        <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">{label}</label>
                        <input
                          type="number" step="0.001" min="0"
                          value={item[key]}
                          onChange={e => updateItem(idx, key, e.target.value)}
                          className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">
                      Taxable / Insurance Value (₹)
                      <span className="font-normal text-gray-400 ml-1">for transit insurance & GST</span>
                    </label>
                    <input
                      type="number" step="0.01" min="0"
                      value={item.taxable_value}
                      onChange={e => updateItem(idx, 'taxable_value', e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                </div>
              ))}

              <button onClick={addItem}
                className="w-full py-3 border-2 border-dashed border-amber-300 text-amber-600 rounded-xl text-sm font-semibold hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors flex items-center justify-center gap-2">
                <Plus className="h-4 w-4" /> Add Another Item
              </button>

              {/* Summary */}
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-gray-500 text-xs">Total Net Weight</span>
                  <p className="font-bold text-gray-900 dark:text-white">{totalNW.toFixed(3)} g</p>
                </div>
                <div>
                  <span className="text-gray-500 text-xs">Total Taxable Value</span>
                  <p className="font-bold text-gray-900 dark:text-white">₹{totalVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</p>
                </div>
              </div>
            </div>
          )}

          {/* ─── Step 3: Logistics + Review ─── */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-4">
                <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Truck className="h-4 w-4 text-amber-600" /> Logistics & Security
                  <span className="text-xs font-normal text-gray-400 ml-1">(what stops police from seizing goods)</span>
                </h2>

                {[
                  { key: 'vehicle_number', label: 'Vehicle Number', placeholder: 'GJ-XX-XX-XXXX' },
                  { key: 'driver_name', label: 'Driver / Carrier Name', placeholder: 'Name of driver or courier' },
                  { key: 'driver_id', label: 'Driver ID (DL / Aadhaar)', placeholder: 'DL or Aadhaar number' },
                  { key: 'transporter_gstin', label: 'Transporter GSTIN', placeholder: 'If using transport company' },
                  { key: 'security_seal', label: 'Security Seal Number', placeholder: 'Bag/box seal tag number' },
                ].map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="text-xs font-semibold text-gray-600 dark:text-gray-400 block mb-1">{label}</label>
                    <input
                      value={logistics[key]}
                      onChange={e => setLogistics(l => ({ ...l, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-sm dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                ))}
              </div>

              {/* Review summary */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-5 space-y-3">
                <h2 className="font-bold text-gray-900 dark:text-white">Review</h2>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div><span className="text-gray-500 text-xs">Consignee</span><p className="font-medium dark:text-white">{form.consignee_name || '—'}</p></div>
                  <div><span className="text-gray-500 text-xs">Purpose</span><p className="font-medium dark:text-white">{form.purpose}{form.purpose_detail ? ` — ${form.purpose_detail}` : ''}</p></div>
                  <div><span className="text-gray-500 text-xs">GSTIN</span><p className="font-medium dark:text-white">{form.consignee_gstin || '—'}</p></div>
                  <div><span className="text-gray-500 text-xs">Items</span><p className="font-medium dark:text-white">{items.length} item{items.length !== 1 ? 's' : ''} · {totalNW.toFixed(3)} g NW</p></div>
                  {form.expected_return_date && <div><span className="text-gray-500 text-xs">Return by</span><p className="font-medium dark:text-white">{form.expected_return_date}</p></div>}
                  {logistics.vehicle_number && <div><span className="text-gray-500 text-xs">Vehicle</span><p className="font-medium dark:text-white">{logistics.vehicle_number}</p></div>}
                </div>
                <p className="text-xs text-gray-400 mt-2">GPS coordinates will be captured automatically on submit for your audit trail.</p>
              </div>
            </div>
          )}

          {/* Navigation buttons */}
          <div className="flex gap-3 mt-6">
            {step > 1 && (
              <button onClick={() => setStep(s => s - 1)}
                className="flex-1 py-3 border border-gray-200 dark:border-gray-600 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700">
                ← Back
              </button>
            )}
            {step < 3 ? (
              <button disabled={!canNext()} onClick={() => setStep(s => s + 1)}
                className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2">
                Next <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button disabled={submitting} onClick={handleSubmit}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2">
                {submitting ? 'Creating…' : <><CheckCircle className="h-4 w-4" /> Create Challan & Download PDF</>}
              </button>
            )}
          </div>
        </div>
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
