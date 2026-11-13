import React, { useEffect, useState } from 'react';
import { ChevronLeft, RefreshCw, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { get } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import SavedSegments from '../features/customers2/components/SavedSegments';

const SEGMENT_COLORS = {
  vip: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
  pending_payment: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]',
  dormant: 'bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-200',
  follow_up_due: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
  custom_order: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border',
};

export default function CustomerSegmentsPage() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setLoading(true);
      const response = await get('/customer-crm/segments', { params: { firm_id: currentFirmId, segment: selected || undefined } });
      setData(response.data || response);
    } catch {
      toast.error('Unable to load customer segments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [currentFirmId, selected]); // eslint-disable-line

  const definitions = data?.definitions || [];
  const customers = data?.customers || [];

  return (
    <AppLayout>
      <header className="flex items-center gap-3 px-4 md:px-8 py-4 bg-white border-b border-stone-100">
        <button onClick={() => navigate('/customers')} className="text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100" aria-label="Back to customers"><ChevronLeft size={20} /></button>
        <div className="min-w-0">
          <h1 className="font-bold text-stone-900 dark:text-stone-100">Customer Segments</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">Live groups calculated from ERP activity</p>
        </div>
        <button onClick={load} className="ml-auto p-2 text-stone-500 dark:text-stone-400 hover:text-[hsl(var(--success))]" aria-label="Refresh segments"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
      </header>

      <main className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        <SavedSegments />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 mb-5">
          <button
            onClick={() => setSelected(null)}
            className={`text-left border rounded-lg p-3 ${selected === null ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)]' : 'border-stone-200 bg-white'}`}
          >
            <div className="text-xs font-semibold text-stone-600 dark:text-stone-300">All Customers</div>
            <div className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1">{data?.total_customers || 0}</div>
          </button>
          {definitions.map(def => (
            <button
              key={def.key}
              onClick={() => setSelected(selected === def.key ? null : def.key)}
              className={`text-left border rounded-lg p-3 transition-colors ${selected === def.key ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)]' : 'border-stone-200 bg-white hover:border-stone-300'}`}
            >
              <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">{def.label}</div>
              <div className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1">{def.count}</div>
            </button>
          ))}
        </div>

        {selected && definitions.find(def => def.key === selected) && (
          <p className="text-sm text-stone-500 dark:text-stone-400 mb-3">{definitions.find(def => def.key === selected).description}</p>
        )}
        {data?.truncated && <p className="text-xs text-[#9C7530] dark:text-[#C89B4B] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border border-[#D9C9A8] dark:border-[#4A3D2A] p-3 rounded-lg mb-3">Showing the first 500 active customers. Use the directory to locate others.</p>}

        {loading ? (
          <div className="py-16 text-center text-stone-500 dark:text-stone-400 text-sm">Calculating customer segments...</div>
        ) : customers.length === 0 ? (
          <div className="py-16 text-center text-stone-500 dark:text-stone-400 text-sm">No customers match this segment.</div>
        ) : (
          <div className="bg-white border border-stone-100 rounded-lg overflow-hidden">
            {customers.map(customer => (
              <button
                key={customer.id}
                onClick={() => navigate(`/customer/${customer.id}`)}
                className="w-full flex items-center gap-3 p-3 border-b border-stone-100 last:border-b-0 text-left hover:bg-stone-50"
              >
                <div className="w-9 h-9 rounded-full bg-[hsl(var(--success))] text-white flex items-center justify-center flex-shrink-0"><Users size={16} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-stone-900 dark:text-stone-100 truncate">{customer.name}</div>
                  <div className="text-xs text-stone-500 dark:text-stone-400 truncate">{[customer.contact, customer.city].filter(Boolean).join(' · ') || 'No contact details'}</div>
                </div>
                <div className="hidden sm:flex gap-1 flex-wrap justify-end">
                  {customer.segments.map(key => <span key={key} className={`border text-[10px] font-semibold px-2 py-0.5 rounded-full ${SEGMENT_COLORS[key] || 'bg-stone-100 text-stone-700 dark:text-stone-300 border-stone-200'}`}>{definitions.find(def => def.key === key)?.label || key}</span>)}
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
      <BottomNavigation />
    </AppLayout>
  );
}
