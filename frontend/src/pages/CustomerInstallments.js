import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { get, post, put, del } from '../utils/api';
import { formatCurrency } from '../utils/numberToWords';
import { generateVoucherImage, generateWhatsAppLink } from '../utils/voucherGenerator';
import { API } from '../App';

const CustomerInstallments = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isStaff, token } = useAuth();
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerBalance, setCustomerBalance] = useState(null);
  const [installmentPlans, setInstallmentPlans] = useState([]);
  const [paymentReminders, setPaymentReminders] = useState([]);
  const [salesEntries, setSalesEntries] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Forms
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showAddTransaction, setShowAddTransaction] = useState(false);
  const [showAddInstallmentPlan, setShowAddInstallmentPlan] = useState(false);
  const [showDueReminders, setShowDueReminders] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState(null);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [generatedVoucher, setGeneratedVoucher] = useState(null);
  const [voucherData, setVoucherData] = useState(null);
  const [amountInWords, setAmountInWords] = useState('');

  const [customerForm, setCustomerForm] = useState({
    name: '',
    contact: '',
    address: ''
  });

  const [transactionForm, setTransactionForm] = useState({
    customer_id: '',
    transaction_type: 'credit',
    amount: '',
    description: ''
  });

  const [installmentForm, setInstallmentForm] = useState({
    customer_id: '',
    total_amount: '',
    installment_amount: '',
    frequency: 'monthly',
    due_day: '',
    start_date: ''
  });

  // No longer needed - using centralized API utility

  // Check access
  useEffect(() => {
    if (!isAdmin() && !isStaff()) {
      toast.error('Access denied. Admin or Staff privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin, isStaff]);

  // Fetch customers
  useEffect(() => {
    fetchCustomers();
    fetchDueReminders();
  }, []);

  const fetchCustomers = async () => {
    try {
      const response = await get('/customers');
      setCustomers(response.data);
    } catch (error) {
      console.error('Error fetching customers:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error('Failed to load customers');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const fetchCustomerData = async (customerId) => {
    try {
      const [balanceResponse, entriesResponse, plansResponse] = await Promise.all([
        get(`/customers/${customerId}/balance`),
        get(`/sales-entries/${customerId}`),
        get(`/installment-plans/${customerId}`)
      ]);
      
      setCustomerBalance(balanceResponse.data);
      setSalesEntries(entriesResponse.data);
      setInstallmentPlans(plansResponse.data);
    } catch (error) {
      console.error('Error fetching customer data:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error('Failed to load customer data');
      }
    }
  };

  const fetchDueReminders = async () => {
    try {
      const response = await get('/payment-reminders/due-today');
      setPaymentReminders(response.data);
    } catch (error) {
      console.error('Error fetching due reminders:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      }
    }
  };

  const handleCustomerSelect = async (customer) => {
    setSelectedCustomer(customer);
    setTransactionForm(prev => ({ ...prev, customer_id: customer.id }));
    setInstallmentForm(prev => ({ ...prev, customer_id: customer.id }));
    await fetchCustomerData(customer.id);
  };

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
      console.error('Error adding customer:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error(error.response?.data?.detail || 'Failed to add customer');
      }
    }
  };

  const handleAddTransaction = async (e) => {
    e.preventDefault();
    
    if (!transactionForm.customer_id || !transactionForm.amount || !transactionForm.description) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      const amount = parseFloat(transactionForm.amount);
      
      if (editingTransaction) {
        // Update existing transaction
        await put(`/sales-entries/${editingTransaction.id}`, {
          ...transactionForm,
          amount: amount
        });
        toast.success('Transaction updated successfully');
        setEditingTransaction(null);
      } else {
        // Add new transaction
        await post('/sales-entries', {
          ...transactionForm,
          amount: amount
        });
        toast.success('Transaction added successfully');
        
        // Generate voucher for debit transactions (payments received)
        if (transactionForm.transaction_type === 'debit') {
          // Calculate new remaining balance
          const newBalance = Math.max(0, customerBalance.balance - amount);
          generatePaymentVoucher(amount, newBalance);
        }
      }
      
      setTransactionForm({ 
        customer_id: selectedCustomer.id, 
        transaction_type: 'credit', 
        amount: '', 
        description: '' 
      });
      setAmountInWords('');
      setShowAddTransaction(false);
      
      // Refresh customer data
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      console.error('Error processing transaction:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error(error.response?.data?.detail || 'Failed to process transaction');
      }
    }
  };

  const handleAddInstallmentPlan = async (e) => {
    e.preventDefault();
    
    if (!installmentForm.customer_id || !installmentForm.total_amount || 
        !installmentForm.installment_amount || !installmentForm.due_day || 
        !installmentForm.start_date) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      const response = await post('/installment-plans', {
        ...installmentForm,
        total_amount: parseFloat(installmentForm.total_amount),
        installment_amount: parseFloat(installmentForm.installment_amount),
        due_day: parseInt(installmentForm.due_day)
      });
      
      toast.success('Installment plan created successfully');
      setInstallmentForm({ 
        customer_id: selectedCustomer.id, 
        total_amount: '', 
        installment_amount: '', 
        frequency: 'monthly', 
        due_day: '', 
        start_date: '' 
      });
      setShowAddInstallmentPlan(false);
      
      // Refresh customer data
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      console.error('Error creating installment plan:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error(error.response?.data?.detail || 'Failed to create installment plan');
      }
    }
  };

  const markReminderAsPaid = async (reminderId) => {
    try {
      await put(`/payment-reminders/${reminderId}/mark-paid`, {});
      toast.success('Reminder marked as paid');
      fetchDueReminders();
    } catch (error) {
      console.error('Error marking reminder as paid:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error('Failed to mark reminder as paid');
      }
    }
  };

  const handleEditTransaction = (entry) => {
    setEditingTransaction(entry);
    setTransactionForm({
      customer_id: entry.customer_id,
      transaction_type: entry.transaction_type,
      amount: entry.amount.toString(),
      description: entry.description
    });
    setShowAddTransaction(true);
  };

  const handleDeleteTransaction = async (entryId) => {
    if (!window.confirm('Are you sure you want to delete this transaction?')) return;
    
    try {
      await del(`/sales-entries/${entryId}`);
      toast.success('Transaction deleted successfully');
      await fetchCustomerData(selectedCustomer.id);
    } catch (error) {
      console.error('Error deleting transaction:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error('Failed to delete transaction');
      }
    }
  };

  const generatePaymentVoucher = async (paymentAmount, remainingBalance) => {
    try {
      const receiptNo = `NJ${Date.now()}`;
      const paymentData = {
        customerName: selectedCustomer.name,
        amountReceived: parseFloat(paymentAmount),
        remainingBalance: remainingBalance,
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

  const handleAmountChange = (e) => {
    const amount = e.target.value;
    setTransactionForm(prev => ({ ...prev, amount }));
    
    if (amount && !isNaN(amount)) {
      const { words } = formatCurrency(parseFloat(amount));
      setAmountInWords(words);
    } else {
      setAmountInWords('');
    }
  };

  const sendVoucherWhatsApp = () => {
    if (!selectedCustomer.contact || !voucherData) {
      toast.error('Customer contact number required');
      return;
    }

    const whatsappLink = generateWhatsAppLink(selectedCustomer.contact, generatedVoucher, voucherData);
    window.open(whatsappLink, '_blank');
    toast.success('WhatsApp opened with voucher message!');
  };

  const downloadVoucher = () => {
    if (!generatedVoucher) return;
    
    const link = document.createElement('a');
    link.download = `payment-voucher-${voucherData.receiptNo}.png`;
    link.href = generatedVoucher;
    link.click();
    toast.success('Voucher downloaded!');
  };

  const getBalanceStatus = (balance) => {
    if (balance > 0) return { text: 'Owes', color: 'text-red-600 bg-red-50 border-red-200' };
    if (balance < 0) return { text: 'Advance', color: 'text-green-600 bg-green-50 border-green-200' };
    return { text: 'Settled', color: 'text-gray-600 bg-gray-50 border-gray-200' };
  };

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('en-IN');
  };

  const getFrequencyText = (frequency) => {
    const frequencies = {
      'monthly': 'Monthly',
      'weekly': 'Weekly', 
      'yearly': 'Yearly'
    };
    return frequencies[frequency] || frequency;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
      <Header 
        title="Customer Installments & Reminders" 
        subtitle="Manage customer debt, installment plans & payment reminders" 
      />
      
      {/* Due Reminders Alert */}
      {paymentReminders.length > 0 && (
        <div className="container mx-auto px-4 py-2">
          <Card className="p-4 border-amber-300 bg-amber-50">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-lg font-semibold text-amber-800">
                🔔 Payment Reminders Due Today ({paymentReminders.length})
              </h3>
              <Button
                onClick={() => setShowDueReminders(!showDueReminders)}
                variant="outline"
                className="text-amber-700 border-amber-300"
              >
                {showDueReminders ? 'Hide' : 'View'}
              </Button>
            </div>
            
            {showDueReminders && (
              <div className="space-y-2">
                {paymentReminders.map((reminder) => (
                  <div key={reminder.id} className="flex justify-between items-center p-3 bg-white rounded-lg border border-amber-200">
                    <div>
                      <p className="font-medium text-gray-900">{reminder.customer_name}</p>
                      <p className="text-sm text-gray-600">₹{reminder.amount} due today</p>
                    </div>
                    <Button
                      onClick={() => markReminderAsPaid(reminder.id)}
                      className="bg-green-600 hover:bg-green-700 text-white text-sm"
                    >
                      Mark Paid
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
      
      <div className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Customer List */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-xl shadow-sm border border-amber-200 p-4">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold text-gray-900">Customers</h2>
                <Button
                  onClick={() => setShowAddCustomer(!showAddCustomer)}
                  className="bg-amber-600 hover:bg-amber-700 text-white text-sm px-3 py-1"
                >
                  Add Customer
                </Button>
              </div>

              {/* Add Customer Form */}
              {showAddCustomer && (
                <form onSubmit={handleAddCustomer} className="mb-4 p-4 bg-amber-50 rounded-lg border border-amber-200">
                  <div className="space-y-3">
                    <div>
                      <Label>Customer Name *</Label>
                      <Input
                        value={customerForm.name}
                        onChange={(e) => setCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                        placeholder="Enter customer name"
                        required
                      />
                    </div>
                    <div>
                      <Label>Contact</Label>
                      <Input
                        value={customerForm.contact}
                        onChange={(e) => setCustomerForm(prev => ({ ...prev, contact: e.target.value }))}
                        placeholder="Phone number"
                      />
                    </div>
                    <div>
                      <Label>Address</Label>
                      <Input
                        value={customerForm.address}
                        onChange={(e) => setCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                        placeholder="Customer address"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" className="bg-amber-600 hover:bg-amber-700 text-white">
                        Add
                      </Button>
                      <Button
                        type="button"
                        onClick={() => setShowAddCustomer(false)}
                        className="bg-gray-500 hover:bg-gray-600 text-white"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                </form>
              )}

              {/* Customer List */}
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {isLoading ? (
                  <div className="text-center py-4">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-amber-600 mx-auto"></div>
                  </div>
                ) : customers.length === 0 ? (
                  <p className="text-gray-500 text-center py-4">No customers found</p>
                ) : (
                  customers.map((customer) => (
                    <div
                      key={customer.id}
                      onClick={() => handleCustomerSelect(customer)}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        selectedCustomer?.id === customer.id 
                          ? 'bg-amber-100 border-amber-300' 
                          : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      <h3 className="font-medium text-gray-900">{customer.name}</h3>
                      {customer.contact && (
                        <p className="text-sm text-gray-600">{customer.contact}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Customer Details */}
          <div className="lg:col-span-2">
            {selectedCustomer ? (
              <div className="space-y-4">
                {/* Customer Info & Balance */}
                <Card className="p-6 border border-amber-200">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h2 className="text-xl font-bold text-gray-900">{selectedCustomer.name}</h2>
                      {selectedCustomer.contact && (
                        <p className="text-gray-600">📞 {selectedCustomer.contact}</p>
                      )}
                      {selectedCustomer.address && (
                        <p className="text-gray-600">📍 {selectedCustomer.address}</p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        onClick={() => setShowAddTransaction(!showAddTransaction)}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-sm"
                      >
                        Add Payment
                      </Button>
                      <Button
                        onClick={() => setShowAddInstallmentPlan(!showAddInstallmentPlan)}
                        className="bg-amber-600 hover:bg-amber-700 text-white text-sm"
                      >
                        Add Installment Plan
                      </Button>
                    </div>
                  </div>

                  {customerBalance && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="bg-red-50 p-4 rounded-lg border border-red-200">
                        <p className="text-sm text-red-700">Total Credit (Sales)</p>
                        <p className="text-xl font-bold text-red-800">₹{customerBalance.total_credit.toFixed(2)}</p>
                      </div>
                      <div className="bg-green-50 p-4 rounded-lg border border-green-200">
                        <p className="text-sm text-green-700">Total Payments</p>
                        <p className="text-xl font-bold text-green-800">₹{customerBalance.total_debit.toFixed(2)}</p>
                      </div>
                      <div className={`p-4 rounded-lg border ${getBalanceStatus(customerBalance.balance).color}`}>
                        <p className="text-sm">Net Balance</p>
                        <p className="text-xl font-bold">₹{Math.abs(customerBalance.balance).toFixed(2)}</p>
                        <p className="text-xs">{getBalanceStatus(customerBalance.balance).text}</p>
                      </div>
                    </div>
                  )}
                </Card>

                {/* Add Transaction Form */}
                {showAddTransaction && (
                  <Card className="p-6 border border-blue-200 bg-blue-50">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">
                      {editingTransaction ? 'Edit Transaction' : 'Add Payment/Transaction'}
                    </h3>
                    <form onSubmit={handleAddTransaction} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label>Transaction Type</Label>
                          <select
                            value={transactionForm.transaction_type}
                            onChange={(e) => setTransactionForm(prev => ({ ...prev, transaction_type: e.target.value }))}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="credit">Credit (Customer bought/owes)</option>
                            <option value="debit">Debit (Customer paid)</option>
                          </select>
                        </div>
                        <div>
                          <Label>Amount *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={transactionForm.amount}
                            onChange={handleAmountChange}
                            placeholder="Enter amount"
                            required
                          />
                          {amountInWords && (
                            <p className="text-sm text-green-700 mt-1 font-medium">
                              ₹ {amountInWords}
                            </p>
                          )}
                        </div>
                      </div>
                      <div>
                        <Label>Description *</Label>
                        <Input
                          value={transactionForm.description}
                          onChange={(e) => setTransactionForm(prev => ({ ...prev, description: e.target.value }))}
                          placeholder="Transaction description"
                          required
                        />
                      </div>
                      <div className="flex gap-3">
                        <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white">
                          {editingTransaction ? 'Update Transaction' : 'Add Transaction'}
                        </Button>
                        <Button
                          type="button"
                          onClick={() => {
                            setShowAddTransaction(false);
                            setEditingTransaction(null);
                            setAmountInWords('');
                          }}
                          className="bg-gray-500 hover:bg-gray-600 text-white"
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  </Card>
                )}

                {/* Add Installment Plan Form */}
                {showAddInstallmentPlan && (
                  <Card className="p-6 border border-amber-200 bg-amber-50">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">Create Installment Plan</h3>
                    <form onSubmit={handleAddInstallmentPlan} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label>Total Amount *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={installmentForm.total_amount}
                            onChange={(e) => setInstallmentForm(prev => ({ ...prev, total_amount: e.target.value }))}
                            placeholder="e.g., 300000"
                            required
                          />
                        </div>
                        <div>
                          <Label>Installment Amount *</Label>
                          <Input
                            type="number"
                            step="0.01"
                            value={installmentForm.installment_amount}
                            onChange={(e) => setInstallmentForm(prev => ({ ...prev, installment_amount: e.target.value }))}
                            placeholder="e.g., 50000"
                            required
                          />
                        </div>
                        <div>
                          <Label>Frequency</Label>
                          <select
                            value={installmentForm.frequency}
                            onChange={(e) => setInstallmentForm(prev => ({ ...prev, frequency: e.target.value }))}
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
                            max={installmentForm.frequency === 'monthly' ? '31' : '7'}
                            value={installmentForm.due_day}
                            onChange={(e) => setInstallmentForm(prev => ({ ...prev, due_day: e.target.value }))}
                            placeholder={installmentForm.frequency === 'monthly' ? 'Day of month (1-31)' : 'Day of week (1-7)'}
                            required
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Label>Start Date *</Label>
                          <Input
                            type="date"
                            value={installmentForm.start_date}
                            onChange={(e) => setInstallmentForm(prev => ({ ...prev, start_date: e.target.value }))}
                            required
                          />
                        </div>
                      </div>
                      <div className="flex gap-3">
                        <Button type="submit" className="bg-amber-600 hover:bg-amber-700 text-white">
                          Create Plan
                        </Button>
                        <Button
                          type="button"
                          onClick={() => setShowAddInstallmentPlan(false)}
                          className="bg-gray-500 hover:bg-gray-600 text-white"
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  </Card>
                )}

                {/* Installment Plans */}
                {installmentPlans.length > 0 && (
                  <Card className="p-6 border border-amber-200">
                    <h3 className="text-lg font-semibold text-gray-900 mb-4">Active Installment Plans</h3>
                    <div className="space-y-3">
                      {installmentPlans.map((plan) => (
                        <div key={plan.id} className="p-4 bg-amber-50 rounded-lg border border-amber-200">
                          <div className="flex justify-between items-start">
                            <div>
                              <p className="font-medium text-gray-900">
                                ₹{plan.installment_amount} {getFrequencyText(plan.frequency).toLowerCase()}
                              </p>
                              <p className="text-sm text-gray-600">
                                Total: ₹{plan.total_amount} • Due: Day {plan.due_day} • Started: {formatDate(plan.start_date)}
                              </p>
                            </div>
                            <span className="px-2 py-1 bg-green-100 text-green-800 text-xs rounded-full">
                              Active
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Transaction History */}
                <Card className="p-6 border border-amber-200">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">Transaction History</h3>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {salesEntries.length === 0 ? (
                      <p className="text-gray-500 text-center py-4">No transactions found</p>
                    ) : (
                      salesEntries.map((entry) => (
                        <div key={entry.id} className="flex justify-between items-center p-3 bg-gray-50 rounded-lg hover:bg-gray-100">
                          <div className="flex-1">
                            <p className="font-medium text-gray-900">{entry.description}</p>
                            <p className="text-sm text-gray-600">
                              {formatDate(entry.created_at)} • by {entry.created_by}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <p className={`font-bold ${entry.transaction_type === 'credit' ? 'text-red-600' : 'text-green-600'}`}>
                                {entry.transaction_type === 'credit' ? '+' : '-'}₹{entry.amount.toFixed(2)}
                              </p>
                              <p className="text-xs text-gray-500 capitalize">{entry.transaction_type}</p>
                            </div>
                            <div className="flex gap-1">
                              <Button
                                onClick={() => handleEditTransaction(entry)}
                                className="bg-blue-500 hover:bg-blue-600 text-white text-xs px-2 py-1 h-auto"
                              >
                                Edit
                              </Button>
                              <Button
                                onClick={() => handleDeleteTransaction(entry.id)}
                                className="bg-red-500 hover:bg-red-600 text-white text-xs px-2 py-1 h-auto"
                              >
                                Delete
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              </div>
            ) : (
              <Card className="p-6 border border-amber-200">
                <div className="text-center py-8">
                  <svg className="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <h3 className="text-lg font-medium text-gray-900 mb-2">Select a Customer</h3>
                  <p className="text-gray-500">Choose a customer from the list to manage their installment plans and payment reminders.</p>
                </div>
              </Card>
            )}
          </div>
        </div>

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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Button
                  onClick={sendVoucherWhatsApp}
                  className="bg-green-600 hover:bg-green-700 text-white font-medium py-3"
                  disabled={!selectedCustomer.contact}
                >
                  📱 Send via WhatsApp
                </Button>
                
                <Button
                  onClick={downloadVoucher}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-3"
                >
                  💾 Download Voucher
                </Button>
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
      </div>
    </div>
  );
};

export default CustomerInstallments;