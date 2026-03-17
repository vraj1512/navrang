import React, { useState, useEffect, useRef } from 'react';
import { api } from '../utils/api';
import { ShoppingCart, Search, ScanLine, X, Printer, Plus, Trash2, FileText, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';

const EMPTY_ITEM = {
  description: '',
  sub_description: '',
  huid: '',
  qty: 1,
  hsn: '7113',
  purity: '22K',
  gross_weight: '',
  less_weight: '',
  net_weight: '',
  metal_rate: '',
  metal_value: 0,
  making_charge_type: 'Fixed', // 'Fixed', '/g', '%'
  making_charge_rate: '',
  making_charge_amount: 0,
  stone_charge: 0,
  other_charges: 0,
  cgst_amount: 0,
  sgst_amount: 0,
  total_value: 0,
};

const PURITY_OPTIONS = ['24K', '22K', '20K', '18K', '14K', 'Silver', 'Platinum'];
const HSN_DEFAULT = '7113';

function calcItem(item) {
  const nw = parseFloat(item.net_weight) || 0;
  const rate = parseFloat(item.metal_rate) || 0;
  const metalValue = nw * rate;

  let makingAmt = 0;
  const makingRate = parseFloat(item.making_charge_rate) || 0;
  if (item.making_charge_type === 'Fixed') makingAmt = makingRate;
  else if (item.making_charge_type === '/g') makingAmt = makingRate * nw;
  else if (item.making_charge_type === '%') makingAmt = (makingRate / 100) * metalValue;

  const stone = parseFloat(item.stone_charge) || 0;
  const other = parseFloat(item.other_charges) || 0;
  const subtotal = metalValue + makingAmt + stone + other;
  const cgst = subtotal * 0.015;
  const sgst = subtotal * 0.015;
  const total = subtotal + cgst + sgst;

  return {
    ...item,
    metal_value: metalValue,
    making_charge_amount: makingAmt,
    cgst_amount: cgst,
    sgst_amount: sgst,
    total_value: total,
  };
}

export default function POS() {
  const [step, setStep] = useState('billing'); // 'billing' | 'payment' | 'done'
  const [customer, setCustomer] = useState({ name: '', phone: '', address: '', aadhar: '', pan: '' });
  const [items, setItems] = useState([]);
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItem, setEditingItem] = useState(EMPTY_ITEM);
  const [barcodeInput, setBarcodeInput] = useState('');
  const barcodeRef = useRef(null);
  const [payments, setPayments] = useState([{ mode: 'Cash', reference: '', amount: '' }]);
  const [finalInvoice, setFinalInvoice] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Auto-calc net weight when gross or less changes
  useEffect(() => {
    const gross = parseFloat(editingItem.gross_weight) || 0;
    const less = parseFloat(editingItem.less_weight) || 0;
    const nw = Math.max(0, gross - less).toFixed(3);
    if (nw !== editingItem.net_weight) {
      setEditingItem(prev => ({ ...prev, net_weight: nw }));
    }
  }, [editingItem.gross_weight, editingItem.less_weight]);

  // HUID count based on qty
  const huidCount = parseInt(editingItem.qty) || 1;

  const subtotal = items.reduce((s, i) => s + (i.total_value - i.cgst_amount - i.sgst_amount), 0);
  const cgstTotal = items.reduce((s, i) => s + i.cgst_amount, 0);
  const sgstTotal = items.reduce((s, i) => s + i.sgst_amount, 0);
  const grandTotal = items.reduce((s, i) => s + i.total_value, 0);
  const totalPaid = payments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const balanceDue = totalPaid - grandTotal;

  const handleBarcodeSubmit = async (e) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    try {
      const stockItem = await api.get(`/api/stock/barcode/${barcodeInput.trim()}`);
      const newItem = calcItem({
        ...EMPTY_ITEM,
        description: stockItem.product_name || '',
        purity: stockItem.purity || '22K',
        gross_weight: stockItem.gross_weight || '',
        less_weight: stockItem.less_weight || '',
        net_weight: stockItem.net_weight || '',
        metal_rate: '',
        hsn: stockItem.hsn || '7113',
        huid: stockItem.huid || '',
      });
      setItems(prev => [...prev, newItem]);
      toast.success('Item added from stock');
    } catch {
      toast.error('Barcode not found in stock — add item manually');
    }
    setBarcodeInput('');
    barcodeRef.current?.focus();
  };

  const addItem = () => {
    const calc = calcItem(editingItem);
    if (!calc.description) { toast.error('Enter item description'); return; }
    if (!calc.net_weight || parseFloat(calc.net_weight) <= 0) { toast.error('Enter net weight'); return; }
    setItems(prev => [...prev, calc]);
    setEditingItem(EMPTY_ITEM);
    setShowItemForm(false);
  };

  const removeItem = (idx) => setItems(items.filter((_, i) => i !== idx));

  const addPaymentRow = () => setPayments(prev => [...prev, { mode: 'Cash', reference: '', amount: '' }]);
  const removePaymentRow = (idx) => setPayments(payments.filter((_, i) => i !== idx));
  const updatePayment = (idx, field, val) => setPayments(prev => prev.map((p, i) => i === idx ? { ...p, [field]: val } : p));

  const handleCheckout = async () => {
    if (items.length === 0) { toast.error('No items in bill'); return; }
    if (!customer.name.trim()) { toast.error('Enter customer name'); return; }
    setIsSubmitting(true);
    try {
      const payload = {
        customer_name: customer.name,
        customer_phone: customer.phone,
        customer_address: customer.address,
        customer_aadhar: customer.aadhar || null,
        customer_pan: customer.pan || null,
        items: items.map(i => ({
          description: i.description,
          sub_description: i.sub_description,
          huid: i.huid,
          qty: parseInt(i.qty) || 1,
          hsn: i.hsn,
          purity: i.purity,
          gross_weight: parseFloat(i.gross_weight) || 0,
          net_weight: parseFloat(i.net_weight) || 0,
          metal_rate: parseFloat(i.metal_rate) || 0,
          metal_value: i.metal_value,
          making_charge_type: i.making_charge_type,
          making_charge_amount: i.making_charge_amount,
          stone_charge: parseFloat(i.stone_charge) || 0,
          other_charges: parseFloat(i.other_charges) || 0,
          cgst_amount: i.cgst_amount,
          sgst_amount: i.sgst_amount,
          total_value_before_tax: i.total_value - i.cgst_amount - i.sgst_amount,
        })),
        subtotal,
        tax_details: { cgst_percent: 1.5, cgst_amount: cgstTotal, sgst_percent: 1.5, sgst_amount: sgstTotal, igst_percent: 0, igst_amount: 0, total_tax: cgstTotal + sgstTotal },
        grand_total: grandTotal,
        payments: payments.filter(p => parseFloat(p.amount) > 0).map(p => ({ method: p.mode, reference_number: p.reference, amount: parseFloat(p.amount) })),
        status: 'Draft',
      };

      const draft = await api.post('/api/invoices/draft', payload);
      const finalized = await api.put(`/api/invoices/${draft._id}/finalize`, draft);
      setFinalInvoice(finalized);
      setStep('done');
      toast.success(`Invoice ${finalized.invoice_number} created!`);
    } catch (err) {
      toast.error('Failed to create invoice');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openPDF = () => {
    if (!finalInvoice?._id) return;
    window.open(`/api/invoices/${finalInvoice._id}/pdf`, '_blank');
  };

  const resetPOS = () => {
    setStep('billing');
    setCustomer({ name: '', phone: '', address: '', aadhar: '', pan: '' });
    setItems([]);
    setPayments([{ mode: 'Cash', reference: '', amount: '' }]);
    setFinalInvoice(null);
    setEditingItem(EMPTY_ITEM);
    setShowItemForm(false);
  };

  // ── DONE SCREEN ──
  if (step === 'done') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
        <div className="bg-white rounded-2xl shadow-xl p-10 max-w-md w-full text-center">
          <CheckCircle className="mx-auto text-emerald-500 mb-4" size={56} />
          <h2 className="text-2xl font-bold text-gray-900 mb-1">Invoice Created</h2>
          <p className="text-lg font-mono text-emerald-700 font-bold mb-1">{finalInvoice?.invoice_number}</p>
          <p className="text-gray-500 mb-6">{customer.name} · ₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
          <div className="flex gap-3 justify-center">
            <button onClick={openPDF} className="flex items-center gap-2 bg-slate-900 text-white px-5 py-3 rounded-xl font-semibold hover:bg-slate-800">
              <Printer size={18} /> Print Invoice
            </button>
            <button onClick={resetPOS} className="flex items-center gap-2 bg-gray-100 text-gray-700 px-5 py-3 rounded-xl font-semibold hover:bg-gray-200">
              <Plus size={18} /> New Bill
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden bg-gray-50">

      {/* ── LEFT: Items ── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Header */}
        <div className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Billing & POS</h1>
            <p className="text-xs text-gray-400">{step === 'billing' ? 'Add items' : 'Payment'}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setStep('billing')} className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${step === 'billing' ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-600'}`}>1. Items</button>
            <button onClick={() => { if (items.length > 0) setStep('payment'); else toast.error('Add items first'); }} className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${step === 'payment' ? 'bg-slate-900 text-white' : 'bg-gray-100 text-gray-600'}`}>2. Payment</button>
          </div>
        </div>

        {step === 'billing' && (
          <div className="flex-1 overflow-auto p-6 space-y-4">

            {/* Customer */}
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Customer Details</h3>
              <div className="grid grid-cols-2 gap-3">
                <input value={customer.name} onChange={e => setCustomer(p => ({ ...p, name: e.target.value }))} placeholder="Customer Name *" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900" />
                <input value={customer.phone} onChange={e => setCustomer(p => ({ ...p, phone: e.target.value }))} placeholder="Mobile Number" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900" />
                <input value={customer.address} onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))} placeholder="Address" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900 col-span-2" />
                <input value={customer.aadhar} onChange={e => setCustomer(p => ({ ...p, aadhar: e.target.value }))} placeholder="Aadhar No (optional)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900" />
                <input value={customer.pan} onChange={e => setCustomer(p => ({ ...p, pan: e.target.value }))} placeholder="PAN (required if ≥ ₹2L)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900" />
              </div>
            </div>

            {/* Barcode Scanner */}
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Scan Stock Item</h3>
              <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <ScanLine className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                  <input ref={barcodeRef} value={barcodeInput} onChange={e => setBarcodeInput(e.target.value)} placeholder="Scan barcode or type code..." className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-slate-900 focus:border-slate-900" />
                </div>
                <button type="submit" className="bg-slate-900 text-white px-4 py-2.5 rounded-lg text-sm font-semibold hover:bg-slate-800">Add</button>
              </form>
            </div>

            {/* Manual Item Form */}
            {!showItemForm ? (
              <button onClick={() => setShowItemForm(true)} className="w-full bg-white border-2 border-dashed border-gray-300 rounded-xl py-4 text-gray-500 text-sm font-semibold hover:border-slate-400 hover:text-slate-700 flex items-center justify-center gap-2">
                <Plus size={18} /> Add Item Manually
              </button>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                <div className="flex items-center justify-between mb-1">
                  <h3 className="text-sm font-semibold text-gray-700">Item Details</h3>
                  <button onClick={() => setShowItemForm(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <input value={editingItem.description} onChange={e => setEditingItem(p => ({ ...p, description: e.target.value }))} placeholder="Item Name *" className="col-span-2 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  <input value={editingItem.sub_description} onChange={e => setEditingItem(p => ({ ...p, sub_description: e.target.value }))} placeholder="Sub (e.g. Oxodise)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                </div>

                <div className="grid grid-cols-4 gap-3">
                  <select value={editingItem.purity} onChange={e => setEditingItem(p => ({ ...p, purity: e.target.value }))} className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900">
                    {PURITY_OPTIONS.map(o => <option key={o}>{o}</option>)}
                  </select>
                  <input value={editingItem.qty} onChange={e => setEditingItem(p => ({ ...p, qty: e.target.value }))} type="number" min="1" placeholder="Qty" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  <input value={editingItem.hsn} onChange={e => setEditingItem(p => ({ ...p, hsn: e.target.value }))} placeholder="HSN" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  <input value={editingItem.metal_rate} onChange={e => setEditingItem(p => ({ ...p, metal_rate: e.target.value }))} type="number" placeholder="Rate/g (₹)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Gross Wt (g)</label>
                    <input value={editingItem.gross_weight} onChange={e => setEditingItem(p => ({ ...p, gross_weight: e.target.value }))} type="number" step="0.001" placeholder="0.000" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Less Wt (g)</label>
                    <input value={editingItem.less_weight} onChange={e => setEditingItem(p => ({ ...p, less_weight: e.target.value }))} type="number" step="0.001" placeholder="0.000" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Net Wt (g) — auto</label>
                    <input value={editingItem.net_weight} onChange={e => setEditingItem(p => ({ ...p, net_weight: e.target.value }))} type="number" step="0.001" placeholder="0.000" className="w-full border border-gray-200 bg-gray-50 rounded-lg px-3 py-2 text-sm" />
                  </div>
                </div>

                {/* Labour */}
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Labour / Making Charge</label>
                  <div className="flex gap-2">
                    <select value={editingItem.making_charge_type} onChange={e => setEditingItem(p => ({ ...p, making_charge_type: e.target.value }))} className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900">
                      <option value="Fixed">Fixed (₹)</option>
                      <option value="/g">Per Gram NW (₹/g)</option>
                      <option value="%">Percentage (%)</option>
                    </select>
                    <input value={editingItem.making_charge_rate} onChange={e => setEditingItem(p => ({ ...p, making_charge_rate: e.target.value }))} type="number" step="0.01" placeholder={editingItem.making_charge_type === '%' ? 'e.g. 12' : 'e.g. 500'} className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Stone Charges (₹)</label>
                    <input value={editingItem.stone_charge} onChange={e => setEditingItem(p => ({ ...p, stone_charge: e.target.value }))} type="number" placeholder="0" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Other Charges (₹)</label>
                    <input value={editingItem.other_charges} onChange={e => setEditingItem(p => ({ ...p, other_charges: e.target.value }))} type="number" placeholder="0" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  </div>
                </div>

                {/* HUID — shows based on qty */}
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">
                    HUID (optional) — {huidCount > 1 ? `enter ${huidCount} HUIDs comma-separated` : '1 HUID'}
                  </label>
                  <input value={editingItem.huid} onChange={e => setEditingItem(p => ({ ...p, huid: e.target.value }))} placeholder={huidCount > 1 ? 'HUID1, HUID2, ...' : 'HUID number'} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:ring-2 focus:ring-slate-900" />
                </div>

                {/* Preview total */}
                {(() => {
                  const preview = calcItem(editingItem);
                  return preview.total_value > 0 ? (
                    <div className="bg-slate-50 rounded-lg px-3 py-2 flex justify-between text-sm">
                      <span className="text-gray-500">Metal ₹{preview.metal_value.toLocaleString('en-IN', { maximumFractionDigits: 2 })} + Making ₹{preview.making_charge_amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })} + GST</span>
                      <span className="font-bold text-slate-900">= ₹{preview.total_value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                    </div>
                  ) : null;
                })()}

                <button onClick={addItem} className="w-full bg-slate-900 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-800">
                  Add to Bill
                </button>
              </div>
            )}

            {/* Items Table */}
            {items.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-gray-600">Item</th>
                      <th className="px-3 py-3 font-semibold text-gray-600 text-right">Gross</th>
                      <th className="px-3 py-3 font-semibold text-gray-600 text-right">Net Wt</th>
                      <th className="px-3 py-3 font-semibold text-gray-600 text-right">Metal Val</th>
                      <th className="px-3 py-3 font-semibold text-gray-600 text-right">Making</th>
                      <th className="px-3 py-3 font-semibold text-gray-600 text-right">Total</th>
                      <th className="px-3 py-3 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold">{item.description}</div>
                          {item.sub_description && <div className="text-xs text-gray-400">{item.sub_description}</div>}
                          <div className="text-xs text-gray-400">{item.purity} · Qty {item.qty}{item.huid ? ` · HUID: ${item.huid}` : ''}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs">{parseFloat(item.gross_weight || 0).toFixed(3)}g</td>
                        <td className="px-3 py-3 text-right font-mono text-xs">{parseFloat(item.net_weight || 0).toFixed(3)}g</td>
                        <td className="px-3 py-3 text-right font-mono text-xs">₹{item.metal_value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-gray-500">₹{item.making_charge_amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                        <td className="px-3 py-3 text-right font-mono font-bold">₹{item.total_value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                        <td className="px-3 py-3">
                          <button onClick={() => removeItem(idx)} className="text-red-400 hover:text-red-600 p-1 rounded hover:bg-red-50"><Trash2 size={14} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {step === 'payment' && (
          <div className="flex-1 overflow-auto p-6 space-y-4">
            <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-gray-700">Payment Details</h3>
              {payments.map((p, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <select value={p.mode} onChange={e => updatePayment(idx, 'mode', e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 w-36">
                    {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque', 'Old Gold Exchange'].map(m => <option key={m}>{m}</option>)}
                  </select>
                  <input value={p.reference} onChange={e => updatePayment(idx, 'reference', e.target.value)} placeholder="Ref / UTR / Doc No" className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900" />
                  <input value={p.amount} onChange={e => updatePayment(idx, 'amount', e.target.value)} type="number" placeholder="Amount ₹" className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-slate-900 font-mono" />
                  {payments.length > 1 && <button onClick={() => removePaymentRow(idx)} className="text-red-400 hover:text-red-600 p-1"><X size={16} /></button>}
                </div>
              ))}
              <button onClick={addPaymentRow} className="text-sm text-slate-600 font-semibold flex items-center gap-1 hover:text-slate-900">
                <Plus size={14} /> Add payment mode
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── RIGHT: Summary ── */}
      <div className="w-80 bg-slate-900 text-white flex flex-col border-l border-slate-800">
        <div className="p-5 border-b border-slate-700">
          <div className="text-slate-400 text-xs font-semibold uppercase tracking-wider mb-1">Customer</div>
          <div className="font-bold text-white">{customer.name || 'Not set'}</div>
          {customer.phone && <div className="text-slate-400 text-sm">{customer.phone}</div>}
        </div>

        <div className="p-5 flex-1 space-y-2">
          <div className="text-slate-400 text-xs font-semibold uppercase tracking-wider mb-3">Bill Summary</div>
          <div className="flex justify-between text-sm text-slate-300">
            <span>Items ({items.length})</span>
            <span className="font-mono">₹{subtotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-sm text-slate-400">
            <span>CGST (1.5%)</span>
            <span className="font-mono">₹{cgstTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-sm text-slate-400 border-b border-slate-700 pb-3">
            <span>SGST (1.5%)</span>
            <span className="font-mono">₹{sgstTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between items-end pt-2">
            <span className="text-slate-200 font-semibold">Grand Total</span>
            <span className="font-mono text-2xl font-bold text-emerald-400">
              ₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
          </div>
          {step === 'payment' && totalPaid > 0 && (
            <div className={`flex justify-between text-sm pt-2 ${balanceDue < 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
              <span>{balanceDue < 0 ? 'Advance (CR)' : 'Balance Due'}</span>
              <span className="font-mono font-bold">₹{Math.abs(balanceDue).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
            </div>
          )}
        </div>

        <div className="p-5">
          {step === 'billing' ? (
            <button
              onClick={() => { if (items.length > 0 && customer.name) setStep('payment'); else if (!customer.name) toast.error('Enter customer name'); else toast.error('Add at least one item'); }}
              disabled={items.length === 0}
              className="w-full py-4 rounded-xl font-bold text-lg bg-emerald-500 hover:bg-emerald-400 text-slate-900 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              PROCEED TO PAYMENT →
            </button>
          ) : (
            <button
              onClick={handleCheckout}
              disabled={isSubmitting || items.length === 0}
              className="w-full py-4 rounded-xl font-bold text-lg bg-emerald-500 hover:bg-emerald-400 text-slate-900 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              {isSubmitting ? 'PROCESSING...' : 'GENERATE INVOICE'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
