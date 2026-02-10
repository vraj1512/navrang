import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { IndianRupee, TrendingUp, AlertCircle, Calendar, Users, Bell, Wallet } from 'lucide-react';

/**
 * Finance Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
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

      const overdueRes = await get('/customer-installments?status=overdue&page_size=10').catch(() => ({ data: { items: [] } }));
      if (overdueRes.data?.items) {
        setOverdueAlerts(overdueRes.data.items);
      }

      const scheduleRes = await get('/customer-installments?due_date=today&page_size=10').catch(() => ({ data: { items: [] } }));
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
    { label: 'Installments', icon: TrendingUp, route: '/customer-installments', color: 'bg-emerald-600', desc: 'View all plans' },
    { label: 'New Debit', icon: IndianRupee, route: '/customer-debits', color: 'bg-blue-600', desc: 'Add new debit' },
    { label: 'Reminders', icon: Bell, route: '/payment-reminders', color: 'bg-amber-600', desc: 'Send reminders' },
    { label: 'Customers', icon: Users, route: '/customers', color: 'bg-purple-600', desc: 'Manage customers' }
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
                <Wallet className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-600" />
                Finance Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
                {formatCurrency(metrics.pendingReceivables)} pending receivables
              </p>
            </div>

            <button
              onClick={fetchFinanceData}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
              title="Refresh"
            >
              🔄
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24">

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Today's Collections</p>
            <p className="text-2xl sm:text-3xl font-bold text-emerald-600 mt-2">{loading ? '...' : formatCurrency(metrics.todayCollections)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Pending Receivables</p>
            <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2">{loading ? '...' : formatCurrency(metrics.pendingReceivables)}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Overdue</p>
            <p className="text-2xl sm:text-3xl font-bold text-red-600 mt-2">{loading ? '...' : metrics.overdueInstallments}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Active Plans</p>
            <p className="text-2xl sm:text-3xl font-bold text-blue-600 mt-2">{loading ? '...' : metrics.activePlans}</p>
          </Card>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Overdue Alerts */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-600" />
                Overdue Alerts
              </h2>
              <button
                onClick={() => navigate('/customer-installments?status=overdue')}
                className="text-sm text-red-600 dark:text-red-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : overdueAlerts.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">✅</p>
                <p className="text-sm sm:text-base">No overdue payments</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {overdueAlerts.map((item) => (
                  <Card
                    key={item.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group border-l-4 border-red-500"
                    onClick={() => navigate(`/customer-installments`)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{item.customer_name}</p>
                        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                          {item.due_date && new Date(item.due_date).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-red-600 text-sm sm:text-base">{formatCurrency(item.amount_due)}</p>
                        <p className="text-xs text-red-500">Overdue</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* Today's Schedule */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-blue-600" />
                Today's Schedule
              </h2>
              <button
                onClick={() => navigate('/customer-installments?due_date=today')}
                className="text-sm text-blue-600 dark:text-blue-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : todaySchedule.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">📅</p>
                <p className="text-sm sm:text-base">No payments due today</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {todaySchedule.map((item) => (
                  <Card
                    key={item.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => navigate(`/customer-installments`)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{item.customer_name}</p>
                        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">Installment #{item.installment_number}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-emerald-600 text-sm sm:text-base">{formatCurrency(item.amount_due)}</p>
                        <p className="text-xs text-gray-500">Due Today</p>
                      </div>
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
            <TrendingUp className="w-5 h-5" />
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

export default FinanceHubDashboard;
