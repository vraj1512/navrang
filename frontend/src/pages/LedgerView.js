import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import apiClient, { postFormData } from "../utils/api";
import { API } from "../App";
import { convertToApiUrl } from "../utils/imageUtils";
import { Card } from "../components/ui/card";
import { Label } from "../components/ui/label";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import ImageModal from "../components/ImageModal";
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
  HandCoins,
  Scale,
  Calculator,
  Upload,
  X
} from 'lucide-react';

// 🎨 NEW: Smart Ledger Components
import TimelineEntry from "../components/ledger/TimelineEntry";
import BalanceTracker from "../components/ledger/BalanceTracker";
import SmartFilters from "../components/ledger/SmartFilters";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const LedgerView = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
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
  const [entryTypeFilter, setEntryTypeFilter] = useState("all");

  // 🎯 NEW: Highlight specific entry/settlement from URL
  const [highlightedEntryId, setHighlightedEntryId] = useState(null);
  const [highlightedSettlementId, setHighlightedSettlementId] = useState(null);

  useEffect(() => {
    fetchSuppliers();
  }, []);

  // 🚀 NEW: Auto-select supplier from URL parameter
  useEffect(() => {
    const supplierIdFromUrl = searchParams.get('supplier');
    if (supplierIdFromUrl && suppliers.length > 0) {
      // Only auto-select if the supplier exists in the list
      const supplierExists = suppliers.some(s => s.id === supplierIdFromUrl);
      if (supplierExists && selectedSupplierId !== supplierIdFromUrl) {
        setSelectedSupplierId(supplierIdFromUrl);
        fetchSupplierDetails(supplierIdFromUrl);
      }
    }
  }, [searchParams, suppliers]);

  // 🎯 NEW: Auto-highlight and scroll to specific entry/settlement from URL
  useEffect(() => {
    const entryId = searchParams.get('entry');
    const settlementId = searchParams.get('settlement');

    if (entryId) {
      setHighlightedEntryId(entryId);
      // Scroll to entry after a short delay to ensure it's rendered
      setTimeout(() => {
        const element = document.getElementById(`entry-${entryId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 500);

      // 🎯 Remove highlight after 3 seconds
      setTimeout(() => {
        setHighlightedEntryId(null);
      }, 3000);
    }

    if (settlementId) {
      setHighlightedSettlementId(settlementId);
      // Scroll to settlement after a short delay to ensure it's rendered
      setTimeout(() => {
        const element = document.getElementById(`settlement-${settlementId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 500);

      // 🎯 Remove highlight after 3 seconds
      setTimeout(() => {
        setHighlightedSettlementId(null);
      }, 3000);
    }
  }, [searchParams, fullEntries]);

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
      // The ledger endpoint already returns this supplier's entries, settlements,
      // and returns. Do not make unrelated requests whose failures block this view.
      const ledgerRes = await apiClient.get(`/ledger/supplier/${supplierId}`);

      setSupplierDetails(ledgerRes.data);

      // Get supplier name from response
      const supplierName = ledgerRes.data.supplier?.name || '';

      // ✅ USE LEDGER API DATA DIRECTLY (already filtered for this supplier!)
      let allEntries = [];

      // Add entries from ledger API (already filtered for this supplier)
      if (ledgerRes.data.entries && Array.isArray(ledgerRes.data.entries)) {
        const entries = ledgerRes.data.entries.map(entry => ({
          ...entry,
          id: entry.entry_id,
          entry_date: entry.entry_date,
          supplier_id: supplierId, // Ensure supplier_id is set
          supplier_name: supplierName, // ✅ ADD supplier_name to entry
          // ✅ Also add supplier info to each item
          items: entry.items?.map(item => ({
            ...item,
            supplier_id: supplierId,
            supplier_name: supplierName
          })) || []
        }));
        allEntries = [...entries];
      }

      // Add settlements from ledger API (already filtered for this supplier)
      if (ledgerRes.data.settlements && Array.isArray(ledgerRes.data.settlements)) {
        const settlements = ledgerRes.data.settlements.map(settlement => ({
          ...settlement,
          settlement_date: settlement.date,
          supplier_id: supplierId, // Ensure supplier_id is set
          supplier_name: supplierName // ✅ ADD supplier_name
        }));
        allEntries = [...allEntries, ...settlements];
      }

      // Add returns from ledger API (already filtered for this supplier)
      if (ledgerRes.data.returns && Array.isArray(ledgerRes.data.returns)) {
        const returns = ledgerRes.data.returns.map(returnItem => ({
          ...returnItem,
          entry_date: returnItem.date,
          isSupplierReturn: true,
          return_reason: returnItem.reason,
          courier: returnItem.courier,
          tracking_number: returnItem.tracking_number,
          supplier_id: supplierId, // Ensure supplier_id is set
          supplier_name: supplierName // ✅ ADD supplier_name
        }));
        allEntries = [...allEntries, ...returns];
      }

      setFullEntries(allEntries);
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
      description: `Are you sure you want to delete the jewellery entry from ${formattedDate}?\n\nVoucher images are deleted; jewellery photos are kept in the supplier gallery. This action cannot be undone.`,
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

  // Supplier gold STATEMENT (passbook) — opens the printable PDF inline so it
  // can be printed and ticked line-by-line against the supplier's diary.
  const downloadStatementPDF = async () => {
    if (!selectedSupplierId) return;
    try {
      const response = await apiClient.get(`/ledger/supplier/${selectedSupplierId}/statement.pdf`, {
        responseType: 'blob'
      });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
      toast.success("Statement ready — print or save");
    } catch (error) {
      console.error("Error opening statement:", error);
      toast.error("Failed to generate statement");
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

  // ── Attach images to an existing ledger record (vouchers / jewellery photos) ──
  const [attachTarget, setAttachTarget] = useState(null);   // { id, kind, label }
  const [attachField, setAttachField] = useState('voucher_images'); // entry attach target: voucher_images | jewellery_images
  const [attachFiles, setAttachFiles] = useState([]);       // File[] pending upload
  const [attaching, setAttaching] = useState(false);
  const attachInputRef = React.useRef(null);

  const openAttachDialog = (entry, kind) => {
    if (kind === 'settlement' && entry.isPendingApproval) {
      toast.error("This settlement is pending approval. Attach vouchers after it is approved.");
      return;
    }
    setAttachFiles([]);
    setAttachField('voucher_images');
    setAttachTarget({
      id: entry.id,
      kind,
      label: entry.supplier_name || entry.supplier || 'record',
    });
  };

  const handleAttachUpload = async () => {
    if (!attachTarget || !attachFiles.length || attaching) return;
    setAttaching(true);
    const uploaded = [];
    const loadingToastId = toast.loading(`Compressing ${attachFiles.length} image${attachFiles.length > 1 ? 's' : ''}...`);
    try {
      for (let i = 0; i < attachFiles.length; i++) {
        toast.loading(`Uploading image ${i + 1} of ${attachFiles.length}...`, { id: loadingToastId });
        // postFormData compresses images centrally before upload: raw camera
        // photos are 3-8MB and crawl on shop Wi-Fi.
        const formData = new FormData();
        formData.append('file', attachFiles[i], attachFiles[i].name || 'attachment.jpg');
        const res = await postFormData('/upload', formData);
        uploaded.push(res.url || res.filename);
      }

      if (attachTarget.kind === 'settlement') {
        await apiClient.post(`/settlements/${attachTarget.id}/voucher-images`, uploaded);
      } else {
        await apiClient.post(`/jewellery-entries/${attachTarget.id}/attach-images?field=${attachField}`, uploaded);
      }

      toast.success(`✅ ${uploaded.length} image${uploaded.length > 1 ? 's' : ''} attached!`, { id: loadingToastId });
      setAttachTarget(null);
      setAttachFiles([]);
      await fetchSupplierDetails(selectedSupplierId);
    } catch (error) {
      const errorMsg = error.response?.data?.detail || error.message || 'Unknown error';
      toast.error(`Failed to attach images: ${errorMsg}`, { id: loadingToastId });
    } finally {
      setAttaching(false);
    }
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
      // ✅ Get the correct supplier name from supplierDetails
      const supplierName = supplierDetails?.supplier?.name || '';

      // ✅ Ensure each item has supplier_id and supplier_name (double-check for safety)
      const itemsWithSupplierInfo = editingEntry.items.map(item => ({
        ...item,
        supplier_id: item.supplier_id || editingEntry.supplier_id || selectedSupplierId,
        supplier_name: item.supplier_name || editingEntry.supplier_name || supplierName
      }));

      // Prepare complete entry object for PUT request
      const updateData = {
        items: itemsWithSupplierInfo,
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
      console.error("❌ Error updating entry:", error);
      console.error("❌ Error response:", error.response?.data);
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
      // Get the supplier name from supplierDetails
      const supplierName = supplierDetails?.supplier?.name || editingSettlement.supplier_name || '';

      // Prepare complete settlement object for PUT request
      const settlementType = editingSettlement.settlement_type || editingSettlement.type;

      // Build update data based on settlement type
      const updateData = {
        supplier_id: editingSettlement.supplier_id || selectedSupplierId,
        supplier_name: supplierName,
        settlement_type: settlementType,
        amount: parseFloat(editingSettlement.amount) || 0,
        notes: editingSettlement.notes || null,
        settlement_date: editingSettlement.settlement_date || editingSettlement.date
      };

      // Add type-specific fields
      if (settlementType === 'rate_cut') {
        updateData.rate_per_gram = editingSettlement.rate_per_gram ? parseFloat(editingSettlement.rate_per_gram) : null;
        updateData.cash_paid = editingSettlement.cash_paid ? parseFloat(editingSettlement.cash_paid) : null;
      } else if (settlementType === 'money') {
        updateData.cash_paid = editingSettlement.cash_paid || editingSettlement.amount || 0;
        updateData.rate_per_gram = null;
      } else if (settlementType === 'money_to_fine') {
        updateData.rate_per_gram = editingSettlement.rate_per_gram ? parseFloat(editingSettlement.rate_per_gram) : null;
        updateData.cash_paid = editingSettlement.cash_paid ? parseFloat(editingSettlement.cash_paid) : null;
      } else {
        // fine_metal
        updateData.rate_per_gram = null;
        updateData.cash_paid = null;
      }


      await apiClient.put(`/settlements/${editingSettlement.id}`, updateData);
      toast.success("Settlement updated successfully! Ledger balance has been recalculated.");
      setEditingSettlement(null);
      if (selectedSupplierId) {
        await fetchSupplierDetails(selectedSupplierId);
      }
    } catch (error) {
      console.error("Error updating settlement:", error);
      const errorMsg = error.response?.data?.detail || "Failed to update settlement";
      toast.error(errorMsg);
    }
  };

  // CSV formula injection sanitization - prefix dangerous characters with single quote
  const sanitizeCsvField = (value) => {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
      return "'" + str;
    }
    return str;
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
            sanitizeCsvField(date),
            sanitizeCsvField('Jewellery Entry'),
            sanitizeCsvField(`${item.item_type || 'Item'} - ${item.purity || 'N/A'}%`),
            sanitizeCsvField(item.fine_payable || '0'),
            sanitizeCsvField(item.extra_charges || '0'),
            sanitizeCsvField(entry.status || 'approved')
          ].join(','));
        });

      // Add settlements
      fullEntries
        .filter(entry => entry.settlement_date) // Settlements
        .forEach(settlement => {
          const date = new Date(settlement.settlement_date).toLocaleDateString();
          csvRows.push([
            sanitizeCsvField(date),
            sanitizeCsvField('Settlement'),
            sanitizeCsvField(settlement.settlement_type || 'Payment'),
            sanitizeCsvField(settlement.amount || '0'),
            sanitizeCsvField(settlement.cash_paid || '0'),
            sanitizeCsvField('completed')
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

    // Apply entry type filter
    if (entryTypeFilter === 'entry') {
      filtered = filtered.filter(e => !e.settlement_date && !e.isSupplierReturn);
    } else if (entryTypeFilter === 'settlement') {
      filtered = filtered.filter(e => e.settlement_date);
    } else if (entryTypeFilter === 'return') {
      filtered = filtered.filter(e => e.isSupplierReturn);
    }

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
  }, [fullEntries, searchTerm, selectedFilter, entryTypeFilter]);

  // Separate entries and settlements for timeline
  const { jewelEntries, settlements } = useMemo(() => {
    return {
      jewelEntries: filteredEntries.filter(e => !e.settlement_date),
      settlements: filteredEntries.filter(e => e.settlement_date)
    };
  }, [filteredEntries]);

  return (
    <div className="min-h-screen bg-muted">

      {/* 🎨 REDESIGNED: Modern Header with Gradient - Mobile Optimized */}
      <div className="bg-card border-b border-stone-200 dark:border-stone-700 sticky top-0 z-40 shadow-sm">
        <div className="max-w-[1800px] mx-auto px-3 sm:px-6 py-2 sm:py-4">
          {/* Mobile: Compact header */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => navigate("/")}
              className="flex items-center text-stone-600 dark:text-stone-300 hover:text-[hsl(var(--success))] transition-colors"
              data-testid="back-to-dashboard-btn"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex-1 text-center">
              <h1 className="font-display text-base sm:text-2xl font-bold text-foreground">
                Supplier Ledger
              </h1>
            </div>

            {/* Export Buttons - Only on desktop, icon only on mobile */}
            {selectedSupplierId && supplierDetails && (
              <div className="flex items-center gap-1 sm:gap-2">
                <button
                  onClick={handleExportCSV}
                  className="p-2 sm:px-4 sm:py-2 rounded-xl bg-[hsl(var(--success))] text-white transition-colors shadow-lg"
                  title="Export CSV"
                >
                  <FileText className="w-4 h-4" />
                  <span className="hidden sm:inline ml-1 text-sm font-medium">CSV</span>
                </button>
                <button
                  onClick={handleExportExcel}
                  className="p-2 sm:px-4 sm:py-2 rounded-xl bg-primary text-white transition-colors shadow-lg"
                  title="Export Excel"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span className="hidden sm:inline ml-1 text-sm font-medium">Excel</span>
                </button>
                <button
                  onClick={downloadStatementPDF}
                  className="p-2 sm:px-4 sm:py-2 rounded-xl bg-destructive text-white transition-colors shadow-lg"
                  title="Gold Statement PDF — for diary tally"
                >
                  <FileText className="w-4 h-4" />
                  <span className="hidden sm:inline ml-1 text-sm font-medium">Statement</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-[1800px] mx-auto px-4 md:px-6 py-6 md:py-8">
        {/* 🎨 REDESIGNED: Supplier Selection Card with Modern Gradient Design */}
        <Card className="bg-card rounded-card shadow-card-lg border-2 border-stone-200 dark:border-stone-700 p-6 md:p-8 mb-6 animate-fadeIn">
          <div className="flex items-center mb-6">
            <div className="bg-[hsl(var(--success))] p-3 rounded-xl mr-3 shadow-lg">
              <Scale className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 className="text-xl md:text-2xl font-bold text-stone-800 dark:text-white">Select Supplier</h2>
              <p className="text-sm text-stone-600 dark:text-stone-400">Choose supplier to view detailed ledger</p>
            </div>
          </div>

          <div>
            <Label className="text-sm font-semibold text-stone-700 dark:text-stone-300 mb-3 block flex items-center gap-2">
              <span className="text-[hsl(var(--success))]">●</span>
              Supplier Name
            </Label>
            <select
              value={selectedSupplierId}
              onChange={(e) => handleSupplierChange(e.target.value)}
              className="w-full px-5 py-4 rounded-xl border-2 border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-700 text-stone-800 dark:text-white focus:border-[hsl(var(--success)/0.3)] dark:focus:border-[hsl(var(--success)/0.3)] focus:outline-none focus:ring-4 focus:ring-ring dark:focus:ring-ring transition-colors text-base font-medium shadow-sm hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)]"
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
            <p className="text-2xl text-stone-600 dark:text-stone-300">Loading...</p>
          </div>
        )}

        {/* Supplier Details */}
        {!loading && selectedSupplierId && supplierDetails && (
          <div className="fade-in">
            {/* 🎨 NEW: Smart Balance Tracker */}
            <BalanceTracker supplierDetails={supplierDetails} className="mb-8" />

            {/* 🎨 REDESIGNED: Quick Actions Bar with Modern Gradients */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-6 sm:mb-8 animate-fadeIn" style={{ animationDelay: '0.1s' }}>
              <Button
                onClick={() => navigate(`/settlement?supplier=${selectedSupplierId}`)}
                className="bg-[hsl(var(--success))] text-white px-6 py-4 rounded-xl shadow-lg hover:shadow-card-lg flex items-center justify-center gap-3 font-semibold transition-colors transform"
              >
                <div className="bg-white/15 p-2 rounded-lg">
                  <HandCoins className="w-5 h-5" />
                </div>
                <span>Record Settlement</span>
              </Button>
              <Button
                onClick={() => navigate(`/jewellery-entry?supplier=${selectedSupplierId}`)}
                className="bg-primary text-white px-6 py-4 rounded-xl shadow-lg hover:shadow-card-lg flex items-center justify-center gap-3 font-semibold transition-colors transform"
              >
                <div className="bg-white/15 p-2 rounded-lg">
                  <Plus className="w-5 h-5" />
                </div>
                <span>Add Jewellery Entry</span>
              </Button>
            </div>

            {/* 🎨 Smart Filters */}
            <SmartFilters
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              selectedFilter={selectedFilter}
              onFilterChange={setSelectedFilter}
              entryTypeFilter={entryTypeFilter}
              onEntryTypeChange={setEntryTypeFilter}
              className="mb-8"
            />

            {/* 🎨 Jewellery Entries Section */}
            {filteredEntries && filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-display text-3xl font-semibold text-stone-900 dark:text-white">
                    Jewellery Entries
                  </h3>
                  <span className="text-sm text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 px-4 py-2 rounded-full font-semibold">
                    {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length} {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <div className="space-y-4">
                  {filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).map((entry, index) => (
                    <div key={entry.id} id={`entry-${entry.id}`}>
                      <TimelineEntry
                        entry={entry}
                        entryNumber={filteredEntries.filter(e => !e.isSupplierReturn && !e.settlement_date).length - index}
                        type="entry"
                        highlighted={highlightedEntryId === entry.id}
                        onEdit={handleEditEntry}
                        onDelete={handleDeleteEntry}
                        onDownloadPDF={downloadSettlementPDF}
                        onViewImage={viewImage}
                        onAttachImages={openAttachDialog}
                        backendUrl={BACKEND_URL}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 🎨 Settlements Section */}
            {filteredEntries && filteredEntries.filter(e => e.settlement_date).length > 0 && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-display text-3xl font-semibold text-stone-900 dark:text-white">
                    Settlements
                  </h3>
                  <span className="text-sm text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 px-4 py-2 rounded-full font-semibold">
                    {filteredEntries.filter(e => e.settlement_date).length} {filteredEntries.filter(e => e.settlement_date).length === 1 ? 'settlement' : 'settlements'}
                  </span>
                </div>
                <div className="space-y-4">
                  {filteredEntries.filter(e => e.settlement_date).map((entry, index) => (
                    <div key={entry.id} id={`settlement-${entry.id}`}>
                      <TimelineEntry
                        entry={entry}
                        entryNumber={filteredEntries.filter(e => e.settlement_date).length - index}
                        type="settlement"
                        highlighted={highlightedSettlementId === entry.id}
                        onEdit={handleEditSettlement}
                        onDelete={handleDeleteSettlement}
                        onDownloadPDF={downloadSettlementPDF}
                        onViewImage={viewImage}
                        onAttachImages={openAttachDialog}
                        backendUrl={BACKEND_URL}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 🎨 Supplier Returns Section */}
            {(() => {
              const returns = filteredEntries ? filteredEntries.filter(e => e.isSupplierReturn) : [];
              return returns.length > 0;
            })() && (
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-display text-3xl font-semibold text-stone-900 dark:text-white">
                    Supplier Returns
                  </h3>
                  <div className="flex items-center gap-3">
                    <Button
                      onClick={() => setShowCalculation(true)}
                      className="bg-primary text-white shadow-lg"
                    >
                      <Calculator className="w-4 h-4 mr-2" />
                      Verify Calculation
                    </Button>
                    <span className="text-sm text-stone-600 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 px-4 py-2 rounded-full font-semibold">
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
              <Card className="bg-white dark:bg-stone-800 p-12 rounded-3xl text-center shadow-card-lg">
                <div className="text-6xl mb-4">🔍</div>
                <p className="text-2xl text-stone-600 dark:text-stone-300 font-semibold">
                  {searchTerm || selectedFilter !== 'all'
                    ? 'No transactions match your filters'
                    : 'No transactions found'}
                </p>
                <p className="text-stone-500 dark:text-stone-400 mt-2">
                  {searchTerm || selectedFilter !== 'all'
                    ? 'Try adjusting your search or filter criteria'
                    : 'This supplier has no entries or settlements yet'}
                </p>
              </Card>
            )}
          </div>
        )}

        {/* Initial State */}
        {!loading && !selectedSupplierId && (
          <div className="text-center py-20">
            <div className="text-7xl mb-6">📊</div>
            <p className="text-3xl text-stone-600 dark:text-stone-300 font-semibold mb-2">Select a Supplier</p>
            <p className="text-stone-500 dark:text-stone-400 text-xl">Choose a supplier from the dropdown above to view their ledger</p>
          </div>
        )}
      </div>

      {/* Image Modal - Same nice modal as NotificationCenter with zoom/rotate/pan */}
      {imageModal.open && (
        <ImageModal
          imageUrl={imageModal.url}
          title={imageModal.title}
          onClose={() => setImageModal({ ...imageModal, open: false })}
        />
      )}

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
            <DialogTitle className="text-2xl font-bold dark:text-white">Edit Jewellery Entry</DialogTitle>
          </DialogHeader>
          {editingEntry && (
            <div className="space-y-6 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Entry Date</Label>
                  <Input
                    type="date"
                    value={editingEntry.entry_date || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, entry_date: e.target.value })}
                    className="mt-2"
                  />
                </div>

                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Status</Label>
                  <select
                    value={editingEntry.status || 'pending'}
                    onChange={(e) => setEditingEntry({ ...editingEntry, status: e.target.value })}
                    className="mt-2 w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring bg-white dark:bg-stone-700 dark:text-white"
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="settled">Settled</option>
                    <option value="dispute">Dispute</option>
                  </select>
                </div>
              </div>

              <div>
                <Label className="text-base font-semibold mb-3 block dark:text-stone-200">Items</Label>
                {editingEntry.items && editingEntry.items.map((item, idx) => (
                  <div key={idx} className="mb-6 p-6 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
                    <h4 className="font-bold text-lg mb-4 text-[#7A591D] dark:text-[#E9D9B4]">Item {idx + 1} - {item.supplier_name}</h4>

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                      <div>
                        <Label className="text-sm dark:text-stone-300">Purity</Label>
                        <select
                          value={item.purity || 92}
                          onChange={(e) => updateItemField(idx, 'purity', parseFloat(e.target.value))}
                          className="mt-1 w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring bg-white dark:bg-stone-700 dark:text-white"
                        >
                          <option value="999">999 - Pure Gold (24K)</option>
                          <option value="92">92% - ~22K Gold</option>
                          <option value="84">84% - ~20K Gold</option>
                          <option value="76">76% - ~18K Gold</option>
                        </select>
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Gross Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.gross_weight || ''}
                          onChange={(e) => updateItemField(idx, 'gross_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                        />
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Net Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.net_weight || ''}
                          onChange={(e) => updateItemField(idx, 'net_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                        />
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Wastage %</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.wastage_percent || ''}
                          onChange={(e) => updateItemField(idx, 'wastage_percent', parseFloat(e.target.value) || 0)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                        />
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Ghat Weight (g)</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.ghat_weight || 0}
                          onChange={(e) => updateItemField(idx, 'ghat_weight', parseFloat(e.target.value) || 0)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                        />
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Fine Payable (999 eqv) - Auto-calculated</Label>
                        <Input
                          type="number"
                          step="0.001"
                          value={item.fine_payable || ''}
                          onChange={(e) => updateItemField(idx, 'fine_payable', parseFloat(e.target.value) || 0)}
                          className="mt-1 bg-[#F1ECE3] dark:bg-muted dark:text-[#1F1612] dark:border-border"
                          readOnly
                          title="This is auto-calculated from purity, net weight, wastage%, and ghat weight"
                        />
                        <p className="text-xs text-[#5C4A3F] dark:text-[#CBBBA9] mt-1">✨ Auto-calculated from weights & purity</p>
                      </div>

                      <div>
                        <Label className="text-sm dark:text-stone-300">Extra Charges (₹)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.extra_charges || 0}
                          onChange={(e) => updateItemField(idx, 'extra_charges', parseFloat(e.target.value) || 0)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                        />
                      </div>

                      <div className="col-span-2">
                        <Label className="text-sm dark:text-stone-300">Item Description</Label>
                        <Input
                          type="text"
                          value={item.item_description || ''}
                          onChange={(e) => updateItemField(idx, 'item_description', e.target.value)}
                          className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                          placeholder="Optional description..."
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <Label className="text-base font-semibold dark:text-stone-200">Notes</Label>
                <textarea
                  value={editingEntry.notes || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, notes: e.target.value })}
                  className="mt-2 w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring bg-white dark:bg-stone-700 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  rows={3}
                  placeholder="Additional notes..."
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  onClick={handleSaveEntry}
                  className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]"
                >
                  Save Changes
                </Button>
                <Button
                  onClick={() => setEditingEntry(null)}
                  className="flex-1 bg-stone-300 hover:bg-stone-400 text-stone-800 dark:bg-stone-700 dark:text-stone-200 dark:hover:bg-stone-600"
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
            <DialogTitle className="text-2xl font-bold flex items-center gap-2 dark:text-white">
              <HandCoins className="w-6 h-6 text-[hsl(var(--success))]" />
              Edit Settlement
            </DialogTitle>
          </DialogHeader>
          {editingSettlement && (
            <div className="space-y-4 mt-4">
              {/* Display current settlement info */}
              <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] p-4 rounded-xl border border-[#D9C9A8] dark:border-[#4A3D2A]">
                <p className="text-sm text-[#7A591D] dark:text-[#C89B4B] font-semibold mb-1">
                  💡 Editing settlement will update the ledger balance immediately.
                </p>
                <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
                  Original: {editingSettlement.type || editingSettlement.settlement_type} - {editingSettlement.amount_display || `${editingSettlement.amount}g`}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <Label className="text-base font-semibold dark:text-stone-200">Settlement Type</Label>
                  <select
                    value={editingSettlement.settlement_type || editingSettlement.type || ''}
                    onChange={(e) => {
                      const newType = e.target.value;
                      setEditingSettlement({ ...editingSettlement, settlement_type: newType, type: newType });
                    }}
                    className="mt-2 w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring bg-white dark:bg-stone-700 dark:text-white"
                  >
                    <option value="fine_metal">Fine Metal (999 equivalent)</option>
                    <option value="rate_cut">Rate Cut (Convert to Cash)</option>
                    <option value="money">Money (Cash Payment)</option>
                    <option value="money_to_fine">Money to Fine (Cash → Fine)</option>
                  </select>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    {editingSettlement.settlement_type === 'fine_metal' && 'Subtracts fine gold from balance'}
                    {editingSettlement.settlement_type === 'rate_cut' && 'Converts fine gold to cash at given rate'}
                    {editingSettlement.settlement_type === 'money' && 'Direct cash payment'}
                    {editingSettlement.settlement_type === 'money_to_fine' && 'Pays cash and reduces fine payable by the grams'}
                  </p>
                </div>

                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Date</Label>
                  <Input
                    type="date"
                    value={editingSettlement.settlement_date ? editingSettlement.settlement_date.split('T')[0] : editingSettlement.date ? editingSettlement.date.split('T')[0] : ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, settlement_date: e.target.value, date: e.target.value })}
                    className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                  />
                </div>
              </div>

              {/* Amount field - always in grams for fine_metal and rate_cut */}
              <div>
                <Label className="text-base font-semibold dark:text-stone-200">
                  Amount {(editingSettlement.settlement_type === 'fine_metal' || editingSettlement.settlement_type === 'rate_cut' || editingSettlement.settlement_type === 'money_to_fine') && '(in grams)'}
                  {editingSettlement.settlement_type === 'money' && '(in grams - will be converted at rate)'}
                </Label>
                <Input
                  type="number"
                  step={editingSettlement.settlement_type === 'money' ? "0.01" : "0.001"}
                  value={editingSettlement.amount || ''}
                  onChange={(e) => setEditingSettlement({ ...editingSettlement, amount: parseFloat(e.target.value) || 0 })}
                  className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                  placeholder="e.g., 24.21"
                />
                <p className="text-xs text-[#7A591D] dark:text-[#C89B4B] font-semibold mt-1">
                  ⚠️ Example: Enter 24.21 for 24.21 grams (not 24)
                </p>
              </div>

              {/* Rate per gram - for rate_cut and money_to_fine */}
              {(editingSettlement.settlement_type === 'rate_cut' || editingSettlement.settlement_type === 'money_to_fine') && (
                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Rate per Gram (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editingSettlement.rate_per_gram || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, rate_per_gram: parseFloat(e.target.value) || null })}
                    className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="e.g., 11150"
                  />
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                    {editingSettlement.amount && editingSettlement.rate_per_gram && (
                      <span className="text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold">
                        Conversion: {editingSettlement.amount}g × ₹{editingSettlement.rate_per_gram} = ₹{(editingSettlement.amount * editingSettlement.rate_per_gram).toFixed(2)}
                      </span>
                    )}
                  </p>
                </div>
              )}

              {/* Cash converted - for money_to_fine */}
              {editingSettlement.settlement_type === 'money_to_fine' && (
                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Cash Converted (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editingSettlement.cash_paid || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, cash_paid: parseFloat(e.target.value) || null })}
                    className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="e.g., 3019"
                  />
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Reduces cash payable; the grams above are added to fine payable.</p>
                </div>
              )}

              {/* Cash paid - for money and rate_cut */}
              {editingSettlement.settlement_type === 'money' && (
                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Cash Amount (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editingSettlement.cash_paid || editingSettlement.amount || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, cash_paid: parseFloat(e.target.value) || null })}
                    className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="e.g., 50000"
                  />
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Direct cash payment amount</p>
                </div>
              )}

              {editingSettlement.settlement_type === 'rate_cut' && editingSettlement.cash_paid && (
                <div>
                  <Label className="text-base font-semibold dark:text-stone-200">Additional Cash Paid (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={editingSettlement.cash_paid || ''}
                    onChange={(e) => setEditingSettlement({ ...editingSettlement, cash_paid: parseFloat(e.target.value) || null })}
                    className="mt-2 dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    placeholder="Cash paid along with conversion"
                  />
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">Optional additional cash paid</p>
                </div>
              )}

              <div>
                <Label className="text-base font-semibold dark:text-stone-200">Notes (Optional)</Label>
                <textarea
                  value={editingSettlement.notes || ''}
                  onChange={(e) => setEditingSettlement({ ...editingSettlement, notes: e.target.value })}
                  className="mt-2 w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring dark:bg-stone-700 dark:text-white placeholder-stone-400 dark:placeholder-stone-500"
                  rows={3}
                  placeholder="Additional notes..."
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  onClick={handleSaveSettlement}
                  className="flex-1 bg-[hsl(var(--success))] text-white font-semibold"
                >
                  <HandCoins className="w-4 h-4 mr-2" />
                  Save Changes
                </Button>
                <Button
                  onClick={() => setEditingSettlement(null)}
                  className="flex-1 bg-stone-200 hover:bg-stone-300 text-stone-800 dark:bg-stone-700 dark:text-stone-200 dark:hover:bg-stone-600 font-semibold"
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
            <DialogTitle className="text-2xl flex items-center gap-2 dark:text-white">
              <Calculator className="w-6 h-6 text-[#5C4A3F] dark:text-[#CBBBA9]" />
              Calculation Verification
            </DialogTitle>
          </DialogHeader>

          {supplierDetails && supplierDetails.calculation_breakdown && (
            <div className="space-y-6 mt-4">
              {/* Fine Metal Calculation */}
              <div className="bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] rounded-xl p-5 border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
                <h3 className="text-lg font-bold text-[#7A591D] dark:text-[#C89B4B] mb-4 flex items-center gap-2">
                  <Scale className="w-5 h-5" />
                  Fine Metal Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Total from Entries:</span>
                    <span className="font-bold text-[#7A591D] dark:text-[#C89B4B] text-lg">
                      +{supplierDetails.calculation_breakdown.fine_calculation.total_from_entries.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Total Settled:</span>
                    <span className="font-bold text-[hsl(var(--success))] text-lg">
                      -{supplierDetails.calculation_breakdown.fine_calculation.total_settled.toFixed(3)}g
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Total Returned:</span>
                    <span className="font-bold text-destructive text-lg">
                      -{supplierDetails.calculation_breakdown.fine_calculation.total_returned.toFixed(3)}g
                    </span>
                  </div>
                  {(supplierDetails.calculation_breakdown.fine_calculation.total_money_to_fine_added || 0) > 0 && (
                    <div className="flex justify-between items-center">
                      <span className="text-stone-700 dark:text-stone-300">Money to Fine Added:</span>
                      <span className="font-bold text-[#7A591D] dark:text-[#C89B4B] text-lg">
                        +{supplierDetails.calculation_breakdown.fine_calculation.total_money_to_fine_added.toFixed(3)}g
                      </span>
                    </div>
                  )}
                  <hr className="border-[#D9C9A8] dark:border-[#6B5836] my-3" />
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span className="text-[#7A591D] dark:text-[#E9D9B4]">BALANCE:</span>
                    <span className="text-[#7A591D] dark:text-[#E9D9B4] text-2xl">
                      {supplierDetails.calculation_breakdown.fine_calculation.balance.toFixed(3)}g
                    </span>
                  </div>
                </div>
                <div className="mt-4 p-3 bg-white dark:bg-stone-800 rounded-lg text-xs font-mono text-stone-600 dark:text-stone-400">
                  {supplierDetails.calculation_breakdown.fine_calculation.formula}
                </div>
              </div>

              {/* Cash Calculation */}
              <div className="bg-[hsl(var(--success)/0.08)] rounded-xl p-5 border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
                <h3 className="text-lg font-bold text-[hsl(var(--success))] mb-4 flex items-center gap-2">
                  <HandCoins className="w-5 h-5" />
                  Cash Balance
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Total from Entries:</span>
                    <span className="font-bold text-[hsl(var(--success))] text-lg">
                      +₹{supplierDetails.calculation_breakdown.cash_calculation.total_from_entries.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Rate Cut Conversions:</span>
                    <span className="font-bold text-[#7A591D] dark:text-[#C89B4B] text-lg">
                      +₹{supplierDetails.calculation_breakdown.cash_calculation.total_rate_cut_added.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-stone-700 dark:text-stone-300">Total Cash Paid / Converted:</span>
                    <span className="font-bold text-destructive text-lg">
                      -₹{supplierDetails.calculation_breakdown.cash_calculation.total_cash_paid.toLocaleString()}
                    </span>
                  </div>
                  <hr className="border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] my-3" />
                  <div className="flex justify-between items-center text-lg font-bold">
                    <span className="text-[hsl(var(--success))]">BALANCE:</span>
                    <span className="text-[hsl(var(--success))] text-2xl">
                      ₹{supplierDetails.calculation_breakdown.cash_calculation.balance.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="mt-4 p-3 bg-white dark:bg-stone-800 rounded-lg text-xs font-mono text-stone-600 dark:text-stone-400">
                  {supplierDetails.calculation_breakdown.cash_calculation.formula}
                </div>
              </div>

              {/* Transaction Summary */}
              <div className="bg-stone-50 dark:bg-stone-700 rounded-xl p-5">
                <h4 className="font-bold text-stone-800 dark:text-stone-200 mb-3">Transaction Summary</h4>
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div>
                    <p className="text-stone-600 dark:text-stone-400 text-sm mb-1">Entries</p>
                    <p className="text-3xl font-bold text-[#5C4A3F] dark:text-[#CBBBA9]">
                      {supplierDetails.calculation_breakdown.counts.entries}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-600 dark:text-stone-400 text-sm mb-1">Settlements</p>
                    <p className="text-3xl font-bold text-[hsl(var(--success))]">
                      {supplierDetails.calculation_breakdown.counts.settlements}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-600 dark:text-stone-400 text-sm mb-1">Returns</p>
                    <p className="text-3xl font-bold text-destructive">
                      {supplierDetails.calculation_breakdown.counts.returns}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Attach Images dialog (ledger records: jewellery entries + settlements) */}
      <Dialog open={Boolean(attachTarget)} onOpenChange={(open) => { if (!open && !attaching) { setAttachTarget(null); setAttachFiles([]); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {attachTarget?.kind === 'settlement' ? 'Attach Voucher Images' : 'Attach Voucher / Jewellery Images'}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Uploading for <b>{attachTarget?.label}</b>. Photos are compressed automatically before upload.
          </p>
          {attachTarget?.kind === 'entry' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAttachField('voucher_images')}
                className={`px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${
                  attachField === 'voucher_images'
                    ? 'border-border bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                    : 'border-stone-200 text-stone-600 dark:text-stone-300 hover:border-border'
                }`}
              >
                Voucher images
                <span className="block text-xs font-normal text-stone-500 dark:text-stone-400 mt-0.5">Entry-level receipt pages</span>
              </button>
              <button
                type="button"
                onClick={() => setAttachField('jewellery_images')}
                className={`px-3 py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${
                  attachField === 'jewellery_images'
                    ? 'border-border bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                    : 'border-stone-200 text-stone-600 dark:text-stone-300 hover:border-border'
                }`}
              >
                Jewellery photos
                <span className="block text-xs font-normal text-stone-500 dark:text-stone-400 mt-0.5">Attach to every item</span>
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => attachInputRef.current?.click()}
            disabled={attaching}
            className="w-full flex flex-col items-center justify-center py-8 border-2 border-dashed border-stone-300 dark:border-stone-600 rounded-xl hover:border-border transition-colors"
          >
            <Upload className="w-10 h-10 text-stone-500 dark:text-stone-400 mb-2" />
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">Click to select images</span>
            <span className="text-xs text-stone-500 dark:text-stone-400 mt-1">JPG, PNG, WebP — select multiple</span>
          </button>
          <input
            ref={attachInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              setAttachFiles(Array.from(e.target.files || []));
              e.target.value = '';
            }}
          />
          {attachFiles.length > 0 && (
            <div className="grid grid-cols-4 gap-2">
              {attachFiles.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="relative">
                  <img src={URL.createObjectURL(f)} alt={f.name} className="w-full h-16 object-cover rounded-lg border border-stone-200" />
                  <button
                    type="button"
                    onClick={() => setAttachFiles(prev => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-1.5 -right-1.5 bg-destructive text-white p-0.5 rounded-full"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={attaching} onClick={() => { setAttachTarget(null); setAttachFiles([]); }}>
              Cancel
            </Button>
            <Button
              onClick={handleAttachUpload}
              disabled={!attachFiles.length || attaching}
              className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0]"
            >
              {attaching ? 'Uploading...' : `Attach ${attachFiles.length || ''} image${attachFiles.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LedgerView;
