import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Copy,
  Edit2,
  X,
  FileText,
  RotateCcw,
  Flame,
  Eye,
  EyeOff,
  LayoutGrid,
  CalendarDays,
  History,
  AlertTriangle
} from 'lucide-react';
import useCustomerStore from '../../features/customers/store/customerStore';
import useInstallmentStore from '../../features/installments/store/installmentStore';
import { toast } from 'sonner';
import { generateVoucherImage, shareToWhatsAppWithImage } from '../../utils/voucherGenerator';
import { formatCurrency } from '../../utils/numberToWords';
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
    totalItems,
    isLoading: customersLoading,
    setSearchQuery,
    setCurrentPage,
    selectCustomer,
    fetchCustomers,
    createCustomer,
    updateCustomer,
    deleteCustomer,
    restoreCustomer,
    forceDeleteCustomer,
  } = useCustomerStore();

  // Installment store
  const {
    plans,
    selectedPlan: storePlan,
    payments,
    debits,
    fetchPlans,
    fetchPayments,
    fetchDebits,
    createPlan,
    deletePlan,
    recordPayment,
    updatePayment,
    deletePayment,
    createDebit,
    recordDebitPayment,
    deleteDebit,
    updateReminder,
    updateDebitReminder,
    isLoading: plansLoading
  } = useInstallmentStore();

  // UI state
  const [activeTab, setActiveTab] = useState('installments'); // 'installments' or 'debits'
  const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'calendar'
  const [showDeleted, setShowDeleted] = useState(false);

  // Local state
  const [searchInput, setSearchInput] = useState(searchQuery || '');
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [selectedDebit, setSelectedDebit] = useState(null);

  // Modal states
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [showEditCustomerModal, setShowEditCustomerModal] = useState(false);
  const [showAddPlanModal, setShowAddPlanModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showEditPaymentModal, setShowEditPaymentModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [showAddDebitModal, setShowAddDebitModal] = useState(false);
  const [showDebitPaymentModal, setShowDebitPaymentModal] = useState(false);
  const [showDebitReminderModal, setShowDebitReminderModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Modal open timestamps for protection
  const modalOpenedAt = useRef({});
  
  // Track active modal clicks
  const modalClickProtection = useRef({});

  // Voucher state
  const [voucherData, setVoucherData] = useState(null);
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const voucherModalOpenedAt = useRef(null);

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
  const [editPaymentForm, setEditPaymentForm] = useState({
    id: '',
    amount: '',
    payment_date: '',
    payment_method: 'cash',
    notes: '',
  });
  const [reminderDate, setReminderDate] = useState('');
  const [debitForm, setDebitForm] = useState({
    total_amount: '',
    owed_amount: '',
    description: '',
    due_date: '',
  });
  const [debitPaymentForm, setDebitPaymentForm] = useState({
    payment_amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    notes: '',
  });

  // Confirm dialog state
  const [confirmConfig, setConfirmConfig] = useState({
    title: '',
    message: '',
    confirmText: 'Confirm',
    confirmVariant: 'danger',
    onConfirm: () => {},
  });

  // Initial fetch
  useEffect(() => {
    fetchCustomers(1, '', showDeleted);
  }, [showDeleted]);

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
      fetchCustomers(1, searchQuery, showDeleted);
    }
  }, [searchQuery, fetchCustomers, showDeleted]);

  // Fetch plans and debits when customer changes
  useEffect(() => {
    if (selectedCustomer) {
      fetchPlans(selectedCustomer.id);
      fetchDebits(selectedCustomer.id);
      setSelectedPlan(null);
    }
  }, [selectedCustomer, fetchPlans, fetchDebits]);

  // Fetch payments when plan is selected
  useEffect(() => {
    if (selectedPlan) {
      fetchPayments(selectedPlan.id);
    }
  }, [selectedPlan, fetchPayments]);

  const handlePageChange = (newPage) => {
    setCurrentPage(newPage);
    fetchCustomers(newPage, searchQuery, showDeleted);
  };

  const handleCustomerSelect = (customer) => {
    selectCustomer(customer);
    setActiveTab('installments');
    setSelectedPlan(null);
  };

  // =============================================
  // CUSTOMER OPERATIONS
  // =============================================

  const handleAddCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name.trim()) {
      toast.error('Customer name is required');
      return;
    }
    try {
      await createCustomer(customerForm);
      toast.success('Customer added successfully!');
      setShowAddCustomerModal(false);
      setCustomerForm({ name: '', contact: '', address: '' });
      fetchCustomers(currentPage, searchQuery, showDeleted);
    } catch (error) {
      toast.error(error.message || 'Failed to add customer');
    }
  };

  const handleEditCustomer = (customer) => {
    setCustomerForm({
      name: customer.name || '',
      contact: customer.contact || '',
      address: customer.address || '',
    });
    handleOpenEditCustomerModal();
  };

  const handleUpdateCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name.trim()) {
      toast.error('Customer name is required');
      return;
    }
    try {
      await updateCustomer(selectedCustomer.id, customerForm);
      toast.success('Customer updated successfully!');
      setShowEditCustomerModal(false);
      setCustomerForm({ name: '', contact: '', address: '' });
      fetchCustomers(currentPage, searchQuery, showDeleted);
    } catch (error) {
      toast.error(error.message || 'Failed to update customer');
    }
  };

  const handleDeleteCustomer = (customer) => {
    setConfirmConfig({
      title: 'Soft Delete Customer',
      message: `Are you sure you want to delete "${customer.name}"?\n\nThis is a SOFT DELETE - customer will be hidden but data preserved. You can restore them later using "Show Deleted" toggle.`,
      confirmText: 'Delete',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deleteCustomer(customer.id);
          toast.success('Customer deleted successfully');
          if (selectedCustomer?.id === customer.id) {
            selectCustomer(null);
          }
          fetchCustomers(currentPage, searchQuery, showDeleted);
        } catch (error) {
          toast.error(error.message || 'Failed to delete customer');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  const handleRestoreCustomer = (customer) => {
    setConfirmConfig({
      title: 'Restore Customer',
      message: `Restore "${customer.name}"?\n\nCustomer will reappear in the active customer list with all their data intact.`,
      confirmText: 'Restore',
      confirmVariant: 'success',
      onConfirm: async () => {
        try {
          await restoreCustomer(customer.id);
          toast.success(`Customer "${customer.name}" restored!`);
          fetchCustomers(currentPage, searchQuery, showDeleted);
        } catch (error) {
          toast.error(error.message || 'Failed to restore customer');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  const handleForceDeleteCustomer = (customer) => {
    setConfirmConfig({
      title: 'PERMANENT DELETE - DANGER!',
      message: `PERMANENTLY DELETE "${customer.name}"?\n\nTHIS CANNOT BE UNDONE!\n\nThis will PERMANENTLY remove:\n- Customer record\n- All installment plans\n- All payment history\n- All pending bills\n- All reminders`,
      confirmText: 'Force Delete',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await forceDeleteCustomer(customer.id);
          toast.success(`Customer permanently deleted`);
          if (selectedCustomer?.id === customer.id) {
            selectCustomer(null);
          }
          fetchCustomers(currentPage, searchQuery, showDeleted);
        } catch (error) {
          toast.error(error.message || 'Failed to delete customer');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  // =============================================
  // INSTALLMENT PLAN OPERATIONS
  // =============================================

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

  const handleDeletePlan = (plan) => {
    setConfirmConfig({
      title: 'Delete Installment Plan',
      message: `Are you sure you want to delete this installment plan?\n\nTotal: ${formatCurrency(plan.total_amount)}\nPaid: ${formatCurrency(plan.paid_amount || 0)}\n\nThis will also delete all payment history. This action cannot be undone.`,
      confirmText: 'Delete Plan',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deletePlan(plan.id, selectedCustomer.id);
          toast.success('Plan deleted successfully');
          if (selectedPlan?.id === plan.id) {
            setSelectedPlan(null);
          }
        } catch (error) {
          toast.error(error.message || 'Failed to delete plan');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  // =============================================
  // PAYMENT OPERATIONS
  // =============================================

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
        date: paymentForm.payment_date,
        receiptNo: result.payment?.id || `NJ${Date.now()}`,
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

      // Refresh data
      await fetchPlans(selectedCustomer.id);
      if (selectedPlan) {
        await fetchPayments(selectedPlan.id);
      }

      // Show voucher modal after a longer delay to prevent race conditions
      // and allow the payment modal to fully close first
      setTimeout(() => {
        voucherModalOpenedAt.current = Date.now();
        setShowVoucherModal(true);
      }, 600);
    } catch (error) {
      // Error handled by store
    }
  };

  const handleEditPayment = (payment) => {
    setEditPaymentForm({
      id: payment.id,
      amount: payment.amount.toString(),
      payment_date: payment.payment_date,
      payment_method: payment.payment_method || 'cash',
      notes: payment.notes || '',
    });
    openModalWithProtection('editPayment', setShowEditPaymentModal);
  };

  const handleUpdatePayment = async (e) => {
    e.preventDefault();
    const amount = parseFloat(editPaymentForm.amount);

    if (isNaN(amount) || amount <= 0) {
      toast.error('Invalid payment amount');
      return;
    }

    try {
      await updatePayment(editPaymentForm.id, {
        amount: amount,
        payment_date: editPaymentForm.payment_date,
        payment_method: editPaymentForm.payment_method,
        notes: editPaymentForm.notes,
      });
      toast.success('Payment updated successfully');
      setShowEditPaymentModal(false);
      setEditPaymentForm({ id: '', amount: '', payment_date: '', payment_method: 'cash', notes: '' });

      // Refresh data
      await fetchPlans(selectedCustomer.id);
      if (selectedPlan) {
        await fetchPayments(selectedPlan.id);
      }
    } catch (error) {
      toast.error(error.message || 'Failed to update payment');
    }
  };

  const handleDeletePayment = (payment) => {
    setConfirmConfig({
      title: 'Delete Payment',
      message: `Are you sure you want to delete this payment of ${formatCurrency(payment.amount)}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deletePayment(payment.id);
          toast.success('Payment deleted successfully');

          // Refresh data
          await fetchPlans(selectedCustomer.id);
          if (selectedPlan) {
            await fetchPayments(selectedPlan.id);
          }
        } catch (error) {
          toast.error(error.message || 'Failed to delete payment');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  // =============================================
  // REMINDER OPERATIONS
  // =============================================

  const handleSetReminder = async () => {
    if (!reminderDate) {
      toast.error('Please select a reminder date');
      return;
    }
    try {
      await updateReminder(selectedPlan.id, reminderDate);
      toast.success(`Reminder set for ${new Date(reminderDate).toLocaleDateString('en-IN')}`);
      setShowReminderModal(false);
      setReminderDate('');
      fetchPlans(selectedCustomer.id);
    } catch (error) {
      toast.error(error.message || 'Failed to set reminder');
    }
  };

  const handleSetDebitReminder = async () => {
    if (!reminderDate) {
      toast.error('Please select a reminder date');
      return;
    }
    try {
      await updateDebitReminder(selectedDebit.id, reminderDate);
      toast.success(`Reminder set for ${new Date(reminderDate).toLocaleDateString('en-IN')}`);
      setShowDebitReminderModal(false);
      setReminderDate('');
      setSelectedDebit(null);
      fetchDebits(selectedCustomer.id);
    } catch (error) {
      toast.error(error.message || 'Failed to set reminder');
    }
  };

  // =============================================
  // DEBIT/PENDING BILL OPERATIONS
  // =============================================

  const handleAddDebit = async (e) => {
    e.preventDefault();
    const totalAmount = parseFloat(debitForm.total_amount);
    const owedAmount = parseFloat(debitForm.owed_amount);

    if (isNaN(totalAmount) || totalAmount <= 0) {
      toast.error('Invalid total amount');
      return;
    }
    if (isNaN(owedAmount) || owedAmount <= 0) {
      toast.error('Invalid owed amount');
      return;
    }
    if (owedAmount > totalAmount) {
      toast.error('Owed amount cannot exceed total amount');
      return;
    }

    try {
      await createDebit({
        customer_id: selectedCustomer.id,
        debit_amount: totalAmount,
        description: debitForm.description || 'Jewelry purchase',
        due_date: debitForm.due_date,
        initial_payment: totalAmount - owedAmount, // Calculate initial payment
      });

      toast.success(`Pending bill saved! Customer owes ${formatCurrency(owedAmount)}`);
      setShowAddDebitModal(false);
      setDebitForm({ total_amount: '', owed_amount: '', description: '', due_date: '' });
      fetchDebits(selectedCustomer.id);
    } catch (error) {
      toast.error(error.message || 'Failed to add pending bill');
    }
  };

  const handleRecordDebitPayment = async (e) => {
    e.preventDefault();
    const amount = parseFloat(debitPaymentForm.payment_amount);

    if (isNaN(amount) || amount <= 0) {
      toast.error('Invalid payment amount');
      return;
    }

    try {
      await recordDebitPayment(selectedDebit.id, {
        payment_amount: amount,
        payment_date: debitPaymentForm.payment_date,
        payment_method: debitPaymentForm.payment_method,
        notes: debitPaymentForm.notes,
      });

      toast.success('Payment recorded successfully');
      setShowDebitPaymentModal(false);
      setDebitPaymentForm({
        payment_amount: '',
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash',
        notes: '',
      });
      setSelectedDebit(null);
      fetchDebits(selectedCustomer.id);
    } catch (error) {
      toast.error(error.message || 'Failed to record payment');
    }
  };

  const handleDeleteDebit = (debit) => {
    const remainingAmount = (debit.debit_amount || 0) - (debit.paid_amount || 0);
    setConfirmConfig({
      title: 'Delete Pending Bill',
      message: `Are you sure you want to delete "${debit.description || 'Pending Bill'}"${remainingAmount > 0 ? ` with ${formatCurrency(remainingAmount)} remaining` : ''}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDebit(debit.id);
          toast.success('Pending bill deleted');
          fetchDebits(selectedCustomer.id);
        } catch (error) {
          toast.error(error.message || 'Failed to delete');
        }
        setShowConfirmModal(false);
      },
    });
    setShowConfirmModal(true);
  };

  // =============================================
  // MODAL PROTECTION HELPERS
  // =============================================

  const openModalWithProtection = (modalName, setter) => {
    modalOpenedAt.current[modalName] = Date.now();
    setter(true);
  };

  const closeModalWithProtection = (modalName, setter, force = false) => {
    // Prevent closing if modal just opened (within 600ms) - protects against animation issues
    const timeOpen = modalOpenedAt.current[modalName] ? Date.now() - modalOpenedAt.current[modalName] : Infinity;
    if (!force && timeOpen < 600) {
      console.log(`🚫 ${modalName} close prevented - only open for ${timeOpen}ms`);
      return false;
    }
    setter(false);
    delete modalOpenedAt.current[modalName];
    return true;
  };

  // Handle backdrop clicks with extra protection
  const handleBackdropClick = (modalName, setter, e) => {
    // Only close if clicking the backdrop element directly
    if (e.target !== e.currentTarget) return;
    
    // Check if we're still in the protection window
    const timeOpen = modalOpenedAt.current[modalName] ? Date.now() - modalOpenedAt.current[modalName] : 0;
    if (timeOpen < 600) {
      console.log(`🚫 Backdrop click blocked for ${modalName} - too soon (${timeOpen}ms)`);
      return;
    }
    
    setter(false);
    delete modalOpenedAt.current[modalName];
  };

  // Safe modal close handlers
  const handleCloseAddCustomerModal = () => closeModalWithProtection('addCustomer', setShowAddCustomerModal);
  const handleCloseEditCustomerModal = () => closeModalWithProtection('editCustomer', setShowEditCustomerModal);
  const handleCloseAddPlanModal = () => closeModalWithProtection('addPlan', setShowAddPlanModal);
  const handleClosePaymentModal = () => closeModalWithProtection('payment', setShowPaymentModal);
  const handleCloseEditPaymentModal = () => closeModalWithProtection('editPayment', setShowEditPaymentModal);
  const handleCloseReminderModal = () => closeModalWithProtection('reminder', setShowReminderModal);
  const handleCloseAddDebitModal = () => closeModalWithProtection('addDebit', setShowAddDebitModal);
  const handleCloseDebitPaymentModal = () => closeModalWithProtection('debitPayment', setShowDebitPaymentModal);
  const handleCloseDebitReminderModal = () => closeModalWithProtection('debitReminder', setShowDebitReminderModal);
  const handleCloseConfirmModal = () => closeModalWithProtection('confirm', setShowConfirmModal);

  // Safe modal open handlers
  const handleOpenAddCustomerModal = () => openModalWithProtection('addCustomer', setShowAddCustomerModal);
  const handleOpenEditCustomerModal = () => openModalWithProtection('editCustomer', setShowEditCustomerModal);

  // =============================================
  // VOUCHER OPERATIONS
  // =============================================

  const handleCloseVoucherModal = () => {
    // Prevent closing if modal just opened (within 500ms)
    if (voucherModalOpenedAt.current && Date.now() - voucherModalOpenedAt.current < 500) {
      console.log('🚫 Voucher modal close prevented - too soon after open');
      return;
    }
    setShowVoucherModal(false);
  };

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

  const handleDownloadVoucher = () => {
    const link = document.createElement('a');
    link.download = `${selectedCustomer?.name || 'Receipt'}_${voucherData?.receiptNo}.png`;
    link.href = generatedVoucher;
    link.click();
    toast.success('Voucher downloaded!');
  };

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

  // =============================================
  // UTILITY FUNCTIONS
  // =============================================

  const isOverdue = (dateStr) => {
    if (!dateStr) return false;
    const date = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date < today;
  };

  const isDueToday = (dateStr) => {
    if (!dateStr) return false;
    const date = new Date(dateStr);
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const calculateProgress = (paid, total) => {
    if (!total || total <= 0) return 0;
    if (!paid || paid <= 0) return 0;
    return Math.min((paid / total) * 100, 100);
  };

  // =============================================
  // RENDER
  // =============================================

  return (
    <div className="installments-v2-page">
      {/* Header */}
      <header className="installments-v2-header">
        <div className="header-left">
          <button onClick={() => navigate('/dashboard')} className="back-button">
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
        {/* =============================================
            SIDEBAR - CUSTOMER LIST
            ============================================= */}
        <aside className="customers-sidebar">
          <div className="sidebar-header">
            <div className="sidebar-title">
              <Users className="w-5 h-5" />
              <span>Customers</span>
              <span className="customer-count">{totalItems || customers.length}</span>
            </div>
            <button onClick={handleOpenAddCustomerModal} className="add-btn" title="Add Customer">
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Show Deleted Toggle */}
          <div className="show-deleted-toggle">
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
              />
              <span className="toggle-text">
                {showDeleted ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                Show Deleted
              </span>
            </label>
          </div>

          <div className="sidebar-search">
            <Search className="search-icon" />
            <input
              type="text"
              placeholder="Search customers..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            {searchInput && (
              <button className="clear-search" onClick={() => setSearchInput('')}>
                <X className="w-4 h-4" />
              </button>
            )}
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
                <p>{searchInput ? 'No customers found' : 'No customers yet'}</p>
                <button onClick={handleOpenAddCustomerModal} className="add-first-btn">
                  Add Customer
                </button>
              </div>
            ) : (
              customers.map((customer) => (
                <div
                  key={customer.id}
                  className={`customer-card ${selectedCustomer?.id === customer.id ? 'selected' : ''} ${customer.is_deleted ? 'deleted' : ''}`}
                  onClick={() => handleCustomerSelect(customer)}
                >
                  <div className="customer-avatar">
                    {customer.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="customer-info">
                    <h4>
                      {customer.name}
                      {customer.is_deleted && <span className="deleted-badge">Deleted</span>}
                    </h4>
                    {customer.contact && <p>{customer.contact}</p>}
                  </div>
                  <div className="customer-actions-mini">
                    {customer.is_deleted ? (
                      <>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleRestoreCustomer(customer); }}
                          className="action-mini restore"
                          title="Restore"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleForceDeleteCustomer(customer); }}
                          className="action-mini force-delete"
                          title="Permanently Delete"
                        >
                          <Flame className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleEditCustomer(customer); }}
                          className="action-mini edit"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeleteCustomer(customer); }}
                          className="action-mini delete"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="sidebar-pagination">
              <button disabled={currentPage === 1} onClick={() => handlePageChange(currentPage - 1)}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>{currentPage} / {totalPages}</span>
              <button disabled={currentPage === totalPages} onClick={() => handlePageChange(currentPage + 1)}>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </aside>

        {/* =============================================
            MAIN CONTENT AREA
            ============================================= */}
        <main className="main-content-area">
          {!selectedCustomer ? (
            <div className="no-customer-selected">
              <div className="empty-icon">👤</div>
              <h2>Select a Customer</h2>
              <p>Choose a customer from the sidebar to view their installment plans and pending bills</p>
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
                    <h2>
                      {selectedCustomer.name}
                      {selectedCustomer.is_deleted && <span className="deleted-tag">DELETED</span>}
                    </h2>
                    <div className="profile-meta">
                      {selectedCustomer.contact && <span>{selectedCustomer.contact}</span>}
                      {selectedCustomer.address && <span>{selectedCustomer.address}</span>}
                    </div>
                  </div>
                </div>
                {!selectedCustomer.is_deleted && (
                  <div className="header-actions">
                    <button onClick={() => handleEditCustomer(selectedCustomer)} className="edit-customer-btn">
                      <Edit2 className="w-4 h-4" />
                      Edit
                    </button>
                  </div>
                )}
              </div>

              {/* Tabs */}
              <div className="tabs-container">
                <div className="tabs">
                  <button
                    className={`tab ${activeTab === 'installments' ? 'active' : ''}`}
                    onClick={() => setActiveTab('installments')}
                  >
                    <CreditCard className="w-4 h-4" />
                    Installments
                    <span className="tab-count">{plans.length}</span>
                  </button>
                  <button
                    className={`tab ${activeTab === 'debits' ? 'active' : ''}`}
                    onClick={() => setActiveTab('debits')}
                  >
                    <FileText className="w-4 h-4" />
                    Pending Bills
                    <span className="tab-count">{debits.length}</span>
                  </button>
                </div>

                {activeTab === 'installments' && (
                  <div className="tab-actions">
                    <div className="view-toggle">
                      <button
                        className={`view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                        onClick={() => setViewMode('grid')}
                        title="Grid View"
                      >
                        <LayoutGrid className="w-4 h-4" />
                      </button>
                      <button
                        className={`view-btn ${viewMode === 'calendar' ? 'active' : ''}`}
                        onClick={() => setViewMode('calendar')}
                        title="Calendar View"
                      >
                        <CalendarDays className="w-4 h-4" />
                      </button>
                    </div>
                    {!selectedCustomer.is_deleted && (
                      <button onClick={() => openModalWithProtection('addPlan', setShowAddPlanModal)} className="add-plan-btn">
                        <Plus className="w-5 h-5" />
                        New Plan
                      </button>
                    )}
                  </div>
                )}

                {activeTab === 'debits' && !selectedCustomer.is_deleted && (
                  <button onClick={() => openModalWithProtection('addDebit', setShowAddDebitModal)} className="add-debit-btn">
                    <Plus className="w-5 h-5" />
                    New Pending Bill
                  </button>
                )}
              </div>

              {/* =============================================
                  INSTALLMENTS TAB
                  ============================================= */}
              {activeTab === 'installments' && (
                <div className="tab-content">
                  {plansLoading ? (
                    <div className="plans-loading">
                      {[1, 2, 3].map((i) => <div key={i} className="plan-skeleton" />)}
                    </div>
                  ) : plans.length === 0 ? (
                    <div className="no-plans">
                      <TrendingUp className="w-16 h-16 text-gray-300" />
                      <h4>No Installment Plans</h4>
                      <p>Create a plan to start tracking customer payments</p>
                      {!selectedCustomer.is_deleted && (
                        <button onClick={() => openModalWithProtection('addPlan', setShowAddPlanModal)} className="create-plan-btn">
                          <Plus className="w-5 h-5" />
                          Create First Plan
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Plans Grid */}
                      <div className="plans-grid">
                        {plans.map((plan) => {
                          const progress = calculateProgress(plan.paid_amount, plan.total_amount);
                          const remaining = (plan.total_amount || 0) - (plan.paid_amount || 0);
                          const overdue = isOverdue(plan.follow_up_date || plan.next_due_date);
                          const dueToday = isDueToday(plan.follow_up_date || plan.next_due_date);
                          const isSelected = selectedPlan?.id === plan.id;

                          return (
                            <div
                              key={plan.id}
                              className={`plan-card ${overdue ? 'overdue' : ''} ${dueToday ? 'due-today' : ''} ${!plan.is_active ? 'completed' : ''} ${isSelected ? 'selected' : ''}`}
                              onClick={() => setSelectedPlan(isSelected ? null : plan)}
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
                                {isSelected && <span className="selected-indicator">Selected</span>}
                              </div>

                              {/* Amount Info */}
                              <div className="plan-amounts">
                                <div className="total-amount">
                                  <span className="label">Total</span>
                                  <span className="value">{formatCurrency(plan.total_amount)}</span>
                                </div>
                                <div className="installment-info">
                                  {formatCurrency(plan.installment_amount)} / {plan.frequency}
                                </div>
                              </div>

                              {/* Progress Ring */}
                              <div className="progress-container">
                                <svg className="progress-ring" viewBox="0 0 100 100">
                                  <circle className="progress-bg" cx="50" cy="50" r="42" />
                                  <circle
                                    className={`progress-fill ${overdue ? 'overdue' : dueToday ? 'due-today' : ''}`}
                                    cx="50" cy="50" r="42"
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
                                  <span className="value">{formatCurrency(plan.paid_amount || 0)}</span>
                                </div>
                                <div className="summary-item remaining">
                                  <span className="label">Remaining</span>
                                  <span className="value">{formatCurrency(Math.max(0, remaining))}</span>
                                </div>
                              </div>

                              {/* Due Date Info */}
                              {plan.is_active && plan.next_due_date && (
                                <div className="next-due">
                                  <Calendar className="w-4 h-4" />
                                  <span>Next: {formatDate(plan.next_due_date)}</span>
                                </div>
                              )}

                              {/* Follow-up Reminder */}
                              {plan.follow_up_date && (
                                <div className="reminder-info">
                                  <Bell className="w-4 h-4" />
                                  <span>Reminder: {formatDate(plan.follow_up_date)}</span>
                                </div>
                              )}

                              {/* Actions */}
                              <div className="plan-actions">
                                {plan.is_active && !selectedCustomer.is_deleted && (
                                  <>
                                    <button
                                      className="action-btn pay"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedPlan(plan);
                                        setPaymentForm(prev => ({
                                          ...prev,
                                          amount: plan.installment_amount?.toString() || '',
                                        }));
                                        openModalWithProtection('payment', setShowPaymentModal);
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
                                        openModalWithProtection('reminder', setShowReminderModal);
                                      }}
                                      title="Set Reminder"
                                    >
                                      <Bell className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                                {!selectedCustomer.is_deleted && (
                                  <button
                                    className="action-btn delete"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeletePlan(plan);
                                    }}
                                    title="Delete Plan"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* =============================================
                          PAYMENT HISTORY SECTION
                          ============================================= */}
                      {selectedPlan && (
                        <div className="payment-history-section">
                          <div className="section-header">
                            <h3>
                              <History className="w-5 h-5" />
                              Payment History
                              <span className="payment-count">{payments.length} payments</span>
                            </h3>
                            <div className="plan-info-mini">
                              Total: {formatCurrency(selectedPlan.total_amount)} |
                              Paid: {formatCurrency(selectedPlan.paid_amount || 0)} |
                              Remaining: {formatCurrency((selectedPlan.total_amount || 0) - (selectedPlan.paid_amount || 0))}
                            </div>
                          </div>

                          {payments.length === 0 ? (
                            <div className="no-payments">
                              <History className="w-12 h-12 text-gray-300" />
                              <p>No payments recorded yet</p>
                            </div>
                          ) : (
                            <div className="payments-table-container">
                              <table className="payments-table">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Date</th>
                                    <th>Amount</th>
                                    <th>Method</th>
                                    <th>Notes</th>
                                    <th>Actions</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {payments.map((payment, index) => (
                                    <tr key={payment.id}>
                                      <td>{index + 1}</td>
                                      <td>{formatDate(payment.payment_date)}</td>
                                      <td className="amount-cell">{formatCurrency(payment.amount)}</td>
                                      <td>
                                        <span className={`method-badge ${payment.payment_method}`}>
                                          {payment.payment_method}
                                        </span>
                                      </td>
                                      <td className="notes-cell">{payment.notes || '-'}</td>
                                      <td>
                                        <div className="payment-actions">
                                          <button
                                            onClick={() => handleEditPayment(payment)}
                                            className="payment-action-btn edit"
                                            title="Edit Payment"
                                          >
                                            <Edit2 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            onClick={() => handleDeletePayment(payment)}
                                            className="payment-action-btn delete"
                                            title="Delete Payment"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot>
                                  <tr>
                                    <td colSpan="2"><strong>Total Paid</strong></td>
                                    <td className="amount-cell">
                                      <strong>{formatCurrency(payments.reduce((sum, p) => sum + (p.amount || 0), 0))}</strong>
                                    </td>
                                    <td colSpan="3"></td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* =============================================
                  PENDING BILLS (DEBITS) TAB
                  ============================================= */}
              {activeTab === 'debits' && (
                <div className="tab-content">
                  {debits.length === 0 ? (
                    <div className="no-debits">
                      <FileText className="w-16 h-16 text-gray-300" />
                      <h4>No Pending Bills</h4>
                      <p>Create a pending bill when customer makes a partial payment</p>
                      {!selectedCustomer.is_deleted && (
                        <button onClick={() => openModalWithProtection('addDebit', setShowAddDebitModal)} className="create-debit-btn">
                          <Plus className="w-5 h-5" />
                          Add Pending Bill
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="debits-grid">
                      {debits.map((debit) => {
                        const totalAmount = debit.debit_amount || 0;
                        const paidAmount = debit.paid_amount || 0;
                        const remainingAmount = totalAmount - paidAmount;
                        const progress = calculateProgress(paidAmount, totalAmount);
                        const overdue = isOverdue(debit.due_date);
                        const dueToday = isDueToday(debit.due_date);
                        const isPaid = remainingAmount <= 0;

                        return (
                          <div
                            key={debit.id}
                            className={`debit-card ${overdue && !isPaid ? 'overdue' : ''} ${dueToday && !isPaid ? 'due-today' : ''} ${isPaid ? 'paid' : ''}`}
                          >
                            {/* Status */}
                            <div className="debit-status">
                              {isPaid ? (
                                <span className="badge completed"><CheckCircle className="w-3 h-3" /> Paid</span>
                              ) : overdue ? (
                                <span className="badge overdue"><AlertCircle className="w-3 h-3" /> Overdue</span>
                              ) : dueToday ? (
                                <span className="badge due-today"><Clock className="w-3 h-3" /> Due Today</span>
                              ) : (
                                <span className="badge pending"><FileText className="w-3 h-3" /> Pending</span>
                              )}
                            </div>

                            {/* Description */}
                            <div className="debit-description">
                              {debit.description || 'Jewelry purchase'}
                            </div>

                            {/* Amounts */}
                            <div className="debit-amounts">
                              <div className="amount-row">
                                <span>Total Bill</span>
                                <span className="amount">{formatCurrency(totalAmount)}</span>
                              </div>
                              <div className="amount-row paid">
                                <span>Paid</span>
                                <span className="amount">{formatCurrency(paidAmount)}</span>
                              </div>
                              <div className="amount-row remaining">
                                <span>Remaining</span>
                                <span className="amount highlight">{formatCurrency(Math.max(0, remainingAmount))}</span>
                              </div>
                            </div>

                            {/* Progress Bar */}
                            <div className="debit-progress">
                              <div className="progress-bar">
                                <div
                                  className={`progress-fill ${overdue && !isPaid ? 'overdue' : ''}`}
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                              <span className="progress-label">{Math.round(progress)}% paid</span>
                            </div>

                            {/* Due Date */}
                            {debit.due_date && (
                              <div className={`debit-due-date ${overdue && !isPaid ? 'overdue' : ''}`}>
                                <Calendar className="w-4 h-4" />
                                <span>Due: {formatDate(debit.due_date)}</span>
                              </div>
                            )}

                            {/* Follow-up Reminder */}
                            {debit.follow_up_date && (
                              <div className="debit-reminder">
                                <Bell className="w-4 h-4" />
                                <span>Reminder: {formatDate(debit.follow_up_date)}</span>
                              </div>
                            )}

                            {/* Actions */}
                            <div className="debit-actions">
                              {!isPaid && !selectedCustomer.is_deleted && (
                                <>
                                  <button
                                    className="action-btn pay"
                                    onClick={() => {
                                      setSelectedDebit(debit);
                                      openModalWithProtection('debitPayment', setShowDebitPaymentModal);
                                    }}
                                  >
                                    <DollarSign className="w-4 h-4" />
                                    Pay
                                  </button>
                                  <button
                                    className="action-btn remind"
                                    onClick={() => {
                                      setSelectedDebit(debit);
                                      openModalWithProtection('debitReminder', setShowDebitReminderModal);
                                    }}
                                    title="Set Reminder"
                                  >
                                    <Bell className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              {!selectedCustomer.is_deleted && (
                                <button
                                  className="action-btn delete"
                                  onClick={() => handleDeleteDebit(debit)}
                                  title="Delete"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* =============================================
          MODALS
          ============================================= */}

      {/* Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('addCustomer', setShowAddCustomerModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New Customer</h3>
              <button onClick={handleCloseAddCustomerModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddCustomer}>
              <div className="form-group">
                <label>Customer Name *</label>
                <input
                  type="text"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  placeholder="Enter customer name"
                  autoFocus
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
                <button type="button" onClick={handleCloseAddCustomerModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Add Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {showEditCustomerModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('editCustomer', setShowEditCustomerModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit Customer</h3>
              <button onClick={handleCloseEditCustomerModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateCustomer}>
              <div className="form-group">
                <label>Customer Name *</label>
                <input
                  type="text"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  placeholder="Enter customer name"
                  autoFocus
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
                <button type="button" onClick={handleCloseEditCustomerModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Update Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Plan Modal */}
      {showAddPlanModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('addPlan', setShowAddPlanModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Create Installment Plan</h3>
              <button onClick={handleCloseAddPlanModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="customer-info-box">
              <span>Customer:</span> <strong>{selectedCustomer?.name}</strong>
            </div>
            <form onSubmit={handleAddPlan}>
              <div className="form-group">
                <label>Total Amount *</label>
                <input
                  type="number"
                  value={planForm.total_amount}
                  onChange={(e) => setPlanForm({ ...planForm, total_amount: e.target.value })}
                  placeholder="Enter total amount"
                  min="1"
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
                  min="1"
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
                <button type="button" onClick={handleCloseAddPlanModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Create Plan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {showPaymentModal && selectedPlan && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('payment', setShowPaymentModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Record Payment</h3>
              <button onClick={handleClosePaymentModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="plan-summary-box">
              <div className="summary-row">
                <span>Total Amount</span>
                <span>{formatCurrency(selectedPlan.total_amount)}</span>
              </div>
              <div className="summary-row">
                <span>Paid</span>
                <span className="text-green">{formatCurrency(selectedPlan.paid_amount || 0)}</span>
              </div>
              <div className="summary-row highlight">
                <span>Remaining</span>
                <span className="text-amber">{formatCurrency(Math.max(0, (selectedPlan.total_amount || 0) - (selectedPlan.paid_amount || 0)))}</span>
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
                  min="1"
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
                <button type="button" onClick={handleClosePaymentModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Payment Modal */}
      {showEditPaymentModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('editPayment', setShowEditPaymentModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit Payment</h3>
              <button onClick={handleCloseEditPaymentModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdatePayment}>
              <div className="form-group">
                <label>Payment Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  value={editPaymentForm.amount}
                  onChange={(e) => setEditPaymentForm({ ...editPaymentForm, amount: e.target.value })}
                  placeholder="Enter payment amount"
                  min="1"
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Date *</label>
                <input
                  type="date"
                  value={editPaymentForm.payment_date}
                  onChange={(e) => setEditPaymentForm({ ...editPaymentForm, payment_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Method</label>
                <select
                  value={editPaymentForm.payment_method}
                  onChange={(e) => setEditPaymentForm({ ...editPaymentForm, payment_method: e.target.value })}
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
                  value={editPaymentForm.notes}
                  onChange={(e) => setEditPaymentForm({ ...editPaymentForm, notes: e.target.value })}
                  placeholder="Optional notes"
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={handleCloseEditPaymentModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Update Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Set Reminder Modal (Plan) */}
      {showReminderModal && selectedPlan && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('reminder', setShowReminderModal, e)}>
          <div className="modal-content modal-sm" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Set Reminder</h3>
              <button onClick={handleCloseReminderModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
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
              <button type="button" onClick={handleCloseReminderModal} className="btn-cancel">Cancel</button>
              <button type="button" onClick={handleSetReminder} className="btn-primary">Set Reminder</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Debit/Pending Bill Modal */}
      {showAddDebitModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('addDebit', setShowAddDebitModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header debit-header">
              <h3>Add Pending Bill</h3>
              <button onClick={handleCloseAddDebitModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="customer-info-box">
              <span>Customer:</span> <strong>{selectedCustomer?.name}</strong>
            </div>
            <form onSubmit={handleAddDebit}>
              <div className="form-group">
                <label>Total Bill Amount *</label>
                <input
                  type="number"
                  value={debitForm.total_amount}
                  onChange={(e) => setDebitForm({ ...debitForm, total_amount: e.target.value })}
                  placeholder="Total amount of purchase"
                  min="1"
                  required
                />
              </div>
              <div className="form-group">
                <label>Amount Owed (Remaining) *</label>
                <input
                  type="number"
                  value={debitForm.owed_amount}
                  onChange={(e) => setDebitForm({ ...debitForm, owed_amount: e.target.value })}
                  placeholder="How much customer still owes"
                  min="0"
                  required
                />
                <small className="help-text">If customer paid some amount, enter remaining balance here</small>
              </div>
              <div className="form-group">
                <label>Description</label>
                <input
                  type="text"
                  value={debitForm.description}
                  onChange={(e) => setDebitForm({ ...debitForm, description: e.target.value })}
                  placeholder="e.g., Gold chain, Earrings"
                />
              </div>
              <div className="form-group">
                <label>Due Date</label>
                <input
                  type="date"
                  value={debitForm.due_date}
                  onChange={(e) => setDebitForm({ ...debitForm, due_date: e.target.value })}
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={handleCloseAddDebitModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Add Pending Bill</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Debit Payment Modal */}
      {showDebitPaymentModal && selectedDebit && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('debitPayment', setShowDebitPaymentModal, e)}>
          <div className="modal-content" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header debit-header">
              <h3>Record Payment</h3>
              <button onClick={handleCloseDebitPaymentModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="plan-summary-box">
              <div className="summary-row">
                <span>Total Bill</span>
                <span>{formatCurrency(selectedDebit.debit_amount)}</span>
              </div>
              <div className="summary-row">
                <span>Paid</span>
                <span className="text-green">{formatCurrency(selectedDebit.paid_amount || 0)}</span>
              </div>
              <div className="summary-row highlight">
                <span>Remaining</span>
                <span className="text-amber">{formatCurrency(Math.max(0, (selectedDebit.debit_amount || 0) - (selectedDebit.paid_amount || 0)))}</span>
              </div>
            </div>
            <form onSubmit={handleRecordDebitPayment}>
              <div className="form-group">
                <label>Payment Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  value={debitPaymentForm.payment_amount}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_amount: e.target.value })}
                  placeholder="Enter payment amount"
                  min="1"
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Date *</label>
                <input
                  type="date"
                  value={debitPaymentForm.payment_date}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_date: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>Payment Method</label>
                <select
                  value={debitPaymentForm.payment_method}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_method: e.target.value })}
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
                  value={debitPaymentForm.notes}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, notes: e.target.value })}
                  placeholder="Optional notes"
                />
              </div>
              <div className="modal-actions">
                <button type="button" onClick={handleCloseDebitPaymentModal} className="btn-cancel">Cancel</button>
                <button type="submit" className="btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Set Reminder Modal (Debit) */}
      {showDebitReminderModal && selectedDebit && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('debitReminder', setShowDebitReminderModal, e)}>
          <div className="modal-content modal-sm" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-header debit-header">
              <h3>Set Reminder</h3>
              <button onClick={handleCloseDebitReminderModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="modal-description">Set a follow-up date to remind customer about pending bill.</p>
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
              <button type="button" onClick={handleCloseDebitReminderModal} className="btn-cancel">Cancel</button>
              <button type="button" onClick={handleSetDebitReminder} className="btn-primary">Set Reminder</button>
            </div>
          </div>
        </div>
      )}

      {/* Voucher Modal */}
      {showVoucherModal && generatedVoucher && (
        <div className="modal-overlay voucher-modal-overlay" onMouseDown={(e) => handleBackdropClick('voucher', setShowVoucherModal, e)}>
          <div className="modal-content modal-lg" onMouseDown={(e) => e.stopPropagation()}}>
            <div className="modal-header voucher-header">
              <h3>Payment Receipt Generated!</h3>
              <button onClick={handleCloseVoucherModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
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
                Add customer contact number to enable WhatsApp sharing
              </p>
            )}
          </div>
        </div>
      )}

      {/* Confirm Dialog Modal */}
      {showConfirmModal && (
        <div className="modal-overlay" onMouseDown={(e) => handleBackdropClick('confirm', setShowConfirmModal, e)}>
          <div className="modal-content modal-sm confirm-modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className={`modal-header ${confirmConfig.confirmVariant === 'danger' ? 'danger-header' : 'success-header'}`}>
              <h3>
                {confirmConfig.confirmVariant === 'danger' ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <CheckCircle className="w-5 h-5" />
                )}
                {confirmConfig.title}
              </h3>
              <button onClick={handleCloseConfirmModal} className="close-btn">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="confirm-message">
              {confirmConfig.message.split('\n').map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" onClick={handleCloseConfirmModal} className="btn-cancel">Cancel</button>
              <button
                type="button"
                onClick={confirmConfig.onConfirm}
                className={`btn-confirm ${confirmConfig.confirmVariant}`}
              >
                {confirmConfig.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerInstallmentsPage;
