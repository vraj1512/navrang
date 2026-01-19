import { useEffect } from 'react';
import useCustomerStore from '../store/customerStore';

/**
 * Custom hook for customer management
 * Encapsulates customer-related logic and provides clean API
 */
const useCustomers = () => {
  const {
    customers,
    selectedCustomer,
    searchQuery,
    currentPage,
    totalPages,
    totalItems,
    pageSize,
    isLoading,
    error,
    setSearchQuery,
    setCurrentPage,
    selectCustomer,
    clearSelectedCustomer,
    fetchCustomers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    reset,
  } = useCustomerStore();

  // Fetch customers on mount
  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  // Helper to refresh current page
  const refresh = () => {
    fetchCustomers(currentPage, searchQuery);
  };

  // Helper to reset search and go to page 1
  const resetSearch = () => {
    setSearchQuery('');
    setCurrentPage(1);
    fetchCustomers(1, '');
  };

  // Helper to change page
  const goToPage = (page) => {
    setCurrentPage(page);
    fetchCustomers(page, searchQuery);
  };

  // Helper to search
  const search = (query) => {
    setSearchQuery(query);
    setCurrentPage(1);
    fetchCustomers(1, query);
  };

  return {
    // State
    customers,
    selectedCustomer,
    searchQuery,
    currentPage,
    totalPages,
    totalItems,
    pageSize,
    isLoading,
    error,

    // Actions
    selectCustomer,
    clearSelectedCustomer,
    addCustomer,
    updateCustomer,
    deleteCustomer,

    // Helpers
    refresh,
    resetSearch,
    goToPage,
    search,
    reset,
  };
};

export default useCustomers;
