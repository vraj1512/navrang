import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import { Card } from '../../components/ui/card';
import { Sparkles, HandCoins, Users, Package, Bell, AlertCircle } from 'lucide-react';

/**
 * Operations Hub Dashboard
 * Clean design matching Ledger/JewelleryEntry color scheme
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

      const approvalRes = await get('/approvals?page_size=5&status=pending').catch(() => ({ data: { items: [] } }));
      if (approvalRes.data?.items) {
        setApprovalQueue(approvalRes.data.items);
      }

      const supplierRes = await get('/suppliers?page_size=5').catch(() => ({ data: { items: [] } }));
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
    { label: 'Jewellery Entry', icon: Sparkles, route: '/jewellery-entry', color: 'bg-purple-600' },
    { label: 'Settlement', icon: HandCoins, route: '/settlement', color: 'bg-emerald-600' },
    { label: 'Suppliers', icon: Users, route: '/suppliers', color: 'bg-blue-600' },
    { label: 'Inventory', icon: Package, route: '/inventory', color: 'bg-amber-600' }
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
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Operations Hub</h1>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              {metrics.pendingEntries} pending approvals
            </p>
          </div>

          <button
            onClick={fetchOperationsData}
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
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Pending Entries</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{loading ? '...' : metrics.pendingEntries}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Today's Production</p>
            <p className="text-2xl font-bold text-purple-600 mt-1">{loading ? '...' : `${metrics.todayProduction}g`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Gold Inventory</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{loading ? '...' : `${metrics.inventoryLevel}g`}</p>
          </Card>

          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4">
            <p className="text-xs text-gray-600 dark:text-gray-400 uppercase">Supplier Balances</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{loading ? '...' : `₹${(metrics.supplierBalances / 1000).toFixed(0)}K`}</p>
          </Card>
        </div>
      </div>

      {/* Approval Queue */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Bell className="w-5 h-5" />
            Approval Queue
          </h2>
          <button
            onClick={() => navigate('/notifications')}
            className="text-sm text-purple-600 dark:text-purple-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : approvalQueue.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">✅</p>
            <p>All caught up!</p>
            <p className="text-sm mt-1">No pending approvals</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {approvalQueue.map((item) => (
              <Card
                key={item.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate('/notifications')}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">{item.type === 'jewellery_entry' ? '💎' : '💰'}</span>
                      <p className="font-semibold text-gray-900 dark:text-white">
                        {item.type === 'jewellery_entry' ? 'Jewellery Entry' : 'Settlement'}
                      </p>
                    </div>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{item.submitted_by_name}</p>
                  </div>
                  <span className="text-xs px-2 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-bold">
                    Pending
                  </span>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Supplier Status */}
      <div className="px-4 py-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5" />
            Suppliers
          </h2>
          <button
            onClick={() => navigate('/suppliers')}
            className="text-sm text-purple-600 dark:text-purple-400 font-medium"
          >
            View All →
          </button>
        </div>

        {loading ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            Loading...
          </Card>
        ) : supplierStatus.length === 0 ? (
          <Card className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-6 text-center text-gray-600 dark:text-gray-400">
            <p className="text-3xl mb-2">👥</p>
            <p>No suppliers found</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {supplierStatus.map((supplier) => (
              <Card
                key={supplier.id}
                className="bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm p-4 active:scale-[0.98] transition-transform cursor-pointer"
                onClick={() => navigate(`/suppliers/${supplier.id}`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center">
                      <span className="text-purple-700 dark:text-purple-400 font-bold">{supplier.name?.charAt(0) || '?'}</span>
                    </div>
                    <div>
                      <p className="font-semibold text-gray-900 dark:text-white">{supplier.name}</p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">{supplier.specialization || 'Gold'}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-bold ${(supplier.balance || 0) > 0 ? 'text-green-600' : 'text-red-600'}`}>
                      ₹{Math.abs(supplier.balance || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-xs text-gray-500">
                      {(supplier.balance || 0) > 0 ? 'Receivable' : 'Payable'}
                    </p>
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

export default OperationsHubDashboard;
