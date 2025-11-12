import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { get, del } from '../utils/api';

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

  // Fetch entries from selected collection
  const fetchData = async () => {
    setLoading(true);
    try {
      const collection = collections.find(c => c.key === selectedCollection);
      if (!collection) return;

      const response = await get(`${collection.endpoint}?page=${currentPage}&page_size=${pageSize}`);

      console.log('📊 Data Management - Response:', response.data);

      // All backend endpoints use paginate_results and return { items, total, total_pages, ... }
      if (response.data && response.data.items) {
        setEntries(response.data.items);
        setTotalPages(response.data.total_pages || 1);
        setTotalItems(response.data.total || 0);
      } else {
        console.error('Unexpected response format (expected paginated):', response.data);
        toast.error('Unexpected data format received');
        setEntries([]);
        setTotalPages(1);
        setTotalItems(0);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error(`Failed to load ${selectedCollection}`);
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  // Delete single entry
  const handleDelete = async (entry) => {
    const collection = collections.find(c => c.key === selectedCollection);
    if (!collection) return;

    // Get entry identifier
    const entryId = entry.id || entry._id;
    const entryName = entry.name || entry.description || entry.username || `Entry ${entryId}`;

    if (!window.confirm(`⚠️ DELETE this entry?\n\n${entryName}\n\nThis action CANNOT be undone!`)) {
      return;
    }

    try {
      await del(`${collection.endpoint}/${entryId}`);
      toast.success(`Deleted: ${entryName}`);

      // Refresh the list
      await fetchData();
    } catch (error) {
      console.error('Delete error:', error);
      toast.error(`Failed to delete: ${error.response?.data?.message || error.message}`);
    }
  };

  // Render entry details based on collection type
  const renderEntryDetails = (entry) => {
    switch (selectedCollection) {
      case 'customers':
        return (
          <div>
            <p className="font-semibold text-gray-900">{entry.name}</p>
            {entry.contact && <p className="text-sm text-gray-600">📱 {entry.contact}</p>}
            {entry.address && <p className="text-sm text-gray-600">📍 {entry.address}</p>}
            <p className="text-xs text-gray-400 mt-1">ID: {entry.id || entry._id}</p>
          </div>
        );

      case 'suppliers':
        return (
          <div>
            <p className="font-semibold text-gray-900">{entry.name}</p>
            {entry.contact && <p className="text-sm text-gray-600">📱 {entry.contact}</p>}
            {entry.company && <p className="text-sm text-gray-600">🏢 {entry.company}</p>}
            <p className="text-xs text-gray-400 mt-1">ID: {entry.id || entry._id}</p>
          </div>
        );

      case 'customer-debits':
        return (
          <div>
            <p className="font-semibold text-gray-900">
              ₹{(entry.debit_amount || 0).toLocaleString('en-IN')}
              {entry.status && (
                <span className={`ml-2 text-xs px-2 py-1 rounded ${
                  entry.status === 'paid' ? 'bg-green-100 text-green-800' :
                  entry.status === 'overdue' ? 'bg-red-100 text-red-800' :
                  'bg-yellow-100 text-yellow-800'
                }`}>
                  {entry.status.toUpperCase()}
                </span>
              )}
            </p>
            {entry.customer_name && <p className="text-sm text-gray-600">Customer: {entry.customer_name}</p>}
            {entry.due_date && <p className="text-sm text-gray-600">📅 Due: {entry.due_date.split('T')[0]}</p>}
            {entry.description && <p className="text-sm text-gray-600">{entry.description}</p>}
            <p className="text-xs text-gray-400 mt-1">
              Remaining: ₹{(entry.remaining_amount || 0).toLocaleString('en-IN')}
            </p>
          </div>
        );

      case 'jewellery-entries':
        return (
          <div className="space-y-3">
            {/* Entry Header */}
            <div className="pb-2 border-b border-gray-300">
              <p className="font-semibold text-gray-900 text-lg">📋 Jewellery Entry</p>
              <p className="text-xs text-gray-400">ID: {entry.id}</p>
              {entry.created_at && (
                <p className="text-xs text-gray-500">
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
                <p className="text-sm font-semibold text-gray-700">Items ({entry.items.length}):</p>
                {entry.items.map((item, idx) => (
                  <div key={idx} className="p-3 bg-purple-50 border border-purple-200 rounded-lg">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-xs text-gray-500">Supplier:</p>
                        <p className="text-sm font-semibold text-gray-900">{item.supplier_name}</p>
                        <p className="text-xs text-gray-400">ID: {item.supplier_id}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Net Weight:</p>
                        <p className="text-sm font-semibold text-gray-900">{item.net_weight}g</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Purity:</p>
                        <p className="text-sm font-semibold text-gray-900">{item.purity}K</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">Fine Payable:</p>
                        <p className="text-sm font-semibold text-amber-600">{item.fine_payable}g</p>
                      </div>
                      {item.touch && (
                        <div>
                          <p className="text-xs text-gray-500">Touch:</p>
                          <p className="text-sm font-semibold text-gray-900">{item.touch}</p>
                        </div>
                      )}
                      {item.wastage && (
                        <div>
                          <p className="text-xs text-gray-500">Wastage:</p>
                          <p className="text-sm font-semibold text-gray-900">{item.wastage}%</p>
                        </div>
                      )}
                    </div>
                    {item.jewellery_image && (
                      <div className="mt-2">
                        <a
                          href={item.jewellery_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-purple-600 hover:text-purple-800"
                        >
                          💎 View Jewellery Image
                        </a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500 italic">No items in this entry</p>
            )}

            {/* Notes */}
            {entry.notes && (
              <div>
                <p className="text-xs text-gray-500">Notes:</p>
                <p className="text-sm text-gray-700">{entry.notes}</p>
              </div>
            )}

            {/* Voucher Image */}
            {entry.voucher_image && (
              <div>
                <a
                  href={entry.voucher_image}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:text-blue-800"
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
            <p className="font-semibold text-gray-900">{amountDisplay}</p>
            <p className="text-sm text-gray-600">
              Type: {entry.settlement_type || 'Unknown'}
              {entry.rate_per_gram && ` | Rate: ₹${entry.rate_per_gram}/gm`}
            </p>
            <p className="text-sm text-gray-600">
              {entry.settlement_date && `📅 ${entry.settlement_date.split('T')[0]}`}
            </p>
            {entry.notes && <p className="text-sm text-gray-600">{entry.notes}</p>}
            <p className="text-xs text-gray-400 mt-1">
              Supplier: {entry.supplier_name || 'Unknown'} (ID: {entry.supplier_id || 'N/A'})
            </p>
          </div>
        );

      case 'users':
        return (
          <div>
            <p className="font-semibold text-gray-900">👤 {entry.username}</p>
            <p className="text-sm text-gray-600">Role: {entry.role}</p>
            <p className="text-xs text-gray-400 mt-1">ID: {entry.id || entry._id}</p>
            <p className="text-xs text-red-600 mt-1">⚠️ Deleting users affects login access!</p>
          </div>
        );

      default:
        return (
          <div>
            <p className="text-sm text-gray-600">
              {JSON.stringify(entry, null, 2).substring(0, 200)}...
            </p>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-red-50 via-orange-50 to-yellow-50">
      <Header
        title="Data Management"
        subtitle="⚠️ Admin Only - Review and delete individual entries carefully"
      />

      <div className="container mx-auto px-4 py-6">
        {/* Warning Banner */}
        <Card className="p-4 mb-6 bg-red-50 border-red-300">
          <div className="flex items-start gap-3">
            <span className="text-3xl">⚠️</span>
            <div>
              <h3 className="font-bold text-red-900 text-lg">DANGER ZONE - Admin Only</h3>
              <p className="text-red-800 text-sm mt-1">
                This page allows you to permanently delete data. <strong>Deletions cannot be undone!</strong>
              </p>
              <p className="text-red-700 text-sm mt-1">
                Review each entry carefully before deleting. When in doubt, DO NOT DELETE.
              </p>
            </div>
          </div>
        </Card>

        {/* Collection Selector */}
        <Card className="p-6 mb-6">
          <h3 className="font-semibold text-gray-900 mb-4">Select Collection to Review</h3>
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
                    ? 'bg-blue-600 text-white border-blue-700'
                    : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                }`}
              >
                {collection.name}
              </button>
            ))}
          </div>
        </Card>

        {/* Collection Stats */}
        <Card className="p-6 mb-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-gray-600">Collection</p>
              <p className="text-xl font-bold text-gray-900">
                {collections.find(c => c.key === selectedCollection)?.name}
              </p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Total Entries</p>
              <p className="text-xl font-bold text-blue-600">{totalItems}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Current Page</p>
              <p className="text-xl font-bold text-gray-900">{currentPage} / {totalPages}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Showing</p>
              <p className="text-xl font-bold text-gray-900">{entries.length} entries</p>
            </div>
          </div>
        </Card>

        {/* Entries List */}
        <Card className="p-6">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-900 text-lg">Review Entries</h3>
            <Button
              onClick={fetchData}
              disabled={loading}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              {loading ? '🔄 Loading...' : '🔄 Refresh'}
            </Button>
          </div>

          {loading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-4 border-blue-500 border-t-transparent"></div>
              <p className="mt-4 text-gray-600">Loading entries...</p>
            </div>
          ) : entries.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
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
                    className={`p-4 rounded-lg border flex justify-between items-start gap-4 transition-all ${
                      isHighlighted
                        ? 'bg-yellow-100 border-yellow-500 border-2 shadow-lg'
                        : 'bg-gray-50 border-gray-200 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex-1">
                      {renderEntryDetails(entry)}
                    </div>

                    <Button
                      onClick={() => handleDelete(entry)}
                      className="bg-red-600 hover:bg-red-700 text-white text-sm px-4 py-2 whitespace-nowrap"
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
                    className="bg-gray-600 hover:bg-gray-700 text-white"
                  >
                    ← Previous
                  </Button>

                  <span className="px-4 py-2 bg-gray-100 rounded">
                    Page {currentPage} of {totalPages}
                  </span>

                  <Button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="bg-gray-600 hover:bg-gray-700 text-white"
                  >
                    Next →
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
};

export default DataManagement;
