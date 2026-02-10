import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get } from '../../utils/api';
import ParticleBackground from '../../components/hubs/ParticleBackground';
import GlassCard from '../../components/hubs/GlassCard';

/**
 * ⚙️ Operations Hub Dashboard
 *
 * Central dashboard for operational activities
 * Purple/Violet gradient theme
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
      // Fetch operations metrics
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

      // Fetch approval queue
      const approvalRes = await get('/approvals?page_size=5&status=pending').catch(() => ({ data: { items: [] } }));
      if (approvalRes.data?.items) {
        setApprovalQueue(approvalRes.data.items);
      }

      // Fetch supplier status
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
    { id: 'new-entry', label: 'New Entry', icon: '📝', route: '/jewellery-entries/new' },
    { id: 'settlement', label: 'Settlement', icon: '💰', route: '/settlements/new' },
    { id: 'suppliers', label: 'Suppliers', icon: '👥', route: '/suppliers' },
    { id: 'inventory', label: 'Inventory', icon: '📊', route: '/inventory' }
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
              <h1 className="text-white text-lg font-bold">⚙️ Operations Hub</h1>
              <p className="text-white/60 text-xs">
                {metrics.pendingEntries} pending approvals
              </p>
            </div>

            <button
              onClick={fetchOperationsData}
              className="w-10 h-10 rounded-full bg-white/10 backdrop-blur-xl flex items-center justify-center active:scale-90 transition-transform"
            >
              <span className="text-xl">🔄</span>
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="px-4 py-4">
          <div className="grid grid-cols-2 gap-3">
            <GlassCard variant="operations" className="p-4">
              <p className="text-white/60 text-xs uppercase">Pending Entries</p>
              <p className="text-2xl font-bold mt-1 text-amber-400">{loading ? '...' : metrics.pendingEntries}</p>
            </GlassCard>

            <GlassCard variant="operations" className="p-4">
              <p className="text-white/60 text-xs uppercase">Today's Production</p>
              <p className="text-2xl font-bold mt-1" style={{
                background: 'linear-gradient(135deg, #8B5CF6, #6D28D9)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text'
              }}>{loading ? '...' : `${metrics.todayProduction}g`}</p>
            </GlassCard>

            <GlassCard variant="operations" className="p-4">
              <p className="text-white/60 text-xs uppercase">Gold Inventory</p>
              <p className="text-2xl font-bold mt-1 text-amber-400">{loading ? '...' : `${metrics.inventoryLevel}g`}</p>
            </GlassCard>

            <GlassCard variant="operations" className="p-4">
              <p className="text-white/60 text-xs uppercase">Supplier Balances</p>
              <p className="text-2xl font-bold mt-1 text-blue-400">{loading ? '...' : `₹${(metrics.supplierBalances / 1000).toFixed(0)}K`}</p>
            </GlassCard>
          </div>
        </div>

        {/* Approval Queue */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>🔔</span>
              <span>Approval Queue</span>
            </h2>
            <button
              onClick={() => navigate('/approvals')}
              className="text-purple-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : approvalQueue.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">✅</p>
              <p>All caught up!</p>
              <p className="text-sm mt-1">No pending approvals</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {approvalQueue.map((item) => (
                <GlassCard
                  key={item.id}
                  variant="operations"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/approvals`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-lg">{item.type === 'jewellery_entry' ? '💎' : '💰'}</span>
                        <p className="text-white font-semibold">
                          {item.type === 'jewellery_entry' ? 'Jewellery Entry' : 'Settlement'}
                        </p>
                      </div>
                      <p className="text-white/60 text-sm">{item.submitted_by_name}</p>
                    </div>
                    <span className="text-xs px-2 py-1 rounded-full bg-amber-500/20 text-amber-400 font-bold">
                      Pending
                    </span>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Supplier Status */}
        <div className="px-4 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-white text-lg font-bold flex items-center gap-2">
              <span>👥</span>
              <span>Suppliers</span>
            </h2>
            <button
              onClick={() => navigate('/suppliers')}
              className="text-purple-400 text-sm font-medium"
            >
              View All →
            </button>
          </div>

          {loading ? (
            <GlassCard className="p-6 text-center text-white/60">
              Loading...
            </GlassCard>
          ) : supplierStatus.length === 0 ? (
            <GlassCard className="p-6 text-center text-white/60">
              <p className="text-3xl mb-2">👥</p>
              <p>No suppliers found</p>
            </GlassCard>
          ) : (
            <div className="space-y-3">
              {supplierStatus.map((supplier) => (
                <GlassCard
                  key={supplier.id}
                  variant="operations"
                  className="p-4 active:scale-[0.98]"
                  onClick={() => navigate(`/suppliers/${supplier.id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-purple-500/20 flex items-center justify-center">
                        <span className="text-purple-400 font-bold">{supplier.name?.charAt(0) || '?'}</span>
                      </div>
                      <div>
                        <p className="text-white font-semibold">{supplier.name}</p>
                        <p className="text-white/60 text-sm">{supplier.specialization || 'Gold'}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold ${(supplier.balance || 0) > 0 ? 'text-green-400' : 'text-red-400'}`}>
                        ₹{Math.abs(supplier.balance || 0).toLocaleString('en-IN')}
                      </p>
                      <p className="text-white/40 text-xs">
                        {(supplier.balance || 0) > 0 ? 'Receivable' : 'Payable'}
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
          <p className="text-white/30 text-xs">Operations Hub • Navrang Jewellers</p>
        </div>
      </div>
    </div>
  );
};

export default OperationsHubDashboard;
