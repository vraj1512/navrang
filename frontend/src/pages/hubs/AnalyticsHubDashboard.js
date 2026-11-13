import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { useSecondFirm } from '../../contexts/SecondFirmContext';
import { Card } from '../../components/ui/card';
import { BarChart3, TrendingUp, TrendingDown, FileText, IndianRupee, Users, PieChart } from 'lucide-react';

/**
 * Analytics Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
 */
const AnalyticsHubDashboard = () => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    totalCashPending: 0,
    totalFinePending: 0,
    todayEntries: 0,
    monthEntries: 0,
    entriesChangePercent: 0,
    pendingApprovals: 0,
    totalSuppliers: 0,
    totalCustomers: 0,
    overdueInstallments: 0
  });

  useEffect(() => {
    fetchAnalyticsData();
  }, []);

  const fetchAnalyticsData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/analytics/dashboard-metrics', { params: { firm_id: currentFirmId } }).catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          totalCashPending: metricsRes.data.total_cash_pending || 0,
          totalFinePending: metricsRes.data.total_fine_pending || 0,
          todayEntries: metricsRes.data.today_entries_count || 0,
          monthEntries: metricsRes.data.month_entries_count || 0,
          entriesChangePercent: metricsRes.data.entries_change_percent || 0,
          pendingApprovals: metricsRes.data.pending_approvals_count || 0,
          totalSuppliers: metricsRes.data.total_suppliers || 0,
          totalCustomers: metricsRes.data.total_customers || 0,
          overdueInstallments: metricsRes.data.overdue_installments || 0
        });
      }
    } catch (error) {
      console.error('Analytics hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value) => {
    if (!value) return '₹0';
    return '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  };

  const quickActions = [
    { label: 'Reports', icon: FileText, route: '/reports', color: 'bg-[#F1ECE3] dark:bg-[#2A231D]', desc: 'View reports' },
    { label: 'Master Ledger', icon: BarChart3, route: '/master-ledger-analytics', color: 'bg-[#F1ECE3] dark:bg-[#2A231D]', desc: 'Analytics' },
    { label: 'Ledger', icon: IndianRupee, route: '/ledger', color: 'bg-[hsl(var(--success))]', desc: 'Account ledger' },
    { label: 'Customers', icon: Users, route: '/customers', color: 'bg-[#B58A3A]', desc: 'Manage customers' }
  ];

  return (
    <div className="min-h-screen bg-muted">
      {/* Header */}
      <div className="bg-card border-b border-border sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              <span className="hidden sm:inline">Back to Dashboard</span>
            </button>

            <div className="flex-1 text-center">
              <h1 className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-white flex items-center justify-center gap-2">
                <PieChart className="w-6 h-6 sm:w-7 sm:h-7 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                Analytics Hub
              </h1>
              <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 mt-1">
                {metrics.entriesChangePercent >= 0 ? '+' : ''}{metrics.entriesChangePercent}% vs last month
              </p>
            </div>

            <button
              onClick={fetchAnalyticsData}
              className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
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
          <Card className="bg-card p-4 sm:p-6 hover:shadow-card-hover transition-colors">
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 uppercase font-medium">Cash Pending</p>
            <p className="text-2xl sm:text-3xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mt-2">{loading ? '...' : formatCurrency(metrics.totalCashPending)}</p>
          </Card>

          <Card className="bg-card p-4 sm:p-6 hover:shadow-card-hover transition-colors">
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 uppercase font-medium">Entries This Month</p>
            <p className={`text-2xl sm:text-3xl font-bold mt-2 flex items-center gap-1 sm:gap-2 ${metrics.entriesChangePercent >= 0 ? 'text-[hsl(var(--success))]' : 'text-destructive'}`}>
              {loading ? '...' : (
                <>
                  {metrics.entriesChangePercent >= 0 ? <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" /> : <TrendingDown className="w-5 h-5 sm:w-6 sm:h-6" />}
                  {metrics.monthEntries}
                </>
              )}
            </p>
          </Card>

          <Card className="bg-card p-4 sm:p-6 hover:shadow-card-hover transition-colors">
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 uppercase font-medium">Customers</p>
            <p className="text-2xl sm:text-3xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9] mt-2">{loading ? '...' : metrics.totalCustomers}</p>
          </Card>

          {/* Pending Approvals KPI moved to Admin Control Panel + BottomNav indicator (single source of truth) */}
        </div>

        {/* Fine Gold Pending Banner */}
        <div className="mb-6">
          <Card className="bg-[#B58A3A] p-4 sm:p-6 lg:p-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <p className="text-amber-100 dark:text-[#C89B4B] text-xs sm:text-sm uppercase mb-2">Fine Gold Pending (grams)</p>
                <p className="text-white text-2xl sm:text-3xl lg:text-4xl font-bold">{loading ? '...' : `${metrics.totalFinePending?.toFixed(3)}g`}</p>
                <p className="text-[#7A591D] dark:text-[#C89B4B] text-xs mt-1">Across all supplier accounts</p>
              </div>
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white/20 rounded-full flex items-center justify-center flex-shrink-0">
                <TrendingUp className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
              </div>
            </div>
          </Card>
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-white mb-4 flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Quick Actions
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {quickActions.map((action) => (
              <button
                key={action.label}
                onClick={() => navigate(action.route)}
                className="group flex flex-col items-center justify-center p-4 sm:p-6 bg-white dark:bg-stone-800 rounded-xl shadow-md border border-stone-200 dark:border-stone-700 hover:shadow-lg hover:border-border active:scale-[0.98] transition-colors"
              >
                <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl ${action.color} flex items-center justify-center mb-2 transition-transform`}>
                  <action.icon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                </div>
                <span className="text-sm sm:text-base font-medium text-stone-900 dark:text-white text-center">{action.label}</span>
                <span className="text-xs text-stone-500 dark:text-stone-400 text-center hidden sm:block">{action.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};

export default AnalyticsHubDashboard;
