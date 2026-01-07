import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../utils/api";
import { API } from "../App";
import { convertToApiUrl } from "../utils/imageUtils";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import {
  ArrowLeft,
  FileDown,
  Plus,
  Download,
  FileSpreadsheet,
  FileText,
  ChevronLeft,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Scale,
  Calculator
} from 'lucide-react';

// 🎨 NEW: Smart Ledger Components
import TimelineEntry from "../components/ledger/TimelineEntry";
import BalanceTracker from "../components/ledger/BalanceTracker";
import SmartFilters from "../components/ledger/SmartFilters";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const LedgerView = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [supplierDetails, setSupplierDetails] = useState(null);
  const [fullEntries, setFullEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [imageModal, setImageModal] = useState({ open: false, url: "", title: "" });
  const [editingEntry, setEditingEntry] = useState(null);
  const [editingSettlement, setEditingSettlement] = useState(null);
  const [showCalculation, setShowCalculation] = useState(false);

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  // 🎨 NEW: Smart filtering state
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("all");

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const response = await apiClient.get('/suppliers?page=1&page_size=100');

      // Handle paginated response
      if (response.data.items) {
        setSuppliers(response.data.items);
      } else {
        setSuppliers(response.data);
      }
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load suppliers: ${errorMsg}`);
    }
  };

  const fetchSupplierDetails = async (supplierId) => {
    if (!supplierId) {
      setSupplierDetails(null);
      setFullEntries([]);
      return;
    }

    setLoading(true);
    try {
      const [ledgerRes, entriesRes, pendingRes] = await Promise.all([
        apiClient.get(`/ledger/supplier/${supplierId}`),
        // Get approved/settled entries
        apiClient.get('/jewellery-entries?page=1&page_size=1000'),
        // Get pending approvals to show in ledger
        apiClient.get('/approvals?page=1&page_size=1000')
      ]);

      setSupplierDetails(ledgerRes.data);

      // Handle jewellery entries (approved/settled)
      let allEntries = [];
      if (entriesRes.data.items && Array.isArray(entriesRes.data.items)) {
        allEntries = entriesRes.data.items;
      } else if (Array.isArray(entriesRes.data)) {
        allEntries = entriesRes.data;
      }

      // Handle pending approvals
      let pendingEntries = [];
      if (pendingRes.data.items && Array.isArray(pendingRes.data.items)) {
        pendingEntries = pendingRes.data.items
          .filter(approval => approval.status === 'pending' && approval.type === 'jewellery_entry')
          .map(approval => ({
            ...approval.data,
            id: approval.id,
            status: 'pending',
            isPendingApproval: true
          }));
      }

      // 🚨 CRITICAL FIX: Include supplier returns from ledger response
      let supplierReturns = [];
      console.log('🔍 DEBUG: Ledger response:', ledgerRes.data);
      console.log('🔍 DEBUG: Returns data:', ledgerRes.data.returns);

      if (ledgerRes.data.returns && Array.isArray(ledgerRes.data.returns)) {
        // Transform returns to match entry structure for timeline display
        supplierReturns = ledgerRes.data.returns.map(returnItem => ({
          ...returnItem,
          // Use return_date as entry_date for timeline sorting
          entry_date: returnItem.date,
          // Mark as supplier return for display logic
          isSupplierReturn: true,
          // Preserve all return-specific fields
          return_reason: returnItem.reason,
          courier: returnItem.courier,
          tracking_number: returnItem.tracking_number
        }));
        console.log('✅ DEBUG: Processed supplier returns:', supplierReturns);
      } else {
        console.warn('⚠️ DEBUG: No returns found in ledger response');
      }

      // Combine approved entries, pending entries, and supplier returns
      allEntries = [...allEntries, ...pendingEntries, ...supplierReturns];
      console.log('📊 DEBUG: Combined allEntries:', allEntries.length, 'entries');

      // Filter entries for this supplier
      const supplierEntries = allEntries.filter(entry =>
        entry.supplier_id === supplierId ||
        (entry.items && Array.isArray(entry.items) && entry.items.some(item => item.supplier_id === supplierId))
      );

      console.log('🎯 DEBUG: Filtered supplier entries:', supplierEntries.length, 'entries');
      console.log('📦 DEBUG: Returns in filtered entries:', supplierEntries.filter(e => e.isSupplierReturn).length);

      setFullEntries(supplierEntries);
    } catch (error) {
      console.error("Error fetching supplier details:", error);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Failed to load supplier details: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSupplierChange = (supplierId) => {
    setSelectedSupplierId(supplierId);
    fetchSupplierDetails(supplierId);
  };

  const handleDeleteEntry = (entryId, entryDate) => {
    const formattedDate = entryDate ? new Date(entryDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) : 'this entry';

    setConfirmDialog({
      open: true,
      title: 'Delete Entry',
      description: `Are you sure you want to delete the jewellery entry from ${formattedDate}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await apiClient.delete(`/jewellery-entries/${entryId}`);
          toast.success("Entry deleted successfully");
          if (selectedSupplierId) {
            fetchSupplierDetails(selectedSupplierId);
          }
        } catch (error) {
          console.error("Error deleting entry:", error);
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete entry: ${errorMsg}`);
        }
      },
    });
  };

  const handleDeleteSettlement = (settlementId, settlementType, settlementDate) => {
    const formattedDate = settlementDate ? new Date(settlementDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) : '';

    setConfirmDialog({
      open: true,
      title: 'Delete Settlement',
      description: `Are you sure you want to delete the settlement "${settlementType}"${formattedDate ? ` from ${formattedDate}` : ''}?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await apiClient.delete(`/settlements/${settlementId}`);
          toast.success("Settlement deleted successfully");
          if (selectedSupplierId) {
            fetchSupplierDetails(selectedSupplierId);
          }
        } catch (error) {
          console.error("Error deleting settlement:", error);
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete settlement: ${errorMsg}`);
        }
      },
    });
  };

  const handleDeleteReturn = (returnId, returnDate) => {
    const formattedDate = returnDate ? new Date(returnDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) : 'this return';

    setConfirmDialog({
      open: true,
      title: 'Delete Supplier Return',
      description: `Are you sure you want to delete the supplier return from ${formattedDate}?\n\nThis will restore the item to the ledger balance and cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await apiClient.delete(`/supplier-returns/${returnId}`);
          toast.success("Supplier return deleted successfully. Ledger balance has been updated.");
          if (selectedSupplierId) {
            fetchSupplierDetails(selectedSupplierId);
          }
        } catch (error) {
          console.error("Error deleting supplier return:", error);
          const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
          const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
          toast.error(`Failed to delete return: ${errorMsg}`);
        }
      },
    });
  };

  const viewImage = (url, title) => {
    setImageModal({ open: true, url, title });
  };

  // 🎨 NEW: Download PDF for settlements
  const downloadSettlementPDF = async (settlementId) => {
    try {
      const response = await apiClient.get(`/exports/settlement/${settlementId}/pdf`, {
        responseType: 'blob'
      });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `settlement_${settlementId}_${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success("PDF downloaded successfully!");
    } catch (error) {
      console.error("Error downloading PDF:", error);
      toast.error("Failed to download PDF");
    }
  };

  const handleEditEntry = (entry) => {
    // Check if this is a pending approval entry
    if (entry.isPendingApproval) {
      toast.error("Cannot edit pending entries. Please approve or reject them first from the Notifications panel.");
      return;
    }
    setEditingEntry(entry);
  };

  // Auto-calculate fine payable when weights/purity/wastage changes
  const calculateFinePayable = (item) => {
    const purity = parseFloat(item.purity) || 0;
    const netWeight = parseFloat(item.net_weight) || 0;
    const wastagePercent = parseFloat(item.wastage_percent) || 0;
    const ghatWeight = parseFloat(item.ghat_weight) || 0;

    if (!netWeight || !purity) return 0;

    // For 999 purity special case (can be entered as 99.9 or 999 for 100% pure gold)
    if (purity >= 99.9) {
      return parseFloat((netWeight + ghatWeight).toFixed(3));
    }

    // CORRECT FORMULA: Fine = (Net Weight × (Purity% + Wastage%)) + Ghat Weight
    // Purity is a percentage (0-100), wastage is also a percentage that ADDS to purity
    // Example: net=8.610g, purity=92, wastage=5, ghat=0
    //          → (8.610 × (92+5)%) + 0 = (8.610 × 97%) = 8.352g
    return parseFloat(((netWeight * (purity + wastagePercent) / 100) + ghatWeight).toFixed(3));
  };

  const updateItemField = (idx, field, value) => {
    const newItems = [...editingEntry.items];
    newItems[idx][field] = value;

    // Auto-calculate fine_payable when relevant fields change
    if (['purity', 'net_weight', 'wastage_percent', 'ghat_weight'].includes(field)) {
      newItems[idx].fine_payable = calculateFinePayable(newItems[idx]);
    }

    setEditingEntry({ ...editingEntry, items: newItems });
  };

  const handleSaveEntry = async () => {
    if (!editingEntry) return;

    try {
      // Prepare complete entry object for PUT request
      const updateData = {
        items: editingEntry.items,
        voucher_image: editingEntry.voucher_image || null,
        voucher_images: editingEntry.voucher_images || null,  // CRITICAL: Include multi-voucher support
        notes: editingEntry.notes || null,
        status: editingEntry.status,
        entry_date: editingEntry.entry_date,
        created_at: editingEntry.created_at,
        updated_at: editingEntry.updated_at  // CRITICAL: Required for optimistic locking
      };

      await apiClient.put(`/jewellery-entries/${editingEntry.id}`, updateData);
      toast.success("Entry updated successfully");
      setEditingEntry(null);
      if (selectedSupplierId) {
        // FIX: Await refetch to ensure UI updates with new sort order
        await fetchSupplierDetails(selectedSupplierId);
      }
    } catch (error) {
      console.error("Error updating entry:", error);
      console.error("Error details:", error.response);
      const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || "Failed to update entry";
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
      toast.error(`Update failed: ${errorMsg}`);
    }
  };

  const handleEditSettlement = (settlement) => {
    setEditingSettlement(settlement);
  };

  const handleSaveSettlement = async () => {
    if (!editingSettlement) return;

    try {
      // Prepare complete settlement object for PUT request
      const updateData = {
        supplier_id: editingSettlement.supplier_id,
        supplier_name: editingSettlement.supplier_name,
        settlement_type: editingSettlement.settlement_type || editingSettlement.type,
        amount: parseFloat(editingSettlement.amount) || 0,
        rate_per_gram: editingSettlement.rate_per_gram ? parseFloat(editingSettlement.rate_per_gram) : null,
        cash_paid: editingSettlement.cash_paid ? parseFloat(editingSettlement.cash_paid) : null,
        notes: editingSettlement.notes || null
      };

      await apiClient.put(`/settlements/${editingSettlement.id}`, updateData);
      toast.success("Settlement updated successfully");
      setEditingSettlement(null);
      if (selectedSupplierId) {
        fetchSupplierDetails(selectedSupplierId);
      }
    } catch (error) {
      console.error("Error updating settlement:", error);
      const errorMsg = error.response?.data?.detail || "Failed to update settlement";
      toast.error(errorMsg);
    }
  };

  // 🎯 FIXED: Export Functions - Export current supplier's detailed entries
  const handleExportCSV = async () => {
    if (!selectedSupplierId || !supplierDetails) {
      toast.error("Please select a supplier first");
      return;
    }

    try {
      // Build CSV from current supplier's entries
      const csvRows = [];

      // Header
      csvRows.push([
        'Date',
        'Type',
        'Description',
        'Fine Metal (g)',
        'Cash (₹)',
        'Status'
      ].join(','));

      // Add jewellery entries
      fullEntries
        .filter(entry => !entry.settlement_date) // Jewellery entries
        .forEach(entry => {
          const date = new Date(entry.entry_date).toLocaleDateString();
          const item = entry.items?.[0] || {};
          csvRows.push([
            date,
            'Jewellery Entry',
            `${item.item_type || 'Item'} - ${item.purity || 'N/A'}%`,
            item.fine_payable || '0',
            item.extra_charges || '0',
            entry.status || 'approved'
          ].join(','));
        });

      // Add settlements
      fullEntries
        .filter(entry => entry.settlement_date) // Settlements
        .forEach(settlement => {
          const date = new Date(settlement.settlement_date).toLocaleDateString();
          csvRows.push([
            date,
            'Settlement',
            settlement.settlement_type || 'Payment',
            settlement.amount || '0',
            settlement.cash_paid || '0',
            'completed'
          ].join(','));
        });

      const csvContent = csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger_${supplierDetails.supplier_name}_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success("CSV exported successfully!");
    } catch (error) {
      console.error("Error exporting CSV:", error);
      toast.error("Failed to export CSV");
    }
  };

  const handleExportExcel = async () => {
    if (!selectedSupplierId || !supplierDetails) {
      toast.error("Please select a supplier first");
      return;
    }

    try {
      // For Excel, we'll use a library-free approach with HTML table
      // Create HTML table
      let html = '<html><head><meta charset="utf-8"></head><body>';
      html += '<table border="1">';
      html += '<tr><th colspan="6" style="text-align:center;font-size:16px;font-weight:bold;">NAVRANG JEWELLERS - SUPPLIER LEDGER</th></tr>';
      html += `<tr><th colspan="6" style="text-align:center;">Supplier: ${supplierDetails.supplier_name}</th></tr>`;
      html += `<tr><th colspan="6" style="text-align:center;">Generated: ${new Date().toLocaleString()}</th></tr>`;
      html += '<tr><th>Date</th><th>Type</th><th>Description</th><th>Fine Metal (g)</th><th>Cash (₹)</th><th>Status</th></tr>';

      // Add jewellery entries
      fullEntries
        .filter(entry => !entry.settlement_date)
        .forEach(entry => {
          const date = new Date(entry.entry_date).toLocaleDateString();
          const item = entry.items?.[0] || {};
          html += '<tr>';
          html += `<td>${date}</td>`;
          html += `<td>Jewellery Entry</td>`;
          html += `<td>${item.item_type || 'Item'} - ${item.purity || 'N/A'}%</td>`;
          html += `<td>${item.fine_payable || '0'}</td>`;
          html += `<td>${item.extra_charges || '0'}</td>`;
          html += `<td>${entry.status || 'approved'}</td>`;
          html += '</tr>';
        });

      // Add settlements
      fullEntries
        .filter(entry => entry.settlement_date)
        .forEach(settlement => {
          const date = new Date(settlement.settlement_date).toLocaleDateString();
          html += '<tr>';
          html += `<td>${date}</td>`;
          html += `<td>Settlement</td>`;
          html += `<td>${settlement.settlement_type || 'Payment'}</td>`;
          html += `<td>${settlement.amount || '0'}</td>`;
          html += `<td>${settlement.cash_paid || '0'}</td>`;
          html += `<td>completed</td>`;
          html += '</tr>';
        });

      html += '</table></body></html>';

      const blob = new Blob([html], {
        type: 'application/vnd.ms-excel'
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger_${supplierDetails.supplier_name}_${new Date().toISOString().split('T')[0]}.xls`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success("Excel exported successfully!");
    } catch (error) {
      console.error("Error exporting Excel:", error);
      toast.error("Failed to export Excel");
    }
  };

  // 🎨 NEW: Smart filtering logic
  const filteredEntries = useMemo(() => {
    if (!fullEntries || fullEntries.length === 0) return [];

    let filtered = [...fullEntries];

    // Apply time filter
    if (selectedFilter !== 'all') {
      const now = new Date();
      const filterDays = {
        'today': 0,
        'week': 7,
        'month': 30,
        'quarter': 90
      };

      const days = filterDays[selectedFilter];
      if (days !== undefined) {
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - days);

        filtered = filtered.filter(entry => {
          const entryDate = new Date(entry.entry_date || entry.settlement_date);
          return entryDate >= cutoffDate;
        });
      }
    }

    // Apply search filter
    if (searchTerm) {
      const search = searchTerm.toLowerCase();
      filtered = filtered.filter(entry => {
        // Search in notes
        if (entry.notes?.toLowerCase().includes(search)) return true;

        // Search in amounts
        if (entry.amount?.toString().includes(search)) return true;
        if (entry.cash_paid?.toString().includes(search)) return true;

        // Search in items
        if (entry.items) {
          return entry.items.some(item =>
            item.item_type?.toLowerCase().includes(search) ||
            item.purity?.toString().includes(search) ||
            item.fine_payable?.toString().includes(search)
          );
        }

        // Search in settlement type
        if (entry.settlement_type?.toLowerCase().includes(search)) return true;

        return false;
      });
    }

    // Sort by date (newest first)
    return filtered.sort((a, b) => {
      const dateA = new Date(a.entry_date || a.settlement_date);
      const dateB = new Date(b.entry_date || b.settlement_date);
      return dateB - dateA;
    });
  }, [fullEntries, searchTerm, selectedFilter]);

  // Separate entries and settlements for timeline
  const { jewelEntries, settlements } = useMemo(() => {
    return {
      jewelEntries: filteredEntries.filter(e => !e.settlement_date),
      settlements: filteredEntries.filter(e => e.settlement_date)
    };
  }, [filteredEntries]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <Toaster position="top-right" />

      {/* Modern Header */}
      <div className="bg-gradient-to-r from-emerald-800 via-emerald-700 to-green-700 text-white shadow-lg">
        <div className="container mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => navigate("/")}
            className="flex items-center text-white/90 hover:text-white mb-4 transition-colors"
            data-testid="back-to-dashboard-btn"
          >
            <ChevronLeft className="w-5 h-5 mr-1" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight">Supplier Ledger</h1>
              <p className="text-emerald-100 mt-1">View balances and export transactions</p>
            </div>

            {/* Export Buttons - Show only when supplier is selected */}
            {selectedSupplierId && supplierDetails && (
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  onClick={handleExportCSV}
                  className="bg-white/20 hover:bg-white/30 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors backdrop-blur-sm"
                >
                  <FileText className="w-4 h-4" />
                  <span className="font-medium">CSV</span>
                </Button>
                <Button
                  onClick={handleExportExcel}
                  className="bg-white/20 hover:bg-white/30 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors backdrop-blur-sm"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span className="font-medium">Excel</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-8 max-w-6xl">
        {/* Supplier Selection Card - Modern Design */}
        <Card className="bg-white rounded-2xl shadow-lg border-0 p-6 sm:p-8 mb-6">
          <div className="flex items-center mb-4">
            <Scale className="w-6 h-6 text-emerald-600 mr-2" />
            <h2 className="text-xl font-bold text-gray-800">Select Supplier</h2>
          </div>

          <div>
            <Label className="text-sm font-medium text-gray-700 mb-2 block">
              Choose supplier to view ledger
            </Label>
            <select
              value={selectedSupplierId}
              onChange={(e) => handleSupplierChange(e.target.value)}
              className="w-full px-4 py-3 rounded-lg border-2 border-gray-300 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition-all text-base"
              data-testid="supplier-select"
            >
              <option value="">-- Select Supplier --</option>
              {suppliers.map(supplier => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </div>
        </Card>

        {/* Loading */}
        {loading && (
          <div className="text-center py-12">
            <div className="text-6xl mb-4">⏳</div>
            <p className="text-2xl text-stone-600">Loading...</p>
          </div>
        )}

        {/* Supplier Details */}
        {!loading && selectedSupplierId && supplierDetails && (
          <div className="fade-in">
            {/* 🎨 NEW: Smart Balance Tracker */}
            <BalanceTracker supplierDetails={supplierDetails} className="mb-8" />

            {/* Quick Actions Bar - Mobile Optimized */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-6 sm:mb-8">
              <Button
                onClick={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg shadow-lg flex items-center justify-center gap-2 font-semibold transition-colors"
              >
                <Plus className="w-5 h-5" />
                Record Settlement
              </Button>
              <Button
                onClick={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
                className="bg-amber-600 hover:bg-amber-700 text-white px-6 py-3 rounded-lg shadow-lg flex items-center justify-center gap-2 font-semibold transition-colors"
              >
                <Plus className="w-5 h-5" />
                Add Jewellery Entry
              </Button>
            </div>

            {/* 🎨 Smart Filters */}
            <SmartFilters
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              selectedFilter={selectedFilter}
              onFilterChange={setSelectedFilter}
              className="mb-8"
            />

            {/* 🎨 Jewellery Entries Section */}
            {filteredEntries && filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-3xl font-bold text-gray-900" style={{ fontFamily: "'Playfair Display', serif" }}>
                    Jewellery Entries
                  </h3>
                  <span className="text-sm text-gray-600 bg-gray-100 px-4 py-2 rounded-full font-semibold">
                    {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length} {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <div className="space-y-4">
                  {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).map((entry, index) => (
                    <TimelineEntry
                      key={entry.id}
                      entry={entry}
                      entryNumber={filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length - index}
                      type="entry"
                      onEdit={handleEditEntry}
                      onDelete={handleDeleteEntry}
                      onDownloadPDF={downloadSettlementPDF}
                      onViewImage={viewImage}
                      backendUrl={BACKEND_URL}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* 🎨 Settlements Section */}
            {filteredEntries && filteredEntries.filter(e => e.settlement_date).length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-3xl font-bold text-gray-900" style={{ fontFamily: "'Playfair Display', serif" }}>
                    Settlements
                  </h3>
                  <span className="text-sm text-gray-600 bg-gray-100 px-4 py-2 rounded-full font-semibold">
                    {filteredEntries.filter(e => e.settlement_date).length} {filteredEntries.filter(e => e.settlement_date).length === 1 ? 'settlement' : 'settlements'}
                  </span>
                </div>
                <div className="space-y-4">
                  {filteredEntries.filter(e => e.settlement_date).map((entry, index) => (
                    <TimelineEntry
                      key={entry.id}
                      entry={entry}
                      entryNumber={filteredEntries.filter(e => e.settlement_date).length - index}
                      type="settlement"
                      onEdit={handleEditEntry}
                      onDelete={handleDeleteSettlement}
                      onDownloadPDF={downloadSettlementPDF}
                      onViewImage={viewImage}
                      backendUrl={BACKEND_URL}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* 🎨 Supplier Returns Section */}
            {(() => {
              const returns = filteredEntries ? filteredEntries.filter(e => e.isSupplierReturn) : [];
              console.log('🎨 RENDER DEBUG: Supplier returns count:', returns.length);
              console.log('🎨 RENDER DEBUG: Returns:', returns);
              return returns.length > 0;
            })() && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-3xl font-bold text-gray-900" style={{ fontFamily: "'Playfair Display', serif" }}>
                    Supplier Returns
                  </h3>
                  <div className="flex items-center gap-3">
                    <Button
                      onClick={() => setShowCalculation(true)}
                      className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 shadow-lg"
                    >
                      <Calculator className="w-4 h-4 mr-2" />
                      Verify Calculation
                    </Button>
                    <span className="text-sm text-gray-600 bg-gray-100 px-4 py-2 rounded-full font-semibold">
                      {filteredEntries.filter(e => e.isSupplierReturn).length} {filteredEntries.filter(e => e.isSupplierReturn).length === 1 ? 'return' : 'returns'}
                    </span>
                  </div>
                </div>
                <div className="space-y-4">
                  {filteredEntries.filter(e => e.isSupplierReturn).map((entry, index) => (
                    <TimelineEntry
                      key={entry.id}
                      entry={entry}
                      entryNumber={filteredEntries.filter(e => e.isSupplierReturn).length - index}
                      type="return"
                      onEdit={handleEditEntry}
                      onDelete={handleDeleteReturn}
                      onDownloadPDF={downloadSettlementPDF}
                      onViewImage={viewImage}
                      backendUrl={BACKEND_URL}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Empty State */}
            {(!filteredEntries || filteredEntries.length === 0) && (
              <Card className="bg-white dark:bg-gray-800 p-12 rounded-3xl text-center shadow-xl">
                <div className="text-6xl mb-4">🔍</div>
                <p className="text-2xl text-stone-600 font-semibold">
                  {searchTerm || selectedFilter !== 'all'
                    ? 'No transactions match your filters'
                    : 'No transactions found'}
                </p>
                <p className="text-stone-500 mt-2">
                  {searchTerm || selectedFilter !== 'all'
                    ? 'Try adjusting your search or filter criteria'
                    : 'This supplier has no entries or settlements yet'}
                </p>
              </Card>
            )}

            {/* OLD CODE BELOW - KEEPING FOR BACKWARDS COMPAT IN CASE OF BUGS */}
            {false && fullEntries && fullEntries.length > 0 && (
              <div className="mb-8">
                <div className="space-y-6">
                  {fullEntries.map((entry) => (
                    <Card key={entry.id} className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl border-2 border-amber-200 hover:border-amber-400 transition-colors">
                      <div className="flex justify-between items-start mb-6">
                        <div>
                          <p className="font-semibold text-stone-800 mb-2 text-lg flex items-center gap-2">
                            <span className="text-2xl">📅</span>
                            {new Date(entry.entry_date).toLocaleDateString('en-IN', { 
                              day: 'numeric', 
                              month: 'long', 
                              year: 'numeric' 
                            })}
                          </p>
                          <div className={`inline-block px-4 py-2 rounded-full text-sm font-semibold ${
                            entry.status === 'approved' ? 'bg-blue-100 text-blue-800 border border-blue-300' :
                            entry.status === 'settled' ? 'bg-green-100 text-green-800 border border-green-300' :
                            entry.status === 'dispute' ? 'bg-yellow-100 text-yellow-800 border border-yellow-300' :
                            'bg-red-100 text-red-800 border border-red-300'
                          }`}>
                            {entry.status.toUpperCase()}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          {!entry.isPendingApproval && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleEditEntry(entry);
                              }}
                              className="text-blue-600 hover:text-blue-800 font-bold px-4 py-2 rounded-lg hover:bg-blue-50 transition-colors"
                              data-testid={`edit-entry-${entry.id}`}
                              title="Edit entry"
                            >
                              ✏️
                            </button>
                          )}
                          {!entry.isPendingApproval && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleDeleteEntry(entry.id, entry.entry_date);
                              }}
                              className="text-red-600 hover:text-red-800 font-bold px-4 py-2 rounded-lg hover:bg-red-50 transition-colors"
                              data-testid={`delete-entry-${entry.id}`}
                              title="Delete entry"
                            >
                              🗑️
                            </button>
                          )}
                          {entry.isPendingApproval && (
                            <span className="text-sm text-amber-700 bg-amber-100 px-4 py-2 rounded-lg font-semibold">
                              ⏳ Awaiting Approval
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Items */}
                      <div className="space-y-4 mb-6">
                        {entry.items.filter(item => item.supplier_id === selectedSupplierId).map((item, idx) => (
                          <div key={idx} className="p-6 bg-amber-50 rounded-2xl border-2 border-amber-200">
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Purity</p>
                                <p className="font-bold text-stone-900 text-xl">{item.purity}</p>
                              </div>
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Gross Weight</p>
                                <p className="font-bold text-stone-900 text-xl">{item.gross_weight}g</p>
                              </div>
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Net Weight</p>
                                <p className="font-bold text-stone-900 text-xl">{item.net_weight}g</p>
                              </div>
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Wastage %</p>
                                <p className="font-bold text-stone-900 text-xl">{item.wastage_percent}%</p>
                              </div>
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Fine Payable (999)</p>
                                <p className="font-bold text-stone-900 text-xl">{item.fine_payable}g</p>
                              </div>
                              <div>
                                <p className="text-amber-600 text-sm mb-1">Extra Charges</p>
                                <p className="font-bold text-stone-900 text-xl">₹{item.extra_charges}</p>
                              </div>
                            </div>
                            
                            {/* Jewellery Image Button */}
                            {item.jewellery_image && (
                              <button
                                onClick={() => viewImage(item.jewellery_image.startsWith('http') ? item.jewellery_image : `${BACKEND_URL}/uploads/${item.jewellery_image}`, "Jewellery Image")}
                                className="btn-secondary mt-3"
                              >
                                🖼️ View Jewellery Image
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Voucher Images - Multi-voucher support */}
                      {entry.voucher_images && entry.voucher_images.length > 0 ? (
                        <div className="mb-4">
                          <p className="text-stone-600 text-sm mb-2 font-semibold">
                            Voucher Images ({entry.voucher_images.length} page{entry.voucher_images.length !== 1 ? 's' : ''}):
                          </p>
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                            {entry.voucher_images.map((voucherImg, idx) => (
                              <button
                                key={idx}
                                onClick={() => viewImage(
                                  convertToApiUrl(voucherImg),
                                  `Voucher Page ${idx + 1}`
                                )}
                                className="btn-primary text-sm px-4 py-2"
                              >
                                📄 Page {idx + 1}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : entry.voucher_image && (
                        <div className="mb-4">
                          <button
                            onClick={() => viewImage(
                              convertToApiUrl(entry.voucher_image),
                              "Voucher Image"
                            )}
                            className="btn-primary"
                          >
                            📄 View Voucher Image
                          </button>
                        </div>
                      )}

                      {/* Notes */}
                      {entry.notes && (
                        <div className="p-4 bg-stone-50 rounded-xl">
                          <p className="text-stone-600 text-sm mb-1 font-semibold">Notes:</p>
                          <p className="text-stone-800">{entry.notes}</p>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* Settlements */}
            {supplierDetails.settlements && supplierDetails.settlements.length > 0 && (
              <div className="mb-8">
                <h3 className="text-3xl font-bold text-stone-800 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Settlements
                </h3>
                <div className="space-y-4">
                  {supplierDetails.settlements.map((settlement, idx) => (
                    <Card key={idx} className="bg-gradient-to-r from-green-50 to-emerald-50 p-6 rounded-2xl shadow-lg border-2 border-green-300 hover:border-green-400 transition-colors">
                      <div className="flex justify-between items-start">
                        <div className="flex-1">
                          <p className="font-bold text-green-900 mb-2 text-xl">{settlement.type}</p>
                          <p className="text-sm text-green-700 mb-3 flex items-center gap-2">
                            <span className="text-xl">📅</span>
                            {new Date(settlement.date).toLocaleDateString('en-IN', { 
                              day: 'numeric', 
                              month: 'long', 
                              year: 'numeric' 
                            })}
                          </p>
                          <p className="font-bold text-green-900 text-2xl mb-2">{settlement.amount}</p>
                          {settlement.notes && (
                            <p className="text-sm text-green-700 mt-3 bg-green-100 p-3 rounded-lg">
                              <span className="font-semibold">Note:</span> {settlement.notes}
                            </p>
                          )}

                          {/* Voucher Images - Multi-voucher support */}
                          {settlement.voucher_images && settlement.voucher_images.length > 0 ? (
                            <div className="mt-4">
                              <p className="text-green-700 text-sm mb-2 font-semibold">
                                Voucher Images ({settlement.voucher_images.length} page{settlement.voucher_images.length !== 1 ? 's' : ''}):
                              </p>
                              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                                {settlement.voucher_images.map((voucherImg, idx) => (
                                  <button
                                    key={idx}
                                    onClick={() => viewImage(
                                      convertToApiUrl(voucherImg),
                                      `Settlement Voucher Page ${idx + 1}`
                                    )}
                                    className="btn-primary text-sm px-4 py-2"
                                  >
                                    📄 Page {idx + 1}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : settlement.voucher_image && (
                            <div className="mt-4">
                              <button
                                onClick={() => viewImage(
                                  convertToApiUrl(settlement.voucher_image),
                                  "Settlement Voucher"
                                )}
                                className="btn-primary text-sm px-4 py-2"
                              >
                                📄 View Settlement Voucher
                              </button>
                            </div>
                          )}

                          {/* 🎯 FIX: Download PDF Button - Only show if settlement has voucher data */}
                          {(settlement.courier && settlement.insurance_value) && (
                            <div className="mt-4">
                              <button
                                onClick={async () => {
                                  try {
                                    const response = await apiClient.get(`/exports/settlement/${settlement.id}/pdf`, {
                                      responseType: 'blob'
                                    });
                                    const blob = new Blob([response.data], { type: 'application/pdf' });
                                    const url = window.URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = `settlement_${settlement.id}_${new Date().toISOString().split('T')[0]}.pdf`;
                                    document.body.appendChild(a);
                                    a.click();
                                    document.body.removeChild(a);
                                    window.URL.revokeObjectURL(url);
                                    toast.success("PDF downloaded successfully!");
                                  } catch (error) {
                                    console.error("Error downloading PDF:", error);
                                    toast.error("Failed to download PDF");
                                  }
                                }}
                                className="btn-primary text-sm px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg shadow-lg"
                              >
                                📥 Download Settlement PDF
                              </button>
                              <span className="ml-3 text-sm text-gray-600">
                                Courier: <span className="font-semibold text-emerald-700">{settlement.courier}</span>
                              </span>
                              <span className="ml-3 text-sm text-gray-600">
                                Insurance: <span className="font-semibold text-emerald-700">₹{settlement.insurance_value.toLocaleString('en-IN')}</span>
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleEditSettlement(settlement);
                            }}
                            className="text-blue-600 hover:text-blue-800 font-bold px-4 py-2 rounded-lg hover:bg-blue-50 transition-colors"
                            title="Edit settlement"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDeleteSettlement(settlement.id, settlement.type, settlement.date);
                            }}
                            className="text-red-600 hover:text-red-800 font-bold px-4 py-2 rounded-lg hover:bg-red-50 transition-colors"
                            title="Delete settlement"
                          >
                            🗑️
                          </button>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* No Data */}
            {(!fullEntries || fullEntries.length === 0) && 
             (!supplierDetails.settlements || supplierDetails.settlements.length === 0) && (
              <Card className="bg-white dark:bg-gray-800 p-12 rounded-3xl text-center shadow-xl">
                <div className="text-6xl mb-4">📭</div>
                <p className="text-2xl text-stone-600 font-semibold">No transactions found</p>
                <p className="text-stone-500 mt-2">This supplier has no entries or settlements yet</p>
              </Card>
            )}
          </div>
        )}

        {/* Initial State */}
        {!loading && !selectedSupplierId && (
          <div className="text-center py-20">
            <div className="text-7xl mb-6">📊</div>
            <p className="text-3xl text-stone-600 font-semibold mb-2">Select a Supplier</p>
            <p className="text-stone-500 text-xl">Choose a supplier from the dropdown above to view their ledger</p>
          </div>
        )}
      </div>

      {/* Image Modal */}
      <Dialog open={imageModal.open} onOpenChange={(open) => setImageModal({ ...imageModal, open })}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold">{imageModal.title}</DialogTitle>
          </DialogHeader>
          <div className="mt-4">
            <img
              src={imageModal.url}
              alt={imageModal.title}
              className="w-full h-auto rounded-lg"
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Accessible Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        onConfirm={confirmDialog.onConfirm}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
      />

      {/* Edit Jewellery Entry Modal */}
      <Dialog open={editingEntry !== null} onOpenChange={(open) => !open && setEditingEntry(null)}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold">Edit Jewellery Entry</DialogTitle>
          </DialogHeader>
          {editingEntry && (
            <div className="space-y-6 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-base font-semibold">Entry Date</Label>
                  <Input
                    type="date"
                    value={editingEntry.entry_date || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, entry_date: e.target.value })}
                    className="mt-2"
                  />
                </div>

                <div>
                  <Label className="text-base font-semibold">Status</Label>
                  <select
                    value={editingEntry.status || 'pending'}
                    onChange={(e) => setEditingEntry({ ...editingEntry, status: e.target.value })}
                    className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="settled">Settled</option>
                    <option value="dispute">Dispute</option>
                  </select>
                </div>
              </div>

              <div>
                <Label className="text-base font-semibold mb-3 block">Items</Label>
                {editingEntry.items && editingEntry.items.map((item, idx) => (
                  <div key={idx} className="mb-6 p-6 bg-amber-50 rounded-xl border-2 border-amber-300">
                    <h4 className="font-bold text-lg mb-4 text-amber-900">Item {idx + 1} - {item.supplier_name}</h4>

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                      <div>
                        <Label className="text-sm">Purity</Label>
                        <select
                          value={item.purity || 92}
                          onChange={(e) => updateItemField(idx, 'purity', parseFloat(e.target.value))}
                          className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 bg-white"
                        >
                          <option value="999">999 - Pure Gold (24K)</option>
                          <option value="92">92% - ~22K Gold</option>
                          <option value="84">84% - ~20K Gold</option>
                          <option value="76">76% - ~18K Gold</option>
                        </select>
                      </div>

                      <div>
                        <Label className="text-sm">Gross Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.gross_weight || ''}
                          onChange={(e) => updateItemField(idx, 'gross_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <Label className="text-sm">Net Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.net_weight || ''}
                          onChange={(e) => updateItemField(idx, 'net_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <Label className="text-sm">Wastage %</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.wastage_percent || ''}
                          onChange={(e) => updateItemField(idx, 'wastage_percent', parseFloat(e.target.value) || 0)}
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <Label className="text-sm">Ghat Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.ghat_weight || 0}
                          onChange={(e) => updateItemField(idx, 'ghat_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1"
                        />
                      </div>

                      <div>
                        <Label className="text-sm">Fine Payable (999 eqv) - Auto-calculated</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.fine_payable || ''}
                          onChange={(e) => updateItemField(idx, 'fine_payable', parseFloat(e.target.value) || 0)}
                          className="mt-1 bg-blue-50"
                          readOnly
                          title="This is auto-calculated from purity, net weight, wastage%, and ghat weight"
                        />
                        <p className="text-xs text-blue-600 mt-1">✨ Auto-calculated from weights & purity</p>
                      </div>

                      <div>
                        <Label className="text-sm">Extra Charges (₹)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.extra_charges || 0}
                          onChange={(e) => updateItemField(idx, 'extra_charges', parseFloat(e.target.value) || 0)}
                          className="mt-1"
                        />
                      </div>

                      <div className="col-span-2">
                        <Label className="text-sm">Item Description</Label>
                        <Input
                          type="text"
                          value={item.item_description || ''}
                          onChange={(e) => updateItemField(idx, 'item_description', e.target.value)}
                          className="mt-1"
                          placeholder="Optional description..."
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <Label className="text-base font-semibold">Notes</Label>
                <textarea
                  value={editingEntry.notes || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, notes: e.target.value })}
                  className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  rows={3}
                  placeholder="Additional notes..."
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  onClick={handleSaveEntry}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  Save Changes
                </Button>
                <Button
                  onClick={() => setEditingEntry(null)}
                  className="flex-1 bg-gray-300 hover:bg-gray-400 text-gray-800"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Settlement Modal */}
      <Dialog open={editingSettlement !== null} onOpenChange={(open) => !open && setEditingSettlement(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold">Edit Settlement</DialogTitle>
          </DialogHeader>
          {editingSettlement && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-base font-semibold">Settlement Type</Label>
                  <select
                    value={editingSettlement.settlement_type || editingSettlement.type || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, settlement_type: e.target.value, type: e.target.value })}
                    className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  >
                    <option value="">Select Type</option>
                    <option value="Fine Payment (999 eqv)">Fine Payment (999 eqv)</option>
                    <option value="Cash Payment">Cash Payment</option>
                    <option value="Fine Return">Fine Return</option>
                    <option value="Cash Return">Cash Return</option>
                  </select>
                </div>

                <div>
                  <Label className="text-base font-semibold">Settlement Date</Label>
                  <Input
                    type="date"
                    value={editingSettlement.settlement_date ? editingSettlement.settlement_date.split('T')[0] : editingSettlement.date ? editingSettlement.date.split('T')[0] : ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, settlement_date: e.target.value, date: e.target.value })}
                    className="mt-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-base font-semibold">Amount (grams)</Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={editingSettlement.amount || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, amount: parseFloat(e.target.value) || 0 })}
                    className="mt-2"
                    placeholder="e.g., 100.5"
                  />
                  <p className="text-xs text-gray-500 mt-1">Fine weight in grams (999 purity equivalent)</p>
                </div>

                <div>
                  <Label className="text-base font-semibold">Rate per Gram (₹) <span className="text-gray-500 font-normal">(Optional)</span></Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editingSettlement.rate_per_gram || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, rate_per_gram: parseFloat(e.target.value) || null })}
                    className="mt-2"
                    placeholder="e.g., 6500"
                  />
                  <p className="text-xs text-gray-500 mt-1">Cash rate per gram (for conversions)</p>
                </div>
              </div>

              <div>
                <Label className="text-base font-semibold">Cash Paid (₹) <span className="text-gray-500 font-normal">(Optional)</span></Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editingSettlement.cash_paid || ''}
                  onChange={(e) => setEditingSettlement({ ...editingSettlement, cash_paid: parseFloat(e.target.value) || null })}
                  className="mt-2"
                  placeholder="e.g., 50000"
                />
                <p className="text-xs text-gray-500 mt-1">Cash amount paid (if cash payment type)</p>
              </div>

              <div>
                <Label className="text-base font-semibold">Notes <span className="text-gray-500 font-normal">(Optional)</span></Label>
                <textarea
                  value={editingSettlement.notes || ''}
                  onChange={(e) => setEditingSettlement({ ...editingSettlement, notes: e.target.value })}
                  className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
                  rows={3}
                  placeholder="Additional notes..."
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  onClick={handleSaveSettlement}
                  className="flex-1 bg-green-600 hover:bg-green-700 text-white"
                >
                  Save Changes
                </Button>
                <Button
                  onClick={() => setEditingSettlement(null)}
                  className="flex-1 bg-gray-300 hover:bg-gray-400 text-gray-800"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Calculation Breakdown Modal */}
      <Dialog open={showCalculation} onOpenChange={setShowCalculation}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-2xl flex items-center gap-2">
              <Calculator className="w-6 h-6 text-blue-600" />
              Calculation Verification
            </DialogTitle>
          </DialogHeader>

          {supplierDetails && supplierDetails.calculation_breakdown && (
            <div className="space-y-6 mt-4">
              {/* Fine Metal Calculation */}
              <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-xl p-5 border-2 border-amber-200">
                <h3 className="text-lg font-bold text-amber-800 mb-4 flex items-center gap-2">
                  <Scale className="w-5 h-5" />
                  Fine Metal Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Total from Entries:</span>
                    <span className="font-bold text-amber-700 text-lg">
                      +{supplierDetails.calculation_breakdown.fine_calculation.total_from_entries.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Total Settled:</span>
                    <span className="font-bold text-green-700 text-lg">
                      -{supplierDetails.calculation_breakdown.fine_calculation.total_settled.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Total Returned:</span>
                    <span className="font-bold text-red-700 text-lg">
                      -{supplierDetails.calculation_breakdown.fine_calculation.total_returned.toFixed(3)}g
                    </span>
                  </div>
                  <hr className="border-amber-300 my-3" />
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span className="text-amber-900">BALANCE:</span>
                    <span className="text-amber-900 text-2xl">
                      {supplierDetails.calculation_breakdown.fine_calculation.balance.toFixed(3)}g
                    </span>
                  </div>
                </div>
                <div className="mt-4 p-3 bg-white rounded-lg text-xs font-mono text-gray-600">
                  {supplierDetails.calculation_breakdown.fine_calculation.formula}
                </div>
              </div>

              {/* Cash Calculation */}
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-5 border-2 border-green-200">
                <h3 className="text-lg font-bold text-green-800 mb-4 flex items-center gap-2">
                  <DollarSign className="w-5 h-5" />
                  Cash Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Total from Entries:</span>
                    <span className="font-bold text-green-700 text-lg">
                      +₹{supplierDetails.calculation_breakdown.cash_calculation.total_from_entries.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Rate Cut Conversions:</span>
                    <span className="font-bold text-amber-700 text-lg">
                      +₹{supplierDetails.calculation_breakdown.cash_calculation.total_rate_cut_added.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-700">Total Cash Paid:</span>
                    <span className="font-bold text-red-700 text-lg">
                      -₹{supplierDetails.calculation_breakdown.cash_calculation.total_cash_paid.toLocaleString()}
                    </span>
                  </div>
                  <hr className="border-green-300 my-3" />
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span className="text-green-900">BALANCE:</span>
                    <span className="text-green-900 text-2xl">
                      ₹{supplierDetails.calculation_breakdown.cash_calculation.balance.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="mt-4 p-3 bg-white rounded-lg text-xs font-mono text-gray-600">
                  {supplierDetails.calculation_breakdown.cash_calculation.formula}
                </div>
              </div>

              {/* Transaction Summary */}
              <div className="bg-gray-50 rounded-xl p-5">
                <h4 className="font-bold text-gray-800 mb-3">Transaction Summary</h4>
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div>
                    <p className="text-gray-600 text-sm mb-1">Entries</p>
                    <p className="text-3xl font-bold text-purple-600">
                      {supplierDetails.calculation_breakdown.counts.entries}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-600 text-sm mb-1">Settlements</p>
                    <p className="text-3xl font-bold text-green-600">
                      {supplierDetails.calculation_breakdown.counts.settlements}
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-600 text-sm mb-1">Returns</p>
                    <p className="text-3xl font-bold text-red-600">
                      {supplierDetails.calculation_breakdown.counts.returns}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LedgerView;
