import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import FinancePulse from '../features/finance/FinancePulse';
import { get, post, put, del } from '../utils/api';
import {
  Wallet, Plus, ArrowDownCircle, ArrowUpCircle, Users, RefreshCw,
  CheckCircle, XCircle, Clock, Trash2, Edit,
  TrendingUp, TrendingDown, AlertCircle, X, ArrowLeft
} from 'lucide-react';

/**
 * Cash Flow Management Module
 * Track money flow between internal users/accounts
 */
const CashFlow = () => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();

  // State
  const [activeTab, setActiveTab] = useState('dashboard');
  const [users, setUsers] = useState([]);
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [showUserModal, setShowUserModal] = useState(false);
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [filters, setFilters] = useState({
    user_id: '',
    status: '',
    entry_type: ''
  });
  const [entryPage, setEntryPage] = useState(1);
  const [entryTotal, setEntryTotal] = useState(0);

  // Form states
  const [creatingEntry, setCreatingEntry] = useState(false); // Double-submit guard for cash entries
  const [actioningId, setActioningId] = useState(null); // Row-level guard for approve/reject/delete
  const [userForm, setUserForm] = useState({ name: '', description: '' });
  const [entryForm, setEntryForm] = useState({
    user_id: '',
    entry_type: 'in',
    amount: '',
    payment_method: 'cash',
    reference: '',
    description: ''
  });

  // Fetch data on mount
  useEffect(() => {
    fetchSummary();
    fetchUsers();
  }, []);

  useEffect(() => {
    if (activeTab === 'entries') {
      fetchEntries();
    }
  }, [activeTab, filters, entryPage]);

  // API calls
  const fetchSummary = async () => {
    try {
      const res = await get('/cash-flow/summary');
      setSummary(res.data || {});
    } catch (e) {
      console.error('Error fetching summary:', e);
    }
  };

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await get('/cash-flow/users?include_inactive=true');
      setUsers(res.data || []);
    } catch (e) {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  const fetchEntries = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (filters.user_id) params.append('user_id', filters.user_id);
      if (filters.status) params.append('status', filters.status);
      if (filters.entry_type) params.append('entry_type', filters.entry_type);
      params.append('page', entryPage);
      params.append('page_size', 20);

      const res = await get(`/cash-flow/entries?${params}`);
      setEntries(res.data?.entries || []);
      setEntryTotal(res.data?.total || 0);
    } catch (e) {
      toast.error('Failed to load entries');
    } finally {
      setLoading(false);
    }
  };

  // User CRUD
  const handleCreateUser = async () => {
    if (!userForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    try {
      await post('/cash-flow/users', userForm);
      toast.success('User created successfully');
      setShowUserModal(false);
      setUserForm({ name: '', description: '' });
      fetchUsers();
      fetchSummary();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to create user');
    }
  };

  const handleUpdateUser = async () => {
    if (!userForm.name.trim()) {
      toast.error('Name is required');
      return;
    }

    try {
      await put(`/cash-flow/users/${editingUser.id}`, userForm);
      toast.success('User updated successfully');
      setShowUserModal(false);
      setEditingUser(null);
      setUserForm({ name: '', description: '' });
      fetchUsers();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to update user');
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('Are you sure you want to delete this user?')) return;

    try {
      await del(`/cash-flow/users/${userId}`);
      toast.success('User deleted successfully');
      fetchUsers();
      fetchSummary();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to delete user');
    }
  };

  const handleToggleUserActive = async (userId, currentStatus) => {
    try {
      await put(`/cash-flow/users/${userId}`, { is_active: !currentStatus });
      toast.success(`User ${!currentStatus ? 'activated' : 'deactivated'}`);
      fetchUsers();
    } catch (e) {
      toast.error('Failed to update user');
    }
  };

  // Entry CRUD
  const handleCreateEntry = async () => {
    // Guard against double-tap: a duplicated cash entry creates a phantom
    // surplus/shortage that only surfaces at day-end reconciliation.
    if (creatingEntry) return;

    if (!entryForm.user_id) {
      toast.error('Please select a user');
      return;
    }
    if (!entryForm.amount || parseFloat(entryForm.amount) <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }

    setCreatingEntry(true);
    try {
      const res = await post('/cash-flow/entries', {
        ...entryForm,
        amount: parseFloat(entryForm.amount)
      });
      toast.success(res.data.message || 'Entry created successfully');
      setShowEntryModal(false);
      setEntryForm({
        user_id: '',
        entry_type: 'in',
        amount: '',
        payment_method: 'cash',
        reference: '',
        description: ''
      });
      fetchEntries();
      fetchSummary();
      fetchUsers();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to create entry');
    } finally {
      setCreatingEntry(false);
    }
  };

  const handleApproveEntry = async (entryId) => {
    if (actioningId) return; // Guard: double-click would send duplicate approvals
    setActioningId(entryId);
    try {
      await post(`/cash-flow/entries/${entryId}/approve`, {});
      toast.success('Entry approved');
      fetchEntries();
      fetchSummary();
      fetchUsers();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to approve entry');
    } finally {
      setActioningId(null);
    }
  };

  const handleRejectEntry = async (entryId) => {
    if (actioningId) return;
    const reason = prompt('Enter rejection reason (optional):');
    setActioningId(entryId);
    try {
      await post(`/cash-flow/entries/${entryId}/reject?reason=${encodeURIComponent(reason || '')}`, {});
      toast.success('Entry rejected');
      fetchEntries();
      fetchSummary();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to reject entry');
    } finally {
      setActioningId(null);
    }
  };

  const handleDeleteEntry = async (entryId) => {
    if (actioningId) return;
    if (!window.confirm('Are you sure you want to delete this entry?')) return;

    setActioningId(entryId);
    try {
      await del(`/cash-flow/entries/${entryId}`);
      toast.success('Entry deleted');
      fetchEntries();
      fetchSummary();
      fetchUsers();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Failed to delete entry');
    } finally {
      setActioningId(null);
    }
  };

  // Helpers
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount || 0);
  };

  const getStatusBadge = (status) => {
    const styles = {
      pending: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] border-[#D9C9A8] dark:border-[#4A3D2A]',
      approved: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]',
      rejected: 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]'
    };
    const icons = {
      pending: Clock,
      approved: CheckCircle,
      rejected: XCircle
    };
    const Icon = icons[status];
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${styles[status]}`}>
        <Icon className="w-3 h-3" />
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    );
  };

  const getPaymentMethodBadge = (method) => {
    const styles = {
      cash: 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]',
      bank: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
      upi: 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]',
      card: 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
    };
    return (
      <span className={`px-2 py-0.5 rounded text-xs font-medium ${styles[method] || 'bg-stone-100 text-stone-700 dark:text-stone-300'}`}>
        {method.toUpperCase()}
      </span>
    );
  };

  const activeUsers = users.filter(u => u.is_active);

  return (
    <div className="min-h-screen bg-muted pb-24">
      {/* Header */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(-1)}
                className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                title="Go back"
              >
                <ArrowLeft className="w-5 h-5 text-stone-600 dark:text-stone-400" />
              </button>
              <div className="w-10 h-10 rounded-xl bg-[hsl(var(--success))] flex items-center justify-center">
                <Wallet className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-stone-900 dark:text-white">Cash Flow</h1>
                <p className="text-xs text-stone-500 dark:text-stone-400">Track money across accounts</p>
              </div>
            </div>
            <button
              onClick={() => {
                fetchSummary();
                fetchUsers();
                if (activeTab === 'entries') fetchEntries();
              }}
              className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
            >
              <RefreshCw className="w-5 h-5 text-stone-600 dark:text-stone-400" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-2 mt-4">
            {['dashboard', 'entries', 'users'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
                  activeTab === tab
                    ? 'bg-[hsl(var(--success))] text-white shadow-md'
                    : 'bg-stone-100 dark:bg-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-600'
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
                {tab === 'entries' && summary.pending_approvals > 0 && (
                  <span className="ml-2 px-1.5 py-0.5 bg-[#B58A3A] text-white text-xs rounded-full">
                    {summary.pending_approvals}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6">
        {/* Dashboard Tab */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="bg-[hsl(var(--success))] p-4 text-white">
                <p className="text-sm opacity-80">Total Balance</p>
                <p className="text-2xl font-bold mt-1">{formatCurrency(summary.total_balance)}</p>
                <p className="text-xs opacity-70 mt-1">Across {summary.active_users} accounts</p>
              </Card>

              <Card className="bg-primary p-4 text-white">
                <div className="flex items-center gap-2">
                  <ArrowDownCircle className="w-5 h-5 opacity-80" />
                  <p className="text-sm opacity-80">Total In</p>
                </div>
                <p className="text-2xl font-bold mt-1">{formatCurrency(summary.total_in)}</p>
              </Card>

              <Card className="bg-[#B58A3A] p-4 text-white">
                <div className="flex items-center gap-2">
                  <ArrowUpCircle className="w-5 h-5 opacity-80" />
                  <p className="text-sm opacity-80">Total Out</p>
                </div>
                <p className="text-2xl font-bold mt-1">{formatCurrency(summary.total_out)}</p>
              </Card>

              <Card className={`p-4 text-white ${summary.pending_approvals > 0 ? 'bg-[#B58A3A]' : 'bg-primary'}`}>
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 opacity-80" />
                  <p className="text-sm opacity-80">Pending</p>
                </div>
                <p className="text-2xl font-bold mt-1">{summary.pending_approvals}</p>
                <p className="text-xs opacity-70 mt-1">Awaiting approval</p>
              </Card>
            </div>

            {/* Receivables & installments — /analytics/finance-metrics */}
            <FinancePulse firmId="NJ" />

            {/* Quick Actions */}
            <div className="flex gap-3">
              <button
                onClick={() => setShowEntryModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-lg font-medium transition-colors"
              >
                <Plus className="w-4 h-4" />
                New Entry
              </button>
              {isAdmin() && (
                <button
                  onClick={() => {
                    setEditingUser(null);
                    setUserForm({ name: '', description: '' });
                    setShowUserModal(true);
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg font-medium transition-colors"
                >
                  <Users className="w-4 h-4" />
                  Add Account
                </button>
              )}
            </div>

            {/* Users List with Balances */}
            <div>
              <h3 className="text-lg font-semibold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
                <Users className="w-5 h-5" />
                Accounts & Balances
              </h3>

              {loading ? (
                <div className="text-center py-8">
                  <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[hsl(var(--success))]" />
                </div>
              ) : activeUsers.length === 0 ? (
                <Card className="p-8 text-center">
                  <Wallet className="w-12 h-12 mx-auto text-stone-500 dark:text-stone-400 mb-3" />
                  <p className="text-stone-500 dark:text-stone-400">No accounts yet. Add one to get started.</p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activeUsers.map((u) => (
                    <Card key={u.id} className="p-4 hover:shadow-lg transition-shadow">
                      <div className="flex items-start justify-between">
                        <div>
                          <h4 className="font-semibold text-stone-900 dark:text-white">{u.name}</h4>
                          {u.description && (
                            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">{u.description}</p>
                          )}
                        </div>
                        <div className={`p-2 rounded-lg ${u.current_balance >= 0 ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]' : 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)]'}`}>
                          {u.current_balance >= 0 ? (
                            <TrendingUp className="w-5 h-5 text-[hsl(var(--success))]" />
                          ) : (
                            <TrendingDown className="w-5 h-5 text-destructive" />
                          )}
                        </div>
                      </div>

                      <div className="mt-4 space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-stone-500 dark:text-stone-400">Balance</span>
                          <span className={`font-semibold ${u.current_balance >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                            {formatCurrency(u.current_balance)}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs text-stone-500 dark:text-stone-400">
                          <span>In: {formatCurrency(u.total_in)}</span>
                          <span>Out: {formatCurrency(u.total_out)}</span>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-700 flex justify-end gap-2">
                        <button
                          onClick={() => {
                            setEntryForm({ ...entryForm, user_id: u.id, entry_type: 'in' });
                            setShowEntryModal(true);
                          }}
                          className="p-1.5 rounded hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]"
                          title="Add In"
                        >
                          <ArrowDownCircle className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            setEntryForm({ ...entryForm, user_id: u.id, entry_type: 'out' });
                            setShowEntryModal(true);
                          }}
                          className="p-1.5 rounded hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive"
                          title="Add Out"
                        >
                          <ArrowUpCircle className="w-4 h-4" />
                        </button>
                        {isAdmin() && (
                          <>
                            <button
                              onClick={() => {
                                setEditingUser(u);
                                setUserForm({ name: u.name, description: u.description || '' });
                                setShowUserModal(true);
                              }}
                              className="p-1.5 rounded hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]"
                              title="Edit"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleToggleUserActive(u.id, u.is_active)}
                              className={`p-1.5 rounded ${u.is_active ? 'hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] dark:hover:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]' : 'hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]'}`}
                              title={u.is_active ? 'Deactivate' : 'Activate'}
                            >
                              {u.is_active ? <XCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                            </button>
                          </>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Entries Tab */}
        {activeTab === 'entries' && (
          <div className="space-y-4">
            {/* Filters */}
            <Card className="p-4">
              <div className="flex flex-wrap gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Account</label>
                  <select
                    value={filters.user_id}
                    onChange={(e) => setFilters({ ...filters, user_id: e.target.value })}
                    className="px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-sm"
                  >
                    <option value="">All Accounts</option>
                    {activeUsers.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Status</label>
                  <select
                    value={filters.status}
                    onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                    className="px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-sm"
                  >
                    <option value="">All Status</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">Type</label>
                  <select
                    value={filters.entry_type}
                    onChange={(e) => setFilters({ ...filters, entry_type: e.target.value })}
                    className="px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700 text-sm"
                  >
                    <option value="">All Types</option>
                    <option value="in">In (Received)</option>
                    <option value="out">Out (Paid)</option>
                  </select>
                </div>

                <button
                  onClick={() => {
                    setFilters({ user_id: '', status: '', entry_type: '' });
                    setEntryPage(1);
                  }}
                  className="px-3 py-2 text-sm text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
                >
                  Clear
                </button>

                <button
                  onClick={() => setShowEntryModal(true)}
                  className="ml-auto flex items-center gap-2 px-4 py-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-lg font-medium text-sm"
                >
                  <Plus className="w-4 h-4" />
                  New Entry
                </button>
              </div>
            </Card>

            {/* Entries List */}
            {loading ? (
              <div className="text-center py-8">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[hsl(var(--success))]" />
              </div>
            ) : entries.length === 0 ? (
              <Card className="p-8 text-center">
                <AlertCircle className="w-12 h-12 mx-auto text-stone-500 dark:text-stone-400 mb-3" />
                <p className="text-stone-500 dark:text-stone-400">No entries found</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {entries.map((entry) => (
                  <Card key={entry.id} className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-lg ${entry.entry_type === 'in' ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]' : 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)]'}`}>
                          {entry.entry_type === 'in' ? (
                            <ArrowDownCircle className="w-5 h-5 text-[hsl(var(--success))]" />
                          ) : (
                            <ArrowUpCircle className="w-5 h-5 text-destructive" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-stone-900 dark:text-white">
                              {formatCurrency(entry.amount)}
                            </span>
                            {getStatusBadge(entry.status)}
                            {getPaymentMethodBadge(entry.payment_method)}
                          </div>
                          <p className="text-sm text-stone-500 dark:text-stone-400 mt-0.5">
                            {entry.user_name} • {entry.description || 'No description'}
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            By {entry.created_by_name} • {new Date(entry.entry_date).toLocaleDateString('en-IN')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {entry.status === 'pending' && isAdmin() && (
                          <>
                            <button
                              onClick={() => handleApproveEntry(entry.id)}
                              disabled={actioningId === entry.id}
                              className="p-2 rounded-lg hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Approve"
                            >
                              <CheckCircle className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => handleRejectEntry(entry.id)}
                              disabled={actioningId === entry.id}
                              className="p-2 rounded-lg hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Reject"
                            >
                              <XCircle className="w-5 h-5" />
                            </button>
                          </>
                        )}
                        {(entry.status === 'pending' || isAdmin()) && (
                          <button
                            onClick={() => handleDeleteEntry(entry.id)}
                            disabled={actioningId === entry.id}
                            className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 text-stone-500 dark:text-stone-400 hover:text-destructive disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}

                {/* Pagination */}
                {entryTotal > 20 && (
                  <div className="flex justify-center gap-2 mt-4">
                    <button
                      onClick={() => setEntryPage(p => Math.max(1, p - 1))}
                      disabled={entryPage === 1}
                      className="px-3 py-1 rounded border disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <span className="px-3 py-1">
                      Page {entryPage} of {Math.ceil(entryTotal / 20)}
                    </span>
                    <button
                      onClick={() => setEntryPage(p => p + 1)}
                      disabled={entryPage * 20 >= entryTotal}
                      className="px-3 py-1 rounded border disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Users Tab (Admin only) */}
        {activeTab === 'users' && isAdmin() && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold text-stone-900 dark:text-white">
                Manage Accounts ({users.length})
              </h3>
              <button
                onClick={() => {
                  setEditingUser(null);
                  setUserForm({ name: '', description: '' });
                  setShowUserModal(true);
                }}
                className="flex items-center gap-2 px-4 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg font-medium"
              >
                <Plus className="w-4 h-4" />
                Add Account
              </button>
            </div>

            <div className="space-y-2">
              {users.map((u) => (
                <Card key={u.id} className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-3 h-3 rounded-full ${u.is_active ? 'bg-[hsl(var(--success))]' : 'bg-stone-400'}`} />
                      <div>
                        <p className="font-medium text-stone-900 dark:text-white">{u.name}</p>
                        <p className="text-sm text-stone-500 dark:text-stone-400">{u.description || 'No description'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className={`font-semibold ${u.current_balance >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
                        {formatCurrency(u.current_balance)}
                      </span>
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            setEditingUser(u);
                            setUserForm({ name: u.name, description: u.description || '' });
                            setShowUserModal(true);
                          }}
                          className="p-2 rounded hover:bg-stone-100 dark:hover:bg-stone-700"
                        >
                          <Edit className="w-4 h-4 text-stone-600 dark:text-stone-300" />
                        </button>
                        <button
                          onClick={() => handleToggleUserActive(u.id, u.is_active)}
                          className="p-2 rounded hover:bg-stone-100 dark:hover:bg-stone-700"
                        >
                          {u.is_active ? (
                            <XCircle className="w-4 h-4 text-[#7A591D] dark:text-[#C89B4B]" />
                          ) : (
                            <CheckCircle className="w-4 h-4 text-[hsl(var(--success))]" />
                          )}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u.id)}
                          className="p-2 rounded hover:bg-stone-100 dark:hover:bg-stone-700"
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </button>
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <Card className="w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold">{editingUser ? 'Edit Account' : 'Add New Account'}</h3>
              <button onClick={() => setShowUserModal(false)} className="p-1 hover:bg-stone-100 rounded">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                  placeholder="e.g., User A, Bank Account, Cash Box"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Description
                </label>
                <textarea
                  value={userForm.description}
                  onChange={(e) => setUserForm({ ...userForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                  rows={2}
                  placeholder="Optional notes"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => setShowUserModal(false)}
                className="px-4 py-2 border border-stone-200 dark:border-stone-600 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={editingUser ? handleUpdateUser : handleCreateUser}
                className="px-4 py-2 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] rounded-lg font-medium"
              >
                {editingUser ? 'Update' : 'Create'}
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* Entry Modal */}
      {showEntryModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <Card className="w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold">New Entry</h3>
              <button onClick={() => setShowEntryModal(false)} className="p-1 hover:bg-stone-100 rounded">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Account *
                </label>
                <select
                  value={entryForm.user_id}
                  onChange={(e) => setEntryForm({ ...entryForm, user_id: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                >
                  <option value="">Select account</option>
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({formatCurrency(u.current_balance)})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Type *
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEntryForm({ ...entryForm, entry_type: 'in' })}
                    className={`flex-1 py-2 rounded-lg font-medium flex items-center justify-center gap-2 ${
                      entryForm.entry_type === 'in'
                        ? 'bg-[hsl(var(--success))] text-white'
                        : 'bg-stone-100 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    <ArrowDownCircle className="w-4 h-4" />
                    In (Received)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryForm({ ...entryForm, entry_type: 'out' })}
                    className={`flex-1 py-2 rounded-lg font-medium flex items-center justify-center gap-2 ${
                      entryForm.entry_type === 'out'
                        ? 'bg-destructive text-white'
                        : 'bg-stone-100 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    <ArrowUpCircle className="w-4 h-4" />
                    Out (Paid)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Amount (INR) *
                </label>
                <input
                  type="number"
                  value={entryForm.amount}
                  onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                  placeholder="Enter amount"
                  min="0"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Payment Method
                </label>
                <select
                  value={entryForm.payment_method}
                  onChange={(e) => setEntryForm({ ...entryForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Reference / Note
                </label>
                <input
                  type="text"
                  value={entryForm.reference}
                  onChange={(e) => setEntryForm({ ...entryForm, reference: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                  placeholder="e.g., Transaction ID, Invoice number"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Description
                </label>
                <textarea
                  value={entryForm.description}
                  onChange={(e) => setEntryForm({ ...entryForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-stone-200 dark:border-stone-600 rounded-lg bg-white dark:bg-stone-700"
                  rows={2}
                  placeholder="What is this for?"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => setShowEntryModal(false)}
                className="px-4 py-2 border border-stone-200 dark:border-stone-600 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateEntry}
                disabled={creatingEntry}
                className="px-4 py-2 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white rounded-lg font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {creatingEntry ? 'Saving…' : (isAdmin() ? 'Create Entry' : 'Submit for Approval')}
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default CashFlow;
