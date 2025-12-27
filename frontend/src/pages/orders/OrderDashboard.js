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
  Plus,
  Sparkles,
  Crown,
  Star
} from 'lucide-react';

/**
 * 🏆 LUXURIOUS GOLD-THEMED ORDER DASHBOARD
 *
 * Premium jewellery-inspired design with:
 * - Gold gradients and shimmer effects
 * - Elegant animations
 * - Royal color palette
 * - Makes you LOVE it every time you see it!
 */
const OrderDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [metrics, setMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [ordersDueSoon, setOrdersDueSoon] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      setLoadingMetrics(true);
      const summaryResponse = await get('/orders/dashboard/summary');
      setMetrics(summaryResponse.data);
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
      'booked': 'from-blue-400 to-blue-600',
      'in_progress': 'from-amber-400 to-orange-500',
      'ready': 'from-green-400 to-emerald-600',
      'delivered': 'from-gray-400 to-gray-600',
      'on_hold': 'from-orange-400 to-red-500',
      'cancelled': 'from-red-400 to-red-600'
    };
    return colors[status] || 'from-gray-400 to-gray-600';
  };

  const getStatusLabel = (status) => {
    const labels = {
      'booked': '📝 Booked',
      'in_progress': '⚒️ In Progress',
      'ready': '✨ Ready',
      'delivered': '✅ Delivered',
      'on_hold': '⏸️ On Hold',
      'cancelled': '❌ Cancelled'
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
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-yellow-50 to-orange-50 dark:from-gray-900 dark:via-gray-800 dark:to-amber-900/20 pb-20">

        {/* PREMIUM HEADER with Gold Accents */}
        <div className="bg-gradient-to-r from-amber-600 via-yellow-500 to-amber-600 shadow-2xl sticky top-0 z-10">
          <div className="p-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 backdrop-blur-sm p-2 rounded-xl">
                  <Crown className="h-8 w-8 text-white animate-pulse" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold text-white drop-shadow-lg flex items-center gap-2">
                    Order Manager
                    <Sparkles className="h-5 w-5 text-yellow-200 animate-pulse" />
                  </h1>
                  <p className="text-sm text-amber-100">
                    Premium Jewellery Orders
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/orders/settings')}
                className="text-white hover:bg-white/20 backdrop-blur-sm border border-white/30"
              >
                <Filter className="h-4 w-4 mr-1" />
                Settings
              </Button>
            </div>

            {/* Elegant Search Bar */}
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-amber-700" />
                <Input
                  type="text"
                  placeholder="Search orders, customers..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSearchOrder()}
                  className="pl-10 bg-white/90 backdrop-blur-sm border-amber-300 focus:border-white focus:ring-2 focus:ring-white/50"
                />
              </div>
              <Button
                onClick={handleSearchOrder}
                className="bg-white text-amber-600 hover:bg-amber-50 font-semibold shadow-lg"
              >
                Go
              </Button>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-6">

          {/* 🏆 LUXURIOUS MULTI-MODAL ENTRY - PREMIUM GOLD CARDS */}
          <div className="relative">
            {/* Shimmer Effect Background */}
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer"></div>

            <Card className="relative overflow-hidden shadow-2xl border-2 border-amber-200">
              {/* Gold Gradient Background */}
              <div className="absolute inset-0 bg-gradient-to-br from-amber-100 via-yellow-100 to-orange-100 opacity-50"></div>

              <div className="relative p-6">
                <div className="text-center mb-6">
                  <div className="inline-flex items-center gap-2 mb-2">
                    <Star className="h-6 w-6 text-amber-600 animate-spin-slow" />
                    <h2 className="text-2xl font-bold bg-gradient-to-r from-amber-700 via-yellow-600 to-amber-700 bg-clip-text text-transparent">
                      Create New Order
                    </h2>
                    <Star className="h-6 w-6 text-amber-600 animate-spin-slow" />
                  </div>
                  <p className="text-sm text-amber-800">Choose your preferred method</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                  {/* VOICE ENTRY - PRIMARY GOLD */}
                  <button
                    onClick={handleVoiceEntry}
                    className="group relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-amber-500 via-yellow-500 to-amber-600 hover:from-amber-600 hover:via-yellow-600 hover:to-amber-700 shadow-xl hover:shadow-2xl transform hover:scale-105 transition-all duration-300"
                  >
                    <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent"></div>
                    <div className="relative flex flex-col items-center gap-3 text-white">
                      <div className="bg-white/20 backdrop-blur-sm p-4 rounded-full group-hover:bg-white/30 transition-all">
                        <Mic className="h-12 w-12 animate-pulse" />
                      </div>
                      <div className="text-center">
                        <div className="text-xl font-bold mb-1">🎤 Voice Entry</div>
                        <div className="text-sm opacity-90">Speak in Gujarati/English</div>
                      </div>
                      <div className="absolute top-2 right-2">
                        <Sparkles className="h-4 w-4 text-yellow-200 animate-pulse" />
                      </div>
                    </div>
                  </button>

                  {/* SCAN ENTRY - SILVER/PLATINUM */}
                  <button
                    onClick={handleScanEntry}
                    className="group relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-slate-400 via-gray-300 to-slate-500 hover:from-slate-500 hover:via-gray-400 hover:to-slate-600 shadow-xl hover:shadow-2xl transform hover:scale-105 transition-all duration-300"
                  >
                    <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent"></div>
                    <div className="relative flex flex-col items-center gap-3 text-white">
                      <div className="bg-white/20 backdrop-blur-sm p-4 rounded-full group-hover:bg-white/30 transition-all">
                        <Camera className="h-12 w-12" />
                      </div>
                      <div className="text-center">
                        <div className="text-xl font-bold mb-1">📷 Scan Order</div>
                        <div className="text-sm opacity-90">OCR from order book</div>
                      </div>
                    </div>
                  </button>

                  {/* MANUAL ENTRY - ROSE GOLD */}
                  <button
                    onClick={handleManualEntry}
                    className="group relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-rose-400 via-pink-300 to-rose-500 hover:from-rose-500 hover:via-pink-400 hover:to-rose-600 shadow-xl hover:shadow-2xl transform hover:scale-105 transition-all duration-300"
                  >
                    <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent"></div>
                    <div className="relative flex flex-col items-center gap-3 text-white">
                      <div className="bg-white/20 backdrop-blur-sm p-4 rounded-full group-hover:bg-white/30 transition-all">
                        <PenTool className="h-12 w-12" />
                      </div>
                      <div className="text-center">
                        <div className="text-xl font-bold mb-1">✍️ Manual Entry</div>
                        <div className="text-sm opacity-90">Type order details</div>
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </Card>
          </div>

          {/* PREMIUM METRICS CARDS */}
          {loadingMetrics ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map(i => (
                <Card key={i} className="p-4 animate-pulse bg-gradient-to-br from-amber-50 to-yellow-50">
                  <div className="h-20 bg-amber-200/50 rounded-lg"></div>
                </Card>
              ))}
            </div>
          ) : metrics ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">

                {/* Total Orders - Gold */}
                <Card
                  className="group p-5 hover:shadow-2xl transition-all cursor-pointer bg-gradient-to-br from-amber-100 via-yellow-50 to-amber-100 border-2 border-amber-200 hover:border-amber-400 transform hover:scale-105"
                  onClick={() => navigate('/orders')}
                >
                  <div className="flex flex-col items-center text-center gap-2">
                    <div className="bg-gradient-to-br from-amber-500 to-yellow-600 p-3 rounded-xl shadow-lg group-hover:shadow-xl transition-shadow">
                      <Package className="h-8 w-8 text-white" />
                    </div>
                    <div>
                      <p className="text-3xl font-bold bg-gradient-to-r from-amber-700 to-yellow-600 bg-clip-text text-transparent">
                        {metrics.total_orders || 0}
                      </p>
                      <p className="text-xs text-amber-700 font-semibold mt-1">Total Orders</p>
                    </div>
                  </div>
                </Card>

                {/* In Progress - Orange Gold */}
                <Card
                  className="group p-5 hover:shadow-2xl transition-all cursor-pointer bg-gradient-to-br from-orange-100 via-amber-50 to-orange-100 border-2 border-orange-200 hover:border-orange-400 transform hover:scale-105"
                  onClick={() => navigate('/orders?status=in_progress')}
                >
                  <div className="flex flex-col items-center text-center gap-2">
                    <div className="bg-gradient-to-br from-orange-500 to-amber-600 p-3 rounded-xl shadow-lg group-hover:shadow-xl transition-shadow">
                      <Clock className="h-8 w-8 text-white" />
                    </div>
                    <div>
                      <p className="text-3xl font-bold bg-gradient-to-r from-orange-700 to-amber-600 bg-clip-text text-transparent">
                        {metrics.in_progress_count || 0}
                      </p>
                      <p className="text-xs text-orange-700 font-semibold mt-1">In Progress</p>
                    </div>
                  </div>
                </Card>

                {/* Ready - Emerald */}
                <Card
                  className="group p-5 hover:shadow-2xl transition-all cursor-pointer bg-gradient-to-br from-emerald-100 via-green-50 to-emerald-100 border-2 border-emerald-200 hover:border-emerald-400 transform hover:scale-105"
                  onClick={() => navigate('/orders?status=ready')}
                >
                  <div className="flex flex-col items-center text-center gap-2">
                    <div className="bg-gradient-to-br from-emerald-500 to-green-600 p-3 rounded-xl shadow-lg group-hover:shadow-xl transition-shadow">
                      <CheckCircle2 className="h-8 w-8 text-white" />
                    </div>
                    <div>
                      <p className="text-3xl font-bold bg-gradient-to-r from-emerald-700 to-green-600 bg-clip-text text-transparent">
                        {metrics.ready_count || 0}
                      </p>
                      <p className="text-xs text-emerald-700 font-semibold mt-1">Ready</p>
                    </div>
                  </div>
                </Card>

                {/* Total Value - Purple/Royal */}
                <Card className="group p-5 hover:shadow-2xl transition-all bg-gradient-to-br from-purple-100 via-violet-50 to-purple-100 border-2 border-purple-200 hover:border-purple-400 transform hover:scale-105">
                  <div className="flex flex-col items-center text-center gap-2">
                    <div className="bg-gradient-to-br from-purple-500 to-violet-600 p-3 rounded-xl shadow-lg group-hover:shadow-xl transition-shadow">
                      <IndianRupee className="h-8 w-8 text-white" />
                    </div>
                    <div>
                      <p className="text-xl font-bold bg-gradient-to-r from-purple-700 to-violet-600 bg-clip-text text-transparent">
                        {formatCurrency(metrics.total_order_value || 0)}
                      </p>
                      <p className="text-xs text-purple-700 font-semibold mt-1">Total Value</p>
                    </div>
                  </div>
                </Card>
              </div>

              {/* Urgent Actions - Premium Alert */}
              {metrics.urgent_actions && metrics.urgent_actions.length > 0 && (
                <Card className="p-5 bg-gradient-to-br from-red-50 via-pink-50 to-red-50 border-2 border-red-300 shadow-xl">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="bg-gradient-to-br from-red-500 to-pink-600 p-2 rounded-lg">
                      <AlertCircle className="h-6 w-6 text-white animate-pulse" />
                    </div>
                    <h3 className="text-lg font-bold bg-gradient-to-r from-red-700 to-pink-600 bg-clip-text text-transparent">
                      Urgent Actions Required
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {metrics.urgent_actions.map((action, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-sm text-red-800">
                        <span className="text-red-600 font-bold">•</span>
                        <span>{action}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          ) : null}

          {/* Orders Due Soon - Elegant List */}
          {ordersDueSoon && ordersDueSoon.length > 0 && (
            <Card className="p-5 bg-gradient-to-br from-white to-amber-50/50 border-2 border-amber-200 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold bg-gradient-to-r from-amber-700 to-yellow-600 bg-clip-text text-transparent flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-amber-600" />
                  Orders Due Soon
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/orders')}
                  className="text-amber-700 hover:bg-amber-100"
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
                      className="group p-4 bg-gradient-to-r from-amber-50 to-yellow-50 hover:from-amber-100 hover:to-yellow-100 rounded-xl border-2 border-amber-200 hover:border-amber-400 shadow-md hover:shadow-xl transition-all cursor-pointer transform hover:scale-102"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-amber-900">{order.order_number}</span>
                          <Badge className={`bg-gradient-to-r ${getStatusColor(order.status)} text-white border-0 shadow-md`}>
                            {getStatusLabel(order.status)}
                          </Badge>
                        </div>
                        {isUrgent && (
                          <Badge className="bg-gradient-to-r from-red-500 to-pink-600 text-white border-0 shadow-md animate-pulse">
                            {daysUntil === 0 ? '🔥 Today' : `⚡ ${daysUntil}d left`}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-amber-800 mb-2">
                        <User className="h-4 w-4" />
                        <span className="font-semibold">{order.customer_name}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs text-amber-700">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {formatDate(order.expected_delivery_date)}
                        </span>
                        <span className="font-bold text-amber-900">{formatCurrency(order.grand_total)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Financial Summary - Premium Cards */}
          <div className="grid grid-cols-2 gap-4">
            <Card className="p-5 bg-gradient-to-br from-green-100 via-emerald-50 to-green-100 border-2 border-green-200 shadow-xl">
              <div className="text-center">
                <div className="bg-gradient-to-br from-green-500 to-emerald-600 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 shadow-lg">
                  <TrendingUp className="h-6 w-6 text-white" />
                </div>
                <p className="text-2xl font-bold bg-gradient-to-r from-green-700 to-emerald-600 bg-clip-text text-transparent">
                  {metrics?.payment_collected_this_month ? formatCurrency(metrics.payment_collected_this_month) : '₹0'}
                </p>
                <p className="text-xs text-green-700 font-semibold mt-2">Collected This Month</p>
              </div>
            </Card>

            <Card className="p-5 bg-gradient-to-br from-orange-100 via-amber-50 to-orange-100 border-2 border-orange-200 shadow-xl">
              <div className="text-center">
                <div className="bg-gradient-to-br from-orange-500 to-amber-600 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 shadow-lg">
                  <Clock className="h-6 w-6 text-white" />
                </div>
                <p className="text-2xl font-bold bg-gradient-to-r from-orange-700 to-amber-600 bg-clip-text text-transparent">
                  {metrics?.pending_balance ? formatCurrency(metrics.pending_balance) : '₹0'}
                </p>
                <p className="text-xs text-orange-700 font-semibold mt-2">Pending Balance</p>
              </div>
            </Card>
          </div>

          {/* View All Orders - Luxurious CTA */}
          <button
            onClick={() => navigate('/orders')}
            className="w-full group relative overflow-hidden rounded-2xl p-5 bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-500 hover:from-amber-600 hover:via-yellow-600 hover:to-amber-600 shadow-2xl hover:shadow-3xl transform hover:scale-105 transition-all duration-300"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent"></div>
            <div className="relative flex items-center justify-center gap-3 text-white text-xl font-bold">
              <Package className="h-6 w-6" />
              <span>View All Orders</span>
              <Sparkles className="h-5 w-5 animate-pulse" />
            </div>
          </button>
        </div>
      </div>
    </PullToRefresh>
  );
};

// Custom CSS for shimmer animation (add to global CSS or styled component)
const style = document.createElement('style');
style.textContent = `
  @keyframes shimmer {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(100%); }
  }
  .animate-shimmer {
    animation: shimmer 3s infinite;
  }
  @keyframes spin-slow {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  .animate-spin-slow {
    animation: spin-slow 3s linear infinite;
  }
`;
document.head.appendChild(style);

export default OrderDashboard;
