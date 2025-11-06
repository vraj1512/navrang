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
import Pagination from '../components/Pagination';
import { Search } from 'lucide-react';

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
    payment_method: 'cash', notes: ''
  });

  const [editPaymentForm, setEditPaymentForm] = useState({
    amount: '', payment_date: '', payment_method: 'cash', notes: ''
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
      toast.error('Failed to load customers');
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
      toast.error('Failed to load customer data');
    }
  };

  const fetchCustomerDebits = async (customerId) => {
    try {
      const response = await getCustomerDebits({ customer_id: customerId });
      setCustomerDebits(response.data);
    } catch (error) {
      console.error('Error fetching customer debits:', error);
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
      toast.error('Failed to add customer');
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
      toast.error('Failed to update customer');
    }
  };

  const handleDeleteCustomer = async (customerId) => {
    if (!window.confirm('Are you sure you want to delete this customer? This will also delete all their installment plans and payment history.')) {
      return;
    }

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
      toast.error('Failed to delete customer');
    }
  };

  // Installment Operations
  const handleAddPlan = async (e) => {
    e.preventDefault();
    if (!planForm.total_amount || !planForm.installment_amount) {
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
      setShowAddPlan(false);
      toast.success('Installment plan created successfully');
      
      if (selectedCustomer) {
        await fetchCustomerData(selectedCustomer.id);
      }
    } catch (error) {
      toast.error('Failed to create installment plan');
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!paymentForm.amount || !paymentForm.payment_date) {
      toast.error('Please fill all required fields');
      return;
    }

    try {
      // Step 1: Record the payment
      const response = await post('/installment-payments', {
        ...paymentForm,
        amount: parseFloat(paymentForm.amount)
      });

      toast.success('Payment recorded successfully!');

      // Step 2: Close payment modal first
      setShowRecordPayment(false);

      // Step 3: Fetch FRESH plan data to get updated remaining amount
      const freshPlanResponse = await get(`/installment-plans/${selectedPlan.id}`);
      const freshPlanData = freshPlanResponse.data;

      console.log('Fresh plan data after payment:', freshPlanData);

      // Step 4: Generate voucher with FRESH data (correct remaining balance)
      await generatePaymentVoucher(response.data, freshPlanData);

      // Step 5: Refresh data in background
      if (selectedCustomer?.id) {
        fetchCustomerData(selectedCustomer.id);
      }
      if (selectedPlan?.id) {
        fetchPlanDetails(selectedPlan.id);
      }

    } catch (error) {
      console.error('Payment recording error:', error);
      toast.error('Failed to record payment');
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
      toast.error('Failed to update payment');
    }
  };

  const handleDeletePayment = async (paymentId) => {
    if (!window.confirm('Are you sure you want to delete this payment?')) return;
    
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
      toast.error('Failed to delete payment');
    }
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

      // Create the pending bill
      const debitResponse = await createCustomerDebit({
        customer_id: selectedCustomer.id,
        debit_amount: totalAmount,
        description: debitForm.description || 'Jewelry purchase',
        due_date: debitForm.due_date
      });

      // If they already paid something, record that payment
      if (alreadyPaid > 0) {
        await recordDebitPayment(debitResponse.data.id, {
          payment_amount: alreadyPaid,
          payment_date: new Date().toISOString().split('T')[0],
          payment_method: 'cash',
          notes: 'Initial payment'
        });
      }

      setDebitForm({
        customer_id: selectedCustomer?.id || '',
        total_amount: '', owed_amount: '', description: '', due_date: ''
      });
      setShowAddDebit(false);
      toast.success(`Pending bill saved! Customer owes ₹${owedAmount.toLocaleString('en-IN')}`);
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      console.error('Error adding pending bill:', error);
      toast.error('Failed to add pending bill');
    }
  };

  const handleDebitPayment = async (e) => {
    e.preventDefault();
    if (!debitPaymentForm.payment_amount) {
      toast.error('Payment amount is required');
      return;
    }

    try {
      await recordDebitPayment(selectedDebit.id, {
        payment_amount: parseFloat(debitPaymentForm.payment_amount),
        payment_date: debitPaymentForm.payment_date,
        payment_method: debitPaymentForm.payment_method,
        notes: debitPaymentForm.notes
      });
      
      toast.success('Debit payment recorded successfully');
      setShowDebitPayment(false);
      setSelectedDebit(null);
      setDebitPaymentForm({
        payment_amount: '', payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash', notes: ''
      });
      
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      toast.error('Failed to record debit payment');
    }
  };

  const handleDeleteDebit = async (debitId) => {
    if (!window.confirm('Are you sure you want to delete this debit record?')) return;
    
    try {
      await deleteCustomerDebit(debitId);
      toast.success('Debit record deleted successfully');
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      toast.error('Failed to delete debit record');
    }
  };

  // Voucher Operations - MANDATORY for WhatsApp sharing
  const generatePaymentVoucher = async (paymentData, freshPlanData = null) => {
    try {
      console.log('=== VOUCHER GENERATION START ===');
      console.log('Payment data:', paymentData);
      console.log('Fresh plan data:', freshPlanData);
      console.log('Selected customer:', selectedCustomer);

      // Use FRESH plan data if available, otherwise fall back to selectedPlan
      const planToUse = freshPlanData || selectedPlan;

      console.log('Plan data being used:', planToUse);
      console.log('Remaining amount from plan:', planToUse?.remaining_amount);

      // Get remaining balance from FRESH data
      const remainingBalance = planToUse?.remaining_amount || 0;

      const voucherInfo = {
        customerName: selectedCustomer?.name || 'Customer',
        amountReceived: paymentData.amount,
        date: paymentData.payment_date,
        receiptNo: `NJ${Date.now()}`,
        paymentMethod: paymentData.payment_method || 'cash',
        remainingBalance: remainingBalance
      };

      console.log('✅ Voucher info prepared:', voucherInfo);
      console.log('💰 Remaining Balance:', remainingBalance);
      console.log('Calling generateVoucherImage...');

      const voucherImage = await generateVoucherImage(voucherInfo);

      console.log('Voucher image generated:', voucherImage ? 'SUCCESS' : 'FAILED');

      if (!voucherImage) {
        throw new Error('Voucher image generation returned empty');
      }

      // Set voucher data and open modal
      setGeneratedVoucher(voucherImage);
      setVoucherData(voucherInfo);
      setShowVoucherModal(true);

      console.log('=== VOUCHER GENERATION SUCCESS ===');

    } catch (error) {
      console.error('=== VOUCHER GENERATION FAILED ===');
      console.error('Error details:', error);
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);

      toast.error('Failed to generate voucher: ' + error.message);
      throw error;
    }
  };

  const shareVoucherWhatsApp = async () => {
    if (!selectedCustomer.contact || !voucherData || !generatedVoucher) {
      toast.error('Customer contact number and voucher required');
      return;
    }

    try {
      console.log('🚀 Starting WhatsApp share (OKCredit style)...');

      // Create the message text
      const message = `*Payment Received - Navrang Jewellers*\n\nDear ${voucherData.customerName},\n\nWe have received your payment:\n💰 Amount: ₹${voucherData.amountReceived.toLocaleString('en-IN')}\n📅 Date: ${voucherData.date}\n\n${voucherData.remainingBalance === 0 ? '✅ Your account is now FULLY PAID!' : `💳 Remaining Balance: ₹${voucherData.remainingBalance.toLocaleString('en-IN')}`}\n\nThank you for your trust in Navrang Jewellers!`;

      // Clean phone number
      let cleanNumber = selectedCustomer.contact.replace(/\D/g, '');
      if (!cleanNumber.startsWith('91') && cleanNumber.length === 10) {
        cleanNumber = '91' + cleanNumber;
      }

      // METHOD 1: Try Web Share API (WORKS ON MOBILE - NO DOWNLOADS!)
      if (navigator.share) {
        try {
          console.log('✅ Web Share API available - using native share (OKCredit style)');

          // Convert base64 to blob
          const response = await fetch(generatedVoucher);
          const blob = await response.blob();
          const file = new File([blob], `Navrang_Receipt_${voucherData.receiptNo}.png`, { type: 'image/png' });

          const shareData = {
            title: 'Payment Receipt - Navrang Jewellers',
            text: message,
            files: [file]
          };

          // Check if files can be shared
          if (navigator.canShare && navigator.canShare(shareData)) {
            console.log('📱 Sharing with files support...');
            await navigator.share(shareData);
            toast.success('✅ Shared to WhatsApp successfully!');
            return;
          } else {
            console.log('⚠️ Files not supported, trying text only...');
            await navigator.share({ text: message });
            toast.success('✅ Message sent! Please attach the downloaded image manually.');
          }
        } catch (shareError) {
          if (shareError.name === 'AbortError') {
            console.log('❌ User cancelled share');
            return;
          }
          console.log('⚠️ Web Share failed:', shareError);
        }
      }

      // METHOD 2: Fallback - Open WhatsApp Web/App with message only
      console.log('📲 Using WhatsApp URL fallback...');
      const whatsappUrl = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(message)}`;

      // On mobile, try to open WhatsApp app first
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

      if (isMobile) {
        // Try app scheme first
        window.location.href = `whatsapp://send?phone=${cleanNumber}&text=${encodeURIComponent(message)}`;

        // Fallback to web after delay
        setTimeout(() => {
          window.open(whatsappUrl, '_blank');
        }, 1500);
      } else {
        window.open(whatsappUrl, '_blank');
      }

      toast.success('✅ WhatsApp opened! Please attach the voucher image from the voucher modal.');

    } catch (error) {
      console.error('❌ WhatsApp share error:', error);
      toast.error('Failed to share to WhatsApp');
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
    return Math.min((paid / total) * 100, 100);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600 mx-auto"></div>
          <p className="mt-4 text-amber-700 font-medium">Loading customer data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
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
                        ? 'bg-amber-100 border-amber-500 shadow-md'
                        : 'bg-white border-gray-200 hover:border-amber-300'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <button
                        onClick={() => handleCustomerSelect(customer)}
                        className="flex-1 text-left"
                      >
                        <p className="font-medium text-gray-900">{customer.name}</p>
                        {customer.contact && (
                          <p className="text-sm text-gray-600">📱 {customer.contact}</p>
                        )}
                      </button>
                      <div className="flex gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditCustomer(customer);
                          }}
                          className="p-1 text-blue-600 hover:bg-blue-100 rounded"
                          title="Edit customer"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomer(customer.id);
                          }}
                          className="p-1 text-red-600 hover:bg-red-100 rounded"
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
                  <div className="mt-3 p-3 bg-white rounded border">
                    <p className="text-sm font-medium text-gray-900">Account Balance</p>
                    <p className="text-lg font-bold text-amber-600">₹{customerBalance.balance?.toLocaleString('en-IN') || 0}</p>
                  </div>
                )}
              </div>

              {/* Tab Navigation */}
              <div className="flex flex-col gap-2 w-full lg:w-auto">
                <div className="flex bg-white rounded-lg p-1 border">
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
                    Pending Bills ({customerDebits.length})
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
                      <Card key={plan.id} className="p-4 border border-amber-200 hover:border-amber-300 transition-colors">
                        <div className="flex justify-between items-start mb-3">
                          <div>
                            <p className="font-medium text-gray-900">₹{plan.total_amount?.toLocaleString('en-IN')}</p>
                            <p className="text-sm text-gray-600">
                              ₹{plan.installment_amount?.toLocaleString('en-IN')} / {plan.frequency}
                            </p>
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

                        <div className="flex gap-2">
                          <Button
                            onClick={() => handlePlanSelect(plan)}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 text-white text-sm"
                          >
                            View Details
                          </Button>
                          {plan.is_active && (
                            <Button
                              onClick={() => {
                                setPaymentForm(prev => ({ ...prev, plan_id: plan.id }));
                                setShowRecordPayment(true);
                              }}
                              className="flex-1 bg-green-600 hover:bg-green-700 text-white text-sm"
                            >
                              Add Payment
                            </Button>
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
                            <div key={payment.id} className="p-3 bg-white rounded border flex justify-between items-center">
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
                                  onClick={() => handleDeletePayment(payment.id)}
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

                {customerDebits.length === 0 ? (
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
                    {customerDebits.map((debit) => (
                      <div key={debit.id} className="p-4 bg-white rounded-lg border border-purple-200 hover:border-purple-300 transition-colors">
                        <div className="flex flex-col lg:flex-row justify-between items-start gap-3">
                          <div className="flex-1">
                            <p className="font-medium text-gray-900">{debit.description}</p>
                            <p className="text-sm text-gray-600 mt-1">
                              Total: ₹{debit.debit_amount?.toLocaleString('en-IN')} | 
                              Paid: ₹{debit.paid_amount?.toLocaleString('en-IN')} | 
                              Remaining: ₹{(debit.debit_amount - debit.paid_amount)?.toLocaleString('en-IN')}
                            </p>
                            {debit.due_date && (
                              <p className="text-sm text-gray-600">Due: {formatDate(debit.due_date)}</p>
                            )}
                            
                            {/* Progress Bar */}
                            <div className="mt-2">
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-purple-500 h-2 rounded-full transition-all"
                                  style={{ width: `${calculateProgress(debit.paid_amount || 0, debit.debit_amount)}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-1 rounded-full text-xs ${getStatusColor(debit.status)}`}>
                              {debit.status}
                            </span>
                            
                            {debit.paid_amount < debit.debit_amount && (
                              <Button
                                onClick={() => {
                                  setSelectedDebit(debit);
                                  setDebitPaymentForm(prev => ({
                                    ...prev,
                                    payment_amount: (debit.debit_amount - debit.paid_amount).toString()
                                  }));
                                  setShowDebitPayment(true);
                                }}
                                className="bg-green-600 hover:bg-green-700 text-white text-sm"
                              >
                                Record Payment
                              </Button>
                            )}
                            
                            <Button
                              onClick={() => handleDeleteDebit(debit.id)}
                              className="bg-red-500 hover:bg-red-600 text-white text-sm"
                            >
                              Delete
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-md p-6 bg-white">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Record Payment</h3>
              <form onSubmit={handleRecordPayment} className="space-y-4">
                <div>
                  <Label htmlFor="paymentAmount">Payment Amount *</Label>
                  <Input
                    id="paymentAmount"
                    type="number"
                    step="0.01"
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-md p-6 bg-white">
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
            <Card className="w-full max-w-2xl p-6 bg-white max-h-screen overflow-y-auto">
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
                    disabled={!selectedCustomer?.contact}
                  >
                    <span className="flex items-center justify-center gap-3">
                      <span className="text-2xl">📱</span>
                      Share to WhatsApp
                      <span className="text-sm bg-green-800 px-3 py-1 rounded-full ml-2">
                        SMART SHARE
                      </span>
                    </span>
                  </Button>
                  
                  <div className="mt-2 text-center">
                    <p className="text-sm text-green-700 font-medium">
                      🚀 Opens WhatsApp app directly with message + image (like OKCredit)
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

      </div>
    </div>
  );
};

export default CustomerInstallments;