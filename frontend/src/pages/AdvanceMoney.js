import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../utils/api';
import { Wallet, Plus, Search, ExternalLink, Loader2, X, User, Check, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtDate(d) { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; } }

export default function AdvanceMoney() {
  const navigate = useNavigate();
  const [advances, setAdvances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = useState('Active');

  // Form state
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const searchTimer = React.useRef(null);

  const fetchAdvances = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get('/advances');
      setAdvances(res.data || res || []);
    } catch { toast.error('Failed to load advances'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchAdvances(); }, [fetchAdvances]);

  const searchCustomers = async (q) => {
    if (q.length < 2) { setCustomerResults([]); return; }
    setSearchLoading(true);
    try {
      const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
      setCustomerResults(res.data || res || []);
    } catch { setCustomerResults([]); }
    finally { setSearchLoading(false); }
  };

  const handleSubmit = async () => {
    if (!selectedCustomer) { toast.error('Select a customer'); return; }
    if (!amount || parseFloat(amount) <= 0) { toast.error('Enter amount'); return; }
    setSubmitting(true);
    try {
      await post('/advances', {
        customer_id: selectedCustomer.id,
        customer_name: selectedCustomer.name,
        amount: parseFloat(amount),
        payment_method: method,
        reference_number: reference || null,
        notes: notes || null,
      });
      toast.success(`₹${fmtINR(parseFloat(amount))} advance recorded for ${selectedCustomer.name}`);
      setShowForm(false); setSelectedCustomer(null); setAmount(''); setMethod('Cash'); setReference(''); setNotes(''); setCustomerQuery('');
      fetchAdvances();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to record advance');
    } finally { setSubmitting(false); }
  };

  const filtered = filter === 'All' ? advances : advances.filter(a => a.status === filter);
  const totalActive = advances.filter(a => a.status === 'Active').reduce((s, a) => s + (a.remaining_amount || 0), 0);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-amber-50/30 p-4">
      <button onClick={() => navigate('/')} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-3">
        <ArrowLeft size={16} /> Back to Dashboard
      </button>
      {/* Header */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-amber-400 flex items-center justify-center shadow-md shadow-amber-500/20">
              <Wallet size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Advance Money</h1>
              <p className="text-xs text-slate-500">₹{fmtINR(totalActive)} active across all customers</p>
            </div>
          </div>
          <button onClick={() => setShowForm(true)} className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-xl text-sm font-semibold shadow-md shadow-emerald-600/20">
            <Plus size={16} /> Add Advance
          </button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        {/* Filters */}
        <div className="flex gap-2 overflow-x-auto">
          {['Active', 'Used', 'Refunded', 'All'].map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-full text-xs font-medium transition-colors flex-shrink-0 ${
                filter === f ? 'bg-emerald-600 text-white' : 'bg-white text-slate-500 border border-slate-200'
              }`}>{f} ({f === 'All' ? advances.length : advances.filter(a => a.status === f).length})</button>
          ))}
        </div>

        {/* List */}
        {loading ? (
          <div className="flex items-center justify-center py-20"><Loader2 className="animate-spin text-slate-400" size={24} /></div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl p-12 text-center shadow-sm">
            <Wallet size={40} className="mx-auto text-slate-300 mb-3" />
            <p className="text-sm text-slate-500">No {filter.toLowerCase()} advances</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map(adv => (
              <div key={adv.id} className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-800">{adv.customer_name}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        adv.status === 'Active' ? 'bg-emerald-100 text-emerald-700' :
                        adv.status === 'Used' ? 'bg-slate-100 text-slate-600' : 'bg-red-100 text-red-700'
                      }`}>{adv.status}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{adv.payment_method}</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {fmtDate(adv.created_at)}
                      {adv.reference_number && ` · Ref: ${adv.reference_number}`}
                      {adv.notes && ` · ${adv.notes}`}
                    </div>
                    {adv.status === 'Active' && adv.remaining_amount !== adv.amount && (
                      <div className="text-[10px] text-amber-600 mt-0.5">₹{fmtINR(adv.remaining_amount)} remaining of ₹{fmtINR(adv.amount)}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-lg font-bold text-amber-600">₹{fmtINR(adv.amount)}</span>
                    <button onClick={() => window.open(`/api/advances/${adv.id}/receipt`, '_blank')}
                      className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100">
                      <ExternalLink size={14} className="text-slate-400" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Advance Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-900">Record Advance Payment</h3>
              <button onClick={() => setShowForm(false)}><X size={20} className="text-slate-400" /></button>
            </div>
            <div className="p-6 space-y-4">
              {/* Customer search */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Customer *</label>
                {selectedCustomer ? (
                  <div className="flex items-center justify-between px-3 py-2.5 bg-emerald-50 rounded-lg border border-emerald-200">
                    <div className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-600" />
                      <span className="text-sm font-semibold text-emerald-800">{selectedCustomer.name}</span>
                      {selectedCustomer.contact && <span className="text-xs text-emerald-600">{selectedCustomer.contact}</span>}
                    </div>
                    <button onClick={() => { setSelectedCustomer(null); setCustomerQuery(''); }} className="text-emerald-600 text-xs font-semibold">Change</button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input value={customerQuery}
                      onChange={e => { setCustomerQuery(e.target.value); clearTimeout(searchTimer.current); searchTimer.current = setTimeout(() => searchCustomers(e.target.value), 300); }}
                      placeholder="Search customer by name or phone..."
                      className="w-full pl-9 pr-3 py-2.5 border-2 border-slate-200 rounded-lg text-sm focus:outline-none focus:border-emerald-400" />
                    {searchLoading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" size={14} />}
                    {customerResults.length > 0 && (
                      <div className="absolute z-10 w-full mt-1 bg-white rounded-xl border border-slate-200 shadow-lg max-h-40 overflow-auto">
                        {customerResults.map(c => (
                          <button key={c.id} onClick={() => { setSelectedCustomer(c); setCustomerResults([]); setCustomerQuery(''); }}
                            className="w-full text-left px-3 py-2 hover:bg-emerald-50 border-b border-slate-50 last:border-0">
                            <div className="text-sm font-semibold text-slate-800">{c.name}</div>
                            <div className="text-[11px] text-slate-400">{c.contact}{c.city ? ` · ${c.city}` : ''}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Amount */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Amount (₹) *</label>
                <input value={amount} onChange={e => setAmount(e.target.value)} type="number" placeholder="25,000"
                  className="w-full border-2 border-slate-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400" />
              </div>

              {/* Payment method */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Payment Method</label>
                <div className="flex gap-2 flex-wrap">
                  {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'].map(m => (
                    <button key={m} onClick={() => setMethod(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${method === m ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{m}</button>
                  ))}
                </div>
              </div>

              {/* Reference */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Reference / UTR (optional)</label>
                <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Transaction ID"
                  className="w-full border-2 border-slate-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400" />
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Notes (optional)</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Reason for advance..."
                  className="w-full border-2 border-slate-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-emerald-400 resize-none" />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 flex gap-3">
              <button onClick={() => setShowForm(false)} className="flex-1 py-2.5 border-2 border-slate-200 rounded-xl text-sm font-medium text-slate-600">Cancel</button>
              <button onClick={handleSubmit} disabled={submitting || !selectedCustomer || !amount}
                className="flex-[2] py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-xl text-sm font-semibold disabled:opacity-40 shadow-md shadow-emerald-600/20">
                {submitting ? 'Recording...' : `Record ₹${amount ? fmtINR(parseFloat(amount)) : '0'} Advance`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
