import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Package, TrendingUp, Clock, CheckCircle, PlusCircle, Search } from 'lucide-react';

/**
 * Order Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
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

      const activeRes = await get('/orders?status=in_progress&page_size=5').catch(() => ({ data: { items: [] } }));
      if (activeRes.data?.items) {
        setActiveOrders(activeRes.data.items);
      }

      const deliveryRes = await get('/orders?delivery_date=today&page_size=5').catch(() => ({ data: { items: [] } }));
      if (deliveryRes.data?.items) {
        setTodaysDeliveries(deliveryRes.data.items);
      }
    } catch (error) {
      console.error('Order hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { label: 'New Order', icon: PlusCircle, route: '/orders/new', color: 'bg-blue-600' },
    { label: 'All Orders', icon: Package, route: '/orders', color: 'bg-purple-600' },
    { label: 'In Progress', icon: Clock, route: '/orders?status=in_progress', color: 'bg-amber-600' },
    { label: 'Completed', icon: CheckCircle, route: '/orders?status=completed', color: 'bg-emerald-600' }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">
      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50">
        <div className="px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
          >
            ←
          </button>

          <div className="flex-1 text-center">
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Order Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {metrics.pendingOrders} pending orders
            </p>
          </div>

          <button
            onClick={fetchOrderData}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700"
          >
            🔄
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="px-4 py-4">
        <div className="grid grid-cols-2 gap-3">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Today's Orders</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{loading ? '...' : metrics.todayOrders}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Pending</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{loading ? '...' : metrics.pendingOrders}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">In Progress</p>
            <p className="text-2xl font-bold text-purple-600 mt-1">{loading ? '...' : metrics.inProgress}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Completed Today</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{loading ? '...' : metrics.completedToday}</p>
          </Card>
        </div>
      </div>

      {/* Active Orders */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Active Orders</h2>
          <button
            onClick={() => navigate('/orders?status=in_progress')}
            className="text-sm text-blue-600 dark:text-blue-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : activeOrders.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">📭</p>
            <p>No active orders</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {activeOrders.map((order) => (
              <Card
                key={order.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate(`/orders/${order.id}`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white">{order.customer_name}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{order.order_number}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-amber-600">₹{(order.grand_total || 0).toLocaleString('en-IN')}</p>
                    <p className="text-xs text-gray-500">{order.status}</p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Today's Deliveries */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Today's Deliveries</h2>
          <button
            onClick={() => navigate('/orders?delivery_date=today')}
            className="text-sm text-blue-600 dark:text-blue-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : todaysDeliveries.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">📅</p>
            <p>No deliveries today</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {todaysDeliveries.map((order) => (
              <Card
                key={order.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate(`/orders/${order.id}`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white">{order.customer_name}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{order.order_number}</p>
                  </div>
                  {order.balance_remaining > 0 && (
                    <span className="px-2 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs font-bold">
                      ₹{(order.balance_remaining || 0).toLocaleString('en-IN')} due
                    </span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Quick Actions */}
      <div className="px-4 py-4 pb-24">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-4">Quick Actions</h2>

        <div className="grid grid-cols-2 gap-3">
          {quickActions.map((action) => (
            <button
              key={action.label}
              onClick={() => navigate(action.route)}
              className="flex flex-col items-center justify-center p-4 bg-white dark:bg-gray-800 rounded-xl shadow-md border border-slate-200 dark:border-gray-700 hover:shadow-lg active:scale-[0.98] transition-all"
            >
              <div className={`w-12 h-12 rounded-xl ${action.color} flex items-center justify-center mb-2`}>
                <action.icon className="w-6 h-6 text-white" />
              </div>
              <span className="text-sm font-medium text-gray-900 dark:text-white">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default OrderHubDashboard;
