import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { get, del } from '../utils/api';
import ConfirmDialog from '../components/ConfirmDialog';

const DataManagement = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAdmin } = useAuth();

  // Collection data
  const [selectedCollection, setSelectedCollection] = useState('customers');
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({});
  const [highlightedEntryId, setHighlightedEntryId] = useState(null);
  const highlightedRef = useRef(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 20;

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  // Access control - Admin only!
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin only.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin]);

  // Handle URL parameters (from R2 Image Manager)
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const entryId = searchParams.get('entry_id');

    if (entryId) {
      setHighlightedEntryId(entryId);
      setSelectedCollection('jewellery-entries');
      toast.info('Showing entry from R2 Image Manager');
    }
  }, [location.search]);

  // Scroll to highlighted entry
  useEffect(() => {
    if (highlightedEntryId && highlightedRef.current) {
      setTimeout(() => {
        highlightedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 500);
    }
  }, [highlightedEntryId, entries]);

  // Available collections
  const collections = [
    { key: 'customers', name: 'Customers', endpoint: '/customers' },
    { key: 'suppliers', name: 'Suppliers', endpoint: '/suppliers' },
    { key: 'customer-debits', name: 'Pending Bills', endpoint: '/customer-debits' },
    { key: 'jewellery-entries', name: 'Jewellery Inventory', endpoint: '/jewellery-entries' },
    { key: 'settlements', name: 'Settlements', endpoint: '/settlements' },
    { key: 'users', name: 'Users (⚠️ Careful!)', endpoint: '/users' },
  ];

  // Fetch data when collection or page changes
  useEffect(() => {
    if (selectedCollection) {
      fetchData();
    }
  }, [selectedCollection, currentPage]);

  // 🎯 NEW: Export Functions
  const handleExportCustomers = async () => {
    try {
      const response = await get('/exports/customers/csv', { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customers_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success("Customers exported successfully!");
    } catch (error) {
      console.error("Error exporting customers:", error);
      toast.error("Failed to export customers");
    }
  };

  const handleExportSettlements = async () => {
    try {
      const response = await get('/exports/settlements/csv', { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `settlements_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success("Settlements exported successfully!");
    } catch (error) {
      console.error("Error exporting settlements:", error);
      toast.error("Failed to export settlements");
    }
  };

  // Fetch entries from selected collection
  const fetchData = async () => {
    setLoading(true);
    try {
      const collection = collections.find(c => c.key === selectedCollection);
      if (!collection) return;

      const response = await get(`${collection.endpoint}?page=${currentPage}&page_size=${pageSize}`);


      // Handle different response formats from backend
      // - Most endpoints return { items, total, total_pages, ... }
      // - Customers endpoint returns { customers, total, total_pages, ... }
      let items = [];
      let totalPages = 1;
      let totalItems = 0;

      if (response.data) {
        // Check for 'items' first (standard format)
        if (response.data.items) {
          items = response.data.items;
          totalPages = response.data.total_pages || 1;
          totalItems = response.data.total || 0;
        }
        // Check for 'customers' (customers endpoint specific)
        else if (response.data.customers) {
          items = response.data.customers;
          totalPages = response.data.total_pages || 1;
          totalItems = response.data.total || 0;
        }
        // Fallback: check for array directly
        else if (Array.isArray(response.data)) {
          items = response.data;
          totalItems = items.length;
        }
      }

      setEntries(items);
      setTotalPages(totalPages);
      setTotalItems(totalItems);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error(`Failed to load ${selectedCollection}`);
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  // Delete single entry
  const handleDelete = (entry) => {
    const collection = collections.find(c => c.key === selectedCollection);
    if (!collection) return;

    // Get entry identifier
    const entryId = entry.id || entry._id;
    const entryName = entry.name || entry.description || entry.username || `Entry ${entryId}`;

    setConfirmDialog({
      open: true,
      title: 'Delete Entry',
      description: `⚠️ Are you sure you want to DELETE this entry?\n\n${entryName}\n\nThis action CANNOT be undone!`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`${collection.endpoint}/${entryId}`);
          toast.success(`Deleted: ${entryName}`);

          // Refresh the list
          await fetchData();
        } catch (error) {
          console.error('Delete error:', error);
          toast.error(`Failed to delete: ${error.response?.data?.message || error.message}`);
        }
      },
    });
  };

  // Render entry details based on collection type
  const renderEntryDetails = (entry) => {
    switch (selectedCollection) {
      case 'customers':
        return (
          <div>
            <p className="font-semibold text-stone-900 dark:text-stone-100">{entry.name}</p>
            {entry.contact && <p className="text-sm text-stone-600 dark:text-stone-400">📱 {entry.contact}</p>}
            {entry.address && <p className="text-sm text-stone-600 dark:text-stone-400">📍 {entry.address}</p>}
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">ID: {entry.id || entry._id}</p>
          </div>
        );

      case 'suppliers':
        return (
          <div>
            <p className="font-semibold text-stone-900 dark:text-stone-100">{entry.name}</p>
            {entry.contact && <p className="text-sm text-stone-600 dark:text-stone-400">📱 {entry.contact}</p>}
            {entry.company && <p className="text-sm text-stone-600 dark:text-stone-400">🏢 {entry.company}</p>}
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">ID: {entry.id || entry._id}</p>
          </div>
        );

      case 'customer-debits':
        return (
          <div>
            <p className="font-semibold text-stone-900 dark:text-stone-100">
              ₹{(entry.debit_amount || 0).toLocaleString('en-IN')}
              {entry.status && (
                <span className={`ml-2 text-xs px-2 py-1 rounded ${
                  entry.status === 'paid' ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]' :
                  entry.status === 'overdue' ? 'bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] text-destructive dark:text-destructive' :
                  'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
                }`}>
                  {entry.status.toUpperCase()}
                </span>
              )}
            </p>
            {entry.customer_name && <p className="text-sm text-stone-600 dark:text-stone-400">Customer: {entry.customer_name}</p>}
            {entry.due_date && <p className="text-sm text-stone-600 dark:text-stone-400">📅 Due: {entry.due_date.split('T')[0]}</p>}
            {entry.description && <p className="text-sm text-stone-600 dark:text-stone-400">{entry.description}</p>}
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Remaining: ₹{(entry.remaining_amount || 0).toLocaleString('en-IN')}
            </p>
          </div>
        );

      case 'jewellery-entries':
        return (
          <div className="space-y-3">
            {/* Entry Header */}
            <div className="pb-2 border-b border-stone-300 dark:border-stone-600">
              <p className="font-semibold text-stone-900 dark:text-stone-100 text-lg">📋 Jewellery Entry</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">ID: {entry.id}</p>
              {entry.created_at && (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Created: {new Date(entry.created_at).toLocaleDateString('en-IN', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </p>
              )}
            </div>

            {/* Items */}
            {entry.items && entry.items.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-stone-700 dark:text-stone-300">Items ({entry.items.length}):</p>
                {entry.items.map((item, idx) => (
                  <div key={idx} className="p-3 bg-[#F1ECE3] dark:bg-muted border border-border rounded-lg">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-xs text-stone-500 dark:text-stone-400">Supplier:</p>
                        <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{item.supplier_name}</p>
                        <p className="text-xs text-stone-500 dark:text-stone-400">ID: {item.supplier_id}</p>
                      </div>
                      <div>
                        <p className="text-xs text-stone-500 dark:text-stone-400">Net Weight:</p>
                        <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{item.net_weight}g</p>
                      </div>
                      <div>
                        <p className="text-xs text-stone-500 dark:text-stone-400">Purity:</p>
                        <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{item.purity}K</p>
                      </div>
                      <div>
                        <p className="text-xs text-stone-500 dark:text-stone-400">Fine Payable:</p>
                        <p className="text-sm font-semibold text-[#7A591D] dark:text-[#C89B4B]">{item.fine_payable}g</p>
                      </div>
                      {item.touch && (
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Touch:</p>
                          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{item.touch}</p>
                        </div>
                      )}
                      {item.wastage && (
                        <div>
                          <p className="text-xs text-stone-500 dark:text-stone-400">Wastage:</p>
                          <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">{item.wastage}%</p>
                        </div>
                      )}
                    </div>
                    {item.jewellery_image && (
                      <div className="mt-2">
                        <a
                          href={item.jewellery_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9]"
                        >
                          💎 View Jewellery Image
                        </a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-stone-500 dark:text-stone-400 italic">No items in this entry</p>
            )}

            {/* Notes */}
            {entry.notes && (
              <div>
                <p className="text-xs text-stone-500 dark:text-stone-400">Notes:</p>
                <p className="text-sm text-stone-700 dark:text-stone-300">{entry.notes}</p>
              </div>
            )}

            {/* Voucher Image */}
            {entry.voucher_image && (
              <div>
                <a
                  href={entry.voucher_image}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9]"
                >
                  📄 View Voucher Image
                </a>
              </div>
            )}
          </div>
        );

      case 'settlements':
        // Check settlement type to determine if it's weight-based or cash-based
        const isWeightBased = entry.settlement_type && (
          entry.settlement_type.toLowerCase().includes('fine') ||
          entry.settlement_type.toLowerCase().includes('weight') ||
          entry.rate_per_gram !== null
        );

        const isCashBased = entry.settlement_type && (
          entry.settlement_type.toLowerCase().includes('cash') ||
          entry.settlement_type.toLowerCase().includes('money')
        );

        // Format display
        let amountDisplay = '';
        if (isWeightBased && isCashBased) {
          // Both weight and cash
          amountDisplay = `${(entry.amount || 0).toFixed(2)}gm + ₹${(entry.cash_paid || 0).toLocaleString('en-IN')}`;
        } else if (isWeightBased) {
          // Weight only
          amountDisplay = `${(entry.amount || 0).toFixed(2)}gm`;
        } else {
          // Cash only (default)
          amountDisplay = `₹${(entry.amount || 0).toLocaleString('en-IN')}`;
        }

        return (
          <div>
            <p className="font-semibold text-stone-900 dark:text-stone-100">{amountDisplay}</p>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Type: {entry.settlement_type || 'Unknown'}
              {entry.rate_per_gram && ` | Rate: ₹${entry.rate_per_gram}/gm`}
            </p>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {entry.settlement_date && `📅 ${entry.settlement_date.split('T')[0]}`}
            </p>
            {entry.notes && <p className="text-sm text-stone-600 dark:text-stone-400">{entry.notes}</p>}
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Supplier: {entry.supplier_name || 'Unknown'} (ID: {entry.supplier_id || 'N/A'})
            </p>
          </div>
        );

      case 'users':
        return (
          <div>
            <p className="font-semibold text-stone-900 dark:text-stone-100">👤 {entry.username}</p>
            <p className="text-sm text-stone-600 dark:text-stone-400">Role: {entry.role}</p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">ID: {entry.id || entry._id}</p>
            <p className="text-xs text-destructive mt-1">⚠️ Deleting users affects login access!</p>
          </div>
        );

      default:
        return (
          <div>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {JSON.stringify(entry, null, 2).substring(0, 200)}...
            </p>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen bg-[hsl(var(--destructive)/0.08)] transition-colors">
      <div className="container mx-auto px-4 py-6">
        {/* Warning Banner */}
        <Card className="p-4 mb-6 bg-[hsl(var(--destructive)/0.08)] dark:bg-[hsl(var(--destructive)/0.1)] border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] transition-colors">
          <div className="flex items-start gap-3">
            <span className="text-3xl">⚠️</span>
            <div>
              <h3 className="font-bold text-destructive text-lg">DANGER ZONE - Admin Only</h3>
              <p className="text-destructive text-sm mt-1">
                This page allows you to permanently delete data. <strong>Deletions cannot be undone!</strong>
              </p>
              <p className="text-destructive text-sm mt-1">
                Review each entry carefully before deleting. When in doubt, DO NOT DELETE.
              </p>
            </div>
          </div>
        </Card>

        {/* Collection Selector */}
        <Card className="p-6 mb-6 dark:bg-stone-800 dark:border-stone-700 transition-colors">
          <h3 className="font-semibold text-stone-900 dark:text-stone-100 mb-4">Select Collection to Review</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {collections.map((collection) => (
              <button
                key={collection.key}
                onClick={() => {
                  setSelectedCollection(collection.key);
                  setCurrentPage(1);
                }}
                className={`p-3 rounded-lg border transition-colors ${
                  selectedCollection === collection.key
                    ? 'bg-[#F1ECE3] text-[#5C0E1B] border-border dark:bg-[#2A231D] dark:text-[#E8D9C4] dark:border-border'
                    : 'bg-white dark:bg-stone-700 text-stone-700 dark:text-stone-200 border-stone-300 dark:border-stone-600 hover:border-border dark:hover:border-border'
                }`}
              >
                {collection.name}
              </button>
            ))}
          </div>
        </Card>

        {/* Collection Stats */}
        <Card className="p-6 mb-6 dark:bg-stone-800 dark:border-stone-700 transition-colors">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-stone-600 dark:text-stone-400">Collection</p>
              <p className="text-xl font-bold text-stone-900 dark:text-stone-100">
                {collections.find(c => c.key === selectedCollection)?.name}
              </p>
            </div>
            <div>
              <p className="text-sm text-stone-600 dark:text-stone-400">Total Entries</p>
              <p className="text-xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">{totalItems}</p>
            </div>
            <div>
              <p className="text-sm text-stone-600 dark:text-stone-400">Current Page</p>
              <p className="text-xl font-bold text-stone-900 dark:text-stone-100">{currentPage} / {totalPages}</p>
            </div>
            <div>
              <p className="text-sm text-stone-600 dark:text-stone-400">Showing</p>
              <p className="text-xl font-bold text-stone-900 dark:text-stone-100">{entries.length} entries</p>
            </div>
          </div>
        </Card>

        {/* Entries List */}
        <Card className="p-6 dark:bg-stone-800 dark:border-stone-700 transition-colors">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-stone-900 dark:text-stone-100 text-lg">Review Entries</h3>
            <div className="flex gap-2">
              {/* 🎯 NEW: Export Button (conditionally shown) */}
              {selectedCollection === 'customers' && (
                <Button
                  onClick={handleExportCustomers}
                  className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white"
                >
                  📄 Export CSV
                </Button>
              )}
              {selectedCollection === 'settlements' && (
                <Button
                  onClick={handleExportSettlements}
                  className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white"
                >
                  📄 Export CSV
                </Button>
              )}
              <Button
                onClick={fetchData}
                disabled={loading}
                className="bg-[#F1ECE3] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] transition-colors"
              >
                {loading ? '🔄 Loading...' : '🔄 Refresh'}
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-border border-t-transparent"></div>
              <p className="mt-4 text-stone-600 dark:text-stone-400">Loading entries...</p>
            </div>
          ) : entries.length === 0 ? (
            <div className="text-center py-12 text-stone-500 dark:text-stone-400">
              <p className="text-2xl mb-2">📭</p>
              <p>No entries found in this collection</p>
            </div>
          ) : (
            <>
              <div className="space-y-3 max-h-[600px] overflow-y-auto">
                {entries.map((entry, index) => {
                  const isHighlighted = highlightedEntryId === entry.id;
                  return (
                  <div
                    key={entry.id || entry._id || index}
                    ref={isHighlighted ? highlightedRef : null}
                    className={`p-4 rounded-lg border flex justify-between items-start gap-4 transition-colors ${
                      isHighlighted
                        ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-[#D9C9A8] dark:border-[#6B5836] border-2 shadow-lg'
                        : 'bg-stone-50 dark:bg-stone-700 border-stone-200 dark:border-stone-600 hover:border-border dark:hover:border-border'
                    }`}
                  >
                    <div className="flex-1">
                      {renderEntryDetails(entry)}
                    </div>

                    <Button
                      onClick={() => handleDelete(entry)}
                      className="bg-destructive hover:bg-destructive dark:bg-destructive dark:hover:bg-destructive text-white text-sm px-4 py-2 whitespace-nowrap transition-colors"
                    >
                      🗑️ Delete
                    </Button>
                  </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-6 flex justify-center items-center gap-2">
                  <Button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="bg-stone-600 hover:bg-stone-700 text-white"
                  >
                    ← Previous
                  </Button>

                  <span className="px-4 py-2 bg-stone-100 rounded">
                    Page {currentPage} of {totalPages}
                  </span>

                  <Button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="bg-stone-600 hover:bg-stone-700 text-white"
                  >
                    Next →
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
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

export default DataManagement;
