import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Sparkles, HandCoins, Users, Package, Bell } from 'lucide-react';

import AppLayout from '../../components/AppLayout';
/**
 * Operations Hub Dashboard
 * Fully responsive - mobile (99%) and desktop/web
 */
const OperationsHubDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    pendingEntries: 0,
    todayProduction: 0,
    inventoryLevel: 0,
    supplierBalances: 0,
    todaySettlements: 0,
    pendingReturns: 0
  });
  const [approvalQueue, setApprovalQueue] = useState([]);
  const [supplierStatus, setSupplierStatus] = useState([]);

  useEffect(() => {
    fetchOperationsData();
  }, []);

  const fetchOperationsData = async () => {
    setLoading(true);
    try {
      const metricsRes = await get('/analytics/operations-metrics').catch(() => ({ data: {} }));
      if (metricsRes.data) {
        setMetrics({
          pendingEntries: metricsRes.data.pending_entries || 0,
          todayProduction: metricsRes.data.today_production || 0,
          inventoryLevel: metricsRes.data.inventory_level || 0,
          supplierBalances: metricsRes.data.supplier_balances || 0,
          todaySettlements: metricsRes.data.today_settlements || 0,
          pendingReturns: metricsRes.data.pending_returns || 0
        });
      }

      const approvalRes = await get('/approvals?page_size=10&status=pending').catch(() => ({ data: { items: [] } }));
      if (approvalRes.data?.items) {
        setApprovalQueue(approvalRes.data.items);
      }

      const supplierRes = await get('/suppliers?page_size=10').catch(() => ({ data: { items: [] } }));
      if (supplierRes.data?.items) {
        setSupplierStatus(supplierRes.data.items);
      }
    } catch (error) {
      console.error('Operations hub data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const quickActions = [
    { label: 'Jewellery Entry', icon: Sparkles, route: '/jewellery-entry', color: 'bg-purple-600', desc: 'Add new stock' },
    { label: 'Settlement', icon: HandCoins, route: '/settlement', color: 'bg-emerald-600', desc: 'Supplier settlement' },
    { label: 'Suppliers', icon: Users, route: '/suppliers', color: 'bg-blue-600', desc: 'Manage suppliers' },
    { label: 'Inventory', icon: Package, route: '/inventory', color: 'bg-amber-600', desc: 'View inventory' }
  ];

  return (
    <AppLayout>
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
                <HandCoins className="w-6 h-6 sm:w-7 sm:h-7 text-purple-600" />
                Operations Hub
              </h1>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
                {metrics.pendingEntries} pending approvals
              </p>
            </div>

            <button
              onClick={fetchOperationsData}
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
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Pending Entries</p>
            <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2">{loading ? '...' : metrics.pendingEntries}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Today's Production</p>
            <p className="text-2xl sm:text-3xl font-bold text-purple-600 mt-2">{loading ? '...' : `${metrics.todayProduction}g`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Gold Inventory</p>
            <p className="text-2xl sm:text-3xl font-bold text-amber-600 mt-2">{loading ? '...' : `${metrics.inventoryLevel}g`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-6 hover:shadow-lg transition-shadow">
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 uppercase font-medium">Supplier Balances</p>
            <p className="text-2xl sm:text-3xl font-bold text-blue-600 mt-2">{loading ? '...' : `₹${(metrics.supplierBalances / 1000).toFixed(0)}K`}</p>
          </Card>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Approval Queue */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Bell className="w-5 h-5 text-amber-600" />
                Approval Queue
              </h2>
              <button
                onClick={() => navigate('/notifications')}
                className="text-sm text-purple-600 dark:text-purple-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : approvalQueue.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">✅</p>
                <p className="text-sm sm:text-base">All caught up!</p>
                <p className="text-xs sm:text-sm mt-1">No pending approvals</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {approvalQueue.map((item) => (
                  <Card
                    key={item.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => navigate('/notifications')}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="text-xl sm:text-2xl">{item.type === 'jewellery_entry' ? '💎' : '💰'}</span>
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">
                            {item.type === 'jewellery_entry' ? 'Jewellery Entry' : 'Settlement'}
                          </p>
                          <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 truncate">{item.submitted_by_name}</p>
                        </div>
                      </div>
                      <span className="text-xs px-2 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-bold flex-shrink-0">
                        Pending
                      </span>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* Supplier Status */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-purple-600" />
                Suppliers
              </h2>
              <button
                onClick={() => navigate('/suppliers')}
                className="text-sm text-purple-600 dark:text-purple-400 font-medium hover:underline"
              >
                View All →
              </button>
            </div>

            {loading ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                Loading...
              </Card>
            ) : supplierStatus.length === 0 ? (
              <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 sm:p-8 text-center text-gray-600 dark:text-gray-400">
                <p className="text-3xl sm:text-4xl mb-2">👥</p>
                <p className="text-sm sm:text-base">No suppliers found</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {supplierStatus.map((supplier) => (
                  <Card
                    key={supplier.id}
                    className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 sm:p-5 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => navigate(`/suppliers/${supplier.id}`)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center flex-shrink-0">
                          <span className="text-purple-700 dark:text-purple-400 font-bold text-sm sm:text-base">{supplier.name?.charAt(0) || '?'}</span>
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 dark:text-white text-sm sm:text-base truncate">{supplier.name}</p>
                          <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 truncate">{supplier.specialization || 'Gold'}</p>
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className={`text-sm sm:text-base font-bold ${(supplier.balance || 0) > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          ₹{Math.abs(supplier.balance || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs text-gray-500">{(supplier.balance || 0) > 0 ? 'Receivable' : 'Payable'}</p>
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
            <Sparkles className="w-5 h-5" />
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
  </AppLayout>
  );
};

export default OperationsHubDashboard;
