import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import apiClient from '../utils/api';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { toast } from 'sonner';
import {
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
      // Backend paginate_results silently caps page_size at 100 — ask for the
      // real max and walk pages so large supplier lists are not truncated.
      const collected = [];
      let page = 1;
      let totalPages = 1;
      do {
        const response = await apiClient.get(`/suppliers?page=${page}&page_size=100`);
        const batch = response.data.items || [];
        collected.push(...batch);
        totalPages = response.data.total_pages || 1;
        if (batch.length === 0) break;
        page += 1;
      } while (page <= totalPages && page <= 20);
      setSuppliers(collected);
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
    const totalFineInMoneyToFine = settlements
      .filter(s => s.settlement_type === 'money_to_fine')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const totalFineOutReturns = returns.reduce((sum, r) => sum + (r.amount || 0), 0);
    const totalFineOut = totalFineOutSettlements + totalFineOutReturns;
    const netFineBalance = totalFineIn + totalFineInMoneyToFine - totalFineOut;

    // Cash Calculations
    const totalCashIn = entries.reduce((sum, entry) => sum + (entry.entry_cash_total || 0), 0);
    const totalCashOutPayments = settlements
      .filter(s => s.settlement_type === 'money')
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const totalCashOutRateCuts = settlements
      .filter(s => s.settlement_type === 'rate_cut')
      .reduce((sum, s) => sum + (s.cash_paid || 0), 0);
    const totalCashOutMoneyToFine = settlements
      .filter(s => s.settlement_type === 'money_to_fine')
      .reduce((sum, s) => sum + (s.cash_paid || 0), 0);
    const totalCashOut = totalCashOutPayments + totalCashOutRateCuts + totalCashOutMoneyToFine;

    // Rate cut conversions add to cash pending
    const rateCutConversions = settlements
      .filter(s => s.settlement_type === 'rate_cut')
      .reduce((sum, s) => {
        const rate = s.rate_per_gram || 0;
        const amount = s.amount || 0;
        return sum + (amount * rate);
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
      money_to_fine: { count: 0, amount: 0, cash: 0 },
      money: { count: 0, amount: 0 }
    };

    settlements.forEach(s => {
      const type = s.settlement_type || 'money';
      if (settlementsByType[type]) {
        settlementsByType[type].count += 1;
        settlementsByType[type].amount += s.amount || 0;
        if (type === 'rate_cut' || type === 'money_to_fine') {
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
    <div className="min-h-screen bg-muted">

      {/* Header */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-50 shadow-sm">
        <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-3 md:py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-xl md:text-3xl font-bold text-foreground flex items-center gap-3">
                <BarChart3 className="h-6 w-6 md:h-8 md:w-8 text-[hsl(var(--success))]" />
                Master Ledger Analytics
              </h1>
              <p className="text-xs md:text-sm text-stone-600 dark:text-stone-400 mt-0.5">
                Comprehensive supplier analytics and financial reporting
              </p>
            </div>
            <button
              onClick={() => navigate('/dashboard')}
              className="text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
            >
              ← Back
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-4 md:py-8">
        {/* Supplier Selection */}
        <Card className="p-6 mb-6 bg-card border-2 border-stone-200 dark:border-stone-700 shadow-lg animate-fadeIn">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="text-base font-bold text-stone-800 dark:text-white mb-2 block">
                Select Supplier
              </Label>
              <select
                value={selectedSupplierId}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="w-full px-4 py-3 border-2 border-stone-300 dark:border-stone-600 rounded-xl bg-white dark:bg-stone-700 text-stone-900 dark:text-white focus:border-[hsl(var(--success)/0.3)] focus:ring-2 focus:ring-ring transition-colors"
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
                  className="bg-[hsl(var(--success))] text-white px-6 py-3 rounded-xl font-semibold"
                >
                  <RefreshCcw className="w-4 h-4 mr-2" />
                  Refresh Data
                </Button>
                <Button
                  onClick={() => navigate(`/ledger?supplier=${selectedSupplierId}`)}
                  className="bg-primary text-white px-6 py-3 rounded-xl font-semibold"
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
            <div className="inline-block animate-spin rounded-full h-16 w-16 border-4 border-[hsl(var(--success)/0.3)] border-t-transparent"></div>
            <p className="mt-4 text-lg font-semibold text-stone-700 dark:text-stone-300">Loading analytics...</p>
          </div>
        )}

        {/* Analytics Dashboard */}
        {!loading && analytics && (
          <div className="space-y-6 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
            {/* Key Metrics - Fine Gold */}
            <div>
              <h2 className="text-xl font-bold text-stone-800 dark:text-white mb-4 flex items-center gap-2">
                <Scale className="h-6 w-6 text-[#7A591D] dark:text-[#C89B4B]" />
                Fine Gold Analytics
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Fine IN */}
                <Card className="p-6 bg-[hsl(var(--success)/0.08)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] hover:shadow-card-lg transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowUpCircle className="h-8 w-8 text-[hsl(var(--success))]" />
                    <Sparkles className="h-5 w-5 text-[hsl(var(--success))]" />
                  </div>
                  <p className="text-xs font-bold text-[hsl(var(--success))] uppercase tracking-wide mb-1">
                    Total Fine IN
                  </p>
                  <p className="text-3xl font-bold text-[hsl(var(--success))]">
                    +{analytics.totalFineIn.toFixed(3)}g
                  </p>
                  <p className="text-xs text-[hsl(var(--success))] mt-2">
                    From {analytics.entriesCount} entries
                  </p>
                </Card>

                {/* Total Fine OUT */}
                <Card className="p-6 bg-[hsl(var(--destructive)/0.08)] border-2 border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] hover:shadow-card-lg transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowDownCircle className="h-8 w-8 text-destructive" />
                    <TrendingDown className="h-5 w-5 text-destructive" />
                  </div>
                  <p className="text-xs font-bold text-destructive uppercase tracking-wide mb-1">
                    Total Fine OUT
                  </p>
                  <p className="text-3xl font-bold text-destructive">
                    -{analytics.totalFineOut.toFixed(3)}g
                  </p>
                  <p className="text-xs text-destructive mt-2">
                    {analytics.settlementsCount} settlements • {analytics.returnsCount} returns
                  </p>
                </Card>

                {/* Net Fine Balance */}
                <Card className={`p-6  ${
                  analytics.netFineBalance > 0
                    ? '    border-[#D9C9A8] dark:border-[#4A3D2A]'
                    : '    border-stone-200 dark:border-stone-700'
                } border-2 hover:shadow-xl transition-colors`}>
                  <div className="flex items-center justify-between mb-2">
                    <Scale className="h-8 w-8 text-[#7A591D] dark:text-[#C89B4B]" />
                    {analytics.netFineBalance > 0 ? (
                      <TrendingUp className="h-5 w-5 text-[#7A591D] dark:text-[#C89B4B]" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-stone-600 dark:text-stone-300" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B] uppercase tracking-wide mb-1">
                    Net Fine Balance
                  </p>
                  <p className={`text-3xl font-bold ${
                    analytics.netFineBalance > 0
                      ? 'text-[#7A591D] dark:text-[#E9D9B4]'
                      : 'text-stone-900 dark:text-stone-100'
                  }`}>
                    {analytics.netFineBalance > 0 ? '+' : ''}{analytics.netFineBalance.toFixed(3)}g
                  </p>
                  <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] mt-2">
                    {analytics.netFineBalance > 0 ? 'Pending from supplier' : 'All settled'}
                  </p>
                </Card>

                {/* Fine Breakdown */}
                <Card className="p-6 bg-muted border-2 border-border hover:shadow-card-lg transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <PieChart className="h-8 w-8 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                  </div>
                  <p className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase tracking-wide mb-1">
                    Fine Breakdown
                  </p>
                  <div className="space-y-1 mt-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-[#5C4A3F] dark:text-[#CBBBA9]">Settlements:</span>
                      <span className="font-bold text-[#5C4A3F] dark:text-blue-100">{analytics.totalFineOutSettlements.toFixed(3)}g</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-[#5C4A3F] dark:text-[#CBBBA9]">Returns:</span>
                      <span className="font-bold text-[#5C4A3F] dark:text-blue-100">{analytics.totalFineOutReturns.toFixed(3)}g</span>
                    </div>
                  </div>
                </Card>
              </div>
            </div>

            {/* Key Metrics - Cash */}
            <div>
              <h2 className="text-xl font-bold text-stone-800 dark:text-white mb-4 flex items-center gap-2">
                <DollarSign className="h-6 w-6 text-[hsl(var(--success))]" />
                Cash Analytics
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Cash IN */}
                <Card className="p-6 bg-[hsl(var(--success)/0.08)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] hover:shadow-card-lg transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowUpCircle className="h-8 w-8 text-[hsl(var(--success))]" />
                    <HandCoins className="h-5 w-5 text-[hsl(var(--success))]" />
                  </div>
                  <p className="text-xs font-bold text-[hsl(var(--success))] uppercase tracking-wide mb-1">
                    Total Cash IN
                  </p>
                  <p className="text-3xl font-bold text-[hsl(var(--success))]">
                    +₹{analytics.totalCashIn.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-[hsl(var(--success))] mt-2">
                    Extra charges from entries
                  </p>
                </Card>

                {/* Rate Cut Conversions */}
                {analytics.rateCutConversions > 0 && (
                  <Card className="p-6 bg-muted border-2 border-border hover:shadow-card-lg transition-colors">
                    <div className="flex items-center justify-between mb-2">
                      <RefreshCcw className="h-8 w-8 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                    </div>
                    <p className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase tracking-wide mb-1">
                      Rate Cut Conversions
                    </p>
                    <p className="text-3xl font-bold text-[#5C4A3F] dark:text-purple-100">
                      +₹{analytics.rateCutConversions.toLocaleString('en-IN')}
                    </p>
                    <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-2">
                      Fine gold converted to cash
                    </p>
                  </Card>
                )}

                {/* Total Cash OUT */}
                <Card className="p-6 bg-[hsl(var(--destructive)/0.08)] border-2 border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)] hover:shadow-card-lg transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <ArrowDownCircle className="h-8 w-8 text-destructive" />
                    <DollarSign className="h-5 w-5 text-destructive" />
                  </div>
                  <p className="text-xs font-bold text-destructive uppercase tracking-wide mb-1">
                    Total Cash OUT
                  </p>
                  <p className="text-3xl font-bold text-destructive">
                    -₹{analytics.totalCashOut.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-destructive mt-2">
                    Payments to supplier
                  </p>
                </Card>

                {/* Net Cash Balance */}
                <Card className={`p-6  ${
                  analytics.netCashBalance > 0
                    ? '    border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]'
                    : '    border-stone-200 dark:border-stone-700'
                } border-2 hover:shadow-xl transition-colors`}>
                  <div className="flex items-center justify-between mb-2">
                    <DollarSign className="h-8 w-8 text-destructive" />
                    {analytics.netCashBalance > 0 ? (
                      <TrendingUp className="h-5 w-5 text-destructive" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-stone-600 dark:text-stone-300" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-destructive uppercase tracking-wide mb-1">
                    Net Cash Balance
                  </p>
                  <p className={`text-3xl font-bold ${
                    analytics.netCashBalance > 0
                      ? 'text-destructive dark:text-destructive'
                      : 'text-stone-900 dark:text-stone-100'
                  }`}>
                    {analytics.netCashBalance > 0 ? '+' : ''}₹{analytics.netCashBalance.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs text-destructive mt-2">
                    {analytics.netCashBalance > 0 ? 'Owed to supplier' : 'All settled'}
                  </p>
                </Card>
              </div>
            </div>

            {/* Purity-wise Breakdown */}
            {Object.keys(analytics.entriesByPurity).length > 0 && (
              <div>
                <h2 className="text-xl font-bold text-stone-800 dark:text-white mb-4 flex items-center gap-2">
                  <Package className="h-6 w-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                  Purity-wise Breakdown
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {Object.entries(analytics.entriesByPurity)
                    .sort(([a], [b]) => parseFloat(b) - parseFloat(a))
                    .map(([purity, data]) => (
                      <Card key={purity} className="p-5 bg-card border-2 border-border hover:shadow-lg transition-colors">
                        <div className="flex items-center justify-between mb-3">
                          <div className="bg-primary text-white px-3 py-1 rounded-lg font-bold text-lg">
                            {purity}%
                          </div>
                          <span className="text-xs text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-stone-700 px-2 py-1 rounded-full">
                            {data.count} items
                          </span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-stone-600 dark:text-stone-400">Fine Gold:</span>
                            <span className="font-bold text-[#7A591D] dark:text-[#C89B4B]">{data.fine.toFixed(3)}g</span>
                          </div>
                          {data.cash > 0 && (
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600 dark:text-stone-400">Cash:</span>
                              <span className="font-bold text-[hsl(var(--success))]">₹{data.cash.toLocaleString('en-IN')}</span>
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
              <h2 className="text-xl font-bold text-stone-800 dark:text-white mb-4 flex items-center gap-2">
                <HandCoins className="h-6 w-6 text-[hsl(var(--success))]" />
                Settlement Types
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Fine Metal Payments */}
                {analytics.settlementsByType.fine_metal.count > 0 && (
                  <Card className="p-6 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
                    <div className="flex items-center gap-3 mb-3">
                      <Scale className="h-8 w-8 text-[#7A591D] dark:text-[#C89B4B]" />
                      <div>
                        <p className="text-xs font-bold text-[#7A591D] dark:text-[#C89B4B] uppercase">Fine Metal</p>
                        <p className="text-sm text-[#7A591D] dark:text-[#C89B4B]">{analytics.settlementsByType.fine_metal.count} payments</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-[#7A591D] dark:text-[#E9D9B4]">
                      {analytics.settlementsByType.fine_metal.amount.toFixed(3)}g
                    </p>
                  </Card>
                )}

                {/* Rate Cuts */}
                {analytics.settlementsByType.rate_cut.count > 0 && (
                  <Card className="p-6 bg-muted border-2 border-border">
                    <div className="flex items-center gap-3 mb-3">
                      <RefreshCcw className="h-8 w-8 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                      <div>
                        <p className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Rate Cuts</p>
                        <p className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9]">{analytics.settlementsByType.rate_cut.count} conversions</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-[#5C4A3F] dark:text-purple-100">
                      {analytics.settlementsByType.rate_cut.amount.toFixed(3)}g
                    </p>
                    {analytics.settlementsByType.rate_cut.cash > 0 && (
                      <p className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] mt-2">
                        ₹{analytics.settlementsByType.rate_cut.cash.toLocaleString('en-IN')} paid
                      </p>
                    )}
                  </Card>
                )}

                {/* Money to Fine */}
                {analytics.settlementsByType.money_to_fine.count > 0 && (
                  <Card className="p-6 bg-muted border-2 border-border">
                    <div className="flex items-center gap-3 mb-3">
                      <RefreshCcw className="h-8 w-8 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                      <div>
                        <p className="text-xs font-bold text-[#5C4A3F] dark:text-[#CBBBA9] uppercase">Money to Fine</p>
                        <p className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9]">{analytics.settlementsByType.money_to_fine.count} conversions</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-[#5C4A3F] dark:text-purple-100">
                      +{analytics.settlementsByType.money_to_fine.amount.toFixed(3)}g
                    </p>
                    {analytics.settlementsByType.money_to_fine.cash > 0 && (
                      <p className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] mt-2">
                        ₹{analytics.settlementsByType.money_to_fine.cash.toLocaleString('en-IN')} paid
                      </p>
                    )}
                  </Card>
                )}

                {/* Money Payments */}
                {analytics.settlementsByType.money.count > 0 && (
                  <Card className="p-6 bg-[hsl(var(--success)/0.08)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                    <div className="flex items-center gap-3 mb-3">
                      <DollarSign className="h-8 w-8 text-[hsl(var(--success))]" />
                      <div>
                        <p className="text-xs font-bold text-[hsl(var(--success))] uppercase">Cash Payments</p>
                        <p className="text-sm text-[hsl(var(--success))]">{analytics.settlementsByType.money.count} transactions</p>
                      </div>
                    </div>
                    <p className="text-2xl font-bold text-[hsl(var(--success))]">
                      ₹{analytics.settlementsByType.money.amount.toLocaleString('en-IN')}
                    </p>
                  </Card>
                )}
              </div>
            </div>

            {/* Quick Actions */}
            <Card className="p-6 bg-muted border-2 border-stone-200 dark:border-stone-600">
              <h2 className="text-lg font-bold text-stone-800 dark:text-white mb-4">Quick Actions</h2>
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => navigate(`/ledger?supplier=${selectedSupplierId}`)}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]"
                >
                  <FileText className="w-4 h-4 mr-2" />
                  View Detailed Ledger
                </Button>
                <Button
                  onClick={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
                  className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white"
                >
                  <HandCoins className="w-4 h-4 mr-2" />
                  Add Settlement
                </Button>
                <Button
                  onClick={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]"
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
          <Card className="p-12 text-center bg-card">
            <div className="text-6xl mb-4">📊</div>
            <p className="text-xl font-semibold text-stone-700 dark:text-stone-300">No data available</p>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">
              There are no entries or settlements for this supplier yet.
            </p>
          </Card>
        )}

        {!loading && !selectedSupplierId && (
          <Card className="p-12 text-center bg-card">
            <div className="text-6xl mb-4">👤</div>
            <p className="text-xl font-semibold text-stone-700 dark:text-stone-300">Select a Supplier</p>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">
              Choose a supplier from the dropdown above to view their analytics
            </p>
          </Card>
        )}
      </div>
    </div>
  );
};

export default MasterLedgerAnalytics;
