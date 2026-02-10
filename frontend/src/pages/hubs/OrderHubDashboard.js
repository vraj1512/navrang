import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';

/**
 * 📦 Order Hub Dashboard
 *
 * Dedicated dashboard for all order-related operations
 * Blue/Purple gradient theme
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
      // Fetch order metrics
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

      // Fetch active orders
      const activeRes = await get('/orders?status=in_progress&page_size=5').catch(() => ({ data: { items: [] } }));
      if (activeRes.data?.items) {
        setActiveOrders(activeRes.data.items);
      }

      // Fetch today's deliveries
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
    { id: 'new-order', label: 'New Order', icon: '📝', route: '/orders/new' },
    { id: 'voice', label: 'Voice Entry', icon: '🎤', route: '/orders/voice' },
    { id: 'scan', label: 'Scan Entry', icon: '📸', route: '/orders/scan' },
    { id: 'all-orders', label: 'All Orders', icon: '📦', route: '/orders' }
  ];

  return (
    <div className="hub-dashboard" style={{
      background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #1e1b4b 100%)'
    }}>
      <ParticleBackground />

      <div className="relative z-10">
        {/* Header */}
        <div className="sticky top-0 z-20 backdrop-blur-xl bg-black/20 border-b border-white/10">
          <div className="px-4 py-3 flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">←</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-white text-lg font-bold">📦 Order Hub</h1>
              <p className="text-white/60 text-xs">
                {metrics.pendingOrders} pending orders
              </p>
            </div>

            <button
              onClick={fetchOrderData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="order" className="p-4">
              <p className="text-white/60 text-xs uppercase">Today's Orders</p>
              <p className="text-2xl font-bold mt-1" style={{
                background: 'linear-gradient(135deg, #3B82F6, #1D4ED8)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>{loading ? '...' : metrics.todayOrders}</p>
            </GlassCard>

            <GlassCard variant="order" className="p-4">
              <p className="text-white/60 text-xs uppercase">Pending</p>
              <p className="text-2xl font-bold mt-1 text-amber-400">{loading ? '...' : metrics.pendingOrders}</p>
            </GlassCard>

            <GlassCard variant="order" className="p-4">
              <p className="text-white/60 text-xs uppercase">In Progress</p>
              <p className="text-2xl font-bold mt-1 text-blue-400">{loading ? '...' : metrics.inProgress}</p>
            </GlassCard>

            <GlassCard variant="order" className="p-4">
              <p className="text-white/60 text-xs uppercase">Completed Today</p>
              <p className="text-2xl font-bold mt-1 text-green-400">{loading ? '...' : metrics.completedToday}</p>
            </GlassCard>
          </div>
        </div>

        {/* Active Orders */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>🔥</span>
              <span>Active Orders</span>
            </h2>
            <button
              onClick={() => navigate('/orders?status=in_progress')}
              className="text-blue-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : activeOrders.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">📭</p>
              <p>No active orders</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {activeOrders.map((order) => (
                <GlassCard
                  key={order.id}
                  variant="order"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/orders/${order.id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <p className="text-white font-semibold">{order.customer_name}</p>
                      <p className="text-white/60 text-sm">{order.order_number}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-amber-400 font-bold">₹{(order.grand_total || 0).toLocaleString('en-IN')}</p>
                      <p className="text-white/40 text-xs">{order.status}</p>
                    </div>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Today's Deliveries */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>📅</span>
              <span>Today's Deliveries</span>
            </h2>
            <button
              onClick={() => navigate('/orders?delivery_date=today')}
              className="text-blue-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : todaysDeliveries.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">📅</p>
              <p>No deliveries today</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {todaysDeliveries.map((order) => (
                <GlassCard
                  key={order.id}
                  variant="order"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/orders/${order.id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <p className="text-white font-semibold">{order.customer_name}</p>
                      <p className="text-white/60 text-sm">{order.order_number}</p>
                    </div>
                    {order.balance_remaining > 0 && (
                      <span className="px-2 py-1 rounded-full bg-amber-500/20 text-amber-400 text-xs font-bold">
                        ₹{(order.balance_remaining || 0).toLocaleString('en-IN')} due
                      </span>
                    )}
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="px-4 py-4">
          <h2 className="text-white text-lg font-bold mb-4 flex items-center gap-2">
            <span>⚡</span>
            <span>Quick Actions</span>
          </h2>

          <div className="grid grid-cols-2 gap-3">
            {quickActions.map((action) => (
              <button
                key={action.id}
                onClick={() => navigate(action.route)}
                className="glass-card p-4 flex flex-col items-center gap-2 active:scale-[0.98]"
              >
                <span className="text-3xl">{action.icon}</span>
                <span className="text-white text-sm font-medium">{action.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-8 text-center">
          <p className="text-white/30 text-xs">Order Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default OrderHubDashboard;
