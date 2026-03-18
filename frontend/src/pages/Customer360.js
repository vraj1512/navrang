import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { get } from '../utils/api';
import {
  User, Phone, MapPin, ArrowLeft, FileText, Wallet, CreditCard,
  ShoppingBag, TrendingUp, TrendingDown, Calendar, Loader2, ExternalLink
} from 'lucide-react';
import { toast } from 'sonner';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtDate(d) { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return d; } }

export default function Customer360() {
  const { customerId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('invoices');

  const fetch360 = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get(`/customers/${customerId}/360`);
      setData(res.data || res);
    } catch { toast.error('Failed to load customer'); }
    finally { setLoading(false); }
  }, [customerId]);

  useEffect(() => { fetch360(); }, [fetch360]);

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-50 to-blue-50/30">
      <Loader2 className="animate-spin text-emerald-600" size={32} />
    </div>
  );

  if (!data) return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-50 to-blue-50/30">
      <p className="text-slate-500">Customer not found</p>
    </div>
  );

  const { customer, summary, invoices, advances, sales } = data;
  const tabs = [
    { id: 'invoices', label: 'Invoices', count: invoices.length, icon: FileText },
    { id: 'advances', label: 'Advances', count: advances.length, icon: Wallet },
    { id: 'ledger', label: 'Ledger', count: sales.length, icon: CreditCard },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/30">
      {/* Header */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
        <div className="max-w-5xl mx-auto">
          <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 mb-3">
            <ArrowLeft size={16} /> Back
          </button>
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-600/20">
              <User size={24} className="text-white" />
            </div>
            <div className="flex-1">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{customer.name}</h1>
              {customer.father_name && <p className="text-sm text-slate-500">S/o {customer.father_name}</p>}
              <div className="flex flex-wrap gap-3 mt-1 text-xs text-slate-500">
                {customer.contact && <span className="flex items-center gap-1"><Phone size={12} />{customer.contact}</span>}
                {customer.city && <span className="flex items-center gap-1"><MapPin size={12} />{customer.city}{customer.state ? `, ${customer.state}` : ''}{customer.pincode ? ` - ${customer.pincode}` : ''}</span>}
              </div>
            </div>
            <button onClick={() => navigate('/pos')} className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-xl text-sm font-semibold shadow-md shadow-emerald-600/20">
              <ShoppingBag size={16} /> New Invoice
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <div className="flex items-center gap-2 mb-2"><ShoppingBag size={14} className="text-emerald-600" /><span className="text-[10px] font-semibold text-slate-500 uppercase">Total Purchases</span></div>
            <div className="text-lg sm:text-xl font-bold text-slate-900">₹{fmtINR(summary.total_purchases)}</div>
            <div className="text-xs text-slate-400 mt-0.5">{summary.total_invoices} invoices</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <div className="flex items-center gap-2 mb-2"><Wallet size={14} className="text-amber-500" /><span className="text-[10px] font-semibold text-slate-500 uppercase">Active Advance</span></div>
            <div className="text-lg sm:text-xl font-bold text-amber-600">₹{fmtINR(summary.total_advance_active)}</div>
            <div className="text-xs text-slate-400 mt-0.5">Available for deduction</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <div className="flex items-center gap-2 mb-2"><TrendingDown size={14} className="text-red-500" /><span className="text-[10px] font-semibold text-slate-500 uppercase">Credit (Udar)</span></div>
            <div className="text-lg sm:text-xl font-bold text-red-600">₹{fmtINR(summary.total_credit)}</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
            <div className="flex items-center gap-2 mb-2"><TrendingUp size={14} className="text-emerald-600" /><span className="text-[10px] font-semibold text-slate-500 uppercase">Net Balance</span></div>
            <div className={`text-lg sm:text-xl font-bold ${summary.net_balance >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>₹{fmtINR(Math.abs(summary.net_balance))}{summary.net_balance < 0 ? ' CR' : ''}</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium transition-colors flex-shrink-0 ${
                tab === t.id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-50'
              }`}>
              <t.icon size={14} /> {t.label} ({t.count})
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {tab === 'invoices' && (
          <div className="space-y-2">
            {invoices.length === 0 ? <div className="bg-white rounded-xl p-12 text-center shadow-sm"><p className="text-sm text-slate-400">No invoices yet</p></div> : invoices.map(inv => (
              <div key={inv.id} className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800 text-sm">{inv.invoice_number || 'Draft'}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      inv.status === 'Finalized' ? 'bg-emerald-100 text-emerald-700' :
                      inv.status === 'Draft' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-700'
                    }`}>{inv.status}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{fmtDate(inv.created_at)} · {inv.items_count} items</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-emerald-600">₹{fmtINR(inv.grand_total)}</span>
                  {inv.invoice_number && <button onClick={() => window.open(`/api/invoices/${inv.id}/pdf`, '_blank')} className="p-1.5 rounded-lg bg-slate-50 hover:bg-slate-100"><ExternalLink size={14} className="text-slate-400" /></button>}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'advances' && (
          <div className="space-y-2">
            {advances.length === 0 ? <div className="bg-white rounded-xl p-12 text-center shadow-sm"><p className="text-sm text-slate-400">No advances</p></div> : advances.map(adv => (
              <div key={adv.id} className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800 text-sm">₹{fmtINR(adv.amount)}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      adv.status === 'Active' ? 'bg-emerald-100 text-emerald-700' :
                      adv.status === 'Used' ? 'bg-slate-100 text-slate-600' : 'bg-red-100 text-red-700'
                    }`}>{adv.status}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{fmtDate(adv.created_at)} · {adv.payment_method}{adv.remaining_amount > 0 ? ` · ₹${fmtINR(adv.remaining_amount)} remaining` : ''}</div>
                </div>
                <button onClick={() => window.open(`/api/advances/${adv.id}/receipt`, '_blank')} className="text-xs font-semibold text-emerald-600 border border-emerald-300 rounded-lg px-3 py-1.5 hover:bg-emerald-50">Receipt</button>
              </div>
            ))}
          </div>
        )}

        {tab === 'ledger' && (
          <div className="space-y-2">
            {sales.length === 0 ? <div className="bg-white rounded-xl p-12 text-center shadow-sm"><p className="text-sm text-slate-400">No ledger entries</p></div> : sales.map(s => (
              <div key={s.id} className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      s.transaction_type === 'debit' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                    }`}>{s.transaction_type === 'debit' ? 'Payment' : 'Credit (Udar)'}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">{s.description}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{fmtDate(s.created_at)}</div>
                </div>
                <span className={`text-sm font-bold ${s.transaction_type === 'debit' ? 'text-emerald-600' : 'text-red-600'}`}>
                  {s.transaction_type === 'debit' ? '+' : '-'}₹{fmtINR(s.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
