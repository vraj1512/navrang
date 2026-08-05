import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, ChevronLeft, RefreshCw, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { get } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const LABELS = {
  'customer_crm.proposal.create': 'Draft creation',
  'customer_crm.proposal.review': 'Draft review',
};

export default function AISafetyPage() {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [status, setStatus] = useState(null);
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({ total: 0, allowed: 0, blocked: 0 });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [statusResponse, eventsResponse] = await Promise.all([
        get('/ai-safety/status'),
        get('/ai-safety/events', { params: { firm_id: currentFirmId, decision: filter === 'all' ? undefined : filter } }),
      ]);
      const statusData = statusResponse.data || statusResponse;
      const eventsData = eventsResponse.data || eventsResponse;
      setStatus(statusData);
      setEvents(eventsData.events || []);
      setSummary(eventsData.summary || { total: 0, allowed: 0, blocked: 0 });
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Unable to load safety ledger');
    } finally {
      setLoading(false);
    }
  }, [currentFirmId, filter]);

  useEffect(() => { load(); }, [load]);

  return (
    <AppLayout>
      <header className="flex items-center gap-3 px-4 md:px-8 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate('/admin')} className="text-gray-600 hover:text-gray-900" aria-label="Back to admin"><ChevronLeft size={20} /></button>
        <div className="min-w-0">
          <h1 className="font-bold text-gray-900">Assisted Workflow Safety</h1>
          <p className="text-xs text-gray-500">Draft-only controls and policy decisions</p>
        </div>
        <button onClick={load} className="ml-auto p-2 text-gray-500 hover:text-emerald-700" aria-label="Refresh safety ledger"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
      </header>

      <main className="px-4 md:px-8 py-4 pb-24 md:pb-8 max-w-6xl">
        <div className="border border-emerald-200 bg-emerald-50 rounded-lg p-4 flex gap-3 mb-4">
          <ShieldCheck className="text-emerald-700 flex-shrink-0" size={20} />
          <div>
            <div className="font-bold text-sm text-emerald-900">No autonomous AI agent is enabled</div>
            <p className="text-xs text-emerald-800 mt-1">The ERP only permits draft creation and human review. It cannot send messages, export customer data, or alter invoices, payments, stock, KYC, users, firms, or gold rates through this workflow.</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-5">
          <div className="bg-white border border-gray-200 rounded-lg p-3"><div className="text-xs text-gray-500">Decisions</div><div className="text-2xl font-bold text-gray-900">{summary.total}</div></div>
          <div className="bg-white border border-emerald-200 rounded-lg p-3"><div className="text-xs text-emerald-700">Allowed drafts</div><div className="text-2xl font-bold text-emerald-700">{summary.allowed}</div></div>
          <div className="bg-white border border-red-200 rounded-lg p-3"><div className="text-xs text-red-700">Blocked attempts</div><div className="text-2xl font-bold text-red-700">{summary.blocked}</div></div>
        </div>

        <div className="flex gap-2 mb-3">
          {['all', 'allowed', 'blocked'].map(value => <button key={value} onClick={() => setFilter(value)} className={`text-xs font-semibold px-3 py-2 rounded-lg border ${filter === value ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'}`}>{value === 'all' ? 'All decisions' : value === 'allowed' ? 'Allowed' : 'Blocked'}</button>)}
        </div>

        {loading ? <div className="py-16 text-center text-sm text-gray-400">Loading safety ledger...</div> : events.length === 0 ? (
          <div className="border border-dashed border-gray-200 rounded-lg p-10 text-center text-sm text-gray-400">No assisted-workflow decisions recorded yet.</div>
        ) : (
          <div className="bg-white border border-gray-100 rounded-lg overflow-hidden">
            {events.map(event => (
              <div key={event.id} className="p-3 border-b border-gray-100 last:border-b-0 flex gap-3">
                {event.decision === 'blocked' ? <AlertOctagon size={18} className="text-red-600 mt-0.5 flex-shrink-0" /> : <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 flex-shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-gray-900">{LABELS[event.action] || event.action}</span><span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${event.decision === 'blocked' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{event.decision}</span><span className="text-[10px] text-gray-500">{event.policy_code}</span></div>
                  <p className="text-xs text-gray-600 mt-1">{event.reason}</p>
                  {event.detected_signals?.length > 0 && <p className="text-[11px] text-amber-700 mt-1">Signals: {event.detected_signals.join(', ')}</p>}
                  <p className="text-[11px] text-gray-400 mt-1">{event.username || 'System'} · {event.timestamp ? new Date(event.timestamp).toLocaleString('en-IN') : ''}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        {status?.guarantees?.length > 0 && <div className="mt-5 text-xs text-gray-500 space-y-1">{status.guarantees.map(item => <p key={item}>• {item}</p>)}</div>}
      </main>
      <BottomNavigation />
    </AppLayout>
  );
}
