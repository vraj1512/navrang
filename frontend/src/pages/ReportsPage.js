import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { Card } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";

const ReportsPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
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
    try {
      const response = await apiClient.get(
        `/reports/monthly-summary?year=${monthlyYear}&month=${monthlyMonth}`
      );
      setMonthlySummary(response.data);
      toast.success("Monthly summary loaded!");
    } catch (error) {
      console.error("Error fetching monthly summary:", error);
      toast.error("Failed to load monthly summary");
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
    try {
      const response = await apiClient.get(
        `/reports/supplier-activity?supplier_id=${selectedSupplierId}&days=${activityDays}`
      );
      setSupplierActivity(response.data);
      toast.success("Supplier activity loaded!");
    } catch (error) {
      console.error("Error fetching supplier activity:", error);
      toast.error("Failed to load supplier activity");
    } finally {
      setLoading(false);
    }
  };

  const fetchOverdueSummary = async () => {
    setLoading(true);
    try {
      const response = await apiClient.get('/reports/overdue-summary');
      setOverdueSummary(response.data);
      toast.success("Overdue summary loaded!");
    } catch (error) {
      console.error("Error fetching overdue summary:", error);
      toast.error("Failed to load overdue summary");
    } finally {
      setLoading(false);
    }
  };

  const fetchPaymentCollection = async () => {
    if (!collectionStartDate || !collectionEndDate) {
      toast.error("Please select date range");
      return;
    }
    setLoading(true);
    try {
      const response = await apiClient.get(
        `/reports/payment-collection?start_date=${collectionStartDate}&end_date=${collectionEndDate}`
      );
      setPaymentCollection(response.data);
      toast.success("Payment collection report loaded!");
    } catch (error) {
      console.error("Error fetching payment collection:", error);
      toast.error("Failed to load payment collection");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-pink-50 to-rose-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <Toaster position="top-right" />

      {/* Header */}
      <div className="relative bg-gradient-to-r from-purple-900 via-pink-800 to-rose-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-6 py-8">
          <button
            onClick={() => navigate("/")}
            className="back-button mb-4"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
            📊 Business Reports & Analytics
          </h1>
          <p className="text-purple-100 mt-2 text-lg">Comprehensive business intelligence and insights</p>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-purple-400 via-pink-300 to-rose-400"></div>
      </div>

      <div className="container mx-auto px-6 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

          {/* 1. Monthly Summary Report */}
          <Card className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-xl">
            <h2 className="text-2xl font-bold text-purple-800 mb-4">📅 Monthly Summary</h2>
            <p className="text-gray-600 mb-4">Business overview for selected month</p>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <Label>Year</Label>
                <Input
                  type="number"
                  value={monthlyYear}
                  onChange={(e) => setMonthlyYear(parseInt(e.target.value))}
                  className="mt-2"
                />
              </div>
              <div>
                <Label>Month</Label>
                <select
                  value={monthlyMonth}
                  onChange={(e) => setMonthlyMonth(parseInt(e.target.value))}
                  className="mt-2 w-full px-3 py-2 border rounded-lg"
                >
                  {[1,2,3,4,5,6,7,8,9,10,11,12].map(m => (
                    <option key={m} value={m}>{new Date(2000, m-1).toLocaleString('default', { month: 'long' })}</option>
                  ))}
                </select>
              </div>
            </div>

            <Button
              onClick={fetchMonthlySummary}
              disabled={loading}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white"
            >
              {loading ? "Loading..." : "Generate Report"}
            </Button>

            {monthlySummary && (
              <div className="mt-6 space-y-4">
                <div className="bg-purple-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-purple-900">Period: {monthlySummary.period}</h3>
                  <p className="text-sm text-gray-600 mt-2">Jewellery Entries: {monthlySummary.jewellery_entries}</p>
                  <p className="text-sm text-gray-600">Settlements: {monthlySummary.settlements?.count}</p>
                  <p className="text-sm font-semibold text-green-700 mt-2">
                    Fine Paid: {monthlySummary.settlements?.total_fine_paid?.toFixed(3)}g
                  </p>
                  <p className="text-sm font-semibold text-green-700">
                    Cash Paid: ₹{monthlySummary.settlements?.total_cash_paid?.toLocaleString()}
                  </p>
                </div>

                <div className="bg-rose-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-rose-900">Outstanding Balances</h3>
                  <p className="text-sm text-gray-600 mt-2">Fine: {monthlySummary.outstanding_balances?.fine?.toFixed(3)}g</p>
                  <p className="text-sm text-gray-600">Cash: ₹{monthlySummary.outstanding_balances?.cash?.toLocaleString()}</p>
                </div>

                {monthlySummary.top_suppliers?.length > 0 && (
                  <div className="bg-blue-50 p-4 rounded-lg">
                    <h3 className="font-semibold text-blue-900 mb-2">Top Suppliers</h3>
                    {monthlySummary.top_suppliers.map((supplier, idx) => (
                      <div key={idx} className="text-sm text-gray-700 py-1">
                        {idx + 1}. {supplier.supplier_name} - ₹{supplier.total_cash?.toLocaleString()}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* 2. Supplier Activity Report */}
          <Card className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-xl">
            <h2 className="text-2xl font-bold text-pink-800 mb-4">👤 Supplier Activity</h2>
            <p className="text-gray-600 mb-4">Detailed supplier transaction history</p>

            <div className="mb-4">
              <Label>Select Supplier</Label>
              <select
                value={selectedSupplierId}
                onChange={(e) => setSelectedSupplierId(e.target.value)}
                className="mt-2 w-full px-3 py-2 border rounded-lg"
              >
                <option value="">-- Select Supplier --</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="mb-4">
              <Label>Look-back Period (days)</Label>
              <Input
                type="number"
                value={activityDays}
                onChange={(e) => setActivityDays(parseInt(e.target.value))}
                className="mt-2"
              />
            </div>

            <Button
              onClick={fetchSupplierActivity}
              disabled={loading || !selectedSupplierId}
              className="w-full bg-pink-600 hover:bg-pink-700 text-white"
            >
              {loading ? "Loading..." : "Generate Report"}
            </Button>

            {supplierActivity && (
              <div className="mt-6 space-y-4">
                <div className="bg-pink-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-pink-900">{supplierActivity.supplier.name}</h3>
                  <p className="text-xs text-gray-600">{supplierActivity.supplier.contact_person}</p>
                  <p className="text-xs text-gray-600">{supplierActivity.supplier.phone}</p>
                </div>

                <div className="bg-blue-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-blue-900">Activity (Last {supplierActivity.period_days} days)</h3>
                  <p className="text-sm mt-2">Entries: {supplierActivity.activity.jewellery_entries}</p>
                  <p className="text-sm">Settlements: {supplierActivity.activity.settlements_count}</p>
                  <p className="text-sm text-green-700 font-semibold mt-2">
                    Fine: {supplierActivity.activity.fine_from_entries?.toFixed(3)}g (entries) /
                    {supplierActivity.activity.fine_from_settlements?.toFixed(3)}g (paid)
                  </p>
                  <p className="text-sm text-green-700 font-semibold">
                    Cash: ₹{supplierActivity.activity.cash_from_entries?.toLocaleString()} (entries) /
                    ₹{supplierActivity.activity.cash_from_settlements?.toLocaleString()} (paid)
                  </p>
                </div>
              </div>
            )}
          </Card>

          {/* 3. Overdue Summary */}
          <Card className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-xl">
            <h2 className="text-2xl font-bold text-rose-800 mb-4">⚠️ Overdue Summary</h2>
            <p className="text-gray-600 mb-4">All overdue payments and installments</p>

            <Button
              onClick={fetchOverdueSummary}
              disabled={loading}
              className="w-full bg-rose-600 hover:bg-rose-700 text-white"
            >
              {loading ? "Loading..." : "Generate Report"}
            </Button>

            {overdueSummary && (
              <div className="mt-6 space-y-4">
                <div className="bg-red-50 p-4 rounded-lg border-l-4 border-red-500">
                  <h3 className="font-semibold text-red-900">Overdue Debits</h3>
                  <p className="text-sm text-gray-700 mt-2">Count: {overdueSummary.overdue_debits.count}</p>
                  <p className="text-sm font-semibold text-red-700">
                    Total: ₹{overdueSummary.overdue_debits.total_outstanding?.toLocaleString()}
                  </p>
                </div>

                <div className="bg-orange-50 p-4 rounded-lg border-l-4 border-orange-500">
                  <h3 className="font-semibold text-orange-900">Overdue Installments</h3>
                  <p className="text-sm text-gray-700 mt-2">Count: {overdueSummary.overdue_installments.count}</p>
                  <p className="text-sm font-semibold text-orange-700">
                    Total: ₹{overdueSummary.overdue_installments.total_outstanding?.toLocaleString()}
                  </p>
                </div>

                <div className="bg-gray-800 p-4 rounded-lg">
                  <h3 className="font-semibold text-white text-lg">Grand Total Overdue</h3>
                  <p className="text-2xl font-bold text-red-400 mt-2">
                    ₹{overdueSummary.grand_total_overdue?.toLocaleString()}
                  </p>
                </div>
              </div>
            )}
          </Card>

          {/* 4. Payment Collection Report */}
          <Card className="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-xl">
            <h2 className="text-2xl font-bold text-green-800 mb-4">💰 Payment Collection</h2>
            <p className="text-gray-600 mb-4">Collection analysis for date range</p>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <Label>Start Date</Label>
                <Input
                  type="date"
                  value={collectionStartDate}
                  onChange={(e) => setCollectionStartDate(e.target.value)}
                  className="mt-2"
                />
              </div>
              <div>
                <Label>End Date</Label>
                <Input
                  type="date"
                  value={collectionEndDate}
                  onChange={(e) => setCollectionEndDate(e.target.value)}
                  className="mt-2"
                />
              </div>
            </div>

            <Button
              onClick={fetchPaymentCollection}
              disabled={loading}
              className="w-full bg-green-600 hover:bg-green-700 text-white"
            >
              {loading ? "Loading..." : "Generate Report"}
            </Button>

            {paymentCollection && (
              <div className="mt-6 space-y-4">
                <div className="bg-green-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-green-900">Total Collected</h3>
                  <p className="text-3xl font-bold text-green-700 mt-2">
                    ₹{paymentCollection.total_collected?.toLocaleString()}
                  </p>
                  <p className="text-xs text-gray-600 mt-1">
                    {paymentCollection.period.start} to {paymentCollection.period.end}
                  </p>
                </div>

                <div className="bg-blue-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-blue-900 mb-2">Debit Payments</h3>
                  {paymentCollection.debit_payments?.by_method?.map((method, idx) => (
                    <div key={idx} className="text-sm text-gray-700 py-1 flex justify-between">
                      <span>{method._id}:</span>
                      <span className="font-semibold">₹{method.total?.toLocaleString()} ({method.count})</span>
                    </div>
                  ))}
                  <p className="text-sm font-bold text-blue-800 mt-2 pt-2 border-t">
                    Total: ₹{paymentCollection.debit_payments?.total?.toLocaleString()}
                  </p>
                </div>

                <div className="bg-purple-50 p-4 rounded-lg">
                  <h3 className="font-semibold text-purple-900 mb-2">Installment Payments</h3>
                  {paymentCollection.installment_payments?.by_type?.map((type, idx) => (
                    <div key={idx} className="text-sm text-gray-700 py-1 flex justify-between">
                      <span>{type._id}:</span>
                      <span className="font-semibold">₹{type.total?.toLocaleString()} ({type.count})</span>
                    </div>
                  ))}
                  <p className="text-sm font-bold text-purple-800 mt-2 pt-2 border-t">
                    Total: ₹{paymentCollection.installment_payments?.total?.toLocaleString()}
                  </p>
                </div>
              </div>
            )}
          </Card>

        </div>
      </div>
    </div>
  );
};

export default ReportsPage;
