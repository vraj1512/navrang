import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import apiClient from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { toast } from 'sonner';
import {
import AppLayout from '../components/AppLayout';
  TrendingUp,
  TrendingDown,
  Scale,
  DollarSign,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  BarChart3,
  PieChart,
  ArrowUpCircle,
  ArrowDownCircle,
  Sparkles,
  Package,
  HandCoins,
  RefreshCcw
} from 'lucide-react';

const MasterLedgerAnalytics = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const supplierIdFromUrl = searchParams.get('supplier');

  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState(supplierIdFromUrl || '');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dateRange, setDateRange] = useState({ start: '', end: '' });

  useEffect(() => {
    fetchSuppliers();
  }, []);

  useEffect(() => {
    if (selectedSupplierId) {
      fetchAnalytics();
    }
  }, [selectedSupplierId]);

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers?page=1&page_size=1000');
      const supplierList = response.data.items || response.data;
      setSuppliers(supplierList);
    } catch (error) {
      console.error('Error fetching suppliers:', error);
      toast.error('Failed to load suppliers');
    }
  };

  const fetchAnalytics = async () => {
    if (!selectedSupplierId) return;

    setLoading(true);
    try {
      const response = await apiClient.get(`/ledger/supplier/${selectedSupplierId}`);
      const data = response.data;

      // Calculate comprehensive analytics
      const analytics = calculateAnalytics(data);
      setAnalytics(analytics);
    } catch (error) {
      console.error('Error fetching analytics:', error);
      toast.error('Failed to load analytics');
    } finally {
      setLoading(false);
    }
  };

  const calculateAnalytics = (data) => {
    const entries = data.entries || [];
    const settlements = data.settlements || [];
    const returns = data.returns || [];

    // Fine Gold Calculations
    const totalFineIn = entries.reduce((sum, entry) => sum + (entry.entry_fine_total || 0), 0);
    const totalFineOutSettlements = settlements
      .filter(s => ['fine_metal', 'rate_cut'].includes(s.settlement_type))
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const totalFineOutReturns = returns.reduce((sum, r) => sum + (r.amount || 0), 0);
    const totalFineOut = totalFineOutSettlements + totalFineOutReturns;
    const netFineBalance = totalFineIn - totalFineOut;

    // Cash Calculations
    const totalCashIn = entries.reduce((sum, entry) => sum + (entry.entry_cash_total || 0), 0);
    const totalCashOutPayments = settlements
      .filter(s => s.settlement_type === 'money')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const totalCashOutRateCuts = settlements
      .filter(s => s.settlement_type === 'rate_cut')
      .reduce((sum, s) => sum + (s.cash_paid || 0), 0);
    const totalCashOut = totalCashOutPayments + totalCashOutRateCuts;

    // Rate cut conversions add to cash pending
    const rateCutConversions = settlements
      .filter(s => s.settlement_type === 'rate_cut')
      .reduce((sum, s) => {
        const rate = s.rate_per_gram || 0;
        const amount = s.amount || 0;
          <AppLayout>
        return sum + (amount * rate);
          </AppLayout>
      }, 0);

    const netCashBalance = totalCashIn + rateCutConversions - totalCashOut;

    // Entry breakdowns
    const entriesByPurity = {};
    entries.forEach(entry => {
      entry.items?.forEach(item => {
        const purity = item.purity || 0;
        if (!entriesByPurity[purity]) {
          entriesByPurity[purity] = { count: 0, fine: 0, cash: 0 };
        }
        entriesByPurity[purity].count += 1;
        entriesByPurity[purity].fine += item.fine_payable || 0;
        entriesByPurity[purity].cash += item.extra_charges || 0;
      });
    });

    // Settlement breakdown
    const settlementsByType = {
      fine_metal: { count: 0, amount: 0 },
      rate_cut: { count: 0, amount: 0, cash: 0 },
      money: { count: 0, amount: 0 }
    };

    settlements.forEach(s => {
      const type = s.settlement_type || 'money';
      if (settlementsByType[type]) {
        settlementsByType[type].count += 1;
        settlementsByType[type].amount += s.amount || 0;
        if (type === 'rate_cut') {
          settlementsByType[type].cash += s.cash_paid || 0;
        }
      }
    });

    return {
      supplier: data.supplier,
      totalFineIn,
      totalFineOut,
      totalFineOutSettlements,
      totalFineOutReturns,
      netFineBalance,
      totalCashIn,
      totalCashOut,
      totalCashOutPayments,
      totalCashOutRateCuts,
      rateCutConversions,
      netCashBalance,
      entriesCount: entries.length,
      settlementsCount: settlements.length,
      returnsCount: returns.length,
      entriesByPurity,
      settlementsByType,
      entries,
      settlements,
      returns
    };
  };

  const selectedSupplier = suppliers.find(s => s.id === selectedSupplierId);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-900">

      {/* Header */}
      <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl border-b border-slate-200 dark:border-gray-700 sticky top-0 z-50 shadow-sm">
        <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-3 md:py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl md:text-3xl font-bold bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent flex items-center gap-3">
                <BarChart3 className="h-6 w-6 md:h-8 md:w-8 text-emerald-600" />
                Master Ledger Analytics
              </h1>
              <p className="text-xs md:text-sm text-slate-600 dark:text-gray-400 mt-0.5">
                Comprehensive supplier analytics and financial reporting
              </p>
            </div>
            <button
              onClick={() => navigate('/dashboard')}
              className="text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              ← Back
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4 md:py-8">
        {/* Supplier Selection */}
        <Card className="p-6 mb-6 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-slate-200 dark:border-gray-700 shadow-lg animate-fadeIn">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="text-base font-bold text-slate-800 dark:text-white mb-2 block">
                Select Supplier
              </Label>
              <select
                value={selectedSupplierId}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="w-full px-4 py-3 border-2 border-slate-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-700 text-slate-900 dark:text-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500 transition-all"
              >
                <option value="">-- Select a Supplier --</option>
                {suppliers.map(supplier => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedSupplierId && (
              <div className="flex items-end gap-2">
                <Button
                  onClick={fetchAnalytics}
                  className="bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-700 hover:to-cyan-700 text-white px-6 py-3 rounded-xl font-semibold"
                >
                  <RefreshCcw className="w-4 h-4 mr-2" />
                  Refresh Data
                </Button>
                <Button
                  onClick={() => navigate(`/ledger?supplier=${selectedSupplierId}`)}
                  className="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-6 py-3 rounded-xl font-semibold"
                >
                  View Ledger
                </Button>
              </div>
            )}
          </div>
        </Card>

        {/* Loading State */}
        {loading && (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-16 w-16 border-4 border-emerald-500 border-t-transparent"></div>
            <p className="mt-4 text-lg font-semibold text-slate-700 dark:text-gray-300">Loading analytics...</p>
          </div>
        )}

        {/* Analytics Dashboard */}
        {!loading && analytics && (
          <div className="space-y-6 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
            {/* Key Metrics - Fine Gold */}
            <div>
              <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                <Scale className="h-6 w-6 text-amber-600" />
                Fine Gold Analytics
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Fine IN */}
                <Card className="p-6 bg-gradient-to-br from-emerald-50 to-green-50 dark:from-emerald-900/20 dark:to-green-900/20 border-2 border-emerald-200 dark:border-emerald-800 hover:shadow-xl transition-all">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowUpCircle className="h-8 w-8 text-emerald-600" />
                    <Sparkles className="h-5 w-5 text-emerald-600" />
                  </div>
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide mb-1">
                    Total Fine IN
                  </p>
                  <p className="text-3xl font-bold text-emerald-900 dark:text-emerald-100">
                    +{analytics.totalFineIn.toFixed(3)}g
                  </p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-2">
                    From {analytics.entriesCount} entries
                  </p>
                </Card>

                {/* Total Fine OUT */}
                <Card className="p-6 bg-gradient-to-br from-red-50 to-orange-50 dark:from-red-900/20 dark:to-orange-900/20 border-2 border-red-200 dark:border-red-800 hover:shadow-xl transition-all">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowDownCircle className="h-8 w-8 text-red-600" />
                    <TrendingDown className="h-5 w-5 text-red-600" />
                  </div>
                  <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase tracking-wide mb-1">
                    Total Fine OUT
                  </p>
                  <p className="text-3xl font-bold text-red-900 dark:text-red-100">
                    -{analytics.totalFineOut.toFixed(3)}g
                  </p>
                  <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                    {analytics.settlementsCount} settlements • {analytics.returnsCount} returns
                  </p>
                </Card>

                {/* Net Fine Balance */}
                <Card className={`p-6 bg-gradient-to-br ${
                  analytics.netFineBalance > 0
                    ? 'from-amber-50 to-yellow-50 dark:from-amber-900/20 dark:to-yellow-900/20 border-amber-200 dark:border-amber-800'
                    : 'from-gray-50 to-slate-50 dark:from-gray-800 dark:to-slate-800 border-gray-200 dark:border-gray-700'
                } border-2 hover:shadow-xl transition-all`}>
                  <div className="flex items-center justify-between mb-2">
                    <Scale className="h-8 w-8 text-amber-600" />
                    {analytics.netFineBalance > 0 ? (
                      <TrendingUp className="h-5 w-5 text-amber-600" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-gray-600" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wide mb-1">
                    Net Fine Balance
                  </p>
                  <p className={`text-3xl font-bold ${
                    analytics.netFineBalance > 0
                      ? 'text-amber-900 dark:text-amber-100'
                      : 'text-gray-900 dark:text-gray-100'
                  }`}>
                    {analytics.netFineBalance > 0 ? '+' : ''}{analytics.netFineBalance.toFixed(3)}g
                  </p>
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                    {analytics.netFineBalance > 0 ? 'Pending from supplier' : 'All settled'}
                  </p>
                </Card>

                {/* Fine Breakdown */}
                <Card className="p-6 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border-2 border-blue-200 dark:border-blue-800 hover:shadow-xl transition-all">
                  <div className="flex items-center justify-between mb-2">
                    <PieChart className="h-8 w-8 text-blue-600" />
                  </div>
                  <p className="text-xs font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wide mb-1">
                    Fine Breakdown
                  </p>
                  <div className="space-y-1 mt-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-blue-700 dark:text-blue-400">Settlements:</span>
                      <span className="font-bold text-blue-900 dark:text-blue-100">{analytics.totalFineOutSettlements.toFixed(3)}g</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-blue-700 dark:text-blue-400">Returns:</span>
                      <span className="font-bold text-blue-900 dark:text-blue-100">{analytics.totalFineOutReturns.toFixed(3)}g</span>
                    </div>
                  </div>
                </Card>
              </div>
            </div>

            {/* Key Metrics - Cash */}
            <div>
              <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                <DollarSign className="h-6 w-6 text-green-600" />
                Cash Analytics
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Cash IN */}
                <Card className="p-6 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-2 border-green-200 dark:border-green-800 hover:shadow-xl transition-all">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowUpCircle className="h-8 w-8 text-green-600" />
                    <HandCoins className="h-5 w-5 text-green-600" />
                  </div>
                  <p className="text-xs font-bold text-green-700 dark:text-green-400 uppercase tracking-wide mb-1">
                    Total Cash IN
                  </p>
                  <p className="text-3xl font-bold text-green-900 dark:text-green-100">
                    +₹{analytics.totalCashIn.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-green-600 dark:text-green-400 mt-2">
                    Extra charges from entries
                  </p>
                </Card>

                {/* Rate Cut Conversions */}
                {analytics.rateCutConversions > 0 && (
                  <Card className="p-6 bg-gradient-to-br from-purple-50 to-pink-50 dark:from-purple-900/20 dark:to-pink-900/20 border-2 border-purple-200 dark:border-purple-800 hover:shadow-xl transition-all">
                    <div className="flex items-center justify-between mb-2">
                      <RefreshCcw className="h-8 w-8 text-purple-600" />
                    </div>
                    <p className="text-xs font-bold text-purple-700 dark:text-purple-400 uppercase tracking-wide mb-1">
                      Rate Cut Conversions
                    </p>
                    <p className="text-3xl font-bold text-purple-900 dark:text-purple-100">
                      +₹{analytics.rateCutConversions.toLocaleString('en-IN')}
                    </p>
                    <p className="text-xs text-purple-600 dark:text-purple-400 mt-2">
                      Fine gold converted to cash
                    </p>
                  </Card>
                )}

                {/* Total Cash OUT */}
                <Card className="p-6 bg-gradient-to-br from-red-50 to-pink-50 dark:from-red-900/20 dark:to-pink-900/20 border-2 border-red-200 dark:border-red-800 hover:shadow-xl transition-all">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowDownCircle className="h-8 w-8 text-red-600" />
                    <DollarSign className="h-5 w-5 text-red-600" />
                  </div>
                  <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase tracking-wide mb-1">
                    Total Cash OUT
                  </p>
                  <p className="text-3xl font-bold text-red-900 dark:text-red-100">
                    -₹{analytics.totalCashOut.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                    Payments to supplier
                  </p>
                </Card>

                {/* Net Cash Balance */}
                <Card className={`p-6 bg-gradient-to-br ${
                  analytics.netCashBalance > 0
                    ? 'from-red-50 to-orange-50 dark:from-red-900/20 dark:to-orange-900/20 border-red-200 dark:border-red-800'
                    : 'from-gray-50 to-slate-50 dark:from-gray-800 dark:to-slate-800 border-gray-200 dark:border-gray-700'
                } border-2 hover:shadow-xl transition-all`}>
                  <div className="flex items-center justify-between mb-2">
                    <DollarSign className="h-8 w-8 text-red-600" />
                    {analytics.netCashBalance > 0 ? (
                      <TrendingUp className="h-5 w-5 text-red-600" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-gray-600" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-red-700 dark:text-red-400 uppercase tracking-wide mb-1">
                    Net Cash Balance
                  </p>
                  <p className={`text-3xl font-bold ${
                    analytics.netCashBalance > 0
                      ? 'text-red-900 dark:text-red-100'
                      : 'text-gray-900 dark:text-gray-100'
                  }`}>
                    {analytics.netCashBalance > 0 ? '+' : ''}₹{analytics.netCashBalance.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                    {analytics.netCashBalance > 0 ? 'Owed to supplier' : 'All settled'}
                  </p>
                </Card>
              </div>
            </div>

            {/* Purity-wise Breakdown */}
            {Object.keys(analytics.entriesByPurity).length > 0 && (
              <div>
                <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                  <Package className="h-6 w-6 text-purple-600" />
                  Purity-wise Breakdown
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {Object.entries(analytics.entriesByPurity)
                    .sort(([a], [b]) => parseFloat(b) - parseFloat(a))
                    .map(([purity, data]) => (
                      <Card key={purity} className="p-5 bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm border-2 border-purple-200 dark:border-purple-800 hover:shadow-lg transition-all">
                        <div className="flex items-center justify-between mb-3">
                          <div className="bg-gradient-to-br from-purple-500 to-pink-500 text-white px-3 py-1 rounded-lg font-bold text-lg">
                            {purity}%
                          </div>
                          <span className="text-xs text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-full">
                            {data.count} items
                          </span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-gray-600 dark:text-gray-400">Fine Gold:</span>
                            <span className="font-bold text-amber-700 dark:text-amber-400">{data.fine.toFixed(3)}g</span>
                          </div>
                          {data.cash > 0 && (
                            <div className="flex justify-between text-sm">
                              <span className="text-gray-600 dark:text-gray-400">Cash:</span>
                              <span className="font-bold text-green-700 dark:text-green-400">₹{data.cash.toLocaleString('en-IN')}</span>
                            </div>
                          )}
                        </div>
                      </Card>
                    ))}
                </div>
              </div>
            )}

            {/* Settlement Types Breakdown */}
            <div>
              <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                <HandCoins className="h-6 w-6 text-emerald-600" />
                Settlement Types
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Fine Metal Payments */}
                {analytics.settlementsByType.fine_metal.count > 0 && (
                  <Card className="p-6 bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-amber-900/20 dark:to-yellow-900/20 border-2 border-amber-200 dark:border-amber-800">
                    <div className="flex items-center gap-3 mb-3">
                      <Scale className="h-8 w-8 text-amber-600" />
                      <div>
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase">Fine Metal</p>
                        <p className="text-sm text-amber-600 dark:text-amber-500">{analytics.settlementsByType.fine_metal.count} payments</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-amber-900 dark:text-amber-100">
                      {analytics.settlementsByType.fine_metal.amount.toFixed(3)}g
                    </p>
                  </Card>
                )}

                {/* Rate Cuts */}
                {analytics.settlementsByType.rate_cut.count > 0 && (
                  <Card className="p-6 bg-gradient-to-br from-purple-50 to-pink-50 dark:from-purple-900/20 dark:to-pink-900/20 border-2 border-purple-200 dark:border-purple-800">
                    <div className="flex items-center gap-3 mb-3">
                      <RefreshCcw className="h-8 w-8 text-purple-600" />
                      <div>
                        <p className="text-xs font-bold text-purple-700 dark:text-purple-400 uppercase">Rate Cuts</p>
                        <p className="text-sm text-purple-600 dark:text-purple-500">{analytics.settlementsByType.rate_cut.count} conversions</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-purple-900 dark:text-purple-100">
                      {analytics.settlementsByType.rate_cut.amount.toFixed(3)}g
                    </p>
                    {analytics.settlementsByType.rate_cut.cash > 0 && (
                      <p className="text-sm text-purple-700 dark:text-purple-400 mt-2">
                        ₹{analytics.settlementsByType.rate_cut.cash.toLocaleString('en-IN')} paid
                      </p>
                    )}
                  </Card>
                )}

                {/* Money Payments */}
                {analytics.settlementsByType.money.count > 0 && (
                  <Card className="p-6 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-2 border-green-200 dark:border-green-800">
                    <div className="flex items-center gap-3 mb-3">
                      <DollarSign className="h-8 w-8 text-green-600" />
                      <div>
                        <p className="text-xs font-bold text-green-700 dark:text-green-400 uppercase">Cash Payments</p>
                        <p className="text-sm text-green-600 dark:text-green-500">{analytics.settlementsByType.money.count} transactions</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-green-900 dark:text-green-100">
                      ₹{analytics.settlementsByType.money.amount.toLocaleString('en-IN')}
                    </p>
                  </Card>
                )}
              </div>
            </div>

            {/* Quick Actions */}
            <Card className="p-6 bg-gradient-to-r from-slate-50 to-blue-50 dark:from-gray-800 dark:to-gray-700 border-2 border-slate-200 dark:border-gray-600">
              <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-4">Quick Actions</h2>
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => navigate(`/ledger?supplier=${selectedSupplierId}`)}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <FileText className="w-4 h-4 mr-2" />
                  View Detailed Ledger
                </Button>
                <Button
                  onClick={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <HandCoins className="w-4 h-4 mr-2" />
                  Add Settlement
                </Button>
                <Button
                  onClick={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
                  className="bg-purple-600 hover:bg-purple-700 text-white"
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  Add Entry
                </Button>
              </div>
            </Card>
          </div>
        )}

        {/* Empty State */}
        {!loading && !analytics && selectedSupplierId && (
          <Card className="p-12 text-center bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm">
            <div className="text-6xl mb-4">📊</div>
            <p className="text-xl font-semibold text-slate-700 dark:text-gray-300">No data available</p>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-2">
              There are no entries or settlements for this supplier yet.
            </p>
          </Card>
        )}

        {!loading && !selectedSupplierId && (
          <Card className="p-12 text-center bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm">
            <div className="text-6xl mb-4">👤</div>
            <p className="text-xl font-semibold text-slate-700 dark:text-gray-300">Select a Supplier</p>
            <p className="text-sm text-slate-500 dark:text-gray-400 mt-2">
              Choose a supplier from the dropdown above to view their analytics
            </p>
          </Card>
        )}
      </div>
    </div>
  );
};

export default MasterLedgerAnalytics;