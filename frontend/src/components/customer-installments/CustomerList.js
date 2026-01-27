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
      <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 p-6">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-white/20 backdrop-blur-sm p-3 rounded-xl">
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
            className="bg-white hover:bg-amber-50 text-amber-700 font-semibold shadow-lg hover:shadow-xl transition-all duration-300 w-full lg:w-auto group"
          >
            <UserPlus className="h-5 w-5 mr-2 group-hover:scale-110 transition-transform" />
            Add New Customer
          </Button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-6 bg-gradient-to-br from-gray-50 to-white dark:from-gray-800 dark:to-gray-800/50">
        <form onSubmit={onSearch} className="flex gap-3 mb-4">
          <div className="flex-1 relative group">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-gray-400 group-focus-within:text-amber-500 h-5 w-5 transition-colors" />
            <Input
              type="text"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder="Search by name or contact number..."
              className="pl-12 h-12 text-lg border-2 border-gray-200 dark:border-gray-600 focus:border-amber-500 dark:focus:border-amber-500 rounded-xl shadow-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white px-8 h-12 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
          >
            Search
          </Button>
          {searchTerm && (
            <Button
              type="button"
              variant="outline"
              onClick={onClearSearch}
              className="h-12 px-6 rounded-xl border-2 hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              Clear
            </Button>
          )}
        </form>

        {/* Show Deleted Toggle */}
        <div className="flex items-center justify-between p-4 bg-white dark:bg-gray-800 rounded-xl border-2 border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3">
            {showDeleted ? (
              <Eye className="h-5 w-5 text-red-600" />
            ) : (
              <EyeOff className="h-5 w-5 text-gray-400" />
            )}
            <div>
              <p className="font-semibold text-gray-900 dark:text-gray-100">
                {showDeleted ? 'Showing Deleted Customers' : 'Show Deleted Customers'}
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-400">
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
            <div className="w-14 h-7 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-amber-300 dark:peer-focus:ring-amber-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all dark:border-gray-600 peer-checked:bg-red-600"></div>
          </label>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="p-12 text-center bg-gradient-to-br from-amber-50/50 to-orange-50/50 dark:from-gray-800/50 dark:to-gray-700/50">
          <div className="inline-flex items-center justify-center">
            <div className="relative">
              <div className="animate-spin rounded-full h-16 w-16 border-4 border-amber-200 border-t-amber-600"></div>
              <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2">
                <Users className="h-6 w-6 text-amber-600" />
              </div>
            </div>
          </div>
          <p className="mt-4 text-amber-700 dark:text-amber-400 font-medium text-lg">Loading customers...</p>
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
                  className={`group relative overflow-hidden rounded-xl transition-all duration-300 ${
                    customer.deleted_at
                      ? 'bg-gradient-to-br from-red-50 to-gray-100 dark:from-red-900/20 dark:to-gray-800 border-3 border-red-400 dark:border-red-600 opacity-75'
                      : isSelected
                      ? 'bg-gradient-to-br from-amber-100 via-orange-100 to-amber-50 dark:from-amber-900/40 dark:via-orange-900/30 dark:to-amber-800/20 border-3 border-amber-500 dark:border-amber-600 shadow-2xl scale-105'
                      : 'bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700 hover:border-amber-300 dark:hover:border-amber-600 hover:shadow-xl hover:scale-102'
                  }`}
                >
                  {/* Deleted Badge */}
                  {customer.deleted_at && (
                    <div className="absolute top-2 left-2 px-3 py-1 bg-red-600 text-white text-xs font-bold rounded-full shadow-lg z-10">
                      DELETED
                    </div>
                  )}

                  {/* Selection Indicator */}
                  {isSelected && !customer.deleted_at && (
                    <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600"></div>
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
                            <div className="flex-shrink-0 w-2 h-2 rounded-full bg-amber-500 animate-pulse"></div>
                          )}
                          <p className={`font-bold text-lg truncate ${
                            isSelected
                              ? 'text-amber-900 dark:text-amber-100'
                              : 'text-gray-900 dark:text-gray-100 group-hover/button:text-amber-700 dark:group-hover/button:text-amber-400'
                          }`}>
                            {customer.name}
                          </p>
                        </div>

                        {customer.contact && (
                          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 mb-1 min-w-0">
                            <span className="text-base flex-shrink-0">📱</span>
                            <span className="font-medium truncate">{customer.contact}</span>
                          </div>
                        )}

                        {customer.address && (
                          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 min-w-0">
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
                              className="p-2.5 rounded-lg transition-all duration-300 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/50"
                              title="Restore customer"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onForceDeleteCustomer(customer.id);
                              }}
                              className="p-2.5 rounded-lg transition-all duration-300 bg-red-600 text-white hover:bg-red-700 shadow-md"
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
                              className={`p-2.5 rounded-lg transition-all duration-300 ${
                                isSelected
                                  ? 'bg-blue-500 text-white hover:bg-blue-600 shadow-md'
                                  : 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50'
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
                              className={`p-2.5 rounded-lg transition-all duration-300 ${
                                isSelected
                                  ? 'bg-red-500 text-white hover:bg-red-600 shadow-md'
                                  : 'bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50'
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
                  <div className={`absolute inset-0 bg-gradient-to-br from-amber-500/0 to-orange-500/0 group-hover:from-amber-500/5 group-hover:to-orange-500/5 transition-all duration-300 pointer-events-none ${
                    isSelected ? 'opacity-0' : ''
                  }`}></div>
                </div>
              );
            })}
          </div>

          {/* Empty State */}
          {safeCustomers.length === 0 && (
            <div className="text-center py-16 bg-gradient-to-br from-gray-50 to-white dark:from-gray-800 dark:to-gray-800/50 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gray-100 dark:bg-gray-700 mb-4">
                <Users className="h-10 w-10 text-gray-400 dark:text-gray-500" />
              </div>
              <p className="text-gray-600 dark:text-gray-400 text-lg font-medium">
                No customers found
                {searchTerm && (
                  <span className="block mt-2 text-amber-600 dark:text-amber-400">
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
                  className="mt-6 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white shadow-lg"
                >
                  <UserPlus className="h-5 w-5 mr-2" />
                  Add Your First Customer
                </Button>
              )}
            </div>
          )}

          {/* Pagination */}
          {!loading && totalPages > 1 && (
            <div className="mt-6 pt-6 border-t-2 border-gray-200 dark:border-gray-700">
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
