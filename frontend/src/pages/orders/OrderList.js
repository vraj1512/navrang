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
      <div className="min-h-screen bg-gradient-to-br bg-gray-50 dark:from-gray-900 dark:bg-gray-900 dark:to-gray-900 pb-20">
        {/* 🏆 LUXURY GOLD HEADER */}
        <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 shadow-2xl sticky top-0 z-10">
          <div className="p-4">
            <div className="flex items-center gap-3 mb-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/orders/dashboard')}
                className="text-white hover:bg-white/20 backdrop-blur-sm"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-3 flex-1">
                <div className="bg-white/20 backdrop-blur-sm p-2 rounded-xl">
                  <Package className="h-6 w-6 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    All Orders
                    <Star className="h-4 w-4 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-xs text-emerald-100">Total: {orders.length} jewellery orders</p>
                </div>
              </div>
            </div>

            {/* Search */}
            <div className="flex gap-2 mb-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-emerald-700" />
                <Input
                  type="text"
                  placeholder="Search by order #, customer..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                  className="pl-10 bg-white/90 backdrop-blur-sm border-gray-300 focus:border-white focus:ring-white"
                />
              </div>
              <Button
                onClick={handleSearch}
                className="bg-white/90 text-emerald-700 hover:bg-white font-bold"
              >
                Go
              </Button>
            </div>

            {/* Status Filter */}
            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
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
                <Card key={i} className="p-4 animate-pulse bg-white/80 border-gray-200">
                  <div className="h-20 bg-gradient-to-r from-gray-100 to-gray-200 rounded"></div>
                </Card>
              ))}
            </div>
          ) : orders.length === 0 ? (
            <Card className="p-8 text-center bg-white/80 backdrop-blur-sm border-gray-200 shadow-xl">
              <div className="bg-gradient-to-br from-gray-100 to-gray-200 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                <Package className="h-8 w-8 text-emerald-600" />
              </div>
              <p className="text-emerald-900 font-semibold mb-4">No orders found</p>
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
                  className="p-4 bg-white/80 backdrop-blur-sm border-2 border-gray-200 hover:border-gray-400 shadow-lg hover:shadow-2xl transition-all duration-300 cursor-pointer transform hover:scale-[1.02]"
                  onClick={() => navigate(`/orders/${order.id}`)}
                >
                  {/* Header */}
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        <span className="font-bold text-lg text-emerald-900">
                          {order.order_number}
                        </span>
                        <Badge className={`${getStatusColor(order.status)} text-white text-xs border-0 shadow-md`}>
                          {getStatusLabel(order.status)}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-emerald-700">
                        <User className="h-4 w-4" />
                        <span className="font-semibold">{order.customer_name}</span>
                      </div>
                    </div>
                    <div className="bg-gradient-to-br from-gray-100 to-gray-200 p-2 rounded-full">
                      <ChevronRight className="h-5 w-5 text-emerald-600" />
                    </div>
                  </div>

                  {/* Financial Grid */}
                  <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t-2 border-gray-200">
                    <div className="bg-gradient-to-br from-gray-50 to-gray-100 p-2 rounded-lg border border-gray-200">
                      <p className="text-xs text-emerald-700 mb-1">Items</p>
                      <p className="text-sm font-bold text-emerald-900">{order.total_items_count || 0} pieces</p>
                    </div>
                    <div className="bg-gradient-to-br from-gray-50 to-gray-100 p-2 rounded-lg border border-gray-200">
                      <p className="text-xs text-emerald-700 mb-1">Total Amount</p>
                      <p className="text-sm font-bold text-emerald-900">{formatCurrency(order.grand_total)}</p>
                    </div>
                    <div className="bg-gradient-to-br from-green-50 to-emerald-50 p-2 rounded-lg border border-green-200">
                      <p className="text-xs text-green-700 mb-1">Paid</p>
                      <p className="text-sm font-bold text-green-900">{formatCurrency(order.total_paid)}</p>
                    </div>
                    <div className="bg-gradient-to-br from-orange-50 to-red-50 p-2 rounded-lg border border-orange-200">
                      <p className="text-xs text-orange-700 mb-1">Balance</p>
                      <p className="text-sm font-bold text-orange-900">{formatCurrency(order.balance_remaining)}</p>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="mt-3 pt-3 border-t-2 border-gray-200 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs text-emerald-700">
                      <div className="bg-emerald-100 p-1 rounded">
                        <Calendar className="h-3 w-3 text-emerald-600" />
                      </div>
                      <span className="font-semibold">Delivery: {formatDate(order.expected_delivery_date)}</span>
                    </div>
                    <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 text-white px-3 py-1 rounded-full text-xs font-bold shadow-md">
                      {order.payment_percentage?.toFixed(0)}% paid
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
                    className="border-gray-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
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
                    className="border-gray-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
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
