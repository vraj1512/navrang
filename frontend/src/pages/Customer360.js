import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, RefreshCw, Plus, Phone, MapPin, Send, CheckCircle2, Clock3, MessageSquareText, Sparkles } from 'lucide-react';
import { get, post } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';
import InvoiceCard from '../components/billing/InvoiceCard';

const TABS = ['Invoices', 'Advances', 'Ledger', 'CRM'];
const fmt = n => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
function initials(name) { return (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase(); }

export default function Customer360() {
  const navigate = useNavigate();
  const { customerId } = useParams();
  const { currentFirmId } = useSecondFirm();
  const [data, setData] = useState(null);
  const [crmData, setCrmData] = useState({ segments: [], interactions: [], proposals: [] });
  const [timeline, setTimeline] = useState({ events: [], truncated: false });
  const [timelineError, setTimelineError] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(0);
  const [crmSaving, setCrmSaving] = useState(false);
  const [interactionForm, setInteractionForm] = useState({ interaction_type: 'showroom_visit', summary: '', outcome: 'open', follow_up_at: '', follow_up_note: '' });
  const [proposalForm, setProposalForm] = useState({ kind: 'whatsapp_draft', proposed_text: '' });

  const loadVersion = useRef(0);
  const fetchData = async () => {
    const version = ++loadVersion.current;
    try {
      setLoading(true);
      setData(null);
      setTimeline({ events: [], truncated: false });
      const timelineRequest = get(`/customer-crm/customers/${customerId}/timeline`, { params: { firm_id: currentFirmId } })
        .then(response => { if (version === loadVersion.current) { setTimeline(response.data || response); setTimelineError(false); } })
        .catch(() => { if (version === loadVersion.current) setTimelineError(true); });
      const [customerResponse, crmResponse] = await Promise.all([
        get(`/customers/${customerId}/360`, { params: { firm_id: currentFirmId } }),
        get(`/customer-crm/customers/${customerId}/profile`, { params: { firm_id: currentFirmId } }),
      ]);
      if (version !== loadVersion.current) return;
      setData(customerResponse.data || customerResponse);
      setCrmData(crmResponse.data || crmResponse);
      await timelineRequest;
    } catch (err) {
      if (version === loadVersion.current) toast.error('Failed to load customer data');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  // currentFirmId must be a dependency: switching NJ↔IE1 while viewing a customer
  // has to refetch, otherwise the page keeps showing the previous firm's invoices/advances.
  useEffect(() => { if (customerId) fetchData(); return () => { loadVersion.current += 1; }; }, [customerId, currentFirmId]); // eslint-disable-line

  if (loading) return (
    <AppLayout>
      <div className="flex items-center justify-center py-32 text-stone-500 dark:text-stone-400">
        <RefreshCw size={24} className="animate-spin" />
      </div>
      <BottomNavigation />
    </AppLayout>
  );

  if (!data) return (
    <AppLayout>
      <div className="flex flex-col items-center justify-center py-32 text-stone-500 dark:text-stone-400">
        <span className="text-sm">Customer not found</span>
        <button onClick={() => navigate(-1)} className="mt-4 text-[hsl(var(--success))] text-sm font-semibold">Go back</button>
      </div>
      <BottomNavigation />
    </AppLayout>
  );

  const c = data.customer || {};
  const s = data.summary || {};
  const invoices = data.invoices || [];
  const advances = data.advances || [];
  const sales = data.sales || [];

  const refreshCrm = async () => {
    const version = loadVersion.current;
    const response = await get(`/customer-crm/customers/${customerId}/profile`, { params: { firm_id: currentFirmId } });
    if (version !== loadVersion.current) return;
    setCrmData(response.data || response);
    try {
      const result = await get(`/customer-crm/customers/${customerId}/timeline`, { params: { firm_id: currentFirmId } });
      if (version !== loadVersion.current) return;
      setTimeline(result.data || result);
      setTimelineError(false);
    } catch { if (version === loadVersion.current) setTimelineError(true); }
  };

  const saveInteraction = async (event) => {
    event.preventDefault();
    if (!interactionForm.summary.trim()) { toast.error('Add a short interaction note'); return; }
    if (interactionForm.outcome === 'follow_up' && !interactionForm.follow_up_at) { toast.error('Choose a follow-up date'); return; }
    setCrmSaving(true);
    try {
      await post(`/customer-crm/customers/${customerId}/interactions`, {
        ...interactionForm,
        summary: interactionForm.summary.trim(),
        follow_up_at: interactionForm.follow_up_at || null,
        follow_up_note: interactionForm.follow_up_note.trim() || null,
      }, { params: { firm_id: currentFirmId } });
      setInteractionForm({ interaction_type: 'showroom_visit', summary: '', outcome: 'open', follow_up_at: '', follow_up_note: '' });
      await refreshCrm();
      toast.success('Interaction recorded');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Unable to save interaction');
    } finally {
      setCrmSaving(false);
    }
  };

  const completeInteraction = async (interactionId) => {
    setCrmSaving(true);
    try {
      await post(`/customer-crm/interactions/${interactionId}/complete`, {}, { params: { firm_id: currentFirmId } });
      await refreshCrm();
      toast.success('Follow-up completed');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Unable to complete follow-up');
    } finally {
      setCrmSaving(false);
    }
  };

  const saveProposal = async (event) => {
    event.preventDefault();
    if (!proposalForm.proposed_text.trim()) { toast.error('Write a draft before saving'); return; }
    setCrmSaving(true);
    try {
      await post(`/customer-crm/customers/${customerId}/ai-proposals`, {
        ...proposalForm,
        proposed_text: proposalForm.proposed_text.trim(),
      }, { params: { firm_id: currentFirmId } });
      setProposalForm({ kind: 'whatsapp_draft', proposed_text: '' });
      await refreshCrm();
      toast.success('Draft saved for review');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Unable to save draft');
    } finally {
      setCrmSaving(false);
    }
  };

  const reviewProposal = async (proposalId, decision) => {
    setCrmSaving(true);
    try {
      await post(`/customer-crm/ai-proposals/${proposalId}/review`, { decision }, { params: { firm_id: currentFirmId } });
      await refreshCrm();
      toast.success(decision === 'approved' ? 'Draft approved for staff use' : 'Draft dismissed');
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Unable to review draft');
    } finally {
      setCrmSaving(false);
    }
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-stone-100">
        <button onClick={() => navigate(-1)} className="text-stone-700 dark:text-stone-300"><ChevronLeft size={22} /></button>
        <span className="font-bold text-stone-900 dark:text-stone-100 text-sm truncate max-w-[200px]">{c.name}</span>
        <button onClick={() => navigate('/pos')} className="bg-[hsl(var(--success))] text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg flex items-center gap-1">
          <Plus size={12} /> Bill
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center gap-4 px-6 py-4 border-b border-stone-100 bg-card">
        <button onClick={() => navigate('/customers')} className="text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 text-sm flex items-center gap-1">
          <ChevronLeft size={16} /> Customers
        </button>
        <span className="text-stone-300">/</span>
        <span className="font-bold text-stone-900 dark:text-stone-100">{c.name}</span>
        <div className="ml-auto flex gap-2">
          {c.contact && (
            <a href={`https://wa.me/91${c.contact}`} target="_blank" rel="noreferrer" className="border border-stone-200 text-sm text-stone-700 dark:text-stone-300 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
              <Phone size={14} /> WhatsApp
            </a>
          )}
          {c.contact && (s.total_invoice_outstanding > 0 || s.net_balance > 0) && (
            <a
              href={`https://wa.me/91${c.contact}?text=${encodeURIComponent(`Navrang Jewellers: Dear ${c.name}, your pending balance is ${fmt(s.total_invoice_outstanding || s.net_balance)}. Kindly clear at your earliest convenience. Thank you!`)}`}
              target="_blank" rel="noreferrer"
              className="border border-[#D9C9A8] dark:border-[#4A3D2A] text-[#7A591D] dark:text-[#C89B4B] text-sm px-3 py-1.5 rounded-xl flex items-center gap-1.5 hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]"
            >
              <Send size={14} /> Reminder
            </a>
          )}
          <button onClick={() => navigate('/pos')} className="bg-[hsl(var(--success))] text-white text-sm font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5">
            <Plus size={14} /> New Bill
          </button>
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 pb-24 md:pb-8">
        {/* Profile card */}
        <div className="bg-card rounded-card p-4 shadow-card border border-stone-100 mb-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-full bg-[hsl(var(--success))] flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
              {initials(c.name)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-stone-900 dark:text-stone-100 text-base">{c.name}</div>
              {c.father_name && <div className="text-xs text-stone-500 dark:text-stone-400">S/o {c.father_name}</div>}
              {c.contact && <div className="text-sm text-stone-500 dark:text-stone-400 flex items-center gap-1 mt-0.5"><Phone size={12} /> {c.contact}</div>}
              {(c.city || c.address) && (
                <div className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1 mt-0.5">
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
          <div className="bg-[hsl(var(--success)/0.08)] rounded-card px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-[hsl(var(--success))]">PURCHASES</div>
            <div className="font-bold text-base mt-0.5 text-[hsl(var(--success))] tabular-nums">{fmt(s.total_purchases)}</div>
            <div className="text-[10px] text-[hsl(var(--success))]">{s.total_invoices || 0} invoices</div>
          </div>
          <div className="bg-[#F1ECE3] dark:bg-[#2A231D] rounded-card px-3 py-3">
            <div className="text-[10px] font-bold tracking-wide text-[#5C4A3F] dark:text-[#CBBBA9]">ADVANCE</div>
            <div className="font-bold text-base mt-0.5 text-[#5C4A3F] dark:text-[#CBBBA9] tabular-nums">{fmt(s.total_advance_active)}</div>
          </div>
          <div className={`rounded-card px-3 py-3 ${(s.total_invoice_outstanding > 0) ? 'bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)]' : 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]'}`}>
            <div className={`text-[10px] font-bold tracking-wide ${s.total_invoice_outstanding > 0 ? 'text-destructive' : 'text-[#7A591D] dark:text-[#C89B4B]'}`}>BALANCE DUE</div>
            <div className={`font-bold text-base mt-0.5 tabular-nums ${s.total_invoice_outstanding > 0 ? 'text-destructive' : 'text-[#7A591D] dark:text-[#C89B4B]'}`}>
              {fmt(s.total_invoice_outstanding || s.net_balance)}
            </div>
            {s.total_invoice_outstanding > 0 && <div className="text-[9px] text-destructive mt-0.5">from invoices</div>}
          </div>
        </div>

        {/* Tabs — scrollable on very small screens */}
        <div className="flex gap-1 bg-stone-100 rounded-xl p-1 mb-4 overflow-x-auto scrollbar-hide">
          {TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`flex-1 min-w-[80px] py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === i ? 'bg-white text-stone-900 dark:text-stone-100 shadow-sm font-semibold' : 'text-stone-500 dark:text-stone-400'
              }`}
            >
              {tab}
              {i === 0 && invoices.length > 0 && <span className="ml-1 text-[10px] opacity-60">{invoices.length}</span>}
              {i === 1 && advances.length > 0 && <span className="ml-1 text-[10px] opacity-60">{advances.length}</span>}
              {i === 3 && crmData.interactions.length > 0 && <span className="ml-1 text-[10px] opacity-60">{crmData.interactions.length}</span>}
            </button>
          ))}
        </div>

        {/* Invoices tab */}
        {activeTab === 0 && (
          <div className="flex flex-col gap-2.5">
            {/* Outstanding invoices banner */}
            {invoices.filter(inv => inv.status === 'Finalized' && (inv.balance_due || 0) > 0.5).length > 0 && (
              <div className="bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)] rounded-card p-3">
                <div className="text-xs font-bold text-destructive mb-2 flex items-center gap-1.5">
                  ⚠️ Outstanding Balances
                </div>
                {invoices.filter(inv => inv.status === 'Finalized' && (inv.balance_due || 0) > 0.5).map(inv => (
                  <div key={inv.id} className="flex items-center justify-between py-1.5 border-b border-[hsl(var(--destructive)/0.3)] last:border-0">
                    <div>
                      <span className="text-xs font-semibold text-stone-800 dark:text-stone-100">{inv.invoice_number}</span>
                      <span className="text-[10px] text-stone-500 dark:text-stone-400 ml-2">
                        {new Date(inv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                      {inv.payment_due_date && (
                        <span className={`text-[10px] ml-2 font-medium ${new Date(inv.payment_due_date) < new Date() ? 'text-destructive' : 'text-[#7A591D] dark:text-[#C89B4B]'}`}>
                          Due: {new Date(inv.payment_due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          {new Date(inv.payment_due_date) < new Date() ? ' ⚠️ Overdue' : ''}
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-bold text-destructive">{fmt(inv.balance_due)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between mt-2 pt-2 border-t border-[hsl(var(--destructive)/0.3)]">
                  <span className="text-xs font-bold text-destructive">Total Due</span>
                  <span className="text-sm font-bold text-destructive">{fmt(invoices.filter(inv => inv.status === 'Finalized').reduce((s, i) => s + Math.max(0, i.balance_due || 0), 0))}</span>
                </div>
              </div>
            )}
            {invoices.length === 0 && (
              <div className="bg-card rounded-card border border-stone-100 shadow-card p-8 text-center text-stone-500 dark:text-stone-400 text-sm">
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
              <div className="bg-card rounded-card border border-stone-100 shadow-card p-8 text-center text-stone-500 dark:text-stone-400 text-sm">
                No advances on record
              </div>
            )}
            {advances.map(adv => (
              <div key={adv.id} className="bg-card rounded-card border border-stone-100 shadow-card p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      adv.status === 'Active' ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                    }`}>{adv.status}</span>
                    <span className="text-xs text-stone-500 dark:text-stone-400 ml-2">
                      {adv.payment_method} · {new Date(adv.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-[hsl(var(--success))]">{fmt(adv.amount)}</div>
                    {adv.remaining_amount < adv.amount && (
                      <div className="text-[10px] text-[#7A591D] dark:text-[#C89B4B]">Left: {fmt(adv.remaining_amount)}</div>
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
              <div className="bg-card rounded-card border border-stone-100 shadow-card p-8 text-center text-stone-500 dark:text-stone-400 text-sm">
                No ledger entries
              </div>
            )}
            {sales.map(entry => (
              <div key={entry.id} className="bg-card rounded-card border border-stone-100 shadow-card p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium text-stone-900 dark:text-stone-100">{entry.description || entry.transaction_type}</div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {new Date(entry.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
                <div className={`font-bold ${entry.transaction_type === 'credit' ? 'text-destructive' : 'text-[hsl(var(--success))]'}`}>
                  {entry.transaction_type === 'credit' ? '-' : '+'}{fmt(entry.amount)}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 3 && (
          <div className="space-y-4">
            {crmData.segments.length > 0 && (
              <div className="bg-card border border-stone-100 rounded-xl p-4">
                <div className="text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wide mb-2">Live segments</div>
                <div className="flex flex-wrap gap-1.5">
                  {crmData.segments.map(segment => (
                    <span key={segment.key} className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border border-[hsl(var(--success)/0.3)]">{segment.label}</span>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={saveInteraction} className="bg-card border border-stone-100 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2"><MessageSquareText size={16} className="text-[hsl(var(--success))]" /><h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Log interaction</h2></div>
              <div className="grid grid-cols-2 gap-2">
                <select value={interactionForm.interaction_type} onChange={e => setInteractionForm(form => ({ ...form, interaction_type: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card">
                  <option value="showroom_visit">Showroom visit</option>
                  <option value="phone_call">Phone call</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="order_discussion">Order discussion</option>
                  <option value="payment_follow_up">Payment follow-up</option>
                  <option value="service">Service</option>
                  <option value="note">Note</option>
                </select>
                <select value={interactionForm.outcome} onChange={e => setInteractionForm(form => ({ ...form, outcome: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card">
                  <option value="open">Open</option>
                  <option value="follow_up">Follow-up needed</option>
                  <option value="completed">Completed</option>
                  <option value="not_interested">Not interested</option>
                </select>
              </div>
              <textarea value={interactionForm.summary} onChange={e => setInteractionForm(form => ({ ...form, summary: e.target.value }))} maxLength={1000} rows={3} placeholder="What did the customer ask for or decide?" className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm resize-y" />
              {interactionForm.outcome === 'follow_up' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="date" value={interactionForm.follow_up_at} onChange={e => setInteractionForm(form => ({ ...form, follow_up_at: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm" />
                  <input value={interactionForm.follow_up_note} onChange={e => setInteractionForm(form => ({ ...form, follow_up_note: e.target.value }))} maxLength={300} placeholder="Follow-up note" className="border border-stone-200 rounded-lg px-3 py-2 text-sm" />
                </div>
              )}
              <button disabled={crmSaving} className="bg-[hsl(var(--success))] text-white text-sm font-semibold px-3 py-2 rounded-lg disabled:opacity-50">Save interaction</button>
            </form>

            <div className="space-y-2">
              <div className="flex items-center gap-2"><Clock3 size={16} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /><h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Timeline</h2></div>
              <p className="text-xs text-stone-500 dark:text-stone-400">Recorded purchases, messages, reminders and notes. Drafts and WhatsApp link clicks are not sent messages.</p>
              <div className="flex flex-wrap gap-2" aria-label="Timeline filters">
                {['all', 'purchase', 'message', 'reminder', 'note', 'interaction'].map(type => <button key={type} onClick={() => setTimelineFilter(type)} aria-pressed={timelineFilter === type} className={`text-xs px-3 py-1 rounded-full border ${timelineFilter === type ? 'bg-[hsl(var(--success))] text-white' : 'bg-white text-stone-600 dark:text-stone-300'}`}>{type === 'all' ? 'All activity' : `${type[0].toUpperCase()}${type.slice(1)}s`}</button>)}
              </div>
              {timelineError ? <div role="alert" className="text-sm text-destructive">Timeline could not be loaded. <button onClick={refreshCrm} className="underline">Retry</button></div> : <>
              {timeline.message_scope === 'explicit_customer_links' && <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">Phone-only messages are excluded when a contact is missing or shared. Only explicitly linked messages are shown.</p>}
              {timeline.truncated && <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">Showing the latest recorded activity. Older records may not appear here.</p>}
              {timeline.events.filter(event => timelineFilter === 'all' || event.type === timelineFilter).length === 0 && <div className="border border-dashed border-stone-200 rounded-xl p-6 text-center text-sm text-stone-500 dark:text-stone-400">No recorded {timelineFilter === 'all' ? 'activity' : `${timelineFilter}s`} for this customer</div>}
              {timeline.events.filter(event => timelineFilter === 'all' || event.type === timelineFilter).map(event => (
                <div key={event.id} className="bg-card border border-stone-100 rounded-xl p-3">
                  <div className="flex justify-between gap-2">
                    <span className="text-xs font-bold text-stone-800 dark:text-stone-100">{(event.interaction_type || event.type).replaceAll('_', ' ')}{event.direction ? ` · ${event.direction === 'in' ? 'Incoming' : event.direction === 'out' ? 'Outgoing' : 'Internal'}` : ''}</span>
                    {event.status && <span className="text-xs text-stone-500 dark:text-stone-400">{event.status.replaceAll('_', ' ')}</span>}
                  </div>
                  <p className="text-sm text-stone-700 dark:text-stone-300 mt-1 whitespace-pre-wrap break-words">{event.summary || 'No text recorded'}</p>
                  {event.amount != null && <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 mt-1">{fmt(event.amount)}</div>}
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">{event.staff ? `${event.staff} · ` : ''}{event.at && !Number.isNaN(new Date(event.at).getTime()) ? new Date(event.at).toLocaleString('en-IN') : 'Date not recorded'} · {event.source.replaceAll('_', ' ')}</div>
                  {event.due_at && <div className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">Due: {event.due_at.slice(0, 10)}</div>}
                  {event.follow_up_at && <div className="flex items-center justify-between gap-2 mt-1"><span className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9]">Follow up: {event.follow_up_at.slice(0, 10)}{event.follow_up_note ? ` · ${event.follow_up_note}` : ''}</span>{event.source === 'customer_interactions' && event.status !== 'completed' && <button disabled={crmSaving} onClick={() => completeInteraction(event.source_id)} className="p-2 text-[hsl(var(--success))] rounded-lg" aria-label="Complete follow-up"><CheckCircle2 size={17} /></button>}</div>}
                  {event.completion_note && <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">{event.completion_note}</p>}
                </div>
              ))}
              </>}
            </div>

            <form onSubmit={saveProposal} className="bg-stone-50 border border-stone-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2"><Sparkles size={16} className="text-[#5C4A3F] dark:text-[#CBBBA9]" /><h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">Draft review</h2></div>
              <select value={proposalForm.kind} onChange={e => setProposalForm(form => ({ ...form, kind: e.target.value }))} className="border border-stone-200 rounded-lg px-3 py-2 text-sm bg-card">
                <option value="whatsapp_draft">WhatsApp draft</option>
                <option value="follow_up">Follow-up draft</option>
                <option value="customer_summary">Customer summary</option>
              </select>
              <textarea value={proposalForm.proposed_text} onChange={e => setProposalForm(form => ({ ...form, proposed_text: e.target.value }))} maxLength={2000} rows={3} placeholder="Write or paste a proposed draft for review" className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm resize-y bg-card" />
              <button disabled={crmSaving} className="border border-border text-[#5C4A3F] dark:text-[#CBBBA9] bg-card text-sm font-semibold px-3 py-2 rounded-lg disabled:opacity-50">Save for review</button>
              <p className="text-[11px] leading-4 text-stone-500 dark:text-stone-400">Approved drafts remain drafts. Staff must copy, verify, and send any customer message through the authorized workflow.</p>
            </form>

            {crmData.proposals.length > 0 && <div className="space-y-2">
              {crmData.proposals.map(proposal => (
                <div key={proposal.id} className="bg-card border border-stone-100 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-stone-700 dark:text-stone-300">{proposal.kind.replaceAll('_', ' ')}</span><span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-stone-100 text-stone-600 dark:text-stone-300">{proposal.status.replaceAll('_', ' ')}</span></div>
                  <p className="text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap mt-2">{proposal.proposed_text}</p>
                  {proposal.status === 'pending_review' && <div className="flex gap-2 mt-3"><button disabled={crmSaving} onClick={() => reviewProposal(proposal.id, 'approved')} className="text-xs font-semibold text-[hsl(var(--success))]">Approve</button><button disabled={crmSaving} onClick={() => reviewProposal(proposal.id, 'dismissed')} className="text-xs font-semibold text-destructive">Dismiss</button></div>}
                </div>
              ))}
            </div>}
          </div>
        )}
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
