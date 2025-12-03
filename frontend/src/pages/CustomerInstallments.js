import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import {
  get, post, put, del,
  createCustomerDebit, getCustomerDebits, updateCustomerDebit, deleteCustomerDebit,
  recordDebitPayment, getDebitPayments, updateInstallmentPayment, deleteInstallmentPayment
} from '../utils/api';
import { formatCurrency } from '../utils/numberToWords';
import { generateVoucherImage, generateWhatsAppLink, shareToWhatsAppWithImage, downloadVoucherForWhatsApp } from '../utils/voucherGenerator';
import { whatsappIntegration, shareToWhatsApp } from '../utils/whatsappIntegration';
import {
  checkAllReminders,
  startReminderScheduler,
  stopReminderScheduler,
  isToday,
  isOverdue,
  formatISTTime,
  isWithinNotificationWindow
} from '../utils/notificationScheduler';
import Pagination from '../components/Pagination';
import { Search } from 'lucide-react';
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

  // UI state
  const [activeTab, setActiveTab] = useState('installments'); // installments, debits, pending_bills
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showEditCustomer, setShowEditCustomer] = useState(false);
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [showRecordPayment, setShowRecordPayment] = useState(false);
  const [showEditPayment, setShowEditPayment] = useState(false);
  const [showAddDebit, setShowAddDebit] = useState(false);
  const [showDebitPayment, setShowDebitPayment] = useState(false);
  const [showAddPendingBill, setShowAddPendingBill] = useState(false);
  const [showPendingBillPayment, setShowPendingBillPayment] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [showFollowUpModal, setShowFollowUpModal] = useState(false);
  const [followUpTarget, setFollowUpTarget] = useState(null); // { type: 'debit'|'plan', data: {...} }
  const [followUpDate, setFollowUpDate] = useState('');

  // Notification state
  const [reminderSchedulerId, setReminderSchedulerId] = useState(null);
  const [showReminders, setShowReminders] = useState(false);

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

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

  const [editPaymentForm, setEditPaymentForm] = useState({
    amount: '', payment_date: '', payment_type: 'regular', payment_method: 'cash', notes: ''
  });

  const [debitForm, setDebitForm] = useState({
    customer_id: '', total_amount: '', owed_amount: '', description: '', due_date: ''
  });

  const [debitPaymentForm, setDebitPaymentForm] = useState({
    payment_amount: '', payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash', notes: ''
  });

  const [pendingBillForm, setPendingBillForm] = useState({
    customer_id: '', bill_amount: '', paid_amount: '',
    due_date: '', bill_details: '', payment_method: 'cash'
  });

  const [pendingBillPaymentForm, setPendingBillPaymentForm] = useState({
    payment_amount: '', payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash', notes: ''
  });

  // Selection state
  const [pendingBills, setPendingBills] = useState([]);
  const [selectedPendingBill, setSelectedPendingBill] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [selectedDebit, setSelectedDebit] = useState(null);
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const [voucherData, setVoucherData] = useState(null);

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
  }, [currentPage, searchTerm]);

  // Start notification scheduler when component mounts
  useEffect(() => {
    console.log('🔔 Initializing payment reminder system...');

    // CRITICAL FIX #44: Capture schedulerId in closure to prevent memory leak
    let schedulerId = null;

    // Check reminders immediately
    if (customers.length > 0 && (installmentPlans.length > 0 || customerDebits.length > 0)) {
      checkAllReminders(installmentPlans, customerDebits, customers);

      // Start scheduler (checks every hour)
      schedulerId = startReminderScheduler(installmentPlans, customerDebits, customers);
      setReminderSchedulerId(schedulerId);

      console.log('✅ Reminder system active (11am-8pm IST)');
    }

    // Cleanup on unmount - use local variable, not state (prevents closure bug)
    return () => {
      if (schedulerId) {
        console.log('🧹 Cleaning up scheduler:', schedulerId);
        stopReminderScheduler(schedulerId);
      }
    };
  }, [customers, installmentPlans, customerDebits]);

  // API Functions
  const fetchCustomers = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString(),
        ...(searchTerm && { search: searchTerm })
      });

      const response = await get(`/customers?${params.toString()}`);

      // Handle paginated response
      if (response.data.items) {
        setCustomers(response.data.items);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else {
        // Fallback for old non-paginated response
        setCustomers(response.data);
      }
    } catch (error) {
      console.error('Error fetching customers:', error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load customers: ${errorMsg}`);
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setSearchTerm(searchInput);
    setCurrentPage(1); // Reset to first page on search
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
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load customer data: ${errorMsg}`);
    }
  };

  const fetchCustomerDebits = async (customerId) => {
    try {
      const response = await getCustomerDebits({ customer_id: customerId });
      console.log('📋 Customer debits response:', response);
      console.log('📋 Response data:', response.data);
      console.log('📋 Response structure:', {
        hasItems: !!response.data?.items,
        hasData: !!response.data?.data,
        isArray: Array.isArray(response.data),
        keys: response.data ? Object.keys(response.data) : []
      });

      // Ensure we always set an array
      let debitsArray = [];

      // CRITICAL FIX: Check for paginated response FIRST (items array)
      if (response.data && Array.isArray(response.data.items)) {
        console.log('✅ Found debits in paginated format (response.data.items)');
        debitsArray = response.data.items;
      } else if (Array.isArray(response.data)) {
        console.log('✅ Found debits as direct array (response.data)');
        debitsArray = response.data;
      } else if (response.data && Array.isArray(response.data.data)) {
        console.log('✅ Found debits in nested format (response.data.data)');
        debitsArray = response.data.data;
      } else if (response.data && typeof response.data === 'object' && response.data.debit_amount !== undefined) {
        // Single debit object (not pagination object)
        console.log('✅ Found single debit object');
        debitsArray = [response.data];
      } else {
        // Default to empty array if data is weird
        console.warn('⚠️ Customer debits response format not recognized, defaulting to []');
        console.warn('Response data:', response.data);
        debitsArray = [];
      }

      console.log(`📊 Extracted ${debitsArray.length} debits from response`);

      // DON'T filter out ₹0 bills - they might be legitimate
      // Only filter out completely empty/invalid objects
      const validDebits = debitsArray.filter(debit => {
        // Must have an ID and customer_id to be valid
        if (!debit.id && !debit._id) {
          console.log('⚠️ Filtering out debit without ID:', debit);
          return false;
        }
        if (!debit.customer_id) {
          console.log('⚠️ Filtering out debit without customer_id:', debit);
          return false;
        }
        // If it looks like a pagination wrapper object (has items, total, page), filter it out
        if (debit.items !== undefined || debit.total !== undefined || debit.page !== undefined) {
          console.log('⚠️ Filtering out pagination wrapper object:', debit);
          return false;
        }
        return true;
      });

      console.log('✅ Valid debits after filtering:', validDebits.length, 'of', debitsArray.length);
      console.log('✅ All debits:', validDebits);
      setCustomerDebits(validDebits);
    } catch (error) {
      console.error('❌ Error fetching customer debits:', error);
      console.error('Error details:', error.response?.data);
      setCustomerDebits([]); // Always set to empty array on error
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
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load plan details: ${errorMsg}`);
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

  const handlePlanSelect = async (plan) => {
    setSelectedPlan(plan);
    setPaymentForm(prev => ({ ...prev, plan_id: plan.id }));
    await fetchPlanDetails(plan.id);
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
      setShowAddCustomer(false);
      toast.success('Customer added successfully');
      await fetchCustomers(); // Refresh the list
    } catch (error) {
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to add customer: ${errorMsg}`);
    }
  };

  const handleEditCustomer = (customer) => {
    setEditingCustomer(customer);
    setCustomerForm({
      name: customer.name,
      contact: customer.contact || '',
      address: customer.address || ''
    });
    setShowEditCustomer(true);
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
      setShowEditCustomer(false);
      setEditingCustomer(null);
      setCustomerForm({ name: '', contact: '', address: '' });

      // Refresh customer list
      await fetchCustomers();

      // If this was the selected customer, refresh their data
      if (selectedCustomer?.id === editingCustomer.id) {
        setSelectedCustomer({ ...editingCustomer, ...customerForm });
      }
    } catch (error) {
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to update customer: ${errorMsg}`);
    }
  };

  const handleDeleteCustomer = (customerId) => {
    const customer = customers.find(c => c.id === customerId);
    const customerName = customer?.name || 'this customer';

    setConfirmDialog({
      open: true,
      title: 'Delete Customer',
      description: `Are you sure you want to delete ${customerName}? This will also delete all their installment plans and payment history.\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/customers/${customerId}`);
          toast.success('Customer deleted successfully');

          // Clear selection if deleted customer was selected
          if (selectedCustomer?.id === customerId) {
            setSelectedCustomer(null);
            setInstallmentPlans([]);
            setCustomerDebits([]);
          }

          // Refresh customer list
          await fetchCustomers();
        } catch (error) {
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete customer: ${errorMsg}`);
        }
      },
    });
  };

  // Installment Operations
  const [isSubmittingPlan, setIsSubmittingPlan] = useState(false);

  const handleAddPlan = async (e) => {
    e.preventDefault();

    // CRITICAL FIX #32: Prevent double-submission
    if (isSubmittingPlan) return;

    // CRITICAL FIX #46: Validate ALL required fields before submission
    if (!planForm.total_amount || !planForm.installment_amount || !planForm.due_day || !planForm.start_date) {
      toast.error('Please fill all required fields');
      return;
    }

    // Validate due_day is a valid number (1-31 for monthly)
    const dueDay = parseInt(planForm.due_day);
    if (isNaN(dueDay) || dueDay < 1 || dueDay > 31) {
      toast.error('Due day must be between 1 and 31');
      return;
    }

    setIsSubmittingPlan(true);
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
      setShowAddPlan(false);
      toast.success('Installment plan created successfully');
      
      if (selectedCustomer) {
        await fetchCustomerData(selectedCustomer.id);
      }
    } catch (error) {
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to create installment plan: ${errorMsg}`);
    } finally {
      // CRITICAL FIX #32: Always reset submitting state
      setIsSubmittingPlan(false);
    }
  };

  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  const handleRecordPayment = async (e) => {
    e.preventDefault();

    // CRITICAL FIX #32: Prevent double-submission
    if (isSubmittingPayment) return;

    if (!paymentForm.amount || !paymentForm.payment_date) {
      toast.error('Please fill all required fields');
      return;
    }

    setIsSubmittingPayment(true);

    let paymentResponse = null;

    try {
      // Record payment
      const response = await post('/installment-payments', {
        ...paymentForm,
        amount: parseFloat(paymentForm.amount)
      });

      paymentResponse = response;
      console.log('💰 Payment response:', response.data);

      toast.success('Payment recorded successfully!');

      // Close modal
      setShowRecordPayment(false);

      // CRITICAL FIX #56: Fetch fresh plan data and pass directly to voucher generator
      // Previous: Fetched data into state, but voucher used stale state (race condition!)
      // Now: Pass fresh data directly to voucher generator without relying on state

      let freshPlanData = null;
      if (selectedPlan?.id) {
        const planResponse = await get(`/installment-plans/${selectedPlan.id}`);
        freshPlanData = planResponse.data;
        // Also update state for UI
        await fetchPlanDetails(selectedPlan.id);
      }
      if (selectedCustomer?.id) {
        await fetchCustomerData(selectedCustomer.id);
      }

    } catch (error) {
      console.error('Payment error:', error);
      console.error('Full error response:', JSON.stringify(error.response?.data, null, 2));
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || "Unknown error";
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to record payment: ${errorMsg}`);
      return;  // Don't try to generate voucher if payment failed
    } finally {
      // CRITICAL FIX #32: Always reset submitting state
      setIsSubmittingPayment(false);
    }

    // CRITICAL FIX: Generate voucher AFTER payment is recorded (separate error handling)
    // This ensures payment success message is shown even if voucher generation fails
    if (paymentResponse) {
      try {
        const planResponse = await get(`/installment-plans/${selectedPlan.id}`);
        const freshPlanData = planResponse.data;
        await generatePaymentVoucher(paymentResponse.data, freshPlanData);
      } catch (voucherError) {
        console.error('Voucher generation error:', voucherError);
        toast.error('Payment successful, but voucher generation failed. Please try again from payment history.');
      }
    }
  };

  // Edit Payment Operations
  const handleEditPayment = (payment) => {
    setEditingPayment(payment);
    setEditPaymentForm({
      amount: payment.amount.toString(),
      payment_date: payment.payment_date,
      payment_method: payment.payment_method || 'cash',
      notes: payment.notes || ''
    });
    setShowEditPayment(true);
  };

  const handleUpdatePayment = async (e) => {
    e.preventDefault();
    if (!editPaymentForm.amount || !editPaymentForm.payment_date) {
      toast.error('Please fill all required fields');
      return;
    }

    try {
      await updateInstallmentPayment(editingPayment.id, {
        amount: parseFloat(editPaymentForm.amount),
        payment_date: editPaymentForm.payment_date,
        payment_method: editPaymentForm.payment_method,
        notes: editPaymentForm.notes
      });
      
      toast.success('Payment updated successfully');
      setShowEditPayment(false);
      setEditingPayment(null);
      
      // Refresh data
      await fetchCustomerData(selectedCustomer.id);
      await fetchPlanDetails(selectedPlan.id);
    } catch (error) {
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to update payment: ${errorMsg}`);
    }
  };

  const handleDeletePayment = (paymentId, paymentAmount) => {
    setConfirmDialog({
      open: true,
      title: 'Delete Payment',
      description: `Are you sure you want to delete this payment${paymentAmount ? ` of ₹${paymentAmount.toLocaleString('en-IN')}` : ''}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          const result = await deleteInstallmentPayment(paymentId);

          if (result.data.requires_approval) {
            toast.info('Payment deletion request sent for admin approval');
          } else {
            toast.success('Payment deleted successfully');
          }

          // Refresh data
          await fetchCustomerData(selectedCustomer.id);
          await fetchPlanDetails(selectedPlan.id);
        } catch (error) {
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete payment: ${errorMsg}`);
        }
      },
    });
  };

  // Customer Debit Operations (Pending Bills)
  const handleAddDebit = async (e) => {
    e.preventDefault();

    const totalAmount = parseFloat(debitForm.total_amount);
    const owedAmount = parseFloat(debitForm.owed_amount);

    if (!totalAmount || !owedAmount || !debitForm.due_date) {
      toast.error('Please fill all required fields');
      return;
    }

    if (owedAmount > totalAmount) {
      toast.error('Owed amount cannot be more than total amount');
      return;
    }

    try {
      // Calculate already paid amount
      const alreadyPaid = totalAmount - owedAmount;

      console.log('💰 Creating pending bill with data:', {
        customer_id: selectedCustomer.id,
        debit_amount: totalAmount,
        description: debitForm.description || 'Jewelry purchase',
        due_date: debitForm.due_date
      });

      // Create the pending bill
      const debitResponse = await createCustomerDebit({
        customer_id: selectedCustomer.id,
        debit_amount: totalAmount,
        description: debitForm.description || 'Jewelry purchase',
        due_date: debitForm.due_date
      });

      console.log('✅ Debit created - FULL RESPONSE:', debitResponse);
      console.log('✅ Debit data:', debitResponse.data);
      console.log('✅ Response structure check:', {
        hasData: !!debitResponse.data,
        hasDataDebit: !!debitResponse.data?.debit,
        hasDataId: !!debitResponse.data?.id,
        dataKeys: debitResponse.data ? Object.keys(debitResponse.data) : []
      });

      // Extract the actual debit object from response (handle nested formats)
      let debitObject = null;
      if (debitResponse.data?.debit) {
        // Nested format: { data: { success: true, debit: {...} } }
        console.log('📦 Extracting from nested format (data.debit)');
        debitObject = debitResponse.data.debit;
      } else if (debitResponse.data?.id) {
        // Direct format: { data: { id: ..., debit_amount: ... } }
        console.log('📦 Using direct format (data)');
        debitObject = debitResponse.data;
      } else if (debitResponse.id) {
        // No data wrapper: { id: ..., debit_amount: ... }
        console.log('📦 Using no wrapper format (response)');
        debitObject = debitResponse;
      } else {
        console.error('❌ Could not find debit object in response!');
        throw new Error('Invalid response format - no debit object found');
      }

      console.log('✅ Extracted debit object:', debitObject);

      // If they already paid something, record that payment
      if (alreadyPaid > 0) {
        const debitId = debitObject.id;
        console.log('💵 Recording initial payment for debit ID:', debitId);

        await recordDebitPayment(debitId, {
          payment_amount: alreadyPaid,
          payment_date: new Date().toISOString().split('T')[0],
          payment_method: 'cash',
          notes: 'Initial payment'
        });

        // Update the debit object with the payment
        debitObject.paid_amount = alreadyPaid;
        debitObject.remaining_amount = owedAmount;
        debitObject.status = owedAmount <= 0 ? 'paid' : 'pending';
      } else {
        // No initial payment - set defaults
        debitObject.paid_amount = 0;
        debitObject.remaining_amount = totalAmount;
        debitObject.status = 'pending';
      }

      // Add the new debit to the list directly (backend fetch endpoint is broken)
      console.log('➕ Adding debit to local state:', debitObject);
      setCustomerDebits(prev => {
        const newList = [...(prev || []), debitObject];
        console.log('✅ New customerDebits array:', newList);
        return newList;
      });

      setDebitForm({
        customer_id: selectedCustomer?.id || '',
        total_amount: '', owed_amount: '', description: '', due_date: ''
      });
      setShowAddDebit(false);
      toast.success(`Pending bill saved! Customer owes ₹${owedAmount.toLocaleString('en-IN')}`);
    } catch (error) {
      console.error('Error adding pending bill:', error);
      console.error('Error response:', error.response?.data);
      toast.error(error.response?.data?.message || 'Failed to add pending bill');
    }
  };

  const handleDebitPayment = async (e) => {
    e.preventDefault();
    if (!debitPaymentForm.payment_amount) {
      toast.error('Payment amount is required');
      return;
    }

    try {
      const paymentAmount = parseFloat(debitPaymentForm.payment_amount);

      await recordDebitPayment(selectedDebit.id, {
        payment_amount: paymentAmount,
        payment_date: debitPaymentForm.payment_date,
        payment_method: debitPaymentForm.payment_method,
        notes: debitPaymentForm.notes
      });

      // Update the debit in local state (backend fetch is broken)
      setCustomerDebits(prev => prev.map(debit => {
        if (debit.id === selectedDebit.id) {
          const newPaidAmount = (debit.paid_amount || 0) + paymentAmount;
          const newRemainingAmount = (debit.debit_amount || 0) - newPaidAmount;
          return {
            ...debit,
            paid_amount: newPaidAmount,
            remaining_amount: newRemainingAmount,
            status: newRemainingAmount <= 0 ? 'paid' : 'pending'
          };
        }
        return debit;
      }));

      toast.success('Debit payment recorded successfully');
      setShowDebitPayment(false);
      setSelectedDebit(null);
      setDebitPaymentForm({
        payment_amount: '', payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash', notes: ''
      });
    } catch (error) {
      console.error('Payment error:', error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to record debit payment: ${errorMsg}`);
    }
  };

  const handleDeleteDebit = (debitId) => {
    console.log('🗑️ Attempting to delete debit with ID:', debitId);

    if (!debitId) {
      console.error('❌ No debit ID provided!');
      toast.error('Cannot delete - invalid debit ID');
      return;
    }

    const debit = customerDebits.find(d => d.id === debitId);
    const debitDescription = debit?.description || 'Pending Bill';
    const remainingAmount = (debit?.debit_amount || 0) - (debit?.paid_amount || 0);

    setConfirmDialog({
      open: true,
      title: 'Delete Pending Bill',
      description: `Are you sure you want to delete "${debitDescription}"${remainingAmount > 0 ? ` with ₹${remainingAmount.toLocaleString('en-IN')} remaining` : ''}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await deleteCustomerDebit(debitId);

          // Remove from local state (backend fetch is broken)
          setCustomerDebits(prev => prev.filter(debit => debit.id !== debitId));

          toast.success('Debit record deleted successfully');
        } catch (error) {
          console.error('❌ Delete error:', error);
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete debit record: ${errorMsg}`);
        }
      },
    });
  };

  // Follow-up Date Operations
  const handleSetFollowUp = (type, data) => {
    setFollowUpTarget({ type, data });
    setFollowUpDate('');
    setShowFollowUpModal(true);
  };

  const handleSaveFollowUp = async () => {
    if (!followUpDate) {
      toast.error('Please select a follow-up date');
      return;
    }

    try {
      if (followUpTarget.type === 'debit') {
        // Update pending bill follow-up date
        await updateCustomerDebit(followUpTarget.data.id, {
          follow_up_date: followUpDate
        });

        // Update local state
        setCustomerDebits(prev => prev.map(debit => {
          if (debit.id === followUpTarget.data.id) {
            return { ...debit, follow_up_date: followUpDate };
          }
          return debit;
        }));

        toast.success(`✅ Follow-up reminder set for ${new Date(followUpDate).toLocaleDateString('en-IN')}`);
      } else if (followUpTarget.type === 'plan') {
        // Update installment plan follow-up date
        await put(`/installment-plans/${followUpTarget.data.id}`, {
          follow_up_date: followUpDate
        });

        // Update local state
        setInstallmentPlans(prev => prev.map(plan => {
          if (plan.id === followUpTarget.data.id) {
            return { ...plan, follow_up_date: followUpDate };
          }
          return plan;
        }));

        toast.success(`✅ Follow-up reminder set for ${new Date(followUpDate).toLocaleDateString('en-IN')}`);
      }

      setShowFollowUpModal(false);
      setFollowUpTarget(null);
      setFollowUpDate('');
    } catch (error) {
      console.error('Error setting follow-up date:', error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to set follow-up date: ${errorMsg}`);
    }
  };

  // Voucher Operations
  const generatePaymentVoucher = async (paymentData, freshPlanData = null) => {
    try {
      console.log('=== VOUCHER GENERATION ===');
      console.log('Payment data:', paymentData);
      console.log('Fresh plan data:', freshPlanData);

      // CRITICAL FIX #56: Use fresh plan data passed from API response
      // Previous: Used stale selectedPlan state (race condition!)
      // Now: Use freshPlanData fetched immediately after payment

      const planData = freshPlanData || selectedPlan;
      let remainingBalance = 0;

      if (planData && planData.remaining_amount !== undefined && planData.remaining_amount !== null) {
        remainingBalance = planData.remaining_amount;

        console.log('✅ USING FRESH BALANCE:');
        console.log('  - Fresh remaining balance:', remainingBalance);
      } else {
        console.log('❌ Plan data not available');
        console.log('   planData:', planData);
      }

      const paidAmount = paymentData.amount || 0;

      const voucherInfo = {
        customerName: selectedCustomer?.name || 'Customer',
        amountReceived: paidAmount,
        date: paymentData.payment_date,
        receiptNo: `NJ${Date.now()}`,
        paymentMethod: paymentData.payment_method || 'cash',
        remainingBalance: remainingBalance
      };

      const voucherImage = await generateVoucherImage(voucherInfo);

      setGeneratedVoucher(voucherImage);
      setVoucherData(voucherInfo);
      setShowVoucherModal(true);

      console.log('✅ Voucher generated with balance:', remainingBalance);

    } catch (error) {
      console.error('Voucher error:', error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to generate voucher: ${errorMsg}`);
    }
  };

  const shareVoucherWhatsApp = async () => {
    if (!voucherData || !generatedVoucher) {
      toast.error('Voucher required');
      return;
    }

    try {
      console.log('📱 Sharing image only...');

      // Share ONLY the image (no text, no download)
      const result = await shareToWhatsAppWithImage(
        selectedCustomer?.contact,
        generatedVoucher,
        voucherData
      );

      console.log('Share result:', result);

      if (result.success) {
        toast.success('✅ Image shared! Select WhatsApp to send', { duration: 3000 });
      } else if (result.cancelled) {
        // User cancelled, no error message needed
      } else {
        toast.error('Share not supported on this device');
      }

    } catch (error) {
      console.error('❌ Share error:', error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to share: ${errorMsg}`);
    }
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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600 mx-auto"></div>
          <p className="mt-4 text-amber-700 font-medium">Loading customer data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Header 
        title="Customer Installments & Debits" 
        subtitle="Manage customer payments, installments, and debt records for jewellery business"
      />
      
      <div className="container mx-auto px-4 py-6 space-y-6">
        
        {/* Customer Selection */}
        <Card className="p-6 border border-amber-200">
          <div className="flex flex-col lg:flex-row justify-between items-start gap-4 mb-4">
            <h2 className="text-xl font-bold text-gray-900">Select Customer</h2>
            <Button
              onClick={() => setShowAddCustomer(true)}
              className="bg-green-600 hover:bg-green-700 text-white w-full lg:w-auto"
            >
              Add New Customer
            </Button>
          </div>

          {/* Search Bar */}
          <div className="mb-4">
            <form onSubmit={handleSearch} className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
                <Input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search customers by name or contact..."
                  className="pl-10"
                />
              </div>
              <Button type="submit" disabled={loading} className="bg-amber-600 hover:bg-amber-700">
                Search
              </Button>
              {searchTerm && (
                <Button type="button" variant="outline" onClick={handleClearSearch}>
                  Clear
                </Button>
              )}
            </form>
          </div>

          {/* Loading State */}
          {loading && (
            <div className="text-center py-8">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-amber-500 border-t-transparent"></div>
              <p className="mt-2 text-amber-700">Loading customers...</p>
            </div>
          )}

          {/* Customer List */}
          {!loading && (
            <div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto">
                {customers.map((customer) => (
                  <div
                    key={customer.id}
                    className={`p-3 rounded-lg border transition-all ${
                      selectedCustomer?.id === customer.id
                        ? 'bg-amber-100 dark:bg-amber-900/30 border-amber-500 dark:border-amber-600 shadow-md'
                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-amber-300 dark:hover:border-amber-600'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <button
                        onClick={() => handleCustomerSelect(customer)}
                        className="flex-1 text-left"
                      >
                        <p className="font-medium text-gray-900 dark:text-gray-100">{customer.name}</p>
                        {customer.contact && (
                          <p className="text-sm text-gray-600 dark:text-gray-400">📱 {customer.contact}</p>
                        )}
                      </button>
                      <div className="flex gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditCustomer(customer);
                          }}
                          className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded"
                          title="Edit customer"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomer(customer.id);
                          }}
                          className="p-1 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/30 rounded"
                          title="Delete customer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Empty State */}
              {customers.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  <p>No customers found{searchTerm && ` matching "${searchTerm}"`}</p>
                </div>
              )}

              {/* Pagination */}
              {!loading && totalPages > 1 && (
                <div className="mt-4">
                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    loading={loading}
                  />
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Selected Customer Details */}
        {selectedCustomer && (
          <Card className="p-6 border border-blue-200 bg-blue-50">
            <div className="flex flex-col lg:flex-row justify-between items-start gap-4">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Selected: {selectedCustomer.name}</h3>
                {selectedCustomer.contact && <p className="text-gray-600">📱 {selectedCustomer.contact}</p>}
                {selectedCustomer.address && <p className="text-gray-600">📍 {selectedCustomer.address}</p>}
                
                {customerBalance && (
                  <div className="mt-3 p-3 bg-white dark:bg-gray-800 rounded border">
                    <p className="text-sm font-medium text-gray-900">Account Balance</p>
                    <p className="text-lg font-bold text-amber-600">₹{customerBalance.balance?.toLocaleString('en-IN') || 0}</p>
                  </div>
                )}
              </div>

              {/* Tab Navigation */}
              <div className="flex flex-col gap-2 w-full lg:w-auto">
                <div className="flex bg-white dark:bg-gray-800 rounded-lg p-1 border">
                  <button
                    onClick={() => setActiveTab('installments')}
                    className={`px-3 py-2 text-sm rounded ${
                      activeTab === 'installments'
                        ? 'bg-amber-500 text-white'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    Installments ({installmentPlans.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('debits')}
                    className={`px-3 py-2 text-sm rounded ${
                      activeTab === 'debits'
                        ? 'bg-purple-500 text-white'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    Pending Bills ({customerDebits?.length || 0})
                  </button>
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={() => setShowAddPlan(true)}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-sm"
                  >
                    New Installment
                  </Button>
                  <Button
                    onClick={() => setShowAddDebit(true)}
                    className="bg-purple-600 hover:bg-purple-700 text-white text-sm"
                  >
                    Add Pending Bill
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Content Based on Active Tab */}
        {selectedCustomer && (
          <>
            {/* Installments Tab */}
            {activeTab === 'installments' && (
              <div className="space-y-4">
                {installmentPlans.length === 0 ? (
                  <Card className="p-8 text-center border border-amber-200">
                    <p className="text-gray-500 mb-4">No installment plans found</p>
                    <Button
                      onClick={() => setShowAddPlan(true)}
                      className="bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      Create First Plan
                    </Button>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {installmentPlans.map((plan) => (
                      <Card key={plan.id} className={`p-4 border transition-colors ${
                        isOverdue(plan.follow_up_date || plan.next_due_date)
                          ? 'border-red-500 bg-red-50'
                          : isToday(plan.follow_up_date || plan.next_due_date)
                          ? 'border-amber-500 bg-amber-50'
                          : 'border-amber-200 hover:border-amber-300'
                      }`}>
                        <div className="flex justify-between items-start mb-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-gray-900">₹{plan.total_amount?.toLocaleString('en-IN')}</p>
                              {isToday(plan.follow_up_date || plan.next_due_date) && (
                                <span className="px-2 py-0.5 bg-amber-500 text-white text-xs rounded-full">📅 TODAY</span>
                              )}
                              {isOverdue(plan.follow_up_date || plan.next_due_date) && (
                                <span className="px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">🚨 OVERDUE</span>
                              )}
                            </div>
                            <p className="text-sm text-gray-600">
                              ₹{plan.installment_amount?.toLocaleString('en-IN')} / {plan.frequency}
                            </p>

                            {/* Due Dates */}
                            {plan.next_due_date && (
                              <p className="text-xs text-gray-600 mt-1">
                                📆 Next due: {formatDate(plan.next_due_date)}
                              </p>
                            )}
                            {plan.follow_up_date && (
                              <p className="text-xs font-medium text-blue-600 mt-1">
                                🔔 Follow-up: {formatDate(plan.follow_up_date)}
                                {isToday(plan.follow_up_date) && (
                                  <span className="ml-1 text-amber-600">(Call today!)</span>
                                )}
                              </p>
                            )}
                          </div>
                          <span className={`px-2 py-1 text-xs rounded-full ${
                            plan.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                          }`}>
                            {plan.is_active ? 'Active' : 'Completed'}
                          </span>
                        </div>

                        {/* Progress Bar */}
                        <div className="mb-3">
                          <div className="flex justify-between text-xs text-gray-600 mb-1">
                            <span>Paid: ₹{plan.paid_amount?.toLocaleString('en-IN') || 0}</span>
                            <span>Remaining: ₹{plan.remaining_amount?.toLocaleString('en-IN') || 0}</span>
                          </div>
                          <div className="w-full bg-gray-200 rounded-full h-2">
                            <div
                              className="bg-amber-500 h-2 rounded-full transition-all"
                              style={{ width: `${calculateProgress(plan.paid_amount || 0, plan.total_amount)}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex gap-2 flex-wrap">
                          <Button
                            onClick={() => handlePlanSelect(plan)}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm"
                          >
                            View Details
                          </Button>
                          {plan.is_active && (
                            <>
                              <Button
                                onClick={() => {
                                  setPaymentForm(prev => ({ ...prev, plan_id: plan.id }));
                                  setSelectedPlan(plan); // CRITICAL FIX: Store plan data for voucher calculation
                                  setShowRecordPayment(true);
                                }}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white text-sm"
                              >
                                💰 Pay
                              </Button>
                              <Button
                                onClick={() => handleSetFollowUp('plan', plan)}
                                className="bg-blue-500 hover:bg-blue-600 text-white text-sm px-3"
                                title="Set follow-up reminder if customer postpones payment"
                              >
                                📅
                              </Button>
                            </>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                )}

                {/* Selected Plan Details */}
                {selectedPlan && (
                  <Card className="p-6 border border-green-200 bg-green-50">
                    <div className="flex justify-between items-start mb-4">
                      <h4 className="text-lg font-semibold text-gray-900">Plan Details</h4>
                      <Button
                        onClick={() => setSelectedPlan(null)}
                        className="bg-gray-500 hover:bg-gray-600 text-white text-sm"
                      >
                        Close
                      </Button>
                    </div>

                    {/* Payment History */}
                    <div className="mb-4">
                      <h5 className="font-medium text-gray-900 mb-2">Payment History</h5>
                      {installmentPayments.length === 0 ? (
                        <p className="text-gray-500 text-sm">No payments recorded yet</p>
                      ) : (
                        <div className="space-y-2 max-h-60 overflow-y-auto">
                          {installmentPayments.map((payment) => (
                            <div key={payment.id} className="p-3 bg-white dark:bg-gray-800 rounded border flex justify-between items-center">
                              <div>
                                <p className="font-medium text-gray-900">₹{payment.amount?.toLocaleString('en-IN')}</p>
                                <p className="text-sm text-gray-600">{formatDate(payment.payment_date)}</p>
                                <p className="text-xs text-gray-500">{payment.payment_method}</p>
                                {payment.notes && <p className="text-xs text-gray-500">Note: {payment.notes}</p>}
                              </div>
                              <div className="flex gap-1">
                                <Button
                                  onClick={() => handleEditPayment(payment)}
                                  className="bg-yellow-500 hover:bg-yellow-600 text-white text-xs px-2 py-1"
                                >
                                  Edit
                                </Button>
                                <Button
                                  onClick={() => handleDeletePayment(payment.id, payment.amount)}
                                  className="bg-red-500 hover:bg-red-600 text-white text-xs px-2 py-1"
                                >
                                  Delete
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </Card>
                )}
              </div>
            )}

            {/* Pending Bills / Receivables Tab */}
            {activeTab === 'debits' && (
              <Card className="p-6 border border-purple-200">
                <div className="mb-4">
                  <h4 className="text-lg font-semibold text-gray-900">Pending Bills & Receivables</h4>
                  <p className="text-sm text-gray-600 mt-1">
                    Track jewelry sales with partial payments - know who owes money and when to collect
                  </p>
                </div>

                {!customerDebits || customerDebits.length === 0 ? (
                  <div className="text-center py-8">
                    <p className="text-gray-500 mb-2">No pending bills found</p>
                    <p className="text-sm text-gray-400 mb-4">
                      Example: Customer bought jewelry worth ₹2,00,000, paid ₹1,90,000 today, owes ₹10,000
                    </p>
                    <Button
                      onClick={() => setShowAddDebit(true)}
                      className="bg-purple-600 hover:bg-purple-700 text-white"
                    >
                      Add First Pending Bill
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {customerDebits.map((debit, index) => {
                      console.log(`📋 Debit ${index}:`, debit);
                      console.log(`📋 Debit ID:`, debit.id);
                      console.log(`📋 Debit keys:`, Object.keys(debit));

                      return (
                      <div key={debit.id || debit._id || index} className={`p-4 rounded-lg border transition-colors ${
                        isOverdue(debit.follow_up_date || debit.due_date)
                          ? 'border-red-500 bg-red-50 dark:bg-red-900/20 dark:border-red-700'
                          : isToday(debit.follow_up_date || debit.due_date)
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700'
                          : 'border-purple-200 dark:border-purple-700 bg-white dark:bg-gray-800 hover:border-purple-300 dark:hover:border-purple-600'
                      }`}>
                        <div className="flex flex-col lg:flex-row justify-between items-start gap-3">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <p className="font-medium text-gray-900 dark:text-gray-100">{debit.description || 'Pending Bill'}</p>
                              {isToday(debit.follow_up_date || debit.due_date) && (
                                <span className="px-2 py-0.5 bg-amber-500 text-white text-xs rounded-full">📅 TODAY</span>
                              )}
                              {isOverdue(debit.follow_up_date || debit.due_date) && (
                                <span className="px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">🚨 OVERDUE</span>
                              )}
                            </div>
                            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                              Total: ₹{(debit.debit_amount || 0).toLocaleString('en-IN')} |
                              Paid: ₹{(debit.paid_amount || 0).toLocaleString('en-IN')} |
                              Remaining: ₹{((debit.debit_amount || 0) - (debit.paid_amount || 0)).toLocaleString('en-IN')}
                            </p>

                            {/* Due Date and Follow-up Date */}
                            <div className="mt-1 space-y-1">
                              {debit.due_date && (
                                <p className="text-sm text-gray-600 dark:text-gray-400">
                                  📆 Due: {formatDate(debit.due_date)}
                                  {isOverdue(debit.due_date) && !debit.follow_up_date && (
                                    <span className="ml-2 text-red-600 dark:text-red-400 font-medium">(Overdue)</span>
                                  )}
                                </p>
                              )}
                              {debit.follow_up_date && (
                                <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
                                  🔔 Follow-up: {formatDate(debit.follow_up_date)}
                                  {isToday(debit.follow_up_date) && (
                                    <span className="ml-2 text-amber-600 dark:text-amber-400 font-bold">(Call today!)</span>
                                  )}
                                </p>
                              )}
                            </div>

                            {/* Progress Bar */}
                            <div className="mt-2">
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-purple-500 h-2 rounded-full transition-all"
                                  style={{ width: `${calculateProgress(debit.paid_amount || 0, debit.debit_amount || 0)}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                              <span className={`px-2 py-1 rounded-full text-xs ${getStatusColor(debit.status || 'pending')}`}>
                                {debit.status || 'pending'}
                              </span>
                            </div>

                            <div className="flex gap-2">
                              {(debit.paid_amount || 0) < (debit.debit_amount || 0) && (
                                <Button
                                  onClick={() => {
                                    setSelectedDebit(debit);
                                    setDebitPaymentForm(prev => ({
                                      ...prev,
                                      payment_amount: ((debit.debit_amount || 0) - (debit.paid_amount || 0)).toString()
                                    }));
                                    setShowDebitPayment(true);
                                  }}
                                  className="bg-green-600 hover:bg-green-700 text-white text-sm"
                                >
                                  💰 Pay
                                </Button>
                              )}

                              <Button
                                onClick={() => handleSetFollowUp('debit', debit)}
                                className="bg-blue-600 hover:bg-blue-700 text-white text-sm"
                                title="Set follow-up reminder if customer postpones payment"
                              >
                                📅 Follow-up
                              </Button>

                              <Button
                                onClick={() => handleDeleteDebit(debit.id || debit._id)}
                                className="bg-red-500 hover:bg-red-600 text-white text-sm"
                              >
                                🗑️
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}
          </>
        )}

        {/* Modals */}
        
        {/* Add Customer Modal */}
        {showAddCustomer && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Add New Customer</h3>
              <form onSubmit={handleAddCustomer} className="space-y-4">
                <div>
                  <Label htmlFor="customerName">Customer Name *</Label>
                  <Input
                    id="customerName"
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="customerContact">Contact Number</Label>
                  <Input
                    id="customerContact"
                    value={customerForm.contact}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, contact: e.target.value }))}
                    placeholder="+91 XXXXXXXXXX"
                  />
                </div>
                <div>
                  <Label htmlFor="customerAddress">Address</Label>
                  <Input
                    id="customerAddress"
                    value={customerForm.address}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700 text-white">
                    Add Customer
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowAddCustomer(false);
                      setCustomerForm({ name: '', contact: '', address: '' });
                    }}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Edit Customer Modal */}
        {showEditCustomer && editingCustomer && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Edit Customer</h3>
              <form onSubmit={handleUpdateCustomer} className="space-y-4">
                <div>
                  <Label htmlFor="editCustomerName">Customer Name *</Label>
                  <Input
                    id="editCustomerName"
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="editCustomerContact">Contact Number</Label>
                  <Input
                    id="editCustomerContact"
                    value={customerForm.contact}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, contact: e.target.value }))}
                    placeholder="+91 XXXXXXXXXX"
                  />
                </div>
                <div>
                  <Label htmlFor="editCustomerAddress">Address</Label>
                  <Input
                    id="editCustomerAddress"
                    value={customerForm.address}
                    onChange={(e) => setCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-700 text-white">
                    Update Customer
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowEditCustomer(false);
                      setEditingCustomer(null);
                      setCustomerForm({ name: '', contact: '', address: '' });
                    }}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Add Plan Modal */}
        {showAddPlan && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Create Installment Plan</h3>
              <form onSubmit={handleAddPlan} className="space-y-4">
                <div>
                  <Label htmlFor="totalAmount">Total Amount *</Label>
                  <Input
                    id="totalAmount"
                    type="number"
                    value={planForm.total_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, total_amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="installmentAmount">Installment Amount *</Label>
                  <Input
                    id="installmentAmount"
                    type="number"
                    value={planForm.installment_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, installment_amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="frequency">Frequency</Label>
                  <select
                    id="frequency"
                    value={planForm.frequency}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, frequency: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="dueDay">Due Day (1-31)</Label>
                  <Input
                    id="dueDay"
                    type="number"
                    min="1"
                    max="31"
                    value={planForm.due_day}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, due_day: e.target.value }))}
                  />
                </div>
                <div>
                  <Label htmlFor="startDate">Start Date</Label>
                  <Input
                    id="startDate"
                    type="date"
                    value={planForm.start_date}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, start_date: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700 text-white">
                    Create Plan
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowAddPlan(false)}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Record Payment Modal */}
        {showRecordPayment && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Record Payment</h3>
              <form onSubmit={handleRecordPayment} className="space-y-4">
                <div>
                  <Label htmlFor="paymentAmount">Payment Amount *</Label>
                  <Input
                    id="paymentAmount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="paymentDate">Payment Date *</Label>
                  <Input
                    id="paymentDate"
                    type="date"
                    value={paymentForm.payment_date}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="paymentMethod">Payment Method</Label>
                  <select
                    id="paymentMethod"
                    value={paymentForm.payment_method}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="paymentNotes">Notes</Label>
                  <Input
                    id="paymentNotes"
                    value={paymentForm.notes}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700 text-white">
                    Record Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowRecordPayment(false)}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Edit Payment Modal */}
        {showEditPayment && editingPayment && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Edit Payment</h3>
              <form onSubmit={handleUpdatePayment} className="space-y-4">
                <div>
                  <Label htmlFor="editPaymentAmount">Payment Amount *</Label>
                  <Input
                    id="editPaymentAmount"
                    type="number"
                    step="0.01"
                    value={editPaymentForm.amount}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="editPaymentDate">Payment Date *</Label>
                  <Input
                    id="editPaymentDate"
                    type="date"
                    value={editPaymentForm.payment_date}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="editPaymentMethod">Payment Method</Label>
                  <select
                    id="editPaymentMethod"
                    value={editPaymentForm.payment_method}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="editPaymentNotes">Notes</Label>
                  <Input
                    id="editPaymentNotes"
                    value={editPaymentForm.notes}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-yellow-600 hover:bg-yellow-700 text-white">
                    Update Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowEditPayment(false)}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Add Pending Bill Modal - SIMPLIFIED */}
        {showAddDebit && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-2">Add Pending Bill</h3>
              <p className="text-sm text-gray-600 mb-4">
                Track customers who owe you money
              </p>
              <form onSubmit={handleAddDebit} className="space-y-4">
                {/* Total Amount */}
                <div>
                  <Label htmlFor="totalAmount">Total Bill Amount *</Label>
                  <Input
                    id="totalAmount"
                    type="number"
                    step="0.01"
                    value={debitForm.total_amount}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, total_amount: e.target.value }))}
                    placeholder="200000"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">Example: ₹2,00,000</p>
                </div>

                {/* Owed Amount */}
                <div>
                  <Label htmlFor="owedAmount">How Much They Still Owe *</Label>
                  <Input
                    id="owedAmount"
                    type="number"
                    step="0.01"
                    value={debitForm.owed_amount}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, owed_amount: e.target.value }))}
                    placeholder="10000"
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">Example: ₹10,000</p>
                </div>

                {/* Auto-calculated display */}
                {debitForm.total_amount && debitForm.owed_amount && (
                  <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                    <p className="text-sm text-green-900">
                      <strong>Already Paid:</strong> ₹{(parseFloat(debitForm.total_amount) - parseFloat(debitForm.owed_amount)).toLocaleString('en-IN')}
                    </p>
                  </div>
                )}

                {/* Due Date */}
                <div>
                  <Label htmlFor="dueDate">When Will They Pay? *</Label>
                  <Input
                    id="dueDate"
                    type="date"
                    value={debitForm.due_date}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, due_date: e.target.value }))}
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">Set reminder to call customer</p>
                </div>

                {/* Optional: Bill Details */}
                <div>
                  <Label htmlFor="description">Bill Details (Optional)</Label>
                  <textarea
                    id="description"
                    value={debitForm.description}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="Gold necklace, earrings..."
                    rows="2"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>

                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-purple-600 hover:bg-purple-700 text-white">
                    Save
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowAddDebit(false);
                      setDebitForm({
                        customer_id: selectedCustomer?.id || '',
                        total_amount: '', owed_amount: '', description: '', due_date: ''
                      });
                    }}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Debit Payment Modal */}
        {showDebitPayment && selectedDebit && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Record Debit Payment</h3>
              <div className="mb-4 p-3 bg-gray-50 rounded border">
                <p className="text-sm font-medium text-gray-900">{selectedDebit.description}</p>
                <p className="text-sm text-gray-600">
                  Remaining: ₹{(selectedDebit.debit_amount - selectedDebit.paid_amount).toLocaleString('en-IN')}
                </p>
              </div>
              <form onSubmit={handleDebitPayment} className="space-y-4">
                <div>
                  <Label htmlFor="debitPaymentAmount">Payment Amount *</Label>
                  <Input
                    id="debitPaymentAmount"
                    type="number"
                    step="0.01"
                    max={selectedDebit.debit_amount - selectedDebit.paid_amount}
                    value={debitPaymentForm.payment_amount}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="debitPaymentDate">Payment Date *</Label>
                  <Input
                    id="debitPaymentDate"
                    type="date"
                    value={debitPaymentForm.payment_date}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="debitPaymentMethod">Payment Method</Label>
                  <select
                    id="debitPaymentMethod"
                    value={debitPaymentForm.payment_method}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="debitPaymentNotes">Notes</Label>
                  <Input
                    id="debitPaymentNotes"
                    value={debitPaymentForm.notes}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="flex-1 bg-green-600 hover:bg-green-700 text-white">
                    Record Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowDebitPayment(false)}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Voucher Modal */}
        {showVoucherModal && generatedVoucher && voucherData && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-2xl p-6 bg-white dark:bg-gray-800 max-h-screen overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-semibold text-gray-900">Payment Voucher Generated! 🎉</h3>
                <Button
                  onClick={() => setShowVoucherModal(false)}
                  className="bg-gray-500 hover:bg-gray-600 text-white text-sm px-3 py-1"
                >
                  ✕
                </Button>
              </div>

              {/* Voucher Preview */}
              <div className="mb-6 text-center">
                <img 
                  src={generatedVoucher} 
                  alt="Payment Voucher" 
                  className="max-w-full h-auto border border-gray-300 rounded-lg shadow-lg"
                />
              </div>

              {/* Action Buttons */}
              <div className="space-y-4">
                {/* Enhanced WhatsApp Sharing */}
                <div className="bg-green-50 p-4 rounded-lg border border-green-200">
                  <Button
                    onClick={shareVoucherWhatsApp}
                    className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-4 text-lg"
                  >
                    <span className="flex items-center justify-center gap-3">
                      <span className="text-2xl">🖼️</span>
                      Smart Share Image
                      <span className="text-sm bg-green-800 px-3 py-1 rounded-full ml-2">
                        IMAGE ONLY
                      </span>
                    </span>
                  </Button>

                  <div className="mt-2 text-center">
                    <p className="text-sm text-green-700 font-medium">
                      📤 Select WhatsApp → Image ready to send!
                    </p>
                    <p className="text-xs text-green-600 mt-1">
                      No text, no download - Just the voucher image
                    </p>
                  </div>
                </div>

                {/* Alternative Methods */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="text-sm font-medium text-gray-700 mb-3">Alternative options:</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      onClick={async () => {
                        try {
                          await whatsappIntegration.copyImageToClipboard(generatedVoucher);
                          toast.success('📋 Image copied! Open WhatsApp and paste it in the customer chat.');
                        } catch (error) {
                          const link = document.createElement('a');
                          link.download = `${selectedCustomer.name}_receipt_${voucherData.receiptNo}.png`;
                          link.href = generatedVoucher;
                          link.click();
                          toast.success('Copy not supported. Image downloaded instead!');
                        }
                      }}
                      className="bg-purple-600 hover:bg-purple-700 text-white font-medium py-2 text-sm"
                    >
                      📋 Copy & Paste
                    </Button>
                    
                    <Button
                      onClick={() => {
                        const link = document.createElement('a');
                        link.download = `${selectedCustomer.name}_receipt_${voucherData.receiptNo}.png`;
                        link.href = generatedVoucher;
                        link.click();
                        toast.success('Voucher downloaded!');
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 text-sm"
                    >
                      💾 Download
                    </Button>
                  </div>
                </div>

                {!selectedCustomer?.contact && (
                  <p className="text-red-600 text-sm text-center">
                    ⚠️ Add customer contact number to enable WhatsApp sharing
                  </p>
                )}
              </div>
            </Card>
          </div>
        )}

        {/* Follow-up Date Modal */}
        {showFollowUpModal && followUpTarget && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white dark:bg-gray-800">
              <h3 className="text-lg font-semibold text-gray-900 mb-2">Set Follow-up Reminder</h3>
              <p className="text-sm text-gray-600 mb-4">
                Customer postponed payment? Set a follow-up date to call them again.
              </p>

              {followUpTarget.type === 'debit' && (
                <div className="mb-4 p-3 bg-purple-50 rounded border border-purple-200">
                  <p className="text-sm font-medium text-gray-900">
                    {followUpTarget.data.description || 'Pending Bill'}
                  </p>
                  <p className="text-sm text-gray-600">
                    Remaining: ₹{((followUpTarget.data.debit_amount || 0) - (followUpTarget.data.paid_amount || 0)).toLocaleString('en-IN')}
                  </p>
                  {followUpTarget.data.due_date && (
                    <p className="text-xs text-gray-500 mt-1">
                      Original due: {formatDate(followUpTarget.data.due_date)}
                    </p>
                  )}
                </div>
              )}

              {followUpTarget.type === 'plan' && (
                <div className="mb-4 p-3 bg-amber-50 rounded border border-amber-200">
                  <p className="text-sm font-medium text-gray-900">
                    Installment Plan - ₹{followUpTarget.data.installment_amount?.toLocaleString('en-IN')} / {followUpTarget.data.frequency}
                  </p>
                  <p className="text-sm text-gray-600">
                    Remaining: ₹{followUpTarget.data.remaining_amount?.toLocaleString('en-IN')}
                  </p>
                  {followUpTarget.data.next_due_date && (
                    <p className="text-xs text-gray-500 mt-1">
                      Original due: {formatDate(followUpTarget.data.next_due_date)}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <Label htmlFor="followUpDate">Follow-up Date *</Label>
                  <Input
                    id="followUpDate"
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    min={new Date().toISOString().split('T')[0]}
                    required
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Example: Customer said "I'll pay on 5th" - select that date
                  </p>
                </div>

                <div className="bg-blue-50 p-3 rounded border border-blue-200">
                  <p className="text-sm text-blue-800">
                    <strong>⏰ Reminder:</strong> You'll get a notification on this date between 11am-8pm IST to call the customer.
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button
                    onClick={handleSaveFollowUp}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    Set Reminder
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowFollowUpModal(false);
                      setFollowUpTarget(null);
                      setFollowUpDate('');
                    }}
                    className="flex-1 bg-gray-500 hover:bg-gray-600 text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        )}

      </div>

      {/* Accessible Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        onConfirm={confirmDialog.onConfirm}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
      />
    </div>
  );
};

export default CustomerInstallments;