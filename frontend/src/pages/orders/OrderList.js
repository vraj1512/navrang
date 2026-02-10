import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import PullToRefresh from 'react-simple-pull-to-refresh';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { get } from '../../utils/api';
import {
  Search,
  Filter,
  Calendar,
  User,
  IndianRupee,
  ArrowLeft,
  ChevronRight,
  CheckCircle2,
  Star,
  Package
} from 'lucide-react';

/**
 * 🏆 LUXURY GOLD ORDER LIST - Premium order browsing
 *
 * Features:
 * - Search and filter orders
 * - Status-based filtering
 * - Pull-to-refresh support
 * - Elegant gold jewellery theme
 * - Real-time payment tracking
 */
const OrderList = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    fetchOrders();
  }, [statusFilter, page]);

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: page.toString(),
        page_size: '20'
      });

      if (searchQuery) params.append('search', searchQuery);
      if (statusFilter && statusFilter !== 'all') params.append('status', statusFilter);

      const response = await get(`/orders?${params.toString()}`);
      setOrders(response.data.orders || []);
      setTotalPages(response.data.total_pages || 1);
    } catch (error) {
      console.error('Error fetching orders:', error);
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    await fetchOrders();
    return Promise.resolve();
  };

  const handleSearch = () => {
    setPage(1);
    fetchOrders();
  };

  const getStatusColor = (status) => {
    const colors = {
      'booked': 'bg-gradient-to-r from-blue-500 to-blue-600',
      'in_progress': 'bg-gradient-to-r from-emerald-500 to-emerald-600',
      'ready': 'bg-gradient-to-r from-green-500 to-emerald-500',
      'delivered': 'bg-gradient-to-r from-gray-500 to-gray-600',
      'on_hold': 'bg-gradient-to-r from-orange-500 to-orange-600',
      'cancelled': 'bg-gradient-to-r from-red-500 to-red-600'
    };
    return colors[status] || 'bg-gradient-to-r from-gray-500 to-gray-600';
  };

  const getStatusLabel = (status) => {
    const labels = {
      'booked': 'Booked',
      'in_progress': 'In Progress',
      'ready': 'Ready',
      'delivered': 'Delivered',
      'on_hold': 'On Hold',
      'cancelled': 'Cancelled'
    };
    return labels[status] || status;
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount);
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(date);
  };

  const statusOptions = [
    { value: 'all', label: 'All Orders' },
    { value: 'booked', label: 'Booked' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'ready', label: 'Ready' },
    { value: 'delivered', label: 'Delivered' },
    { value: 'on_hold', label: 'On Hold' },
    { value: 'cancelled', label: 'Cancelled' }
  ];

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:to-gray-900 pb-20">
        {/* 🏆 LUXURY GOLD HEADER */}
        <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
          <div className="p-3 md:p-4">
            <div className="flex items-center gap-2 md:gap-3 mb-3 md:mb-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/')}
                className="text-white hover:bg-white/20 backdrop-blur-sm p-2"
                title="Back to Dashboard"
              >
                <ArrowLeft className="h-4 w-4 md:h-5 md:w-5" />
              </Button>
              <div className="flex items-center gap-2 md:gap-3 flex-1 min-w-0">
                <div className="bg-white/20 backdrop-blur-sm p-1.5 md:p-2 rounded-lg md:rounded-xl">
                  <Package className="h-5 w-5 md:h-6 md:w-6 text-white animate-pulse" />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="text-base sm:text-lg md:text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    <span>All Orders</span>
                    <Star className="h-3 w-3 md:h-4 md:w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-[10px] md:text-xs text-emerald-100">Total: {orders.length} jewellery orders</p>
                </div>
              </div>
            </div>

            {/* Search */}
            <div className="flex gap-2 mb-2 md:mb-3">
              <div className="flex-1 relative">
                <Search className="absolute left-2 md:left-3 top-1/2 transform -translate-y-1/2 h-3 w-3 md:h-4 md:w-4 text-emerald-700" />
                <Input
                  type="text"
                  placeholder="Search by order #, customer..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                  className="pl-8 md:pl-10 text-sm md:text-base h-9 md:h-10 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-gray-300 dark:border-gray-600 focus:border-white dark:focus:border-emerald-400 text-gray-900 dark:text-white focus:ring-white dark:focus:ring-emerald-400"
                />
              </div>
              <Button
                onClick={handleSearch}
                className="bg-white/90 dark:bg-gray-800/90 text-emerald-700 dark:text-emerald-400 hover:bg-white dark:hover:bg-gray-700 font-bold text-sm md:text-base px-3 md:px-4 h-9 md:h-10"
              >
                Go
              </Button>
            </div>

            {/* Status Filter */}
            <div className="flex gap-1.5 md:gap-2 overflow-x-auto pb-2 scrollbar-hide">
              {statusOptions.map(option => (
                <Button
                  key={option.value}
                  variant={statusFilter === option.value ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setStatusFilter(option.value);
                    setPage(1);
                  }}
                  className={`whitespace-nowrap ${
                    statusFilter === option.value
                      ? 'bg-white text-emerald-700 hover:bg-white/90 font-bold'
                      : 'bg-white/60 text-white border-white/40 hover:bg-white/80 hover:text-emerald-700'
                  }`}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Orders List */}
        <div className="p-4 space-y-3">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map(i => (
                <Card key={i} className="p-4 animate-pulse bg-white/80 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700">
                  <div className="h-20 bg-gradient-to-r from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-600 rounded"></div>
                </Card>
              ))}
            </div>
          ) : orders.length === 0 ? (
            <Card className="p-8 text-center bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm border-gray-200 dark:border-gray-700 shadow-xl">
              <div className="bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-600 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                <Package className="h-8 w-8 text-emerald-600" />
              </div>
              <p className="text-emerald-900 dark:text-emerald-100 font-semibold mb-4">No orders found</p>
              <Button
                onClick={() => navigate('/orders/new')}
                className="bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-bold shadow-lg"
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Create First Order
              </Button>
            </Card>
          ) : (
            <>
              {orders.map(order => (
                <Card
                  key={order.id}
                  className="p-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-md transition-all cursor-pointer"
                  onClick={() => navigate(`/orders/${order.id}`)}
                >
                  {/* Compact Header */}
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <div className="flex-shrink-0 w-8 h-8 bg-emerald-100 dark:bg-emerald-900/50 rounded-full flex items-center justify-center">
                        <span className="text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                          {order.customer_name?.charAt(0) || 'N'}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-gray-900 dark:text-white truncate">
                            {order.order_number}
                          </span>
                          <Badge className={`${getStatusColor(order.status)} text-white text-xs border-0 px-1.5 py-0`}>
                            {getStatusLabel(order.status)}
                          </Badge>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-gray-400 truncate">{order.customer_name}</p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-gray-400 dark:text-gray-600 flex-shrink-0" />
                  </div>

                  {/* Compact Financial Grid */}
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <div>
                      <p className="text-gray-500 dark:text-gray-400">Items</p>
                      <p className="font-bold text-gray-900 dark:text-white">{order.total_items_count || 0}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 dark:text-gray-400">Total</p>
                      <p className="font-bold text-gray-900 dark:text-white">{formatCurrency(order.grand_total).replace('₹', '₹')}</p>
                    </div>
                    <div>
                      <p className="text-green-600 dark:text-green-400">Paid</p>
                      <p className="font-bold text-green-700 dark:text-green-300">{formatCurrency(order.total_paid).replace('₹', '₹')}</p>
                    </div>
                    <div>
                      <p className="text-orange-600 dark:text-orange-400">Balance</p>
                      <p className="font-bold text-orange-700 dark:text-orange-300">{formatCurrency(order.balance_remaining).replace('₹', '₹')}</p>
                    </div>
                  </div>

                  {/* Compact Footer */}
                  <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1 text-gray-600 dark:text-gray-400">
                      <Calendar className="h-3 w-3" />
                      <span>{formatDate(order.expected_delivery_date)}</span>
                    </div>
                    <div className="bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full font-medium">
                      {order.payment_percentage?.toFixed(0)}%
                    </div>
                  </div>
                </Card>
              ))}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex justify-center gap-2 mt-6">
                  <Button
                    variant="outline"
                    disabled={page === 1}
                    onClick={() => setPage(p => p - 1)}
                    className="border-gray-300 dark:border-gray-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 disabled:opacity-50"
                  >
                    Previous
                  </Button>
                  <div className="flex items-center px-4 py-2 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white rounded-lg shadow-lg">
                    <span className="text-sm font-bold">
                      Page {page} of {totalPages}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    disabled={page === totalPages}
                    onClick={() => setPage(p => p + 1)}
                    className="border-gray-300 dark:border-gray-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 disabled:opacity-50"
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PullToRefresh>
  );
};

export default OrderList;
