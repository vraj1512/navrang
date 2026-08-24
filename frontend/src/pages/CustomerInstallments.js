import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import {
import AppLayout from '../components/AppLayout';
  get, post, put, del,
  createCustomerDebit, getCustomerDebits, updateCustomerDebit, deleteCustomerDebit,
  recordDebitPayment, updateInstallmentPayment, deleteInstallmentPayment
} from '../utils/api';
import { formatCurrency } from '../utils/numberToWords';
import { generateVoucherImage } from '../utils/voucherGenerator';
import Pagination from '../components/Pagination';
import {
  Search, X, Plus, Edit2, Trash2, Calendar, Bell, DollarSign, CheckCircle,
  AlertCircle, ChevronLeft, MoreVertical, Clock, CreditCard, Banknote,
  Smartphone, Building2, Eye, Download
} from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';

// Avatar gradient pairs based on first letter
const getAvatarGradient = (name) => {
  if (!name) return ['#D4A843', '#B8860B'];
  const ch = name.charAt(0).toUpperCase();
  if (ch >= 'A' && ch <= 'D') return ['#D4A843', '#B8860B'];
  if (ch >= 'E' && ch <= 'H') return ['#6366F1', '#4F46E5'];
  if (ch >= 'I' && ch <= 'L') return ['#059669', '#047857'];
  if (ch >= 'M' && ch <= 'P') return ['#EC4899', '#DB2777'];
  if (ch >= 'Q' && ch <= 'T') return ['#F59E0B', '#D97706'];
  return ['#8B5CF6', '#7C3AED'];
};

const CustomerInstallments = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();
  const { currentFirmId } = useSecondFirm();

  // Main state
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerBalance, setCustomerBalance] = useState(null);
  const [installmentPlans, setInstallmentPlans] = useState([]);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [installmentSchedule, setInstallmentSchedule] = useState([]);
  const [installmentPayments, setInstallmentPayments] = useState([]);
  const [customerDebits, setCustomerDebits] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Pagination and search state
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize] = useState(50);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  // UI state
  const [activeTab, setActiveTab] = useState('installments');
  const [viewMode, setViewMode] = useState('grid');
  const [filterStatus, setFilterStatus] = useState('all');
  const [showCustomerMenu, setShowCustomerMenu] = useState(false);

  // ============ INLINE MODAL STATES ============
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [addCustomerTab, setAddCustomerTab] = useState('pick'); // 'pick' | 'create'
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryResults, setDirectoryResults] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [showEditCustomerModal, setShowEditCustomerModal] = useState(false);
  const [showAddPlanModal, setShowAddPlanModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showDebitModal, setShowDebitModal] = useState(false);
  const [showDebitPaymentModal, setShowDebitPaymentModal] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);

  // Form state
  const [customerForm, setCustomerForm] = useState({
    name: '', contact: '', address: ''
  });

  const [planForm, setPlanForm] = useState({
    customer_id: '', total_amount: '', installment_amount: '',
    frequency: 'monthly', due_day: '', start_date: '',
    custom_interval_days: ''
  });

  const [paymentForm, setPaymentForm] = useState({
    plan_id: '', amount: '', payment_date: new Date().toISOString().split('T')[0],
    payment_type: 'regular', payment_method: 'cash', notes: ''
  });

  const [debitForm, setDebitForm] = useState({
    customer_id: '', total_amount: '', description: '', due_date: ''
  });

  const [debitPaymentForm, setDebitPaymentForm] = useState({
    payment_amount: '', payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash', notes: ''
  });

  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [selectedDebit, setSelectedDebit] = useState(null);
  const [followUpTarget, setFollowUpTarget] = useState(null);
  const [followUpDate, setFollowUpDate] = useState('');
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const [voucherData, setVoucherData] = useState(null);

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  // Access control
  useEffect(() => {
    if (!isAdmin() && !isStaff()) {
      toast.error('Access denied. Admin or Staff privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin, isStaff]);

  // Initial load and pagination
  useEffect(() => {
    fetchCustomers();
  }, [currentPage, searchTerm, showDeleted]);

  // API Functions
  const fetchCustomers = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString(),
        has_pending: 'true',
        ...(searchTerm && { search: searchTerm }),
        ...(showDeleted && { include_deleted: 'true' })
      });

      const response = await get(`/customers?${params.toString()}`);

      if (response.data.customers) {
        setCustomers(response.data.customers);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else if (response.data.items) {
        setCustomers(response.data.items);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else {
        setCustomers(response.data);
      }
    } catch (error) {
      console.error('Error fetching customers:', error);
      toast.error('Failed to load customers');
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setSearchTerm(searchInput);
    setCurrentPage(1);
  };

  const handleClearSearch = () => {
    setSearchInput("");
    setSearchTerm("");
    setCurrentPage(1);
  };

  const searchDirectory = async (q) => {
    setDirectorySearch(q);
    if (!q.trim()) { setDirectoryResults([]); return; }
    try {
      setDirectoryLoading(true);
      const params = new URLSearchParams({ page: '1', page_size: '20', search: q });
      const res = await get(`/customers?${params.toString()}`);
      const list = res.data.customers || res.data.items || res.data || [];
      setDirectoryResults(list);
    } catch {
      setDirectoryResults([]);
    } finally {
      setDirectoryLoading(false);
    }
  };

  const handlePickExistingCustomer = async (customer) => {
    setShowAddCustomerModal(false);
    setDirectorySearch('');
    setDirectoryResults([]);
    await handleCustomerSelect(customer);
  };

  const fetchCustomerData = async (customerId) => {
    try {
      const [plansResponse, balanceResponse] = await Promise.all([
        get(`/customers/${customerId}/installment-plans`),
        get(`/customers/${customerId}/balance`)
      ]);
      setInstallmentPlans(plansResponse.data);
      setCustomerBalance(balanceResponse.data);
    } catch (error) {
      console.error('Error fetching customer data:', error);
      toast.error('Failed to load customer data');
    }
  };

  const fetchCustomerDebits = async (customerId) => {
    if (!customerId) return [];

    try {
      const response = await getCustomerDebits({ customer_id: customerId });
      let debitsArray = [];

      if (response.data && Array.isArray(response.data.items)) {
        debitsArray = response.data.items;
      } else if (Array.isArray(response.data)) {
        debitsArray = response.data;
      } else if (response.data && Array.isArray(response.data.data)) {
        debitsArray = response.data.data;
      } else {
        debitsArray = [];
      }

      const validDebits = debitsArray.filter(debit => {
        if (!debit.id && !debit._id) return false;
        if (!debit.customer_id) return false;
        return true;
      });

      const normalizedDebits = validDebits.map(debit => ({
        ...debit,
        id: debit.id || debit._id,
      }));

      setCustomerDebits(normalizedDebits);
      return normalizedDebits;
    } catch (error) {
      console.error('Error fetching customer debits:', error);
      setCustomerDebits([]);
      return [];
    }
  };

  const fetchPlanDetails = async (planId) => {
    try {
      const [scheduleResponse, paymentsResponse] = await Promise.all([
        get(`/installment-plans/${planId}/schedule`),
        get(`/installment-plans/${planId}/payments`)
      ]);

      setInstallmentSchedule(scheduleResponse.data);
      setInstallmentPayments(paymentsResponse.data);
    } catch (error) {
      console.error('Error fetching plan details:', error);
      toast.error('Failed to load plan details');
    }
  };

  // Handlers
  const handleCustomerSelect = async (customer) => {
    setSelectedCustomer(customer);
    setPlanForm(prev => ({ ...prev, customer_id: customer.id }));
    setDebitForm(prev => ({ ...prev, customer_id: customer.id }));
    await Promise.all([
      fetchCustomerData(customer.id),
      fetchCustomerDebits(customer.id)
    ]);
    setSelectedPlan(null);
  };

  // Customer Operations
  const handleAddCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name) {
      toast.error('Customer name is required');
      return;
    }

    try {
      const response = await post('/customers', customerForm);
      setCustomerForm({ name: '', contact: '', address: '' });
      setShowAddCustomerModal(false);
      toast.success('Customer added successfully');
      await fetchCustomers();
      // Immediately open the new customer's detail view so a plan can be created
      if (response.data) {
        await handleCustomerSelect(response.data);
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to add customer');
    }
  };

  const handleEditCustomer = (customer) => {
    setEditingCustomer(customer);
    setCustomerForm({
      name: customer.name,
      contact: customer.contact || '',
      address: customer.address || ''
    });
    setShowEditCustomerModal(true);
  };

  const handleUpdateCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name) {
      toast.error('Customer name is required');
      return;
    }

    try {
      await put(`/customers/${editingCustomer.id}`, customerForm);
      toast.success('Customer updated successfully');
      setShowEditCustomerModal(false);
      setEditingCustomer(null);
      setCustomerForm({ name: '', contact: '', address: '' });
      await fetchCustomers();

      if (selectedCustomer?.id === editingCustomer.id) {
        setSelectedCustomer({ ...editingCustomer, ...customerForm });
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update customer');
    }
  };

  const handleDeleteCustomer = (customerId) => {
    const customer = customers.find(c => c.id === customerId);
    const customerName = customer?.name || 'this customer';

    setConfirmDialog({
      open: true,
      title: 'Delete Customer',
      description: `Are you sure you want to delete ${customerName}?`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/customers/${customerId}`);
          toast.success('Customer deleted successfully');

          if (selectedCustomer?.id === customerId) {
            setSelectedCustomer(null);
            setInstallmentPlans([]);
            setCustomerDebits([]);
          }

          await fetchCustomers();
        } catch (error) {
          toast.error(error.response?.data?.detail || 'Failed to delete customer');
        }
      },
    });
  };

  // Installment Plan Operations
  const handleAddPlan = async (e) => {
    e.preventDefault();

    if (!planForm.total_amount || !planForm.installment_amount || !planForm.due_day || !planForm.start_date) {
      toast.error('Please fill all required fields');
      return;
    }
    if (planForm.frequency === 'custom' && !planForm.custom_interval_days) {
      toast.error('Please enter interval days for custom frequency');
      return;
    }

    try {
      const payload = {
        ...planForm,
        total_amount: parseFloat(planForm.total_amount),
        installment_amount: parseFloat(planForm.installment_amount),
        due_day: parseInt(planForm.due_day)
      };
      if (planForm.frequency === 'custom' && planForm.custom_interval_days) {
        payload.custom_interval_days = parseInt(planForm.custom_interval_days);
      } else {
        delete payload.custom_interval_days;
      }
      await post('/installment-plans', payload);

      setPlanForm({
        customer_id: selectedCustomer?.id || '',
        total_amount: '', installment_amount: '', frequency: 'monthly',
        due_day: '', start_date: '', custom_interval_days: ''
      });
      setShowAddPlanModal(false);
      toast.success('Installment plan created successfully');

      if (selectedCustomer) {
        await fetchCustomerData(selectedCustomer.id);
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to create installment plan');
    }
  };

  const handlePlanSelect = async (plan) => {
    setSelectedPlan(plan);
    await fetchPlanDetails(plan.id);
  };

  // Delete Plan
  const handleDeletePlan = (plan) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Installment Plan',
      description: `Delete "${plan.customer_name || 'this'}" plan of ${formatCurrency(plan.total_amount)}? This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/installment-plans/${plan.id}`);
          toast.success('Plan deleted');
          setSelectedPlan(null);
          if (selectedCustomer) await fetchCustomerData(selectedCustomer.id);
        } catch (error) {
          toast.error(error.response?.data?.detail || 'Failed to delete plan');
        }
      }
    });
  };

  // Delete Payment
  const handleDeletePayment = (payment) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Payment',
      description: `Delete payment of ${formatCurrency(payment.amount)} from ${new Date(payment.payment_date).toLocaleDateString('en-IN')}? The plan balance will be recalculated.`,
      confirmLabel: 'Delete',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/installment-payments/${payment.id}`);
          toast.success('Payment deleted');
          if (selectedPlan) await fetchPlanDetails(selectedPlan.id);
          if (selectedCustomer) await fetchCustomerData(selectedCustomer.id);
        } catch (error) {
          toast.error(error.response?.data?.detail || 'Failed to delete payment');
        }
      }
    });
  };

  // Payment Operations
  const handleRecordPayment = async (e) => {
    e.preventDefault();

    if (!paymentForm.amount || !paymentForm.payment_date) {
      toast.error('Please fill all required fields');
      return;
    }

    try {
      const response = await post('/installment-payments', {
        plan_id: paymentForm.plan_id,
        amount: parseFloat(paymentForm.amount),
        payment_date: paymentForm.payment_date,
        payment_type: paymentForm.payment_type || 'regular',
        payment_method: paymentForm.payment_method || 'cash',
        notes: paymentForm.notes || '',
        idempotency_key: `${paymentForm.plan_id}-${paymentForm.amount}-${paymentForm.payment_date}-${Date.now()}`,
      });

      // Save form values BEFORE clearing (needed for voucher)
      const savedAmount = parseFloat(paymentForm.amount);
      const savedDate = paymentForm.payment_date;
      const savedMethod = paymentForm.payment_method || 'cash';
      const savedPlanId = selectedPlan?.id;

      toast.success('Payment recorded successfully!');
      setShowPaymentModal(false);
      setPaymentForm({
        plan_id: '', amount: '', payment_date: new Date().toISOString().split('T')[0],
        payment_type: 'regular', payment_method: 'cash', notes: ''
      });

      // Refresh data — wrapped in try/catch so errors don't show "Failed to record"
      try {
        if (savedPlanId) {
          await fetchPlanDetails(savedPlanId);
        }
        if (selectedCustomer?.id) {
          await fetchCustomerData(selectedCustomer.id);
        }
      } catch (refreshErr) {
        console.error('Refresh error after payment:', refreshErr);
      }

      // Generate voucher — separate try/catch
      try {
        if (savedPlanId) {
          const planResponse = await get(`/installment-plans/${savedPlanId}`);
          const freshPlanData = planResponse.data;

          const voucherInfo = {
            customerName: selectedCustomer?.name || 'Customer',
            amountReceived: savedAmount,
            date: savedDate,
            receiptNo: `NJ${Date.now()}`,
            paymentMethod: savedMethod,
            remainingBalance: freshPlanData.remaining_amount || 0
          };

          const voucherImage = await generateVoucherImage(voucherInfo);
          setGeneratedVoucher(voucherImage);
          setVoucherData(voucherInfo);
          setShowVoucherModal(true);
        }
      } catch (voucherError) {
        console.error('Voucher generation error:', voucherError);
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to record payment');
    }
  };

  const openPaymentModal = (plan) => {
    setSelectedPlan(plan);
    setPaymentForm({
      plan_id: plan.id,
      amount: plan.installment_amount?.toString() || '',
      payment_date: new Date().toISOString().split('T')[0],
      payment_type: 'regular',
      payment_method: 'cash',
      notes: ''
    });
    setShowPaymentModal(true);
  };

  // Debit Operations
  const handleAddDebit = async (e) => {
    e.preventDefault();

    if (!debitForm.total_amount || !debitForm.due_date) {
      toast.error('Please fill all required fields');
      return;
    }

    try {
      const debitResponse = await createCustomerDebit({
        customer_id: selectedCustomer.id,
        debit_amount: parseFloat(debitForm.total_amount),
        description: debitForm.description || 'Jewelry purchase',
        due_date: debitForm.due_date,
      });

      let debitObject = debitResponse.data?.debit || debitResponse.data;

      debitObject = {
        ...debitObject,
        id: debitObject.id || debitObject._id,
        paid_amount: 0,
        remaining_amount: parseFloat(debitForm.total_amount),
        status: 'pending'
      };

      setCustomerDebits(prev => [...prev, debitObject]);

      setDebitForm({
        customer_id: selectedCustomer?.id || '',
        total_amount: '', description: '', due_date: ''
      });
      setShowDebitModal(false);
      toast.success('Pending bill added successfully');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to add pending bill');
    }
  };

  const openDebitPaymentModal = (debit) => {
    setSelectedDebit(debit);
    setDebitPaymentForm({
      payment_amount: '',
      payment_date: new Date().toISOString().split('T')[0],
      payment_method: 'cash',
      notes: ''
    });
    setShowDebitPaymentModal(true);
  };

  const handleRecordDebitPayment = async (e) => {
    e.preventDefault();

    if (!debitPaymentForm.payment_amount) {
      toast.error('Payment amount is required');
      return;
    }

    try {
      await recordDebitPayment(selectedDebit.id, {
        payment_amount: parseFloat(debitPaymentForm.payment_amount),
        payment_date: debitPaymentForm.payment_date,
        payment_method: debitPaymentForm.payment_method || 'cash',
        notes: debitPaymentForm.notes || ''
      });

      toast.success('Payment recorded successfully');
      setShowDebitPaymentModal(false);

      await fetchCustomerDebits(selectedCustomer.id);
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to record payment');
    }
  };

  const handleDeleteDebit = (debitId) => {
    const debit = customerDebits.find(d => d.id === debitId);
    const debitDescription = debit?.description || 'Pending Bill';

    setConfirmDialog({
      open: true,
      title: 'Delete Pending Bill',
      description: `Are you sure you want to delete "${debitDescription}"?`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await deleteCustomerDebit(debitId);
          setCustomerDebits(prev => prev.filter(d => d.id !== debitId));
          toast.success('Pending bill deleted successfully');
        } catch (error) {
          toast.error(error.response?.data?.detail || 'Failed to delete pending bill');
        }
      },
    });
  };

  // Reminder Operations
  const openReminderModal = (type, item) => {
    setFollowUpTarget({ type, data: item });
    setFollowUpDate('');
    setShowReminderModal(true);
  };

  const handleSaveReminder = async () => {
    if (!followUpDate) {
      toast.error('Please select a follow-up date');
      return;
    }

    try {
      const endpoint = followUpTarget.type === 'debit'
        ? `/customer-debits/${followUpTarget.data.id}`
        : `/installment-plans/${followUpTarget.data.id}`;

      await put(endpoint, { follow_up_date: followUpDate });
      toast.success(`Reminder set for ${new Date(followUpDate).toLocaleDateString('en-IN')}`);

      setShowReminderModal(false);

      if (followUpTarget.type === 'debit') {
        await fetchCustomerDebits(selectedCustomer.id);
      } else {
        await fetchCustomerData(selectedCustomer.id);
      }
    } catch (error) {
      toast.error('Failed to set reminder');
    }
  };

  // Voucher Operations
  const downloadVoucher = () => {
    if (!generatedVoucher) return;

    const link = document.createElement('a');
    link.href = generatedVoucher;
    link.download = `payment-voucher-${Date.now()}.png`;
    link.click();
    toast.success('Voucher downloaded!');
  };

  // Utility functions
  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN');
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'paid': return 'bg-green-100 text-green-800';
      case 'partial': return 'bg-yellow-100 text-yellow-800';
      case 'overdue': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const calculateProgress = (paid, total) => {
    if (!total || total <= 0) return 0;
    if (!paid || paid <= 0) return 0;
    return Math.min((paid / total) * 100, 100);
  };

  // Compute summary stats for customer list
  const computeCustomerStats = () => {
    let totalDue = 0;
    let overdueCount = 0;
    let activePlans = 0;
    // These are rough estimates from customer list - real data comes from detail view
    return { totalDue, overdueCount, activePlans };
  };

  // Determine debit status
  const getDebitStatus = (debit) => {
    const remaining = debit.remaining_amount !== undefined ? debit.remaining_amount : debit.debit_amount;
    if (remaining <= 0 || debit.status === 'cleared' || debit.status === 'paid') return 'cleared';
    if (debit.due_date && new Date(debit.due_date) < new Date()) return 'overdue';
    return 'pending';
  };

  // Plan computed info
  const getPlanFrequencyLabel = (plan) => {
    const freqMap = { monthly: 'Monthly', weekly: 'Weekly', yearly: 'Yearly', custom: `Every ${plan.custom_interval_days || 30}d` };
    const freq = freqMap[plan.frequency] || 'Monthly';
    return `${freq} . ${formatCurrency(plan.installment_amount, false)} . Due ${plan.due_day || '--'}th`;
  };

  // Compute plan info for create plan modal
  const computePlanInfo = () => {
    if (!planForm.total_amount || !planForm.installment_amount) return null;
    const total = parseFloat(planForm.total_amount);
    const inst = parseFloat(planForm.installment_amount);
    if (!total || !inst || inst <= 0) return null;
    const numInstallments = Math.ceil(total / inst);
    const startDate = planForm.start_date ? new Date(planForm.start_date) : new Date();
    const endDate = new Date(startDate);
    if (planForm.frequency === 'monthly') {
      endDate.setMonth(endDate.getMonth() + numInstallments);
    } else if (planForm.frequency === 'weekly') {
      endDate.setDate(endDate.getDate() + numInstallments * 7);
    } else if (planForm.frequency === 'custom' && planForm.custom_interval_days) {
      endDate.setDate(endDate.getDate() + numInstallments * parseInt(planForm.custom_interval_days));
    } else if (planForm.frequency === 'yearly') {
      endDate.setFullYear(endDate.getFullYear() + numInstallments);
    } else {
      endDate.setMonth(endDate.getMonth() + numInstallments);
    }
    return {
      numInstallments,
      endDate: endDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    };
  };

  // ============================================================
  //  LOADING STATE
  // ============================================================
  if (isLoading) {
    return (
      <AppLayout>
      <div className="min-h-screen bg-[#F8F6F2] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 rounded-full border-4 border-[#E5E1DB] border-t-[#D4A843] animate-spin mx-auto" />
          <p className="mt-4 text-[#6B7280] font-medium text-sm">Loading customer data...</p>
        </div>
      </div>
          </AppLayout>
    );
  }

  // ============================================================
  //  COMPUTED VALUES (needed by screens below)
  // ============================================================
  const progress = selectedPlan ? calculateProgress(selectedPlan.paid_amount, selectedPlan.total_amount) : 0;
  const circumference = 2 * Math.PI * 56;
  const strokeDashoffset = circumference - (progress / 100) * circumference;
  const paidCount = installmentPayments.length;
  const totalInstallments = selectedPlan?.total_amount && selectedPlan?.installment_amount
    ? Math.ceil(selectedPlan.total_amount / selectedPlan.installment_amount)
    : 0;

  // Customer detail computed values
  const totalDue = customerBalance?.total_balance || 0;
  const totalPaid = installmentPlans.reduce((sum, p) => sum + (p.paid_amount || 0), 0);
  const udharDue = customerDebits.reduce((sum, d) => {
    const rem = d.remaining_amount !== undefined ? d.remaining_amount : d.debit_amount;
    return sum + (rem || 0);
  }, 0);
  const udharCleared = customerDebits.reduce((sum, d) => sum + (d.paid_amount || 0), 0);

  // Filter customers by status
  const filteredCustomers = filterStatus === 'all' ? customers : customers.filter(c => {
    if (filterStatus === 'cleared') return c.balance === 0 || c.total_outstanding === 0;
    if (filterStatus === 'overdue') return c.has_overdue || c.overdue_count > 0;
    if (filterStatus === 'active') return (c.active_plans_count || 0) > 0 || (c.balance && c.balance > 0);
    return true;
  });

  // ============================================================
  //  SINGLE RETURN — all screens + modals
  // ============================================================
  return (
    <div className="min-h-screen bg-[#F8F6F2]">

      {/* ============ SCREEN 3: PLAN DETAIL ============ */}
      {selectedCustomer && selectedPlan ? (
        <div className="pb-24">
          {/* Header */}
          <div className="bg-white border-b border-[#E5E1DB] px-4 py-3">
            <div className="flex items-center justify-between max-w-lg mx-auto">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setSelectedPlan(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5 text-[#1A1A1A]" />
                </button>
                <div>
                  <h1 className="text-[17px] font-bold text-[#1A1A1A] leading-tight">
                    {selectedPlan.description || 'Installment Plan'}
                  </h1>
                  <p className="text-[13px] text-[#6B7280]">{selectedCustomer.name}</p>
                </div>
              </div>
              <button
                onClick={() => openReminderModal('plan', selectedPlan)}
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
              >
                <Bell className="w-5 h-5 text-[#6B7280]" />
              </button>
            </div>
          </div>

          <div className="max-w-lg mx-auto px-4 py-5 space-y-5 pb-28">
            {/* Ring Chart */}
            <div className="flex justify-center">
              <div className="relative w-[140px] h-[140px]">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 128 128">
                  <circle cx="64" cy="64" r="56" fill="none" stroke="#E5E1DB" strokeWidth="8" />
                  <circle
                    cx="64" cy="64" r="56" fill="none"
                    stroke={progress >= 100 ? '#059669' : '#D4A843'}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    className="transition-all duration-700"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold text-[#1A1A1A]">{Math.round(progress)}%</span>
                  <span className="text-xs text-[#6B7280]">complete</span>
                </div>
              </div>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-[#F8F6F2] rounded-xl p-3 text-center">
                <p className="text-[15px] font-bold text-[#1A1A1A]">
                  {formatCurrency(selectedPlan.installment_amount, false)}
                </p>
                <p className="text-[11px] text-[#6B7280] mt-0.5">Per {selectedPlan.frequency === 'weekly' ? 'Week' : 'Month'}</p>
              </div>
              <div className="bg-[#F8F6F2] rounded-xl p-3 text-center">
                <p className="text-[15px] font-bold text-[#D4A843]">
                  {paidCount}/{totalInstallments}
                </p>
                <p className="text-[11px] text-[#6B7280] mt-0.5">Installments</p>
              </div>
              <div className="bg-[#F8F6F2] rounded-xl p-3 text-center">
                <p className="text-[15px] font-bold text-[#DC2626]">
                  {formatCurrency(selectedPlan.remaining_amount || 0, false)}
                </p>
                <p className="text-[11px] text-[#6B7280] mt-0.5">Remaining</p>
              </div>
            </div>

            {/* Payment History */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[15px] font-semibold text-[#1A1A1A]">Payment History</h3>
                <span className="text-[13px] text-[#6B7280]">{installmentPayments.length} payments</span>
              </div>

              <div className="space-y-2">
                {installmentPayments.length === 0 && installmentSchedule.length === 0 && (
                  <div className="text-center py-8">
                    <p className="text-[#9CA3AF] text-sm">No payments recorded yet</p>
                  </div>
                )}

                {/* Paid payments */}
                {installmentPayments.map((payment) => (
                  <div key={payment.id} className="bg-white rounded-xl border border-[#E5E1DB] p-3.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#D1FAE5] flex items-center justify-center flex-shrink-0">
                      <CheckCircle className="w-4.5 h-4.5 text-[#059669]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold text-[#1A1A1A]">
                        {formatCurrency(payment.amount, false)} — {(payment.payment_method || 'Cash').charAt(0).toUpperCase() + (payment.payment_method || 'cash').slice(1)}
                      </p>
                      <p className="text-[12px] text-[#9CA3AF]">{formatDate(payment.payment_date)}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#D1FAE5] text-[#059669]">
                      Paid
                    </span>
                    <button
                      onClick={() => handleDeletePayment(payment)}
                      className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[#FEE2E2] transition-colors flex-shrink-0"
                      title="Delete payment"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                    </button>
                  </div>
                ))}

                {/* Due schedule entries */}
                {installmentSchedule
                  .filter(s => s.status !== 'paid')
                  .slice(0, 3)
                  .map((entry, idx) => (
                  <div key={`schedule-${idx}`} className="bg-[#FEF2F2] rounded-xl border border-[#FECACA] p-3.5 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#FEE2E2] flex items-center justify-center flex-shrink-0">
                      <Clock className="w-4.5 h-4.5 text-[#DC2626]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold text-[#DC2626]">
                        {formatCurrency(entry.amount || selectedPlan.installment_amount, false)} — Due
                      </p>
                      <p className="text-[12px] text-[#DC2626]/60">{formatDate(entry.due_date)}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#FEE2E2] text-[#DC2626]">
                      Due
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* FAB - Record Payment */}
          <div className="fixed bottom-0 left-0 right-0 p-4 pb-6 bg-gradient-to-t from-[#F8F6F2] via-[#F8F6F2] to-transparent pt-8 z-50">
            <div className="max-w-lg mx-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openPaymentModal(selectedPlan);
                }}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
              >
                ₹ Record Payment
              </button>
            </div>
          </div>
        </div>

      ) : selectedCustomer ? (
        /* ============ SCREEN 2: CUSTOMER DETAIL ============ */
        <div>
          {/* Header */}
          <div className="bg-white border-b border-[#E5E1DB] px-4 py-3">
            <div className="flex items-center justify-between max-w-lg mx-auto">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    setSelectedCustomer(null);
                    setInstallmentPlans([]);
                    setCustomerDebits([]);
                    setSelectedPlan(null);
                    setActiveTab('installments');
                  }}
                  className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5 text-[#1A1A1A]" />
                </button>
                <div>
                  <h1 className="text-[17px] font-bold text-[#1A1A1A] leading-tight">{selectedCustomer.name}</h1>
                  <p className="text-[13px] text-[#6B7280]">{selectedCustomer.contact || 'No contact'}</p>
                </div>
              </div>
              <div className="relative">
                <button
                  onClick={() => setShowCustomerMenu(!showCustomerMenu)}
                  className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
                >
                  <MoreVertical className="w-5 h-5 text-[#6B7280]" />
                </button>
                {showCustomerMenu && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowCustomerMenu(false)} />
                    <div className="absolute right-0 top-10 bg-white rounded-xl shadow-xl border border-[#E5E1DB] z-50 min-w-[160px] py-1 animate-slide-up">
                      <button onClick={() => { handleEditCustomer(selectedCustomer); setShowCustomerMenu(false); }} className="w-full px-4 py-2.5 text-left text-[14px] text-[#1A1A1A] hover:bg-[#F8F6F2] flex items-center gap-2">
                        <Edit2 className="w-4 h-4 text-[#6B7280]" /> Edit Customer
                      </button>
                      <button onClick={() => { handleDeleteCustomer(selectedCustomer.id); setShowCustomerMenu(false); }} className="w-full px-4 py-2.5 text-left text-[14px] text-[#DC2626] hover:bg-[#FEF2F2] flex items-center gap-2">
                        <Trash2 className="w-4 h-4" /> Delete Customer
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="max-w-lg mx-auto px-4 py-5 space-y-5">
            {/* Summary Cards */}
            {activeTab === 'installments' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-gradient-to-br from-[#FEF3C7] to-[#FDE68A] p-4">
                  <p className="text-[11px] font-medium text-[#92400E]/70 uppercase tracking-wide">Total Due</p>
                  <p className="text-xl font-bold text-[#92400E] mt-1">{formatCurrency(totalDue, false)}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-[#D1FAE5] to-[#A7F3D0] p-4">
                  <p className="text-[11px] font-medium text-[#065F46]/70 uppercase tracking-wide">Paid</p>
                  <p className="text-xl font-bold text-[#065F46] mt-1">{formatCurrency(totalPaid, false)}</p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-gradient-to-br from-[#FEE2E2] to-[#FECACA] p-4">
                  <p className="text-[11px] font-medium text-[#991B1B]/70 uppercase tracking-wide">Udhar Due</p>
                  <p className="text-xl font-bold text-[#991B1B] mt-1">{formatCurrency(udharDue, false)}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-[#D1FAE5] to-[#A7F3D0] p-4">
                  <p className="text-[11px] font-medium text-[#065F46]/70 uppercase tracking-wide">Cleared</p>
                  <p className="text-xl font-bold text-[#065F46] mt-1">{formatCurrency(udharCleared, false)}</p>
                </div>
              </div>
            )}

            {/* Tab Bar */}
            <div className="flex border-b border-[#E5E1DB]">
              <button
                onClick={() => setActiveTab('installments')}
                className={`flex-1 pb-3 text-[14px] font-semibold text-center relative transition-colors ${
                  activeTab === 'installments' ? 'text-[#D4A843]' : 'text-[#9CA3AF]'
                }`}
              >
                Installments
                {activeTab === 'installments' && (
                  <div className="absolute bottom-0 left-4 right-4 h-[3px] rounded-full bg-[#D4A843]" />
                )}
              </button>
              <button
                onClick={() => setActiveTab('debits')}
                className={`flex-1 pb-3 text-[14px] font-semibold text-center relative transition-colors ${
                  activeTab === 'debits' ? 'text-[#DC2626]' : 'text-[#9CA3AF]'
                }`}
              >
                Udhar (Bills)
                {activeTab === 'debits' && (
                  <div className="absolute bottom-0 left-4 right-4 h-[3px] rounded-full bg-[#DC2626]" />
                )}
              </button>
            </div>

            {/* ===== INSTALLMENTS TAB ===== */}
            {activeTab === 'installments' && (
              <div className="space-y-4">
                {/* Section header */}
                <div className="flex items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-[#1A1A1A]">Plans</h3>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FEF3C7] text-[#D97706]">
                    {installmentPlans.length} plan{installmentPlans.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {installmentPlans.length === 0 ? (
                  <div className="text-center py-10">
                    <div className="w-14 h-14 rounded-full bg-[#F8F6F2] flex items-center justify-center mx-auto mb-3">
                      <DollarSign className="w-6 h-6 text-[#9CA3AF]" />
                    </div>
                    <p className="text-[#6B7280] text-sm">No installment plans yet</p>
                    <p className="text-[#9CA3AF] text-xs mt-1">Create one to get started</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {installmentPlans.map((plan) => {
                      const planProgress = calculateProgress(plan.paid_amount, plan.total_amount);
                      const isCompleted = plan.status === 'completed' || planProgress >= 100;
                      const isActive = plan.status === 'active' || (!isCompleted && plan.status !== 'overdue');

                      return (
                        <div
                          key={plan.id}
                          className="rounded-2xl border border-[#E5E1DB] bg-white p-4 space-y-3"
                        >
                          {/* Plan header */}
                          <div className="flex items-start justify-between">
                            <div className="flex-1 min-w-0">
                              <p className="text-[14px] font-semibold text-[#1A1A1A]">
                                {plan.description || 'Installment Plan'}
                              </p>
                              <p className="text-[12px] text-[#9CA3AF] mt-0.5">
                                {getPlanFrequencyLabel(plan)}
                              </p>
                            </div>
                            <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex-shrink-0 ml-2 ${
                              isCompleted
                                ? 'bg-[#D1FAE5] text-[#059669]'
                                : plan.status === 'overdue'
                                  ? 'bg-[#FEE2E2] text-[#DC2626]'
                                  : 'bg-[#FEF3C7] text-[#D97706]'
                            }`}>
                              {isCompleted ? 'Completed' : plan.status === 'overdue' ? 'Overdue' : 'Active'}
                            </span>
                          </div>

                          {/* Progress */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <p className="text-[13px]">
                                <span className={`font-semibold ${isCompleted ? 'text-[#059669]' : 'text-[#059669]'}`}>
                                  {formatCurrency(plan.paid_amount || 0, false)} paid
                                </span>
                                <span className="text-[#9CA3AF]"> of {formatCurrency(plan.total_amount, false)}</span>
                              </p>
                              <span className="text-[12px] font-medium text-[#6B7280]">{Math.round(planProgress)}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-[#E5E1DB]">
                              <div
                                className={`h-2 rounded-full transition-all duration-500 ${
                                  isCompleted ? 'bg-[#059669]' : 'bg-gradient-to-r from-[#D4A843] to-[#B8860B]'
                                }`}
                                style={{ width: `${planProgress}%` }}
                              />
                            </div>
                          </div>

                          {/* Buttons */}
                          <div className="flex gap-2 pt-1">
                            {!isCompleted && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPaymentModal(plan);
                                }}
                                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white text-[13px] font-semibold active:scale-[0.98] transition-transform"
                              >
                                Record Payment
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlanSelect(plan);
                              }}
                              className="flex-1 py-2.5 rounded-xl border border-[#E5E1DB] text-[#1A1A1A] text-[13px] font-semibold hover:bg-[#F8F6F2] transition-colors"
                            >
                              View Details
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeletePlan(plan); }}
                              className="w-10 py-2.5 rounded-xl border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2] transition-colors flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Create New Plan */}
                <button
                  onClick={() => setShowAddPlanModal(true)}
                  className="w-full py-3.5 rounded-2xl border-2 border-dashed border-[#D4A843]/40 text-[#D4A843] text-[14px] font-semibold hover:bg-[#FFF8ED] transition-colors"
                >
                  + Create New Plan
                </button>
              </div>
            )}

            {/* ===== UDHAR (DEBITS) TAB ===== */}
            {activeTab === 'debits' && (
              <div className="space-y-4">
                {customerDebits.length === 0 ? (
                  <div className="text-center py-10">
                    <div className="w-14 h-14 rounded-full bg-[#F8F6F2] flex items-center justify-center mx-auto mb-3">
                      <AlertCircle className="w-6 h-6 text-[#9CA3AF]" />
                    </div>
                    <p className="text-[#6B7280] text-sm">No pending bills</p>
                    <p className="text-[#9CA3AF] text-xs mt-1">Add a bill to track udhar</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {customerDebits.map((debit) => {
                      const status = getDebitStatus(debit);
                      const remaining = debit.remaining_amount !== undefined ? debit.remaining_amount : debit.debit_amount;
                      const isOverdue = status === 'overdue';
                      const isCleared = status === 'cleared';

                      return (
                        <div
                          key={debit.id}
                          className={`rounded-2xl border bg-white p-4 space-y-3 ${
                            isOverdue ? 'border-[#FECACA]' : isCleared ? 'border-[#A7F3D0]' : 'border-[#E5E1DB]'
                          }`}
                        >
                          {/* Header */}
                          <div className="flex items-start justify-between">
                            <div className="flex-1 min-w-0">
                              <p className="text-[14px] font-semibold text-[#1A1A1A]">
                                {debit.description || 'Pending Bill'}
                              </p>
                              <p className={`text-[12px] mt-0.5 ${isOverdue ? 'text-[#DC2626]' : 'text-[#9CA3AF]'}`}>
                                Due: {formatDate(debit.due_date)}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                              <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                                isCleared
                                  ? 'bg-[#D1FAE5] text-[#059669]'
                                  : isOverdue
                                    ? 'bg-[#FEE2E2] text-[#DC2626]'
                                    : 'bg-[#FEF3C7] text-[#D97706]'
                              }`}>
                                {isCleared ? 'Cleared' : isOverdue ? 'Overdue' : 'Pending'}
                              </span>
                              {!isCleared && (
                                <button
                                  onClick={() => handleDeleteDebit(debit.id)}
                                  className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-[#FEE2E2] transition-colors"