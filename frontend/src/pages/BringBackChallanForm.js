import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post } from '../utils/api';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import {
  ArrowLeft, Plus, Trash2, CheckCircle, Truck, Package, User
} from 'lucide-react';

const PURITY_OPTIONS = ['22K', '18K', '14K', '9K', 'Silver', '925 Silver', '999 Silver', '98 Silver', 'Platinum', 'Other'];
const PAYMENT_MODES = ['Cash', 'UPI', 'NEFT', 'RTGS', 'Cheque', 'Other'];

const BLANK_ITEM = { description: '', purity: '22K', weight_grams: '', quantity: 1, remarks: '' };

export default function BringBackChallanForm() {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);

  // Supplier search
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierResults, setSupplierResults] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);

  const [form, setForm] = useState({
    supplier_id: '',
    supplier_name: '',
    supplier_address: '',
    supplier_contact: '',
    supplier_gstin: '',
    insurance_value: '',
    delivery_person_name: '',
    delivery_person_phone: '',
    vehicle_number: '',
    is_order: false,
    is_paid: false,
    payment_amount: '',
    payment_mode: 'Cash',
    remarks: '',
    expected_arrival_date: '',
  });

  const [items, setItems] = useState([{ ...BLANK_ITEM }]);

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
    setSelectedSupplier(s);
    setForm(f => ({
      ...f,
      supplier_id: s.id,
      supplier_name: s.name,
      supplier_address: s.address || '',
      supplier_contact: s.contact || '',
      supplier_gstin: s.gst_number || '',
    }));
    setSupplierSearch(s.name);
    setSupplierResults([]);
  };

  const updateItem = (idx, field, value) => {
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  };

  const addItem = () => setItems(prev => [...prev, { ...BLANK_ITEM }]);
  const removeItem = (idx) => setItems(prev => prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev);

  const totalWeight = items.reduce((s, i) => s + (parseFloat(i.weight_grams) || 0), 0);

  const validate = () => {
    if (!form.supplier_id) { toast.error('Please select a supplier'); return false; }
    if (!form.insurance_value || parseFloat(form.insurance_value) <= 0) {
      toast.error('Insurance value is required and must be greater than 0');
      return false;
    }
    if (!form.delivery_person_name.trim()) { toast.error('Delivery person name is required'); return false; }
    for (const it of items) {
      if (!it.description.trim()) { toast.error('All items need a description'); return false; }
      if (!it.weight_grams || parseFloat(it.weight_grams) <= 0) {
        toast.error('All items need a valid weight');
        return false;
      }
    }
    if (form.is_paid && (!form.payment_amount || parseFloat(form.payment_amount) <= 0)) {
      toast.error('Payment amount is required when marked as paid');
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const payload = {
        supplier_id: form.supplier_id,
        supplier_name: form.supplier_name,
        supplier_address: form.supplier_address || null,
        supplier_contact: form.supplier_contact || null,
        supplier_gstin: form.supplier_gstin || null,
        items: items.map(it => ({
          description: it.description.trim(),
          purity: it.purity,
          weight_grams: parseFloat(it.weight_grams),
          quantity: parseInt(it.quantity) || 1,
          remarks: it.remarks || null,
        })),
        insurance_value: parseFloat(form.insurance_value),
        delivery_person_name: form.delivery_person_name.trim(),
        delivery_person_phone: form.delivery_person_phone || null,
        vehicle_number: form.vehicle_number || null,
        is_order: form.is_order,
        is_paid: form.is_paid,
        payment_amount: form.is_paid ? parseFloat(form.payment_amount) : null,
        payment_mode: form.is_paid ? form.payment_mode : null,
        remarks: form.remarks || null,
        expected_arrival_date: form.expected_arrival_date || null,
      };
      const r = await post('/bring-back-challans', payload);
      const created = r.data || {};
      toast.success(`Challan ${created.challan_number || ''} created`);
      navigate(`/bring-back-challan/${created.id}`);
    } catch (e) {
      toast.error(e?.sanitizedMessage || 'Failed to create challan');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <div className="pb-24 md:pb-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 px-4 py-4">
          <button onClick={() => navigate('/bring-back-challan')} className="p-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700">
            <ArrowLeft className="h-5 w-5 text-stone-600 dark:text-stone-300" />
          </button>
          <h1 className="text-lg font-bold text-stone-900 dark:text-white">New Bring Back Challan</h1>
        </div>

        <div className="px-4 space-y-5">
          {/* Supplier */}
          <div className="bg-white dark:bg-stone-800 rounded-card p-4 border border-stone-100 dark:border-stone-700 shadow-card">
            <h2 className="text-sm font-bold text-stone-900 dark:text-white mb-3 flex items-center gap-2">
              <User className="h-4 w-4 text-[#5C4A3F] dark:text-[#CBBBA9]" /> Supplier (Bringing From)
            </h2>
            <div className="relative">
              <input
                type="text"
                placeholder="Search supplier name…"
                value={supplierSearch}
                onChange={(e) => { setSupplierSearch(e.target.value); setSelectedSupplier(null); setForm(f => ({ ...f, supplier_id: '' })); }}
                className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
              />
              {supplierResults.length > 0 && (
                <div className="absolute z-20 w-full bg-white dark:bg-stone-800 border dark:border-stone-700 rounded-xl shadow-lg mt-1 max-h-44 overflow-y-auto">
                  {supplierResults.map(s => (
                    <button key={s.id} type="button" onClick={() => selectSupplier(s)}
                      className="w-full text-left px-3 py-2.5 hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] border-b dark:border-stone-700 last:border-0 text-sm">
                      <div className="font-medium dark:text-white">{s.name}</div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">{s.gst_number || ''}{s.city ? ` · ${s.city}` : ''}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selectedSupplier && (
              <div className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                {selectedSupplier.address}{selectedSupplier.contact ? ` · ${selectedSupplier.contact}` : ''}
              </div>
            )}
          </div>

          {/* Items */}
          <div className="bg-white dark:bg-stone-800 rounded-card p-4 border border-stone-100 dark:border-stone-700 shadow-card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-stone-900 dark:text-white flex items-center gap-2">
                <Package className="h-4 w-4 text-[#5C4A3F] dark:text-[#CBBBA9]" /> Items Being Brought Back
              </h2>
              <button onClick={addItem} type="button" className="text-xs font-medium text-[#5C4A3F] dark:text-[#CBBBA9] flex items-center gap-1">
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
            </div>
            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="border border-stone-100 dark:border-stone-700 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-500 dark:text-stone-400">Item {idx + 1}</span>
                    {items.length > 1 && (
                      <button onClick={() => removeItem(idx)} type="button" className="text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="Description (e.g., Gold Bangles)"
                    value={item.description}
                    onChange={(e) => updateItem(idx, 'description', e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-700 dark:text-white"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={item.purity}
                      onChange={(e) => updateItem(idx, 'purity', e.target.value)}
                      className="px-2 py-2 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-700 dark:text-white"
                    >
                      {PURITY_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <input
                      type="number"
                      step="0.001"
                      placeholder="Weight (g)"
                      value={item.weight_grams}
                      onChange={(e) => updateItem(idx, 'weight_grams', e.target.value)}
                      className="px-2 py-2 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-700 dark:text-white"
                    />
                    <input
                      type="number"
                      placeholder="Qty"
                      value={item.quantity}
                      onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                      className="px-2 py-2 border border-stone-200 dark:border-stone-600 rounded-lg text-sm dark:bg-stone-700 dark:text-white"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 text-right text-sm font-medium text-stone-700 dark:text-stone-300">
              Total Weight: <span className="font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{totalWeight.toFixed(3)} g</span>
            </div>
          </div>

          {/* Insurance & Delivery */}
          <div className="bg-white dark:bg-stone-800 rounded-card p-4 border border-stone-100 dark:border-stone-700 shadow-card">
            <h2 className="text-sm font-bold text-stone-900 dark:text-white mb-3 flex items-center gap-2">
              <Truck className="h-4 w-4 text-[#5C4A3F] dark:text-[#CBBBA9]" /> Insurance &amp; Delivery Person
            </h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Insurance Value (₹) *</label>
                <input
                  type="number"
                  placeholder="e.g., 450000"
                  value={form.insurance_value}
                  onChange={(e) => setForm(f => ({ ...f, insurance_value: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Delivery Person Name *</label>
                <input
                  type="text"
                  placeholder="e.g., Jayeshbhai"
                  value={form.delivery_person_name}
                  onChange={(e) => setForm(f => ({ ...f, delivery_person_name: e.target.value }))}
                  className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Phone</label>
                  <input
                    type="text"
                    placeholder="Phone number"
                    value={form.delivery_person_phone}
                    onChange={(e) => setForm(f => ({ ...f, delivery_person_phone: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Vehicle Number</label>
                  <input
                    type="text"
                    placeholder="GJ-18-AB-1234"
                    value={form.vehicle_number}
                    onChange={(e) => setForm(f => ({ ...f, vehicle_number: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Order & Payment */}
          <div className="bg-white dark:bg-stone-800 rounded-card p-4 border border-stone-100 dark:border-stone-700 shadow-card">
            <label className="flex items-center gap-2 mb-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_order}
                onChange={(e) => setForm(f => ({ ...f, is_order: e.target.checked }))}
                className="h-4 w-4 text-[#5C4A3F] dark:text-[#CBBBA9] rounded"
              />
              <span className="text-sm text-stone-700 dark:text-stone-300">This is an order being fulfilled</span>
            </label>

            <label className="flex items-center gap-2 mb-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_paid}
                onChange={(e) => setForm(f => ({ ...f, is_paid: e.target.checked }))}
                className="h-4 w-4 text-[#5C4A3F] dark:text-[#CBBBA9] rounded"
              />
              <span className="text-sm text-stone-700 dark:text-stone-300">Payment made to supplier</span>
            </label>

            {form.is_paid && (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <div>
                  <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Amount Paid (₹)</label>
                  <input
                    type="number"
                    placeholder="Amount"
                    value={form.payment_amount}
                    onChange={(e) => setForm(f => ({ ...f, payment_amount: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Payment Mode</label>
                  <select
                    value={form.payment_mode}
                    onChange={(e) => setForm(f => ({ ...f, payment_mode: e.target.value }))}
                    className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
                  >
                    {PAYMENT_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Remarks */}
          <div className="bg-white dark:bg-stone-800 rounded-card p-4 border border-stone-100 dark:border-stone-700 shadow-card">
            <label className="text-xs text-stone-500 dark:text-stone-400 mb-1 block">Remarks (Optional)</label>
            <textarea
              placeholder="Any additional notes…"
              value={form.remarks}
              onChange={(e) => setForm(f => ({ ...f, remarks: e.target.value }))}
              className="w-full px-3 py-2.5 border border-stone-200 dark:border-stone-600 rounded-xl text-sm dark:bg-stone-700 dark:text-white"
              rows={2}
            />
          </div>

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] font-semibold py-3 rounded-xl disabled:opacity-50"
          >
            {submitting ? 'Creating…' : <><CheckCircle className="h-4 w-4" /> Create Challan &amp; Download PDF</>}
          </button>
        </div>
      </div>
      <BottomNavigation />
    </AppLayout>
  );
}
