import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { get } from '../utils/api';
import {
  Truck, Clock, CheckCircle, ArrowLeft, RefreshCw, Filter, Package, ArrowLeft as ReturnIcon
} from 'lucide-react';

/**
 * DeliveryTracking - Dedicated delivery tracking page for admin and staff
 * Shows pending deliveries, recently delivered, and delivery history
 */
const DeliveryTracking = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // State
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'delivered'
  const [filterType, setFilterType] = useState('all'); // 'all' | 'settlements' | 'returns'
  const [deliveryData, setDeliveryData] = useState({
    pending: { settlements: [], supplier_returns: [], total: 0 },
    recently_delivered: { settlements: [], supplier_returns: [] }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Fetch delivery data
  const fetchDeliveryData = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await get('/delivery/status');
      setDeliveryData(res.data);
    } catch (err) {
      console.error('Failed to fetch delivery status:', err);
      setError('Failed to load delivery data. Please try again.');
      toast.error('Failed to load delivery data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeliveryData();
  }, []);

  // Get filtered data based on current tab and filter
  const getFilteredData = () => {
    const dataSource = activeTab === 'pending' ? deliveryData.pending : deliveryData.recently_delivered;
    const settlements = dataSource.settlements || [];
    const returns = dataSource.supplier_returns || [];

    if (filterType === 'settlements') return settlements;
    if (filterType === 'returns') return returns;
    return [...settlements, ...returns];
  };

  const filteredData = getFilteredData();

  // Calculate stats
  const pendingCount = deliveryData.pending.total;
  const deliveredCount = (deliveryData.recently_delivered.settlements?.length || 0) +
                        (deliveryData.recently_delivered.supplier_returns?.length || 0);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate(-1)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2">
                <Truck className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">Delivery Tracking</h1>
              </div>
            </div>
            <button
              onClick={fetchDeliveryData}
              disabled={loading}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
              title="Refresh"
            >
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card className="bg-gradient-to-br from-cyan-500 to-blue-600 p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm opacity-80">Pending Deliveries</p>
                <p className="text-3xl font-bold mt-1">{loading ? '...' : pendingCount}</p>
              </div>
              <Clock className="w-10 h-10 opacity-50" />
            </div>
          </Card>

          <Card className="bg-gradient-to-br from-green-500 to-emerald-600 p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm opacity-80">Recently Delivered</p>
                <p className="text-3xl font-bold mt-1">{loading ? '...' : deliveredCount}</p>
              </div>
              <CheckCircle className="w-10 h-10 opacity-50" />
            </div>
          </Card>

          <Card className="bg-gradient-to-br from-purple-500 to-violet-600 p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm opacity-80">Settlements</p>
                <p className="text-3xl font-bold mt-1">
                  {loading ? '...' : (deliveryData.pending.settlements?.length || 0) + (deliveryData.recently_delivered.settlements?.length || 0)}
                </p>
              </div>
              <Package className="w-10 h-10 opacity-50" />
            </div>
          </Card>

          <Card className="bg-gradient-to-br from-rose-500 to-pink-600 p-4 text-white">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm opacity-80">Supplier Returns</p>
                <p className="text-3xl font-bold mt-1">
                  {loading ? '...' : (deliveryData.pending.supplier_returns?.length || 0) + (deliveryData.recently_delivered.supplier_returns?.length || 0)}
                </p>
              </div>
              <ReturnIcon className="w-10 h-10 opacity-50" />
            </div>
          </Card>
        </div>

        {/* Tabs and Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          {/* Tabs */}
          <div className="flex gap-2 bg-white dark:bg-gray-800 p-1 rounded-lg">
            <button
              onClick={() => setActiveTab('pending')}
              className={`px-4 py-2 rounded-md font-medium transition-colors ${
                activeTab === 'pending'
                  ? 'bg-cyan-600 text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700'
              }`}
            >
              Pending
            </button>
            <button
              onClick={() => setActiveTab('delivered')}
              className={`px-4 py-2 rounded-md font-medium transition-colors ${
                activeTab === 'delivered'
                  ? 'bg-green-600 text-white'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-gray-700'
              }`}
            >
              Delivered
            </button>
          </div>

          {/* Filter */}
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-gray-500" />
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="all">All Types</option>
              <option value="settlements">Settlements Only</option>
              <option value="returns">Supplier Returns Only</option>
            </select>
          </div>
        </div>

        {/* Content */}
        {error && (
          <Card className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-6 mb-6">
            <div className="text-center">
              <p className="text-red-800 dark:text-red-200 mb-4">{error}</p>
              <button
                onClick={fetchDeliveryData}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
              >
                Retry
              </button>
            </div>
          </Card>
        )}

        {loading ? (
          <Card className="p-12">
            <div className="flex flex-col items-center justify-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mb-4"></div>
              <p className="text-gray-600 dark:text-gray-400">Loading delivery data...</p>
            </div>
          </Card>
        ) : filteredData.length === 0 ? (
          <Card className="p-12">
            <div className="text-center">
              <Truck className="w-16 h-16 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                No {activeTab === 'pending' ? 'pending' : 'delivered'} deliveries
              </h3>
              <p className="text-gray-500 dark:text-gray-400">
                {filterType !== 'all'
                  ? `No ${filterType === 'settlements' ? 'settlements' : 'supplier returns'} found`
                  : 'No delivery data available'}
              </p>
            </div>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            {/* Table Header */}
            <div className="hidden sm:grid grid-cols-7 gap-4 p-4 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 font-semibold text-sm text-gray-700 dark:text-gray-300">
              <div>Supplier</div>
              <div>Type</div>
              <div>Amount/Metal</div>
              <div>Courier</div>
              <div>Date</div>
              <div>{activeTab === 'pending' ? 'Status' : 'Confirmed By'}</div>
              <div>{activeTab === 'pending' ? 'Voucher Date' : 'Delivered At'}</div>
            </div>

            {/* Table Body */}
            <div className="divide-y divide-gray-200 dark:divide-gray-700">
              {filteredData.map((item) => {
                const isSettlement = item.amount !== undefined;
                const typeLabel = isSettlement ? 'Settlement' : 'Supplier Return';
                const amount = isSettlement ? item.amount?.toFixed(3) + 'g' : item.fine_metal_returned?.toFixed(3) + 'g';

                return (
                  <div
                    key={item.id}
                    className="grid grid-cols-1 sm:grid-cols-7 gap-2 sm:gap-4 p-4 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
                  >
                    {/* Supplier */}
                    <div className="font-medium text-gray-900 dark:text-white">
                      {item.supplier_name}
                    </div>

                    {/* Type */}
                    <div className="text-sm">
                      <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                        isSettlement
                          ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300'
                      }`}>
                        {isSettlement ? <Package className="w-3 h-3 mr-1" /> : <ReturnIcon className="w-3 h-3 mr-1" />}
                        {typeLabel}
                      </span>
                    </div>

                    {/* Amount/Metal */}
                    <div className="text-sm text-gray-600 dark:text-gray-400">
                      {amount}
                    </div>

                    {/* Courier */}
                    <div className="text-sm text-gray-600 dark:text-gray-400">
                      {item.courier || '-'}
                    </div>

                    {/* Date */}
                    <div className="text-sm text-gray-600 dark:text-gray-400">
                      {isSettlement
                        ? new Date(item.settlement_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                        : new Date(item.return_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                      }
                    </div>

                    {/* Status / Confirmed By */}
                    <div className="text-sm">
                      {activeTab === 'pending' ? (
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300">
                          <Clock className="w-3 h-3 mr-1" />
                          Pending
                        </span>
                      ) : (
                        <span className="text-sm text-gray-600 dark:text-gray-400">
                          {item.delivery_confirmed_by || '-'}
                        </span>
                      )}
                    </div>

                    {/* Voucher Date / Delivered At */}
                    <div className="text-sm text-gray-600 dark:text-gray-400">
                      {activeTab === 'pending' ? (
                        item.voucher_generated_at
                          ? new Date(item.voucher_generated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                          : '-'
                      ) : (
                        item.delivered_at
                          ? new Date(item.delivered_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                          : '-'
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </main>
    </div>
  );
};

export default DeliveryTracking;
