import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from 'sonner';
import PullToRefresh from 'react-simple-pull-to-refresh';
import RatesTicker from '../../components/RatesTicker';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { get } from '../../utils/api';
import {
  Package,
  Calendar,
  TrendingUp,
  AlertCircle,
  Mic,
  Camera,
  PenTool,
  Clock,
  IndianRupee,
  User,
  CheckCircle2,
  XCircle,
  Search,
  Filter,
  Plus,
  ShoppingBag,
  Gem
} from 'lucide-react';

/**
 * 🎨 MODERN EMERALD GREEN ORDER DASHBOARD
 *
 * Award-winning design with:
 * - Clean, minimalist interface
 * - Emerald green accents
 * - Professional spacing and typography
 * - Modern card-based layout
 */
const OrderDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [metrics, setMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [ordersDueSoon, setOrdersDueSoon] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showActionMenu, setShowActionMenu] = useState(false);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      setLoadingMetrics(true);

      // 🎯 PRODUCTION: Try to fetch from API, fallback to placeholder data
      try {
        const summaryResponse = await get('/orders/dashboard/summary');
        setMetrics(summaryResponse.data);
        const dueSoonResponse = await get('/orders/dashboard/due-soon');
        setOrdersDueSoon(dueSoonResponse.data.orders || []);
      } catch (apiError) {
        // API not ready yet - use placeholder metrics
        console.log('Using placeholder metrics (API not available yet)');
        setMetrics({
          total_orders: 0,
          in_production: 0,
          ready_for_delivery: 0,
          total_value: 0,
          inventory_weight: 0,
          pending_collections: 0
        });
        setOrdersDueSoon([]);
        // Only show toast on first visit
        if (!localStorage.getItem('order_api_notified')) {
          toast.info('Order dashboard ready - Start creating orders!');
          localStorage.setItem('order_api_notified', 'true');
        }
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const handleRefresh = async () => {
    await fetchDashboardData();
    return Promise.resolve();
  };

  const handleManualEntry = () => navigate('/orders/new');
  const handleVoiceEntry = () => navigate('/orders/voice');
  const handleScanEntry = () => navigate('/orders/scan');
  const handleSearchOrder = () => {
    if (searchQuery.trim()) {
      navigate(`/orders?search=${encodeURIComponent(searchQuery)}`);
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      'booked': 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
      'in_progress': 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
      'ready': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
      'delivered': 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
      'on_hold': 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
      'cancelled': 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
    };
    return colors[status] || 'bg-gray-100 text-gray-700';
  };

  const getStatusLabel = (status) => {
    const labels = {
      'booked': 'Booked',
      'in_progress': 'Production',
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

  const getDaysUntilDelivery = (deliveryDate) => {
    if (!deliveryDate) return null;
    const today = new Date();
    const delivery = new Date(deliveryDate);
    const diffTime = delivery - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  return (
    <>
      {/* 💰 BSC-STYLE RATES TICKER */}
      <RatesTicker />

      <PullToRefresh onRefresh={handleRefresh}>
        <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pb-24">

          {/* MODERN CLEAN HEADER */}
          <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 sticky top-0 z-10">
          <div className="p-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-600 rounded-lg flex items-center justify-center">
                  <Gem className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                    Navrang <span className="text-emerald-600">Jewellers</span>
                  </h1>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    ADMIN DASHBOARD • {user?.full_name}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/orders')}
                className="border-gray-300 dark:border-gray-600"
              >
                All Orders
              </Button>
            </div>

            {/* Search Bar */}
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  type="text"
                  placeholder="Search Order ID, Customer, or Mobile..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                  className="pl-10 bg-gray-50 dark:bg-gray-900 border-gray-300 dark:border-gray-700"
                />
              </div>
              <Button
                variant="outline"
                size="icon"
                className="border-gray-300 dark:border-gray-700"
              >
                ⌘K
              </Button>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-6">
          {/* Good Morning Section */}
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
              Good Morning, Vraj ☀️
            </h2>
            {metrics && ordersDueSoon.length > 0 && (
              <div className="flex items-center gap-2 text-sm text-orange-600 dark:text-orange-400">
                <AlertCircle className="h-4 w-4" />
                <p>
                  AI Insight: <span className="font-semibold">{ordersDueSoon.length} Orders</span> are at risk of delay.
                  {ordersDueSoon.some(order => order.assigned_karigar) && (
                    <span> {ordersDueSoon[0].assigned_karigar} is overloaded.</span>
                  )}
                </p>
              </div>
            )}
          </div>

          {/* Metric Cards - Clean Modern Design */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Active Orders */}
            <Card className="p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-shadow">
              <div className="flex items-center justify-between mb-3">
                <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                  <ShoppingBag className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                </div>
                <span className="text-xs text-gray-500 dark:text-gray-400">ACTIVE</span>
              </div>
              <div className="space-y-1">
                <p className="text-3xl font-bold text-gray-900 dark:text-white">
                  {loadingMetrics ? '...' : metrics?.active_orders_count || 0}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Value: {loadingMetrics ? '...' : formatCurrency(metrics?.active_orders_value || 0)}
                </p>
              </div>
            </Card>

            {/* Inventory */}
            <Card className="p-4 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0 hover:shadow-lg transition-shadow">
              <div className="flex items-center justify-between mb-3">
                <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center">
                  <Gem className="h-5 w-5 text-white" />
                </div>
                <span className="text-xs text-emerald-100">INVENTORY</span>
              </div>
              <div className="space-y-1 text-white">
                <p className="text-3xl font-bold">
                  {loadingMetrics ? '...' : metrics?.inventory_weight || 0}g
                </p>
                <div className="flex gap-2 text-xs">
                  <span className="bg-white/20 px-2 py-1 rounded">
                    22K: {metrics?.inventory_22k || 0}g
                  </span>
                  <span className="bg-white/20 px-2 py-1 rounded">
                    18K: {metrics?.inventory_18k || 0}g
                  </span>
                </div>
              </div>
            </Card>

            {/* Collections */}
            <Card className="p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-shadow">
              <div className="flex items-center justify-between mb-3">
                <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-lg flex items-center justify-center">
                  <IndianRupee className="h-5 w-5 text-red-600 dark:text-red-400" />
                </div>
                <span className="text-xs text-gray-500 dark:text-gray-400">COLLECTIONS</span>
              </div>
              <div className="space-y-1">
                <p className="text-3xl font-bold text-gray-900 dark:text-white">
                  {loadingMetrics ? '...' : formatCurrency(metrics?.pending_collections || 0)}
                </p>
                <p className="text-sm text-red-600 dark:text-red-400 flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" />
                  {metrics?.overdue_count || 0} Overdue
                </p>
              </div>
            </Card>

            {/* Production */}
            <Card className="p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-shadow">
              <div className="flex items-center justify-between mb-3">
                <div className="w-10 h-10 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center">
                  <Package className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                </div>
                <span className="text-xs text-gray-500 dark:text-gray-400">PRODUCTION</span>
              </div>
              <div className="space-y-1">
                <p className="text-3xl font-bold text-gray-900 dark:text-white">
                  {loadingMetrics ? '...' : metrics?.production_percentage || 0}%
                </p>
                <p className="text-sm text-emerald-600 dark:text-emerald-400">On Schedule</p>
              </div>
            </Card>
          </div>

          {/* Filter Tabs */}
          <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-2">
            <Button
              variant="default"
              size="sm"
              className="bg-black dark:bg-white text-white dark:text-black hover:bg-gray-800 dark:hover:bg-gray-100 rounded-full px-4 font-medium"
            >
              All Orders
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-gray-300 dark:border-gray-700 rounded-full px-4"
            >
              <span className="w-2 h-2 bg-orange-500 rounded-full mr-2"></span>
              Production
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-gray-300 dark:border-gray-700 rounded-full px-4"
            >
              <span className="w-2 h-2 bg-emerald-500 rounded-full mr-2"></span>
              Ready
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-gray-300 dark:border-gray-700 rounded-full px-4"
            >
              <span className="w-2 h-2 bg-red-500 rounded-full mr-2"></span>
              Disputes
            </Button>
          </div>

          {/* Recent Orders - Modern Cards */}
          {ordersDueSoon && ordersDueSoon.length > 0 && (
            <div className="space-y-3">
              {ordersDueSoon.slice(0, 5).map((order) => (
                <Card
                  key={order.id}
                  onClick={() => navigate(`/orders/${order.id}`)}
                  className="p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:shadow-lg transition-all cursor-pointer"
                >
                  <div className="flex items-start gap-4">
                    {/* Customer Avatar */}
                    <div className="w-12 h-12 bg-gradient-to-br from-emerald-400 to-emerald-600 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-white font-bold text-lg">
                        {order.customer_name?.charAt(0) || 'N'}
                      </span>
                    </div>

                    {/* Order Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <h3 className="font-bold text-gray-900 dark:text-white">
                            {order.customer_name}
                          </h3>
                          <p className="text-sm text-gray-500 dark:text-gray-400">
                            {order.customer_phone || 'No phone'}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <IndianRupee className="h-4 w-4" />
                            {formatCurrency(order.grand_total || 0).replace('₹', '')}/g
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {order.order_number}
                          </p>
                        </div>
                      </div>

                      {/* Order Items Images */}
                      {order.items && order.items.length > 0 && (
                        <div className="flex gap-2 mb-3">
                          {order.items.slice(0, 2).map((item, idx) => (
                            <div
                              key={idx}
                              className="relative w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden"
                            >
                              {item.design_images && item.design_images.length > 0 ? (
                                <img
                                  src={item.design_images[0]}
                                  alt={item.item_type}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-gray-400">
                                  <Package className="h-6 w-6" />
                                </div>
                              )}
                              <div className="absolute bottom-0 right-0 bg-black/70 text-white text-xs px-1 rounded-tl">
                                {item.estimated_weight_grams}g
                              </div>
                            </div>
                          ))}
                          {order.items.length > 2 && (
                            <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-lg flex items-center justify-center text-gray-500 dark:text-gray-400 text-sm font-medium">
                              +{order.items.length - 2}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Footer Info */}
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400">
                          <User className="h-4 w-4" />
                          <span>{order.assigned_karigar || 'Unassigned'}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-gray-400" />
                          <span className="text-gray-600 dark:text-gray-300">
                            {formatDate(order.expected_delivery_date)}
                          </span>
                        </div>
                      </div>

                      {/* Status and Payment */}
                      <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                        <Badge className={`${getStatusColor(order.status)} text-xs font-medium px-2 py-1`}>
                          {getStatusLabel(order.status)}
                        </Badge>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            Payment ({order.payment_percentage?.toFixed(0) || 0}%)
                          </span>
                          <div className="w-16 h-1 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                            ></div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Floating Action Button with Modern Menu */}
        <div className="fixed bottom-6 right-6 z-50">
          {showActionMenu && (
            <div className="absolute bottom-20 right-0 space-y-3 mb-2">
              {/* Gujarati Voice */}
              <Button
                onClick={() => {
                  setShowActionMenu(false);
                  handleVoiceEntry();
                }}
                className="bg-white dark:bg-gray-800 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700 shadow-lg rounded-full px-6 py-3 flex items-center gap-3 border border-gray-200 dark:border-gray-700"
              >
                <Mic className="h-5 w-5 text-emerald-600" />
                <span className="font-medium">Gujarati Voice</span>
              </Button>

              {/* Scan Receipt */}
              <Button
                onClick={() => {
                  setShowActionMenu(false);
                  handleScanEntry();
                }}
                className="bg-white dark:bg-gray-800 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700 shadow-lg rounded-full px-6 py-3 flex items-center gap-3 border border-gray-200 dark:border-gray-700"
              >
                <Camera className="h-5 w-5 text-blue-600" />
                <span className="font-medium">Scan Receipt</span>
              </Button>

              {/* New Order */}
              <Button
                onClick={() => {
                  setShowActionMenu(false);
                  handleManualEntry();
                }}
                className="bg-white dark:bg-gray-800 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700 shadow-lg rounded-full px-6 py-3 flex items-center gap-3 border border-gray-200 dark:border-gray-700"
              >
                <PenTool className="h-5 w-5 text-orange-600" />
                <span className="font-medium">New Order</span>
              </Button>
            </div>
          )}

          {/* Main FAB */}
          <Button
            onClick={() => setShowActionMenu(!showActionMenu)}
            className="w-14 h-14 rounded-full bg-black dark:bg-white text-white dark:text-black hover:bg-gray-800 dark:hover:bg-gray-100 shadow-2xl flex items-center justify-center"
          >
            <Plus className={`h-6 w-6 transition-transform ${showActionMenu ? 'rotate-45' : ''}`} />
          </Button>
        </div>
      </div>
    </PullToRefresh>
    </>
  );
};

export default OrderDashboard;
