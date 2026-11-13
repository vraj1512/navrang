/**
 * Customer List Component
 * Modern card-based customer selection with search and pagination
 */
import React from 'react';
import { Search, UserPlus, Edit2, Trash2, Users, RotateCcw, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import Pagination from '../Pagination';

const CustomerList = ({
  customers = [],  // Default to empty array
  selectedCustomer,
  loading,
  searchInput,
  searchTerm,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  showDeleted = false,
  onShowDeletedChange,
  onCustomerSelect,
  onAddCustomer,
  onEditCustomer,
  onDeleteCustomer,
  onRestoreCustomer,
  onForceDeleteCustomer,
  onSearch,
  onClearSearch,
  onSearchInputChange,
}) => {
  // Ensure customers is always an array
  const safeCustomers = Array.isArray(customers) ? customers : [];

  return (
    <Card className="overflow-hidden border-2 border-amber-100 dark:border-amber-900/30 shadow-xl">
      {/* Header with Gradient */}
      <div className="bg-[#B58A3A] p-6">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-white/15 p-3 rounded-xl">
              <Users className="h-6 w-6 text-white" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-white">Customers</h2>
              <p className="text-amber-50 text-sm">
                {totalItems} customer{totalItems !== 1 ? 's' : ''} total
              </p>
            </div>
          </div>
          <Button
            onClick={(e) => {
              // 🛡️ CRITICAL FIX V1: Prevent event propagation that could cause instant modal close
              e.preventDefault();
              e.stopPropagation();
              if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
              onAddCustomer();
            }}
            type="button"
            className="bg-white hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B] font-semibold shadow-lg hover:shadow-xl transition-colors duration-300 w-full lg:w-auto group"
          >
            <UserPlus className="h-5 w-5 mr-2 transition-transform" />
            Add New Customer
          </Button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-6 bg-muted">
        <form onSubmit={onSearch} className="flex gap-3 mb-4">
          <div className="flex-1 relative group">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 group-focus-within:text-[#9C7530] dark:group-focus-within:text-[#C89B4B] h-5 w-5 transition-colors" />
            <Input
              type="text"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder="Search by name or contact number..."
              className="pl-12 h-12 text-lg border-2 border-stone-200 dark:border-stone-600 focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] rounded-xl shadow-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            className="bg-[#B58A3A] text-white px-8 h-12 rounded-xl shadow-lg hover:shadow-xl transition-colors duration-300"
          >
            Search
          </Button>
          {searchTerm && (
            <Button
              type="button"
              variant="outline"
              onClick={onClearSearch}
              className="h-12 px-6 rounded-xl border-2 hover:bg-stone-100 dark:hover:bg-stone-700"
            >
              Clear
            </Button>
          )}
        </form>

        {/* Show Deleted Toggle */}
        <div className="flex items-center justify-between p-4 bg-white dark:bg-stone-800 rounded-xl border-2 border-stone-200 dark:border-stone-700">
          <div className="flex items-center gap-3">
            {showDeleted ? (
              <Eye className="h-5 w-5 text-destructive" />
            ) : (
              <EyeOff className="h-5 w-5 text-stone-500 dark:text-stone-400" />
            )}
            <div>
              <p className="font-semibold text-stone-900 dark:text-stone-100">
                {showDeleted ? 'Showing Deleted Customers' : 'Show Deleted Customers'}
              </p>
              <p className="text-sm text-stone-600 dark:text-stone-400">
                {showDeleted ? 'View and restore soft-deleted customers' : 'Toggle to view deleted customers'}
              </p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(e) => onShowDeletedChange(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-14 h-7 bg-stone-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-ring dark:peer-focus:ring-ring rounded-full peer dark:bg-stone-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[4px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-colors dark:border-stone-600 peer-checked:bg-destructive"></div>
          </label>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="p-12 text-center bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]">
          <div className="inline-flex items-center justify-center">
            <div className="relative">
              <div className="animate-spin rounded-full h-16 w-16 border-4 border-[#D9C9A8] dark:border-[#4A3D2A] border-t-amber-600"></div>
              <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2">
                <Users className="h-6 w-6 text-[#9C7530] dark:text-[#C89B4B]" />
              </div>
            </div>
          </div>
          <p className="mt-4 text-[#9C7530] dark:text-[#C89B4B] font-medium text-lg">Loading customers...</p>
        </div>
      )}

      {/* Customer Cards Grid */}
      {!loading && (
        <div className="p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
            {safeCustomers.map((customer) => {
              const isSelected = selectedCustomer?.id === customer.id;

              return (
                <div
                  key={customer.id}
                  className={`group relative overflow-hidden rounded-xl transition-colors duration-300 ${
                    customer.deleted_at
                      ? 'bg-[hsl(var(--destructive)/0.08)] border-3 border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] opacity-75'
                      : isSelected
                      ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-3 border-[#D9C9A8] dark:border-[#4A3D2A] shadow-2xl scale-105'
                      : 'bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:hover:border-[#4A3D2A] hover:shadow-xl hover:scale-102'
                  }`}
                >
                  {/* Deleted Badge */}
                  {customer.deleted_at && (
                    <div className="absolute top-2 left-2 px-3 py-1 bg-destructive text-white text-xs font-bold rounded-full shadow-lg z-10">
                      DELETED
                    </div>
                  )}

                  {/* Selection Indicator */}
                  {isSelected && !customer.deleted_at && (
                    <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#B58A3A]"></div>
                  )}

                  {/* Card Content */}
                  <div className="p-5">
                    <div className="flex justify-between items-start gap-3">
                      <button
                        onClick={() => onCustomerSelect(customer)}
                        className="flex-1 text-left group/button min-w-0 overflow-hidden"
                      >
                        <div className="flex items-center gap-2 mb-2">
                          {isSelected && (
                            <div className="flex-shrink-0 w-2 h-2 rounded-full bg-[#B58A3A] animate-pulse"></div>
                          )}
                          <p className={`font-bold text-lg truncate ${
                            isSelected
                              ? 'text-[#9C7530] dark:text-amber-100'
                              : 'text-stone-900 dark:text-stone-100 group-hover/button:text-[#9C7530] dark:button:text-[#C89B4B] dark:group-hover/button:text-[#9C7530] dark:button:text-[#C89B4B]'
                          }`}>
                            {customer.name}
                          </p>
                        </div>

                        {customer.contact && (
                          <div className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-400 mb-1 min-w-0">
                            <span className="text-base flex-shrink-0">📱</span>
                            <span className="font-medium truncate">{customer.contact}</span>
                          </div>
                        )}

                        {customer.address && (
                          <div className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-400 min-w-0">
                            <span className="text-base flex-shrink-0">📍</span>
                            <span className="truncate block" title={customer.address}>{customer.address}</span>
                          </div>
                        )}
                      </button>

                      {/* Action Buttons */}
                      <div className="flex gap-1.5 flex-shrink-0">
                        {customer.deleted_at ? (
                          // Deleted customer buttons
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onRestoreCustomer(customer.id);
                              }}
                              className="p-2.5 rounded-lg transition-colors duration-300 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] hover:bg-[hsl(var(--success)/0.08)] dark:hover:bg-[hsl(var(--success)/0.1)]"
                              title="Restore customer"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onForceDeleteCustomer(customer.id);
                              }}
                              className="p-2.5 rounded-lg transition-colors duration-300 bg-destructive text-white hover:bg-destructive shadow-md"
                              title="Permanently delete (cannot be undone)"
                            >
                              <AlertTriangle className="h-4 w-4" />
                            </button>
                          </>
                        ) : (
                          // Active customer buttons
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditCustomer(customer);
                              }}
                              className={`p-2.5 rounded-lg transition-colors duration-300 ${
                                isSelected
                                  ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-white hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] shadow-md'
                                  : 'bg-[#F1ECE3] dark:bg-muted text-[#5C4A3F] dark:text-[#CBBBA9] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] dark:hover:bg-muted'
                              }`}
                              title="Edit customer"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteCustomer(customer.id);
                              }}
                              className={`p-2.5 rounded-lg transition-colors duration-300 ${
                                isSelected
                                  ? 'bg-destructive text-white hover:bg-destructive shadow-md'
                                  : 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive dark:text-destructive hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)]'
                              }`}
                              title="Delete customer (soft delete)"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Hover Effect Gradient */}
                  <div className={`absolute inset-0 bg-[#B58A3A]   transition-colors duration-300 pointer-events-none ${
                    isSelected ? 'opacity-0' : ''
                  }`}></div>
                </div>
              );
            })}
          </div>

          {/* Empty State */}
          {safeCustomers.length === 0 && (
            <div className="text-center py-16 bg-muted rounded-xl border-2 border-dashed border-stone-300 dark:border-stone-600">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-stone-100 dark:bg-stone-700 mb-4">
                <Users className="h-10 w-10 text-stone-500 dark:text-stone-400" />
              </div>
              <p className="text-stone-600 dark:text-stone-400 text-lg font-medium">
                No customers found
                {searchTerm && (
                  <span className="block mt-2 text-[#9C7530] dark:text-[#C89B4B]">
                    matching "{searchTerm}"
                  </span>
                )}
              </p>
              {!searchTerm && (
                <Button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
                    onAddCustomer();
                  }}
                  type="button"
                  className="mt-6 bg-[#B58A3A] text-white shadow-lg"
                >
                  <UserPlus className="h-5 w-5 mr-2" />
                  Add Your First Customer
                </Button>
              )}
            </div>
          )}

          {/* Pagination */}
          {!loading && totalPages > 1 && (
            <div className="mt-6 pt-6 border-t-2 border-stone-200 dark:border-stone-700">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={totalItems}
                pageSize={pageSize}
                onPageChange={(page) => {}}
                loading={loading}
              />
            </div>
          )}
        </div>
      )}

      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(0, 0, 0, 0.05);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: linear-gradient(to bottom, #f59e0b, #ea580c);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: linear-gradient(to bottom, #d97706, #c2410c);
        }
      `}</style>
    </Card>
  );
};

export default CustomerList;
