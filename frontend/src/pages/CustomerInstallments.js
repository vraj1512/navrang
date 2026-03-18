import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import BillingPipeline from '../components/billing/BillingPipeline';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import {
  get, post, put, del,
  createCustomerDebit, getCustomerDebits, updateCustomerDebit, deleteCustomerDebit,
  recordDebitPayment, updateInstallmentPayment, deleteInstallmentPayment
} from '../utils/api';
import { formatCurrency } from '../utils/numberToWords';
import { generateVoucherImage } from '../utils/voucherGenerator';
import Pagination from '../components/Pagination';
import { Search, X, Plus, Edit2, Trash2, Calendar, Bell, DollarSign, CheckCircle, AlertCircle } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';

const CustomerInstallments = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();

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

  // ============ INLINE MODAL STATES ============
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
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
    frequency: 'monthly', due_day: '', start_date: ''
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
      setCustomers([...customers, response.data]);
      setCustomerForm({ name: '', contact: '', address: '' });
      setShowAddCustomerModal(false);
      toast.success('Customer added successfully');
      await fetchCustomers();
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

    try {
      await post('/installment-plans', {
        ...planForm,
        total_amount: parseFloat(planForm.total_amount),
        installment_amount: parseFloat(planForm.installment_amount),
        due_day: parseInt(planForm.due_day)
      });

      setPlanForm({
        customer_id: selectedCustomer?.id || '',
        total_amount: '', installment_amount: '', frequency: 'monthly',
        due_day: '', start_date: ''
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
        notes: paymentForm.notes || ''
      });

      toast.success('Payment recorded successfully!');
      setShowPaymentModal(false);
      setPaymentForm({
        plan_id: '', amount: '', payment_date: new Date().toISOString().split('T')[0],
        payment_type: 'regular', payment_method: 'cash', notes: ''
      });

      if (selectedPlan?.id) {
        await fetchPlanDetails(selectedPlan.id);
      }
      if (selectedCustomer?.id) {
        await fetchCustomerData(selectedCustomer.id);
      }

      // Generate voucher
      try {
        const planResponse = await get(`/installment-plans/${selectedPlan.id}`);
        const freshPlanData = planResponse.data;

        const voucherInfo = {
          customerName: selectedCustomer?.name || 'Customer',
          amountReceived: parseFloat(paymentForm.amount),
          date: paymentForm.payment_date,
          receiptNo: `NJ${Date.now()}`,
          paymentMethod: paymentForm.payment_method || 'cash',
          remainingBalance: freshPlanData.remaining_amount || 0
        };

        const voucherImage = await generateVoucherImage(voucherInfo);
        setGeneratedVoucher(voucherImage);
        setVoucherData(voucherInfo);
        setShowVoucherModal(true);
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
        due_date: debitForm.due_date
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

  // Loading state
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600 mx-auto"></div>
          <p className="mt-4 text-amber-700 dark:text-amber-400 font-medium">Loading customer data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <BillingPipeline active="udhar" />
      <Header
        title="Udhar / Customer Installments"
        subtitle="Pending payments, installments, and credit records"
      />

      <div className="container mx-auto px-4 py-6 space-y-6">

        {/* Customer Selection Section */}
        <Card className="p-6 bg-white/80 dark:bg-gray-800/90 backdrop-blur-sm shadow-lg">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Customers</h2>
            <Button
              onClick={() => setShowAddCustomerModal(true)}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              <Plus className="w-4 h-4 mr-2" />
              Add Customer
            </Button>
          </div>

          {/* Search */}
          <form onSubmit={handleSearch} className="flex gap-2 mb-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 dark:text-gray-500 w-5 h-5" />
              <Input
                type="text"
                placeholder="Search customers by name or contact..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-10 dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
              />
            </div>
            <Button type="submit" className="bg-amber-600 hover:bg-amber-700">
              Search
            </Button>
            {searchInput && (
              <Button type="button" variant="outline" onClick={handleClearSearch}>
                Clear
              </Button>
            )}
          </form>

          {/* Customer List */}
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {loading ? (
              <div className="text-center py-8 text-gray-600 dark:text-gray-400">Loading...</div>
            ) : customers.length === 0 ? (
              <div className="text-center py-8 text-gray-500 dark:text-gray-400">No customers found</div>
            ) : (
              customers.map((customer) => (
                <div
                  key={customer.id}
                  className={`p-4 rounded-lg border-2 cursor-pointer transition-all ${
                    selectedCustomer?.id === customer.id
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
                      : 'border-gray-200 hover:border-amber-300 bg-white dark:bg-gray-800'
                  }`}
                  onClick={() => handleCustomerSelect(customer)}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-semibold text-gray-900 dark:text-white">{customer.name}</h3>
                      {customer.contact && (
                        <p className="text-sm text-gray-600 dark:text-gray-400">{customer.contact}</p>
                      )}
                      {customer.address && (
                        <p className="text-sm text-gray-600 dark:text-gray-400">{customer.address}</p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditCustomer(customer);
                        }}
                      >
                        <Edit2 className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomer(customer.id);
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex justify-center mt-4">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            </div>
          )}
        </Card>

        {/* Selected Customer Details */}
        {selectedCustomer && (
          <Card className="p-6 bg-white/80 dark:bg-gray-800/90 backdrop-blur-sm shadow-lg">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{selectedCustomer.name}</h2>
                {customerBalance && (
                  <div className="mt-2 flex gap-4">
                    <div className="text-sm">
                      <span className="text-gray-600 dark:text-gray-400">Total Balance: </span>
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        ₹{customerBalance.total_balance?.toLocaleString('en-IN') || '0'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Tabs */}
              <div className="flex gap-2">
                <Button
                  variant={activeTab === 'installments' ? 'default' : 'outline'}
                  onClick={() => setActiveTab('installments')}
                  className={activeTab === 'installments' ? 'bg-amber-600 hover:bg-amber-700' : ''}
                >
                  Installments ({installmentPlans.length})
                </Button>
                <Button
                  variant={activeTab === 'debits' ? 'default' : 'outline'}
                  onClick={() => setActiveTab('debits')}
                  className={activeTab === 'debits' ? 'bg-amber-600 hover:bg-amber-700' : ''}
                >
                  Pending Bills ({customerDebits.length})
                </Button>
              </div>
            </div>

            {/* Installments Tab */}
            {activeTab === 'installments' && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Button
                    onClick={() => setShowAddPlanModal(true)}
                    className="bg-amber-600 hover:bg-amber-700 text-white"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add Installment Plan
                  </Button>
                </div>

                {installmentPlans.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                    No installment plans found. Add one to get started.
                  </div>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {installmentPlans.map((plan) => (
                      <Card
                        key={plan.id}
                        className={`p-4 cursor-pointer transition-all ${
                          selectedPlan?.id === plan.id
                            ? 'ring-2 ring-amber-500 bg-amber-50 dark:bg-amber-900/20'
                            : 'hover:shadow-lg bg-white dark:bg-gray-800'
                        }`}
                        onClick={() => handlePlanSelect(plan)}
                      >
                        <div className="space-y-2">
                          <div className="flex justify-between items-start">
                            <h3 className="font-semibold text-gray-900 dark:text-white">Plan</h3>
                            <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusColor(plan.status)}`}>
                              {plan.status || 'active'}
                            </span>
                          </div>

                          <div className="text-sm space-y-1">
                            <p className="text-gray-600 dark:text-gray-400">
                              Total: <span className="font-semibold">₹{plan.total_amount?.toLocaleString('en-IN')}</span>
                            </p>
                            <p className="text-gray-600 dark:text-gray-400">
                              Installment: <span className="font-semibold">₹{plan.installment_amount?.toLocaleString('en-IN')}</span>
                            </p>
                            <p className="text-gray-600 dark:text-gray-400">
                              Paid: <span className="font-semibold">₹{plan.paid_amount?.toLocaleString('en-IN') || '0'}</span>
                            </p>
                            {plan.remaining_amount !== undefined && (
                              <p className="text-gray-600 dark:text-gray-400">
                                Remaining: <span className="font-semibold text-amber-600">₹{plan.remaining_amount.toLocaleString('en-IN')}</span>
                              </p>
                            )}
                          </div>

                          {/* Progress bar */}
                          {plan.total_amount && (
                            <div className="mt-2">
                              <div className="w-full bg-gray-200 rounded-full h-2 dark:bg-gray-700">
                                <div
                                  className="bg-amber-600 h-2 rounded-full transition-all"
                                  style={{ width: `${calculateProgress(plan.paid_amount, plan.total_amount)}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex gap-2 pt-2">
                            <Button
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPaymentModal(plan);
                              }}
                              className="bg-green-600 hover:bg-green-700 text-white"
                            >
                              <DollarSign className="w-4 h-4 mr-1" />
                              Pay
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={(e) => {
                                e.stopPropagation();
                                openReminderModal('plan', plan);
                              }}
                            >
                              <Bell className="w-4 h-4 mr-1" />
                              Reminder
                            </Button>
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}

                {/* Payment History */}
                {selectedPlan && installmentPayments.length > 0 && (
                  <div className="mt-6">
                    <h3 className="text-lg font-semibold mb-3 text-gray-900 dark:text-white">Payment History</h3>
                    <div className="space-y-2">
                      {installmentPayments.map((payment) => (
                        <div key={payment.id} className="p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="font-medium text-gray-900 dark:text-white">
                                ₹{payment.amount?.toLocaleString('en-IN')}
                              </p>
                              <p className="text-sm text-gray-600 dark:text-gray-400">
                                {formatDate(payment.payment_date)} • {payment.payment_method}
                              </p>
                            </div>
                            <span className={`px-2 py-1 rounded text-xs ${getStatusColor('paid')}`}>
                              Paid
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Debits Tab */}
            {activeTab === 'debits' && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Button
                    onClick={() => setShowDebitModal(true)}
                    className="bg-amber-600 hover:bg-amber-700 text-white"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add Pending Bill
                  </Button>
                </div>

                {customerDebits.length === 0 ? (
                  <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                    No pending bills found.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {customerDebits.map((debit) => (
                      <Card key={debit.id} className="p-4 bg-white dark:bg-gray-800">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <h4 className="font-semibold text-gray-900 dark:text-white">
                              {debit.description || 'Pending Bill'}
                            </h4>
                            <div className="mt-2 text-sm space-y-1">
                              <p className="text-gray-600 dark:text-gray-400">
                                Total: <span className="font-semibold">₹{debit.debit_amount?.toLocaleString('en-IN')}</span>
                              </p>
                              <p className="text-gray-600 dark:text-gray-400">
                                Paid: <span className="font-semibold">₹{(debit.paid_amount || 0).toLocaleString('en-IN')}</span>
                              </p>
                              <p className="text-gray-600 dark:text-gray-400">
                                Remaining: <span className="font-semibold text-amber-600">
                                  ₹{(debit.remaining_amount !== undefined ? debit.remaining_amount : debit.debit_amount).toLocaleString('en-IN')}
                                </span>
                              </p>
                              <p className="text-gray-600 dark:text-gray-400">
                                Due: {formatDate(debit.due_date)}
                              </p>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              onClick={() => openDebitPaymentModal(debit)}
                              className="bg-green-600 hover:bg-green-700 text-white"
                            >
                              <DollarSign className="w-4 h-4 mr-1" />
                              Pay
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openReminderModal('debit', debit)}
                            >
                              <Bell className="w-4 h-4 mr-1" />
                              Reminder
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleDeleteDebit(debit.id)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </div>

      {/* ============ INLINE MODALS ============ */}

      {/* Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowAddCustomerModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-amber-600 to-amber-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Add Customer</h3>
              <button
                onClick={() => setShowAddCustomerModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddCustomer} className="p-6 space-y-4">
              <div>
                <Label htmlFor="name" className="text-gray-900 dark:text-gray-100">Name *</Label>
                <Input
                  id="name"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="contact" className="text-gray-900 dark:text-gray-100">Contact</Label>
                <Input
                  id="contact"
                  value={customerForm.contact}
                  onChange={(e) => setCustomerForm({ ...customerForm, contact: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="address" className="text-gray-900 dark:text-gray-100">Address</Label>
                <Input
                  id="address"
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700">
                  Add Customer
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddCustomerModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {showEditCustomerModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowEditCustomerModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-amber-600 to-amber-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Edit Customer</h3>
              <button
                onClick={() => setShowEditCustomerModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateCustomer} className="p-6 space-y-4">
              <div>
                <Label htmlFor="edit-name" className="text-gray-900 dark:text-gray-100">Name *</Label>
                <Input
                  id="edit-name"
                  value={customerForm.name}
                  onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="edit-contact" className="text-gray-900 dark:text-gray-100">Contact</Label>
                <Input
                  id="edit-contact"
                  value={customerForm.contact}
                  onChange={(e) => setCustomerForm({ ...customerForm, contact: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="edit-address" className="text-gray-900 dark:text-gray-100">Address</Label>
                <Input
                  id="edit-address"
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700">
                  Update Customer
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowEditCustomerModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Installment Plan Modal */}
      {showAddPlanModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowAddPlanModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-amber-600 to-amber-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Add Installment Plan</h3>
              <button
                onClick={() => setShowAddPlanModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddPlan} className="p-6 space-y-4">
              <div>
                <Label htmlFor="total_amount" className="text-gray-900 dark:text-gray-100">Total Amount *</Label>
                <Input
                  id="total_amount"
                  type="number"
                  value={planForm.total_amount}
                  onChange={(e) => setPlanForm({ ...planForm, total_amount: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="installment_amount" className="text-gray-900 dark:text-gray-100">Installment Amount *</Label>
                <Input
                  id="installment_amount"
                  type="number"
                  value={planForm.installment_amount}
                  onChange={(e) => setPlanForm({ ...planForm, installment_amount: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="due_day" className="text-gray-900 dark:text-gray-100">Due Day (1-31) *</Label>
                <Input
                  id="due_day"
                  type="number"
                  min="1"
                  max="31"
                  value={planForm.due_day}
                  onChange={(e) => setPlanForm({ ...planForm, due_day: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="start_date" className="text-gray-900 dark:text-gray-100">Start Date *</Label>
                <Input
                  id="start_date"
                  type="date"
                  value={planForm.start_date}
                  onChange={(e) => setPlanForm({ ...planForm, start_date: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700">
                  Create Plan
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddPlanModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowPaymentModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-green-600 to-green-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Record Payment</h3>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-6 space-y-4">
              <div>
                <Label htmlFor="payment-amount" className="text-gray-900 dark:text-gray-100">Amount *</Label>
                <Input
                  id="payment-amount"
                  type="number"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="payment-date" className="text-gray-900 dark:text-gray-100">Payment Date *</Label>
                <Input
                  id="payment-date"
                  type="date"
                  value={paymentForm.payment_date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="payment-method" className="text-gray-900 dark:text-gray-100">Payment Method</Label>
                <select
                  id="payment-method"
                  value={paymentForm.payment_method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <Label htmlFor="payment-notes" className="text-gray-900 dark:text-gray-100">Notes</Label>
                <Input
                  id="payment-notes"
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700">
                  Record Payment
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPaymentModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Debit Modal */}
      {showDebitModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowDebitModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-amber-600 to-amber-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Add Pending Bill</h3>
              <button
                onClick={() => setShowDebitModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddDebit} className="p-6 space-y-4">
              <div>
                <Label htmlFor="debit-amount" className="text-gray-900 dark:text-gray-100">Amount *</Label>
                <Input
                  id="debit-amount"
                  type="number"
                  value={debitForm.total_amount}
                  onChange={(e) => setDebitForm({ ...debitForm, total_amount: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="debit-description" className="text-gray-900 dark:text-gray-100">Description</Label>
                <Input
                  id="debit-description"
                  value={debitForm.description}
                  onChange={(e) => setDebitForm({ ...debitForm, description: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="debit-due-date" className="text-gray-900 dark:text-gray-100">Due Date *</Label>
                <Input
                  id="debit-due-date"
                  type="date"
                  value={debitForm.due_date}
                  onChange={(e) => setDebitForm({ ...debitForm, due_date: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700">
                  Add Bill
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowDebitModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Debit Payment Modal */}
      {showDebitPaymentModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowDebitPaymentModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-green-600 to-green-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Record Payment</h3>
              <button
                onClick={() => setShowDebitPaymentModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRecordDebitPayment} className="p-6 space-y-4">
              <div>
                <Label htmlFor="debit-payment-amount" className="text-gray-900 dark:text-gray-100">Amount *</Label>
                <Input
                  id="debit-payment-amount"
                  type="number"
                  value={debitPaymentForm.payment_amount}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_amount: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="debit-payment-date" className="text-gray-900 dark:text-gray-100">Payment Date *</Label>
                <Input
                  id="debit-payment-date"
                  type="date"
                  value={debitPaymentForm.payment_date}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_date: e.target.value })}
                  required
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div>
                <Label htmlFor="debit-payment-method" className="text-gray-900 dark:text-gray-100">Payment Method</Label>
                <select
                  id="debit-payment-method"
                  value={debitPaymentForm.payment_method}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <Label htmlFor="debit-payment-notes" className="text-gray-900 dark:text-gray-100">Notes</Label>
                <Input
                  id="debit-payment-notes"
                  value={debitPaymentForm.notes}
                  onChange={(e) => setDebitPaymentForm({ ...debitPaymentForm, notes: e.target.value })}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700">
                  Record Payment
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowDebitPaymentModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {showReminderModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowReminderModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-blue-600 to-blue-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Set Reminder</h3>
              <button
                onClick={() => setShowReminderModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-gray-600 dark:text-gray-400">
                Set a follow-up reminder for {followUpTarget?.type === 'debit' ? 'this pending bill' : 'this installment plan'}
              </p>
              <div>
                <Label htmlFor="reminder-date" className="text-gray-900 dark:text-gray-100">Follow-up Date *</Label>
                <Input
                  id="reminder-date"
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  min={new Date().toISOString().split('T')[0]}
                  className="dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400"
                />
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={handleSaveReminder}
                  className="flex-1 bg-blue-600 hover:bg-blue-700"
                  disabled={!followUpDate}
                >
                  Set Reminder
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowReminderModal(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Voucher Modal */}
      {showVoucherModal && generatedVoucher && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70" onClick={() => setShowVoucherModal(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-purple-600 to-purple-700 p-4 flex justify-between items-center rounded-t-lg">
              <h3 className="text-lg font-bold text-white">Payment Voucher</h3>
              <button
                onClick={() => setShowVoucherModal(false)}
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <img
                src={generatedVoucher}
                alt="Payment Voucher"
                className="w-full h-auto border rounded-lg"
              />
              <div className="flex gap-2">
                <Button
                  onClick={downloadVoucher}
                  className="flex-1 bg-purple-600 hover:bg-purple-700"
                >
                  Download Voucher
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowVoucherModal(false)}
                >
                  Close
                </Button>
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
    </div>
  );
};

export default CustomerInstallments;
