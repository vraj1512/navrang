import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';

/**
 * 💰 Finance Hub Dashboard
 *
 * All financial operations - installments, debits, reminders
 * Green/Gold gradient theme
 */
const FinanceHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    todayCollections: 0,
    pendingReceivables: 0,
    overdueInstallments: 0,
    activePlans: 0,
    todayReminders: 0,
    cashFlow: 0
  });
  const [overdueAlerts, setOverdueAlerts] = useState([]);
  const [todayRemindersList, setTodayRemindersList] = useState([]);

  useEffect(() => {
    fetchFinanceData();
  }, []);

  const fetchFinanceData = async () => {
    setLoading(true);
    try {
      // Fetch finance metrics
      const metricsRes = await get('/analytics/finance-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          todayCollections: metricsRes.data.today_collections || 0,
          pendingReceivables: metricsRes.data.pending_receivables || 0,
          overdueInstallments: metricsRes.data.overdue_installments || 0,
          activePlans: metricsRes.data.active_plans || 0,
          todayReminders: metricsRes.data.today_reminders || 0,
          cashFlow: metricsRes.data.cash_flow || 0
        });
      }

      // Fetch overdue alerts
      const overdueRes = await get('/customer-installments/overdue?page_size=5').catch(() => ({ data: { items: [] } }));
      if (overdueRes.data?.items) {
        setOverdueAlerts(overdueRes.data.items);
      }

      // Fetch today's reminders
      const remindersRes = await get('/payment-reminders/due-today').catch(() => ({ data: [] }));
      if (Array.isArray(remindersRes.data)) {
        setTodayRemindersList(remindersRes.data);
      }
    } catch (error) {
      console.error('Finance hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { id: 'new-plan', label: 'New Plan', icon: '📋', route: '/customer-installments/new' },
    { id: 'new-debit', label: 'New Debit', icon: '💳', route: '/customer-debits/new' },
    { id: 'reminders', label: 'Reminders', icon: '🔔', route: '/payment-reminders' },
    { id: 'all-plans', label: 'All Plans', icon: '📊', route: '/customer-installments' }
  ];

  const formatCurrency = (amount) => `₹${amount.toLocaleString('en-IN')}`;

  return (
    <div className="hub-dashboard" style={{
      background: 'linear-gradient(135deg, #050a14 0%, #0a1628 50%, #064e3b 100%)'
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
              <h1 className="text-white text-lg font-bold">💰 Finance Hub</h1>
              <p className="text-white/60 text-xs">
                {formatCurrency(metrics.pendingReceivables)} receivables
              </p>
            </div>

            <button
              onClick={fetchFinanceData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="finance" className="p-4">
              <p className="text-white/60 text-xs uppercase">Today's Collections</p>
              <p className="text-2xl font-bold mt-1" style={{
                background: 'linear-gradient(135deg, #10B981, #059669)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>{loading ? '...' : formatCurrency(metrics.todayCollections)}</p>
            </GlassCard>

            <GlassCard variant="finance" className="p-4">
              <p className="text-white/60 text-xs uppercase">Pending Receivables</p>
              <p className="text-2xl font-bold mt-1 text-amber-400">{loading ? '...' : formatCurrency(metrics.pendingReceivables)}</p>
            </GlassCard>

            <GlassCard variant="finance" className="p-4">
              <p className="text-white/60 text-xs uppercase">Overdue</p>
              <p className="text-2xl font-bold mt-1 text-red-400">{loading ? '...' : metrics.overdueInstallments}</p>
            </GlassCard>

            <GlassCard variant="finance" className="p-4">
              <p className="text-white/60 text-xs uppercase">Active Plans</p>
              <p className="text-2xl font-bold mt-1 text-green-400">{loading ? '...' : metrics.activePlans}</p>
            </GlassCard>
          </div>
        </div>

        {/* Collection Progress */}
        <div className="px-4 py-4">
          <GlassCard variant="finance" className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-white/60 text-xs uppercase">Daily Collection Goal</p>
                <p className="text-white text-lg font-bold mt-1">
                  {loading ? '...' : formatCurrency(metrics.todayCollections)}
                  <span className="text-white/40 text-sm"> / ₹50,000</span>
                </p>
              </div>
              <div className="w-16 h-16 relative">
                <svg className="w-16 h-16 transform -rotate-90">
                  <circle cx="32" cy="32" r="28" stroke="rgba(255,255,255,0.1)" strokeWidth="4" fill="none" />
                  <circle
                    cx="32" cy="32" r="28"
                    stroke="url(#gradient)"
                    strokeWidth="4"
                    fill="none"
                    strokeDasharray={`${2 * Math.PI * 28}`}
                    strokeDashoffset={`${2 * Math.PI * 28 * (1 - (loading ? 0 : Math.min(metrics.todayCollections / 50000, 1)))}`}
                    strokeLinecap="round"
                  />
                  <defs>
                    <linearGradient id="gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#059669" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-white text-xs font-bold">
                    {loading ? '...' : `${Math.round((metrics.todayCollections / 50000) * 100)}%`}
                  </span>
                </div>
              </div>
            </div>
          </GlassCard>
        </div>

        {/* Overdue Alerts */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>⚠️</span>
              <span>Overdue Alerts</span>
            </h2>
            <button
              onClick={() => navigate('/customer-installments?filter=overdue')}
              className="text-green-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : overdueAlerts.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">✅</p>
              <p>No overdue payments</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {overdueAlerts.map((alert) => (
                <GlassCard
                  key={alert.id}
                  variant="finance"
                  className="p-4 border-red-500/30 active:scale-[0.98]"
                  onClick={() => navigate(`/customers/${alert.customer_id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <p className="text-white font-semibold">{alert.customer_name}</p>
                      <p className="text-white/60 text-sm">
                        Due: {new Date(alert.due_date).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-red-400 font-bold">₹{(alert.amount || 0).toLocaleString('en-IN')}</p>
                      <p className="text-white/40 text-xs">{alert.days_overdue} days overdue</p>
                    </div>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Payment Reminders */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>🔔</span>
              <span>Reminders Due</span>
            </h2>
            <button
              onClick={() => navigate('/payment-reminders')}
              className="text-green-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : todayRemindersList.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">🔔</p>
              <p>No reminders due today</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {todayRemindersList.slice(0, 5).map((reminder) => (
                <GlassCard
                  key={reminder.id}
                  variant="finance"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/payment-reminders`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <p className="text-white font-semibold">{reminder.customer_name}</p>
                      <p className="text-white/60 text-sm">{reminder.reminder_type}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-amber-400 font-bold">₹{(reminder.amount || 0).toLocaleString('en-IN')}</p>
                      <p className="text-white/40 text-xs">
                        Due: {new Date(reminder.due_date).toLocaleDateString('en-IN')}
                      </p>
                    </div>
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
          <p className="text-white/30 text-xs">Finance Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default FinanceHubDashboard;
