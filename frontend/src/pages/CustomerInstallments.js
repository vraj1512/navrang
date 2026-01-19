import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useModal } from '../contexts/ModalContext';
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
import { Search, Grid, CalendarDays, LayoutGrid } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';

// 🎨 NEW: Smart Installment Components
import ProgressCard from '../components/installments/ProgressCard';
import DebitProgressCard from '../components/installments/DebitProgressCard';
import InstallmentCalendar from '../components/installments/InstallmentCalendar';

// Modular Components
import CustomerList from '../components/customer-installments/CustomerList';
import CustomerDetails from '../components/customer-installments/CustomerDetails';
import InstallmentPlansView from '../components/customer-installments/InstallmentPlansView';
import DebitManagement from '../components/customer-installments/DebitManagement';
import PaymentModals from '../components/customer-installments/PaymentModals';

// NEW: Modal Content Components (used with ModalContext)
import DebitPaymentContent from '../components/customer-installments/modal-contents/DebitPaymentContent';
import InstallmentPaymentContent from '../components/customer-installments/modal-contents/InstallmentPaymentContent';
import ReminderContent from '../components/customer-installments/modal-contents/ReminderContent';
import VoucherContent from '../components/customer-installments/modal-contents/VoucherContent';


const CustomerInstallments = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();
  const { openModal, closeModal } = useModal();
  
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
  const [activeTab, setActiveTab] = useState('installments'); // installments, debits, pending_bills
  const [viewMode, setViewMode] = useState('grid'); // 🎨 NEW: grid or calendar
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showEditCustomer, setShowEditCustomer] = useState(false);
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [showAddDebit, setShowAddDebit] = useState(false);
  const [showAddPendingBill, setShowAddPendingBill] = useState(false);
  const [showPendingBillPayment, setShowPendingBillPayment] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [planPaymentContext, setPlanPaymentContext] = useState(null);
  const [debitPaymentContext, setDebitPaymentContext] = useState(null);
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
  

  const [editPaymentForm, setEditPaymentForm] = useState({
    amount: '', payment_date: '', payment_type: 'regular', payment_method: 'cash', notes: ''
  });

  const [debitForm, setDebitForm] = useState({
    customer_id: '', total_amount: '', owed_amount: '', description: '', due_date: ''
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
  const [debitPaymentForm, setDebitPaymentForm] = useState({
    payment_amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    notes: ''
  });
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const [voucherData, setVoucherData] = useState(null);

  // 🔥 NEW MODAL SYSTEM - Using ModalContext (No more propagation issues!)
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  /**
   * Open Installment Payment Modal (NEW - Uses ModalContext)
   */
  const openInstallmentPaymentModal = (plan) => {
    console.log('🟢 Opening installment payment modal (NEW SYSTEM) for plan:', plan.id);

    // Initialize form state
    let paymentFormState = {
      plan_id: plan.id,
      amount: plan.installment_amount?.toString() || '',
      payment_date: new Date().toISOString().split('T')[0],
      payment_type: 'regular',
      payment_method: 'cash',
      notes: ''
    };

    const modalId = openModal(
      <InstallmentPaymentContent
        plan={plan}
        paymentForm={paymentFormState}
        onFormChange={(field, value) => {
          console.log(`📝 Form field changed: ${field} = ${value}`);
          paymentFormState = { ...paymentFormState, [field]: value };
        }}
        onSubmit={async () => {
          console.log('💰 Submitting installment payment:', paymentFormState);

          // Prevent double submission
          if (isSubmittingPayment) {
            console.log('⚠️ Already submitting payment, ignoring');
            return;
          }

          setIsSubmittingPayment(true);

          try {
            const response = await post('/installment-payments', paymentFormState);
            toast.success('✅ Payment recorded successfully!');

            // Close modal
            closeModal(modalId);

            // Refresh data
            await Promise.all([
              fetchInstallmentPlans(selectedCustomer.id),
              fetchCustomerBalance(selectedCustomer.id),
              fetchPlanDetails(plan.id)
            ]);

            // Generate voucher after successful payment
            try {
              console.log('🎫 Generating voucher for payment:', response.data);
              const planResponse = await get(`/installment-plans/${plan.id}`);
              const freshPlanData = planResponse.data;

              const voucherUrl = await generateVoucherImage(response.data, freshPlanData);

              // Open voucher modal
              openVoucherModal(voucherUrl, response.data, freshPlanData);
            } catch (voucherError) {
              console.error('❌ Voucher generation error:', voucherError);
              toast.error('Payment recorded but voucher generation failed. Check payment history.');
            }

          } catch (error) {
            console.error('❌ Payment error:', error);
            toast.error(error.response?.data?.detail || 'Failed to record payment');
          } finally {
            setIsSubmittingPayment(false);
          }
        }}
        onCancel={() => {
          console.log('❌ Installment payment cancelled');
          closeModal(modalId);
        }}
      />,
      {
        title: '💰 Record Installment Payment',
        size: 'md',
        closeOnBackdrop: false, // Prevent accidental closes
        showCloseButton: true
      }
    );
  };

  /**
   * Open Debit Payment Modal (NEW - Uses ModalContext)
   */
  const openDebitPaymentModal = (debit) => {
    console.log('🟢 Opening debit payment modal (NEW SYSTEM) for debit:', debit.id);

    // Initialize form state
    let debitPaymentFormState = {
      payment_amount: '',
      payment_date: new Date().toISOString().split('T')[0],
      payment_method: 'cash',
      notes: ''
    };

    const modalId = openModal(
      <DebitPaymentContent
        debit={debit}
        paymentForm={debitPaymentFormState}
        onFormChange={(field, value) => {
          console.log(`📝 Debit form field changed: ${field} = ${value}`);
          debitPaymentFormState = { ...debitPaymentFormState, [field]: value };
        }}
        onSubmit={async () => {
          console.log('💰 Submitting debit payment:', debitPaymentFormState);

          if (!debitPaymentFormState.payment_amount) {
            toast.error('Payment amount is required');
            return;
          }

          try {
            await recordDebitPayment(debit.id, debitPaymentFormState);
            toast.success('✅ Payment recorded successfully!');

            // Close modal
            closeModal(modalId);

            // Refresh data
            await Promise.all([
              fetchCustomerDebits(selectedCustomer.id),
              fetchCustomerBalance(selectedCustomer.id)
            ]);

          } catch (error) {
            console.error('❌ Debit payment error:', error);
            toast.error(error.response?.data?.detail || 'Failed to record payment');
          }
        }}
        onCancel={() => {
          console.log('❌ Debit payment cancelled');
          closeModal(modalId);
        }}
      />,
      {
        title: '💰 Record Debit Payment',
        size: 'md',
        closeOnBackdrop: false,
        showCloseButton: true
      }
    );
  };

  /**
   * Open Reminder Modal (NEW - Uses ModalContext)
   */
  const openReminderModal = (type, item) => {
    console.log('🟢 Opening reminder modal (NEW SYSTEM) for:', type, item.id);

    if (!item) {
      toast.error('Unable to open reminder - no data found');
      return;
    }

    // Normalize debit data if needed
    let normalizedItem = item;
    if (type === 'debit' && item.customer_debit_id) {
      normalizedItem = {
        ...item,
        id: item.customer_debit_id,
        _id: item.id || item._id,
      };
    }

    let reminderDateState = '';

    const modalId = openModal(
      <ReminderContent
        item={normalizedItem}
        itemType={type}
        reminderDate={reminderDateState}
        onDateChange={(newDate) => {
          console.log(`📅 Reminder date changed: ${newDate}`);
          reminderDateState = newDate;
        }}
        onSubmit={async () => {
          console.log('🔔 Setting reminder for:', type, reminderDateState);

          if (!reminderDateState) {
            toast.error('Please select a follow-up date');
            return;
          }

          try {
            const endpoint = type === 'debit'
              ? `/customer-debits/${normalizedItem.id}`
              : `/installment-plans/${normalizedItem.id}`;

            await put(endpoint, { follow_up_date: reminderDateState });
            toast.success(`✅ Reminder set for ${new Date(reminderDateState).toLocaleDateString('en-IN')}`);

            // Close modal
            closeModal(modalId);

            // Refresh data
            if (type === 'debit') {
              await fetchCustomerDebits(selectedCustomer.id);
            } else {
              await fetchInstallmentPlans(selectedCustomer.id);
            }

          } catch (error) {
            console.error('❌ Reminder error:', error);
            toast.error('Failed to set reminder');
          }
        }}
        onCancel={() => {
          console.log('❌ Reminder cancelled');
          closeModal(modalId);
        }}
      />,
      {
        title: '🔔 Set Follow-up Reminder',
        size: 'md',
        closeOnBackdrop: true,
        showCloseButton: true
      }
    );
  };

  /**
   * Open Voucher Modal (NEW - Uses ModalContext)
   */
  const openVoucherModal = (voucherUrl, paymentData, planData) => {
    console.log('🟢 Opening voucher modal (NEW SYSTEM)');

    const modalId = openModal(
      <VoucherContent
        voucherUrl={voucherUrl}
        onDownload={() => {
          console.log('📥 Downloading voucher');
          const link = document.createElement('a');
          link.href = voucherUrl;
          link.download = `payment-voucher-${Date.now()}.png`;
          link.click();
          toast.success('Voucher downloaded!');
        }}
        onShare={async () => {
          console.log('📤 Sharing voucher via WhatsApp');
          try {
            await shareToWhatsAppWithImage(voucherUrl, paymentData, planData);
            toast.success('Opening WhatsApp...');
          } catch (error) {
            console.error('❌ Share error:', error);
            toast.error('Failed to share voucher');
          }
        }}
        onClose={() => {
          console.log('❌ Voucher modal closed');
          closeModal(modalId);
        }}
      />,
      {
        title: 'Payment Voucher Generated! 🎉',
        size: 'lg',
        closeOnBackdrop: true,
        showCloseButton: true
      }
    );
  };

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

  // Start notification scheduler when component mounts
  useEffect(() => {
    // CRITICAL FIX #44: Capture schedulerId in closure to prevent memory leak
    let schedulerId = null;

    // Check reminders immediately
    if (customers.length > 0 && (installmentPlans.length > 0 || customerDebits.length > 0)) {
      checkAllReminders(installmentPlans, customerDebits, customers);

      // Start scheduler (checks every hour)
      schedulerId = startReminderScheduler(installmentPlans, customerDebits, customers);
      setReminderSchedulerId(schedulerId);
    }

    // Cleanup on unmount - use local variable, not state (prevents closure bug)
    return () => {
      if (schedulerId) {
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
        ...(searchTerm && { search: searchTerm }),
        ...(showDeleted && { include_deleted: 'true' })
      });

      const response = await get(`/customers?${params.toString()}`);

      // Handle paginated response - backend returns "customers" key
      if (response.data.customers) {
        setCustomers(response.data.customers);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else if (response.data.items) {
        // Legacy support for old "items" key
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

  const normalizeDebit = (debit) => {
    if (!debit) return null;
    const normalizedId = debit.id || debit._id;
    return {
      ...debit,
      id: normalizedId,
      _id: normalizedId,
    };
  };

  const fetchCustomerDebits = async (customerId, { silent = false } = {}) => {
    if (!customerId) {
      if (!silent) {
        toast.error('No customer selected.');
      }
      return [];
    }

    try {
      const response = await getCustomerDebits({ customer_id: customerId });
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
        debitsArray = response.data.items;
      } else if (Array.isArray(response.data)) {
        debitsArray = response.data;
      } else if (response.data && Array.isArray(response.data.data)) {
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
      const normalizedDebits = validDebits.map(normalizeDebit).filter(Boolean);
      setCustomerDebits(normalizedDebits);
      return normalizedDebits;
    } catch (error) {
      console.error('❌ Error fetching customer debits:', error);
      console.error('Error details:', error.response?.data);
      setCustomerDebits([]); // Always set to empty array on error
      if (!silent) {
        toast.error('Failed to load customer pending bills.');
      }
      return [];
    }
  };

  const fetchPlanDetails = async (planId) => {
    try {
      console.log('🔍 Fetching plan details for planId:', planId);
      const [scheduleResponse, paymentsResponse] = await Promise.all([
        get(`/installment-plans/${planId}/schedule`),
        get(`/installment-plans/${planId}/payments`)
      ]);
      console.log('📊 Payments API response:', paymentsResponse);
      console.log('📊 Payments data:', paymentsResponse.data);
      console.log('📊 Payments count:', paymentsResponse.data?.length || 0);

      setInstallmentSchedule(scheduleResponse.data);
      setInstallmentPayments(paymentsResponse.data);

      console.log('✅ Set installmentPayments state to:', paymentsResponse.data);
    } catch (error) {
      console.error('❌ Error fetching plan details:', error);
      console.error('❌ Error response:', error.response);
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
    // Payment form is now managed in modal context, not here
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
      title: 'Soft Delete Customer',
      description: `Are you sure you want to delete ${customerName}?\n\nThis is a SOFT DELETE - customer will be hidden but data preserved.\nYou can restore them later using "Show Deleted Customers" toggle.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/customers/${customerId}`);
          toast.success('Customer soft deleted successfully');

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

  const handleRestoreCustomer = (customerId) => {
    const customer = customers.find(c => c.id === customerId);
    const customerName = customer?.name || 'this customer';

    setConfirmDialog({
      open: true,
      title: 'Restore Customer',
      description: `Restore ${customerName}?\n\nCustomer will reappear in the active customer list with all their data intact.`,
      confirmText: 'Restore',
      confirmVariant: 'default',
      onConfirm: async () => {
        try {
          await post(`/customers/${customerId}/restore`, {});
          toast.success(`Customer ${customerName} restored successfully!`);

          // Refresh customer list
          await fetchCustomers();
        } catch (error) {
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
          const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to restore customer: ${errorMsg}`);
        }
      },
    });
  };

  const handleForceDeleteCustomer = (customerId) => {
    const customer = customers.find(c => c.id === customerId);
    const customerName = customer?.name || 'this customer';

    setConfirmDialog({
      open: true,
      title: '🔥 PERMANENT DELETE - DANGER ZONE',
      description: `⚠️ PERMANENTLY DELETE ${customerName}?\n\n🚨 THIS CANNOT BE UNDONE!\n\nThis will PERMANENTLY remove:\n- Customer record\n- All installment plans\n- All payment history\n- All pending bills\n- All reminders\n\nOnly use this for testing or data cleanup.\n\nType "DELETE" in the next confirmation to proceed.`,
      confirmText: 'Force Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/customers/${customerId}?force=true`);
          toast.success(`Customer ${customerName} permanently deleted`);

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
          toast.error(`Failed to force delete customer: ${errorMsg}`);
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

    if (!planPaymentContext?.form?.amount || !planPaymentContext?.form?.payment_date) {
      toast.error('Please fill all required fields');
      return;
    }

    setIsSubmittingPayment(true);

    let paymentResponse = null;

    try {
      // Record payment
      const response = await post('/installment-payments', {
        ...planPaymentContext.form,
        amount: parseFloat(planPaymentContext.form.amount)
      });

      paymentResponse = response;
      console.log('💰 Payment response:', response.data);

      toast.success('Payment recorded successfully!');

      // Close modal
      setPlanPaymentContext(null);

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
    // Use setTimeout to prevent click event propagation from closing the voucher modal
    if (paymentResponse) {
      setTimeout(async () => {
        try {
          console.log('🎫 Starting voucher generation after delay...');
          const planResponse = await get(`/installment-plans/${selectedPlan.id}`);
          const freshPlanData = planResponse.data;
          await generatePaymentVoucher(paymentResponse.data, freshPlanData);
        } catch (voucherError) {
          console.error('❌ Voucher generation error:', voucherError);
          toast.error('Payment successful, but voucher generation failed. Please try again from payment history.');
        }
      }, 600); // CRITICAL: Must be > modal protection time (500ms)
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
    // Modal visibility driven by editingPayment state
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
    if (!data) {
      toast.error('Unable to open reminder - no data found');
      return;
    }

    console.log('🟢 Reminder button clicked for', type, data.id || data._id);

    // ✅ Ensure debit data exists for follow-up modal
    if (type === 'debit') {
      const sourceDebit = (customerDebits || []).find(
        (debit) => debit.id === data.id || debit.id === data._id || debit._id === data.id || debit._id === data._id
      );

      if (!sourceDebit) {
        toast.error('Pending bill details not loaded yet. Please wait a moment.');
        console.warn('⚠️ Reminder requested but debit not found in state:', data);
        return;
      }

      // Normalize debit data (convert _id → id for consistency)
      const normalizedDebit = {
        ...sourceDebit,
        id: sourceDebit.id || sourceDebit._id,
        _id: sourceDebit.id || sourceDebit._id,
      };

      setFollowUpTarget({ type, data: normalizedDebit });
    } else {
      setFollowUpTarget({ type, data });
    }

    setFollowUpDate('');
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
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Header
        title="Customer Installments & Debits"
        subtitle="Manage customer payments, installments, and debt records for jewellery business"
      />

      <div className="container mx-auto px-4 py-6 space-y-6">

        {/* Customer Selection */}
        <CustomerList
          customers={customers}
          selectedCustomer={selectedCustomer}
          loading={loading}
          searchInput={searchInput}
          searchTerm={searchTerm}
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          showDeleted={showDeleted}
          onShowDeletedChange={setShowDeleted}
          onCustomerSelect={handleCustomerSelect}
          onAddCustomer={() => setShowAddCustomer(true)}
          onEditCustomer={handleEditCustomer}
          onDeleteCustomer={handleDeleteCustomer}
          onRestoreCustomer={handleRestoreCustomer}
          onForceDeleteCustomer={handleForceDeleteCustomer}
          onSearch={handleSearch}
          onClearSearch={handleClearSearch}
          onSearchInputChange={setSearchInput}
        />

        {/* Selected Customer Details */}
        {selectedCustomer && (
          <CustomerDetails
            customer={selectedCustomer}
            customerBalance={customerBalance}
            activeTab={activeTab}
            installmentCount={installmentPlans.length}
            debitCount={customerDebits?.length || 0}
            onTabChange={setActiveTab}
            onAddInstallment={() => setShowAddPlan(true)}
            onAddDebit={() => setShowAddDebit(true)}
          />
        )}

        {/* Content Based on Active Tab */}
        {selectedCustomer && (
          <>
            {/* Installments Tab */}
            {activeTab === 'installments' && (
              <InstallmentPlansView
                installmentPlans={installmentPlans}
                customerDebits={customerDebits}
                selectedPlan={selectedPlan}
                installmentPayments={installmentPayments}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                onPlanSelect={handlePlanSelect}
                onRecordPayment={(plan) => {
                  console.log('🟢 Pay Now clicked for plan:', plan);
                  // 🔥 NEW SYSTEM: No setTimeout needed!
                  setSelectedPlan(plan);
                  openInstallmentPaymentModal(plan);
                }}
                onSetFollowUp={(type, data) => {
                  console.log('🔔 Set Reminder clicked');
                  // 🔥 NEW SYSTEM: No setTimeout needed!
                  openReminderModal(type, data);
                }}
                onEditPayment={handleEditPayment}
                onDeletePayment={handleDeletePayment}
                onAddPlan={() => setShowAddPlan(true)}
                onDeletePlan={(plan) => {
                  setConfirmDialog({
                    open: true,
                    title: 'Delete Installment Plan',
                    description: `Are you sure you want to delete this installment plan?\n\nThis will also delete all payment history.\n\nThis action cannot be undone.`,
                    confirmText: 'Delete',
                    confirmVariant: 'destructive',
                    onConfirm: async () => {
                      try {
                        await del(`/installment-plans/${plan.id}`);
                        toast.success('Installment plan deleted successfully');
                        await fetchCustomerData(selectedCustomer.id);
                        if (selectedPlan?.id === plan.id) {
                          setSelectedPlan(null);
                          setInstallmentSchedule([]);
                          setInstallmentPayments([]);
                        }
                      } catch (error) {
                        const errorMsg = error.response?.data?.detail || 'Failed to delete plan';
                        toast.error(errorMsg);
                      }
                    },
                  });
                }}
                onDebitTabSwitch={() => setActiveTab('debits')}
                formatDate={formatDate}
              />
            )}

            {/* Debits Tab */}
            {activeTab === 'debits' && (
              <DebitManagement
                customerDebits={customerDebits}
                onRecordPayment={(debit) => {
                  if (!debit) {
                    toast.error('Payment data not available. Please refresh and try again.');
                    return;
                  }

                  const normalizedDebit = normalizeDebit(debit);

                  if (!normalizedDebit) {
                    toast.error('Unable to load payment details for this pending bill.');
                    return;
                  }

                  console.log('🟢 Pay button clicked for debit:', normalizedDebit.id);

                  // 🔥 NEW SYSTEM: Open modal directly
                  setSelectedDebit(normalizedDebit);
                  openDebitPaymentModal(normalizedDebit);
                }}
                onSetFollowUp={(debit) => {
                  console.log('🔔 Set Reminder clicked for debit');
                  if (!debit) {
                    toast.error('Unable to open follow-up reminder. Please refresh and try again.');
                    return;
                  }

                  const normalizedDebit = normalizeDebit(debit);

                  if (!normalizedDebit) {
                    toast.error('Pending bill data not available.');
                    return;
                  }

                  // Ensure debits state is populated
                  if (!customerDebits || customerDebits.length === 0) {
                    fetchCustomerDebits(selectedCustomer?.id, { silent: true });
                  }

                  console.log('🔔 Opening reminder modal for debit');
                  // 🔥 NEW SYSTEM: No setTimeout needed!
                  openReminderModal('debit', normalizedDebit);
                }}
                onDeleteDebit={handleDeleteDebit}
                onAddDebit={() => setShowAddDebit(true)}
              />
            )}
          </>
        )}

        {/* All Modals */}
        <PaymentModals
          // Customer modals
          showAddCustomer={showAddCustomer}
          showEditCustomer={showEditCustomer}
          customerForm={customerForm}
          editingCustomer={editingCustomer}
          onCustomerFormChange={(field, value) => setCustomerForm(prev => ({ ...prev, [field]: value }))}
          onAddCustomer={handleAddCustomer}
          onUpdateCustomer={handleUpdateCustomer}
          onCloseCustomerModals={() => {
            setShowAddCustomer(false);
            setShowEditCustomer(false);
            setEditingCustomer(null);
            setCustomerForm({ name: '', contact: '', address: '' });
          }}

          // Plan modals
          showAddPlan={showAddPlan}
          planForm={planForm}
          onPlanFormChange={(field, value) => setPlanForm(prev => ({ ...prev, [field]: value }))}
          onAddPlan={handleAddPlan}
          onCloseAddPlan={() => setShowAddPlan(false)}
          isSubmittingPlan={isSubmittingPlan}

          // Payment modals (Record Payment now handled by standalone modal)
          showRecordPayment={false}
          showEditPayment={!!editingPayment}
          paymentForm={planPaymentContext?.form}
          editPaymentForm={editPaymentForm}
          editingPayment={editingPayment}
          selectedPlan={selectedPlan}
          onPaymentFormChange={(field, value) => setPlanPaymentContext(prev => prev ? {...prev, form: {...prev.form, [field]: value}} : null)}
          onEditPaymentFormChange={(field, value) => setEditPaymentForm(prev => ({ ...prev, [field]: value }))}
          onRecordPayment={handleRecordPayment}
          onUpdatePayment={handleUpdatePayment}
          onClosePaymentModals={() => {
            setPlanPaymentContext(null);
            setEditingPayment(null);
          }}

          // Debit modals (only Add Debit - Payment modal handled separately now)
          showAddDebit={showAddDebit}
          showDebitPayment={false}  // PaymentModals component doesn't handle debit payments anymore
          debitForm={debitForm}
          debitPaymentForm={debitPaymentForm}
          selectedDebit={null}  // PaymentModals doesn't need this
          selectedCustomer={selectedCustomer}
          onDebitFormChange={(field, value) => setDebitForm(prev => ({ ...prev, [field]: value }))}
          onDebitPaymentFormChange={(field, value) => setDebitPaymentForm(prev => ({ ...prev, [field]: value }))}
          onAddDebit={handleAddDebit}
          onDebitPayment={handleDebitPayment}
          onCloseDebitModals={() => {
            setShowAddDebit(false);
            setDebitForm({
              customer_id: selectedCustomer?.id || '',
              total_amount: '', owed_amount: '', description: '', due_date: ''
            });
          }}

          // Voucher modal
          showVoucherModal={showVoucherModal}
          generatedVoucher={generatedVoucher}
          voucherData={voucherData}
          onCloseVoucherModal={() => setShowVoucherModal(false)}
          onShareVoucherWhatsApp={shareVoucherWhatsApp}

          // Follow-up modal (now handled by standalone modal)
          showFollowUpModal={false}
          followUpTarget={followUpTarget}
          followUpDate={followUpDate}
          onFollowUpDateChange={setFollowUpDate}
          onSaveFollowUp={handleSaveFollowUp}
          onCloseFollowUpModal={() => {
            setFollowUpTarget(null);
            setFollowUpDate('');
          }}
          formatDate={formatDate}
        />

        {/* STANDALONE MODALS - Completely isolated with event protection */}

        {/* Standalone Debit Payment Modal */}
        <DebitPaymentModal
          isOpen={!!selectedDebit}
          debit={selectedDebit}
          paymentForm={debitPaymentForm}
          onFormChange={(field, value) => {
            console.log(`📝 Debit payment form field changed: ${field} = ${value}`);
            setDebitPaymentForm(prev => ({ ...prev, [field]: value }));
          }}
          onSubmit={handleDebitPayment}
          onClose={() => {
            console.log('🔴 Closing debit payment modal');
            setSelectedDebit(null);
            setDebitPaymentForm({
              payment_amount: '',
              payment_date: new Date().toISOString().split('T')[0],
              payment_method: 'cash',
              notes: ''
            });
          }}
        />

        {/* Standalone Installment Payment Modal */}
        <InstallmentPaymentModal
          isOpen={!!planPaymentContext}
          plan={planPaymentContext?.plan}
          paymentForm={planPaymentContext?.form}
          onFormChange={(field, value) => {
            console.log(`📝 Installment payment form field changed: ${field} = ${value}`);
            setPlanPaymentContext(prev => prev ? {...prev, form: {...prev.form, [field]: value}} : null);
          }}
          onSubmit={handleRecordPayment}
          onClose={() => {
            console.log('🔴 Closing installment payment modal');
            setPlanPaymentContext(null);
          }}
        />

        {/* Standalone Reminder Modal */}
        <ReminderModal
          isOpen={!!followUpTarget}
          target={followUpTarget}
          followUpDate={followUpDate}
          onDateChange={(date) => {
            console.log(`📅 Follow-up date changed: ${date}`);
            setFollowUpDate(date);
          }}
          onSave={handleSaveFollowUp}
          onClose={() => {
            console.log('🔴 Closing reminder modal');
            setFollowUpTarget(null);
            setFollowUpDate('');
          }}
          formatDate={formatDate}
        />

      </div>

      {/* Accessible Confirmation Dialog */}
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
