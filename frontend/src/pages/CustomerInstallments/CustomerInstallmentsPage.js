import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  ArrowLeft,
  Users,
  Search,
  TrendingUp,
  CreditCard,
  Calendar,
  DollarSign,
  ChevronLeft,
  ChevronRight,
  Clock,
  AlertCircle,
  CheckCircle,
  Trash2,
  Bell,
  Share2,
  Download,
  Copy
} from 'lucide-react';
import useCustomerStore from '../../features/customers/store/customerStore';
import useInstallmentStore from '../../features/installments/store/installmentStore';
import { toast } from 'sonner';
import { generateVoucherImage, shareToWhatsAppWithImage } from '../../utils/voucherGenerator';
import './CustomerInstallmentsPage.css';

const CustomerInstallmentsPage = () => {
  const navigate = useNavigate();

  // Customer store
  const {
    customers,
    selectedCustomer,
    searchQuery,
    currentPage,
    totalPages,
    isLoading: customersLoading,
    setSearchQuery,
    setCurrentPage,
    selectCustomer,
    fetchCustomers,
  } = useCustomerStore();

  // Installment store
  const {
    plans,
    fetchPlans,
    createPlan,
    deletePlan,
    recordPayment,
    updateReminder,
    isLoading: plansLoading
  } = useInstallmentStore();

  // Local state
  const [searchInput, setSearchInput] = useState(searchQuery || '');
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [showAddPlanModal, setShowAddPlanModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [voucherData, setVoucherData] = useState(null);
  const [generatedVoucher, setGeneratedVoucher] = useState(null);

  // Form states
  const [customerForm, setCustomerForm] = useState({ name: '', contact: '', address: '' });
  const [planForm, setPlanForm] = useState({
    total_amount: '',
    installment_amount: '',
    frequency: 'monthly',
    due_day: '1',
    start_date: new Date().toISOString().split('T')[0],
  });
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    notes: '',
  });
  const [reminderDate, setReminderDate] = useState('');

  // Initial fetch
  useEffect(() => {
    fetchCustomers();
  }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== searchQuery) {
        setSearchQuery(searchInput);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, searchQuery, setSearchQuery]);

  // Fetch when search changes
  useEffect(() => {
    if (searchQuery !== undefined) {
      fetchCustomers(1, searchQuery);
    }
  }, [searchQuery, fetchCustomers]);

  // Fetch plans when customer changes
  useEffect(() => {
    if (selectedCustomer) {
      fetchPlans(selectedCustomer.id);
    }
  }, [selectedCustomer, fetchPlans]);

  const handlePageChange = (newPage) => {
    setCurrentPage(newPage);
    fetchCustomers(newPage, searchQuery);
  };

  const handleCustomerSelect = (customer) => {
    selectCustomer(customer);
  };

  // Add Customer
  const handleAddCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name.trim()) {
      toast.error('Customer name is required');
      return;
    }
    try {
      const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/installment-customers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(customerForm),
      });
      if (!response.ok) throw new Error('Failed to add customer');
      toast.success('Customer added successfully!');
      setShowAddCustomerModal(false);
      setCustomerForm({ name: '', contact: '', address: '' });
      fetchCustomers();
    } catch (error) {
      toast.error(error.message);
    }
  };

  // Add Plan
  const handleAddPlan = async (e) => {
    e.preventDefault();
    const totalAmount = parseFloat(planForm.total_amount);
    const installmentAmount = parseFloat(planForm.installment_amount);

    if (isNaN(totalAmount) || totalAmount <= 0) {
      toast.error('Invalid total amount');
      return;
    }
    if (isNaN(installmentAmount) || installmentAmount <= 0) {
      toast.error('Invalid installment amount');
      return;
    }
    if (installmentAmount > totalAmount) {
      toast.error('Installment amount cannot exceed total amount');
      return;
    }

    try {
      await createPlan({
        customer_id: selectedCustomer.id,
        customer_name: selectedCustomer.name,
        total_amount: totalAmount,
        installment_amount: installmentAmount,
        frequency: planForm.frequency,
        due_day: parseInt(planForm.due_day, 10) || 1,
        start_date: planForm.start_date,
      });
      setShowAddPlanModal(false);
      setPlanForm({
        total_amount: '',
        installment_amount: '',
        frequency: 'monthly',
        due_day: '1',
        start_date: new Date().toISOString().split('T')[0],
      });
    } catch (error) {
      // Error handled by store
    }
  };

  // Record Payment with V1-style voucher generation
  const handleRecordPayment = async (e) => {
    e.preventDefault();
    const amount = parseFloat(paymentForm.amount);

    if (isNaN(amount) || amount <= 0) {
      toast.error('Invalid payment amount');
      return;
    }

    try {
      const result = await recordPayment({
        plan_id: selectedPlan.id,
        amount: amount,
        payment_date: paymentForm.payment_date,
        payment_method: paymentForm.payment_method,
        notes: paymentForm.notes || null,
      });

      // Generate V1-style voucher image
      const freshPlan = result.freshPlan || selectedPlan;
      const vData = {
        customerName: selectedCustomer.name,
        date: new Date(paymentForm.payment_date).toLocaleDateString('en-IN'),
        receiptNo: result.payment?.id || `RCP-${Date.now()}`,
        amountReceived: amount,
        remainingBalance: Math.max(0, (freshPlan.remaining_amount || 0)),
        totalAmount: freshPlan.total_amount,
        paidAmount: freshPlan.paid_amount,
        paymentMethod: paymentForm.payment_method,
      };

      const voucherImage = await generateVoucherImage(vData);
      setVoucherData(vData);
      setGeneratedVoucher(voucherImage);

      setShowPaymentModal(false);
      setPaymentForm({
        amount: '',
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash',
        notes: '',
      });

      // Show voucher modal
      setTimeout(() => setShowVoucherModal(true), 200);

      // Refresh plans
      fetchPlans(selectedCustomer.id);
    } catch (error) {
      // Error handled by store
    }
  };

  // Set Reminder
  const handleSetReminder = async () => {
    if (!reminderDate) {
      toast.error('Please select a reminder date');
      return;
    }
    try {
      await updateReminder(selectedPlan.id, reminderDate);
      setShowReminderModal(false);
      setReminderDate('');
      setSelectedPlan(null);
    } catch (error) {
      // Error handled by store
    }
  };

  // Share to WhatsApp
  const handleShareWhatsApp = async () => {
    if (!selectedCustomer?.contact) {
      toast.error('Customer contact number not available');
      return;
    }
    try {
      const result = await shareToWhatsAppWithImage(
        selectedCustomer.contact,
        generatedVoucher,
        voucherData
      );
      if (result.success) {
        toast.success('Select WhatsApp to share!');
      } else if (!result.cancelled) {
        toast.error(result.error || 'Share failed');
      }
    } catch (error) {
      toast.error('Failed to share');
    }
  };

  // Download voucher
  const handleDownloadVoucher = () => {
    const link = document.createElement('a');
    link.download = `${selectedCustomer?.name || 'Receipt'}_${voucherData?.receiptNo}.png`;
    link.href = generatedVoucher;
    link.click();
    toast.success('Voucher downloaded!');
  };

  // Copy voucher
  const handleCopyVoucher = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.write) {
        const response = await fetch(generatedVoucher);
        const blob = await response.blob();
        const item = new ClipboardItem({ 'image/png': blob });
        await navigator.clipboard.write([item]);
        toast.success('Voucher copied to clipboard!');
      } else {
        handleDownloadVoucher();
      }
    } catch (error) {
      handleDownloadVoucher();
    }
  };

  // Check if plan is overdue
  const isOverdue = (dateStr) => {
    if (!dateStr) return false;
    const date = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date < today;
  };

  // Check if due today
  const isDueToday = (dateStr) => {
    if (!dateStr) return false;
    const date = new Date(dateStr);
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  return (
    <div className="installments-v2-page">
      {/* Header */}
      <header className="installments-v2-header">
        <div className="header-left">
          <button
            onClick={() => navigate('/dashboard')}
            className="back-button"
          >
            <ArrowLeft className="w-5 h-5" />
            Dashboard
          </button>
          <div className="header-title">
            <TrendingUp className="w-6 h-6 text-amber-500" />
            <h1>Customer Installments</h1>
            <span className="badge-new">V2</span>
          </div>
        </div>
      </header>

      <div className="installments-v2-layout">
        {/* Sidebar - Customer List */}
        <aside className="customers-sidebar">
          <div className="sidebar-header">
            <div className="sidebar-title">
              <Users className="w-5 h-5" />
              <span>Customers</span>
              <span className="customer-count">{customers.length}</span>
            </div>
            <button
              onClick={() => setShowAddCustomerModal(true)}
              className="add-btn"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="sidebar-search">
            <Search className="search-icon" />
            <input
              type="text"
              placeholder="Search customers..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <div className="customer-list">
            {customersLoading ? (
              <div className="loading-skeleton">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="skeleton-card" />
                ))}
              </div>
            ) : customers.length === 0 ? (
              <div className="empty-customers">
                <Users className="w-12 h-12 text-gray-300" />
                <p>No customers found</p>
                <button onClick={() => setShowAddCustomerModal(true)} className="add-first-btn">
                  Add First Customer
                </button>
              </div>
            ) : (
              customers.map((customer) => (
                <div
                  key={customer.id}
                  className={`customer-card ${selectedCustomer?.id === customer.id ? 'selected' : ''}`}
                  onClick={() => handleCustomerSelect(customer)}
                >
                  <div className="customer-avatar">
                    {customer.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="customer-info">
                    <h4>{customer.name}</h4>
                    {customer.contact && <p>📱 {customer.contact}</p>}
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="sidebar-pagination">
              <button
                disabled={currentPage === 1}
                onClick={() => handlePageChange(currentPage - 1)}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>{currentPage} / {totalPages}</span>
              <button
                disabled={currentPage === totalPages}
                onClick={() => handlePageChange(currentPage + 1)}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </aside>

        {/* Main Content */}
        <main className="main-content-area">
          {!selectedCustomer ? (
            <div className="no-customer-selected">
              <div className="empty-icon">👤</div>
              <h2>Select a Customer</h2>
              <p>Choose a customer from the sidebar to view their installment plans</p>
            </div>
          ) : (
            <>
              {/* Customer Info Header */}
              <div className="customer-header-card">
                <div className="customer-profile">
                  <div className="profile-avatar">
                    {selectedCustomer.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="profile-details">
                    <h2>{selectedCustomer.name}</h2>
                    <div className="profile-meta">
                      {selectedCustomer.contact && (
                        <span>📱 {selectedCustomer.contact}</span>
                      )}
                      {selectedCustomer.address && (
                        <span>📍 {selectedCustomer.address}</span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddPlanModal(true)}
                  className="add-plan-btn"
                >
                  <Plus className="w-5 h-5" />
                  New Installment Plan
                </button>
              </div>

              {/* Plans Grid */}
              <div className="plans-section">
                <h3 className="section-title">
                  <CreditCard className="w-5 h-5" />
                  Installment Plans
                  <span className="plan-count">{plans.length}</span>
                </h3>

                {plansLoading ? (
                  <div className="plans-loading">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="plan-skeleton" />
                    ))}
                  </div>
                ) : plans.length === 0 ? (
                  <div className="no-plans">
                    <TrendingUp className="w-16 h-16 text-gray-300" />
                    <h4>No Installment Plans</h4>
                    <p>Create a plan to start tracking customer payments</p>
                    <button onClick={() => setShowAddPlanModal(true)} className="create-plan-btn">
                      <Plus className="w-5 h-5" />
                      Create First Plan
                    </button>
                  </div>
                ) : (
                  <div className="plans-grid">
                    {plans.map((plan) => {
                      const progress = plan.total_amount > 0
                        ? Math.min((plan.paid_amount / plan.total_amount) * 100, 100)
                        : 0;
                      const remaining = (plan.total_amount || 0) - (plan.paid_amount || 0);
                      const overdue = isOverdue(plan.follow_up_date || plan.next_due_date);
                      const dueToday = isDueToday(plan.follow_up_date || plan.next_due_date);

                      return (
                        <div
                          key={plan.id}
                          className={`plan-card ${overdue ? 'overdue' : ''} ${dueToday ? 'due-today' : ''} ${!plan.is_active ? 'completed' : ''}`}
                        >
                          {/* Status Badge */}
                          <div className="plan-status">
                            {!plan.is_active ? (
                              <span className="badge completed"><CheckCircle className="w-3 h-3" /> Completed</span>
                            ) : overdue ? (
                              <span className="badge overdue"><AlertCircle className="w-3 h-3" /> Overdue</span>
                            ) : dueToday ? (
                              <span className="badge due-today"><Clock className="w-3 h-3" /> Due Today</span>
                            ) : (
                              <span className="badge active"><TrendingUp className="w-3 h-3" /> Active</span>
                            )}
                          </div>

                          {/* Amount Info */}
                          <div className="plan-amounts">
                            <div className="total-amount">
                              <span className="label">Total</span>
                              <span className="value">₹{(plan.total_amount || 0).toLocaleString('en-IN')}</span>
                            </div>
                            <div className="installment-info">
                              ₹{(plan.installment_amount || 0).toLocaleString('en-IN')} / {plan.frequency}
                            </div>
                          </div>

                          {/* Progress Ring */}
                          <div className="progress-container">
                            <svg className="progress-ring" viewBox="0 0 100 100">
                              <circle className="progress-bg" cx="50" cy="50" r="42" />
                              <circle
                                className={`progress-fill ${overdue ? 'overdue' : dueToday ? 'due-today' : ''}`}
                                cx="50"
                                cy="50"
                                r="42"
                                strokeDasharray={`${2 * Math.PI * 42}`}
                                strokeDashoffset={`${2 * Math.PI * 42 * (1 - progress / 100)}`}
                              />
                            </svg>
                            <div className="progress-text">
                              <span className="percent">{Math.round(progress)}%</span>
                              <span className="label">Paid</span>
                            </div>
                          </div>

                          {/* Payment Summary */}
                          <div className="payment-summary">
                            <div className="summary-item paid">
                              <span className="label">Paid</span>
                              <span className="value">₹{(plan.paid_amount || 0).toLocaleString('en-IN')}</span>
                            </div>
                            <div className="summary-item remaining">
                              <span className="label">Remaining</span>
                              <span className="value">₹{Math.max(0, remaining).toLocaleString('en-IN')}</span>
                            </div>
                          </div>

                          {/* Next Due Date */}
                          {plan.is_active && plan.next_due_date && (
                            <div className="next-due">
                              <Calendar className="w-4 h-4" />
                              <span>Next: {new Date(plan.next_due_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            </div>
                          )}

                          {/* Follow-up Reminder */}
                          {plan.follow_up_date && (
                            <div className="reminder-info">
                              <Bell className="w-4 h-4" />
                              <span>Reminder: {new Date(plan.follow_up_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                            </div>
                          )}

                          {/* Actions */}
                          <div className="plan-actions">
                            {plan.is_active && (
                              <>
                                <button
                                  className="action-btn pay"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPlan(plan);
                                    setPaymentForm(prev => ({
                                      ...prev,
                                      amount: plan.installment_amount || '',
                                    }));
                                    setShowPaymentModal(true);
                                  }}
                                >
                                  <DollarSign className="w-4 h-4" />
                                  Pay Now
                                </button>
                                <button
                                  className="action-btn remind"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPlan(plan);
                                    setShowReminderModal(true);
                                  }}
                                >
                                  <Bell className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              className="action-btn delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (window.confirm('Are you sure you want to delete this plan?')) {
                                  deletePlan(plan.id, selectedCustomer.id);
                                }
                              }}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="modal-overlay" onClick={() => setShowAddCustomerModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New Customer</h3>
              <button onClick={() => setShowAddCustomerModal(false)} className="close-btn">×</button>
            </div>
            <form onSubmit={handleAddCustomer}>
              <div className="form-group">
                <label>Customer Name *</label>
                <input
                  type="text"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  placeholder="Enter customer name"
                  required
                />
              </div>
              <div className="form-group">
                <label>Contact Number</label>
                <input
                  type="tel"
                  value={customerForm.contact}
                  onChange={(e) => setCustomerForm({ ...customerForm, contact: e.target.value })}
                  placeholder="+91 XXXXXXXXXX"
                />
              </div>
              <div className="form-group">
                <label>Address</label>
                <input
                  type="text"
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  placeholder="Enter address"
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={() => setShowAddCustomerModal(false)} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Add Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Plan Modal */}
      {showAddPlanModal && (
        <div className="modal-overlay" onClick={() => setShowAddPlanModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Create Installment Plan</h3>
              <button onClick={() => setShowAddPlanModal(false)} className="close-btn">×</button>
            </div>
            <form onSubmit={handleAddPlan}>
              <div className="form-group">
                <label>Total Amount *</label>
                <input
                  type="number"
                  value={planForm.total_amount}
                  onChange={(e) => setPlanForm({ ...planForm, total_amount: e.target.value })}
                  placeholder="Enter total amount"
                  required
                />
              </div>
              <div className="form-group">
                <label>Installment Amount *</label>
                <input
                  type="number"
                  value={planForm.installment_amount}
                  onChange={(e) => setPlanForm({ ...planForm, installment_amount: e.target.value })}
                  placeholder="Enter installment amount"
                  required
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Frequency</label>
                  <select
                    value={planForm.frequency}
                    onChange={(e) => setPlanForm({ ...planForm, frequency: e.target.value })}
                  >
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Due Day (1-31)</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={planForm.due_day}
                    onChange={(e) => setPlanForm({ ...planForm, due_day: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Start Date</label>
                <input
                  type="date"
                  value={planForm.start_date}
                  onChange={(e) => setPlanForm({ ...planForm, start_date: e.target.value })}
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={() => setShowAddPlanModal(false)} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Create Plan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {showPaymentModal && selectedPlan && (
        <div className="modal-overlay" onClick={() => setShowPaymentModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Record Payment</h3>
              <button onClick={() => setShowPaymentModal(false)} className="close-btn">×</button>
            </div>
            <div className="plan-summary-box">
              <div className="summary-row">
                <span>Total Amount</span>
                <span>₹{(selectedPlan.total_amount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="summary-row">
                <span>Paid</span>
                <span className="text-green">₹{(selectedPlan.paid_amount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="summary-row highlight">
                <span>Remaining</span>
                <span className="text-amber">₹{Math.max(0, (selectedPlan.total_amount || 0) - (selectedPlan.paid_amount || 0)).toLocaleString('en-IN')}</span>
              </div>
            </div>
            <form onSubmit={handleRecordPayment}>
              <div className="form-group">
                <label>Payment Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                  placeholder="Enter payment amount"
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Date *</label>
                <input
                  type="date"
                  value={paymentForm.payment_date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Method</label>
                <select
                  value={paymentForm.payment_method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div className="form-group">
                <label>Notes</label>
                <input
                  type="text"
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  placeholder="Optional notes"
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={() => setShowPaymentModal(false)} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {showReminderModal && selectedPlan && (
        <div className="modal-overlay" onClick={() => setShowReminderModal(false)}>
          <div className="modal-content modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Set Reminder</h3>
              <button onClick={() => setShowReminderModal(false)} className="close-btn">×</button>
            </div>
            <p className="modal-description">Customer postponed payment? Set a follow-up date.</p>
            <div className="form-group">
              <label>Follow-up Date *</label>
              <input
                type="date"
                value={reminderDate}
                onChange={(e) => setReminderDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                required
              />
            </div>
            <div className="info-box">
              <Bell className="w-4 h-4" />
              <span>You'll get a notification on this date to call the customer.</span>
            </div>
            <div className="modal-actions">
              <button type="button" onClick={() => setShowReminderModal(false)} className="btn-cancel">Cancel</button>
              <button type="button" onClick={handleSetReminder} className="btn-primary">Set Reminder</button>
            </div>
          </div>
        </div>
      )}

      {/* Voucher Modal */}
      {showVoucherModal && generatedVoucher && (
        <div className="modal-overlay" onClick={() => setShowVoucherModal(false)}>
          <div className="modal-content modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header voucher-header">
              <h3>🎉 Payment Receipt Generated!</h3>
              <button onClick={() => setShowVoucherModal(false)} className="close-btn">×</button>
            </div>
            <div className="voucher-preview-container">
              <img src={generatedVoucher} alt="Payment Voucher" className="voucher-image" />
            </div>
            <div className="voucher-actions">
              {selectedCustomer?.contact && (
                <button onClick={handleShareWhatsApp} className="voucher-btn whatsapp">
                  <Share2 className="w-5 h-5" />
                  Share on WhatsApp
                </button>
              )}
              <button onClick={handleCopyVoucher} className="voucher-btn copy">
                <Copy className="w-5 h-5" />
                Copy
              </button>
              <button onClick={handleDownloadVoucher} className="voucher-btn download">
                <Download className="w-5 h-5" />
                Download
              </button>
            </div>
            {!selectedCustomer?.contact && (
              <p className="no-contact-warning">
                ⚠️ Add customer contact number to enable WhatsApp sharing
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerInstallmentsPage;
