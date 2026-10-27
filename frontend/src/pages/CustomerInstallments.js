import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSecondFirm } from '../contexts/SecondFirmContext';
import { toast } from 'sonner';
import {
  get, getApiErrorMessage, post, put, del,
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
  // Edit-plan modal (total amount + schedule fields)
  const [showEditPlanModal, setShowEditPlanModal] = useState(false);
  const [editPlanForm, setEditPlanForm] = useState({ total_amount: '', installment_amount: '', frequency: 'monthly', due_day: '', start_date: '' });
  const [editPlanSaving, setEditPlanSaving] = useState(false);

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
      toast.error(getApiErrorMessage(error, 'Failed to add customer'));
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
      toast.error(getApiErrorMessage(error, 'Failed to update customer'));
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
          toast.error(getApiErrorMessage(error, 'Failed to delete customer'));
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
      toast.error(getApiErrorMessage(error, 'Failed to create installment plan'));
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
          toast.error(getApiErrorMessage(error, 'Failed to delete plan'));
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
          toast.error(getApiErrorMessage(error, 'Failed to delete payment'));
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
      toast.error(getApiErrorMessage(error, 'Failed to record payment'));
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
      toast.error(getApiErrorMessage(error, 'Failed to add pending bill'));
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
      toast.error(getApiErrorMessage(error, 'Failed to record payment'));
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
          toast.error(getApiErrorMessage(error, 'Failed to delete pending bill'));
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

  // Edit plan: open modal prefilled from the plan
  const openEditPlanModal = (plan) => {
    setEditPlanForm({
      total_amount: String(plan.total_amount ?? ''),
      installment_amount: String(plan.installment_amount ?? ''),
      frequency: plan.frequency || 'monthly',
      due_day: String(plan.due_day ?? ''),
      start_date: (plan.start_date || '').slice(0, 10),
    });
    setShowEditPlanModal(true);
  };

  const handleSavePlanEdit = async () => {
    if (!selectedPlan || editPlanSaving) return;
    const total = parseFloat(editPlanForm.total_amount);
    const perInst = parseFloat(editPlanForm.installment_amount);
    if (!total || total <= 0) { toast.error('Total amount must be > 0'); return; }
    if (!perInst || perInst <= 0) { toast.error('Installment amount must be > 0'); return; }
    const paid = parseFloat(selectedPlan.paid_amount || 0);
    if (total < paid) { toast.error(`Total cannot be less than already paid (₹${paid.toLocaleString('en-IN')})`); return; }

    setEditPlanSaving(true);
    try {
      await put(`/installment-plans/${selectedPlan.id}`, {
        total_amount: total,
        installment_amount: perInst,
        frequency: editPlanForm.frequency,
        due_day: parseInt(editPlanForm.due_day, 10) || undefined,
        start_date: editPlanForm.start_date || undefined,
      });
      toast.success('Plan updated — future installments rescheduled');
      setShowEditPlanModal(false);
      await fetchPlanDetails(selectedPlan.id);
      if (selectedCustomer) {
        await fetchCustomerData(selectedCustomer.id);
        // refresh the plan summary object (total/paid fields) in place
        const res = await get(`/installment-plans/${selectedPlan.id}`);
        setSelectedPlan(res.data || res);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to update plan'));
    } finally {
      setEditPlanSaving(false);
    }
  };

  const handleSaveReminder = async () => {
    if (!followUpDate) {
      toast.error('Please select a follow-up date');
      return;
    }

    try {
      if (followUpTarget.type === 'debit') {
        await put(`/customer-debits/${followUpTarget.data.id}`, { follow_up_date: followUpDate });
        toast.success(`Reminder set for ${new Date(followUpDate).toLocaleDateString('en-IN')}`);
        setShowReminderModal(false);
        await fetchCustomerDebits(selectedCustomer.id);
      } else {
        // Plans have no follow_up_date field — create a REAL payment reminder
        // the scheduler/notifications system understands instead of a silent
        // no-op PUT.
        await post('/payment-reminders', {
          customer_id: followUpTarget.data.customer_id || selectedCustomer.id,
          installment_plan_id: followUpTarget.data.id,
          due_date: followUpDate,
          amount: parseFloat(followUpTarget.data.installment_amount) || 0,
          reminder_type: 'custom',
          firm_id: currentFirmId,
        });
        toast.success(`Reminder created for ${new Date(followUpDate).toLocaleDateString('en-IN')}`);
        setShowReminderModal(false);
      }
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to set reminder'));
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
      <div className="min-h-screen bg-[#F8F6F2] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 rounded-full border-4 border-[#E5E1DB] border-t-[#D4A843] animate-spin mx-auto" />
          <p className="mt-4 text-[#6B7280] font-medium text-sm">Loading customer data...</p>
        </div>
      </div>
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
                onClick={() => openEditPlanModal(selectedPlan)}
                className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
                title="Edit plan amount / schedule"
              >
                <Edit2 className="w-5 h-5 text-[#6B7280]" />
              </button>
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
                    <div className="absolute right-0 top-10 bg-white rounded-xl shadow-xl border border-[#E5E1DB] z-50 min-w-[160px] py-1 animate-sheet-slide-up">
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
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Amount row */}
                          <div className="grid grid-cols-3 gap-2">
                            <div className="rounded-lg bg-[#FFF1F1] p-2 text-center">
                              <p className="text-[10px] text-[#DC2626]/60 uppercase">Total</p>
                              <p className="text-[13px] font-bold text-[#DC2626]">
                                {formatCurrency(debit.debit_amount, false)}
                              </p>
                            </div>
                            <div className="rounded-lg bg-[#F0FDF4] p-2 text-center">
                              <p className="text-[10px] text-[#059669]/60 uppercase">Paid</p>
                              <p className="text-[13px] font-bold text-[#059669]">
                                {formatCurrency(debit.paid_amount || 0, false)}
                              </p>
                            </div>
                            <div className="rounded-lg bg-[#FFF1F1] p-2 text-center">
                              <p className="text-[10px] text-[#DC2626]/60 uppercase">Remaining</p>
                              <p className="text-[13px] font-bold text-[#DC2626]">
                                {formatCurrency(remaining, false)}
                              </p>
                            </div>
                          </div>

                          {/* Action buttons */}
                          {!isCleared && (
                            <div className="flex gap-2">
                              <button
                                onClick={() => openDebitPaymentModal(debit)}
                                className={`flex-1 py-2.5 rounded-xl text-white text-[13px] font-semibold active:scale-[0.98] transition-transform ${
                                  isOverdue
                                    ? 'bg-[#DC2626]'
                                    : 'bg-gradient-to-r from-[#D4A843] to-[#B8860B]'
                                }`}
                              >
                                Record Payment
                              </button>
                              <button
                                onClick={() => openReminderModal('debit', debit)}
                                className="w-11 h-11 flex items-center justify-center rounded-xl border border-[#E5E1DB] hover:bg-[#F8F6F2] transition-colors"
                              >
                                <Bell className="w-4 h-4 text-[#6B7280]" />
                              </button>
                            </div>
                          )}

                          {isCleared && (
                            <div className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#F0FDF4]">
                              <CheckCircle className="w-4 h-4 text-[#059669]" />
                              <span className="text-[13px] font-medium text-[#059669]">Fully Cleared</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add New Bill */}
                <button
                  onClick={() => setShowDebitModal(true)}
                  className="w-full py-3.5 rounded-2xl border-2 border-dashed border-[#DC2626]/30 text-[#DC2626] text-[14px] font-semibold hover:bg-[#FFF1F1] transition-colors"
                >
                  + Add New Bill (Udhar)
                </button>
              </div>
            )}
          </div>
        </div>

      ) : (
        /* ============ SCREEN 1: CUSTOMER LIST ============ */
        <div>
          {/* Header */}
          <div className="bg-white border-b border-[#E5E1DB] px-4 py-3">
            <div className="flex items-center justify-between max-w-lg mx-auto">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => navigate('/dashboard')}
                  className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[#F8F6F2] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5 text-[#1A1A1A]" />
                </button>
                <div>
                  <h1 className="text-[17px] font-bold text-[#1A1A1A] leading-tight">Installments & Udhar</h1>
                  <p className="text-[13px] text-[#6B7280]">{totalItems} customers</p>
                </div>
              </div>
              <button
                onClick={() => { setAddCustomerTab('pick'); setDirectorySearch(''); setDirectoryResults([]); setShowAddCustomerModal(true); }}
                className="w-10 h-10 rounded-full bg-gradient-to-br from-[#D4A843] to-[#B8860B] flex items-center justify-center shadow-md shadow-[#D4A843]/20"
              >
                <Plus className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>

          <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
            {/* Search Bar */}
            <form onSubmit={handleSearch}>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-[#9CA3AF]" />
                <input
                  type="text"
                  placeholder="Search customers..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full pl-11 pr-10 py-3 rounded-xl bg-white border border-[#E5E1DB] text-[14px] text-[#1A1A1A] placeholder-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843] transition-all"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#E5E1DB] flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5 text-[#6B7280]" />
                  </button>
                )}
              </div>
            </form>

            {/* Filter Chips */}
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
              {[
                { key: 'all', label: 'All' },
                { key: 'overdue', label: 'Overdue' },
                { key: 'active', label: 'Active' },
                { key: 'cleared', label: 'Cleared' },
              ].map((filter) => (
                <button
                  key={filter.key}
                  onClick={() => setFilterStatus(filter.key)}
                  className={`px-4 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-all ${
                    filterStatus === filter.key
                      ? 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white shadow-sm'
                      : 'bg-white border border-[#E5E1DB] text-[#6B7280] hover:border-[#D4A843]/40'
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            {/* Customer List */}
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-8 h-8 rounded-full border-3 border-[#E5E1DB] border-t-[#D4A843] animate-spin" />
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center mx-auto mb-3 border border-[#E5E1DB]">
                  <Search className="w-7 h-7 text-[#9CA3AF]" />
                </div>
                <p className="text-[#6B7280] font-medium text-[15px]">No customers found</p>
                <p className="text-[#9CA3AF] text-[13px] mt-1">Try a different search or add a new customer</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredCustomers.map((customer) => {
                  const [gradFrom, gradTo] = getAvatarGradient(customer.name);
                  const initial = customer.name?.charAt(0)?.toUpperCase() || '?';

                  return (
                    <button
                      key={customer.id}
                      onClick={() => handleCustomerSelect(customer)}
                      className="w-full rounded-[14px] border border-[#E5E1DB] bg-white p-4 flex items-center gap-3.5 text-left hover:border-[#D4A843]/40 active:scale-[0.99] transition-all"
                    >
                      {/* Avatar */}
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0"
                        style={{ background: `linear-gradient(135deg, ${gradFrom}, ${gradTo})` }}
                      >
                        <span className="text-white text-[17px] font-bold">{initial}</span>
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] font-semibold text-[#1A1A1A] truncate">{customer.name}</p>
                        <p className="text-[12px] text-[#9CA3AF] truncate">
                          {customer.contact || customer.address || 'No details'}
                        </p>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditCustomer(customer);
                          }}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#F8F6F2] transition-colors"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-[#9CA3AF]" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomer(customer.id);
                          }}
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FEE2E2] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#DC2626]/60" />
                        </button>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex justify-center pt-2 pb-4">
                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============ BOTTOM SHEET MODALS (always rendered) ============ */}

      {/* Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => { setShowAddCustomerModal(false); setDirectorySearch(''); setDirectoryResults([]); }} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pt-2 pb-3">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Add Customer</h3>
              {/* Tabs */}
              <div className="flex gap-1 mt-3 bg-[#F8F6F2] rounded-xl p-1">
                <button
                  onClick={() => setAddCustomerTab('pick')}
                  className={`flex-1 py-2 rounded-lg text-[13px] font-semibold transition-all ${addCustomerTab === 'pick' ? 'bg-white text-[#D4A843] shadow-sm' : 'text-[#6B7280]'}`}
                >
                  Pick from Directory
                </button>
                <button
                  onClick={() => setAddCustomerTab('create')}
                  className={`flex-1 py-2 rounded-lg text-[13px] font-semibold transition-all ${addCustomerTab === 'create' ? 'bg-white text-[#D4A843] shadow-sm' : 'text-[#6B7280]'}`}
                >
                  Create New
                </button>
              </div>
            </div>

            {/* TAB: Pick Existing */}
            {addCustomerTab === 'pick' && (
              <div className="px-5 pb-8 space-y-3">
                <div className="relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9CA3AF]" />
                  <input
                    type="text"
                    autoFocus
                    value={directorySearch}
                    onChange={(e) => searchDirectory(e.target.value)}
                    placeholder="Search customer name or phone..."
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  />
                </div>
                {directoryLoading && (
                  <div className="flex justify-center py-6">
                    <div className="w-6 h-6 rounded-full border-2 border-[#E5E1DB] border-t-[#D4A843] animate-spin" />
                  </div>
                )}
                {!directoryLoading && directorySearch && directoryResults.length === 0 && (
                  <p className="text-center text-[13px] text-[#9CA3AF] py-6">No customers found</p>
                )}
                {!directoryLoading && !directorySearch && (
                  <p className="text-center text-[13px] text-[#9CA3AF] py-6">Type a name or phone to search</p>
                )}
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {directoryResults.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => handlePickExistingCustomer(c)}
                      className="w-full flex items-center gap-3 px-4 py-3 rounded-xl bg-[#F8F6F2] hover:bg-[#F0EDE7] transition-colors text-left"
                    >
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-[15px] flex-shrink-0"
                        style={{ background: `linear-gradient(135deg, ${getAvatarGradient(c.name)[0]}, ${getAvatarGradient(c.name)[1]})` }}
                      >
                        {c.name?.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#1A1A1A] truncate">{c.name}</p>
                        {c.contact && <p className="text-[12px] text-[#6B7280]">{c.contact}</p>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB: Create New */}
            {addCustomerTab === 'create' && (
              <form onSubmit={handleAddCustomer} className="px-5 pb-8 space-y-4">
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Name *</label>
                  <input
                    type="text"
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    required
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="Customer name"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Contact</label>
                  <input
                    type="text"
                    value={customerForm.contact}
                    onChange={(e) => setCustomerForm({ ...customerForm, contact: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="Phone number"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Address</label>
                  <input
                    type="text"
                    value={customerForm.address}
                    onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="Address"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
                >
                  Add Customer
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {showEditCustomerModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowEditCustomerModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Edit Customer</h3>
            </div>
            <form onSubmit={handleUpdateCustomer} className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Name *</label>
                <input
                  type="text"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  required
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Contact</label>
                <input
                  type="text"
                  value={customerForm.contact}
                  onChange={(e) => setCustomerForm({ ...customerForm, contact: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Address</label>
                <input
                  type="text"
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
              >
                Update Customer
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Create Installment Plan Modal */}
      {showAddPlanModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowAddPlanModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Create Installment Plan</h3>
              <p className="text-[13px] text-[#9CA3AF] mt-0.5">for {selectedCustomer?.name}</p>
            </div>
            <form onSubmit={handleAddPlan} className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Total Amount *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D4A843] font-semibold">&#8377;</span>
                  <input
                    type="number"
                    value={planForm.total_amount}
                    onChange={(e) => setPlanForm({ ...planForm, total_amount: e.target.value })}
                    required
                    className="w-full pl-9 pr-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="0"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Installment Amount *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D4A843] font-semibold">&#8377;</span>
                  <input
                    type="number"
                    value={planForm.installment_amount}
                    onChange={(e) => setPlanForm({ ...planForm, installment_amount: e.target.value })}
                    required
                    className="w-full pl-9 pr-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="0"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Due Day (1-31) *</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={planForm.due_day}
                    onChange={(e) => setPlanForm({ ...planForm, due_day: e.target.value })}
                    required
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="15"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Start Date *</label>
                  <input
                    type="date"
                    value={planForm.start_date}
                    onChange={(e) => setPlanForm({ ...planForm, start_date: e.target.value })}
                    required
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  />
                </div>
              </div>

              {/* Frequency chips */}
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Frequency</label>
                <div className="flex gap-2">
                  {['monthly', 'weekly', 'yearly', 'custom'].map((freq) => (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => setPlanForm({ ...planForm, frequency: freq })}
                      className={`px-4 py-2 rounded-full text-[13px] font-medium transition-all ${
                        planForm.frequency === freq
                          ? 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white'
                          : 'bg-white border border-[#E5E1DB] text-[#6B7280]'
                      }`}
                    >
                      {freq.charAt(0).toUpperCase() + freq.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom interval input */}
              {planForm.frequency === 'custom' && (
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Interval (days)</label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={planForm.custom_interval_days}
                    onChange={(e) => setPlanForm({ ...planForm, custom_interval_days: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[15px] focus:border-[#D4A843] focus:ring-1 focus:ring-[#D4A843] outline-none"
                    placeholder="E.g. 15 for every 15 days"
                    required
                  />
                </div>
              )}

              {/* Info banner */}
              {computePlanInfo() && (
                <div className="rounded-xl bg-[#FEF3C7] p-3 text-center">
                  <p className="text-[13px] font-medium text-[#92400E]">
                    {computePlanInfo().numInstallments} installments · Ends {computePlanInfo().endDate}
                  </p>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
              >
                Create Plan
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal (Installment) */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowPaymentModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Record Payment</h3>
            </div>

            {/* Context banner */}
            {selectedPlan && (
              <div className="mx-5 mb-3 rounded-xl bg-[#F8F6F2] p-3">
                <p className="text-[13px] font-medium text-[#6B7280]">
                  {selectedPlan.description || 'Installment Plan'} · {formatCurrency(selectedPlan.remaining_amount || 0, false)} remaining
                </p>
              </div>
            )}

            <form onSubmit={handleRecordPayment} className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Amount *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D4A843] font-semibold text-lg">&#8377;</span>
                  <input
                    type="number"
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                    required
                    className="w-full pl-10 pr-4 py-3.5 rounded-xl border border-[#E5E1DB] text-[18px] font-semibold text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="0"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Date *</label>
                <div className="relative">
                  <input
                    type="date"
                    value={paymentForm.payment_date}
                    onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                    required
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  />
                </div>
              </div>

              {/* Payment method chips */}
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Payment Method</label>
                <div className="flex gap-2 flex-wrap">
                  {[
                    { key: 'cash', label: 'Cash', icon: Banknote },
                    { key: 'upi', label: 'UPI', icon: Smartphone },
                    { key: 'card', label: 'Card', icon: CreditCard },
                    { key: 'bank_transfer', label: 'Bank', icon: Building2 },
                  ].map(({ key, label, icon: Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPaymentForm({ ...paymentForm, payment_method: key })}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium transition-all ${
                        paymentForm.payment_method === key
                          ? 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white'
                          : 'bg-white border border-[#E5E1DB] text-[#6B7280]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Notes (optional)</label>
                <textarea
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  rows={2}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843] resize-none"
                  placeholder="Add a note..."
                />
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
              >
                Confirm Payment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Debit Modal */}
      {showDebitModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowDebitModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Add Pending Bill (Udhar)</h3>
              <p className="text-[13px] text-[#9CA3AF] mt-0.5">for {selectedCustomer?.name}</p>
            </div>
            <form onSubmit={handleAddDebit} className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Amount *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#DC2626] font-semibold">&#8377;</span>
                  <input
                    type="number"
                    value={debitForm.total_amount}
                    onChange={(e) => setDebitForm({ ...debitForm, total_amount: e.target.value })}
                    required
                    className="w-full pl-9 pr-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626]"
                    placeholder="0"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Description</label>
                <input
                  type="text"
                  value={debitForm.description}
                  onChange={(e) => setDebitForm({ ...debitForm, description: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  placeholder="Jewelry purchase, repairs, etc."
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Due Date *</label>
                <input
                  type="date"
                  value={debitForm.due_date}
                  onChange={(e) => setDebitForm({ ...debitForm, due_date: e.target.value })}
                  required
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-[#DC2626] text-white font-semibold text-[15px] shadow-lg shadow-[#DC2626]/25 active:scale-[0.98] transition-transform"
              >
                Add Bill
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Debit Payment Modal */}
      {showDebitPaymentModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowDebitPaymentModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Record Payment</h3>
            </div>

            {/* Context banner */}
            {selectedDebit && (
              <div className="mx-5 mb-3 rounded-xl bg-[#FEF2F2] p-3">
                <p className="text-[13px] font-medium text-[#DC2626]">
                  {selectedDebit.description || 'Pending Bill'} · {formatCurrency(
                    selectedDebit.remaining_amount !== undefined ? selectedDebit.remaining_amount : selectedDebit.debit_amount,
                    false
                  )} remaining
                </p>
              </div>
            )}

            <form onSubmit={handleRecordDebitPayment} className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Amount *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D4A843] font-semibold text-lg">&#8377;</span>
                  <input
                    type="number"
                    value={debitPaymentForm.payment_amount}
                    onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_amount: e.target.value })}
                    required
                    className="w-full pl-10 pr-4 py-3.5 rounded-xl border border-[#E5E1DB] text-[18px] font-semibold text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                    placeholder="0"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Date *</label>
                <input
                  type="date"
                  value={debitPaymentForm.payment_date}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_date: e.target.value })}
                  required
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>

              {/* Payment method chips */}
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Payment Method</label>
                <div className="flex gap-2 flex-wrap">
                  {[
                    { key: 'cash', label: 'Cash', icon: Banknote },
                    { key: 'upi', label: 'UPI', icon: Smartphone },
                    { key: 'card', label: 'Card', icon: CreditCard },
                    { key: 'bank_transfer', label: 'Bank', icon: Building2 },
                  ].map(({ key, label, icon: Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDebitPaymentForm({ ...debitPaymentForm, payment_method: key })}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium transition-all ${
                        debitPaymentForm.payment_method === key
                          ? 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white'
                          : 'bg-white border border-[#E5E1DB] text-[#6B7280]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Notes (optional)</label>
                <textarea
                  value={debitPaymentForm.notes}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, notes: e.target.value })}
                  rows={2}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843] resize-none"
                  placeholder="Add a note..."
                />
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] shadow-lg shadow-[#D4A843]/25 active:scale-[0.98] transition-transform"
              >
                Confirm Payment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {showEditPlanModal && selectedPlan && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => !editPlanSaving && setShowEditPlanModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Edit Installment Plan</h3>
              <p className="text-[13px] text-[#9CA3AF] mt-0.5">
                {selectedPlan.description || 'Plan'} · already paid {formatCurrency(selectedPlan.paid_amount || 0)}
              </p>
            </div>
            <div className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Total Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={editPlanForm.total_amount}
                  onChange={(e) => setEditPlanForm({ ...editPlanForm, total_amount: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[15px] font-semibold text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  placeholder="50000"
                />
                <p className="text-[11px] text-[#9CA3AF] mt-1">
                  Cannot be less than already paid ({formatCurrency(selectedPlan.paid_amount || 0)}). Past payments are kept; future installments are rescheduled.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Per Installment (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editPlanForm.installment_amount}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, installment_amount: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Frequency</label>
                  <select
                    value={editPlanForm.frequency}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, frequency: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Due Day</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={editPlanForm.due_day}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, due_day: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Start Date</label>
                  <input
                    type="date"
                    value={editPlanForm.start_date}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, start_date: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30"
                  />
                </div>
              </div>
              <button
                onClick={handleSavePlanEdit}
                disabled={editPlanSaving}
                className={`w-full py-3.5 rounded-2xl font-semibold text-[15px] transition-all active:scale-[0.98] ${
                  editPlanSaving
                    ? 'bg-[#E5E1DB] text-[#9CA3AF] cursor-not-allowed'
                    : 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white shadow-lg shadow-[#D4A843]/25'
                }`}
              >
                {editPlanSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showReminderModal && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowReminderModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[85vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Set Reminder</h3>
              <p className="text-[13px] text-[#9CA3AF] mt-0.5">
                {followUpTarget?.type === 'debit' ? 'Pending bill reminder' : 'Installment plan reminder'}
              </p>
            </div>
            <div className="px-5 pb-8 space-y-4">
              <div>
                <label className="block text-[13px] font-medium text-[#6B7280] mb-1.5">Follow-up Date *</label>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  min={new Date().toISOString().split('T')[0]}
                  className="w-full px-4 py-3 rounded-xl border border-[#E5E1DB] text-[14px] text-[#1A1A1A] focus:outline-none focus:ring-2 focus:ring-[#D4A843]/30 focus:border-[#D4A843]"
                />
              </div>
              <button
                onClick={handleSaveReminder}
                disabled={!followUpDate}
                className={`w-full py-3.5 rounded-2xl font-semibold text-[15px] transition-all active:scale-[0.98] ${
                  followUpDate
                    ? 'bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white shadow-lg shadow-[#D4A843]/25'
                    : 'bg-[#E5E1DB] text-[#9CA3AF] cursor-not-allowed'
                }`}
              >
                Set Reminder
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Voucher Modal */}
      {showVoucherModal && generatedVoucher && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowVoucherModal(false)} />
          <div className="relative bg-white rounded-t-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-sheet-slide-up">
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E1DB]" />
            </div>
            <div className="px-5 pb-2 pt-2 flex items-center justify-between">
              <h3 className="text-[17px] font-bold text-[#1A1A1A]">Payment Voucher</h3>
              <button
                onClick={() => setShowVoucherModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#F8F6F2]"
              >
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <div className="px-5 pb-8 space-y-4">
              <div className="rounded-2xl overflow-hidden border border-[#E5E1DB]">
                <img
                  src={generatedVoucher}
                  alt="Payment Voucher"
                  className="w-full h-auto"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={downloadVoucher}
                  className="flex-1 py-3.5 rounded-2xl bg-gradient-to-r from-[#D4A843] to-[#B8860B] text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
                <button
                  onClick={() => setShowVoucherModal(false)}
                  className="flex-1 py-3.5 rounded-2xl border border-[#E5E1DB] text-[#6B7280] font-semibold text-[15px] hover:bg-[#F8F6F2] transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
        onConfirm={async () => {
          setConfirmDialog({ ...confirmDialog, open: false });
          if (confirmDialog.onConfirm) {
            await confirmDialog.onConfirm();
          }
        }}
      />

      {/* CSS for sheet-slide-up animation */}
      <style>{`
        @keyframes sheet-slide-up {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        .animate-sheet-slide-up {
          animation: sheet-slide-up 0.3s ease-out;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </div>
  );
};

export default CustomerInstallments;
