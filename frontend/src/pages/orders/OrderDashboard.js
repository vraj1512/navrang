import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from 'sonner';
import PullToRefresh from 'react-simple-pull-to-refresh';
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
  Plus
} from 'lucide-react';

/**
 * 🏆 WORLD-CLASS ORDER DASHBOARD
 *
 * The command center for Navrang's Order Management System.
 * Features:
 * - Multi-modal entry (Voice, Scan, Manual)
 * - Real-time analytics
 * - Mobile-first design
 * - AI-powered insights
 * - Gujarati language support
 */
const OrderDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Dashboard metrics state
  const [metrics, setMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [ordersDueSoon, setOrdersDueSoon] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      setLoadingMetrics(true);

      // Fetch dashboard summary
      const summaryResponse = await get('/orders/dashboard/summary');
      setMetrics(summaryResponse.data);

      // Fetch orders due soon
      const dueSoonResponse = await get('/orders/dashboard/due-soon');
      setOrdersDueSoon(dueSoonResponse.data.orders || []);

    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      if (error.response?.status !== 401) {
        toast.error('Failed to load dashboard data');
      }
    } finally {
      setLoadingMetrics(false);
    }
  };

  const handleRefresh = async () => {
    await fetchDashboardData();
    return Promise.resolve();
  };

  // Quick action handlers
  const handleManualEntry = () => {
    navigate('/orders/new');
  };

  const handleVoiceEntry = () => {
    navigate('/orders/voice');
  };

  const handleScanEntry = () => {
    navigate('/orders/scan');
  };

  const handleSearchOrder = () => {
    if (searchQuery.trim()) {
      navigate(`/orders?search=${encodeURIComponent(searchQuery)}`);
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      'booked': 'bg-blue-500',
      'in_progress': 'bg-yellow-500',
      'ready': 'bg-green-500',
      'delivered': 'bg-gray-500',
      'on_hold': 'bg-orange-500',
      'cancelled': 'bg-red-500'
    };
    return colors[status] || 'bg-gray-500';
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

  const getDaysUntilDelivery = (deliveryDate) => {
    if (!deliveryDate) return null;
    const today = new Date();
    const delivery = new Date(deliveryDate);
    const diffTime = delivery - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800 pb-20">
        {/* Header */}
        <div className="bg-white dark:bg-gray-800 shadow-lg sticky top-0 z-10">
          <div className="p-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                  Order Manager
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  📦 Order Management System
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/orders/settings')}
                className="text-xs"
              >
                <Filter className="h-4 w-4 mr-1" />
                Settings
              </Button>
            </div>

            {/* Search Bar */}
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  type="text"
                  placeholder="Search orders, customers..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                  className="pl-10"
                />
              </div>
              <Button onClick={handleSearchOrder}>
                Go
              </Button>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-6">
          {/* 🎯 MULTI-MODAL ENTRY - THE STAR OF THE SHOW */}
          <Card className="p-6 bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white shadow-2xl">
            <h2 className="text-xl font-bold mb-4 text-center">
              🎤 Create New Order - Choose Your Method
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Voice Entry - PRIMARY */}
              <Button
                onClick={handleVoiceEntry}
                className="h-24 bg-white/20 hover:bg-white/30 backdrop-blur-lg border-2 border-white/50 flex flex-col items-center justify-center gap-2 shadow-xl hover:scale-105 transition-transform"
              >
                <Mic className="h-8 w-8" />
                <div className="text-center">
                  <div className="font-bold">Voice Entry</div>
                  <div className="text-xs opacity-90">Speak in Gujarati/English</div>
                </div>
              </Button>

              {/* Scan Entry */}
              <Button
                onClick={handleScanEntry}
                className="h-24 bg-white/20 hover:bg-white/30 backdrop-blur-lg border-2 border-white/50 flex flex-col items-center justify-center gap-2 shadow-xl hover:scale-105 transition-transform"
              >
                <Camera className="h-8 w-8" />
                <div className="text-center">
                  <div className="font-bold">Scan Order</div>
                  <div className="text-xs opacity-90">OCR from order book</div>
                </div>
              </Button>

              {/* Manual Entry */}
              <Button
                onClick={handleManualEntry}
                className="h-24 bg-white/20 hover:bg-white/30 backdrop-blur-lg border-2 border-white/50 flex flex-col items-center justify-center gap-2 shadow-xl hover:scale-105 transition-transform"
              >
                <PenTool className="h-8 w-8" />
                <div className="text-center">
                  <div className="font-bold">Manual Entry</div>
                  <div className="text-xs opacity-90">Type order details</div>
                </div>
              </Button>
            </div>
          </Card>

          {/* Dashboard Metrics */}
          {loadingMetrics ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map(i => (
                <Card key={i} className="p-4 animate-pulse">
                  <div className="h-16 bg-gray-200 dark:bg-gray-700 rounded"></div>
                </Card>
              ))}
            </div>
          ) : metrics ? (
            <>
              {/* Key Metrics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {/* Total Orders */}
                <Card className="p-4 hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate('/orders')}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Total Orders</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">
                        {metrics.total_orders || 0}
                      </p>
                    </div>
                    <Package className="h-10 w-10 text-blue-500" />
                  </div>
                </Card>

                {/* In Progress */}
                <Card className="p-4 hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate('/orders?status=in_progress')}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">In Progress</p>
                      <p className="text-2xl font-bold text-yellow-600">
                        {metrics.in_progress_count || 0}
                      </p>
                    </div>
                    <Clock className="h-10 w-10 text-yellow-500" />
                  </div>
                </Card>

                {/* Ready for Delivery */}
                <Card className="p-4 hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate('/orders?status=ready')}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Ready</p>
                      <p className="text-2xl font-bold text-green-600">
                        {metrics.ready_count || 0}
                      </p>
                    </div>
                    <CheckCircle2 className="h-10 w-10 text-green-500" />
                  </div>
                </Card>

                {/* Total Value */}
                <Card className="p-4 hover:shadow-lg transition-shadow">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Total Value</p>
                      <p className="text-lg font-bold text-gray-900 dark:text-white">
                        {formatCurrency(metrics.total_order_value || 0)}
                      </p>
                    </div>
                    <IndianRupee className="h-10 w-10 text-purple-500" />
                  </div>
                </Card>
              </div>

              {/* Urgent Actions */}
              {metrics.urgent_actions && metrics.urgent_actions.length > 0 && (
                <Card className="p-4 bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                    <h3 className="font-bold text-red-900 dark:text-red-100">Urgent Actions Required</h3>
                  </div>
                  <div className="space-y-2">
                    {metrics.urgent_actions.map((action, idx) => (
                      <div key={idx} className="text-sm text-red-800 dark:text-red-200 flex items-start gap-2">
                        <span className="text-red-600">•</span>
                        <span>{action}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          ) : null}

          {/* Orders Due Soon */}
          {ordersDueSoon && ordersDueSoon.length > 0 && (
            <Card className="p-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-blue-500" />
                  Orders Due Soon
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/orders')}
                >
                  View All
                </Button>
              </div>
              <div className="space-y-3">
                {ordersDueSoon.slice(0, 5).map((order) => {
                  const daysUntil = getDaysUntilDelivery(order.expected_delivery_date);
                  const isUrgent = daysUntil !== null && daysUntil <= 7;

                  return (
                    <div
                      key={order.id}
                      onClick={() => navigate(`/orders/${order.id}`)}
                      className="p-3 bg-gray-50 dark:bg-gray-800 rounded-lg hover:shadow-md transition-shadow cursor-pointer"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-gray-900 dark:text-white">
                            {order.order_number}
                          </span>
                          <Badge className={`${getStatusColor(order.status)} text-white text-xs`}>
                            {getStatusLabel(order.status)}
                          </Badge>
                        </div>
                        {isUrgent && (
                          <Badge variant="destructive" className="text-xs">
                            {daysUntil === 0 ? 'Today' : `${daysUntil}d left`}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                        <User className="h-4 w-4" />
                        <span>{order.customer_name}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2 text-xs text-gray-500 dark:text-gray-500">
                        <span>Delivery: {formatDate(order.expected_delivery_date)}</span>
                        <span className="font-semibold">{formatCurrency(order.grand_total)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Quick Stats */}
          <div className="grid grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="text-center">
                <p className="text-3xl font-bold text-green-600">
                  {metrics?.payment_collected_this_month ? formatCurrency(metrics.payment_collected_this_month) : '₹0'}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Collected This Month</p>
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-center">
                <p className="text-3xl font-bold text-orange-600">
                  {metrics?.pending_balance ? formatCurrency(metrics.pending_balance) : '₹0'}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Pending Balance</p>
              </div>
            </Card>
          </div>

          {/* View All Orders Button */}
          <Button
            className="w-full h-12 bg-gradient-to-r from-blue-500 to-purple-500 hover:from-blue-600 hover:to-purple-600 text-white font-semibold shadow-lg"
            onClick={() => navigate('/orders')}
          >
            <Package className="h-5 w-5 mr-2" />
            View All Orders
          </Button>
        </div>
      </div>
    </PullToRefresh>
  );
};

export default OrderDashboard;
