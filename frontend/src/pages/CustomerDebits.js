import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  ArrowLeft, CreditCard, Plus, DollarSign, Calendar,
  CheckCircle2, AlertCircle, Search, FileText, ExternalLink,
  Clock, X, ChevronDown, Bell
} from 'lucide-react';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { useAuth } from '../contexts/AuthContext';

const fmtINR = (v) =>
  '₹' + parseFloat(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const daysSince = (isoDate) => {
  const d = new Date(isoDate);
  const now = new Date();
  return Math.floor((now - d) / 86400000);
};

const StatusBadge = ({ status, daysOld }) => {
  const s = (status || '').toLowerCase();
  if (s === 'paid')
    return <Badge className="bg-[hsl(var(--success))] text-white text-xs"><CheckCircle2 className="h-3 w-3 mr-1" />Paid</Badge>;
  if (s === 'partial')
    return <Badge className="bg-[#B58A3A] text-white text-xs">Partial</Badge>;
  if (s === 'overdue' || daysOld > 30)
    return <Badge className="bg-destructive text-white text-xs"><AlertCircle className="h-3 w-3 mr-1" />Overdue</Badge>;
  return <Badge className="bg-[#B58A3A] text-white text-xs"><Clock className="h-3 w-3 mr-1" />Pending</Badge>;
};

const CustomerDebits = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const { isAdmin } = useAuth();
  const [refreshingOverdue, setRefreshingOverdue] = useState(false);

  const refreshOverdue = async () => {
    if (refreshingOverdue) return;
    setRefreshingOverdue(true);
    try {
      const res = await post('/customer-debits/update-overdue', {});
      toast.success(`${res?.updated ?? res?.data?.updated ?? 0} debits re-checked for overdue status`);
      fetchDebits();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Could not refresh overdue statuses');
    } finally {
      setRefreshingOverdue(false);
    }
  };

  const [activeTab, setActiveTab] = useState('debits');
  const [debits, setDebits] = useState([]);
  const [pendingInvoices, setPendingInvoices] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [remindersLoading, setRemindersLoading] = useState(false);
  const [showReminderForm, setShowReminderForm] = useState(false);
  const [reminderForm, setReminderForm] = useState({ customer_id: '', customer_name: '', amount: '', due_date: '' });
  const [loading, setLoading] = useState(true);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');

  // Customer search for the create form
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  const [formData, setFormData] = useState({
    customer_id: '', customer_name: '', debit_amount: '',
    description: '', due_date: '', notes: ''
  });

  // Inline payment modal state (replaces browser prompt())
  const [paymentModal, setPaymentModal] = useState(null); // { debitId, maxAmount, customerName }
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  useEffect(() => {
    if (activeTab === 'debits') fetchDebits();
    else if (activeTab === 'reminders') fetchReminders();
    else fetchPendingInvoices();
  }, [statusFilter, activeTab, currentFirmId]);

  const fetchReminders = async () => {
    setRemindersLoading(true);
    try {
      const data = await get(`/payment-reminders?page_size=100&firm_id=${currentFirmId}${statusFilter !== 'all' ? `&status=${statusFilter}` : ''}`);
      // apiCall returns the axios response: body is in .data. The old page
      // read data.items directly and silently rendered an empty list.
      setReminders(data.data?.items || data.items || []);
    } catch {
      toast.error('Failed to load reminders');
    } finally {
      setRemindersLoading(false);
    }
  };

  const handleCreateReminder = async (e) => {
    e.preventDefault();
    if (!reminderForm.customer_id) { toast.error('Select a customer from the search results'); return; }
    if (!reminderForm.amount || parseFloat(reminderForm.amount) <= 0) { toast.error('Amount must be > 0'); return; }
    if (!reminderForm.due_date) { toast.error('Pick a due date'); return; }
    try {
      await post('/payment-reminders', {
        customer_id: reminderForm.customer_id,
        due_date: reminderForm.due_date,
        amount: parseFloat(reminderForm.amount),
        reminder_type: 'custom',
        firm_id: currentFirmId,
      });
      toast.success('Reminder created');
      setShowReminderForm(false);
      setReminderForm({ customer_id: '', customer_name: '', amount: '', due_date: '' });
      setCustomerSearch('');
      fetchReminders();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Failed to create reminder');
    }
  };

  const handleReminderAction = async (reminderId, action) => {
    try {
      // mark-sent requires notification_type (backend reminders.py); the
      // manual path records a WhatsApp reminder the owner sent themselves.
      const url = action === 'mark-sent'
        ? `/payment-reminders/${reminderId}/mark-sent?notification_type=whatsapp&success=true`
        : `/payment-reminders/${reminderId}/${action}`;
      await put(url);
      toast.success(action === 'mark-paid' ? 'Marked paid' : action === 'mark-sent' ? 'Marked as sent' : 'Reminder cancelled');
      fetchReminders();
    } catch (error) {
      toast.error(error?.response?.data?.detail || `Failed to ${action.replace('-', ' ')}`);
    }
  };

  const fetchDebits = async () => {
    setLoading(true);
    try {
      let url = `/customer-debits?page_size=100&firm_id=${currentFirmId}`;
      if (statusFilter !== 'all') {
        url += `&status=${statusFilter}`;
      }
      const data = await get(url);
      setDebits(data.data?.items || []);
    } catch {
      toast.error('Failed to load debits');
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingInvoices = async () => {
    setInvoicesLoading(true);
    try {
      const res = await get(`/invoices?has_balance=true&status=Finalized&firm_id=${currentFirmId}&limit=200`);
      setPendingInvoices(res.data?.invoices || []);
    } catch {
      toast.error('Failed to load pending invoices');
    } finally {
      setInvoicesLoading(false);
    }
  };

  const handleCreateDebit = async (e) => {
    e.preventDefault();
    if (!formData.customer_id) {
      toast.error('Please select a customer from the search results');
      return;
    }
    try {
      await post('/customer-debits', {
        ...formData,
        debit_amount: parseFloat(formData.debit_amount),
        due_date: formData.due_date || null,
        firm_id: currentFirmId,
      });
      toast.success('Debit entry created');
      setShowCreateForm(false);
      setFormData({ customer_id: '', customer_name: '', debit_amount: '', description: '', due_date: '', notes: '' });
      setCustomerSearch('');
      fetchDebits();
    } catch {
      toast.error('Failed to create debit');
    }
  };

  const openPaymentModal = (debit) => {
    setPaymentModal({ debitId: debit.id, maxAmount: debit.remaining_amount, customerName: debit.customer_name });
    setPaymentAmount(String(debit.remaining_amount));
    setPaymentMethod('cash');
  };

  const submitPayment = async () => {
    const amt = parseFloat(paymentAmount);
    if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return; }
    if (amt > paymentModal.maxAmount) { toast.error('Amount exceeds outstanding balance'); return; }
    setPaymentSubmitting(true);
    try {
      await post(`/customer-debits/${paymentModal.debitId}/payments`, {
        payment_amount: amt,
        payment_method: paymentMethod,
        notes: ''
      });
      toast.success('Payment recorded');
      setPaymentModal(null);
      fetchDebits();
    } catch {
      toast.error('Failed to record payment');
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const filteredDebits = debits.filter(d => {
    const q = searchTerm.toLowerCase();
    return (
      d.customer_name?.toLowerCase().includes(q) ||
      d.description?.toLowerCase().includes(q)
    );
  });

  const filteredInvoices = pendingInvoices.filter(inv => {
    const q = searchTerm.toLowerCase();
    return (
      inv.customer_name?.toLowerCase().includes(q) ||
      inv.invoice_number?.toLowerCase().includes(q) ||
      inv.customer_whatsapp?.includes(q)
    );
  });

  const filteredRemindersList = reminders.filter(r => {
    const q = searchTerm.toLowerCase();
    return (
      r.customer_name?.toLowerCase().includes(q) ||
      r.customer_id?.toLowerCase().includes(q)
    );
  });

  const debitsTotal = filteredDebits.reduce((s, d) => s + (d.remaining_amount || 0), 0);
  const invoicesTotal = filteredInvoices.reduce((s, i) => s + (i.balance_due || 0), 0);

  const firmLabel = currentFirmId === 'IE1' ? 'IE1' : 'NJ';

  return (
    <div className="min-h-screen bg-[hsl(var(--destructive)/0.08)] p-4 md:p-6">

      {/* Header */}
      <div className="max-w-6xl mx-auto mb-5">
        <div className="flex items-center gap-3 mb-1">
          <Button variant="ghost" size="sm" onClick={() => navigate('/')} className="hover:bg-muted">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-2xl md:text-3xl font-bold text-stone-800 dark:text-white flex items-center gap-2">
              💳 Customer Dues
              <span className="text-sm font-normal bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 px-2 py-0.5 rounded-full">
                {firmLabel}
              </span>
            </h1>
            <p className="text-stone-500 dark:text-stone-400 text-sm mt-0.5">
              Udhar entries and invoices with outstanding balance — {firmLabel} firm
            </p>
          </div>
          {activeTab === 'debits' && (
            <Button
              onClick={() => setShowCreateForm(!showCreateForm)}
              className="bg-destructive text-white"
            >
              <Plus className="h-4 w-4 mr-1" />
              New Udhar
            </Button>
          )}
          {activeTab === 'reminders' && (
            <Button
              onClick={() => setShowReminderForm(!showReminderForm)}
              className="bg-primary text-white"
            >
              <Plus className="h-4 w-4 mr-1" />
              New Reminder
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-6xl mx-auto mb-4">
        <div className="flex gap-1 bg-card dark:bg-stone-800/60 rounded-lg p-1 w-fit border border-stone-200 dark:border-stone-700">
          <button
            onClick={() => { setActiveTab('debits'); setSearchTerm(''); }}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'debits'
                ? 'bg-white dark:bg-stone-700 text-destructive dark:text-destructive shadow-sm'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100'
            }`}
          >
            <CreditCard className="h-4 w-4 inline mr-1.5 mb-0.5" />
            Udhar Entries
          </button>
          <button
            onClick={() => { setActiveTab('invoices'); setSearchTerm(''); setStatusFilter('all'); }}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'invoices'
                ? 'bg-white dark:bg-stone-700 text-[#7A591D] dark:text-[#C89B4B] shadow-sm'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100'
            }`}
          >
            <FileText className="h-4 w-4 inline mr-1.5 mb-0.5" />
            Invoice Balance Due
          </button>
          <button
            onClick={() => { setActiveTab('reminders'); setSearchTerm(''); setStatusFilter('pending'); }}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === 'reminders'
                ? 'bg-white dark:bg-stone-700 text-[#5C4A3F] dark:text-[#CBBBA9] shadow-sm'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100'
            }`}
          >
            <Bell className="h-4 w-4 inline mr-1.5 mb-0.5" />
            Reminders
          </button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="max-w-6xl mx-auto mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {activeTab === 'debits' ? (
            <>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Total Entries</p>
                <p className="text-xl font-bold text-stone-800 dark:text-white">{filteredDebits.length}</p>
              </Card>
              <Card className="p-3 bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] text-center">
                <p className="text-xs text-destructive">Outstanding</p>
                <p className="text-xl font-bold text-destructive">{fmtINR(debitsTotal)}</p>
              </Card>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Pending</p>
                <p className="text-xl font-bold text-[#7A591D] dark:text-[#C89B4B]">
                  {filteredDebits.filter(d => ['pending', 'partial'].includes((d.status || '').toLowerCase())).length}
                </p>
              </Card>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Overdue</p>
                <p className="text-xl font-bold text-destructive">
                  {filteredDebits.filter(d => d.status === 'overdue').length}
                </p>
              </Card>
            </>
          ) : (
            <>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Invoices</p>
                <p className="text-xl font-bold text-stone-800 dark:text-white">{filteredInvoices.length}</p>
              </Card>
              <Card className="p-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#4A3D2A] text-center">
                <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">Total Balance Due</p>
                <p className="text-xl font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmtINR(invoicesTotal)}</p>
              </Card>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Customers</p>
                <p className="text-xl font-bold text-stone-800 dark:text-white">
                  {new Set(filteredInvoices.map(i => i.customer_id || i.customer_name)).size}
                </p>
              </Card>
              <Card className="p-3 bg-card dark:bg-stone-800/80 text-center">
                <p className="text-xs text-stone-500 dark:text-stone-400">Oldest (days)</p>
                <p className="text-xl font-bold text-destructive">
                  {filteredInvoices.length > 0
                    ? Math.max(...filteredInvoices.map(i => daysSince(i.created_at)))
                    : '—'}
                </p>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Create Form — only in debits tab */}
      {activeTab === 'debits' && showCreateForm && (
        <div className="max-w-6xl mx-auto mb-5">
          <Card className="p-5 bg-card border border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold dark:text-white">New Udhar Entry</h2>
              <button onClick={() => setShowCreateForm(false)} className="text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDebit}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                {/* Customer search */}
                <div className="md:col-span-2 relative">
                  <Label htmlFor="customer_name">Customer *</Label>
                  <Input
                    id="customer_name"
                    value={customerSearch || formData.customer_name}
                    onChange={async (e) => {
                      const q = e.target.value;
                      setCustomerSearch(q);
                      setFormData(prev => ({ ...prev, customer_name: q, customer_id: '' }));
                      if (q.length >= 2) {
                        try {
                          const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
                          setCustomerResults(res.data || []);
                          setShowCustomerDropdown(true);
                        } catch { setCustomerResults([]); }
                      } else { setShowCustomerDropdown(false); }
                    }}
                    onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 150)}
                    placeholder="Search customer by name or phone..."
                    required
                  />
                  {showCustomerDropdown && customerResults.length > 0 && (
                    <div className="absolute z-20 w-full bg-white dark:bg-stone-800 border dark:border-stone-700 rounded-md shadow-lg mt-1 max-h-44 overflow-auto">
                      {customerResults.map(c => (
                        <button
                          key={c.id} type="button"
                          className="w-full text-left px-3 py-2 hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-stone-700 text-sm border-b dark:border-stone-700 last:border-0"
                          onClick={() => {
                            setFormData(prev => ({ ...prev, customer_id: c.id, customer_name: c.name }));
                            setCustomerSearch(c.name);
                            setShowCustomerDropdown(false);
                          }}
                        >
                          <div className="font-medium dark:text-white">{c.name}</div>
                          <div className="text-xs text-stone-500 dark:text-stone-400">{c.contact}{c.city ? ` · ${c.city}` : ''}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {formData.customer_id && (
                    <p className="text-xs text-[hsl(var(--success))] mt-1">✓ Customer linked</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="debit_amount">Amount (₹) *</Label>
                  <Input
                    id="debit_amount" type="number" step="0.01" min="0.01"
                    value={formData.debit_amount}
                    onChange={(e) => setFormData({ ...formData, debit_amount: e.target.value })}
                    required placeholder="0.00"
                  />
                </div>
                <div>
                  <Label htmlFor="due_date">Due Date</Label>
                  <Input
                    id="due_date" type="date"
                    value={formData.due_date}
                    onChange={(e) => setFormData({ ...formData, due_date: e.target.value })}
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="description">Reason *</Label>
                  <Input
                    id="description"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    required placeholder="e.g., Pending order payment, Advance taken"
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="notes">Notes</Label>
                  <textarea
                    id="notes" value={formData.notes} rows={2}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-md text-sm dark:bg-stone-700 dark:text-white"
                    placeholder="Additional notes..."
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-destructive hover:bg-destructive">
                  <CreditCard className="h-4 w-4 mr-1" />
                  Create Udhar
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreateForm(false)}>Cancel</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Search + Status filter bar */}
      <div className="max-w-6xl mx-auto mb-4">
        <Card className="p-3 bg-card dark:bg-stone-800/90 backdrop-blur-sm">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500 dark:text-stone-400" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={activeTab === 'debits' ? 'Search by customer or reason…' : 'Search by customer or invoice number…'}
                className="pl-9"
              />
            </div>
            {(activeTab === 'debits' || activeTab === 'reminders') && (
              <div className="flex gap-1.5 flex-wrap">
                {(activeTab === 'reminders' ? ['all', 'pending', 'failed', 'sent', 'paid', 'cancelled'] : ['all', 'pending', 'partial', 'overdue', 'paid']).map(s => (
                  <Button
                    key={s} size="sm"
                    variant={statusFilter === s ? 'default' : 'outline'}
                    onClick={() => setStatusFilter(s)}
                    className="capitalize text-xs"
                  >
                    {s}
                  </Button>
                ))}
                {activeTab === 'debits' && isAdmin() && (
                  <Button
                    size="sm" variant="outline"
                    onClick={refreshOverdue}
                    disabled={refreshingOverdue}
                    className="text-xs border-[#D9C9A8] dark:border-[#4A3D2A] text-[#7A591D] dark:text-[#C89B4B]"
                    title="Re-check every debit against its due date now"
                  >
                    <Clock className="h-3 w-3 mr-1" />
                    {refreshingOverdue ? 'Checking…' : 'Refresh overdue'}
                  </Button>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* ── DEBITS TAB ── */}
      {activeTab === 'debits' && (
        <div className="max-w-6xl mx-auto space-y-3">
          {loading ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <p className="text-stone-500 dark:text-stone-400">Loading udhar entries…</p>
            </Card>
          ) : filteredDebits.length === 0 ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <CreditCard className="h-14 w-14 mx-auto mb-3 text-stone-300 dark:text-stone-300" />
              <p className="text-stone-500 dark:text-stone-400 text-lg">No udhar entries found</p>
              <p className="text-stone-500 dark:text-stone-400 text-sm mt-1">Showing {firmLabel} firm data only</p>
              <Button onClick={() => setShowCreateForm(true)} className="mt-4 bg-destructive hover:bg-destructive text-white">
                Create First Udhar
              </Button>
            </Card>
          ) : filteredDebits.map((debit) => {
            const days = daysSince(debit.created_at);
            return (
              <Card key={debit.id} className="p-4 md:p-5 bg-white/85 dark:bg-stone-800/90 hover:shadow-md transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <h3 className="text-base font-bold text-stone-800 dark:text-white truncate">
                        {debit.customer_name}
                      </h3>
                      {currentFirmId === 'IE1' && (
                        <Badge className={debit.firm_id === 'IE1'
                          ? 'bg-[#F1ECE3] text-[#5C4A3F] dark:bg-muted dark:text-[#A08D7B] text-xs'
                          : 'bg-[#E9D9B4]/40 text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B] text-xs'}>
                          {debit.firm_id === 'IE1' ? 'IE1' : 'NJ'}
                        </Badge>
                      )}
                      <StatusBadge status={debit.status} daysOld={days} />
                      {debit.due_date && new Date(debit.due_date) < new Date() && debit.status !== 'paid' && (
                        <Badge className="bg-[hsl(var(--destructive)/0.08)] text-destructive dark:bg-[hsl(var(--destructive)/0.1)] text-xs">
                          Due passed
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-0.5 text-sm text-stone-600 dark:text-stone-400 mt-1">
                      <div>
                        <span className="text-xs text-stone-500 dark:text-stone-400">Total</span>
                        <p className="font-medium text-stone-700 dark:text-stone-200">{fmtINR(debit.debit_amount)}</p>
                      </div>
                      {debit.remaining_amount > 0 && (
                        <div>
                          <span className="text-xs text-stone-500 dark:text-stone-400">Outstanding</span>
                          <p className="font-bold text-destructive">{fmtINR(debit.remaining_amount)}</p>
                        </div>
                      )}
                      {debit.due_date && (
                        <div>
                          <span className="text-xs text-stone-500 dark:text-stone-400">Due Date</span>
                          <p className="font-medium">{new Date(debit.due_date).toLocaleDateString('en-IN')}</p>
                        </div>
                      )}
                      <div>
                        <span className="text-xs text-stone-500 dark:text-stone-400">Created</span>
                        <p className="font-medium">{new Date(debit.created_at).toLocaleDateString('en-IN')}</p>
                      </div>
                    </div>
                    <p className="text-sm text-stone-500 dark:text-stone-400 mt-1.5 truncate">
                      {debit.description}
                      {debit.notes && <span className="ml-2 italic text-stone-500 dark:text-stone-400">— {debit.notes}</span>}
                    </p>
                  </div>
                  {debit.status !== 'paid' && (
                    <Button
                      size="sm"
                      onClick={() => openPaymentModal(debit)}
                      className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white shrink-0"
                    >
                      <DollarSign className="h-4 w-4 mr-1" />
                      Record Payment
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── REMINDERS TAB: create form ── */}
      {activeTab === 'reminders' && showReminderForm && (
        <div className="max-w-6xl mx-auto mb-5">
          <Card className="p-5 bg-card dark:bg-stone-800/90 border border-border">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold dark:text-white">New Payment Reminder</h2>
              <button onClick={() => setShowReminderForm(false)} className="text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateReminder}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div className="md:col-span-2 relative">
                  <Label htmlFor="rem_customer">Customer *</Label>
                  <Input
                    id="rem_customer"
                    value={reminderForm.customer_name}
                    onChange={async (e) => {
                      const q = e.target.value;
                      setReminderForm(prev => ({ ...prev, customer_name: q, customer_id: '' }));
                      if (q.length >= 2) {
                        try {
                          const res = await get(`/billing/customer-search?q=${encodeURIComponent(q)}`);
                          setCustomerResults(res.data || []);
                          setShowCustomerDropdown(true);
                        } catch { setCustomerResults([]); }
                      } else { setShowCustomerDropdown(false); }
                    }}
                    onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 150)}
                    placeholder="Search customer by name or phone..."
                    required
                  />
                  {showCustomerDropdown && customerResults.length > 0 && (
                    <div className="absolute z-20 w-full bg-white dark:bg-stone-800 border dark:border-stone-700 rounded-md shadow-lg mt-1 max-h-44 overflow-auto">
                      {customerResults.map(c => (
                        <button
                          key={c.id} type="button"
                          className="w-full text-left px-3 py-2 hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-sm border-b dark:border-stone-700 last:border-0"
                          onClick={() => {
                            setReminderForm(prev => ({ ...prev, customer_id: c.id, customer_name: c.name }));
                            setCustomerSearch(c.name);
                            setShowCustomerDropdown(false);
                          }}
                        >
                          <div className="font-medium dark:text-white">{c.name}</div>
                          <div className="text-xs text-stone-500 dark:text-stone-400">{c.contact}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {reminderForm.customer_id && (
                    <p className="text-xs text-[hsl(var(--success))] mt-1">✓ Customer linked</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="rem_amount">Amount (₹) *</Label>
                  <Input
                    id="rem_amount" type="number" step="0.01" min="0.01"
                    value={reminderForm.amount}
                    onChange={(e) => setReminderForm(prev => ({ ...prev, amount: e.target.value }))}
                    placeholder="5000"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="rem_due">Due Date *</Label>
                  <Input
                    id="rem_due" type="date"
                    value={reminderForm.due_date}
                    onChange={(e) => setReminderForm(prev => ({ ...prev, due_date: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D]">
                  <Bell className="h-4 w-4 mr-1" />
                  Create Reminder
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowReminderForm(false)}>Cancel</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* ── REMINDERS TAB list ── */}
      {activeTab === 'reminders' && (
        <div className="max-w-6xl mx-auto space-y-3">
          {remindersLoading ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <p className="text-stone-500 dark:text-stone-400">Loading reminders…</p>
            </Card>
          ) : filteredRemindersList.length === 0 ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <Bell className="h-10 w-10 mx-auto text-stone-300 mb-3" />
              <p className="text-stone-500 dark:text-stone-400">No reminders found</p>
            </Card>
          ) : filteredRemindersList.map(r => {
            const amt = r.amount ?? r.amount_due ?? 0;
            const isOverdue = r.due_date && new Date(r.due_date) < new Date(new Date().toDateString());
            return (
              <Card key={r.id} className="p-4 bg-card dark:bg-stone-800/90 border border-stone-100 dark:border-stone-700">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-bold text-stone-800 dark:text-white">{r.customer_name}</span>
                      {r.status === 'pending' && (
                        <Badge className={isOverdue ? 'bg-destructive text-white text-xs' : 'bg-[#B58A3A] text-white text-xs'}>
                          {isOverdue ? 'Overdue' : 'Pending'}
                        </Badge>
                      )}
                      {r.status === 'sent' && <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs">Sent</Badge>}
                      {r.status === 'failed' && <Badge className="bg-[hsl(var(--destructive)/0.08)] text-destructive dark:bg-[hsl(var(--destructive)/0.1)] text-xs">Failed</Badge>}
                      {r.status === 'paid' && <Badge className="bg-[hsl(var(--success))] text-white text-xs">Paid</Badge>}
                      {r.status === 'cancelled' && <Badge className="bg-stone-400 text-white text-xs">Cancelled</Badge>}
                      {r.reminder_type === 'installment' && <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] text-xs">Auto · Installment</Badge>}
                    </div>
                    <div className="text-sm text-stone-600 dark:text-stone-400">
                      {fmtINR(amt)} · due {r.due_date ? new Date(r.due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                    </div>
                  </div>
                  {['pending', 'sent', 'failed'].includes(r.status) && (
                    <div className="flex gap-2 shrink-0 flex-wrap justify-end">
                      {['pending', 'failed'].includes(r.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReminderAction(r.id, 'mark-sent')}
                          className="border-[#D9C9A8] dark:border-[#4A3D2A] text-[#7A591D] dark:text-[#C89B4B]"
                          title="Record that you reminded this customer yourself"
                        >
                          <Bell className="h-3 w-3 mr-1" /> Mark sent
                        </Button>
                      )}
                      <Button size="sm" onClick={() => handleReminderAction(r.id, 'mark-paid')} className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white">
                        <CheckCircle2 className="h-3 w-3 mr-1" /> Paid
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleReminderAction(r.id, 'cancel')} className="text-stone-600 dark:text-stone-300">
                        <X className="h-3 w-3 mr-1" /> Cancel
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── INVOICE DUES TAB ── */}
      {activeTab === 'invoices' && (
        <div className="max-w-6xl mx-auto space-y-3">
          {invoicesLoading ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <p className="text-stone-500 dark:text-stone-400">Loading invoices…</p>
            </Card>
          ) : filteredInvoices.length === 0 ? (
            <Card className="p-12 bg-card dark:bg-stone-800/90 text-center">
              <FileText className="h-14 w-14 mx-auto mb-3 text-stone-300 dark:text-stone-300" />
              <p className="text-stone-500 dark:text-stone-400 text-lg">No invoices with outstanding balance</p>
              <p className="text-stone-500 dark:text-stone-400 text-sm mt-1">All {firmLabel} invoices are fully paid</p>
            </Card>
          ) : filteredInvoices.map((inv) => {
            const days = daysSince(inv.created_at);
            return (
              <Card key={inv.id} className="p-4 md:p-5 bg-white/85 dark:bg-stone-800/90 hover:shadow-md transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <h3 className="text-base font-bold text-stone-800 dark:text-white">
                        {inv.customer_name}
                      </h3>
                      {inv.invoice_number && (
                        <span className="text-xs font-mono bg-stone-100 dark:bg-stone-700 text-stone-600 dark:text-stone-300 px-2 py-0.5 rounded">
                          {inv.invoice_number}
                        </span>
                      )}
                      {days > 30
                        ? <Badge className="bg-destructive text-white text-xs"><AlertCircle className="h-3 w-3 mr-1" />{days}d overdue</Badge>
                        : days > 7
                        ? <Badge className="bg-[#B58A3A] text-white text-xs"><Clock className="h-3 w-3 mr-1" />{days}d ago</Badge>
                        : <Badge className="bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] text-xs">{days}d ago</Badge>
                      }
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-0.5 text-sm text-stone-600 dark:text-stone-400 mt-1">
                      <div>
                        <span className="text-xs text-stone-500 dark:text-stone-400">Invoice Total</span>
                        <p className="font-medium text-stone-700 dark:text-stone-200">{fmtINR(inv.grand_total)}</p>
                      </div>
                      <div>
                        <span className="text-xs text-stone-500 dark:text-stone-400">Balance Due</span>
                        <p className="font-bold text-[#7A591D] dark:text-[#C89B4B]">{fmtINR(inv.balance_due)}</p>
                      </div>
                      {inv.advance_amount > 0 && (
                        <div>
                          <span className="text-xs text-stone-500 dark:text-stone-400">Advance Paid</span>
                          <p className="font-medium text-[hsl(var(--success))]">{fmtINR(inv.advance_amount)}</p>
                        </div>
                      )}
                      <div>
                        <span className="text-xs text-stone-500 dark:text-stone-400">Invoice Date</span>
                        <p className="font-medium">{new Date(inv.created_at).toLocaleDateString('en-IN')}</p>
                      </div>
                    </div>
                    {inv.customer_whatsapp && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">{inv.customer_whatsapp}</p>
                    )}
                  </div>
                  <Button
                    size="sm" variant="outline"
                    onClick={() => navigate(`/invoices`)}
                    className="shrink-0 border-[#D9C9A8] text-[#7A591D] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] dark:border-[#6B5836] dark:text-[#C89B4B]"
                  >
                    <ExternalLink className="h-4 w-4 mr-1" />
                    View Invoice
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Payment Modal ── */}
      {paymentModal && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
          <Card className="w-full max-w-sm p-5 bg-white dark:bg-stone-800 shadow-card-lg">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-stone-800 dark:text-white">Record Payment</h3>
              <button onClick={() => setPaymentModal(null)} className="text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-1">Customer: <strong>{paymentModal.customerName}</strong></p>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-4">Outstanding: <strong className="text-destructive">{fmtINR(paymentModal.maxAmount)}</strong></p>
            <div className="space-y-3">
              <div>
                <Label>Payment Amount (₹)</Label>
                <Input
                  type="number" step="0.01" min="0.01" max={paymentModal.maxAmount}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="mt-1"
                  autoFocus
                />
              </div>
              <div>
                <Label>Payment Method</Label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full mt-1 px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-md text-sm dark:bg-stone-700 dark:text-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <Button
                onClick={submitPayment} disabled={paymentSubmitting}
                className="flex-1 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white"
              >
                {paymentSubmitting ? 'Saving…' : 'Confirm Payment'}
              </Button>
              <Button variant="outline" onClick={() => setPaymentModal(null)}>Cancel</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default CustomerDebits;
