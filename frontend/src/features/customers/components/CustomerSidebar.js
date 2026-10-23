import React, { useState, useEffect } from 'react';
import { Search, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import useCustomerStore from '../store/customerStore';
import CustomerCard from './CustomerCard';
import Button from '../../../components/ui/ButtonCustom';
import Input from '../../../components/ui/InputV2';
import './CustomerSidebar.css';

const CustomerSidebar = ({ onAddCustomer }) => {
  const {
    customers,
    selectedCustomer,
    searchQuery,
    currentPage,
    totalPages,
    isLoading,
    setSearchQuery,
    setCurrentPage,
    selectCustomer,
    fetchCustomers,
  } = useCustomerStore();

  const [searchInput, setSearchInput] = useState(searchQuery);

  // Initial fetch
  useEffect(() => {
    fetchCustomers();
  }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchInput, setSearchQuery]);

  // Fetch when search changes
  useEffect(() => {
    if (searchQuery !== undefined) {
      fetchCustomers(1, searchQuery);
    }
  }, [searchQuery]);

  const handlePageChange = (newPage) => {
    setCurrentPage(newPage);
    fetchCustomers(newPage);
  };

  const handleCustomerSelect = (customer) => {
    selectCustomer(customer);
  };

  return (
    <div className="customer-sidebar">
      {/* Header */}
      <div className="customer-sidebar-header">
        <h2 className="customer-sidebar-title">Customers</h2>
        <Button
          size="sm"
          onClick={onAddCustomer}
          className="add-customer-btn"
        >
          <Plus className="w-4 h-4" />
          Add
        </Button>
      </div>

      {/* Search */}
      <div className="customer-sidebar-search">
        <div className="search-input-wrapper">
          <Search className="search-icon" />
          <input
            type="text"
            placeholder="Search customers..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="search-input"
          />
        </div>
      </div>

      {/* Customer List */}
      <div className="customer-list m-stagger">
        {isLoading ? (
          <div className="customer-list-loading">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="customer-card-skeleton" />
            ))}
          </div>
        ) : customers.length === 0 ? (
          <div className="customer-list-empty">
            <p>No customers found</p>
            {searchInput && (
              <button
                onClick={() => setSearchInput('')}
                className="clear-search-btn"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          customers.map((customer) => (
            <CustomerCard
              key={customer.id}
              customer={customer}
              isSelected={selectedCustomer?.id === customer.id}
              onClick={() => handleCustomerSelect(customer)}
            />
          ))
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="customer-sidebar-pagination">
          <Button
            variant="ghost"
            size="sm"
            disabled={currentPage === 1}
            onClick={() => handlePageChange(currentPage - 1)}
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="pagination-info">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={currentPage === totalPages}
            onClick={() => handlePageChange(currentPage + 1)}
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      )}
    </div>
  );
};

export default CustomerSidebar;
