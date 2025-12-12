/**
 * Custom Hook for Customer Installments & Debits Data Management
 * Centralizes all API operations and state management
 */
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  get, post, put, del,
  createCustomerDebit, getCustomerDebits, updateCustomerDebit, deleteCustomerDebit,
  recordDebitPayment, getDebitPayments, updateInstallmentPayment, deleteInstallmentPayment
} from '../utils/api';

export const useCustomerData = () => {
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

  // Fetch customers with pagination
  const fetchCustomers = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString(),
        ...(searchTerm && { search: searchTerm })
      });

      const response = await get(`/customers?${params.toString()}`);

      if (response.data.items) {
        setCustomers(response.data.items);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else {
        setCustomers(response.data);
      }
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to load customers';
      toast.error(errorMsg);
      console.error('Failed to fetch customers:', error);
    } finally {
      setLoading(false);
      setIsLoading(false);
    }
  };

  // Fetch customer balance
  const fetchCustomerBalance = async (customerId) => {
    try {
      const response = await get(`/customers/${customerId}/balance`);
      setCustomerBalance(response.data);
    } catch (error) {
      console.error('Failed to fetch customer balance:', error);
    }
  };

  // Fetch installment plans
  const fetchInstallmentPlans = async (customerId) => {
    try {
      const response = await get(`/installment-plans?customer_id=${customerId}`);
      setInstallmentPlans(response.data);
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to load plans';
      toast.error(errorMsg);
      console.error('Failed to fetch installment plans:', error);
    }
  };

  // Fetch installment schedule
  const fetchInstallmentSchedule = async (planId) => {
    try {
      const response = await get(`/installment-plans/${planId}/schedule`);
      setInstallmentSchedule(response.data);
    } catch (error) {
      console.error('Failed to fetch installment schedule:', error);
    }
  };

  // Fetch installment payments
  const fetchInstallmentPayments = async (planId) => {
    try {
      const response = await get(`/installment-plans/${planId}/payments`);
      setInstallmentPayments(response.data);
    } catch (error) {
      console.error('Failed to fetch payments:', error);
    }
  };

  // Fetch customer debits
  const fetchCustomerDebits = async (customerId) => {
    try {
      const response = await getCustomerDebits(customerId);
      setCustomerDebits(response.data);
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to load debits';
      toast.error(errorMsg);
      console.error('Failed to fetch customer debits:', error);
    }
  };

  // Customer CRUD operations
  const addCustomer = async (customerData) => {
    try {
      const response = await post('/customers', customerData);
      await fetchCustomers();
      toast.success('Customer added successfully');
      return { success: true, data: response.data };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to add customer';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const updateCustomer = async (customerId, customerData) => {
    try {
      await put(`/customers/${customerId}`, customerData);
      await fetchCustomers();

      // Update selected customer if it's the one being edited
      if (selectedCustomer?.id === customerId) {
        setSelectedCustomer({ ...selectedCustomer, ...customerData });
      }

      toast.success('Customer updated successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to update customer';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const deleteCustomer = async (customerId) => {
    try {
      await del(`/customers/${customerId}`);

      // Clear selection if deleted customer was selected
      if (selectedCustomer?.id === customerId) {
        setSelectedCustomer(null);
        setInstallmentPlans([]);
        setCustomerDebits([]);
      }

      await fetchCustomers();
      toast.success('Customer deleted successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to delete customer';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  // Installment plan operations
  const addInstallmentPlan = async (planData) => {
    try {
      const response = await post('/installment-plans', planData);
      await fetchInstallmentPlans(planData.customer_id);
      toast.success('Installment plan created successfully');
      return { success: true, data: response.data };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to create plan';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const deletePlan = async (planId, customerId) => {
    try {
      await del(`/installment-plans/${planId}`);
      await fetchInstallmentPlans(customerId);

      if (selectedPlan?.id === planId) {
        setSelectedPlan(null);
        setInstallmentSchedule([]);
        setInstallmentPayments([]);
      }

      toast.success('Installment plan deleted successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to delete plan';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  // Payment operations
  const recordPayment = async (paymentData) => {
    try {
      const response = await post('/installment-payments', paymentData);
      await fetchInstallmentPlans(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);

      if (selectedPlan) {
        await fetchInstallmentSchedule(selectedPlan.id);
        await fetchInstallmentPayments(selectedPlan.id);
      }

      toast.success('Payment recorded successfully');
      return { success: true, data: response.data };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to record payment';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const updatePayment = async (paymentId, paymentData) => {
    try {
      await updateInstallmentPayment(paymentId, paymentData);

      if (selectedPlan) {
        await fetchInstallmentPayments(selectedPlan.id);
        await fetchInstallmentSchedule(selectedPlan.id);
      }

      await fetchInstallmentPlans(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);
      toast.success('Payment updated successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to update payment';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const deletePayment = async (paymentId) => {
    try {
      await deleteInstallmentPayment(paymentId);

      if (selectedPlan) {
        await fetchInstallmentPayments(selectedPlan.id);
        await fetchInstallmentSchedule(selectedPlan.id);
      }

      await fetchInstallmentPlans(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);
      toast.success('Payment deleted successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to delete payment';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  // Debit operations
  const addDebit = async (debitData) => {
    try {
      const response = await createCustomerDebit(debitData);
      await fetchCustomerDebits(debitData.customer_id);
      await fetchCustomerBalance(debitData.customer_id);
      toast.success('Pending bill added successfully');
      return { success: true, data: response.data };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to add pending bill';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const updateDebit = async (debitId, debitData) => {
    try {
      await updateCustomerDebit(debitId, debitData);
      await fetchCustomerDebits(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);
      toast.success('Pending bill updated successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to update pending bill';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const deleteDebit = async (debitId) => {
    try {
      await deleteCustomerDebit(debitId);
      await fetchCustomerDebits(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);
      toast.success('Pending bill deleted successfully');
      return { success: true };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to delete pending bill';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  const recordDebitPaymentOp = async (debitId, paymentData) => {
    try {
      const response = await recordDebitPayment(debitId, paymentData);
      await fetchCustomerDebits(selectedCustomer.id);
      await fetchCustomerBalance(selectedCustomer.id);
      toast.success('Payment recorded successfully');
      return { success: true, data: response.data };
    } catch (error) {
      const errorMsg = error.response?.data?.detail || 'Failed to record payment';
      toast.error(errorMsg);
      return { success: false, error: errorMsg };
    }
  };

  // Customer selection handler
  const handleCustomerSelect = async (customer) => {
    setSelectedCustomer(customer);
    await Promise.all([
      fetchCustomerBalance(customer.id),
      fetchInstallmentPlans(customer.id),
      fetchCustomerDebits(customer.id)
    ]);
  };

  // Plan selection handler
  const handlePlanSelect = async (plan) => {
    setSelectedPlan(plan);
    await Promise.all([
      fetchInstallmentSchedule(plan.id),
      fetchInstallmentPayments(plan.id)
    ]);
  };

  // Search handlers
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

  // Initial load
  useEffect(() => {
    fetchCustomers();
  }, [currentPage, searchTerm]);

  return {
    // State
    customers,
    selectedCustomer,
    customerBalance,
    installmentPlans,
    selectedPlan,
    installmentSchedule,
    installmentPayments,
    customerDebits,
    isLoading,
    loading,
    currentPage,
    totalPages,
    totalItems,
    pageSize,
    searchTerm,
    searchInput,

    // Setters
    setSelectedCustomer,
    setSelectedPlan,
    setCurrentPage,
    setSearchInput,
    setCustomerDebits,
    setInstallmentPlans,

    // Operations
    fetchCustomers,
    fetchCustomerBalance,
    fetchInstallmentPlans,
    fetchInstallmentSchedule,
    fetchInstallmentPayments,
    fetchCustomerDebits,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    addInstallmentPlan,
    deletePlan,
    recordPayment,
    updatePayment,
    deletePayment,
    addDebit,
    updateDebit,
    deleteDebit,
    recordDebitPayment: recordDebitPaymentOp,
    handleCustomerSelect,
    handlePlanSelect,
    handleSearch,
    handleClearSearch,
  };
};
