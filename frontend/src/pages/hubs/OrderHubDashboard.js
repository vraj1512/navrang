import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Package, TrendingUp, Clock, CheckCircle, PlusCircle, Users, Calendar } from 'lucide-react';

/**
 * Order Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
 */
const OrderHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    totalOrders: 0,
    todayOrders: 0,
    pendingOrders: 0,
    inProgress: 0,
    completedToday: 0,
    avgCompletionTime: 0
  });
  const [activeOrders, setActiveOrders] = useState([]);
  const [todaysDeliveries, setTodaysDeliveries] = useState([]);

  useEffect(() => {
    fetchOrderData();
  }, []);

  const fetchOrderData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/analytics/order-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          totalOrders: metricsRes.data.total || 0,
          todayOrders: metricsRes.data.today || 0,
          pendingOrders: metricsRes.data.pending || 0,
          inProgress: metricsRes.data.in_progress || 0,
          completedToday: metricsRes.data.completed_today || 0,
          avgCompletionTime: metricsRes.data.avg_time || 0
        });
      }

      const activeRes = await get('/orders?status=in_progress&page_size=10').catch(() => ({ data: { items: [] } }));
      if (activeRes.data?.items) {
        setActiveOrders(activeRes.data.items);
      }

      // Filter completed orders for today's deliveries client-side
      const deliveryRes = await get('/orders?status=completed&page_size=50').catch(() => ({ data: { items: [] } }));
      if (deliveryRes.data?.items) {
        const today = new Date().toISOString().slice(0, 10);
        const todayItems = deliveryRes.data.items.filter(o => {
          const d = o.delivery_date || o.expected_delivery || o.created_at || '';
          return d.slice(0, 10) === today;
        });
        setTodaysDeliveries(todayItems.length > 0 ? todayItems : deliveryRes.data.items.slice(0, 10));
      }
    } catch (error) {
      console.error('Order hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { label: 'New Order', icon: PlusCircle, route: '/orders/new', color: 'bg-blue-600', desc: 'Create new order' },
    { label: 'All Orders', icon: Package, route: '/orders', color: 'bg-purple-600', desc: 'View all orders' },
    { label: 'In Progress', icon: Clock, route: '/orders?status=in_progress', color: 'bg-amber-600', desc: 'Active orders' },
    { label: 'Completed', icon: CheckCircle, route: '/orders?status=completed', color: 'bg-emerald-600', desc: 'Completed orders' }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              ← <span className="hidden sm:inline">Back to Dashboard</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center justify-center gap-2">
                <Package className="w-6 h-6 sm:w-7 sm:h-7 text-blue-600" />
                Order Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
                {metrics.pendingOrders} pending orders
              </p>
            </div>

            <button
              onClick={fetchOrderData}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
              title="Refresh"
            >
              🔄
            </button>
          </div>
        </div>
      </div>

      {/* Main Content - Responsive Grid */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Today's Orders</p>
            <p className="text-2xl sm:text-3xl font-bold text-blue-600 mt-2">{loading ? '...' : metrics.todayOrders}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Pending</p>
            <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2">{loading ? '...' : metrics.pendingOrders}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">In Progress</p>
            <p className="text-2xl sm:text-3xl font-bold text-purple-600 mt-2">{loading ? '...' : metrics.inProgress}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Completed Today</p>
            <p className="text-2xl sm:text-3xl font-bold text-emerald-600 mt-2">{loading ? '...' : metrics.completedToday}</p>
          </Card>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Active Orders */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-600" />
                Active Orders
              </h2>
              <button
                onClick={() => navigate('/orders?status=in_progress')}
                className="text-sm text-blue-600 dark:text-blue-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : activeOrders.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">📭</p>
                <p className="text-sm sm:text-base">No active orders</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {activeOrders.map((order) => (
                  <Card
                    key={order.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => navigate(`/orders/${order.id}`)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 sm:gap-3 mb-1">
                          <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center flex-shrink-0">
                            <Users className="w-5 h-5 text-blue-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{order.customer_name}</p>
                            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">{order.order_number}</p>
                          </div>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-amber-600 text-sm sm:text-base">₹{(order.grand_total || 0).toLocaleString('en-IN')}</p>
                        <p className="text-xs text-gray-500">{order.status}</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* Today's Deliveries */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-emerald-600" />
                Today's Deliveries
              </h2>
              <button
                onClick={() => navigate('/orders?status=completed')}
                className="text-sm text-blue-600 dark:text-blue-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : todaysDeliveries.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">📅</p>
                <p className="text-sm sm:text-base">No deliveries today</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {todaysDeliveries.map((order) => (
                  <Card
                    key={order.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => navigate(`/orders/${order.id}`)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 sm:gap-3 mb-1">
                          <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0">
                            <Users className="w-5 h-5 text-emerald-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{order.customer_name}</p>
                            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">{order.order_number}</p>
                          </div>
                        </div>
                      </div>
                      {order.balance_remaining > 0 && (
                        <div className="flex-shrink-0">
                          <span className="px-2 sm:px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs font-bold">
                            ₹{(order.balance_remaining || 0).toLocaleString('en-IN')} due
                          </span>
                        </div>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-6">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <Package className="w-5 h-5" />
            Quick Actions
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => navigate(action.route)}
                className="group flex flex-col items-center justify-center p-4 sm:p-6 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg hover:border-blue-300 dark:hover:border-blue-700 active:scale-[0.98] transition-all"
              >
                <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl ${action.color} flex items-center justify-center mb-2 group-hover:scale-110 transition-transform`}>
                  <action.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                </div>
                <span className="text-sm sm:text-base font-medium text-gray-900 dark:text-white text-center">{action.label}</span>
                <span className="text-xs text-gray-500 dark:text-gray-400 text-center hidden sm:block">{action.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export default OrderHubDashboard;
