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
  vip: 'bg-amber-100 text-amber-800 border-amber-200',
  pending_payment: 'bg-red-100 text-red-700 border-red-200',
  dormant: 'bg-slate-100 text-slate-700 border-slate-200',
  follow_up_due: 'bg-blue-100 text-blue-700 border-blue-200',
  custom_order: 'bg-violet-100 text-violet-700 border-violet-200',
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
      <header className="flex items-center gap-3 px-4 md:px-8 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate('/customers')} className="text-gray-600 hover:text-gray-900" aria-label="Back to customers"><ChevronLeft size={20} /></button>
        <div className="min-w-0">
          <h1 className="font-bold text-gray-900">Customer Segments</h1>
          <p className="text-xs text-gray-500">Live groups calculated from ERP activity</p>
        </div>
        <button onClick={load} className="ml-auto p-2 text-gray-500 hover:text-emerald-700" aria-label="Refresh segments"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
      </header>

      <main className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        <SavedSegments />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 mb-5">
          <button
            onClick={() => setSelected(null)}
            className={`text-left border rounded-lg p-3 ${selected === null ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 bg-white'}`}
          >
            <div className="text-xs font-semibold text-gray-600">All Customers</div>
            <div className="text-xl font-bold text-gray-900 mt-1">{data?.total_customers || 0}</div>
          </button>
          {definitions.map(def => (
            <button
              key={def.key}
              onClick={() => setSelected(selected === def.key ? null : def.key)}
              className={`text-left border rounded-lg p-3 transition-colors ${selected === def.key ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 bg-white hover:border-gray-300'}`}
            >
              <div className="text-xs font-semibold text-gray-700">{def.label}</div>
              <div className="text-xl font-bold text-gray-900 mt-1">{def.count}</div>
            </button>
          ))}
        </div>

        {selected && definitions.find(def => def.key === selected) && (
          <p className="text-sm text-gray-500 mb-3">{definitions.find(def => def.key === selected).description}</p>
        )}
        {data?.truncated && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 p-3 rounded-lg mb-3">Showing the first 500 active customers. Use the directory to locate others.</p>}

        {loading ? (
          <div className="py-16 text-center text-gray-400 text-sm">Calculating customer segments...</div>
        ) : customers.length === 0 ? (
          <div className="py-16 text-center text-gray-400 text-sm">No customers match this segment.</div>
        ) : (
          <div className="bg-white border border-gray-100 rounded-lg overflow-hidden">
            {customers.map(customer => (
              <button
                key={customer.id}
                onClick={() => navigate(`/customer/${customer.id}`)}
                className="w-full flex items-center gap-3 p-3 border-b border-gray-100 last:border-b-0 text-left hover:bg-gray-50"
              >
                <div className="w-9 h-9 rounded-full bg-emerald-700 text-white flex items-center justify-center flex-shrink-0"><Users size={16} /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-gray-900 truncate">{customer.name}</div>
                  <div className="text-xs text-gray-500 truncate">{[customer.contact, customer.city].filter(Boolean).join(' · ') || 'No contact details'}</div>
                </div>
                <div className="hidden sm:flex gap-1 flex-wrap justify-end">
                  {customer.segments.map(key => <span key={key} className={`border text-[10px] font-semibold px-2 py-0.5 rounded-full ${SEGMENT_COLORS[key] || 'bg-gray-100 text-gray-700 border-gray-200'}`}>{definitions.find(def => def.key === key)?.label || key}</span>)}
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
