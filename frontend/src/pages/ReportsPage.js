import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { Card } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import {
  ChevronLeft,
  Calendar,
  TrendingUp,
  Users,
  DollarSign,
  AlertCircle,
  BarChart3,
  Download,
  Loader2
} from 'lucide-react';

const ReportsPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [activeReport, setActiveReport] = useState(null);
  const [suppliers, setSuppliers] = useState([]);

  // Monthly Summary State
  const [monthlyYear, setMonthlyYear] = useState(new Date().getFullYear());
  const [monthlyMonth, setMonthlyMonth] = useState(new Date().getMonth() + 1);
  const [monthlySummary, setMonthlySummary] = useState(null);

  // Supplier Activity State
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [activityDays, setActivityDays] = useState(30);
  const [supplierActivity, setSupplierActivity] = useState(null);

  // Overdue Summary State
  const [overdueSummary, setOverdueSummary] = useState(null);

  // Payment Collection State
  const [collectionStartDate, setCollectionStartDate] = useState("");
  const [collectionEndDate, setCollectionEndDate] = useState("");
  const [paymentCollection, setPaymentCollection] = useState(null);

  useEffect(() => {
    fetchSuppliers();
    // Auto-set date range for last 7 days
    const today = new Date();
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    setCollectionEndDate(today.toISOString().split('T')[0]);
    setCollectionStartDate(weekAgo.toISOString().split('T')[0]);
  }, []);

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers?page=1&page_size=100');
      setSuppliers(response.data.items || response.data || []);
    } catch (error) {
      console.error("Error fetching suppliers:", error);
    }
  };

  const fetchMonthlySummary = async () => {
    setLoading(true);
    setActiveReport('monthly');
    try {
      const response = await apiClient.get(
        `/reports/monthly-summary?year=${monthlyYear}&month=${monthlyMonth}`
      );
      setMonthlySummary(response.data);
      toast.success("Monthly summary loaded!");
    } catch (error) {
      console.error("Error fetching monthly summary:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load monthly summary: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const fetchSupplierActivity = async () => {
    if (!selectedSupplierId) {
      toast.error("Please select a supplier");
      return;
    }
    setLoading(true);
    setActiveReport('supplier');
    try {
      const response = await apiClient.get(
        `/reports/supplier-activity?supplier_id=${selectedSupplierId}&days=${activityDays}`
      );
      setSupplierActivity(response.data);
      toast.success("Supplier activity loaded!");
    } catch (error) {
      console.error("Error fetching supplier activity:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load supplier activity: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const fetchOverdueSummary = async () => {
    setLoading(true);
    setActiveReport('overdue');
    try {
      const response = await apiClient.get('/reports/overdue-summary');
      setOverdueSummary(response.data);
      toast.success("Overdue summary loaded!");
    } catch (error) {
      console.error("Error fetching overdue summary:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load overdue summary: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const fetchPaymentCollection = async () => {
    if (!collectionStartDate || !collectionEndDate) {
      toast.error("Please select start and end dates");
      return;
    }
    setLoading(true);
    setActiveReport('collection');
    try {
      const response = await apiClient.get(
        `/reports/payment-collection?start_date=${collectionStartDate}&end_date=${collectionEndDate}`
      );
      setPaymentCollection(response.data);
      toast.success("Payment collection loaded!");
    } catch (error) {
      console.error("Error fetching payment collection:", error);
      const errorMsg = error.response?.data?.detail || error.message || "Unknown error";
      toast.error(`Failed to load payment collection: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const reportCards = [
    {
      id: 'monthly',
      title: 'Monthly Summary',
      description: 'Business overview for selected month',
      icon: Calendar,
      color: 'from-blue-500 to-blue-600',
      bgColor: 'bg-blue-50 dark:bg-blue-900/30',
      borderColor: 'border-blue-200 dark:border-blue-700'
    },
    {
      id: 'supplier',
      title: 'Supplier Activity',
      description: 'Individual supplier performance',
      icon: Users,
      color: 'from-emerald-500 to-emerald-600',
      bgColor: 'bg-emerald-50 dark:bg-emerald-900/30',
      borderColor: 'border-emerald-200 dark:border-emerald-700'
    },
    {
      id: 'overdue',
      title: 'Overdue Summary',
      description: 'Outstanding payments & debits',
      icon: AlertCircle,
      color: 'from-red-500 to-red-600',
      bgColor: 'bg-red-50 dark:bg-red-900/30',
      borderColor: 'border-red-200 dark:border-red-700'
    },
    {
      id: 'collection',
      title: 'Payment Collection',
      description: 'Revenue collection analysis',
      icon: DollarSign,
      color: 'from-amber-500 to-amber-600',
      bgColor: 'bg-amber-50 dark:bg-amber-900/30',
      borderColor: 'border-amber-200 dark:border-amber-700'
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 dark:from-gray-900 dark:to-gray-950">

      {/* Modern Header */}
      <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white shadow-xl">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-white/20 rounded-xl backdrop-blur-sm">
              <BarChart3 className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Business Reports</h1>
              <p className="text-indigo-100 mt-1 text-sm sm:text-base">Analytics & Intelligence Dashboard</p>
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Report Type Selector - Card Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {reportCards.map((report) => {
            const Icon = report.icon;
            const isActive = activeReport === report.id;

            return (
              <Card
                key={report.id}
                onClick={() => setActiveReport(report.id)}
                className={`cursor-pointer transition-all duration-200 hover:shadow-lg ${
                  isActive
                    ? `${report.bgColor} border-2 ${report.borderColor} shadow-md`
                    : 'bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-750 border-2 border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="p-4">
                  <div className={`inline-flex p-3 rounded-xl bg-gradient-to-br ${report.color} mb-3`}>
                    <Icon className="w-6 h-6 text-white" />
                  </div>
                  <h3 className="font-bold text-gray-900 dark:text-white mb-1">{report.title}</h3>
                  <p className="text-xs text-gray-600 dark:text-gray-400">{report.description}</p>
                </div>
              </Card>
            );
          })}
        </div>

        {/* Report Input & Results */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Input Panel */}
          <div className="lg:col-span-1">
            <Card className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg sticky top-6">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center">
                <TrendingUp className="w-5 h-5 mr-2 text-indigo-600" />
                Generate Report
              </h2>

              {activeReport === 'monthly' && (
                <div className="space-y-4">
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">Year</Label>
                    <Input
                      type="number"
                      value={monthlyYear}
                      onChange={(e) => setMonthlyYear(parseInt(e.target.value))}
                      className="mt-2"
                    />
                  </div>
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">Month</Label>
                    <select
                      value={monthlyMonth}
                      onChange={(e) => setMonthlyMonth(parseInt(e.target.value))}
                      className="mt-2 w-full px-3 py-2 border-2 border-gray-300 dark:border-gray-600 rounded-lg focus:border-indigo-500 focus:outline-none bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    >
                      {[1,2,3,4,5,6,7,8,9,10,11,12].map(m => (
                        <option key={m} value={m}>
                          {new Date(2000, m-1).toLocaleString('default', { month: 'long' })}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    onClick={fetchMonthlySummary}
                    disabled={loading}
                    className="w-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <BarChart3 className="w-4 h-4 mr-2" />
                        Generate Report
                      </>
                    )}
                  </Button>
                </div>
              )}

              {activeReport === 'supplier' && (
                <div className="space-y-4">
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">Supplier</Label>
                    <select
                      value={selectedSupplierId}
                      onChange={(e) => setSelectedSupplierId(e.target.value)}
                      className="mt-2 w-full px-3 py-2 border-2 border-gray-300 dark:border-gray-600 rounded-lg focus:border-emerald-500 focus:outline-none bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    >
                      <option value="">Select a supplier...</option>
                      {suppliers.map(supplier => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">Period (Days)</Label>
                    <Input
                      type="number"
                      value={activityDays}
                      onChange={(e) => setActivityDays(parseInt(e.target.value))}
                      min="1"
                      max="365"
                      className="mt-2"
                    />
                  </div>
                  <Button
                    onClick={fetchSupplierActivity}
                    disabled={loading || !selectedSupplierId}
                    className="w-full bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <BarChart3 className="w-4 h-4 mr-2" />
                        Generate Report
                      </>
                    )}
                  </Button>
                </div>
              )}

              {activeReport === 'overdue' && (
                <div className="space-y-4">
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                    View all overdue debits and installments across all customers.
                  </p>
                  <Button
                    onClick={fetchOverdueSummary}
                    disabled={loading}
                    className="w-full bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <BarChart3 className="w-4 h-4 mr-2" />
                        Generate Report
                      </>
                    )}
                  </Button>
                </div>
              )}

              {activeReport === 'collection' && (
                <div className="space-y-4">
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">Start Date</Label>
                    <Input
                      type="date"
                      value={collectionStartDate}
                      onChange={(e) => setCollectionStartDate(e.target.value)}
                      className="mt-2"
                    />
                  </div>
                  <div>
                    <Label className="text-sm font-medium text-gray-700 dark:text-gray-300">End Date</Label>
                    <Input
                      type="date"
                      value={collectionEndDate}
                      onChange={(e) => setCollectionEndDate(e.target.value)}
                      className="mt-2"
                    />
                  </div>
                  <Button
                    onClick={fetchPaymentCollection}
                    disabled={loading || !collectionStartDate || !collectionEndDate}
                    className="w-full bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <BarChart3 className="w-4 h-4 mr-2" />
                        Generate Report
                      </>
                    )}
                  </Button>
                </div>
              )}

              {!activeReport && (
                <div className="text-center py-8">
                  <BarChart3 className="w-16 h-16 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
                  <p className="text-gray-500 dark:text-gray-400">Select a report type to begin</p>
                </div>
              )}
            </Card>
          </div>

          {/* Results Panel */}
          <div className="lg:col-span-2">
            {monthlySummary && activeReport === 'monthly' && (
              <Card className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                    Monthly Summary - {monthlySummary.period}
                  </h2>
                  <Download className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 p-4 rounded-xl border border-blue-200 dark:border-blue-700">
                    <p className="text-sm text-blue-700 dark:text-blue-300 font-medium mb-1">Jewellery Entries</p>
                    <p className="text-3xl font-bold text-blue-900 dark:text-blue-100">{monthlySummary.jewellery_entries}</p>
                  </div>
                  <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 dark:from-emerald-900/30 dark:to-emerald-800/30 p-4 rounded-xl border border-emerald-200 dark:border-emerald-700">
                    <p className="text-sm text-emerald-700 dark:text-emerald-300 font-medium mb-1">Settlements</p>
                    <p className="text-3xl font-bold text-emerald-900 dark:text-emerald-100">{monthlySummary.settlements?.count || 0}</p>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 p-6 rounded-xl border-2 border-green-200 dark:border-green-700 mb-6">
                  <h3 className="font-bold text-green-900 dark:text-green-100 mb-4 text-lg">Settlements Summary</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-green-700 dark:text-green-300 mb-1">Fine Paid</p>
                      <p className="text-2xl font-bold text-green-900 dark:text-green-100">
                        {monthlySummary.settlements?.total_fine_paid?.toFixed(3) || 0}g
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-green-700 dark:text-green-300 mb-1">Cash Paid</p>
                      <p className="text-2xl font-bold text-green-900 dark:text-green-100">
                        {monthlySummary.settlements?.total_cash_paid?.toLocaleString() || 0}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/30 dark:to-orange-800/30 p-6 rounded-xl border-2 border-orange-200 dark:border-orange-700 mb-6">
                  <h3 className="font-bold text-orange-900 dark:text-orange-100 mb-4 text-lg">Outstanding Balances</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-orange-700 dark:text-orange-300 mb-1">Fine Payable</p>
                      <p className="text-2xl font-bold text-orange-900 dark:text-orange-100">
                        {monthlySummary.outstanding_balances?.fine?.toFixed(3) || 0}g
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-orange-700 dark:text-orange-300 mb-1">Cash Payable</p>
                      <p className="text-2xl font-bold text-orange-900 dark:text-orange-100">
                        {monthlySummary.outstanding_balances?.cash?.toLocaleString() || 0}
                      </p>
                    </div>
                  </div>
                </div>

                {monthlySummary.top_suppliers?.length > 0 && (
                  <div className="bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 p-6 rounded-xl border-2 border-purple-200 dark:border-purple-700">
                    <h3 className="font-bold text-purple-900 dark:text-purple-100 mb-4 text-lg">Top 5 Suppliers</h3>
                    <div className="space-y-3">
                      {monthlySummary.top_suppliers.map((supplier, idx) => (
                        <div key={idx} className="flex items-center justify-between bg-white dark:bg-gray-700 p-3 rounded-lg">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-gradient-to-br from-purple-500 to-purple-600 rounded-full flex items-center justify-center text-white font-bold text-sm">
                              {idx + 1}
                            </div>
                            <span className="font-medium text-gray-900 dark:text-gray-100">{supplier.supplier_name}</span>
                          </div>
                          <span className="font-bold text-purple-700 dark:text-purple-300">
                            {supplier.total_cash?.toLocaleString() || 0}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            )}

            {supplierActivity && activeReport === 'supplier' && (
              <Card className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                    Supplier Activity - {supplierActivity.supplier?.name}
                  </h2>
                  <Download className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                </div>

                <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 dark:from-emerald-900/30 dark:to-emerald-800/30 p-6 rounded-xl border-2 border-emerald-200 dark:border-emerald-700 mb-6">
                  <h3 className="font-bold text-emerald-900 dark:text-emerald-100 mb-1">Contact Information</h3>
                  <p className="text-sm text-emerald-700 dark:text-emerald-300">
                    {supplierActivity.supplier?.contact || 'N/A'} • {supplierActivity.supplier?.address || 'No address'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 p-4 rounded-xl border border-blue-200 dark:border-blue-700">
                    <p className="text-sm text-blue-700 dark:text-blue-300 font-medium mb-1">Jewellery Entries</p>
                    <p className="text-3xl font-bold text-blue-900 dark:text-blue-100">{supplierActivity.activity?.jewellery_entries || 0}</p>
                  </div>
                  <div className="bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 p-4 rounded-xl border border-purple-200 dark:border-purple-700">
                    <p className="text-sm text-purple-700 dark:text-purple-300 font-medium mb-1">Settlements</p>
                    <p className="text-3xl font-bold text-purple-900 dark:text-purple-100">{supplierActivity.activity?.settlements_count || 0}</p>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-amber-50 to-amber-100 dark:from-amber-900/30 dark:to-amber-800/30 p-6 rounded-xl border-2 border-amber-200 dark:border-amber-700">
                  <h3 className="font-bold text-amber-900 dark:text-amber-100 mb-4 text-lg">Activity Summary ({supplierActivity.period_days} days)</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-amber-700 dark:text-amber-300 mb-1">Fine from Entries</p>
                      <p className="text-lg font-bold text-amber-900 dark:text-amber-100">
                        {supplierActivity.activity?.fine_from_entries?.toFixed(3) || 0}g
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-amber-700 dark:text-amber-300 mb-1">Fine from Settlements</p>
                      <p className="text-lg font-bold text-amber-900 dark:text-amber-100">
                        {supplierActivity.activity?.fine_from_settlements?.toFixed(3) || 0}g
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-amber-700 dark:text-amber-300 mb-1">Cash from Entries</p>
                      <p className="text-lg font-bold text-amber-900 dark:text-amber-100">
                        {supplierActivity.activity?.cash_from_entries?.toLocaleString() || 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-amber-700 dark:text-amber-300 mb-1">Cash from Settlements</p>
                      <p className="text-lg font-bold text-amber-900 dark:text-amber-100">
                        {supplierActivity.activity?.cash_from_settlements?.toLocaleString() || 0}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>
            )}

            {overdueSummary && activeReport === 'overdue' && (
              <Card className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Overdue Summary</h2>
                  <Download className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <div className="bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/30 dark:to-red-800/30 p-6 rounded-xl border-2 border-red-200 dark:border-red-700">
                    <h3 className="font-bold text-red-900 dark:text-red-100 mb-4">Overdue Debits</h3>
                    <p className="text-4xl font-bold text-red-700 dark:text-red-400 mb-2">
                      {overdueSummary.overdue_debits?.count || 0}
                    </p>
                    <p className="text-sm text-red-600 dark:text-red-300">
                      Total: {overdueSummary.overdue_debits?.total_outstanding?.toLocaleString() || 0}
                    </p>
                  </div>
                  <div className="bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/30 dark:to-orange-800/30 p-6 rounded-xl border-2 border-orange-200 dark:border-orange-700">
                    <h3 className="font-bold text-orange-900 dark:text-orange-100 mb-4">Overdue Installments</h3>
                    <p className="text-4xl font-bold text-orange-700 dark:text-orange-400 mb-2">
                      {overdueSummary.overdue_installments?.count || 0}
                    </p>
                    <p className="text-sm text-orange-600 dark:text-orange-300">
                      Total: {overdueSummary.overdue_installments?.total_outstanding?.toLocaleString() || 0}
                    </p>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-rose-50 to-rose-100 dark:from-rose-900/30 dark:to-rose-800/30 p-6 rounded-xl border-2 border-rose-200 dark:border-rose-700">
                  <h3 className="font-bold text-rose-900 dark:text-rose-100 mb-2 text-lg">Grand Total Overdue</h3>
                  <p className="text-5xl font-bold text-rose-700 dark:text-rose-400">
                    {overdueSummary.grand_total_overdue?.toLocaleString() || 0}
                  </p>
                </div>
              </Card>
            )}

            {paymentCollection && activeReport === 'collection' && (
              <Card className="bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-lg">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Payment Collection</h2>
                  <Download className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                </div>

                <div className="bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 p-6 rounded-xl border-2 border-green-200 dark:border-green-700 mb-6">
                  <h3 className="font-bold text-green-900 dark:text-green-100 mb-2">Period</h3>
                  <p className="text-sm text-green-700 dark:text-green-300">
                    {new Date(paymentCollection.period?.start).toLocaleDateString()} - {new Date(paymentCollection.period?.end).toLocaleDateString()}
                  </p>
                  <p className="text-4xl font-bold text-green-900 dark:text-green-100 mt-4">
                    {paymentCollection.total_collected?.toLocaleString() || 0}
                  </p>
                  <p className="text-sm text-green-700 dark:text-green-300 mt-1">Total Collected</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 p-4 rounded-xl border border-blue-200 dark:border-blue-700">
                    <p className="text-sm text-blue-700 dark:text-blue-300 font-medium mb-2">Debit Payments</p>
                    <p className="text-2xl font-bold text-blue-900 dark:text-blue-100">
                      {paymentCollection.debit_payments?.total?.toLocaleString() || 0}
                    </p>
                  </div>
                  <div className="bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 p-4 rounded-xl border border-purple-200 dark:border-purple-700">
                    <p className="text-sm text-purple-700 dark:text-purple-300 font-medium mb-2">Installment Payments</p>
                    <p className="text-2xl font-bold text-purple-900 dark:text-purple-100">
                      {paymentCollection.installment_payments?.total?.toLocaleString() || 0}
                    </p>
                  </div>
                </div>
              </Card>
            )}

            {!activeReport && (
              <Card className="bg-white dark:bg-gray-800 p-12 rounded-2xl shadow-lg">
                <div className="text-center">
                  <BarChart3 className="w-20 h-20 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
                  <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">No Report Selected</h3>
                  <p className="text-gray-600 dark:text-gray-400">
                    Choose a report type from the cards above to get started
                  </p>
                </div>
              </Card>
            )}

            {activeReport && !monthlySummary && !supplierActivity && !overdueSummary && !paymentCollection && !loading && (
              <Card className="bg-white dark:bg-gray-800 p-12 rounded-2xl shadow-lg">
                <div className="text-center">
                  <BarChart3 className="w-20 h-20 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
                  <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Generate Your Report</h3>
                  <p className="text-gray-600 dark:text-gray-400">
                    Fill in the parameters and click "Generate Report" to view results
                  </p>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReportsPage;
