import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { IndianRupee, TrendingUp, AlertCircle, Bell, Users, Calendar } from 'lucide-react';

/**
 * Finance Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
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
  const [todaySchedule, setTodaySchedule] = useState([]);

  useEffect(() => {
    fetchFinanceData();
  }, []);

  const fetchFinanceData = async () => {
    setLoading(true);
    try {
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

      const overdueRes = await get('/customer-installments?status=overdue&page_size=5').catch(() => ({ data: { items: [] } }));
      if (overdueRes.data?.items) {
        setOverdueAlerts(overdueRes.data.items);
      }

      const scheduleRes = await get('/customer-installments?due_date=today&page_size=5').catch(() => ({ data: { items: [] } }));
      if (scheduleRes.data?.items) {
        setTodaySchedule(scheduleRes.data.items);
      }
    } catch (error) {
      console.error('Finance hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  const quickActions = [
    { label: 'Installments', icon: TrendingUp, route: '/customer-installments', color: 'bg-emerald-600' },
    { label: 'New Debit', icon: IndianRupee, route: '/customer-debits', color: 'bg-blue-600' },
    { label: 'Reminders', icon: Bell, route: '/payment-reminders', color: 'bg-amber-600' },
    { label: 'Customers', icon: Users, route: '/customers', color: 'bg-purple-600' }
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
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Finance Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {formatCurrency(metrics.pendingReceivables)} pending receivables
            </p>
          </div>

          <button
            onClick={fetchFinanceData}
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
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Today's Collections</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{loading ? '...' : formatCurrency(metrics.todayCollections)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Pending Receivables</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{loading ? '...' : formatCurrency(metrics.pendingReceivables)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Overdue</p>
            <p className="text-2xl font-bold text-red-600 mt-1">{loading ? '...' : metrics.overdueInstallments}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Active Plans</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{loading ? '...' : metrics.activePlans}</p>
          </Card>
        </div>
      </div>

      {/* Overdue Alerts */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-600" />
            Overdue Alerts
          </h2>
          <button
            onClick={() => navigate('/customer-installments?status=overdue')}
            className="text-sm text-red-600 dark:text-red-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : overdueAlerts.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">✅</p>
            <p>No overdue payments</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {overdueAlerts.map((item) => (
              <Card
                key={item.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer border-l-4 border-red-500"
                onClick={() => navigate(`/customer-installments`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white">{item.customer_name}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {item.due_date && new Date(item.due_date).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-red-600">{formatCurrency(item.amount_due)}</p>
                    <p className="text-xs text-red-500">Overdue</p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Today's Schedule */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            Today's Schedule
          </h2>
          <button
            onClick={() => navigate('/customer-installments?due_date=today')}
            className="text-sm text-blue-600 dark:text-blue-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : todaySchedule.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">📅</p>
            <p>No payments due today</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {todaySchedule.map((item) => (
              <Card
                key={item.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate(`/customer-installments`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900 dark:text-white">{item.customer_name}</p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">Installment #{item.installment_number}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-emerald-600">{formatCurrency(item.amount_due)}</p>
                    <p className="text-xs text-gray-500">Due Today</p>
                  </div>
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

export default FinanceHubDashboard;
