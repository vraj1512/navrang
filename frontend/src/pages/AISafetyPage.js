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
      <header className="flex items-center gap-3 px-4 md:px-8 py-4 bg-card border-b border-stone-100">
        <button onClick={() => navigate('/admin')} className="text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100" aria-label="Back to admin"><ChevronLeft size={20} /></button>
        <div className="min-w-0">
          <h1 className="font-display font-bold text-stone-900 dark:text-stone-100">Assisted Workflow Safety</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">Draft-only controls and policy decisions</p>
        </div>
        <button onClick={load} className="ml-auto p-2 text-stone-500 dark:text-stone-400 hover:text-[hsl(var(--success))]" aria-label="Refresh safety ledger"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} /></button>
      </header>

      <main className="px-4 md:px-8 py-4 pb-24 md:pb-8 max-w-6xl">
        <div className="border border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] rounded-lg p-4 flex gap-3 mb-4">
          <ShieldCheck className="text-[hsl(var(--success))] flex-shrink-0" size={20} />
          <div>
            <div className="font-bold text-sm text-[hsl(var(--success))]">No autonomous AI agent is enabled</div>
            <p className="text-xs text-[hsl(var(--success))] mt-1">The ERP only permits draft creation and human review. It cannot send messages, export customer data, or alter invoices, payments, stock, KYC, users, firms, or gold rates through this workflow.</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-5">
          <div className="bg-card border border-stone-200 rounded-lg p-3"><div className="text-xs text-stone-500 dark:text-stone-400">Decisions</div><div className="text-2xl font-bold text-stone-900 dark:text-stone-100">{summary.total}</div></div>
          <div className="bg-card border border-[hsl(var(--success)/0.3)] rounded-lg p-3"><div className="text-xs text-[hsl(var(--success))]">Allowed drafts</div><div className="text-2xl font-bold text-[hsl(var(--success))]">{summary.allowed}</div></div>
          <div className="bg-card border border-[hsl(var(--destructive)/0.3)] rounded-lg p-3"><div className="text-xs text-destructive">Blocked attempts</div><div className="text-2xl font-bold text-destructive">{summary.blocked}</div></div>
        </div>

        <div className="flex gap-2 mb-3">
          {['all', 'allowed', 'blocked'].map(value => <button key={value} onClick={() => setFilter(value)} className={`text-xs font-semibold px-3 py-2 rounded-lg border ${filter === value ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 dark:text-stone-300 border-stone-200'}`}>{value === 'all' ? 'All decisions' : value === 'allowed' ? 'Allowed' : 'Blocked'}</button>)}
        </div>

        {loading ? <div className="py-16 text-center text-sm text-stone-500 dark:text-stone-400">Loading safety ledger...</div> : events.length === 0 ? (
          <div className="border border-dashed border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500 dark:text-stone-400">No assisted-workflow decisions recorded yet.</div>
        ) : (
          <div className="bg-card border border-stone-100 rounded-lg overflow-hidden">
            {events.map(event => (
              <div key={event.id} className="p-3 border-b border-stone-100 last:border-b-0 flex gap-3">
                {event.decision === 'blocked' ? <AlertOctagon size={18} className="text-destructive mt-0.5 flex-shrink-0" /> : <CheckCircle2 size={18} className="text-[hsl(var(--success))] mt-0.5 flex-shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-stone-900 dark:text-stone-100">{LABELS[event.action] || event.action}</span><span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${event.decision === 'blocked' ? 'bg-[hsl(var(--destructive)/0.08)] text-destructive' : 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'}`}>{event.decision}</span><span className="text-[10px] text-stone-500 dark:text-stone-400">{event.policy_code}</span></div>
                  <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">{event.reason}</p>
                  {event.detected_signals?.length > 0 && <p className="text-[11px] text-[#7A591D] dark:text-[#C89B4B] mt-1">Signals: {event.detected_signals.join(', ')}</p>}
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">{event.username || 'System'} · {event.timestamp ? new Date(event.timestamp).toLocaleString('en-IN') : ''}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        {status?.guarantees?.length > 0 && <div className="mt-5 text-xs text-stone-500 dark:text-stone-400 space-y-1">{status.guarantees.map(item => <p key={item}>• {item}</p>)}</div>}
      </main>
      <BottomNavigation />
    </AppLayout>
  );
}
