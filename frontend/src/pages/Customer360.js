import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, RefreshCw, Plus, Phone, MapPin, Send } from 'lucide-react';
import { get } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import InvoiceCard from '../components/billing/InvoiceCard';

const TABS = ['Invoices', 'Advances', 'Ledger'];
const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
function initials(name) { return (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase(); }

export default function Customer360() {
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { currentFirmId } = useSecondFirm();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(0);

  const fetchData = async () => {
    try {
      setLoading(true);
      const res = await get(`/customers/${customerId}/360`, { params: { firm_id: currentFirmId } });
      setData(res.data || res);
    } catch (err) {
      toast.error('Failed to load customer data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (customerId) fetchData(); }, [customerId]); // eslint-disable-line

  if (loading) return (
    <AppLayout>
      <div className="flex items-center justify-center py-32 text-gray-400">
        <RefreshCw size={24} className="animate-spin" />
      </div>
      <BottomNavigation />
    </AppLayout>
  );

  if (!data) return (
    <AppLayout>
      <div className="flex flex-col items-center justify-center py-32 text-gray-400">
        <span className="text-sm">Customer not found</span>
        <button onClick={() => navigate(-1)} className="mt-4 text-emerald-600 text-sm font-semibold">Go back</button>
      </div>
      <BottomNavigation />
    </AppLayout>
  );

  const c = data.customer || {};
  const s = data.summary || {};
  const invoices = data.invoices || [];
  const advances = data.advances || [];
  const sales = data.sales || [];

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="text-gray-700"><ChevronLeft size={22} /></button>
        <span className="font-bold text-gray-900 text-sm truncate max-w-[200px]">{c.name}</span>
        <button onClick={() => navigate('/pos')} className="bg-emerald-600 text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg flex items-center gap-1">
          <Plus size={12} /> Bill
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center gap-4 px-6 py-4 border-b border-gray-100 bg-white">
        <button onClick={() => navigate('/customers')} className="text-gray-500 hover:text-gray-800 text-sm flex items-center gap-1">
          <ChevronLeft size={16} /> Customers
        </button>
        <span className="text-gray-300">/</span>
        <span className="font-bold text-gray-900">{c.name}</span>
        <div className="ml-auto flex gap-2">
          {c.contact && (
            <a href={`https://wa.me/91${c.contact}`} target="_blank" rel="noreferrer" className="border border-gray-200 text-sm text-gray-700 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
              <Phone size={14} /> WhatsApp
            </a>
          )}
          {c.contact && (s.total_invoice_outstanding > 0 || s.net_balance > 0) && (
            <a
              href={`https://wa.me/91${c.contact}?text=${encodeURIComponent(`Navrang Jewellers: Dear ${c.name}, your pending balance is ${fmt(s.total_invoice_outstanding || s.net_balance)}. Kindly clear at your earliest convenience. Thank you!`)}`}
              target="_blank" rel="noreferrer"
              className="border border-amber-300 text-amber-700 text-sm px-3 py-1.5 rounded-xl flex items-center gap-1.5 hover:bg-amber-50"
            >
              <Send size={14} /> Reminder
            </a>
          )}
          <button onClick={() => navigate('/pos')} className="bg-emerald-600 text-white text-sm font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5">
            <Plus size={14} /> New Bill
          </button>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
        {/* Profile card */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-full bg-emerald-600 flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
              {initials(c.name)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-gray-900 text-base">{c.name}</div>
              {c.father_name && <div className="text-xs text-gray-500">S/o {c.father_name}</div>}
              {c.contact && <div className="text-sm text-gray-500 flex items-center gap-1 mt-0.5"><Phone size={12} /> {c.contact}</div>}
              {(c.city || c.address) && (
                <div className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
                  <MapPin size={11} />
                  {[c.address, c.village, c.city, c.state].filter(Boolean).join(', ')}
                  {c.pincode && ` - ${c.pincode}`}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="bg-emerald-50 rounded-2xl px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-emerald-600">PURCHASES</div>
            <div className="font-bold text-base mt-0.5 text-emerald-600 tabular-nums">{fmt(s.total_purchases)}</div>
            <div className="text-[10px] text-emerald-500">{s.total_invoices || 0} invoices</div>
          </div>
          <div className="bg-blue-50 rounded-2xl px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-blue-600">ADVANCE</div>
            <div className="font-bold text-base mt-0.5 text-blue-600 tabular-nums">{fmt(s.total_advance_active)}</div>
          </div>
          <div className={`rounded-2xl px-3 py-3 ${(s.total_invoice_outstanding > 0) ? 'bg-red-50 border border-red-200' : 'bg-amber-50'}`}>
            <div className={`text-[10px] font-bold tracking-wide ${s.total_invoice_outstanding > 0 ? 'text-red-600' : 'text-amber-600'}`}>BALANCE DUE</div>
            <div className={`font-bold text-base mt-0.5 tabular-nums ${s.total_invoice_outstanding > 0 ? 'text-red-600' : 'text-amber-600'}`}>
              {fmt(s.total_invoice_outstanding || s.net_balance)}
            </div>
            {s.total_invoice_outstanding > 0 && <div className="text-[9px] text-red-400 mt-0.5">from invoices</div>}
          </div>
        </div>

        {/* Tabs — scrollable on very small screens */}
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-4 overflow-x-auto scrollbar-hide">
          {TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`flex-1 min-w-[80px] py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === i ? 'bg-white text-gray-900 shadow-sm font-semibold' : 'text-gray-500'
              }`}
            >
              {tab}
              {i === 0 && invoices.length > 0 && <span className="ml-1 text-[10px] opacity-60">{invoices.length}</span>}
              {i === 1 && advances.length > 0 && <span className="ml-1 text-[10px] opacity-60">{advances.length}</span>}
            </button>
          ))}
        </div>

        {/* Invoices tab */}
        {activeTab === 0 && (
          <div className="flex flex-col gap-2.5">
            {/* Outstanding invoices banner */}
            {invoices.filter(inv => inv.status === 'Finalized' && (inv.balance_due || 0) > 0.5).length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-3">
                <div className="text-xs font-bold text-red-700 mb-2 flex items-center gap-1.5">
                  ⚠️ Outstanding Balances
                </div>
                {invoices.filter(inv => inv.status === 'Finalized' && (inv.balance_due || 0) > 0.5).map(inv => (
                  <div key={inv.id} className="flex items-center justify-between py-1.5 border-b border-red-100 last:border-0">
                    <div>
                      <span className="text-xs font-semibold text-gray-800">{inv.invoice_number}</span>
                      <span className="text-[10px] text-gray-400 ml-2">
                        {new Date(inv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                      {inv.payment_due_date && (
                        <span className={`text-[10px] ml-2 font-medium ${new Date(inv.payment_due_date) < new Date() ? 'text-red-600' : 'text-amber-600'}`}>
                          Due: {new Date(inv.payment_due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          {new Date(inv.payment_due_date) < new Date() ? ' ⚠️ Overdue' : ''}
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-bold text-red-600">{fmt(inv.balance_due)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between mt-2 pt-2 border-t border-red-200">
                  <span className="text-xs font-bold text-red-700">Total Due</span>
                  <span className="text-sm font-bold text-red-700">{fmt(invoices.filter(inv => inv.status === 'Finalized').reduce((s, i) => s + Math.max(0, i.balance_due || 0), 0))}</span>
                </div>
              </div>
            )}
            {invoices.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-400 text-sm">
                No invoices yet
              </div>
            )}
            {invoices.map(inv => (
              <InvoiceCard key={inv.id} invoice={inv} onRefresh={fetchData} />
            ))}
          </div>
        )}

        {/* Advances tab */}
        {activeTab === 1 && (
          <div className="flex flex-col gap-2.5">
            {advances.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-400 text-sm">
                No advances on record
              </div>
            )}
            {advances.map(adv => (
              <div key={adv.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      adv.status === 'Active' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-600'
                    }`}>{adv.status}</span>
                    <span className="text-xs text-gray-400 ml-2">
                      {adv.payment_method} · {new Date(adv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-emerald-600">{fmt(adv.amount)}</div>
                    {adv.remaining_amount < adv.amount && (
                      <div className="text-[10px] text-amber-600">Left: {fmt(adv.remaining_amount)}</div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Ledger tab */}
        {activeTab === 2 && (
          <div className="flex flex-col gap-2.5">
            {sales.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-400 text-sm">
                No ledger entries
              </div>
            )}
            {sales.map(entry => (
              <div key={entry.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-gray-900">{entry.description || entry.transaction_type}</div>
                  <div className="text-xs text-gray-400">
                    {new Date(entry.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
                <div className={`font-bold ${entry.transaction_type === 'credit' ? 'text-red-600' : 'text-emerald-600'}`}>
                  {entry.transaction_type === 'credit' ? '-' : '+'}{fmt(entry.amount)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
