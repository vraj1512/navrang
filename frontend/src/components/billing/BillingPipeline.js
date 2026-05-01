import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { ArrowLeft, Receipt, FileText, ListOrdered, Wallet, CreditCard, Coins, ChevronRight } from 'lucide-react';

const PAGES = [
  { id: 'pos', label: 'POS', icon: Receipt, path: '/pos' },
  { id: 'invoices', label: 'Invoices', icon: FileText, path: '/invoices' },
  { id: 'gst', label: 'Pending', icon: ListOrdered, path: '/gst-queue' },
  { id: 'udhar', label: 'Udhar', icon: CreditCard, path: '/customer-installments' },
  { id: 'advance', label: 'Advance', icon: Wallet, path: '/advance-money' },
  { id: 'gold-purchase', label: 'Reconcile', icon: Coins, path: '/gold-purchase' },
];

export default function BillingPipeline({ active, collapsed = false }) {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const fetchStats = async () => { try { const r = await get('/billing/today-stats', { params: { firm_id: currentFirmId } }); setStats(r.data || r); } catch {} };
    fetchStats();
    const iv = setInterval(fetchStats, 60000);
    return () => clearInterval(iv);
  }, [currentFirmId]); // eslint-disable-line

  const fmt = n => { if (!n) return '₹0'; if (n >= 100000) return `₹${(n/100000).toFixed(1)}L`; if (n >= 1000) return `₹${(n/1000).toFixed(1)}K`; return `₹${n}`; };

  return (
    <div className="bg-white border-b border-slate-100">
      <div className="flex items-center justify-between px-4 py-2">
        <button onClick={() => navigate('/')} className="flex items-center gap-2 text-slate-500 hover:text-slate-700 transition-colors touch-manipulation active:scale-[0.97]">
          <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center"><ArrowLeft size={14} /></div>
          <span className="text-xs font-medium hidden sm:inline">Dashboard</span>
        </button>
        {stats && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] font-semibold text-emerald-700">Today: {stats.today_count} bill{stats.today_count !== 1 ? 's' : ''} · {fmt(stats.today_amount)}</span>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="flex items-center justify-center gap-1 px-3 pb-2 overflow-x-auto scrollbar-hide">
          {PAGES.map((p, i) => {
            const Icon = p.icon; const isActive = p.id === active;
            const badge = p.id === 'invoices' ? stats?.total_invoices : p.id === 'gst' ? stats?.pending_estimates : null;
            return (
              <React.Fragment key={p.id}>
                {i > 0 && <ChevronRight size={10} className="text-slate-300 flex-shrink-0" />}
                <button onClick={() => navigate(p.path)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all flex-shrink-0 touch-manipulation active:scale-[0.97] min-h-[36px] ${isActive ? 'bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-sm shadow-emerald-600/20' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                  <Icon size={13} />{p.label}
                  {badge > 0 && <span className={`text-[9px] font-bold px-1.5 rounded-full ${isActive ? 'bg-white/25 text-white' : p.id === 'gst' ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'}`}>{badge}</span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
