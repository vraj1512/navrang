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
  TrendingUp,
  AlertCircle,
  Mic,
  Camera,
  PenTool,
  IndianRupee,
  CheckCircle2,
  Search,
  Plus,
  ShoppingBag,
  Gem,
  ArrowLeft,
  Clock,
  Users
} from 'lucide-react';

/**
 * 📊 ORDER ANALYTICS & GOLD RATES DASHBOARD
 *
 * Focused dashboard for order metrics and gold rates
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
      try {
        const summaryResponse = await get('/orders/dashboard/summary');
        setMetrics(summaryResponse.data);
        const dueSoonResponse = await get('/orders/dashboard/due-soon');
        setOrdersDueSoon(dueSoonResponse.data.orders || []);
      } catch (apiError) {
        console.log('Using placeholder metrics');
        setMetrics({
          total_orders: 0,
          in_production: 0,
          ready_for_delivery: 0,
          total_value: 0,
          inventory_weight: 0,
          pending_collections: 0
        });
        setOrdersDueSoon([]);
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const handleRefresh = async () => {
    await fetchDashboardData();
    toast.success('Dashboard refreshed!');
    return Promise.resolve();
  };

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

  // Quick Actions
  const quickActions = [
    {
      title: 'New Order',
      description: 'Manual entry',
      icon: PenTool,
      path: '/orders/new',
      gradient: 'from-blue-500 to-blue-600',
      bgLight: 'bg-blue-50 dark:bg-blue-900/20'
    },
    {
      title: 'Voice Order',
      description: 'AI-powered',
      icon: Mic,
      path: '/orders/voice',
      gradient: 'from-purple-500 to-purple-600',
      bgLight: 'bg-purple-50 dark:bg-purple-900/20',
      badge: 'AI'
    },
    {
      title: 'Scan Order',
      description: 'OCR scan',
      icon: Camera,
      path: '/orders/scan',
      gradient: 'from-cyan-500 to-cyan-600',
      bgLight: 'bg-cyan-50 dark:bg-cyan-900/20',
      badge: 'AI'
    },
    {
      title: 'All Orders',
      description: 'View list',
      icon: ShoppingBag,
      path: '/orders',
      gradient: 'from-emerald-500 to-emerald-600',
      bgLight: 'bg-emerald-50 dark:bg-emerald-900/20'
    }
  ];

  return (
    <>
      <RatesTicker />

      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Header */}
        <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 shadow-sm sticky top-0 z-40">
          <div className="px-4 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/')}
                  className="hover:bg-gray-100 dark:hover:bg-gray-700"
                  title="Back to Dashboard"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Button>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-600 rounded-lg flex items-center justify-center">
                    <Gem className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <h1 className="text-xl font-bold text-gray-900 dark:text-white font-heading">
                      Order Analytics
                    </h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400">Metrics & Gold Rates</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <PullToRefresh onRefresh={handleRefresh} pullingContent="">
          <div className="px-4 py-6 max-w-7xl mx-auto space-y-6">
            {/* Search Bar */}
            <Card className="p-4 border-2">
              <div className="flex gap-2">
                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
                  <Input
                    type="text"
                    placeholder="Search Order ID, Customer, or Mobile..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                    className="pl-10 bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700"
                  />
                </div>
                <Button
                  onClick={handleSearchOrder}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  Search
                </Button>
              </div>
            </Card>

            {/* Metrics Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="p-4 bg-white dark:bg-gray-800 border-2">
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                    <ShoppingBag className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">
                    {loadingMetrics ? '...' : metrics?.total_orders || 0}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Total Orders</p>
                </div>
              </Card>

              <Card className="p-4 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0">
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center">
                    <Gem className="h-5 w-5 text-white" />
                  </div>
                </div>
                <div className="space-y-1 text-white">
                  <p className="text-2xl font-bold">
                    {loadingMetrics ? '...' : metrics?.inventory_weight || 0}g
                  </p>
                  <p className="text-sm text-emerald-100">Gold Inventory</p>
                </div>
              </Card>

              <Card className="p-4 bg-white dark:bg-gray-800 border-2">
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 bg-orange-100 dark:bg-orange-900/30 rounded-lg flex items-center justify-center">
                    <Package className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">
                    {loadingMetrics ? '...' : metrics?.in_production || 0}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">In Production</p>
                </div>
              </Card>

              <Card className="p-4 bg-white dark:bg-gray-800 border-2">
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 bg-green-100 dark:bg-green-900/30 rounded-lg flex items-center justify-center">
                    <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-2xl font-bold text-gray-900 dark:text-white">
                    {loadingMetrics ? '...' : metrics?.ready_for_delivery || 0}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Ready to Deliver</p>
                </div>
              </Card>
            </div>

            {/* Quick Actions */}
            <div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-4 font-heading">
                Quick Actions
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {quickActions.map((action, idx) => (
                  <Card
                    key={idx}
                    onClick={() => navigate(action.path)}
                    className={`${action.bgLight} cursor-pointer transform transition-all duration-200 hover:scale-105 hover:shadow-xl border-2 hover:border-emerald-400 dark:hover:border-emerald-500 group`}
                  >
                    <div className="p-4">
                      <div className="flex items-start justify-between mb-3">
                        <div className={`w-12 h-12 rounded-xl bg-gradient-to-r ${action.gradient} flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform`}>
                          <action.icon className="h-6 w-6 text-white" />
                        </div>
                        {action.badge && (
                          <Badge className="bg-purple-600 text-white text-xs">{action.badge}</Badge>
                        )}
                      </div>
                      <h4 className="font-bold text-base text-gray-900 dark:text-white mb-1">
                        {action.title}
                      </h4>
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {action.description}
                      </p>
                    </div>
                  </Card>
                ))}
              </div>
            </div>

            {/* Recent Orders */}
            {ordersDueSoon && ordersDueSoon.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xl font-bold text-gray-900 dark:text-white font-heading">
                    Orders Due Soon
                  </h3>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/orders')}
                    className="border-gray-300 dark:border-gray-600"
                  >
                    View All
                  </Button>
                </div>
                <div className="space-y-3">
                  {ordersDueSoon.slice(0, 5).map((order) => (
                    <Card
                      key={order.id}
                      onClick={() => navigate(`/orders/${order.id}`)}
                      className="p-4 bg-white dark:bg-gray-800 border-2 hover:border-emerald-400 hover:shadow-lg transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-gradient-to-br from-emerald-400 to-emerald-600 rounded-full flex items-center justify-center flex-shrink-0">
                          <span className="text-white font-bold">
                            {order.customer_name?.charAt(0) || 'N'}
                          </span>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <h4 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                                {order.customer_name}
                              </h4>
                              <Badge className={`${getStatusColor(order.status)} text-xs`}>
                                {getStatusLabel(order.status)}
                              </Badge>
                            </div>
                            <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                              {formatCurrency(order.grand_total || 0)}
                            </p>
                          </div>
                          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                            <p>{order.order_number}</p>
                            <div className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              <span>{formatDate(order.expected_delivery_date)}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-2">
                            <div className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${Math.min(order.payment_percentage || 0, 100)}%` }}
                              ></div>
                            </div>
                            <span className="text-xs text-gray-600 dark:text-gray-400 font-medium whitespace-nowrap">
                              {order.payment_percentage?.toFixed(0) || 0}% paid
                            </span>
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </div>
        </PullToRefresh>
      </div>
    </>
  );
};

export default OrderDashboard;
