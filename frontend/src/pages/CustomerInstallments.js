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

const CustomerInstallments = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff } = useAuth();
  
  // State management
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerBalance, setCustomerBalance] = useState(null);
  const [installmentPlans, setInstallmentPlans] = useState([]);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [installmentSchedule, setInstallmentSchedule] = useState([]);
  const [installmentPayments, setInstallmentPayments] = useState([]);
  const [customerDebits, setCustomerDebits] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Modal states
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [showEditPlan, setShowEditPlan] = useState(false);
  const [showRecordPayment, setShowRecordPayment] = useState(false);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [showScheduleView, setShowScheduleView] = useState(false);
  const [showEditPayment, setShowEditPayment] = useState(false);
  const [showAddDebit, setShowAddDebit] = useState(false);
  const [showDebitPayment, setShowDebitPayment] = useState(false);
  const [showCustomerDebits, setShowCustomerDebits] = useState(false);
  
  // Form states
  const [customerForm, setCustomerForm] = useState({
    name: '', contact: '', address: ''
  });
  
  const [planForm, setPlanForm] = useState({
    customer_id: '',
    total_amount: '',
    installment_amount: '',
    frequency: 'monthly',
    due_day: '',
    start_date: ''
  });
  
  const [paymentForm, setPaymentForm] = useState({
    plan_id: '',
    schedule_id: '',
    amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_type: 'regular',
    notes: ''
  });

  // Edit payment state
  const [editingPayment, setEditingPayment] = useState(null);
  const [editPaymentForm, setEditPaymentForm] = useState({
    amount: '',
    payment_date: '',
    payment_method: 'cash',
    notes: ''
  });

  // Customer debit states  
  const [debitForm, setDebitForm] = useState({
    customer_id: '',
    debit_amount: '',
    description: '',
    due_date: '',
    payment_method: 'cash'
  });

  const [debitPaymentForm, setDebitPaymentForm] = useState({
    payment_amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash',
    notes: ''
  });

  const [selectedDebit, setSelectedDebit] = useState(null);
  
  // Voucher state
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const [voucherData, setVoucherData] = useState(null);
  const [amountInWords, setAmountInWords] = useState('');

  // Access control
  useEffect(() => {
    if (!isAdmin() && !isStaff()) {
      toast.error('Access denied. Admin or Staff privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin, isStaff]);

  // Initial data fetch
  useEffect(() => {
    fetchCustomers();
  }, []);

  // API calls
  const fetchCustomers = async () => {
    try {
      const response = await get('/customers');
      setCustomers(response.data);
    } catch (error) {
      console.error('Error fetching customers:', error);
      handleApiError(error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchCustomerData = async (customerId) => {
    try {
      const [plansResponse] = await Promise.all([
        get(`/installment-plans/${customerId}`)
      ]);
      setInstallmentPlans(plansResponse.data);
    } catch (error) {
      console.error('Error fetching customer data:', error);
      handleApiError(error);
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
      handleApiError(error);
    }
  };

  // Error handling
  const handleApiError = (error) => {
    if (error.response?.status === 401) {
      toast.error('Session expired. Please login again.');
      navigate('/');
    } else {
      toast.error(error.response?.data?.detail || 'An error occurred');
    }
  };

  // Customer operations
  const handleAddCustomer = async (e) => {
    e.preventDefault();
    if (!customerForm.name) {
      toast.error('Customer name is required');
      return;
    }

    try {
      const response = await post('/customers', customerForm);
      toast.success('Customer added successfully');
      setCustomers(prev => [...prev, response.data]);
      setCustomerForm({ name: '', contact: '', address: '' });
      setShowAddCustomer(false);
    } catch (error) {
      handleApiError(error);
    }
  };

  const handleCustomerSelect = async (customer) => {
    setSelectedCustomer(customer);
    setPlanForm(prev => ({ ...prev, customer_id: customer.id }));
    setPaymentForm(prev => ({ ...prev, plan_id: '' }));
    setDebitForm(prev => ({ ...prev, customer_id: customer.id }));
    await fetchCustomerData(customer.id);
    await fetchCustomerDebits(customer.id);
    setSelectedPlan(null);
    setShowScheduleView(false);
  };

  // Installment plan operations
  const handleAddPlan = async (e) => {
    e.preventDefault();
    
    if (!planForm.customer_id || !planForm.total_amount || !planForm.installment_amount || 
        !planForm.due_day || !planForm.start_date) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      await post('/installment-plans', {
        ...planForm,
        total_amount: parseFloat(planForm.total_amount),
        installment_amount: parseFloat(planForm.installment_amount),
        due_day: parseInt(planForm.due_day)
      });
      
      toast.success('Installment plan created successfully');
      setPlanForm({
        customer_id: selectedCustomer.id,
        total_amount: '',
        installment_amount: '',
        frequency: 'monthly',
        due_day: '',
        start_date: ''
      });
      setShowAddPlan(false);
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  const handleEditPlan = async (e) => {
    e.preventDefault();
    
    try {
      await put(`/installment-plans/${selectedPlan.id}`, {
        total_amount: parseFloat(planForm.total_amount),
        installment_amount: parseFloat(planForm.installment_amount),
        frequency: planForm.frequency,
        due_day: parseInt(planForm.due_day),
        start_date: planForm.start_date
      });
      
      toast.success('Installment plan updated successfully');
      setShowEditPlan(false);
      setSelectedPlan(null);
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  const handleDeletePlan = async (planId) => {
    if (!window.confirm('Are you sure you want to delete this installment plan? This will remove all related schedules and payments.')) return;
    
    try {
      await del(`/installment-plans/${planId}`);
      toast.success('Installment plan deleted successfully');
      await fetchCustomerData(selectedCustomer.id);
      setSelectedPlan(null);
      setShowScheduleView(false);
    } catch (error) {
      handleApiError(error);
    }
  };

  // Payment operations
  const handleRecordPayment = async (e) => {
    e.preventDefault();
    
    if (!paymentForm.plan_id || !paymentForm.amount || !paymentForm.payment_date) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      const amount = parseFloat(paymentForm.amount);
      
      await post('/installment-payments', {
        ...paymentForm,
        amount: amount
      });
      
      toast.success('Payment recorded successfully');
      
      // Generate voucher
      await generatePaymentVoucher(amount);
      
      // Reset form
      setPaymentForm({
        plan_id: selectedPlan.id,
        schedule_id: '',
        amount: '',
        payment_date: new Date().toISOString().split('T')[0],
        payment_type: 'regular',
        notes: ''
      });
      setAmountInWords('');
      setShowRecordPayment(false);
      
      // Refresh data
      await fetchCustomerData(selectedCustomer.id);
      await fetchPlanDetails(selectedPlan.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  // Edit Payment operations
  const handleEditPayment = async (payment) => {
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
    
    if (!editingPayment || !editPaymentForm.amount || !editPaymentForm.payment_date) {
      toast.error('Please fill in all required fields');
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
      handleApiError(error);
    }
  };

  const handleDeletePayment = async (paymentId) => {
    if (!window.confirm('Are you sure you want to delete this payment?')) return;
    
    try {
      await deleteInstallmentPayment(paymentId);
      toast.success('Payment deleted successfully');
      
      // Refresh data
      await fetchCustomerData(selectedCustomer.id);
      await fetchPlanDetails(selectedPlan.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  // Customer Debit operations
  const fetchCustomerDebits = async (customerId) => {
    try {
      const response = await getCustomerDebits(customerId);
      setCustomerDebits(response.data);
    } catch (error) {
      console.error('Error fetching customer debits:', error);
      handleApiError(error);
    }
  };

  const handleAddDebit = async (e) => {
    e.preventDefault();
    
    if (!debitForm.customer_id || !debitForm.debit_amount || !debitForm.description) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      await createCustomerDebit({
        ...debitForm,
        debit_amount: parseFloat(debitForm.debit_amount)
      });
      
      toast.success('Customer debit added successfully');
      setDebitForm({
        customer_id: selectedCustomer.id,
        debit_amount: '',
        description: '',
        due_date: '',
        payment_method: 'cash'
      });
      setShowAddDebit(false);
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  const handleDebitPayment = async (e) => {
    e.preventDefault();
    
    if (!selectedDebit || !debitPaymentForm.payment_amount || !debitPaymentForm.payment_date) {
      toast.error('Please fill in all required fields');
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
        payment_amount: '',
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash',
        notes: ''
      });
      
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  const handleDeleteDebit = async (debitId) => {
    if (!window.confirm('Are you sure you want to delete this debit record?')) return;
    
    try {
      await deleteCustomerDebit(debitId);
      toast.success('Debit record deleted successfully');
      await fetchCustomerDebits(selectedCustomer.id);
    } catch (error) {
      handleApiError(error);
    }
  };

  // Voucher generation
  const generatePaymentVoucher = async (paymentAmount) => {
    try {
      const receiptNo = `NJ${Date.now()}`;
      const remainingBalance = selectedPlan.remaining_amount - paymentAmount;
      
      const paymentData = {
        customerName: selectedCustomer.name,
        amountReceived: paymentAmount,
        remainingBalance: Math.max(0, remainingBalance),
        date: new Date().toLocaleDateString('en-IN'),
        receiptNo: receiptNo
      };

      const voucherImageUrl = await generateVoucherImage(paymentData);
      setGeneratedVoucher(voucherImageUrl);
      setVoucherData(paymentData);
      setShowVoucherModal(true);
    } catch (error) {
      console.error('Error generating voucher:', error);
      toast.error('Failed to generate voucher');
    }
  };

  // Utility functions
  const handleAmountChange = (e) => {
    const amount = e.target.value;
    setPaymentForm(prev => ({ ...prev, amount }));
    
    if (amount && !isNaN(amount)) {
      const { words } = formatCurrency(parseFloat(amount));
      setAmountInWords(words);
    } else {
      setAmountInWords('');
    }
  };

  const sendVoucherWhatsApp = async () => {
    if (!selectedCustomer.contact || !voucherData) {
      toast.error('Customer contact number required');
      return;
    }

    if (!generatedVoucher) {
      toast.error('Please generate voucher first');
      return;
    }

    try {
      // Show loading state
      toast.loading('Opening WhatsApp...', { id: 'whatsapp-share', duration: 3000 });

      // Use the enhanced WhatsApp integration
      const result = await shareToWhatsApp(selectedCustomer.contact, generatedVoucher, voucherData);

      // Dismiss loading toast
      toast.dismiss('whatsapp-share');

      if (result.success) {
        // Show success message based on method used
        toast.success(result.message, { duration: 4000 });
        
        // Add helpful tips based on method
        if (result.method === 'native_complete') {
          // Perfect! Nothing more needed
        } else if (result.method === 'whatsapp_plus_clipboard') {
          toast.info('💡 Tip: Long press in WhatsApp chat and select "Paste" to add the image!', { duration: 6000 });
        } else if (result.method === 'whatsapp_plus_download') {
          toast.info('💡 Tip: Look in your downloads folder for the receipt image to share!', { duration: 6000 });
        }
      } else {
        // Fallback to basic method
        console.log('Enhanced WhatsApp sharing failed:', result.error);
        const whatsappLink = generateWhatsAppLink(selectedCustomer.contact, generatedVoucher, voucherData);
        window.open(whatsappLink, '_blank');
        downloadVoucherForWhatsApp(generatedVoucher, selectedCustomer.name, voucherData);
        toast.success('WhatsApp opened! Check downloads for the receipt image.');
      }
      
    } catch (error) {
      toast.dismiss('whatsapp-share');
      console.error('WhatsApp sharing error:', error);
      
      // Ultimate fallback
      const whatsappLink = generateWhatsAppLink(selectedCustomer.contact, generatedVoucher, voucherData);
      window.open(whatsappLink, '_blank');
      toast.error('WhatsApp sharing failed, opened with basic link. Please share image manually.');
    }
  };

  const downloadVoucher = () => {
    if (!generatedVoucher) return;
    
    const link = document.createElement('a');
    link.download = `payment-voucher-${voucherData.receiptNo}.png`;
    link.href = generatedVoucher;
    link.click();
    toast.success('Voucher downloaded!');
  };

  const copyImageToClipboard = async () => {
    if (!generatedVoucher) return;
    
    try {
      const result = await whatsappIntegration.copyImageToClipboard(generatedVoucher);
      if (result.success) {
        toast.success('📋 Image copied! Open WhatsApp and paste it in the customer chat.', { duration: 5000 });
        toast.info('💡 Tip: Open WhatsApp → Go to customer chat → Long press → Paste', { duration: 7000 });
      }
    } catch (error) {
      console.error('Copy failed:', error);
      // Fallback: download the image
      downloadVoucher();
      toast.success('Copy not supported on this device. Image downloaded instead!');
    }
  };

  const quickWhatsAppShare = () => {
    if (!selectedCustomer.contact || !voucherData) {
      toast.error('Customer contact required');
      return;
    }
    
    const result = whatsappIntegration.quickShareText(selectedCustomer.contact, voucherData);
    toast.success(result.message);
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN');
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'paid': return 'text-green-600 bg-green-50 border-green-200';
      case 'overdue': return 'text-red-600 bg-red-50 border-red-200';
      case 'partial': return 'text-yellow-600 bg-yellow-50 border-yellow-200';
      default: return 'text-blue-600 bg-blue-50 border-blue-200';
    }
  };

  const getPendingInstallments = (plan) => {
    const schedules = installmentSchedule.filter(s => 
      s.plan_id === plan.id && ['pending', 'overdue', 'partial'].includes(s.status)
    );
    return schedules;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
      <Header 
        title="Customer Installment Management" 
        subtitle="Professional installment tracking & payment system" 
      />
      
      <div className="container mx-auto px-2 sm:px-4 py-4 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
          
          {/* Customer List - Mobile: Full width, Desktop: 3 columns */}
          <div className="lg:col-span-3">
            <Card className="p-3 sm:p-4 border border-amber-200 shadow-sm">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-gray-900">Customers</h2>
                <Button
                  onClick={() => setShowAddCustomer(!showAddCustomer)}
                  className="bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm px-2 sm:px-3 py-1 w-full sm:w-auto"
                >
                  Add Customer
                </Button>
              </div>

              {/* Add Customer Form */}
              {showAddCustomer && (
                <form onSubmit={handleAddCustomer} className="mb-4 p-3 bg-amber-50 rounded-lg border border-amber-200 space-y-2">
                  <div>
                    <Label className="text-xs">Customer Name *</Label>
                    <Input
                      value={customerForm.name}
                      onChange={(e) => setCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="Enter customer name"
                      className="text-sm"
                      required
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Contact</Label>
                    <Input
                      value={customerForm.contact}
                      onChange={(e) => setCustomerForm(prev => ({ ...prev, contact: e.target.value }))}
                      placeholder="Phone number"
                      className="text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Address</Label>
                    <Input
                      value={customerForm.address}
                      onChange={(e) => setCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                      placeholder="Customer address"
                      className="text-sm"
                    />
                  </div>
                  <div className="flex gap-2 pt-2">
                    <Button type="submit" className="bg-amber-600 hover:bg-amber-700 text-white text-xs flex-1">
                      Add
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setShowAddCustomer(false)}
                      className="bg-gray-500 hover:bg-gray-600 text-white text-xs flex-1"
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              {/* Customer List */}
              <div className="space-y-2 max-h-64 sm:max-h-96 overflow-y-auto">
                {isLoading ? (
                  <div className="text-center py-4">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-amber-600 mx-auto"></div>
                  </div>
                ) : customers.length === 0 ? (
                  <p className="text-gray-500 text-center py-4 text-sm">No customers found</p>
                ) : (
                  customers.map((customer) => (
                    <div
                      key={customer.id}
                      onClick={() => handleCustomerSelect(customer)}
                      className={`p-2 sm:p-3 rounded-lg border cursor-pointer transition-colors ${
                        selectedCustomer?.id === customer.id 
                          ? 'bg-amber-100 border-amber-300' 
                          : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      <h3 className="font-medium text-gray-900 text-sm">{customer.name}</h3>
                      {customer.contact && (
                        <p className="text-xs text-gray-600">{customer.contact}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Main Content - Mobile: Full width, Desktop: 9 columns */}
          <div className="lg:col-span-9">
            {selectedCustomer ? (
              <div className="space-y-4">
                {/* Customer Info */}
                <Card className="p-3 sm:p-6 border border-amber-200">
                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-gray-900">{selectedCustomer.name}</h2>
                      {selectedCustomer.contact && (
                        <p className="text-gray-600 text-sm">📞 {selectedCustomer.contact}</p>
                      )}
                      {selectedCustomer.address && (
                        <p className="text-gray-600 text-sm">📍 {selectedCustomer.address}</p>
                      )}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button
                        onClick={() => setShowAddPlan(true)}
                        className="bg-amber-600 hover:bg-amber-700 text-white text-sm"
                      >
                        Create Installment Plan
                      </Button>
                      <Button
                        onClick={() => setShowAddDebit(true)}
                        className="bg-purple-600 hover:bg-purple-700 text-white text-sm"
                      >
                        Add Debit
                      </Button>
                      <Button
                        onClick={() => setShowCustomerDebits(!showCustomerDebits)}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm"
                      >
                        View Debits ({customerDebits.length})
                      </Button>
                    </div>
                  </div>
                </Card>

                {/* Installment Plans */}
                <Card className="p-3 sm:p-6 border border-amber-200">
                  <h3 className="text-base sm:text-lg font-semibold text-gray-900 mb-4">Installment Plans</h3>
                  
                  {installmentPlans.length === 0 ? (
                    <p className="text-gray-500 text-center py-8 text-sm">No installment plans found. Create one to get started.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                      {installmentPlans.map((plan) => (
                        <div key={plan.id} className="p-3 sm:p-4 bg-gray-50 rounded-lg border border-gray-200 hover:border-amber-300 transition-colors">
                          <div className="flex justify-between items-start mb-2">
                            <div className="flex-1">
                              <p className="font-medium text-gray-900 text-sm">Total: ₹{plan.total_amount.toLocaleString('en-IN')}</p>
                              <p className="text-xs text-gray-600">
                                ₹{plan.installment_amount.toLocaleString('en-IN')} / {plan.frequency}
                              </p>
                              <p className="text-xs text-gray-600">Due: Day {plan.due_day}</p>
                            </div>
                            <span className={`px-2 py-1 rounded-full text-xs ${
                              plan.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'
                            }`}>
                              {plan.is_active ? 'Active' : 'Completed'}
                            </span>
                          </div>
                          
                          <div className="mb-3">
                            <div className="flex justify-between text-xs text-gray-600 mb-1">
                              <span>Progress</span>
                              <span>₹{plan.paid_amount.toLocaleString('en-IN')} / ₹{plan.total_amount.toLocaleString('en-IN')}</span>
                            </div>
                            <div className="w-full bg-gray-200 rounded-full h-2">
                              <div 
                                className="bg-amber-600 h-2 rounded-full" 
                                style={{width: `${Math.min(100, (plan.paid_amount / plan.total_amount) * 100)}%`}}
                              ></div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              onClick={() => {
                                setSelectedPlan(plan);
                                setPaymentForm(prev => ({ ...prev, plan_id: plan.id }));
                                setShowRecordPayment(true);
                              }}
                              className="bg-green-600 hover:bg-green-700 text-white text-xs py-1"
                              disabled={!plan.is_active}
                            >
                              Record Payment
                            </Button>
                            <Button
                              onClick={() => {
                                setSelectedPlan(plan);
                                fetchPlanDetails(plan.id);
                                setShowScheduleView(true);
                              }}
                              className="bg-blue-600 hover:bg-blue-700 text-white text-xs py-1"
                            >
                              View Schedule
                            </Button>
                          </div>
                          
                          <div className="flex gap-2 mt-2">
                            <Button
                              onClick={() => {
                                setSelectedPlan(plan);
                                setPlanForm({
                                  customer_id: plan.customer_id,
                                  total_amount: plan.total_amount.toString(),
                                  installment_amount: plan.installment_amount.toString(),
                                  frequency: plan.frequency,
                                  due_day: plan.due_day.toString(),
                                  start_date: plan.start_date
                                });
                                setShowEditPlan(true);
                              }}
                              className="bg-yellow-600 hover:bg-yellow-700 text-white text-xs py-1 flex-1"
                            >
                              Edit
                            </Button>
                            <Button
                              onClick={() => handleDeletePlan(plan.id)}
                              className="bg-red-600 hover:bg-red-700 text-white text-xs py-1 flex-1"
                            >
                              Delete
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Customer Debits Section */}
                {showCustomerDebits && (
                  <Card className="p-3 sm:p-6 border border-purple-200 bg-purple-50">
                    <div className="flex flex-col sm:flex-row justify-between items-start mb-4 gap-2">
                      <h3 className="text-base sm:text-lg font-semibold text-gray-900">Customer Debits</h3>
                      <Button
                        onClick={() => setShowCustomerDebits(false)}
                        className="bg-gray-500 hover:bg-gray-600 text-white text-sm w-full sm:w-auto"
                      >
                        Close
                      </Button>
                    </div>

                    {customerDebits.length === 0 ? (
                      <p className="text-gray-500 text-center py-8 text-sm">No debit records found.</p>
                    ) : (
                      <div className="space-y-3">
                        {customerDebits.map((debit) => (
                          <div key={debit.id} className="p-3 bg-white rounded-lg border border-purple-200 hover:border-purple-300 transition-colors">
                            <div className="flex flex-col sm:flex-row justify-between items-start gap-2">
                              <div className="flex-1">
                                <p className="font-medium text-gray-900 text-sm">{debit.description}</p>
                                <p className="text-xs text-gray-600">
                                  Amount: ₹{debit.debit_amount.toLocaleString('en-IN')}
                                </p>
                                <p className="text-xs text-gray-600">
                                  Paid: ₹{debit.paid_amount.toLocaleString('en-IN')} | 
                                  Remaining: ₹{(debit.debit_amount - debit.paid_amount).toLocaleString('en-IN')}
                                </p>
                                {debit.due_date && (
                                  <p className="text-xs text-gray-600">Due: {formatDate(debit.due_date)}</p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 w-full sm:w-auto">
                                <span className={`px-2 py-1 rounded-full text-xs ${
                                  debit.paid_amount >= debit.debit_amount 
                                    ? 'bg-green-100 text-green-800' 
                                    : 'bg-red-100 text-red-800'
                                }`}>
                                  {debit.paid_amount >= debit.debit_amount ? 'Paid' : 'Pending'}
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
                                    className="bg-green-600 hover:bg-green-700 text-white text-xs px-2 py-1"
                                  >
                                    Pay
                                  </Button>
                                )}
                                <Button
                                  onClick={() => handleDeleteDebit(debit.id)}
                                  className="bg-red-600 hover:bg-red-700 text-white text-xs px-2 py-1"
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

                {/* Schedule View Modal */}
                {showScheduleView && selectedPlan && (
                  <Card className="p-3 sm:p-6 border border-blue-200 bg-blue-50">
                    <div className="flex flex-col sm:flex-row justify-between items-start mb-4 gap-2">
                      <h3 className="text-base sm:text-lg font-semibold text-gray-900">
                        Installment Schedule - {selectedPlan.customer_name}
                      </h3>
                      <Button
                        onClick={() => setShowScheduleView(false)}
                        className="bg-gray-500 hover:bg-gray-600 text-white text-sm w-full sm:w-auto"
                      >
                        Close
                      </Button>
                    </div>

                    <div className="space-y-2 max-h-64 sm:max-h-96 overflow-y-auto">
                      {installmentSchedule.map((schedule) => (
                        <div key={schedule.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3 bg-white rounded-lg border gap-2">
                          <div className="flex-1">
                            <p className="font-medium text-gray-900 text-sm">
                              Installment #{schedule.installment_number}
                            </p>
                            <p className="text-xs text-gray-600">
                              Due: {formatDate(schedule.due_date)} • ₹{schedule.due_amount.toLocaleString('en-IN')}
                            </p>
                            {schedule.paid_amount > 0 && (
                              <p className="text-xs text-green-600">
                                Paid: ₹{schedule.paid_amount.toLocaleString('en-IN')}
                              </p>
                            )}
                            {schedule.days_overdue > 0 && (
                              <p className="text-xs text-red-600">
                                {schedule.days_overdue} days overdue
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 w-full sm:w-auto">
                            <span className={`px-2 py-1 rounded-full text-xs border ${getStatusColor(schedule.status)}`}>
                              {schedule.status.charAt(0).toUpperCase() + schedule.status.slice(1)}
                            </span>
                            {schedule.status !== 'paid' && (
                              <Button
                                onClick={() => {
                                  setPaymentForm(prev => ({
                                    ...prev,
                                    plan_id: selectedPlan.id,
                                    schedule_id: schedule.id,
                                    amount: (schedule.due_amount - schedule.paid_amount).toString()
                                  }));
                                  setShowRecordPayment(true);
                                }}
                                className="bg-green-600 hover:bg-green-700 text-white text-xs px-2 py-1"
                              >
                                Pay
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Payment History */}
                    {installmentPayments.length > 0 && (
                      <div className="mt-6 pt-4 border-t border-blue-200">
                        <h4 className="text-sm font-semibold text-gray-900 mb-3">Payment History</h4>
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {installmentPayments.map((payment) => (
                            <div key={payment.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-2 bg-blue-100 rounded border gap-2">
                              <div className="flex-1">
                                <p className="text-sm font-medium text-gray-900">
                                  ₹{payment.amount.toLocaleString('en-IN')}
                                </p>
                                <p className="text-xs text-gray-600">
                                  {formatDate(payment.payment_date)} • {payment.payment_type}
                                </p>
                                {payment.notes && (
                                  <p className="text-xs text-gray-500">{payment.notes}</p>
                                )}
                              </div>
                              <div className="flex gap-1">
                                <Button
                                  onClick={() => handleEditPayment(payment)}
                                  className="bg-yellow-600 hover:bg-yellow-700 text-white text-xs px-2 py-1"
                                >
                                  Edit
                                </Button>
                                <Button
                                  onClick={() => handleDeletePayment(payment.id)}
                                  className="bg-red-600 hover:bg-red-700 text-white text-xs px-2 py-1"
                                >
                                  Delete
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                )}
              </div>
            ) : (
              <Card className="p-6 border border-amber-200">
                <div className="text-center py-8">
                  <svg className="w-12 h-12 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <h3 className="text-lg font-medium text-gray-900 mb-2">Select a Customer</h3>
                  <p className="text-gray-500">Choose a customer from the list to manage their installment plans and payments.</p>
                </div>
              </Card>
            )}
          </div>
        </div>

        {/* Add Plan Modal */}
        {showAddPlan && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Create Installment Plan</h3>
              <form onSubmit={handleAddPlan} className="space-y-4">
                <div>
                  <Label>Total Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={planForm.total_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, total_amount: e.target.value }))}
                    placeholder="e.g., 363000"
                    required
                  />
                </div>
                <div>
                  <Label>Installment Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={planForm.installment_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, installment_amount: e.target.value }))}
                    placeholder="e.g., 50000"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Frequency</Label>
                    <select
                      value={planForm.frequency}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, frequency: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                  <div>
                    <Label>Due Day *</Label>
                    <Input
                      type="number"
                      min="1"
                      max={planForm.frequency === 'monthly' ? '31' : '7'}
                      value={planForm.due_day}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, due_day: e.target.value }))}
                      placeholder="15"
                      required
                    />
                  </div>
                </div>
                <div>
                  <Label>Start Date *</Label>
                  <Input
                    type="date"
                    value={planForm.start_date}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, start_date: e.target.value }))}
                    required
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="bg-amber-600 hover:bg-amber-700 text-white flex-1">
                    Create Plan
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowAddPlan(false)}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Edit Plan Modal */}
        {showEditPlan && selectedPlan && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Edit Installment Plan</h3>
              <form onSubmit={handleEditPlan} className="space-y-4">
                <div>
                  <Label>Total Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={planForm.total_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, total_amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label>Installment Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={planForm.installment_amount}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, installment_amount: e.target.value }))}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Frequency</Label>
                    <select
                      value={planForm.frequency}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, frequency: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="weekly">Weekly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                  <div>
                    <Label>Due Day *</Label>
                    <Input
                      type="number"
                      min="1"
                      max={planForm.frequency === 'monthly' ? '31' : '7'}
                      value={planForm.due_day}
                      onChange={(e) => setPlanForm(prev => ({ ...prev, due_day: e.target.value }))}
                      required
                    />
                  </div>
                </div>
                <div>
                  <Label>Start Date *</Label>
                  <Input
                    type="date"
                    value={planForm.start_date}
                    onChange={(e) => setPlanForm(prev => ({ ...prev, start_date: e.target.value }))}
                    required
                  />
                </div>
                <div className="bg-yellow-50 p-3 rounded-lg text-sm">
                  <p className="text-yellow-800">
                    <strong>Note:</strong> Editing schedule details will regenerate unpaid installments.
                  </p>
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="bg-yellow-600 hover:bg-yellow-700 text-white flex-1">
                    Update Plan
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowEditPlan(false);
                      setSelectedPlan(null);
                    }}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Record Payment Modal */}
        {showRecordPayment && selectedPlan && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                Record Payment - {selectedCustomer.name}
              </h3>
              <form onSubmit={handleRecordPayment} className="space-y-4">
                <div>
                  <Label>Payment Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={paymentForm.amount}
                    onChange={handleAmountChange}
                    placeholder="Enter payment amount"
                    required
                  />
                  {amountInWords && (
                    <p className="text-sm text-green-700 mt-1 font-medium">
                      ₹ {amountInWords}
                    </p>
                  )}
                </div>
                <div>
                  <Label>Payment Date *</Label>
                  <Input
                    type="date"
                    value={paymentForm.payment_date}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label>Payment Type</Label>
                  <select
                    value={paymentForm.payment_type}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, payment_type: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  >
                    <option value="regular">Regular Payment</option>
                    <option value="advance">Advance Payment</option>
                    <option value="late">Late Payment</option>
                    <option value="partial">Partial Payment</option>
                  </select>
                </div>
                <div>
                  <Label>Notes (Optional)</Label>
                  <textarea
                    value={paymentForm.notes}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Additional notes about this payment"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 min-h-[60px]"
                  />
                </div>
                
                <div className="bg-blue-50 p-3 rounded-lg text-sm">
                  <p className="text-blue-800">
                    <strong>Plan Details:</strong><br/>
                    Total: ₹{selectedPlan.total_amount.toLocaleString('en-IN')}<br/>
                    Paid: ₹{selectedPlan.paid_amount.toLocaleString('en-IN')}<br/>
                    Remaining: ₹{selectedPlan.remaining_amount.toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button type="submit" className="bg-green-600 hover:bg-green-700 text-white flex-1">
                    Record Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowRecordPayment(false);
                      setAmountInWords('');
                    }}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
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
                <h3 className="text-xl font-semibold text-gray-900">
                  Payment Voucher Generated! 🎉
                </h3>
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
                  className="mx-auto border-2 border-amber-300 rounded-lg shadow-lg max-w-full h-auto"
                />
              </div>

              {/* Action Buttons */}
              <div className="space-y-4">
                {/* Primary WhatsApp Sharing - OKCredit Style */}
                <div className="bg-green-50 p-4 rounded-lg border border-green-200">
                  <Button
                    onClick={sendVoucherWhatsApp}
                    className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-4 text-lg relative"
                    disabled={!selectedCustomer.contact}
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
                    <p className="text-xs text-green-600 mt-1">
                      {whatsappIntegration.isMobile ? '📱 Mobile optimized - works like installed apps!' : '💻 Desktop version - opens WhatsApp Web'}
                    </p>
                  </div>
                </div>

                {/* Alternative Methods */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="text-sm font-medium text-gray-700 mb-3">Alternative sharing options:</p>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Button
                      onClick={copyImageToClipboard}
                      className="bg-purple-600 hover:bg-purple-700 text-white font-medium py-2 text-sm"
                      title="Copy image to clipboard for pasting in WhatsApp"
                    >
                      📋 Copy & Paste
                    </Button>
                    
                    <Button
                      onClick={downloadVoucher}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 text-sm"
                      title="Download image to share manually"
                    >
                      💾 Download
                    </Button>
                    
                    <Button
                      onClick={quickWhatsAppShare}
                      className="bg-gray-600 hover:bg-gray-700 text-white font-medium py-2 text-sm"
                      disabled={!selectedCustomer.contact}
                      title="Send only text message via WhatsApp"
                    >
                      💬 Text Only
                    </Button>
                  </div>
                </div>

                {/* Help Text */}
                <div className="bg-blue-50 p-3 rounded-lg border border-blue-200">
                  <p className="text-xs text-blue-700">
                    <strong>💡 How it works:</strong> The smart share button will open WhatsApp app directly on your device, 
                    navigate to the customer's contact, and include both the payment message and receipt image - 
                    just like OKCredit and other professional apps!
                  </p>
                </div>
              </div>

              {!selectedCustomer.contact && (
                <p className="text-red-600 text-sm mt-2 text-center">
                  ⚠️ Add customer contact number to enable WhatsApp sharing
                </p>
              )}

              <div className="mt-4 p-3 bg-amber-50 rounded-lg">
                <p className="text-sm text-amber-800">
                  <strong>Receipt Details:</strong><br/>
                  Customer: {voucherData.customerName}<br/>
                  Amount: ₹{voucherData.amountReceived.toLocaleString('en-IN')}<br/>
                  Remaining: {voucherData.remainingBalance === 0 ? 'FULLY PAID ✓' : `₹${voucherData.remainingBalance.toLocaleString('en-IN')}`}<br/>
                  Receipt No: {voucherData.receiptNo}
                </p>
              </div>
            </Card>
          </div>
        )}

        {/* Edit Payment Modal */}
        {showEditPayment && editingPayment && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Edit Payment</h3>
              <form onSubmit={handleUpdatePayment} className="space-y-4">
                <div>
                  <Label>Payment Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editPaymentForm.amount}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, amount: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label>Payment Date *</Label>
                  <Input
                    type="date"
                    value={editPaymentForm.payment_date}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label>Payment Method</Label>
                  <select
                    value={editPaymentForm.payment_method}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-yellow-500"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <Label>Notes</Label>
                  <textarea
                    value={editPaymentForm.notes}
                    onChange={(e) => setEditPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Payment notes"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-yellow-500 min-h-[60px]"
                  />
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="bg-yellow-600 hover:bg-yellow-700 text-white flex-1">
                    Update Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowEditPayment(false);
                      setEditingPayment(null);
                    }}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}

        {/* Add Debit Modal */}
        {showAddDebit && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Add Customer Debit</h3>
              <form onSubmit={handleAddDebit} className="space-y-4">
                <div>
                  <Label>Debit Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={debitForm.debit_amount}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, debit_amount: e.target.value }))}
                    placeholder="Enter debit amount"
                    required
                  />
                </div>
                <div>
                  <Label>Description *</Label>
                  <Input
                    value={debitForm.description}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="e.g., Gold purchase, Repair charges"
                    required
                  />
                </div>
                <div>
                  <Label>Due Date</Label>
                  <Input
                    type="date"
                    value={debitForm.due_date}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, due_date: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Payment Method</Label>
                  <select
                    value={debitForm.payment_method}
                    onChange={(e) => setDebitForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div className="flex gap-3">
                  <Button type="submit" className="bg-purple-600 hover:bg-purple-700 text-white flex-1">
                    Add Debit
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowAddDebit(false)}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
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
            <Card className="w-full max-w-md p-6 bg-white max-h-screen overflow-y-auto">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                Record Debit Payment - {selectedDebit.description}
              </h3>
              <form onSubmit={handleDebitPayment} className="space-y-4">
                <div>
                  <Label>Payment Amount *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={debitPaymentForm.payment_amount}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_amount: e.target.value }))}
                    placeholder="Enter payment amount"
                    required
                  />
                </div>
                <div>
                  <Label>Payment Date *</Label>
                  <Input
                    type="date"
                    value={debitPaymentForm.payment_date}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_date: e.target.value }))}
                    required
                  />
                </div>
                <div>
                  <Label>Payment Method</Label>
                  <select
                    value={debitPaymentForm.payment_method}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, payment_method: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  >
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <Label>Notes</Label>
                  <textarea
                    value={debitPaymentForm.notes}
                    onChange={(e) => setDebitPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Payment notes"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 min-h-[60px]"
                  />
                </div>
                
                <div className="bg-purple-50 p-3 rounded-lg text-sm">
                  <p className="text-purple-800">
                    <strong>Debit Details:</strong><br/>
                    Total: ₹{selectedDebit.debit_amount.toLocaleString('en-IN')}<br/>
                    Paid: ₹{selectedDebit.paid_amount.toLocaleString('en-IN')}<br/>
                    Remaining: ₹{(selectedDebit.debit_amount - selectedDebit.paid_amount).toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button type="submit" className="bg-green-600 hover:bg-green-700 text-white flex-1">
                    Record Payment
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowDebitPayment(false);
                      setSelectedDebit(null);
                    }}
                    className="bg-gray-500 hover:bg-gray-600 text-white flex-1"
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomerInstallments;